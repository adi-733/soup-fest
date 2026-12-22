import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import { test } from "node:test";
import { Pool } from "pg";

const url = process.env.TEST_DATABASE_URL;

test("PostgreSQL voting, privacy, and rehearsal", { skip: url ? false : "Set TEST_DATABASE_URL to run real PostgreSQL tests" }, async t => {
  assert.ok(url);
  const schema = `soup_test_${randomUUID().replaceAll("-", "")}`;
  const isolated = new URL(url);
  isolated.searchParams.set("options", `-c search_path=${schema}`);
  const admin = new Pool({ connectionString: url });
  await admin.query(`CREATE SCHEMA ${schema}`);
  process.env.DATABASE_URL = isolated.toString();
  const { db, mutate, bump } = await import("../lib/server/db");
  t.after(async () => {
    await db.end();
    await admin.query(`DROP SCHEMA ${schema} CASCADE`);
    await admin.end();
  });
  await db.query(await readFile("schema.sql", "utf8"));
  const { GET, POST } = await import("../app/api/[...endpoint]/route");
  const { hash } = await import("../lib/server/auth");
  const { shareReveal, visibleReveal, startReveal } = await import("../lib/server/reveal");
  const { backup, hostState, listCodes } = await import("../lib/server/host");
  const { removeSoup, resetEvent } = await import("../lib/server/soups");
  const { generateCodes, resetCode } = await import("../lib/server/voting");
  const { rows: [event] } = await db.query<{ generation: string }>("SELECT generation FROM event");
  for (const index of [1, 2, 3, 4]) {
    await db.query(
      "INSERT INTO soups (submission_key, edit_hash, soup_name, cook_name, photo_url, thumbnail_url) VALUES ($1, $2, $3, $4, $5, $6)",
      [randomUUID(), hash("a".repeat(64)), `Soup ${index}`, `SecretCook${index}`, `https://blob.example/full-${index}.jpg`, `https://blob.example/thumb-${index}.jpg`],
    );
  }
  assert.deepEqual(await generateCodes(35), { added: 35, issued: 35 });
  assert.deepEqual(await generateCodes(35), { added: 0, issued: 35 });
  const codes = (await listCodes()).map(row => row.code);
  assert.equal(new Set(codes).size, 35);
  assert.ok(codes.every(code => /^[A-Z]+[2-9]{1,2}$/.test(code)));

  const context = (path: string) => ({ params: Promise.resolve({ endpoint: path.split("/") }) });
  const get = (path: string) => GET(new Request(`http://localhost/api/${path}`), context(path));
  const check = (code: string) => POST(
    new Request("http://localhost/api/ballots/check", {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ code, generation: event.generation }),
    }), context("ballots/check"),
  );
  const vote = (code: string, number: number, requestId = randomUUID()) => POST(
    new Request("http://localhost/api/ballots", {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ code, requestId, generation: event.generation, allocations: [{ number, spoons: 3 }] }),
    }), context("ballots"),
  );
  const open = () => mutate(async client => {
    await client.query("UPDATE event SET voting_open = true WHERE id = 1");
    await bump(client);
  });
  const resetLimiter = () => db.query("DELETE FROM rate_limits WHERE scope = 'vote'");

  await t.test("closed voting and unknown soup reject without spending a code", async () => {
    assert.equal((await (await vote(codes[0], 1)).json()).kind, "voting_closed");
    await open();
    assert.equal((await (await vote(codes[0], 999)).json()).kind, "unknown_soup");
    assert.equal((await hostState()).turnout.used, 0);
  });

  await t.test("preflight accepts unused codes and rejects unknown codes without casting a ballot", async () => {
    const unused = await check(codes[0]);
    const unknown = await check("UNKNOWN23");
    assert.equal(unused.status, 200);
    assert.equal(unknown.status, 400);
    assert.deepEqual(await unused.json(), { ok: true });
    assert.equal((await unknown.json()).kind, "invalid_code");
    assert.equal((await hostState()).turnout.used, 0);
  });

  await t.test("one concurrent winner, safe retry, and no vote-to-code link in host outputs", async () => {
    const ids = Array.from({ length: 24 }, () => randomUUID());
    const responses = await Promise.all(ids.map(id => vote(codes[0], 1, id)));
    const winner = responses.findIndex(response => response.status === 200);
    assert.ok(winner >= 0);
    assert.equal(responses.filter(response => response.status === 200).length, 1);
    assert.ok(responses.every(response => [200, 409].includes(response.status)));
    assert.equal((await vote(codes[0], 1, ids[winner])).status, 200);
    const used = await check(` ${codes[0].toLowerCase()} `);
    assert.equal(used.status, 409);
    assert.equal((await used.json()).kind, "used_code");
    assert.equal((await hostState()).turnout.used, 1);
    const copy = await backup();
    assert.deepEqual(Object.keys(copy.codes[0]).sort(), ["code", "used"]);
    assert.ok(!("ballots" in copy));
    await resetLimiter();
  });

  await t.test("the full podium reaches hosts, then the projector, then guests", async () => {
    const gallery = await get("soups");
    assert.equal(gallery.headers.get("Cache-Control"), "no-store");
    const soups = await gallery.json();
    assert.equal(soups.length, 4);
    assert.ok(soups.every((soup: Record<string, unknown>) =>
      Object.keys(soup).sort().join(",") === "number,photoUrl,soupName,thumbnailUrl"));
    assert.ok(!JSON.stringify(soups).includes("SecretCook"));
    assert.equal((await get("results")).status, 204);
    assert.ok(!(await (await get("version")).text()).includes("SecretCook"));

    assert.equal((await vote(codes[1], 1)).status, 200);
    assert.equal((await vote(codes[2], 2)).status, 200);
    assert.equal((await vote(codes[3], 2)).status, 200);
    assert.equal((await vote(codes[4], 2)).status, 200);
    assert.equal((await vote(codes[5], 3)).status, 200);
    const share = (audience: "projector" | "public") =>
      mutate((client, event) => shareReveal(client, event, audience));
    await assert.rejects(() => share("projector"), { kind: "stale_state" });
    await mutate(startReveal);
    const preview = await hostState();
    assert.equal(preview.reveal.phase, "preview");
    assert.deepEqual(preview.reveal.tiers.map(tier => tier.placing), [3, 2, 1]);
    assert.equal(preview.votingOpen || preview.submissionsOpen, false);
    assert.equal((await get("results")).status, 204);
    assert.equal(await visibleReveal(true), null);
    await assert.rejects(() => share("public"), { kind: "stale_state" });

    await share("projector");
    await assert.rejects(() => share("projector"), { kind: "stale_state" });
    assert.deepEqual(await visibleReveal(true), { ...preview.reveal, phase: "projector" });
    assert.equal((await get("results")).status, 204);

    await share("public");
    await assert.rejects(() => share("public"), { kind: "stale_state" });
    assert.deepEqual(await (await get("results")).json(), { ...preview.reveal, phase: "public" });
    assert.deepEqual(await visibleReveal(true), (await hostState()).reveal);
    const complete = await (await get("results")).text();
    assert.ok(complete.includes("SecretCook2") && !complete.includes("SecretCook4"));
    assert.ok(!(await (await get("soups")).text()).includes("SecretCook"));
  });

  await t.test("reset reveal, reset code, confirm soup deletion, and wipe event", async () => {
    await mutate(async client => {
      await client.query("UPDATE event SET reveal_step = -1, countdown_until = NULL, podium = NULL, results = NULL");
      await bump(client);
    });
    assert.equal((await get("results")).status, 204);
    assert.equal((await hostState()).turnout.used, 6);
    assert.equal((await mutate(client => resetCode(client, codes[5]))).voided, 1);
    const remove = (confirmed: boolean) => mutate((client, event) => removeSoup(client, event, 1, confirmed));
    await assert.rejects(() => remove(false), { kind: "confirm_void" });
    assert.equal((await remove(true)).voided, 2);
    assert.equal((await hostState()).turnout.used, 3);
    assert.deepEqual((await (await get("soups")).json()).map((soup: { number: number }) => soup.number), [2, 3, 4]);
    await open();
    assert.equal((await vote(codes[0], 2)).status, 200);
    assert.equal((await vote(codes[5], 3)).status, 200);
    await mutate(resetEvent);
    assert.equal((await hostState()).turnout.issued, 0);
    assert.equal((await hostState()).soups.length, 0);
    assert.equal((await hostState()).cleanupPending, 8);
    assert.equal((await get("results")).status, 204);
  });
});
