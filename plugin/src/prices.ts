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
//    No caching documentation among our sources, so no cache is assumed; observation
//    O2 logs what NVIDIA actually reports. Reference price: [TODO-ME].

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

const NO_CACHE_ASSUMED: CacheProfile = {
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
	"nvidia/nvidia/nemotron-3-ultra-550b-a55b": {
		// [TODO-ME: reference input and output price per 1M tokens, its source and date.
		// Input must be <= $0.50 for the brief's 3x rule against Gemini 4 Hydrogen's $1.50.]
		input: 0, output: 0, cacheRead: 0, cacheWrite: 0,
		cache: NO_CACHE_ASSUMED,
		refDate: "[TODO-ME]",
		source: "[TODO-ME: reference price source]; actual spend $0 (NVIDIA Developer Program)",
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
