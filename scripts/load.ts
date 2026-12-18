import { randomUUID } from "node:crypto";
import { performance } from "node:perf_hooks";
import type { CodeUsage, Soup, Version } from "../lib/types";
import { fail, integerArg } from "./env";

async function main() {
  const site = new URL(process.argv[2]);
  if (site.protocol !== "https:" && !(site.protocol === "http:" && ["localhost", "127.0.0.1", "[::1]"].includes(site.hostname))) {
    throw new Error("Use HTTPS or localhost");
  }
  const guests = integerArg(process.argv[3], 35, 1, 35);
  const passcode = process.env.HOST_PASSCODE;
  if (!passcode) throw new Error("Set HOST_PASSCODE");
  async function request(path: string, payload?: unknown, cookie?: string) {
    return fetch(new URL(`/api/${path}`, site), {
      method: payload === undefined ? "GET" : "POST",
      redirect: "error",
      headers: { ...(payload === undefined ? {} : { "Content-Type": "application/json" }), ...(cookie ? { Cookie: cookie } : {}) },
      body: payload === undefined ? undefined : JSON.stringify(payload),
      signal: AbortSignal.timeout(60_000),
    });
  }

  const session = await request("host/login", { passcode });
  const cookie = session.headers.getSetCookie()[0]?.split(";")[0];
  if (!session.ok || !cookie) throw new Error("Host sign-in failed");
  const codes = await request("host/codes", undefined, cookie);
  if (!codes.ok) throw new Error("Code lookup failed");
  const available = (await codes.json() as CodeUsage[]).filter(entry => !entry.used);
  if (available.length < guests) throw new Error("Generate enough unspent codes first");
  const initial = await request("version");
  if (!initial.ok || !(await initial.json() as Version).votingOpen) throw new Error("Open voting first");

  const started = performance.now();
  const attempts = await Promise.allSettled(available.slice(0, guests).map(async ({ code }) => {
    const [status, gallery, reveal] = await Promise.all([request("version"), request("soups"), request("results")]);
    if (!status.ok || !gallery.ok || reveal.status !== 204) throw new Error("Unexpected browse response");
    const [{ generation }, soups] = await Promise.all([status.json() as Promise<Version>, gallery.json() as Promise<Soup[]>]);
    if (!soups.length) throw new Error("No soups");
    const result = await request("ballots", {
      code, generation, requestId: randomUUID(), allocations: [{ number: soups[0].number, spoons: 3 }],
    });
    return result.status;
  }));
  const counts: Record<string, number> = {};
  for (const attempt of attempts) {
    const outcome = attempt.status === "fulfilled" ? String(attempt.value) : "request_failed";
    counts[outcome] = (counts[outcome] ?? 0) + 1;
  }
  console.log(`${guests} משתתפים בתוך ${Math.round(performance.now() - started)} אלפיות שנייה`, counts);
  if (counts["200"] !== guests) process.exitCode = 1;
}

main().catch(() => fail("Load test stopped. Use a rehearsal URL with HOST_PASSCODE, open voting, at least one soup, and enough unspent slips."));
