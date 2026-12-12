// Price sheet and cache profiles for the model pool.
//
// Actual spend in this project is $0 (both models run on free tiers). Every price
// here is a REFERENCE price: what the same tokens would cost on the provider's paid
// tier, so receipts and estimates show a reference spend, labelled an estimate.
// Pi's own catalog is not used for prices: it prices free-tier access at $0.
//
// Each model has a cache profile (types.ts CacheProfile). Where a provider publishes
// nothing (lifetime, write cost), the profile says "unknown" and switchcost.ts logs a
// best and a worst case instead of assuming one. Sources by alias: interim/SOURCES.md.
//
//  - google/gemini-4-hydrogen ("Gemini pricing", "Gemini caching", both read 2026-12-10):
//    implicit caching only, on by default, "no guaranteed retention window or cost
//    savings"; best-effort lifetime up to 24 h (not a guarantee, so lifetime = unknown);
//    minimum 4,096 input tokens; cached input 95% cheaper; "no storage fees and no
//    cache-write surcharges"; "Changing thinking_level invalidates 100% of your cache";
//    Gemini 4 bills at least the last 2,050 tokens of every request at the input rate.
//  - nvidia/nvidia/nemotron-3-ultra-550b-a55b: NVIDIA Developer Program free access.
//    No caching documentation among our sources; until plugin 2.3.1 no cache was assumed and the
//    reference price was a $0 placeholder. Observed on the held-out runs: 95% of input tokens were
//    cache reads. Reference price from 2.3.1: DeepInfra's list, $0.50 / $2.20 / $0.10 cached.
//  - nvidia/moonshotai/kimi-k3.1-pro (strong tier from policy 2.4.0, 2026-12-12): served free by
//    NVIDIA's API, which reported cache reads for 82% of its input tokens on the held-out runs (none in our short probe). Reference price = Moonshot's own
//    list price for kimi-k3.1-pro, $2.00 in / $10.00 out / $0.20 cached input per 1M tokens, no
//    context tiers ("Kimi K3.1 Pro pricing", qcode.cc summary of platform.kimi.ai, read
//    2026-12-12; secondary source). Cache-write price: sources disagree, so "unknown".

import type { CacheProfile, Price, PriceTier } from "./types.ts";

/** Minimal shape of a Pi catalog model (kept for callers that pass one; prices come from POOL_PRICES). */
export interface CatalogModel {
	provider: string;
	id: string;
	cost?: { input: number; output: number; cacheRead: number; cacheWrite: number; tiers?: PriceTier[] };
}

/** Write premium assumed for the WORST case when a provider does not publish one:
 * 1.25x input, the 5-minute write rate published in "Prompt caching prices A". */
export const ASSUMED_WORST_WRITE_MULTIPLIER = 1.25;

const GEMINI_4_CACHE: CacheProfile = {
	mechanism: "implicit",
	minTokens: 4096,
	readDiscount: 0.95,
	writePremium: 0,
	lifetimeSec: null,
	effortChangeKeepsCache: false,
	uncachedTailTokens: 2050,
	source: "Gemini caching (read 2026-12-10)",
};

const KIMI_CACHE: CacheProfile = {
	mechanism: "implicit",
	minTokens: 0,
	readDiscount: 0.9,
	writePremium: "unknown",
	lifetimeSec: null,
	effortChangeKeepsCache: false,
	uncachedTailTokens: 0,
	source: "Kimi K3.1 Pro pricing (qcode.cc, read 2026-12-12): cached input $0.20 vs $2.00; write price and lifetime not confirmed",
};

// Observed, not documented: on the held-out runs NVIDIA reported cache reads for 95% of Nemotron's
// input tokens. Minimum prefix, lifetime and write price are not published, so they stay unknown.
const NEMOTRON_CACHE: CacheProfile = {
	mechanism: "implicit",
	minTokens: 0,
	readDiscount: 0.8,
	writePremium: "unknown",
	lifetimeSec: null,
	effortChangeKeepsCache: false,
	uncachedTailTokens: 0,
	source: "observed on NVIDIA's API (held-out runs 2026-12-11/12: 95% of input tokens read from cache); price ratio from DeepInfra's list",
};

