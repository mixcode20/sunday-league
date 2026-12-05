# WhatsApp Footy

Minimal web app for a weekly 7-a-side WhatsApp group. No user accounts. Players join a gameweek by picking their name from a dropdown. Organiser actions are protected by a PIN prompt and enforced server-side.

## Setup

1) Install dependencies
```bash
npm install
```

2) Create a Supabase project and open the SQL editor

Paste the contents of `supabase/schema.sql` to create tables, constraints, and indexes.

3) Insert your players

Example:
```sql
insert into players (first_name, last_name)
values
  ('Sam', 'Nguyen'),
  ('Alex', 'Smith'),
  ('Jamie', 'Lee');
```

4) Apply the migrations

For a new project, run `supabase/schema.sql` — it is the complete current
state and is idempotent.

For an existing project, run anything missing from `supabase/migrations/` in
filename order. Two are worth knowing about:

- `20261115120000_enable_rls.sql` — enables Row Level Security. **Required.**
  The publishable key ships in the browser bundle, so without RLS it can read
  and write every table directly, bypassing the organiser PIN. The app is
  unaffected because it only ever queries Supabase server-side with the
  service role.
- `20261205120000_player_phone_auth.sql` — phone sign-in tables, columns and
  the `avatars` storage bucket. **Apply before deploying** the code that uses
  it: player queries select `avatar_url` and fail without it.
- `20261115130000_realtime_publication.sql` — applied but intentionally inert.
  It needs anon read policies to deliver events, which would undo part of the
  RLS lockdown, so the client stays gated behind `NEXT_PUBLIC_REALTIME_ENABLED`.

When you change the schema, write a migration **and** fold it into
`supabase/schema.sql`. Those two drifting apart is what left
`gameweeks.payment_link` declared but missing in production.

5) Add environment variables

Create `.env.local` with:
```
NEXT_PUBLIC_SUPABASE_URL=your-supabase-url
NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY=your-publishable-key
SUPABASE_SECRET_KEY=your-service-role-key
ORGANISER_PIN=your-pin
```

`SUPABASE_URL` is accepted as a fallback for `NEXT_PUBLIC_SUPABASE_URL`.

Phone sign-in (Twilio Verify). Players verify their number once per 90 days,
claim or create their player, and can then only join, leave and vote as
themselves. The organiser PIN still overrides everything.
```
TWILIO_ACCOUNT_SID=AC...
TWILIO_API_KEY_SID=SK...
TWILIO_API_KEY_SECRET=...
TWILIO_VERIFY_SERVICE_SID=VA...
NEXT_PUBLIC_DEFAULT_PHONE_COUNTRY_CODE=44   # optional; national numbers get this prefix
```
Without the Twilio vars in local development, no SMS is sent and the code is
`000000`. Production fails closed instead.

Optional:
```
NEXT_PUBLIC_REALTIME_ENABLED=true   # only after the realtime migration + read policies
NEXT_BROWSER_SOURCE_MAPS=true       # emit production browser source maps
DEBUG_PERF=true                     # server-side timing logs
NEXT_PUBLIC_DEBUG_PERF=true         # client-side timing logs
NEXT_PUBLIC_DEBUG_JOIN_FLOW=true    # verbose join-slot logging
```

## Run locally

```bash
npm run dev
```

Open http://localhost:3000

## Deploy

1) Deploy the Next.js app to your host (Vercel, Netlify, Render, etc.)
2) Add the same environment variables in your host’s settings:
   - `NEXT_PUBLIC_SUPABASE_URL`
   - `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`
   - `SUPABASE_SECRET_KEY`
   - `ORGANISER_PIN`
3) Build and start:
```bash
npm run build
npm run start
```

## Production verification

- Debug endpoint: `GET /api/debug/env` returns the Supabase URL host and whether publishable/secret keys are set (no secrets).
- Verify tables are empty: open Supabase and confirm `gameweeks`, `gameweek_players`, and `players` have zero rows.
- Expected empty states:
  - `/` shows “No open gameweek yet. Unlock organiser mode to create one.”
  - `/` shows “No players yet. Use “+ New player” to add the first name.” when no players exist.
  - `/teams` shows “No open gameweek yet. Unlock organiser mode to create one.”

## Slot claim verification checklist

Issue reproduction

1) Create a new gameweek (organiser mode).
2) Player mode: click an empty slot, select a player, and save.
3) Previously the name flashed then disappeared with “Failed to claim slot.”

Check server logs

- Watch the Next.js server console for `[join-flow] claim error` logs.

Debug endpoint

```bash
curl "http://localhost:3000/api/debug/slot-claim-check?gameweekId=YOUR_GAMEWEEK_ID&playerId=YOUR_PLAYER_ID&position=1"
```

Expected success behavior

- Selecting a player for a slot persists a row in `gameweek_players`.
- The name remains visible for all users after refresh.
- If an error occurs, the UI displays the specific API error message (not a generic failure).

## Notes

- Only one open gameweek is allowed at a time (enforced by DB index).
- Organiser writes always go through server route handlers with PIN validation.
- The Supabase service role key never touches the client.
