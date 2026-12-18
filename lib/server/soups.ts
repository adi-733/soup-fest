import type { PoolClient } from "pg";
import type { HostSoup, Soup } from "../types";
import { equal, hash } from "./auth";
import { bump, db, mutate, type EventRow } from "./db";
import { cleanBlobs, type Uploaded } from "./photos";
import { soupFields } from "./reveal";
import { Problem } from "./validation";
import { requireIdle } from "./voting";

type Stored = HostSoup & { editHash: string; deleted: boolean };
const ownerFields = `${soupFields}, revision, edit_hash AS "editHash", deleted`;

function authorize(row: { editHash: string } | undefined, token: string) {
  if (!row || !equal(row.editHash, hash(token))) {
    throw new Problem(404, "soup_missing", "This submission couldn't be found.");
  }
}

export async function gallery() {
  const { rows } = await db.query<Soup>(
    `SELECT ${soupFields} FROM soups WHERE NOT deleted ORDER BY number`
  );
  return rows;
}

export async function existingSubmission(key: string, token: string) {
  return existingSubmissionWith(db, key, token);
}

export async function attach(client: PoolClient, photo: Uploaded) {
  const removed = await client.query(
    "DELETE FROM blob_cleanup WHERE target = ANY($1::text[]) AND ready_at > now()",
    [photo.paths]
  );
  if (removed.rowCount !== photo.paths.length)
    throw new Error("Expired upload reservation");
}

async function releaseUnused(photo: Uploaded) {
  // On an uncertain commit this only touches paths that were never attached.
  await db.query(
    "UPDATE blob_cleanup SET ready_at = now() WHERE target = ANY($1::text[])",
    [photo.paths]
  );
  await cleanBlobs();
}

export async function createSoup(
  input: {
    soupName: string;
    cookName: string;
    key: string;
    token: string;
    generation: string;
  },
  photo: Uploaded
) {
  try {
    return await mutate(async (client, event) => {
      if (event.generation !== input.generation)
        throw new Problem(
          409,
          "stale_state",
          "The event changed. Reload and try again."
        );
      const existing = await existingSubmissionWith(
        client,
        input.key,
        input.token
      );
      if (existing) return existing;
      if (!event.submissions_open)
        throw new Problem(409, "submissions_closed", "Submissions are closed.");
      requireIdle(event);
      const {
        rows: [row],
      } = await client.query<{ number: number; revision: number }>(
        `INSERT INTO soups (soup_name, cook_name, submission_key, edit_hash, photo_url, thumbnail_url)
         VALUES ($1, $2, $3, $4, $5, $6) RETURNING number, revision`,
        [
          input.soupName,
          input.cookName,
          input.key,
          hash(input.token),
          photo.photoUrl,
          photo.thumbnailUrl,
        ]
      );
      await attach(client, photo);
      await bump(client);
      return row;
    });
  } finally {
    await releaseUnused(photo).catch(() => {});
  }
}

async function existingSubmissionWith(
  client: PoolClient | typeof db,
  key: string,
  token: string
) {
  const {
    rows: [row],
  } = await client.query<{
    number: number;
    revision: number;
    editHash: string;
    deleted: boolean;
  }>(
    'SELECT number, revision, edit_hash AS "editHash", deleted FROM soups WHERE submission_key = $1',
    [key]
  );
  if (!row) return null;
  authorize(row, token);
  if (row.deleted) throw new Problem(410, "soup_deleted", "That submission was deleted.");
  return { number: row.number, revision: row.revision };
}

async function queuePhotos(client: PoolClient, row: Soup) {
  await client.query(
    "INSERT INTO blob_cleanup (target) SELECT unnest($1::text[]) ON CONFLICT DO NOTHING",
    [[row.photoUrl, row.thumbnailUrl]]
  );
}

async function ownerRow(
  client: PoolClient | typeof db,
  number: number,
  token: string
) {
  const {
    rows: [row],
  } = await client.query<Stored>(
    `SELECT ${ownerFields} FROM soups WHERE number = $1`,
    [number]
  );
  authorize(row, token);
  return row;
}

