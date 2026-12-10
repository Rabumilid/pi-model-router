// Shared types for the Copperline router. Pure TypeScript: no Pi imports, so the
// policy, engines and switch-cost model can be unit-tested without Pi.

export type Tier = "cheap" | "strong";
export const TIERS: readonly Tier[] = ["cheap", "strong"];

export type Effort = "low" | "medium" | "high";
export const EFFORTS: readonly Effort[] = ["low", "medium", "high"];

export function tierRank(t: Tier): number {
	return TIERS.indexOf(t);
}
export function effortRank(e: Effort): number {
	return EFFORTS.indexOf(e);
}
export function maxTier(a: Tier, b: Tier): Tier {
	return tierRank(a) >= tierRank(b) ? a : b;
}
export function maxEffort(a: Effort, b: Effort): Effort {
	return effortRank(a) >= effortRank(b) ? a : b;
}

/** Where a routing decision is made. */
export type RouteLevel = "session" | "subtask";

/** Why a request is made (Pi's ModelRouteRequest.reason, plus our own sub-task level). */
export type RouteReason = "user" | "continuation" | "retry" | "direct" | "subtask";

export interface Choice {
	tier: Tier;
	effort: Effort;
}

/** Per-million-token prices, as in Pi's model catalog (`model.cost`). */
export interface PriceTier {
	inputTokensAbove: number;
	input: number;
	output: number;
	cacheRead: number;
	cacheWrite: number;
}
/** How a provider caches a repeated prompt prefix. */
export type CacheMechanism = "implicit" | "explicit" | "none";

/** What we know (and do not know) about one model's prompt cache. Unknowns stay unknown:
 * the switch-cost model then logs a best and a worst case instead of guessing. */
export interface CacheProfile {
	mechanism: CacheMechanism;
	/** A prompt shorter than this is never cached. */
	minTokens: number;
	/** Share of the input price saved on a cached token (0.95 = cached tokens cost 5% of input). */
	readDiscount: number;
	/** Extra charge for writing a cache entry: 0 = none (documented), "unknown" = not published. */
	writePremium: 0 | "unknown";
	/** Seconds an entry is guaranteed to live; null = not published or best effort only. */
	lifetimeSec: number | null;
	/** Whether a reasoning-effort change keeps the cached prefix. */
	effortChangeKeepsCache: boolean;
	/** Trailing tokens of every request always billed at the input rate (Gemini 4: 2,050). */
	uncachedTailTokens: number;
	/** Source alias (interim/SOURCES.md) and the date it was read. */
	source: string;
}

export interface Price {
	model: string; // provider/id
	/** Reference prices per million tokens (what the call would cost on the paid tier). */
	input: number;
	output: number;
	cacheRead: number;
	/** Per-token price of writing the cache; 0 = no write charge (uncached tokens bill at `input`). */
	cacheWrite: number;
	tiers?: PriceTier[];
	cache: CacheProfile;
	/** Date the reference prices were checked (YYYY-MM-DD). */
	refDate: string;
	/** Where the prices came from. */
	source: string;
}

/** Features of the session so far. Computed from the transcript, never from free text alone. */
export interface SessionFeatures {
	// --- the task text ---
	taskChars: number;
	taskPathsMentioned: number;
	taskHasTraceback: boolean;
	taskCodeBlocks: number;
	taskHardKeywords: string[];
	taskEasyKeywords: string[];
	// --- the run so far ---
	calls: number; // assistant responses so far in this task
	callsSinceAnchor: number; // assistant responses since the last routing change
	failedCommandsInARow: number;
	failingTestRunsInARow: number;
	maxSameFileEdits: number;
	maxSameFileEditsPath: string | null;
	callsWithoutProgress: number;
	testsPassAfterFailure: boolean;
	callsSinceTestsPassed: number;
	quietCallsWithProgress: number;
	successfulEdits: number;
	testRuns: number;
	// --- cost / cache state ---
	lastPromptTokens: number; // input + cacheRead + cacheWrite of the latest response
	lastOutputTokens: number;
	newTokensSinceLastCall: number; // estimated tokens appended since the latest response
	avgOutputTokens: number;
	secondsSinceLastCall: number | null;
	spentUsd: number;
	recentLatenciesSec: number[];
	/** Text the floors are matched against: task text + every tool-call argument. */
	floorHaystack: string;
}

export interface EngineInput {
	taskText: string;
	features: SessionFeatures;
	current: Choice | null;
	reason: RouteReason;
	level: RouteLevel;
}

export interface EngineAdvice {
	engine: string;
	tier: Tier;
	effort: Effort;
	confidence: number; // 0..1
	rationale: string;
	latencyMs: number;
	costUsd: number;
	error?: string;
}

/** A decision engine suggests; it never decides. See policy.ts for who decides. */
export interface DecisionEngine {
	readonly name: string;
	readonly usesLLM: boolean;
	suggest(input: EngineInput): Promise<EngineAdvice>;
}

export interface CallCost {
	usd: number;
	cachedReadTokens: number;
	writtenTokens: number;
	uncachedTokens: number;
	outputTokens: number;
}

export interface SwitchEstimate {
	prefixTokens: number; // tokens the next request will carry before its new content
	newTokens: number;
	expectedOutputTokens: number;
	cacheWarm: boolean;
	cacheAgeSec: number | null;
	/** The cache lifetime the estimate used; null = not published (see `assumption`). */
	cacheTtlSec: number | null;
	coldReason: string | null;
	/** What the estimate assumed where the provider publishes nothing; null = nothing assumed. */
	assumption: string | null;
	stay: { model: string; effort: Effort; cost: CallCost };
	switchTo: { model: string; effort: Effort; cost: CallCost; warmTokens?: number } | null;
	/** The other end of the range when the cache state or write cost is unknown (cache cold,
	 * unknown write premium at its assumed worst). The decision uses `stay`/`switchTo`. */
	worst: { stay: CallCost; switchTo: CallCost | null; switchPremiumUsd: number | null } | null;
	/** Extra cost of the first call after switching, compared with staying. */
	switchPremiumUsd: number | null;
	/** Saving per later call once the new model's cache is warm (positive = target is cheaper). */
	perCallSavingUsd: number | null;
	/** Calls needed to earn back the premium. 0 = pays immediately, null = never. */
	paybackCalls: number | null;
}

export interface RouterState {
	mode: "on" | "off";
	choice: Choice | null;
	modelSwitches: number;
	effortChanges: number;
	callsAtLastModelSwitch: number;
	anchorCall: number; // call index from which step signals are counted
	floorName: string | null;
	floorTier: Tier | null;
	floorEffort: Effort | null;
	stepDownsDone: number;
	/** Tiers whose provider refused for the rest of the day/account (e.g. a daily free quota). */
	unavailableTiers: Tier[];
	/** Consecutive retries Pi has made on one tier after one HTTP status (policy section 9). */
	retryStreak: { tier: Tier; status: number; count: number } | null;
}

export function initialState(): RouterState {
	return {
		mode: "on",
		choice: null,
		modelSwitches: 0,
		effortChanges: 0,
		callsAtLastModelSwitch: 0,
		anchorCall: 0,
		floorName: null,
		floorTier: null,
		floorEffort: null,
		stepDownsDone: 0,
		unavailableTiers: [],
		retryStreak: null,
	};
}
