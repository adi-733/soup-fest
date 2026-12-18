import { fail } from "./env";

async function main() {
  const { db } = await import("../lib/server/db");
  try {
    const { cleanBlobs } = await import("../lib/server/photos");
    await cleanBlobs();
    const { rows: [row] } = await db.query("SELECT count(*)::int AS pending FROM blob_cleanup WHERE ready_at <= now()");
    console.log(`${row.pending} file(s) ready and still pending deletion.`);
    if (row.pending) process.exitCode = 1;
  } finally {
    await db.end();
  }
}

main().catch(() => fail("Cleanup failed. Check the database and Blob configuration."));