export async function ownerStatus(number: number, token: string) {
  const row = await ownerRow(db, number, token);
  if (row.deleted) throw new Problem(410, "soup_deleted", "That submission was deleted.");
  return { number: row.number, revision: row.revision, soupName: row.soupName };
}

export async function editSoup(
  number: number,
  token: string,
  revision: number,
  changes: {
    soupName?: string;
    cookName?: string;
  },
  photo?: Uploaded
) {
  try {
    return await mutate(async (client, event) => {
      requireIdle(event);
      if (!event.submissions_open)
        throw new Problem(409, "submissions_closed", "Submissions are closed.");
      const row = await ownerRow(client, number, token);
      if (row.deleted) throw new Problem(410, "soup_deleted", "That submission was deleted.");
      if (row.revision !== revision)
        throw new Problem(
          409,
          "stale_soup",
          "The soup changed. Refresh and try again."
        );
      if (photo) {
        await attach(client, photo);
        await queuePhotos(client, row);
      }
      const {
        rows: [updated],
      } = await client.query<{ revision: number }>(
        `UPDATE soups SET soup_name = COALESCE($2, soup_name), cook_name = COALESCE($3, cook_name),
           photo_url = COALESCE($4, photo_url), thumbnail_url = COALESCE($5, thumbnail_url),
           revision = revision + 1 WHERE number = $1 RETURNING revision`,
        [
          number,
          changes.soupName,
          changes.cookName,
          photo?.photoUrl,
          photo?.thumbnailUrl,
        ]
      );
      await bump(client);
      return { number, revision: updated.revision };
    });
  } finally {
    if (photo) await releaseUnused(photo).catch(() => {});
  }
}

export async function removeSoup(
  client: PoolClient,
  event: EventRow,
  number: number,
  confirmed: boolean,
  token?: string
) {
  requireIdle(event);
  const {
    rows: [row],
  } = await client.query<Stored>(
    `SELECT ${ownerFields} FROM soups WHERE number = $1`,
    [number]
  );
  if (token) authorize(row, token);
  if (!row) throw new Problem(404, "soup_missing", "This submission couldn't be found.");
  if (row.deleted) return { voided: 0 };
  const {
    rows: [count],
  } = await client.query<{ total: number }>(
    "SELECT count(*)::int AS total FROM allocations WHERE soup_number = $1",
    [number]
  );
  if (count.total && !confirmed) {
    throw new Problem(
      409,
      "confirm_void",
      `Deleting this soup will void ${count.total} ballot(s) and free their codes. Confirm deletion to continue.`
    );
  }
  const deleted = await client.query(
    `WITH removed AS (
       DELETE FROM ballots WHERE code IN (SELECT code FROM allocations WHERE soup_number = $1)
       RETURNING request_id
     )
     UPDATE ballot_receipts SET voided = true WHERE request_id IN (SELECT request_id FROM removed)`,
    [number]
  );
  await queuePhotos(client, row);
  await client.query(
    "UPDATE soups SET deleted = true, cook_name = '', soup_name = '', photo_url = '', thumbnail_url = '' WHERE number = $1",
    [number]
  );
  await bump(client);
  return { voided: deleted.rowCount ?? 0 };
}

export async function resetEvent(client: PoolClient) {
  await client.query(
    `INSERT INTO blob_cleanup (target)
      SELECT photo_url FROM soups WHERE NOT deleted UNION SELECT thumbnail_url FROM soups WHERE NOT deleted
      ON CONFLICT DO NOTHING`
  );
  await client.query("DELETE FROM voting_codes");
  await client.query("DELETE FROM ballot_receipts");
  await client.query("DELETE FROM soups");
  await client.query("ALTER SEQUENCE soups_number_seq RESTART WITH 1");
  await client.query(`UPDATE event SET generation = gen_random_uuid(), reveal_step = -1, countdown_until = NULL, podium = NULL,
    results = NULL, submissions_open = true, voting_open = false WHERE id = 1`);
  await bump(client);
}
