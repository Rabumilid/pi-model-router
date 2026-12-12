// Cross-model history repair for Gemini requests.
//
// Found in tuning run tuning-D-20261210T153706Z (scrapy__scrapy-7255): after 24 calls on Nemotron the
// router stepped up to Gemini 4 Hydrogen, and Google answered 400 INVALID_ARGUMENT "Function call is
// missing a thought_signature in functionCall parts". Pi (pi-ai 1.8.0, transform-messages.js and
// google-shared.js) drops thought signatures from tool calls another model made, which is right (they
// are only valid for the model that wrote them), but Gemini then refuses the history. Pi does not retry
// a 400, so the session ended on the switch: every mid-task step-up to Hydrogen failed.
//
// Google's thought-signature documentation gives a placeholder for function calls that a Gemini model
// did not produce (for example, history moved over from another model): "skip_thought_signature_validator".
// Gemini needs the signature on the first functionCall part of each model turn. This rewrites only model
// turns where no part carries a signature (i.e. turns another model wrote); turns Gemini wrote keep their
// own signatures untouched. Nothing else in the payload changes, so Pi's context handling is left alone.

export const PLACEHOLDER_SIGNATURE = "skip_thought_signature_validator";

interface Part { functionCall?: unknown; thoughtSignature?: string; [k: string]: unknown }
interface Content { role?: string; parts?: Part[] }

/** Returns a patched copy of a Gemini generateContent payload and the number of turns patched,
 *  or null when the payload is not a Gemini payload or needs no change. */
export function patchForeignFunctionCalls(payload: unknown): { payload: unknown; patched: number } | null {
	if (!payload || typeof payload !== "object") return null;
	const contents = (payload as { contents?: unknown }).contents;
	if (!Array.isArray(contents)) return null;
	let patched = 0;
	const next = contents.map((c: Content) => {
		if (c?.role !== "model" || !Array.isArray(c.parts)) return c;
		if (c.parts.some((p) => p && typeof p.thoughtSignature === "string" && p.thoughtSignature)) return c;
		const first = c.parts.findIndex((p) => p && p.functionCall);
		if (first < 0) return c;
		patched += 1;
		return { ...c, parts: c.parts.map((p, i) => (i === first ? { ...p, thoughtSignature: PLACEHOLDER_SIGNATURE } : p)) };
	});
	if (patched === 0) return null;
	return { payload: { ...(payload as object), contents: next }, patched };
}
