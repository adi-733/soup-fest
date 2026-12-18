import { z } from "zod";
import {
  isHost,
  rateLimit,
  requireHost,
  signIn,
  signOut,
} from "../../../lib/server/auth";
import { bump, db, mutate } from "../../../lib/server/db";
import { backup, hostState, listCodes } from "../../../lib/server/host";
import { cleanBlobs, uploadPhoto } from "../../../lib/server/photos";
import {
  advanceReveal,
  publicReveal,
  startReveal,
} from "../../../lib/server/reveal";
import {
  createSoup,
  editSoup,
  existingSubmission,
  gallery,
  ownerStatus,
  removeSoup,
  resetEvent,
} from "../../../lib/server/soups";
import {
  ballot,
  code,
  count,
  key,
  name,
  number,
  parse,
  Problem,
  token,
} from "../../../lib/server/validation";
import {
  castBallot,
  generateCodes,
  requireIdle,
  resetCode,
} from "../../../lib/server/voting";
import { resetConfirmation } from "../../../lib/labels";
import type { Version } from "../../../lib/types";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";
export const maxDuration = 60;

const noStore = { "Cache-Control": "no-store" };
const json = (body: unknown, headers?: Record<string, string>) =>
  Response.json(body, { headers: { ...noStore, ...headers } });

function errorResponse(error: unknown) {
  if (error instanceof Problem)
    return Response.json(
      { error: error.message, kind: error.kind },
      { status: error.status, headers: noStore }
    );
  console.error("Soup Fest API operation failed");
  return Response.json(
    { error: "Something went wrong. Please try again.", kind: "server_error" },
    { status: 500, headers: noStore }
  );
}

function missing(): never {
  throw new Problem(404, "not_found", "This endpoint doesn't exist.");
}

type Context = { params: Promise<{ endpoint: string[] }> };

export async function GET(_request: Request, context: Context) {
  try {
    const path = (await context.params).endpoint.join("/");
    switch (path) {
      case "version": {
        const {
          rows: [row],
        } = await db.query<
          Omit<Version, "serverTime"> & { serverTime: string }
        >(
          `SELECT version, generation, submissions_open AS "submissionsOpen", voting_open AS "votingOpen",
             floor(extract(epoch FROM clock_timestamp()) * 1000)::bigint AS "serverTime" FROM event WHERE id = 1`
        );
        return json({ ...row, serverTime: Number(row.serverTime) });
      }
      case "soups":
        return json(await gallery());
      case "results": {
        const reveal = await publicReveal();
        return reveal
          ? json(reveal)
          : new Response(null, { status: 204, headers: noStore });
      }
      case "host/session":
        return json({ signedIn: await isHost() });
      case "host/state":
        await requireHost();
        return json(await hostState());
      case "host/codes":
        await requireHost();
        return json(await listCodes());
      case "host/backup":
        await requireHost();
        return json(await backup(), {
          "Content-Disposition": 'attachment; filename="soup-fest-backup.json"',
        });
      default:
        return missing();
    }
  } catch (error) {
    return errorResponse(error);
  }
}

async function body(request: Request) {
  try {
    return await request.json();
  } catch {
    throw new Problem(400, "invalid_input", "Send a valid JSON request.");
  }
}

async function form(request: Request) {
  try {
    return await request.formData();
  } catch {
    throw new Problem(
      400,
      "invalid_input",
      "Send a photo and the required fields."
    );
  }
}

async function photoFrom(file: FormDataEntryValue | null) {
  if (!(file instanceof File) || file.size < 1 || file.size > 3_500_000) {
    throw new Problem(
      400,
      "invalid_photo",
      "Choose a photo under 3.5 MB."
    );
  }
  return uploadPhoto(Buffer.from(await file.arrayBuffer()));
}

const version = z.string().regex(/^\d{1,20}$/);
const confirm = z.boolean().default(false);
const checked = { expectedVersion: version };
const hostAction = z.discriminatedUnion("action", [
  z.strictObject({
    ...checked,
    action: z.literal("toggle"),
    field: z.enum(["submissions", "voting"]),
    open: z.boolean(),
  }),
  z.strictObject({
    ...checked,
    action: z.literal("rename"),
    number,
    soupName: name,
  }),
  z.strictObject({
    ...checked,
    action: z.literal("delete"),
    number,
    confirmed: confirm,
  }),
  z.strictObject({ ...checked, action: z.literal("reset-code"), code }),
  z.strictObject({ ...checked, action: z.literal("start-reveal") }),
  z.strictObject({
    ...checked,
    action: z.literal("next"),
    expectedStep: z.number().int().min(0).max(6),
  }),
  z.strictObject({ ...checked, action: z.literal("reset-reveal") }),
  z.strictObject({
    ...checked,
    action: z.literal("reset-event"),
    confirmation: z.enum([resetConfirmation, "RESET SOUP FEST"]),
  }),
]);

