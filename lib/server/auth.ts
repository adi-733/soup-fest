import { createHash, createHmac, timingSafeEqual } from "node:crypto";
import { isIP } from "node:net";
import { cookies } from "next/headers";
import { db } from "./db";
import { Problem } from "./validation";

const sessionName = "soup_host";
const lifetime = 12 * 60 * 60;

export function hash(value: string) {
  return createHash("sha256").update(value).digest("hex");
}

export function equal(left: string, right: string) {
  return timingSafeEqual(Buffer.from(hash(left), "hex"), Buffer.from(hash(right), "hex"));
}

function sign(value: string) {
  const secret = process.env.SESSION_SECRET;
  if (!secret || secret.length < 32) throw new Error("SESSION_SECRET must be at least 32 characters");
  return createHmac("sha256", secret).update(value).digest("hex");
}

export async function isHost() {
  const value = (await cookies()).get(sessionName)?.value;
  if (!value) return false;
  const [expires, signature] = value.split(".");
  return Boolean(signature && /^\d+$/.test(expires) && Number(expires) > Date.now() && equal(signature, sign(expires)));
}

export async function requireHost() {
  if (!(await isHost())) throw new Problem(401, "host_required", "Sign in as host.");
}

export async function signIn(passcode: string) {
  const expected = process.env.HOST_PASSCODE;
  if (!expected) throw new Error("HOST_PASSCODE is missing");
  if (!equal(passcode, expected)) throw new Problem(401, "wrong_passcode", "That passcode didn't work.");
  const expires = String(Date.now() + lifetime * 1000);
  (await cookies()).set(sessionName, `${expires}.${sign(expires)}`, {
    httpOnly: true,
    secure: Boolean(process.env.VERCEL) || process.env.NODE_ENV === "production",
    sameSite: "strict",
    path: "/",
    maxAge: lifetime,
  });
}

export async function signOut() {
  (await cookies()).delete(sessionName);
}

export async function rateLimit(request: Request, scope: string, limit: number, seconds: number) {
  const forwarded = request.headers.get("x-vercel-forwarded-for")?.split(",")[0].trim() ?? "";
  const ip = hash(process.env.VERCEL && isIP(forwarded) ? forwarded : "local");
  const { rows: [row] } = await db.query<{ attempts: number; bucket: string }>(
    `INSERT INTO rate_limits (scope, ip, bucket, attempts)
     VALUES ($1, $2, floor(extract(epoch FROM now()) / $3::int), 1)
     ON CONFLICT (scope, ip) DO UPDATE SET
       attempts = CASE WHEN rate_limits.bucket >= excluded.bucket THEN rate_limits.attempts + 1 ELSE 1 END,
       bucket = greatest(rate_limits.bucket, excluded.bucket)
     RETURNING attempts, bucket`,
    [scope, ip, seconds],
  );
  if (row.attempts > limit) throw new Problem(429, "rate_limited", "Too many attempts. Wait a minute and try again.");
  return async () => {
    await db.query(
      "UPDATE rate_limits SET attempts = attempts - 1 WHERE scope = $1 AND ip = $2 AND bucket = $3 AND attempts > 0",
      [scope, ip, row.bucket],
    );
  };
}
