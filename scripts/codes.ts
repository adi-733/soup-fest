import { fail, integerArg } from "./env";

async function main() {
  const target = integerArg(process.argv[2], 35, 1, 200);
  const { db } = await import("../lib/server/db");
  try {
    const { generateCodes } = await import("../lib/server/voting");
    const { issued, added } = await generateCodes(target);
    console.log(
      `נוספו ${added} קודים. בסך הכול הונפקו ${issued}. אפשר להדפיס פתקים פנויים בנתיב /host/codes.`
    );
  } finally {
    await db.end();
  }
}

main().catch(() =>
  fail(
    "Code generation failed. Check the target count (1–200), DATABASE_URL, and schema."
  )
);
