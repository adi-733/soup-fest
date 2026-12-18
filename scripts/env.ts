import { loadEnvConfig } from "@next/env";

loadEnvConfig(process.cwd(), true);

export function integerArg(value: string | undefined, fallback: number, min: number, max: number) {
  const parsed = value === undefined ? fallback : Number(value);
  if (!Number.isInteger(parsed) || parsed < min || parsed > max) {
    throw new Error(`Enter an integer between ${min} and ${max}.`);
  }
  return parsed;
}

export function fail(message: string) {
  console.error(message);
  process.exitCode = 1;
}
