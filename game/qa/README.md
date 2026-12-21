# QA harness notes

Run: `node qa/qa-check.mjs <label>` (screenshots land in `qa/out/<label>/`).

## Browser / GPU requirement

The harness drives headless Firefox through geckodriver on port 4444
(one session at a time; kill and restart geckodriver if a session is stuck).

**geckodriver MUST be started with `DRI_PRIME=1`:**

```sh
DRI_PRIME=1 nohup /snap/firefox/8863/usr/lib/firefox/geckodriver --port 4444 &
```

On this machine Firefox otherwise picks the AMD iGPU (renderD129), which is
saturated by the desktop session; the game then stalls at ~4 fps with frames
paced ~250 ms apart (rAF waits on GPU presentation). With `DRI_PRIME=1` the
WebGL context lands on the discrete NVIDIA GPU and the game runs at 60 fps.
This was diagnosed on 2026-12-21: the same round-1 code was slow on the iGPU
too, so it is an environment routing issue, not a game regression.

Session creation in `wd.mjs` overrides the binary to
`/snap/firefox/8863/usr/lib/firefox/firefox` with args `['-headless','--no-remote']`.

## Scratch probes

Dotfiles `qa/.probe*.mjs` are one-off diagnostic scripts (frame-gap histograms,
GL strings, CPU/GPU sampling). They are kept for reference; do not delete.