# Performance benchmarking

The development benchmark drives the game in local Chromium and reads the existing `?profile` diagnostics. It covers the main menu, introduction dialogue, active investigation, journal, and object inspection.

1. Install dependencies with `npm ci`.
2. Install Playwright Chromium once with `npx playwright install chromium`.
3. Run a full normal-network route with repeated one-second samples using `npm run benchmark -- --seed=51051 --samples=3 --screenshots=benchmark-results/run --output=benchmark-results/run.json`.
4. Measure startup under the built-in network throttle with `npm run benchmark -- --network=throttled --startup-only --seed=51051 --output=benchmark-results/throttled.json`.
5. After `npm run build`, verify the production Pages paths and loaded assets with `npm run benchmark -- --production --startup-only --seed=51051 --output=benchmark-results/production.json`.

The JSON includes scene-ready time, asset resource timing and transfer sizes, frame intervals, main-scene draw counts and render submission time, renderer memory counters, and inspection renderer counters. Repeated state samples report per-interval deltas for scheduled render frames, office composer renders, inspection updates, and CPU-side render submission time, plus their medians. It separately measures the Play camera transition and a short camera drag. Use the same `--samples` value and seed before and after a rendering change. Idle states with no newly rendered frames have no new frame interval to summarize; the benchmark reports zero render deltas instead of treating an old interval as current. A seeded PRNG makes the randomized route repeatable. Optional screenshots capture the menu and inspection. The throttled profile applies 80 ms latency with 20 Mbps down and 8 Mbps up. The output folder is ignored by Git so machine-specific runs are not committed.

The game now uses demand-based office rendering: it schedules frames for scene setup and whenever camera easing, raycast targeting, hover fading, inspection animation or controls, transitions, resize, or visibility changes need them. CSS-only dialogue, journal, About, and menu changes do not repeatedly redraw the static office. The inspection renderer still renders separately and stops when its transition and orbit damping settle.

The current harness runs headless Chromium with SwiftShader. Use the same browser version, viewport, device scale factor, sample count, and scenario order to compare runs. Software-rendered results are useful for repeatable local comparisons but do not represent physical desktop or mobile performance. Renderer submission time is CPU-side JavaScript time, not GPU execution time. The asset timings are local-development-server timings and should not be treated as production network measurements. Physical desktop and mobile testing is still required to assess user-perceived responsiveness and GPU performance.
