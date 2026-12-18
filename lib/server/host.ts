import type { PoolClient } from "pg";
import type { CodeUsage, HostSoup, HostState, ScoredSoup } from "../types";
import { db, transaction, type EventRow } from "./db";
import { getScores, revealFields, revealFrom, soupFields } from "./reveal";

export async function listCodes(client: PoolClient | typeof db = db) {
  const { rows } = await client.query<CodeUsage>(
    "SELECT voting_codes.code, ballots.code IS NOT NULL AS used FROM voting_codes LEFT JOIN ballots USING (code) ORDER BY voting_codes.code",
  );
  return rows;
}

async function snapshot(client: PoolClient) {
  await client.query("SET TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY");
  const { rows: [event] } = await client.query<EventRow & Parameters<typeof revealFrom>[0]>(
    `SELECT submissions_open, voting_open, version, ${revealFields} FROM event WHERE id = 1`,
  );
  const { rows: soups } = await client.query<HostSoup>(
    `SELECT ${soupFields}, cook_name AS "cookName", revision FROM soups WHERE NOT deleted ORDER BY number`,
  );
  return { event, soups, reveal: revealFrom(event) };
}

function canSeeTallies() {
  return process.env.HOST_CAN_SEE_TALLIES === "true";
}

export function hostState(): Promise<HostState> {
  return transaction(async client => {
    const { event, soups, reveal } = await snapshot(client);
    const { rows: [turnout] } = await client.query<{ issued: number; used: number }>(
      "SELECT (SELECT count(*)::int FROM voting_codes) AS issued, (SELECT count(*)::int FROM ballots) AS used",
    );
    const { rows: [cleanup] } = await client.query<{ pending: number }>(
      "SELECT count(*)::int AS pending FROM blob_cleanup WHERE ready_at <= now()",
    );
    const tallies = reveal.phase === "idle" && canSeeTallies()
      ? (await getScores(client)).map(({ number, spoons }) => ({ number, spoons }))
      : null;
    return {
      soups, turnout: { ...turnout, remaining: turnout.issued - turnout.used },
      submissionsOpen: event.submissions_open, votingOpen: event.voting_open, version: event.version,
      reveal, tallies, cleanupPending: cleanup.pending,
    };
  });
}

export function backup() {
  return transaction(async client => {
    const { soups, reveal } = await snapshot(client);
    let results: ScoredSoup[] | null = null;
    if (reveal.phase === "finished") {
      const { rows: [row] } = await client.query<{ results: ScoredSoup[] }>("SELECT results FROM event WHERE id = 1");
      results = row.results;
    } else if (reveal.phase === "idle" && canSeeTallies()) {
      results = await getScores(client);
    } else if (reveal.phase !== "idle") {
      results = reveal.tiers.flatMap(tier => tier.soups);
    }
    return { createdAt: new Date().toISOString(), soups, results, codes: await listCodes(client) };
  });
}
