# Benchmark commands

All runs: RTX 5070 Ti 16 GB (power limit 300 W), AMD Ryzen 5 5600, 64 GB RAM, Basalt 0.7.3 (build fc721dec25), run from the Basalt folder.
`--gpu 1` selects the 5070 Ti on the original machine.

## Swift at 256K and 512K context (before the kayak build)
    bin/basalt-bench --model models/Swift-Qwen4-35B-A3B-NVFP4.basalt --gpu 1 -t conv,struct,prose -p 256k --seed 1 -- --kv int8 --ple-io ram
    bin/basalt-bench --model models/Swift-Qwen4-35B-A3B-NVFP4.basalt --gpu 1 -t conv,struct,prose -p 512k --seed 1 -- --kv int8 --ple-io ram
Results: `swift-256k/result.md`, `swift-512k/result.md`.

## Swift vs base Qwen4-35B-A3B at 256K (run back to back, same session)
    bin/basalt-bench --model models/Qwen4-35B-A3B-NVFP4.basalt       --gpu 1 -t conv,struct,prose -p 256k --seed 1 -- --kv int8 --ple-io ram
    bin/basalt-bench --model models/Swift-Qwen4-35B-A3B-NVFP4.basalt --gpu 1 -t conv,struct,prose -p 256k --seed 1 -- --kv int8 --ple-io ram
Results: `ab-256k-qwen4-base/result.md`, `ab-256k-swift/result.md`.

## Concurrent requests (1, 2, 4)
`concurrency/run-all.sh` starts the server with `concurrency/serve-conc.cmd` (the build's launch with `--max-running 2`, then 4) and runs `concurrency/conc-bench.mjs`.
Results and method: `RESULTS.md` (also in `concurrency/`), which also holds the Swift-vs-base table. Raw per-request data: `concurrency/res-*.json`.
