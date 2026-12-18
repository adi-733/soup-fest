import { z } from "zod";

export class Problem extends Error {
  constructor(public status: number, public kind: string, message: string) {
    super(message);
  }
}

export function parse<T>(schema: z.ZodType<T>, input: unknown): T {
  const result = schema.safeParse(input);
  if (!result.success) throw new Problem(400, "invalid_input", "Check the fields and try again.");
  return result.data;
}

export const name = z.string().trim().min(1).max(80).regex(/^[^\p{Cc}]+$/u);
export const number = z.number().int().positive().max(2147483647);
export const key = z.uuid();
export const token = z.string().regex(/^[a-f0-9]{64}$/);
export const code = z.string().trim().min(1).max(40).transform(value =>
  value.normalize("NFC").replace(/\s*[-־‑–—]\s*/gu, "-").toUpperCase(),
);
export const count = z.number().int().min(1).max(200);
export const ballot = z.strictObject({
  code,
  allocations: z.array(z.strictObject({ number, spoons: z.number().int().min(0).max(3) })).min(1).max(300),
}).refine(({ allocations }) =>
  new Set(allocations.map(entry => entry.number)).size === allocations.length &&
  allocations.reduce((sum, entry) => sum + entry.spoons, 0) === 3
);
