# Anonymous logging setup

The game sends small, allowlisted events to a Cloudflare Worker. The Worker validates each event and forwards it to one private Discord webhook. The browser never receives either Discord webhook URL. No names, contact details, IP addresses, message text, or stack traces are included in event payloads. The Worker reads `CF-Connecting-IP` from request metadata and uses it only as the rate-limit key and in the Discord embed footer. It does not return or otherwise log the IP address. Discord stores the footer as part of the message; the developer's privacy notice covers that disclosure. No in-game notice or consent prompt is shown.

The gameplay channel also receives `game_opened` and best-effort `game_closed` events. Closing is sent with `navigator.sendBeacon()` when available and deduplicated against the page's other dismissal events. Browsers can still terminate a page before a closing request is queued or delivered, so closing events are not guaranteed.

## Deploy the Worker

1. Install or run Wrangler while signed in to the Cloudflare account that will host the Worker.
2. Review `wrangler.toml`. `ALLOWED_ORIGINS` includes this repository's GitHub Pages origin and the default local Vite origins. If the site uses a custom domain or another local port, add only those exact origins. `LOG_RATE_LIMITER` is configured for 60 requests per 60 seconds using Cloudflare's Workers Rate Limiting API.
3. From the repository root, deploy with:

   ```powershell
   npx wrangler deploy --config worker/wrangler.toml
   ```

4. Copy the Worker endpoint printed by Wrangler. It is a public endpoint, not a secret.

The rate-limit binding is declared in `wrangler.toml` as `LOG_RATE_LIMITER`. Wrangler provisions it during deployment; no webhook secret or dashboard value is needed for this binding. Keep its `namespace_id` stable between deployments so requests continue to use the same rate-limit namespace. The Worker checks the binding before parsing and forwarding each allowed-origin `POST`; requests beyond the limit receive a generic `429` response. If the binding or client IP header is unavailable, the Worker fails closed with a generic `503` response.

## Configure the Discord destinations

Create two incoming webhooks in the private Discord server: one for gameplay events and one for technical events. Add their URLs to Cloudflare as Worker secrets; never put the URLs in this repository or the GitHub Pages build.

```powershell
npx wrangler secret put GAMEPLAY_DISCORD_WEBHOOK --config worker/wrangler.toml
npx wrangler secret put TECHNICAL_DISCORD_WEBHOOK --config worker/wrangler.toml
```

Wrangler prompts for each secret. In the Cloudflare dashboard, the equivalent is **Workers & Pages → lis51-pubmat-logging → Settings → Variables and Secrets → Add secret** with the same two binding names.

For local Worker testing, put the two bindings in `worker/.dev.vars`; that file is git-ignored. Do not commit it.

## Connect the GitHub Pages build

Set `VITE_LOGGING_ENDPOINT` to the deployed Worker endpoint in the environment used to build the static site. For GitHub Actions, add it as a repository variable and expose it to the Vite build step. For a local Vite build, set it in the ignored root `.env` file. This value is only the Worker endpoint; it is not a Discord webhook.

If `VITE_LOGGING_ENDPOINT` is unset, telemetry is disabled and gameplay is unchanged.

## Cloudflare protection

The Worker accepts only `POST`/`OPTIONS` from the configured origins, checks an exact event schema, rejects unknown fields, caps request bodies at 4 KB, and applies Cloudflare's built-in Workers Rate Limiting API to `POST` requests using `CF-Connecting-IP` as the key. The same request metadata value is included only in the Discord embed footer; it is not sent back to the browser, included in technical event fields, or written to Worker logs. The binding configuration is in `worker/wrangler.toml`; deploy it with Wrangler as described above. No separate dashboard rate-limit rule is required. The rate-limit API is Cloudflare's per-location protection, so enforcement is approximate across different Cloudflare locations rather than a single globally synchronized counter.

## Test both channels

With secrets configured, send one valid gameplay event and one valid technical event. Replace the endpoint with the Worker URL printed at deployment; no webhook URL is needed in these requests.

```powershell
curl.exe -i -X POST "https://YOUR-WORKER-ENDPOINT/" -H "Origin: https://raph0214.github.io" -H "Content-Type: application/json" --data-raw '{"sessionId":"8ef82163-0b6e-4c21-9c20-6b005be12831","event":"investigation_started","timestamp":"2026-12-21T02:00:00.000Z","data":{"targetTrack":"Finance"}}'
curl.exe -i -X POST "https://YOUR-WORKER-ENDPOINT/" -H "Origin: https://raph0214.github.io" -H "Content-Type: application/json" --data-raw '{"sessionId":"8ef82163-0b6e-4c21-9c20-6b005be12831","event":"runtime_failure","timestamp":"2026-12-21T02:00:00.000Z","data":{"source":"render_loop","errorName":"RuntimeError"}}'
```