/** A model that caches nothing (kept for models with no caching evidence, and for tests). */
export const NO_CACHE_ASSUMED: CacheProfile = {
	mechanism: "none",
	minTokens: 0,
	readDiscount: 0,
	writePremium: 0,
	lifetimeSec: null,
	effortChangeKeepsCache: false,
	uncachedTailTokens: 0,
	source: "no caching documentation among our sources; none assumed (to check in observation O2)",
};

/** Reference prices per million tokens for the pool. A model not listed here has no price. */
export const POOL_PRICES: Record<string, Omit<Price, "model">> = {
	"google/gemini-4-hydrogen": {
		input: 1.5, output: 7.5, cacheRead: 0.075, cacheWrite: 0,
		cache: GEMINI_4_CACHE,
		refDate: "2026-12-10",
		source: "Gemini pricing, paid Standard tier (reference only; actual spend $0 on the free tier)",
	},
	"nvidia/moonshotai/kimi-k3.1-pro": {
		input: 2.0, output: 10.0, cacheRead: 0.2, cacheWrite: 0,
		cache: KIMI_CACHE,
		refDate: "2026-12-12",
		source: "Moonshot list price for kimi-k3.1-pro via qcode.cc (reference only; actual spend $0 on NVIDIA's free API)",
	},
	"nvidia/nvidia/nemotron-3-ultra-550b-a55b": {
		// Plugin 2.3.1 (2026-12-12, after the held-out runs, which priced it at $0): DeepInfra's
		// listing, $0.50 in / $2.20 out / $0.10 cached per 1M (pricepertoken.com, read 2026-12-12;
		// secondary). A quarter of Kimi's input price, inside the brief's "at most a third" rule.
		input: 0.5, output: 2.2, cacheRead: 0.1, cacheWrite: 0,
		cache: NEMOTRON_CACHE,
		refDate: "2026-12-12",
		source: "DeepInfra list price via pricepertoken.com (reference only; actual spend $0 on NVIDIA's free API)",
	},
};

/** The price of `key`. Reference prices come from POOL_PRICES only; the catalog argument is
 * accepted for compatibility and ignored, so an unpriced model fails loudly instead of
 * silently costing $0. */
export function priceFromCatalog(_m: CatalogModel | undefined, key: string): Price {
	const p = POOL_PRICES[key];
	if (!p) throw new Error(`No reference price for ${key}: add it to POOL_PRICES in plugin/src/prices.ts`);
	return { model: key, ...p };
}

/** The price row that applies to a request carrying `promptTokens` input tokens. */
export function rateFor(p: Price, promptTokens: number): { input: number; output: number; cacheRead: number; cacheWrite: number } {
	let rate = { input: p.input, output: p.output, cacheRead: p.cacheRead, cacheWrite: p.cacheWrite };
	for (const t of p.tiers ?? []) {
		if (promptTokens > t.inputTokensAbove) rate = { input: t.input, output: t.output, cacheRead: t.cacheRead, cacheWrite: t.cacheWrite };
	}
	return rate;
}

/** Price per token of prompt tokens not read from cache. With a known write charge that is
 * `cacheWrite` (or `input` when there is none). With an unknown premium, the best case is
 * `input` and the worst case is `input` x ASSUMED_WORST_WRITE_MULTIPLIER. */
export function writeRate(r: { input: number; cacheWrite: number }, premium: 0 | "unknown" = 0, worst = false): number {
	if (premium === "unknown") return worst ? r.input * ASSUMED_WORST_WRITE_MULTIPLIER : r.input;
	return r.cacheWrite > 0 ? r.cacheWrite : r.input;
}

/** USD for a usage record, priced with our sheet (used to check Pi's usage.cost). */
export function priceUsage(p: Price, u: { input: number; output: number; cacheRead: number; cacheWrite: number }): number {
	const prompt = u.input + u.cacheRead + u.cacheWrite;
	const r = rateFor(p, prompt);
	return (u.input * r.input + u.output * r.output + u.cacheRead * r.cacheRead + u.cacheWrite * r.cacheWrite) / 1e6;
}
