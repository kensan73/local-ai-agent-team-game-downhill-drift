# Swift Qwen4-35B-A3B on one RTX 5070 Ti: concurrency and base-model comparison

Hardware: RTX 5070 Ti 16 GB (300 W limit), AMD Ryzen 5 5600 (6 cores, AVX-2), 64 GB RAM. Basalt 0.7.3, build fc721dec25.

## A. Concurrent requests (same launch as the kayak build)

Launch: `basalt serve Swift-Qwen4-35B-A3B-NVFP4.basalt --max-context 524288 --kv int8 --ple-io ram --vision dynamic --max-running N`
(N = 2 for the 1- and 2-request rows, 4 for the 4-request rows). Server defaults: temperature 1.0, top_p 0.95, top_k 20, reasoning on.

- **Code edit:** 57,650-token prompt (the game's eight main source files plus a pause-menu edit task), `max_tokens` 1536,
  identical in every request apart from a unique tag. Every request was a fresh prefill: 0 tokens came from the prompt cache.
- **Structured:** a ~150-token prompt asking for a long JSON course description, `max_tokens` 3000.
- Each batch sends N requests at once. The first batch after each server start is left out as engine warm-up.
  Code rows: 4 batches (3 at 4 requests); structured rows: 2 batches.
- **Aggregate** = all output tokens in the batch / wall time from sending to the last finish (prefill included).
- **Per request** = server-measured decode rate. **Sum of decode rates** = the per-request decode rates of one batch, added up.
- **TTFT and latency** are measured by the client, from sending the request to the first streamed token and to the last one.

| Requests at once | Workload | Aggregate tok/s | Per-request decode tok/s (range) | Sum of decode rates | Median TTFT (max) | Median latency (max) |
|---:|---|---:|---:|---:|---:|---:|
| 1 | code edit, 57.6K context | 165 | 256 (247–294) | 256 | 3.3 s (3.4) | 9.3 s (9.5) |
| 2 | code edit, 57.6K context | 191 | 180 (140–222) | 364 | 6.2 s (9.2) | 15.1 s (16.4) |
| 4 | code edit, 57.6K context | 187 | 91 (73–141) | 395 | 13.2 s (22.1) | 29.7 s (33.9) |
| 1 | structured JSON | 376 | 386 (382–391) | 386 | 0.3 s (0.3) | 8.0 s (8.1) |
| 2 | structured JSON | 576 | 306 (270–336) | 609 | 0.3 s (0.4) | 10.0 s (11.2) |
| 4 | structured JSON | 742 | 200 (187–221) | 807 | 0.7 s (1.1) | 15.4 s (16.9) |

Peak combined generation rate shown by the server during the 4-request structured runs: 796 tok/s.

Reading it:
- On long fresh prompts, the prefills queue one behind another (57.6K tokens takes about 3.3 s each). Time to first
  token therefore grows with the number of requests, and total throughput levels off at about 190 tok/s.
- Adding up the decode rates gives 256 → 364 → 395 tok/s for 1 → 2 → 4 requests.
- On short-prompt structured output, throughput scales: 376 → 576 → 742 tok/s aggregate.
- A cache-reuse variant was also tried (same 57.6K prefix, unique tag at the end). The server did not reuse it
  (0 cached tokens), so those batches count as extra fresh runs in the code rows.
- In the real build, most agent turns reused a cached prefix (83% of prompt tokens), which is why the median build
  TTFT was 0.6 s.

## B. Swift vs base Qwen4-35B-A3B, same basalt-bench at 256K

`basalt-bench --model <pack> --gpu 1 -t conv,struct,prose -p 256k --seed 1 -- --kv int8 --ple-io ram`. Both packs ran
back to back in the same session.

| Test | Base Qwen4-35B-A3B NVFP4 | Swift Qwen4-35B-A3B NVFP4 | Swift vs base |
|---|---:|---:|---:|
| Prefill, 266,381-token prompt | 11,035 tok/s | 16,561 tok/s | +50% |
| Decode, structured | 621 tok/s (92.9% accept) | 717 tok/s (94.4% accept) | +15% |
| Decode, conversation | 306 tok/s (67.9% accept) | 302 tok/s (63.4% accept) | −1% |
| Decode, prose | 230 tok/s (60.5% accept) | 244 tok/s (57.5% accept) | +6% |
| Pack file / loaded | 43.0 GiB / 39.7 GiB | 32.0 GiB / 30.3 GiB | |
| Engine ready | 32 s | 19 s | |

Both packs carry the DFlash 2 block drafter. The base pack's drafter covers 40,282 listed tokens; Swift's covers 24,000.
The packs were quantized differently (Swift: calibrated NVFP4 with int8 dense layers). Speed differences therefore
reflect the packs as published, not only Swift's training.
