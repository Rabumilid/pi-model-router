/**
 * Rebuild the end-of-task receipt for held-out trials that have none.
 *
 *   node eval/rebuild_receipts.ts
 *
 * The plugin writes receipt.json at `agent_settled`. When Harbor stops Pi at its time limit, Pi is
 * killed first and no receipt is written (KNOWN_GAPS.md). This script runs the plugin's own
 * buildReceipt() over the trial's decisions.jsonl and writes, next to it,
 *   receipt.rebuilt.json and receipt.rebuilt.txt
 * The originals in runs/ are not changed; a trial that has receipt.json is skipped.
 *
 * Differences from a receipt written live: prices are those in plugin/src/prices.ts now (plugin
 * 2.3.1, Nemotron priced; the live 2.3.0 receipts priced it at $0), provider attempts are counted
 * from the decision records' `attempts` field, and the wall clock runs from the first to the last
 * decision record.
 */
import { readdirSync, readFileSync, existsSync, writeFileSync, statSync } from "node:fs";
import { join, resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { buildReceipt, receiptText } from "../plugin/src/receipt.ts";
import { POOL_PRICES, priceFromCatalog } from "../plugin/src/prices.ts";
import { loadPolicy } from "../plugin/src/policy.ts";
import type { DecisionRecord } from "../plugin/src/types.ts";

const REPO = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const policy = loadPolicy(join(REPO, "policy", "routing-policy.yaml"));
const price = (k: string) => (POOL_PRICES[k] ? priceFromCatalog(undefined, k) : null);
const JOB = /^(?:heldout|shared)-([A-Z])-(.+?)(-fill\d+)?$/;

let written = 0, skipped = 0;
for (const job of readdirSync(join(REPO, "runs")).sort()) {
	const m = JOB.exec(job);
	if (!m) continue;
	const jdir = join(REPO, "runs", job);
	if (!statSync(jdir).isDirectory()) continue;
	for (const trial of readdirSync(jdir)) {
		if (!statSync(join(jdir, trial)).isDirectory()) continue;
		const dir = join(jdir, trial, "agent", "copperline");
		const dec = join(dir, "decisions.jsonl");
		if (!existsSync(dec)) continue;
		if (existsSync(join(dir, "receipt.json"))) { skipped++; continue; }
		const recs = readFileSync(dec, "utf8").split("\n").filter((l) => l.trim()).map((l) => JSON.parse(l)) as DecisionRecord[];
		if (!recs.length) continue;
		const byStatus: Record<string, number> = {};
		let total = 0;
		for (const r of recs as unknown as { attempts?: (number | string)[] }[]) for (const s of r.attempts ?? []) { byStatus[String(s)] = (byStatus[String(s)] ?? 0) + 1; total++; }
		const first = recs[0]!, last = recs[recs.length - 1]!;
		const routing = recs.some((r) => (r as unknown as { mode?: string }).mode === "routed") ? "on" : "off";
		const receipt = buildReceipt(recs, {
			config: m[1]!, taskId: m[2]!, policyVersion: (first as unknown as { policy_version: string }).policy_version,
			engine: (first as unknown as { engine?: { name?: string } }).engine?.name ?? "rules", routing,
			providerAttempts: { total, byStatus },
			pinnedPrice: price(policy.pinned_model)!, prices: price,
			startedAt: Date.parse(first.ts), endedAt: Date.parse(last.ts) + ((last.actual?.durationMs as number | null) ?? 0),
		});
		const note = "REBUILT after the run by eval/rebuild_receipts.ts from decisions.jsonl (Harbor stopped Pi at its time limit before the live receipt was written). Prices: plugin 2.3.1.";
		writeFileSync(join(dir, "receipt.rebuilt.json"), JSON.stringify({ note, ...receipt }, null, 2) + "\n");
		writeFileSync(join(dir, "receipt.rebuilt.txt"), `${note}\n${receiptText(receipt)}\n`);
		written++;
	}
}
console.log(`rebuilt ${written} receipts; ${skipped} trials already had one`);
