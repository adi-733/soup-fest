# Soup Fest

A mobile-first soup gallery, blind voting with one code per ballot, and a host-controlled podium reveal.

## Run locally

Use Node 22+, npm, and a Postgres 14+ development database or Neon branch. Create a separate public Vercel Blob store for development.

1. Run `npm ci`.
2. Copy [.env.example](.env.example) to `.env.local` and fill in the values below.
3. Run [schema.sql](schema.sql) once in the dev database's SQL editor, or run `psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f schema.sql` with the dev database URL in your shell.
4. Run `npm run dev` and open [localhost:3000](http://localhost:3000). This is the single start command after setup.

## Environment

| Variable | Value |
| --- | --- |
| `DATABASE_URL` | Postgres URL. Use Neon's pooled connection string for the app. |
| `BLOB_READ_WRITE_TOKEN` | Server token for the public Vercel Blob store. |
| `HOST_PASSCODE` | Private passcode shared only with hosts. |
| `SESSION_SECRET` | Random HMAC key of at least 32 characters. Generate one with `openssl rand -hex 32`. |
| `HOST_CAN_SEE_TALLIES` | Defaults to `false`. Set to `true` to see pre-reveal aggregate scores in the host view and backup. |
| `TEST_DATABASE_URL` | Optional direct URL for a test Postgres database. The test role needs permission to create and drop its temporary schema. |

## Deploy to Vercel

1. Import the repository as a Vercel project and use the Next.js preset.
2. Under Storage, add Neon from the Marketplace and connect it to the project. Use its free plan and confirm `DATABASE_URL` is the pooled URL. Keep the function and database regions close. [Neon on the Vercel Marketplace](https://vercel.com/marketplace/neon/neon)
3. Create a **public** Blob store and connect it to the project. Confirm `BLOB_READ_WRITE_TOKEN` is available. [Vercel Blob public storage](https://vercel.com/docs/vercel-blob/public-storage)
4. Set the host passcode, session secret, and optional tally flag. Give previews separate database and Blob credentials when they will accept writes.
5. Deploy. Run [schema.sql](schema.sql) once against the production database in the Neon SQL Editor. Apply it to each independent database that serves an environment.
6. Sign in at `/host`, then generate and print the slips at `/host/codes`. The printed address and QR code both point to [soupfest.vercel.app](https://soupfest.vercel.app).

## Party night

- Guests submit at `/submit`. Signed-in managers can rename or delete soups in `/host`.
- Open voting in `/host` when ready. Both guests and the projector poll a small version endpoint every 4 seconds and fetch updated data after a change.
- Sign in at `/host` in the projector browser and open `/screen`. Keep the admin tab off the projector. Unsigned browsers see results only after public release.
- In `/host`, select **תצוגה מקדימה למנהלים בלבד** to close submissions and voting and preview the winners privately. Select **הצגה במסך ההקרנה** to show all winners on the projector, then **חשיפה לכולם** to show them on guest devices.
- Download a JSON backup in `/host` after public release for full aggregate scores. Earlier downloads contain soup records and code usage plus scores visible to the host. The download references photos by URL. For a photo archive, save the images before deleting soups or resetting the event. The JSON is an export for reference and has no import flow.
- Reset reveal returns the screen to waiting and preserves votes. Reopen voting or submissions in the host view when needed. Reset everything requires typing `איפוס פסטיבל המרקים` and clears the event and its photos.

Postgres stores soups, hashed submission retry tokens, voting codes, ballots, rate limits, and the reveal state. Blob stores JPEGs and thumbnails under independent random paths. Deletion queues file removal in Postgres, tries it immediately, and allows retries from the host view or `npm run cleanup`. An upload interrupted by process termination becomes eligible for cleanup after 15 minutes. Vercel's CDN can continue serving a deleted image briefly from its cache. [Vercel Blob SDK deletion behavior](https://vercel.com/docs/vercel-blob/using-blob-sdk#del)

## Rehearse and verify

| Command | What it does |
| --- | --- |
| `npm run codes -- 35` | Bring the total issued codes up to 35. New codes use simple English vegetable or soup names followed immediately by one or two digits. Safe to run again with the same target. |
| `npm run seed -- 20` | Add 12 soups with generated photos and 20 real rehearsal ballots. Opens voting when given a positive ballot count. Omit the count to seed soups alone. |
| `npm run load -- http://localhost:3000 35` | Browse and cast 35 concurrent ballots. Use a rehearsal deployment with open voting, a soup, and 35 unspent codes. This spends the codes. |
| `npm test` | Run validation, scoring, and photo tests. Supply `TEST_DATABASE_URL` in the shell to also run PostgreSQL, API privacy, reset, and double-spend tests. |
| `npm run typecheck` / `npm run build` | Verify TypeScript and the production build. |

The CLI tools read `.env.local`. Use rehearsal resources for seed and load runs. Rate limits are shared by guests behind the same public IP. Allow a minute before retrying a full load run.

UI components live under `components/`, API calls and browser photo preparation under `lib/client*`, and data rules under `lib/server/`. See [API.md](API.md) for request and response contracts.
