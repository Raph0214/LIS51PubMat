# Performance benchmarking

The development benchmark drives the game in local Chromium and reads the existing `?profile` diagnostics. It covers the main menu, introduction dialogue, active investigation, journal, and object inspection.

1. Install dependencies with `npm ci`.
2. Install Playwright Chromium once with `npx playwright install chromium`.
3. Run a full normal-network route with `npm run benchmark -- --seed=51051 --screenshots=benchmark-results/run --output=benchmark-results/run.json`.
4. Measure startup under the built-in network throttle with `npm run benchmark -- --network=throttled --startup-only --seed=51051 --output=benchmark-results/throttled.json`.
5. After `npm run build`, verify the production Pages paths and loaded assets with `npm run benchmark -- --production --startup-only --seed=51051 --output=benchmark-results/production.json`.

The JSON includes scene-ready time, asset resource timing and transfer sizes, frame interval samples, main-scene draw counts and render submission time, renderer memory counters, and inspection renderer counters. The default route visits the main menu, introduction, dialogue progression, active investigation, journal, and object inspection. A seeded PRNG makes the randomized route repeatable. Optional screenshots capture the menu and inspection. The throttled profile applies 80 ms latency with 20 Mbps down and 8 Mbps up. The output folder is ignored by Git so machine-specific runs are not committed.

The current harness runs headless Chromium with SwiftShader. Use the same browser version, viewport, device scale factor, and scenario order to compare runs. Software-rendered results are useful for repeatable local comparisons but do not represent physical desktop or mobile performance. Renderer submission time is CPU-side JavaScript time, not GPU execution time. The asset timings are local-development-server timings and should not be treated as production network measurements.
