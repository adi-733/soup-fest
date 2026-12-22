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

type RevealRow = Pick<EventRow, "reveal_step" | "podium">;

export function revealFrom(row: RevealRow): Reveal {
  const phase = row.reveal_step === 0 ? "preview"
    : row.reveal_step === 1 ? "projector"
    : row.reveal_step === 2 ? "public" : "idle";
  return { phase, tiers: phase === "idle" ? [] : row.podium ?? [] };
}

// Slice inside Postgres so the public reader never loads a future tier's soup data.
export async function visibleReveal(projector: boolean) {
  const { rows: [row] } = await db.query<RevealRow>(
    `SELECT reveal_step, podium FROM event
     WHERE id = 1 AND countdown_until IS NULL AND reveal_step BETWEEN $1 AND 2`,
    [projector ? 1 : 2],
  );
  return row ? revealFrom(row) : null;
}

export async function startReveal(client: PoolClient, event: EventRow) {
  if (event.reveal_step !== -1) throw new Problem(409, "reveal_active", "The reveal has already started.");
  const results = await getScores(client);
  const podium = podiumFor(results);
  await client.query(
    `UPDATE event SET reveal_step = 0, countdown_until = NULL,
      podium = $1, results = $2, voting_open = false, submissions_open = false WHERE id = 1`,
    [JSON.stringify(podium), JSON.stringify(results)],
  );
}

export async function shareReveal(client: PoolClient, event: EventRow, audience: "projector" | "public") {
  const expected = audience === "projector" ? 0 : 1;
  if (event.reveal_step !== expected || event.countdown_until !== null) {
    throw new Problem(409, "stale_state", "The reveal stage changed. Refresh and try again.");
  }
  await client.query("UPDATE event SET reveal_step = reveal_step + 1 WHERE id = 1");
}
