import { randomUUID } from "node:crypto";
import { del, put } from "@vercel/blob";
import sharp from "sharp";
import { db, transaction } from "./db";
import { Problem } from "./validation";

export async function processPhoto(input: Buffer) {
  if (!input.length || input.length > 3_500_000) {
    throw new Problem(400, "invalid_photo", "Choose an image under 3.5 MB.");
  }
  try {
    const image = sharp(input, { limitInputPixels: 32_000_000, failOn: "warning" });
    const { format } = await image.metadata();
    if (format !== "jpeg" && format !== "png" && format !== "webp") throw new Error("Unsupported format");
    const encode = (size: number) => image.clone().autoOrient()
      .resize(size, size, { fit: "inside", withoutEnlargement: true })
      .flatten({ background: "#ffffff" }).jpeg({ quality: 82 }).toBuffer();
    const [full, thumbnail] = await Promise.all([encode(1600), encode(400)]);
    return { full, thumbnail };
  } catch {
    throw new Problem(400, "invalid_photo", "This image couldn't be read. Try a screenshot or a JPEG.");
  }
}

export type Uploaded = { photoUrl: string; thumbnailUrl: string; paths: string[] };

export async function uploadPhoto(input: Buffer): Promise<Uploaded> {
  const { full, thumbnail } = await processPhoto(input);
  const paths = [`${randomUUID()}.jpg`, `${randomUUID()}.jpg`];
  // Register both paths before uploading. A crashed request leaves a cleanup record.
  await db.query("INSERT INTO blob_cleanup (target, ready_at) SELECT unnest($1::text[]), now() + interval '15 minutes'", [paths]);
  const options = { access: "public", contentType: "image/jpeg", addRandomSuffix: false, cacheControlMaxAge: 60 } as const;
  const uploads = await Promise.allSettled([put(paths[0], full, options), put(paths[1], thumbnail, options)]);
  const [photo, thumb] = uploads;
  if (photo.status === "rejected" || thumb.status === "rejected") {
    await db.query("UPDATE blob_cleanup SET ready_at = now() WHERE target = ANY($1::text[])", [paths]);
    await cleanBlobs();
    throw new Problem(503, "upload_failed", "Photo storage is temporarily unavailable. Please retry.");
  }
  return { photoUrl: photo.value.url, thumbnailUrl: thumb.value.url, paths };
}

export async function cleanBlobs() {
  try {
    await transaction(async client => {
      const { rows } = await client.query<{ target: string }>(
        "SELECT target FROM blob_cleanup WHERE ready_at <= now() ORDER BY ready_at LIMIT 200 FOR UPDATE SKIP LOCKED",
      );
      if (!rows.length) return;
      const targets = rows.map(row => row.target);
      await del(targets, { abortSignal: AbortSignal.timeout(8_000) });
      await client.query("DELETE FROM blob_cleanup WHERE target = ANY($1::text[])", [targets]);
    });
  } catch {
    // Keep queued paths for the next mutation or manual cleanup.
  }
}
