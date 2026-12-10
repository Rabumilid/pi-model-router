// The switch-cost model (DESIGN.md section 3).
//
// The next request carries the previous request's prompt (P tokens) plus what was
// added since: the previous answer and the new tool results (N tokens).
//
//   stay, warm   = C(m) x cacheRead(m) + (P+N-C(m)) x write(m) + O x output(m)
//   stay, cold   = (P+N) x write(m)                            + O x output(m)
//   switch to n  = K' x cacheRead(n) + (P+N-K') x write(n)     + O x output(n)
//   steady(n)    = a later call on n with its cache warm
//
//   C(x) = what x can serve from cache on a warm prefix:
//          0 if x caches nothing, or the prefix is under x's minimum (Gemini 4: 4,096);
//          else P, less any trailing tokens x always bills at the input rate
//          (Gemini 4: at least the last 2,050 tokens, so C = min(P, P+N-2,050)).
//   K' = the same rule applied to K, the part of this prefix n still has cached from its
//        own last call in this task (FAILURES.md F-10 in the original plugin).
//
//   premium       = switch - stay           (what the first call costs extra)
//   saving/call   = steady(m) - steady(n)   (what each later call saves)
//   payback calls = premium / saving         (0 if premium <= 0; null if saving <= 0)
//
// write(x) = x's cache-write price if it bills one, else its input price. If the write
// premium is unknown, the best case uses input and the worst case 1.25x input (prices.ts).
//
// The cache is CERTAINLY cold: at the first call of a task, after a compaction, after an
// effort change on a model whose cache does not survive one, when the model caches nothing,
// when the prefix is under the model's minimum, or when the idle gap exceeds a PUBLISHED
// lifetime. When the lifetime is not published (Gemini: best effort, no guarantee) and none
// of those holds, the decision assumes the cache is WARM (conservative against switching
// away from a cache that may still be warm), says so in `assumption`, and logs the cold
// case as `worst`. Tokenizers differ between providers; we price the same token count on
// both sides and say so (KNOWN_GAPS.md).

import { rateFor, writeRate } from "./prices.ts";
import type { CallCost, Effort, Price, SwitchEstimate } from "./types.ts";

export interface EstimateInput {
	prefixTokens: number;
	newTokens: number;
	expectedOutputTokens: number;
	secondsSinceLastCall: number | null; // null = no previous call on this branch
	compactedSinceLastCall: boolean;
	from: { price: Price; effort: Effort } | null; // null = nothing to stay on (task start)
	to: { price: Price; effort: Effort } | null; // null = only estimate staying
	effortChanging: boolean;
	/** Tokens of this prefix the target model still has cached from its own earlier call (K). */
	toWarmTokens?: number;
}

/** Tokens `price`'s model can serve from cache when `cachedPrefix` tokens were cached and
 * `added` tokens follow them. Applies the mechanism, the minimum and the uncached tail. */
export function cacheableTokens(price: Price, cachedPrefix: number, added: number): number {
	const c = price.cache;
	if (c.mechanism === "none" || cachedPrefix <= 0 || cachedPrefix < c.minTokens) return 0;
	const tailShortfall = Math.max(0, c.uncachedTailTokens - added);
	return Math.max(0, cachedPrefix - tailShortfall);
}

export function callCost(price: Price, cached: number, written: number, output: number, worst = false): CallCost {
	const r = rateFor(price, cached + written);
	const usd = (cached * r.cacheRead + written * writeRate(r, price.cache.writePremium, worst) + output * r.output) / 1e6;
	return { usd, cachedReadTokens: cached, writtenTokens: written, uncachedTokens: price.cacheWrite > 0 ? 0 : written, outputTokens: output };
}

export function estimateSwitch(i: EstimateInput): SwitchEstimate {
	const P = Math.max(0, Math.round(i.prefixTokens));
	const N = Math.max(0, Math.round(i.newTokens));
	const O = Math.max(0, Math.round(i.expectedOutputTokens));
	const stayPrice = i.from?.price ?? i.to?.price;
	if (!stayPrice) throw new Error("estimateSwitch needs a from or to model");
	const sc = stayPrice.cache;
	const ttl = sc.lifetimeSec;

	let coldReason: string | null = null;
	if (i.from === null || i.secondsSinceLastCall === null) coldReason = "first call of the task";
	else if (i.compactedSinceLastCall) coldReason = "compaction since last call";
	else if (i.effortChanging && !sc.effortChangeKeepsCache) coldReason = "effort change on a model whose cache does not survive one";
	else if (sc.mechanism === "none") coldReason = "the model caches nothing (assumed)";
	else if (P < sc.minTokens) coldReason = `prefix ${P} tokens < cache minimum ${sc.minTokens}`;
	else if (ttl !== null && i.secondsSinceLastCall > ttl) coldReason = `idle ${Math.round(i.secondsSinceLastCall)} s > cache lifetime ${ttl} s`;
	const warm = coldReason === null;

	const assumptions: string[] = [];
	if (warm && ttl === null) assumptions.push(`cache lifetime not published (${sc.mechanism}, best effort): assumed warm after ${Math.round(i.secondsSinceLastCall ?? 0)} s; cold case logged as worst`);
	const premiumUnknown = sc.writePremium === "unknown" || i.to?.price.cache.writePremium === "unknown";
	if (premiumUnknown) assumptions.push("write premium not published: best case bills uncached tokens at input, worst case at 1.25x input");

	const stayEffort = i.from?.effort ?? i.to!.effort;
	const stayCached = warm ? cacheableTokens(stayPrice, P, N) : 0;
	const stay = callCost(stayPrice, stayCached, P + N - stayCached, O);

	let switchTo: SwitchEstimate["switchTo"] = null;
	let premium: number | null = null;
	let saving: number | null = null;
	let payback: number | null = null;
	let worstSwitch: CallCost | null = null;
	if (i.to && i.from && i.to.price.model !== i.from.price.model) {
		const K = i.compactedSinceLastCall ? 0 : Math.min(P, Math.max(0, Math.round(i.toWarmTokens ?? 0)));
		const Kc = cacheableTokens(i.to.price, K, P + N - K);
		const first = callCost(i.to.price, Kc, P + N - Kc, O);
		switchTo = { model: i.to.price.model, effort: i.to.effort, cost: first, warmTokens: Kc };
		premium = first.usd - stay.usd;
		const steadyOf = (p: Price) => { const c = cacheableTokens(p, P, N); return callCost(p, c, P + N - c, O).usd; };
		saving = steadyOf(i.from.price) - steadyOf(i.to.price);
		if (premium <= 0) payback = 0;
		else if (saving <= 0) payback = null;
		else payback = Math.ceil(premium / saving);
		worstSwitch = callCost(i.to.price, 0, P + N, O, true);
	}

	let worst: SwitchEstimate["worst"] = null;
	if (assumptions.length) {
		const worstStay = callCost(stayPrice, 0, P + N, O, true);
		worst = { stay: worstStay, switchTo: worstSwitch, switchPremiumUsd: worstSwitch ? worstSwitch.usd - worstStay.usd : null };
	}

	return {
		prefixTokens: P,
		newTokens: N,
		expectedOutputTokens: O,
		cacheWarm: warm,
		cacheAgeSec: i.secondsSinceLastCall,
		cacheTtlSec: ttl,
		coldReason,
		assumption: assumptions.length ? assumptions.join("; ") : null,
		stay: { model: stayPrice.model, effort: stayEffort, cost: stay },
		switchTo,
		worst,
		switchPremiumUsd: premium,
		perCallSavingUsd: saving,
		paybackCalls: payback,
	};
}