The first event should appear only in the gameplay channel; the second only in the technical channel. Valid requests return `202`. Invalid event shapes and disallowed origins are rejected with generic responses. A rate-limited request returns `429`; unavailable rate limiting or an invalid client IP returns a generic `503`. A missing or failing webhook returns a generic unavailable response; the game ignores it. Each request includes the browser event's ISO timestamp. Embed titles are upper-left. The footer text contains a shortened IP, the first eight characters of the session UUID, and Discord's native event timestamp in that order, separated by actual bullet characters. IPv4 shows the first two octets followed by `.xxx.xxx`; IPv6 shows a shortened prefix. The timestamp is supplied only through the embed `timestamp` property. The IP is only included in this Discord footer and in the internal rate-limit key. Accent color is deterministic per session and shared by gameplay and technical events. The gameplay and technical webhook destinations remain separate. Technical events are deduplicated in the browser for 60 seconds using a short local fingerprint of error identity; the fingerprint, raw messages, and stacks are never sent to the Worker. The local fingerprint cache is bounded.

Investigation-start, journal-update, completion, and end payloads contain only allowlisted track names and evidence/track states. Journal updates include a complete evidence snapshot, the current selection, the current six-track deduction snapshot, the directly interacted item, tracks whose status changed, and current duration. The Journal Updated embed orders Result and Duration inline, Target Track full width, then Evidence and Tracks as inline fields. Completion orders Result and Duration inline, Target Track full width, then Evidence and Tracks inline. Investigation Ended includes only Duration then Target Track. The Worker formats duration as minutes and seconds. Evidence and Tracks list all five clues and six tracks in journal order and show only a marker and name, with no status labels, table, or code block. Track status comes from the journal's deduction snapshot and player selection, never the hidden target. Discord doesn't support per-line font colors in ordinary embed fields, so the check and cross markers carry the green/red distinction. Correct and incorrect results use Discord's `:white_check_mark:` and `:x:` markers in fields beside the duration, while retaining the session accent color.

`game_opened` and `game_closed` use `{}` data. Opening is sent on `pageshow`. Closing uses `pagehide` with a `text/plain` JSON beacon, which the Worker accepts alongside `application/json`; `beforeunload` is a deduplicated fallback trigger. A 400 response for these events indicates an outdated Worker deployment: the current browser envelope includes an ISO timestamp and the current Worker validates the lifecycle event names. Deploy the current Worker source to enable them. Closing attempts are best effort and cannot be guaranteed. Leaving the page also ends an unfinished investigation when `pagehide` indicates the page is not being preserved in the back-forward cache.

Gameplay event types are `game_opened`, `game_closed`, `investigation_started`, `investigation_ended`, `journal_updated`, and `investigation_completed`. `journal_updated` replaces the separate evidence and track-selection events and is emitted once whenever any evidence status, track selection, or deduction status changes. It contains `Result: Ongoing`, current investigation duration, a complete evidence snapshot, and all six current track statuses. The directly interacted item is marked with `**`; other track statuses changed by the same action are marked with `*`. These markers describe only that event and are not retained. Evidence and Tracks are adjacent inline fields. `investigation_ended` contains only duration and target track. `investigation_completed` is the only submission event and is emitted once for either result, with its final Evidence and Tracks fields unmarked by change markers.

The first investigation start in a browser session emits only `investigation_started`. Restarting an active investigation captures and queues `investigation_ended` with the previous target and duration before queueing `investigation_started` with the new target. Telemetry requests are dispatched sequentially so these events cannot race. No separate restart event is sent. Returning to the main menu or leaving the page during an active investigation emits `investigation_ended`; completed investigations are not also logged as ended. Time spent in menus is excluded; duration starts when play begins and ends at completion, abandonment, or restart. Technical events are `javascript_error`, `unhandled_rejection`, `asset_load_failure`, and `runtime_failure`. Technical sources are explicitly allowlisted, including `dialogue_transition` for a rejected camera-to-dialogue transition. Expected abort and cancellation rejections are ignored by the global handler; unrelated errors remain reportable.