export async function POST(request: Request, context: Context) {
  try {
    const origin = request.headers.get("origin");
    const requestUrl = new URL(request.url);
    const protocol = process.env.VERCEL ? "https:" : requestUrl.protocol;
    const host = request.headers.get("host") ?? requestUrl.host;
    if (
      request.headers.get("sec-fetch-site") === "cross-site" ||
      (origin && origin !== `${protocol}//${host}`)
    ) {
      throw new Problem(
        403,
        "cross_origin",
        "Use this site's own page to send changes."
      );
    }
    const path = (await context.params).endpoint.join("/");
    switch (path) {
      case "soups": {
        await rateLimit(request, "submit", 45, 60);
        const fields = await form(request);
        const input = {
          soupName: parse(name, fields.get("soupName")),
          cookName: parse(name, fields.get("cookName")),
          key: parse(key, fields.get("key")),
          token: parse(token, fields.get("token")),
          generation: parse(key, fields.get("generation")),
        };
        const existing = await existingSubmission(input.key, input.token);
        if (existing) return json(existing);
        const {
          rows: [event],
        } = await db.query(
          "SELECT submissions_open, generation FROM event WHERE id = 1"
        );
        if (!event.submissions_open)
          throw new Problem(409, "submissions_closed", "Submissions are closed.");
        if (event.generation !== input.generation)
          throw new Problem(
            409,
            "stale_state",
            "The event changed. Reload and try again."
          );
        return json(
          await createSoup(input, await photoFrom(fields.get("photo")))
        );
      }
      case "soups/owner": {
        const input = parse(
          z.strictObject({ number, token }),
          await body(request)
        );
        return json(await ownerStatus(input.number, input.token));
      }
      case "soups/edit": {
        await rateLimit(request, "submit", 45, 60);
        const fields = await form(request);
        const target = parse(
          z.strictObject({ number, token, revision: number }),
          {
            number: Number(fields.get("number")),
            revision: Number(fields.get("revision")),
            token: fields.get("token"),
          }
        );
        const changes = {
          soupName: fields.has("soupName")
            ? parse(name, fields.get("soupName"))
            : undefined,
          cookName: fields.has("cookName")
            ? parse(name, fields.get("cookName"))
            : undefined,
        };
        await ownerStatus(target.number, target.token);
        if (!changes.soupName && !changes.cookName && !fields.has("photo")) {
          throw new Problem(
            400,
            "invalid_input",
            "Enter a change before saving."
          );
        }
        const photo = fields.has("photo")
          ? await photoFrom(fields.get("photo"))
          : undefined;
        return json(
          await editSoup(
            target.number,
            target.token,
            target.revision,
            changes,
            photo
          )
        );
      }
      case "soups/delete": {
        await rateLimit(request, "submit", 45, 60);
        const input = parse(
          z.strictObject({ number, token, confirmed: confirm }),
          await body(request)
        );
        if (!input.confirmed)
          throw new Problem(
            409,
            "confirm_void",
            "Deleting your soup also voids any ballots that included it. Confirm deletion to continue."
          );
        await mutate((client, event) =>
          removeSoup(client, event, input.number, true, input.token)
        );
        await cleanBlobs();
        return json({ ok: true });
      }
      case "ballots": {
        await rateLimit(request, "vote", 45, 60);
        const { requestId, generation, ...input } = parse(
          ballot.safeExtend({ requestId: key, generation: key }),
          await body(request)
        );
        await castBallot(input, requestId, generation);
        return json({ ok: true });
      }
      case "host/login": {
        await rateLimit(request, "host-login", 6, 60);
        const { passcode } = parse(
          z.strictObject({ passcode: z.string().min(1).max(256) }),
          await body(request)
        );
        await signIn(passcode);
        return json({ signedIn: true });
      }
      case "host/logout":
        await signOut();
        return json({ signedIn: false });
      case "host/generate-codes": {
        await requireHost();
        const { count: target } = parse(
          z.strictObject({ count }),
          await body(request)
        );
        return json(await generateCodes(target));
      }
      case "host/cleanup":
        await requireHost();
        await cleanBlobs();
        return json({ cleanupPending: (await hostState()).cleanupPending });
      case "host/action": {
        await requireHost();
        const input = parse(hostAction, await body(request));
        const result = await mutate(async (client, event) => {
          if (event.version !== input.expectedVersion)
            throw new Problem(
              409,
              "stale_state",
              "The event changed. Review the latest state and try again."
            );
          switch (input.action) {
            case "toggle":
              requireIdle(event);
              if (input.field === "submissions")
                await client.query(
                  "UPDATE event SET submissions_open = $1 WHERE id = 1",
                  [input.open]
                );
              else
                await client.query(
                  "UPDATE event SET voting_open = $1 WHERE id = 1",
                  [input.open]
                );
              break;
            case "rename": {
              requireIdle(event);
              const updated = await client.query(
                "UPDATE soups SET soup_name = $1, revision = revision + 1 WHERE number = $2 AND NOT deleted",
                [input.soupName, input.number]
              );
              if (!updated.rowCount)
                throw new Problem(404, "soup_missing", "This submission couldn't be found.");
              break;
            }
            case "delete":
              return removeSoup(client, event, input.number, input.confirmed);
            case "reset-code": {
              requireIdle(event);
              const result = await resetCode(client, input.code);
              await bump(client);
              return result;
            }
            case "start-reveal":
              await startReveal(client, event);
              break;
            case "next":
              await advanceReveal(client, event, input.expectedStep);
              break;
            case "reset-reveal":
              await client.query(
                "UPDATE event SET reveal_step = -1, countdown_until = NULL, podium = NULL, results = NULL WHERE id = 1"
              );
              break;
            case "reset-event":
              await resetEvent(client);
              return { ok: true };
          }
          await bump(client);
          return { ok: true };
        });
        if (input.action === "delete" || input.action === "reset-event")
          await cleanBlobs();
        return json(result);
      }
      default:
        return missing();
    }
  } catch (error) {
    return errorResponse(error);
  }
}
