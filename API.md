# Soup Fest API

All routes below are under `/api`. Responses use `Cache-Control: no-store`. Send JSON for POST requests unless multipart is listed. Host routes use the signed, HttpOnly host session cookie. Browser mutations must be same-origin. No endpoint returns individual allocations or associates a code with vote choices.

Errors have shape `{ "error": "Human-readable message", "kind": "error_identifier" }`. Invalid fields or malformed bodies return `400 invalid_input`, missing host sessions return `401 host_required`, cross-site mutations return `403 cross_origin`, unknown routes return `404 not_found`, rate limits return `429 rate_limited`, and unexpected failures return `500 server_error`. Submitted names are trimmed and capped at 80 characters. Photo uploads accept actual JPEG, PNG, or WebP files up to 3.5 MB after client preparation.

## Public reads

| Request | Response |
| --- | --- |
| `GET /version` | `{version, generation, serverTime, submissionsOpen, votingOpen}`. Version is a decimal string, generation is the event UUID, and serverTime is Unix milliseconds. Poll every 4 seconds and refetch data on version changes. |
| `GET /soups` | Array of `{number, soupName, thumbnailUrl, photoUrl}`, ordered by public number. The shape is identical throughout the event. |
| `GET /results` | `204` until public release, then `{phase, tiers}`. |
| `GET /screen/results` | Same as `/results`, except a signed-in host can also see the podium in the projector phase. |

Host phases progress from `idle` to `preview`, `projector`, and `public`. Each audience sees the complete podium at once. Each tier includes all soups tied at that placing and has the shape `{placing, soups: [{number, soupName, cookName, thumbnailUrl, photoUrl, spoons}]}`.

## Submissions and ballots

| Request | Payload | Success | Other errors |
| --- | --- | --- | --- |
| `POST /soups` | Multipart `cookName`, `soupName`, `photo`, `key` (client UUID), `token` (64 lowercase hex characters from 32 random bytes), and `generation` from /version | `{number, revision}`. Retry with the same key and token. | `400 invalid_photo`, `404 soup_missing` for an invalid token on an existing key, `409 submissions_closed/stale_state/reveal_active`, `410 soup_deleted`, `503 upload_failed` |
| `POST /ballots/check` | `{code, generation}` | `{ok: true}` for a valid, unused code. Checks the code without reserving it. | `400 invalid_code`, `409 used_code/voting_closed/stale_state` |
| `POST /ballots` | `{code, generation, requestId, allocations: [{number, spoons}]}`. Request ID is a client UUID. Use one allocation per soup, non-negative integer spoons, exactly 3 total, and the generation from /version. | `{ok: true}`. Retry the same payload and request ID on a connection failure. | `400 invalid_code/unknown_soup`, `409 used_code/voting_closed/stale_state/ballot_voided` |

New voting codes use a simple English vegetable or soup name followed immediately by one or two digits, for example `PEA7` or `STEW23`. Previously issued codes remain valid.

Keep the submission key and token client-side before the first upload so a lost response can be retried. Soup renaming and deletion require a signed-in host and use `POST /host/action`.

## Host endpoints

| Request | Payload | Success / other errors |
| --- | --- | --- |
| `GET /host/session` | | `{signedIn}`, including for visitors |
| `POST /host/login` | `{passcode}` | `{signedIn: true}` and session cookie, or `401 wrong_passcode` |
| `POST /host/logout` | `{}` | `{signedIn: false}` and cleared cookie |
| `GET /host/state` | | `{soups, turnout, submissionsOpen, votingOpen, version, reveal, tallies, cleanupPending}` |
| `GET /host/codes` | | `[{code, used}]`, sorted by code |
| `GET /host/backup` | | JSON attachment `{createdAt, soups, results, codes}` |
| `POST /host/generate-codes` | `{count}` with target in 1–200 | `{issued, added}`. Existing slips remain valid. |
| `POST /host/cleanup` | `{}` | `{cleanupPending}`. Retries up to 200 eligible Blob deletions. |
| `POST /host/action` | `{action, expectedVersion, ...fields}` | See below. |

Host soups add `cookName` and `revision` to public soup fields. Turnout is `{issued, used, remaining}`. Optional host `tallies` is `[{number, spoons}]` when enabled and idle, otherwise `null`. Backup `results` is `null` while idle and the flag is off, the podium during private preview and projection, or the full aggregate scores after public release or when the idle tally flag is on. A scored soup adds `cookName` and `spoons` to public soup fields.

### Host actions

Supply the version from the host state for every action. A changed version yields `409 stale_state`. Refresh and review the action again. Successful actions return `{ok: true}` unless shown otherwise.

| Action | Extra fields | Behavior and action-specific errors |
| --- | --- | --- |
| `toggle` | `field: "submissions" \| "voting"`, `open: boolean` | Set intake state. `409 reveal_active`. |
| `rename` | `number`, `soupName` | Rename a soup. `404 soup_missing`, `409 reveal_active`. |
| `delete` | `number`, optional `confirmed` | Returns `{voided}`. If the soup received votes, `409 confirm_void` includes the number of affected ballots. Ask the host to confirm and retry with `confirmed: true` and the same version. `404 soup_missing`, `409 reveal_active`. |
| `reset-code` | `code` | Returns `{voided: 0 \| 1}`. Frees the code by voiding any active ballot. `409 reveal_active`. |
| `start-reveal` | | Closes both intake toggles, snapshots scoring, and shows the podium to hosts only. `409 reveal_active`. |
| `show-projector` | | Share the preview with signed-in projector screens. `409 stale_state`. |
| `publish-reveal` | | Share the projected podium with everyone. `409 stale_state`. |
| `reset-reveal` | | Return to idle. Keep ballots and the current intake toggles. |
| `reset-event` | `confirmation: "איפוס פסטיבל המרקים"` | Wipe event records, restart numbering, and queue photos for deletion. Starts a new event generation with submissions open and voting closed. The previous `RESET SOUP FEST` phrase is still accepted by the API. |
