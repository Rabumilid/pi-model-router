# Decision records

Written by `eval/assemble_traces.py` from `runs/`. One file per trial, one record per routing decision (schema `copperline-router/decision/v1`, `plugin/src/trace.ts`), with `outcome` filled in from Harbor's verifier. Trials marked not counted are left out of pass rates (agent never ran, or Pi's session ended on a provider or network error).

| Split | Config | Task | Trial | Records | Plugin | Policy | Reward | Counted | File |
|---|---|---|---|---|---|---|---|---|---|
| heldout | A | ArcadeData__arcadedb-4411 | D4Rvyeo | 41 | 2.3.0 | 2.4.1 | 1.0 | yes | traces/heldout/A/ArcadeData__arcadedb-4411/ArcadeData__arcadedb-4411__D4Rvyeo.jsonl |
| heldout | A | Gentleman-Programming__gentle-ai-595 | LMqGR8m | 52 | 2.3.0 | 2.4.1 | 1.0 | yes | traces/heldout/A/Gentleman-Programming__gentle-ai-595/Gentleman-Programming__gentle-ai__LMqGR8m.jsonl |
| heldout | A | cloudflare__vinext-1574 | SgxUvcB | 30 | 2.3.0 | 2.4.1 | 0.0 | yes | traces/heldout/A/cloudflare__vinext-1574/cloudflare__vinext-1574__SgxUvcB.jsonl |
| heldout | A | fallow-rs__fallow-821 | PLqswZ4 | 53 | 2.3.0 | 2.4.1 | 0.0 | yes | traces/heldout/A/fallow-rs__fallow-821/fallow-rs__fallow-821__PLqswZ4.jsonl |
| heldout | A | gleam-lang__gleam-5798 | zcWxBer | 64 | 2.3.0 | 2.4.1 | 0.0 | yes | traces/heldout/A/gleam-lang__gleam-5798/gleam-lang__gleam-5798__zcWxBer.jsonl |
| heldout | A | intellectronica__ruler-556 | RdockgF | 53 | 2.3.0 | 2.4.1 | 1.0 | yes | traces/heldout/A/intellectronica__ruler-556/intellectronica__ruler-556__RdockgF.jsonl |
| heldout | A | kestra-io__kestra-16067 | fNqbv5x | 42 | 2.3.0 | 2.4.1 | 0.0 | yes | traces/heldout/A/kestra-io__kestra-16067/kestra-io__kestra-16067__fNqbv5x.jsonl |
| heldout | A | marimo-team__marimo-9754 | EThJwTq | 65 | 2.3.0 | 2.4.1 | 0.0 | yes | traces/heldout/A/marimo-team__marimo-9754/marimo-team__marimo-9754__EThJwTq.jsonl |
| heldout | A | nesquena__hermes-webui-3069 | hz7yTvx | 46 | 2.3.0 | 2.4.1 | 0.0 | yes | traces/heldout/A/nesquena__hermes-webui-3069/nesquena__hermes-webui-3069__hz7yTvx.jsonl |
| heldout | A | tailscale__tailscale-19847 | aNUxTQ8 | 0 | - | - | None | no: agent never ran (NetworkConnectionError) | - |
| heldout | A | tailscale__tailscale-19847 | wvbrDwh | 56 | 2.3.0 | 2.4.1 | 1.0 | yes | traces/heldout/A/tailscale__tailscale-19847/tailscale__tailscale-19847__wvbrDwh.jsonl |
| heldout | B | ArcadeData__arcadedb-4411 | YbhyEa2 | 125 | 2.2.0 | 2.3.0 | 1.0 | yes | traces/heldout/B/ArcadeData__arcadedb-4411/ArcadeData__arcadedb-4411__YbhyEa2.jsonl |
| heldout | B | Gentleman-Programming__gentle-ai-595 | Myb6vBF | 75 | 2.2.0 | 2.3.0 | 1.0 | yes | traces/heldout/B/Gentleman-Programming__gentle-ai-595/Gentleman-Programming__gentle-ai__Myb6vBF.jsonl |
| heldout | B | cloudflare__vinext-1574 | ifhWics | 177 | 2.3.0 | 2.4.0 | 0.0 | yes | traces/heldout/B/cloudflare__vinext-1574/cloudflare__vinext-1574__ifhWics.jsonl |
| heldout | B | fallow-rs__fallow-821 | JpZRSjd | 110 | 2.2.0 | 2.3.0 | 1.0 | yes | traces/heldout/B/fallow-rs__fallow-821/fallow-rs__fallow-821__JpZRSjd.jsonl |
| heldout | B | gleam-lang__gleam-5798 | WojPFcU | 142 | 2.2.0 | 2.3.0 | 0.0 | yes | traces/heldout/B/gleam-lang__gleam-5798/gleam-lang__gleam-5798__WojPFcU.jsonl |
| heldout | B | intellectronica__ruler-556 | eQXvBHp | 83 | 2.3.0 | 2.4.1 | 1.0 | yes | traces/heldout/B/intellectronica__ruler-556/intellectronica__ruler-556__eQXvBHp.jsonl |
| heldout | B | kestra-io__kestra-16067 | VRjtwZY | 87 | 2.2.0 | 2.3.0 | 0.0 | yes | traces/heldout/B/kestra-io__kestra-16067/kestra-io__kestra-16067__VRjtwZY.jsonl |
| heldout | B | marimo-team__marimo-9754 | HJ78BEQ | 209 | 2.2.0 | 2.3.0 | 0.0 | yes | traces/heldout/B/marimo-team__marimo-9754/marimo-team__marimo-9754__HJ78BEQ.jsonl |
| heldout | B | nesquena__hermes-webui-3069 | oRF9tRD | 160 | 2.2.0 | 2.3.0 | 0.0 | yes | traces/heldout/B/nesquena__hermes-webui-3069/nesquena__hermes-webui-3069__oRF9tRD.jsonl |
| heldout | B | tailscale__tailscale-19847 | qkTAMsm | 118 | 2.2.0 | 2.3.0 | 1.0 | yes | traces/heldout/B/tailscale__tailscale-19847/tailscale__tailscale-19847__qkTAMsm.jsonl |
| heldout | D | ArcadeData__arcadedb-4411 | j4fnzWZ | 45 | 2.3.0 | 2.4.1 | 0.0 | yes | traces/heldout/D/ArcadeData__arcadedb-4411/ArcadeData__arcadedb-4411__j4fnzWZ.jsonl |
| heldout | D | Gentleman-Programming__gentle-ai-595 | dvn6j4m | 123 | 2.3.0 | 2.4.1 | 1.0 | yes | traces/heldout/D/Gentleman-Programming__gentle-ai-595/Gentleman-Programming__gentle-ai__dvn6j4m.jsonl |
| heldout | D | cloudflare__vinext-1574 | 8d8SZAV | 132 | 2.3.0 | 2.4.1 | 0.0 | yes | traces/heldout/D/cloudflare__vinext-1574/cloudflare__vinext-1574__8d8SZAV.jsonl |
| heldout | D | fallow-rs__fallow-821 | SE7UT5t | 91 | 2.3.0 | 2.4.1 | 0.0 | yes | traces/heldout/D/fallow-rs__fallow-821/fallow-rs__fallow-821__SE7UT5t.jsonl |
| heldout | D | gleam-lang__gleam-5798 | KEJ4YB6 | 175 | 2.3.0 | 2.4.1 | 0.0 | yes | traces/heldout/D/gleam-lang__gleam-5798/gleam-lang__gleam-5798__KEJ4YB6.jsonl |
| heldout | D | intellectronica__ruler-556 | FqsuCuz | 141 | 2.3.0 | 2.4.1 | 0.0 | yes | traces/heldout/D/intellectronica__ruler-556/intellectronica__ruler-556__FqsuCuz.jsonl |
| heldout | D | kestra-io__kestra-16067 | KmDjbyA | 55 | 2.3.0 | 2.4.1 | 0.0 | yes | traces/heldout/D/kestra-io__kestra-16067/kestra-io__kestra-16067__KmDjbyA.jsonl |
| heldout | D | marimo-team__marimo-9754 | o7VdPGV | 108 | 2.3.0 | 2.4.1 | 0.0 | yes | traces/heldout/D/marimo-team__marimo-9754/marimo-team__marimo-9754__o7VdPGV.jsonl |
| heldout | D | nesquena__hermes-webui-3069 | vieDFfe | 153 | 2.3.0 | 2.4.1 | 0.0 | yes | traces/heldout/D/nesquena__hermes-webui-3069/nesquena__hermes-webui-3069__vieDFfe.jsonl |
| heldout | D | tailscale__tailscale-19847 | uXoUUpX | 149 | 2.3.0 | 2.4.1 | 1.0 | yes | traces/heldout/D/tailscale__tailscale-19847/tailscale__tailscale-19847__uXoUUpX.jsonl |
| shared | A | copier-org__copier-2646 | Zeg9Vr3 | 49 | 2.3.1 | 2.4.1 | 1.0 | yes | traces/shared/A/copier-org__copier-2646/copier-org__copier-2646__Zeg9Vr3.jsonl |
| shared | A | nesquena__hermes-webui-330_interface | 3bBb38B | 61 | 2.3.1 | 2.4.1 | 1.0 | yes | traces/shared/A/nesquena__hermes-webui-330_interface/nesquena__hermes-webui-330_inter__3bBb38B.jsonl |
| shared | A | olofk__fusesoc-776_interface | 3cnT7st | 40 | 2.3.1 | 2.4.1 | 0.0 | yes | traces/shared/A/olofk__fusesoc-776_interface/olofk__fusesoc-776_interface__3cnT7st.jsonl |
| shared | A | pyinfra-dev__pyinfra-1679_interface | vuC9o7H | 69 | 2.3.1 | 2.4.1 | 1.0 | yes | traces/shared/A/pyinfra-dev__pyinfra-1679_interface/pyinfra-dev__pyinfra-1679_interf__vuC9o7H.jsonl |
| shared | A | sigma67__ytmusicapi-909_interface | FUBsuwX | 0 | - | - | None | no: agent never ran (RuntimeError) | - |
| shared | A | sigma67__ytmusicapi-909_interface | V9Sa7fC | 54 | 2.3.1 | 2.4.1 | 0.0 | yes | traces/shared/A/sigma67__ytmusicapi-909_interface/sigma67__ytmusicapi-909_interfac__V9Sa7fC.jsonl |
| shared | B | copier-org__copier-2646 | sgn9E2X | 66 | 2.3.1 | 2.4.1 | 0.0 | yes | traces/shared/B/copier-org__copier-2646/copier-org__copier-2646__sgn9E2X.jsonl |
| shared | B | nesquena__hermes-webui-330_interface | CCmQ5AW | 66 | 2.3.1 | 2.4.1 | 0.0 | yes | traces/shared/B/nesquena__hermes-webui-330_interface/nesquena__hermes-webui-330_inter__CCmQ5AW.jsonl |
| shared | B | olofk__fusesoc-776_interface | J4U5bmf | 83 | 2.3.1 | 2.4.1 | 1.0 | yes | traces/shared/B/olofk__fusesoc-776_interface/olofk__fusesoc-776_interface__J4U5bmf.jsonl |
| shared | B | pyinfra-dev__pyinfra-1679_interface | 9MtEeae | 51 | 2.3.1 | 2.4.1 | 0.0 | yes | traces/shared/B/pyinfra-dev__pyinfra-1679_interface/pyinfra-dev__pyinfra-1679_interf__9MtEeae.jsonl |
| shared | B | sigma67__ytmusicapi-909_interface | wmXKoJv | 150 | 2.3.1 | 2.4.1 | 0.0 | yes | traces/shared/B/sigma67__ytmusicapi-909_interface/sigma67__ytmusicapi-909_interfac__wmXKoJv.jsonl |
| shared | D | copier-org__copier-2646 | DUFvZFa | 126 | 2.3.1 | 2.4.1 | 0.0 | yes | traces/shared/D/copier-org__copier-2646/copier-org__copier-2646__DUFvZFa.jsonl |
| shared | D | nesquena__hermes-webui-330_interface | pmPsp5o | 61 | 2.3.1 | 2.4.1 | 0.0 | yes | traces/shared/D/nesquena__hermes-webui-330_interface/nesquena__hermes-webui-330_inter__pmPsp5o.jsonl |
| shared | D | olofk__fusesoc-776_interface | PTvPta3 | 39 | 2.3.1 | 2.4.1 | 0.0 | yes | traces/shared/D/olofk__fusesoc-776_interface/olofk__fusesoc-776_interface__PTvPta3.jsonl |
| shared | D | pyinfra-dev__pyinfra-1679_interface | XBoPdis | 79 | 2.3.1 | 2.4.1 | 0.0 | yes | traces/shared/D/pyinfra-dev__pyinfra-1679_interface/pyinfra-dev__pyinfra-1679_interf__XBoPdis.jsonl |
| shared | D | sigma67__ytmusicapi-909_interface | kehxA6c | 0 | - | - | None | no: agent never ran (RuntimeError) | - |
| shared | D | sigma67__ytmusicapi-909_interface | JeP5SDH | 124 | 2.3.1 | 2.4.1 | 0.0 | yes | traces/shared/D/sigma67__ytmusicapi-909_interface/sigma67__ytmusicapi-909_interfac__JeP5SDH.jsonl |
| tuning | D | a2aproject__a2a-python-682_interface | 2vfNv6D | 9 | 2.1.0 | 2.2.0 | 1.0 | yes | traces/tuning/D/a2aproject__a2a-python-682_interface/a2aproject__a2a-python-682_inter__2vfNv6D.jsonl |
| tuning | D | harumiweb__exstruct-113 | KQkzwgk | 0 | - | - | None | no: agent never ran (RuntimeError) | - |
| tuning | D | harumiweb__exstruct-113 | dX3Mwer | 0 | - | - | None | no: agent never ran (RuntimeError) | - |
| tuning | D | scrapy__scrapy-7255 | pQEsFYf | 12 | 2.1.0 | 2.2.0 | 0.0 | no: ended on error: {"error":{"message":"{\n  \"error\": {\n     | traces/tuning/D/scrapy__scrapy-7255/scrapy__scrapy-7255__pQEsFYf.jsonl |
| tuning | D | scrapy__scrapy-7255 | u3sv5TL | 15 | 2.1.0 | 2.2.0 | 0.0 | no: ended on error: {"error":{"message":"{\n  \"error\": {\n     | traces/tuning/D/scrapy__scrapy-7255/scrapy__scrapy-7255__u3sv5TL.jsonl |
| tuning | D | scrapy__scrapy-7255 | AE4v2de | 11 | 2.1.0 | 2.2.0 | 0.0 | no: ended on error: {"error":{"message":"{\n  \"error\": {\n     | traces/tuning/D/scrapy__scrapy-7255/scrapy__scrapy-7255__AE4v2de.jsonl |
| tuning | E | a2aproject__a2a-python-682_interface | eG2T4rC | 47 | 2.1.0 | 2.2.0 | 1.0 | yes | traces/tuning/E/a2aproject__a2a-python-682_interface/a2aproject__a2a-python-682_inter__eG2T4rC.jsonl |
| tuning | E | scrapy__scrapy-7255 | rpoSTDh | 1 | 2.1.0 | 2.2.0 | 0.0 | no: ended on error: {"error":{"message":"{\n  \"error\": {\n     | traces/tuning/E/scrapy__scrapy-7255/scrapy__scrapy-7255__rpoSTDh.jsonl |
| tuning | E | scrapy__scrapy-7255 | 6wyfSXP | 1 | 2.1.0 | 2.2.0 | 0.0 | no: ended on error: {"error":{"message":"{\n  \"error\": {\n     | traces/tuning/E/scrapy__scrapy-7255/scrapy__scrapy-7255__6wyfSXP.jsonl |
| tuning | E | scrapy__scrapy-7255 | 8kmkbo5 | 1 | 2.1.0 | 2.2.0 | 0.0 | no: ended on error: {"error":{"message":"{\n  \"error\": {\n     | traces/tuning/E/scrapy__scrapy-7255/scrapy__scrapy-7255__8kmkbo5.jsonl |
