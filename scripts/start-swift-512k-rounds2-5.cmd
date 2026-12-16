@echo off
rem Rounds 2-5: Swift Qwen4 at 512K context with vision (agents read screenshots) and 2 concurrent requests. localhost only.
rem Run from the Basalt folder; MODELS = folder holding Swift-Qwen4-35B-A3B-NVFP4.basalt.
rem --gpu 1 picked the RTX 5070 Ti on the original machine (GPU 0 drives the monitor); use your card's index.
set CUDA_DEVICE_ORDER=PCI_BUS_ID
if "%MODELS%"=="" set MODELS=models
bin\basalt.exe serve "%MODELS%\Swift-Qwen4-35B-A3B-NVFP4.basalt" --alias swift-qwen4-35b-a3b ^
  --host 127.0.0.1 --port 8080 --max-context 524288 --kv int8 --ple-io ram --max-running 2 --vision dynamic ^
  --gpu 1 --request-lines --totals-file server-totals.json
