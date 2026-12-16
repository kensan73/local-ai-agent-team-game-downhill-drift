@echo off
rem Same launch as the kayak build (rounds 2-5) except --max-running %1. localhost only.
set CUDA_DEVICE_ORDER=PCI_BUS_ID
rem run from the Basalt folder
bin\basalt.exe serve "models\Swift-Qwen4-35B-A3B-NVFP4.basalt" --alias swift-qwen4-35b-a3b ^
  --host 127.0.0.1 --port 8080 --max-context 524288 --kv int8 --ple-io ram --max-running %1 --vision dynamic ^
  --gpu 1 --request-lines
