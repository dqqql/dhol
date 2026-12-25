# DHGC Realtime Backend

Cloudflare Worker + Durable Objects backend for room creation, room joining, WebSocket synchronization, and room export.

## Local Development

Dependencies are declared but not installed in this repository yet.

```powershell
npm install
npm run realtime:dev
```

The production candidate exposes only Room V2 room operations:

- `POST /api/v2/rooms`
- `POST /api/v2/rooms/join`
- `POST /api/v2/rooms/restore`
- `GET /api/v2/rooms/:inviteCode/snapshot`
- `GET /api/v2/rooms/:inviteCode/export`
- `GET /api/v2/rooms/:inviteCode/ws?token=...`
- `POST /api/v2/rooms/:sixCharacterCode/characters` (requires `Idempotency-Key`)

Every `/api/rooms` legacy route, including subpaths and WebSocket attempts, now
returns HTTP 410 with `LEGACY_ROOMS_RETIRED`. It does not open a Durable Object.
Other unknown API routes return HTTP 404.

Room V2 data is retained until the room owner explicitly deletes it. New rooms
do not schedule an expiry alarm. Existing rooms ignore their historical
`expiresAt` value, and any previously scheduled alarm only cancels itself.
The `expiresAt` field remains in the v2 response for older clients and is set
to year 9999 for new rooms. Session tokens still expire after 12 hours; users
can rejoin a retained room to obtain a new session. The browser's recent-room
list is only a local shortcut, not a room backup.

Room V2 receipts are retained for 31 days so reconnecting clients can resolve
lost acknowledgements without repeating mutations. A room prunes expired
receipts in batches during later writes; idle rooms do not run cleanup work.
Receipts created before this schema change receive a fresh 31-day grace period.
The desktop outbox stops automatic retries after 30 days and asks the user to
check the current room state.

Browser character delivery uses the six-character Room V2 code. Configure its
comma-separated browser origin allowlist with `CHARACTER_INGEST_ORIGINS`; this
CORS setting is separate from `ALLOWED_ORIGIN` and is not an authentication
mechanism. The production configuration includes the hosted character builders
at `https://dhsheet.top`, `https://daggerheart.cn`, `https://www.daggerheart.cn`,
`https://pbdh.top`, and `https://www.pbdh.top`.

## Production deployment

The Pages build does not deploy this Worker. After changing `wrangler.toml` or
the realtime code, deploy it separately from the repository root:

```powershell
npm run realtime:typecheck
npm test --workspace apps/realtime
npm run realtime:deploy
```

Check the active Worker and Pages proxy with an `OPTIONS` request to
`/api/v2/rooms/ABC123/characters`. Send `Origin: https://daggerheart.cn`,
`Access-Control-Request-Method: POST`, and
`Access-Control-Request-Headers: content-type,idempotency-key`. Both endpoints
should return 204 with the matching `Access-Control-Allow-Origin`, and allow
`POST`, `Content-Type`, and `Idempotency-Key`. Repeat for `https://dhsheet.top`
and the PbDH origins (`https://daggerheart.cn`, `https://pbdh.top`, and their
`www` aliases).

The candidate keeps only the `ROOMS_V2` binding. Wrangler migration history is
append-only: `v1` created the legacy class, `v2-json-desktop` created Room V2,
and `v3-retire-legacy-rooms` declares deletion of the legacy class. This
repository change does not deploy that deletion to Cloudflare.
