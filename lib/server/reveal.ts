import type { PoolClient } from "pg";
import type { Reveal, ScoredSoup, Tier } from "../types";
import { db, type EventRow } from "./db";
import { Problem } from "./validation";

export const soupFields = `number, soup_name AS "soupName", thumbnail_url AS "thumbnailUrl", photo_url AS "photoUrl"`;
const cookField = 'cook_name AS "cookName"';

export async function getScores(client: PoolClient) {
  const { rows } = await client.query<ScoredSoup>(
    `SELECT ${soupFields}, ${cookField}, COALESCE(SUM(spoons), 0)::int AS spoons
     FROM soups LEFT JOIN allocations ON soup_number = number
     WHERE NOT deleted GROUP BY number ORDER BY spoons DESC, number`,
  );
  return rows;
}

export function podiumFor(results: ScoredSoup[]): Tier[] {
  const tiers: Tier[] = [];
  const sorted = [...results].sort((a, b) => b.spoons - a.spoons || a.number - b.number);
  for (const soup of sorted) {
    if (soup.spoons === 0) break;
    const previous = tiers.at(-1);
    if (previous?.soups[0].spoons === soup.spoons) {
      previous.soups.push(soup);
    } else {
      if (tiers.length === 3) break;
      tiers.push({ placing: tiers.length + 1, soups: [soup] });
    }
  }
  return tiers.reverse();
}

type RevealRow = Pick<EventRow, "reveal_step" | "countdown_until"> & {
  tier_count: number;
  tiers: Tier[];
  placing: number | null;
};

// Slice inside Postgres so the public reader never loads a future tier's soup data.
export const revealFields = `
  reveal_step, countdown_until, COALESCE(jsonb_array_length(podium), 0) AS tier_count,
  COALESCE((SELECT jsonb_agg(tier ORDER BY position)
            FROM jsonb_array_elements(podium) WITH ORDINALITY AS p(tier, position)
            WHERE position <= reveal_step / 2), '[]'::jsonb) AS tiers,
  CASE WHEN reveal_step BETWEEN 1 AND 2 * jsonb_array_length(podium)
       THEN (podium -> ((reveal_step - 1) / 2) ->> 'placing')::int END AS placing`;

export function revealFrom(row: RevealRow): Reveal {
  const step = row.reveal_step;
  let phase: Reveal["phase"];
  if (step === -1) phase = "idle";
  else if (step === 0) phase = "countdown";
  else if (step > 2 * row.tier_count) phase = "finished";
  else phase = step % 2 ? "drumroll" : "revealed";
  return {
    phase, step, placing: row.placing, tiers: row.tiers,
    countdownUntil: phase === "countdown" ? row.countdown_until?.getTime() ?? null : null,
  };
}

export async function publicReveal() {
  const { rows: [row] } = await db.query<RevealRow>(`SELECT ${revealFields} FROM event WHERE id = 1`);
  return row.reveal_step === -1 ? null : revealFrom(row);
}

export async function startReveal(client: PoolClient, event: EventRow) {
  if (event.reveal_step !== -1) throw new Problem(409, "reveal_active", "The reveal has already started.");
  const results = await getScores(client);
  const podium = podiumFor(results);
  await client.query(
    `UPDATE event SET reveal_step = 0, countdown_until = clock_timestamp() + interval '10 seconds',
      podium = $1, results = $2, voting_open = false, submissions_open = false WHERE id = 1`,
    [JSON.stringify(podium), JSON.stringify(results)],
  );
}

export async function advanceReveal(client: PoolClient, event: EventRow, expectedStep: number) {
  if (event.reveal_step !== expectedStep || expectedStep < 0 || expectedStep > (event.podium?.length ?? 0) * 2) {
    throw new Problem(409, "stale_state", "The reveal step changed. Refresh and try again.");
  }
  if (expectedStep === 0) {
    const { rows: [row] } = await client.query<{ ready: boolean }>(
      "SELECT clock_timestamp() >= countdown_until AS ready FROM event WHERE id = 1",
    );
    if (!row.ready) throw new Problem(409, "countdown_running", "Wait until the countdown finishes.");
  }
  await client.query("UPDATE event SET reveal_step = reveal_step + 1 WHERE id = 1");
}
