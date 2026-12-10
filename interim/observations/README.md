# Observations O1-O3

Scripts for you to run inside the sandbox container. They make real model calls on your keys;
nothing here has been run yet, and no result is written by anyone but the scripts. Raw logs go
to `interim/observations/raw/`. Cite a result in WORLD.md and the incidents as
`[observed: interim/observations/raw/<path>]` only after you have read it.

Every script loads `obs-probe.ts`, which logs what Pi did per request: the HTTP status of each
response, every assistant message's full `usage` (including `cacheRead`, which is where Pi puts
the provider's cached-token count), `setModel` return values, compaction events. It never logs
the prompt or a key. Scripts that also load the plugin (as observer, `COPPERLINE_ROUTER=off`, or
routing on in O1b) leave its `decisions.jsonl`, `events.jsonl`, `receipt.*` and `route.txt` (the
same text `/route` shows) in a `trace/` folder.

## Before you start

- Build the image once: `docker build -t copperline-pi-sandbox:1.8.0 docker/pi-sandbox`.
- `npm --prefix plugin ci` on the host (the plugin needs `plugin/node_modules/yaml`).
- Load the keys into your shell from `.env` (from the repository root, Git Bash):
  `set -a; . ./.env; set +a`

## O1: `pi.setModel` for model B without its key

Question: does `pi.setModel` return `false` without `NVIDIA_API_KEY`, and what do the plugin's
records and `route.txt` say when the router picks B without its key? Pass ONLY the Gemini key:

```sh
MSYS_NO_PATHCONV=1 docker run --rm -e GEMINI_API_KEY \
  -v "$PWD:/opt/copperline-router:ro" -v "$PWD/interim/observations/raw:/out" \
  --entrypoint sh copperline-pi-sandbox:1.8.0 /opt/copperline-router/interim/observations/o1_setmodel_nokey.sh
```

- `raw/o1/a/probe.jsonl`: the `setModel` line (`found_in_registry`, `returned`), the next
  request's `selected` and `answered_by`, and `setThinkingLevel` (`asked` vs `got`).
- `raw/o1/b/`: `trace/decisions.jsonl` (`chosen` vs `actual`), `trace/route.txt`,
  `pi-stderr.txt` (an error from the plugin's `findModel` or from Pi, if any).

**O1c, manual (`/route off` when the pinned model has no key).** Pi's print mode is not known to
run extension commands, so do this one by hand. Start the container interactively with ONLY the
NVIDIA key, so the pinned model (Hydrogen) has none:

```sh
MSYS_NO_PATHCONV=1 docker run --rm -it -e NVIDIA_API_KEY -e COPPERLINE_TRACE_DIR=/out/o1/c/trace \
  -v "$PWD:/opt/copperline-router:ro" -v "$PWD/interim/observations/raw:/out" \
  --entrypoint pi copperline-pi-sandbox:1.8.0 -e /opt/copperline-router/plugin/src/index.ts \
  --provider google --model copperline-router
```

Type `/route off`, note the message Pi shows (copy it to `raw/o1/c/notes.txt`), type
`/route receipt`, then exit. `raw/o1/c/trace/events.jsonl` holds the `routing_off` event with `ok`.
[TODO-ME: Pi may refuse to start with the router selected when the google provider has no key;
if so, write what it printed into `raw/o1/c/notes.txt`. That is the observation.]

## O2: the same ~33K-token prefix twice to Gemini, then to B

Question: what cached-token counts do Gemini and NVIDIA report for an identical prefix, and what
does a switch mid-session do to them? Pass both keys:

```sh
MSYS_NO_PATHCONV=1 docker run --rm -e GEMINI_API_KEY -e NVIDIA_API_KEY -e SLEEP_BETWEEN=0 \
  -v "$PWD:/opt/copperline-router:ro" -v "$PWD/interim/observations/raw:/out" \
  --entrypoint sh copperline-pi-sandbox:1.8.0 /opt/copperline-router/interim/observations/o2_cache_switch.sh
```

- `raw/o2/a-hydrogen-1`, `b-hydrogen-2`: the same request twice; compare `cacheRead` (the second
  is where an implicit cache hit would show).
- `raw/o2/c-nemotron`: the same prompt on NVIDIA; any `cacheRead` here says whether NVIDIA caches.
- `raw/o2/d-in-session-switch`: Hydrogen for two tool calls, then B; `cacheRead` per call before
  and after the switch, and the plugin's estimate for each call in `trace/decisions.jsonl`.
- Rerun with `-e SLEEP_BETWEEN=600` (and other gaps) to see whether a hit survives an idle gap.
  Gemini publishes no lifetime, so any gap you test is an observation, not a rule.

## O3: a compaction mid-session

Question: does the call after a compaction read anything from cache, and does the plugin's
estimate call it cold? Pass the Gemini key:

```sh
MSYS_NO_PATHCONV=1 docker run --rm -e GEMINI_API_KEY \
  -v "$PWD:/opt/copperline-router:ro" -v "$PWD/interim/observations/raw:/out" \
  --entrypoint sh copperline-pi-sandbox:1.8.0 /opt/copperline-router/interim/observations/o3_compact.sh
```

- `raw/o3/probe.jsonl`: `compact_requested`, then `session_compact` (or `compact_error`), and the
  `cacheRead` of the calls before and after it.
- `raw/o3/trace/events.jsonl` (`compaction`) and `decisions.jsonl` (`estimate.cacheWarm`,
  `estimate.coldReason` on the call after it).
- **O3 fallback.** The probe calls the documented `ctx.compact()` while the agent is running. If
  `probe.jsonl` shows no `session_compact`, run Pi interactively in the container (as in O1c, with
  `-e GEMINI_API_KEY`, `-e OBS_PREFIX_FILE=/out/o3/prefix.txt -e OBS_LOG=/out/o3/manual-probe.jsonl`
  and a second `-e /opt/copperline-router/interim/observations/obs-probe.ts`), ask for two
  commands, type `/compact`, ask for two more. [TODO-ME: whether the fallback was needed.]

## Read the logs

```sh
python -I interim/observations/show.py interim/observations/raw/o2
```

prints each call's model, thinking level, `input`, `cacheRead`, `cacheWrite` and `output`, and the
other probe events. It reads only. Results: [TODO-ME: yours, after reading the raw logs].
