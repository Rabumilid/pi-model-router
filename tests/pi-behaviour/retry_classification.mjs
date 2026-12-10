// Runs Pi's own retry classification over the provider errors we saw this week.
// Usage: node tests/pi-behaviour/retry_classification.mjs <path to pi-coding-agent>/dist/bundle/chunks/<chunk>.js
// (the chunk that defines NON_RETRYABLE_PROVIDER_LIMIT_ERROR_PATTERN; in 1.8.0: chunk-KBNQNV33.js)
import { readFileSync } from "node:fs";
const s = readFileSync(process.argv[2], "utf8");
const grab = (name) => {
	let i = s.indexOf(name);
	if (name.startsWith("RETRY")) while (s.slice(i - 4, i) === "NON_") i = s.indexOf(name, i + 1);
	i += name.length;
	const ends = [s.indexOf('"])', i), s.indexOf("'])", i)].filter((x) => x > 0);
	return (0, eval)(s.slice(i, Math.min(...ends) + 2));
};
const non = new RegExp(grab("NON_RETRYABLE_PROVIDER_LIMIT_ERROR_PATTERN=buildProviderErrorPattern(").join("|"), "i");
const ret = new RegExp(grab("RETRYABLE_PROVIDER_ERROR_PATTERN=buildProviderErrorPattern(").join("|"), "i");
const seen = [
	`402 {"type":"error","error":{"type":"insufficient_balance_error","message":"insufficient balance (1008)"}}`,
	`429: {"message":"Provider returned error","code":429}`,
	`Connection error.: Client network socket disconnected before secure TLS connection was established (ECONNRESET)`,
	// Observed 2026-12-07 by the original author of this repository:
	`429: {"message":"Rate limit exceeded: free-models-per-day. Add 10 credits to unlock 1000 free model requests per day","code":429}`,
	// Anthropic, in the SDK's "<status> <body>" form (not received by us yet; pages opened 2026-12-07):
	// (a) tier spend cap: the body is the example printed on the rate-limits page, verbatim.
	`429 {"type":"error","error":{"type":"rate_limit_error","message":"You have reached your API usage limits: your organization has crossed its monthly API usage threshold, set based on your organization's API tier. You will regain access on 2026-09-01 at 00:00 UTC.","details":{"error_code":"enforced_spend_limit_reached"}}}`,
	// (b) self-set spend limit: status, type and the message's opening words are documented; the date sentence is ours.
	`400 {"type":"error","error":{"type":"invalid_request_error","message":"You have reached your specified API usage limits. You will regain access on 2027-01-01 at 00:00 UTC."}}`,
	// (c) a per-minute rate limit: status and type documented; the message text is ours.
	`429 {"type":"error","error":{"type":"rate_limit_error","message":"This request would exceed the rate limit for your organization of 400,000 input tokens per minute."}}`,
	// (d) billing problem (errors page): status and type documented; the message is the page's description.
	`402 {"type":"error","error":{"type":"billing_error","message":"There's an issue with your billing or payment information."}}`,
];
for (const m of seen) console.log(non.test(m) ? "non-retryable limit" : ret.test(m) ? "retryable" : "neither -> not retried, run ends", "|", m);
