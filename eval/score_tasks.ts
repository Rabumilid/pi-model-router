// Offline check, no model calls: what the rules engine and the floors decide at the start of
// each task, from the task text alone (Harbor hands instruction.md to Pi as the first message).
//   node eval/score_tasks.ts tasks/tuning.txt   (task packages must be in Harbor's cache:
//   harbor download swe-rebench/<task> --cache)
import { readFileSync, readdirSync, existsSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { computeFeatures, type Msg } from "../plugin/src/features.ts";
import { RulesEngine } from "../plugin/src/engines/rules.ts";
import { decide, loadPolicy, matchFloor } from "../plugin/src/policy.ts";
import { initialState, type Choice } from "../plugin/src/types.ts";
import { estimateSwitch } from "../plugin/src/switchcost.ts";
import { priceFromCatalog } from "../plugin/src/prices.ts";

const list = process.argv[2] ?? "tasks/tuning.txt";
const policy = loadPolicy(process.env.COPPERLINE_POLICY ?? "policy/routing-policy.yaml");
const cache = join(homedir(), ".cache", "harbor", "tasks", "packages", "swe-rebench");
const engine = new RulesEngine();
const priceOf = (t: "cheap" | "strong") => priceFromCatalog(undefined, policy.tiers[t].model);
const rows: string[] = [];
const tiers: Record<string, number> = {};
for (const task of readFileSync(list, "utf8").split(/\r?\n/).map((s) => s.trim()).filter((s) => s && !s.startsWith("#"))) {
	const dir = join(cache, task);
	if (!existsSync(dir)) { rows.push(`| ${task} | not in cache | | | | |`); continue; }
	const digest = readdirSync(dir)[0];
	const text = readFileSync(join(dir, digest, "instruction.md"), "utf8");
	const messages: Msg[] = [{ role: "user", content: [{ type: "text", text }] as never }];
	const features = computeFeatures(messages, { anchorCall: 0, now: Date.now() });
	const advice = await engine.suggest({ taskText: text, features, current: null, reason: "user", level: "session" });
	const d = decide(policy, { reason: "user", level: "session", previous: null, advice, features, state: initialState(), estimate: (from: Choice | null, to: Choice) => estimateSwitch({
		prefixTokens: features.lastPromptTokens, newTokens: features.newTokensSinceLastCall,
		expectedOutputTokens: features.avgOutputTokens, secondsSinceLastCall: features.secondsSinceLastCall,
		compactedSinceLastCall: false,
		from: from ? { price: priceOf(from.tier), effort: from.effort } : null,
		to: { price: priceOf(to.tier), effort: to.effort }, effortChanging: false,
	}) });
	const floor = matchFloor(policy, text);
	tiers[d.choice.tier] = (tiers[d.choice.tier] ?? 0) + 1;
	rows.push(`| ${task} | ${text.length} | ${advice.rationale.replace(/\|/g, "/")} | ${advice.tier} (${advice.confidence}) | ${floor?.name ?? "-"} | ${d.choice.tier}/${d.choice.effort} (${d.rule}) |`);
}
console.log(`policy ${policy.version}\n`);
console.log("| Task | Chars | Engine rationale | Advice | Floor from text | First call |\n|---|---|---|---|---|---|");
console.log(rows.join("\n"));
console.log(`\nFirst-call tiers: ${JSON.stringify(tiers)}`);
