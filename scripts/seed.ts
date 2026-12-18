import { randomBytes, randomUUID } from "node:crypto";
import sharp from "sharp";
import { fail, integerArg } from "./env";

const soupNames = [
  "מרק עגבניות ובזיליקום",
  "פו",
  "מרק דלעת וג׳ינג׳ר",
  "מרק שעועית שחורה",
  "מרק תפוחי אדמה וכרישה",
  "מרק תירס",
  "מרק מיסו ופטריות",
  "מרק גזר וקוקוס",
  "מרק עדשים ולימון",
  "מרק קניידלך",
  "מרק שום קלוי",
  "נזיד חומוס",
];
const colors = [
  "#cc7056",
  "#c49d58",
  "#87ab78",
  "#9f7057",
  "#d29452",
  "#bba648",
];

async function main() {
  const ballotCount = integerArg(process.argv[2], 0, 0, 200);
  const { db, mutate, bump } = await import("../lib/server/db");
  try {
    const { uploadPhoto } = await import("../lib/server/photos");
    const { createSoup } = await import("../lib/server/soups");
    const { castBallot, generateCodes, requireIdle } =
      await import("../lib/server/voting");
    const { listCodes } = await import("../lib/server/host");
    const generation = await mutate(async (_client, event) => {
      requireIdle(event);
      if (!event.submissions_open)
        throw new Error("Open submissions before seeding");
      return event.generation;
    });
    const numbers: number[] = [];
    for (const [index, soupName] of soupNames.entries()) {
      const label = `<svg width="800" height="600" xmlns="http://www.w3.org/2000/svg"><rect width="800" height="600" fill="${colors[index % colors.length]}"/><circle cx="400" cy="300" r="190" fill="#f7e8ca"/><circle cx="400" cy="300" r="145" fill="#573b33"/><text x="400" y="320" fill="white" font-size="60" text-anchor="middle" font-family="sans-serif">${index + 1}</text></svg>`;
      const photo = await uploadPhoto(
        await sharp(Buffer.from(label)).jpeg().toBuffer()
      );
      const row = await createSoup(
        {
          soupName,
          cookName: `טבח לדוגמה ${index + 1}`,
          generation,
          key: randomUUID(),
          token: randomBytes(32).toString("hex"),
        },
        photo
      );
      numbers.push(row.number);
    }
    if (ballotCount) {
      const used = (await listCodes()).filter((code) => code.used).length;
      await generateCodes(Math.max(35, used + ballotCount));
      await mutate(async (client, event) => {
        requireIdle(event);
        if (event.generation !== generation) throw new Error("Event changed");
        await client.query("UPDATE event SET voting_open = true WHERE id = 1");
        await bump(client);
      });
      const available = (await listCodes()).filter((entry) => !entry.used);
      for (let index = 0; index < ballotCount; index++) {
        const allocations = [
          { number: numbers[index % numbers.length], spoons: 2 },
          { number: numbers[(index + 1) % numbers.length], spoons: 1 },
        ];
        await castBallot(
          { code: available[index].code, allocations },
          randomUUID(),
          generation
        );
      }
    }
    console.log(
      `נוספו ${numbers.length} מרקים לדוגמה ו־${ballotCount} הצבעות.`
    );
  } finally {
    await db.end();
  }
}

main().catch(() =>
  fail(
    "Seeding stopped. Check the database, Blob token, open submissions, and available code capacity. Earlier additions may have succeeded."
  )
);
