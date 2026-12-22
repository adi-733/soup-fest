import assert from "node:assert/strict";
import { test } from "node:test";
import sharp from "sharp";
import type { ScoredSoup } from "../lib/types";
import { processPhoto } from "../lib/server/photos";
import { podiumFor, revealFrom } from "../lib/server/reveal";
import { ballot } from "../lib/server/validation";

test("the former guest soup management routes are unavailable", async () => {
  const { POST } = await import("../app/api/[...endpoint]/route");
  const token = "a".repeat(64);
  const edit = new FormData();
  edit.set("number", "1");
  edit.set("token", token);
  edit.set("revision", "1");
  edit.set("soupName", "Updated soup");

  for (const [action, body] of [
    ["owner", JSON.stringify({ number: 1, token })],
    ["edit", edit],
    ["delete", JSON.stringify({ number: 1, token, confirmed: true })],
  ] as const) {
    const response = await POST(
      new Request(`http://localhost/api/soups/${action}`, { method: "POST", body }),
      { params: Promise.resolve({ endpoint: ["soups", action] }) },
    );
    assert.equal(response.status, 404, action);
    assert.equal((await response.json()).kind, "not_found");
  }
});

test("each reveal audience sees the complete podium in a single stage", () => {
  const podium = podiumFor(scored(3, 2, 1));
  assert.deepEqual(revealFrom({ reveal_step: -1, podium }), { phase: "idle", tiers: [] });
  for (const [reveal_step, phase] of ["preview", "projector", "public"].entries()) {
    assert.deepEqual(revealFrom({ reveal_step, podium }), { phase, tiers: podium });
  }
});

const valid = { code: "  sTeW23  ", allocations: [{ number: 4, spoons: 2 }, { number: 7, spoons: 1 }] };

test("ballots accept each partition of three and normalize the code", () => {
  for (const spoons of [[3], [2, 1], [1, 1, 1], [3, 0, 0]]) {
    const parsed = ballot.parse({ ...valid, allocations: spoons.map((value, i) => ({ number: i + 1, spoons: value })) });
    assert.equal(parsed.code, "STEW23");
  }
});

test("ballots accept one digit and preserve previously issued codes", () => {
  assert.equal(ballot.parse({ ...valid, code: "  bEeT7  " }).code, "BEET7");
  assert.equal(ballot.parse({ ...valid, code: "BREAD2345" }).code, "BREAD2345");
  assert.equal(ballot.parse({ ...valid, code: "  sTeW-2345  " }).code, "STEW-2345");
  for (const code of ["גזר-2345", "  גזר־2345 ", "גזר – 2345"]) {
    assert.equal(ballot.parse({ ...valid, code }).code, "גזר-2345");
  }
});

test("ballots reject wrong totals, negative and fractional spoons, duplicates, and malformed inputs", () => {
  const invalid = [
    null, {}, { ...valid, code: "" }, { ...valid, code: 123 }, { ...valid, extra: true },
    ...[
      [], [{ number: 1, spoons: 2 }], [{ number: 1, spoons: 3 }, { number: 2, spoons: 1 }],
      [{ number: 1, spoons: -1 }, { number: 2, spoons: 4 }],
      [{ number: 1, spoons: 1.5 }, { number: 2, spoons: 1.5 }],
      [{ number: 1, spoons: 2 }, { number: 1, spoons: 1 }],
      [{ number: "1", spoons: 3 }], [{ number: 0, spoons: 3 }], [{ number: 1, spoons: "3" }],
      [{ number: 1, spoons: 3, extra: true }],
    ].map(allocations => ({ ...valid, allocations })),
  ];
  for (const input of invalid) assert.equal(ballot.safeParse(input).success, false);
});

function scored(...scores: number[]): ScoredSoup[] {
  return scores.map((spoons, i) => ({
    number: i + 1, spoons, soupName: "Soup", cookName: "Cook", photoUrl: "full", thumbnailUrl: "thumb",
  }));
}

test("podium groups distinct positive scores, keeps ties and returns third to first", () => {
  assert.deepEqual(podiumFor(scored(2, 6, 6, 5, 0, 1, 2)).map(tier =>
    [tier.placing, tier.soups.map(soup => soup.number)],
  ), [[3, [1, 7]], [2, [4]], [1, [2, 3]]]);
  assert.deepEqual(podiumFor(scored()), []);
  assert.deepEqual(podiumFor(scored(0, 0)), []);
  assert.deepEqual(podiumFor(scored(1)).map(tier => tier.placing), [1]);
  assert.deepEqual(podiumFor(scored(1, 2)).map(tier => tier.placing), [2, 1]);
  assert.equal(podiumFor(scored(4, 4, 4))[0].soups.length, 3);
});

test("both image renditions are oriented, resized and stripped of EXIF including GPS", async () => {
  const source = await sharp({ create: { width: 1900, height: 1000, channels: 3, background: "red" } })
    .withMetadata({ orientation: 6 }).withExifMerge({
      IFD0: { Artist: "Private Cook" },
      IFD3: { GPSLatitudeRef: "N", GPSLatitude: "51/1 30/1 3230/100" },
    }).jpeg().toBuffer();
  const original = await sharp(source).metadata();
  assert.ok(original.exif?.includes(Buffer.from("Private Cook")));
  // This fixture writes a little-endian GPS latitude numerator of 3230 (0x0c9e).
  assert.ok(original.exif?.includes(Buffer.from("33000000010000001e000000010000009e0c000064000000", "hex")));
  assert.equal(original.orientation, 6);
  const photos = await processPhoto(source);
  for (const [photo, size] of [[photos.full, 1600], [photos.thumbnail, 400]] as const) {
    const { format, width, height, exif, xmp, iptc, icc } = await sharp(photo).metadata();
    assert.equal(format, "jpeg");
    assert.equal(height, size);
    assert.ok(width < height);
    assert.deepEqual([exif, xmp, iptc, icc], [undefined, undefined, undefined, undefined]);
  }
  await assert.rejects(() => processPhoto(Buffer.from("not an image")), { kind: "invalid_photo" });
});
