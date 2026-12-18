import { Pool, type PoolClient } from "pg";
import type { ScoredSoup, Tier } from "../types";

export const db = new Pool({
  connectionString: process.env.DATABASE_URL,
  max: 5,
  idleTimeoutMillis: 5_000,
  connectionTimeoutMillis: 8_000,
});
db.on("error", () => console.error("Idle database connection failed"));

export type EventRow = {
  version: string;
  generation: string;
  submissions_open: boolean;
  voting_open: boolean;
  reveal_step: number;
  countdown_until: Date | null;
  podium: Tier[] | null;
  results: ScoredSoup[] | null;
};

export async function transaction<T>(work: (client: PoolClient) => Promise<T>): Promise<T> {
  const client = await db.connect();
  let discard = false;
  try {
    await client.query("BEGIN");
    const result = await work(client);
    await client.query("COMMIT");
    return result;
  } catch (error) {
    try {
      await client.query("ROLLBACK");
    } catch {
      discard = true;
    }
    throw error;
  } finally {
    client.release(discard);
  }
}

// All event mutations acquire this lock first, including votes and reveal changes.
export async function mutate<T>(work: (client: PoolClient, event: EventRow) => Promise<T>) {
  return transaction(async (client) => {
    const { rows: [event] } = await client.query<EventRow>("SELECT * FROM event WHERE id = 1 FOR UPDATE");
    return work(client, event);
  });
}

export function bump(client: PoolClient) {
  return client.query("UPDATE event SET version = version + 1 WHERE id = 1");
}
