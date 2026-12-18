import { randomInt } from "node:crypto";
import type { PoolClient } from "pg";
import type { z } from "zod";
import { hash } from "./auth";
import { bump, mutate, type EventRow } from "./db";
import { ballot, count, parse, Problem } from "./validation";

const words = [
  "ACORN", "AMBER", "APPLE", "BERRY", "BEAN", "BEET", "BREAD", "BROTH", "BUNCH",
  "BURGER", "CARP", "CASHEW", "CHARD", "CHEESE", "CHEF", "CHERRY", "CREAM", "CRESS",
  "CUP", "CURD", "CURRY", "DASH", "DATE", "FEAST", "FETA", "FUDGE", "GRAPE", "GUAVA",
  "HERB", "HUMMUS", "JAM", "KEBAB", "KETCHUP", "MASH", "MEAT", "MUG", "NECTAR",
  "NUT", "PAPAYA", "PASTA", "PEACH", "PEAR", "PEPPER", "PRAWN", "PRETZ",
  "REEF", "SAGE", "SAUCE", "SEED", "SESAME", "SHACK", "SNACK", "SPRAY",
  "STEAK", "STEW", "SUGAR", "TART", "TEA", "THYME", "TRAY", "TUNA", "WHEAT", "YAM",
].filter(word => !/[OIL]/.test(word));
const digits = "23456789";

export async function generateCodes(target: number) {
  parse(count, target);
  return mutate(async client => {
    const { rows: [row] } = await client.query<{ issued: number }>("SELECT count(*)::int AS issued FROM voting_codes");
    let issued = row.issued;
    while (issued < target) {
      const suffix = Array.from({ length: 4 }, () => digits[randomInt(digits.length)]).join("");
      const value = `${words[randomInt(words.length)]}-${suffix}`;
      const inserted = await client.query("INSERT INTO voting_codes VALUES ($1) ON CONFLICT DO NOTHING", [value]);
      issued += inserted.rowCount ?? 0;
    }
    if (issued !== row.issued) await bump(client);
    return { issued, added: issued - row.issued };
  });
}

export function requireIdle(event: EventRow) {
  if (event.reveal_step !== -1) throw new Problem(409, "reveal_active", "Reset the reveal before changing soups or votes.");
}

export async function castBallot(input: z.output<typeof ballot>, requestId: string, generation: string) {
  const { code, allocations } = parse(ballot, input);
  const requestHash = hash(JSON.stringify([code, [...allocations].sort((a, b) => a.number - b.number)]));
  return mutate(async (client, event) => {
    if (event.generation !== generation) throw new Problem(409, "stale_state", "The event changed. Review your ballot again.");
    const receipt = await client.query<{ request_hash: string; voided: boolean }>(
      "SELECT request_hash, voided FROM ballot_receipts WHERE request_id = $1", [requestId],
    );
    if (receipt.rows[0]?.request_hash === requestHash) {
      if (receipt.rows[0].voided) throw new Problem(409, "ballot_voided", "That ballot was voided. Review your selections to vote again.");
      return;
    }
    if (receipt.rowCount) throw new Problem(409, "stale_state", "Review your ballot again.");
    if (!event.voting_open) throw new Problem(409, "voting_closed", "Voting is closed.");
    const found = await client.query("SELECT 1 FROM voting_codes WHERE code = $1", [code]);
    if (!found.rowCount) throw new Problem(400, "invalid_code", "That code didn't work.");
    const used = await client.query("SELECT 1 FROM ballots WHERE code = $1", [code]);
    if (used.rowCount) throw new Problem(409, "used_code", "That code has already been used.");
    const numbers = allocations.map(entry => entry.number);
    const soups = await client.query("SELECT number FROM soups WHERE NOT deleted AND number = ANY($1::int[])", [numbers]);
    if (soups.rowCount !== numbers.length) {
      throw new Problem(400, "unknown_soup", "A selected soup is no longer available. Review your ballot.");
    }
    await client.query("INSERT INTO ballot_receipts (request_id, request_hash) VALUES ($1, $2)", [requestId, requestHash]);
    await client.query("INSERT INTO ballots VALUES ($1, $2)", [code, requestId]);
    const positive = allocations.filter(entry => entry.spoons > 0);
    await client.query(
      "INSERT INTO allocations SELECT $1, entry.number, entry.spoons FROM unnest($2::int[], $3::int[]) AS entry(number, spoons)",
      [code, positive.map(entry => entry.number), positive.map(entry => entry.spoons)],
    );
    await bump(client);
  });
}

export async function resetCode(client: PoolClient, code: string) {
  const result = await client.query(
    `WITH removed AS (DELETE FROM ballots WHERE code = $1 RETURNING request_id)
     UPDATE ballot_receipts SET voided = true WHERE request_id IN (SELECT request_id FROM removed)`, [code],
  );
  return { voided: result.rowCount ?? 0 };
}
