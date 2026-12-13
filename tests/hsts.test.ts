import { afterEach, describe, expect, it } from "vitest";
import config from "../next.config.mjs";

/**
 * Rulebook 8.2: one host, HTTPS with HSTS. next.config.mjs adds
 * Strict-Transport-Security to every response, in production only, with no
 * includeSubDomains and no preload.
 */
type Rule = { source: string; has?: unknown[]; missing?: unknown[]; headers: { key: string; value: string }[] };

const saved = process.env.SITE_ENV;
afterEach(() => {
  if (saved === undefined) delete process.env.SITE_ENV;
  else process.env.SITE_ENV = saved;
});

async function hsts(): Promise<string[]> {
  const rules = (await config.headers!()) as Rule[];
  return rules
    .filter((r) => r.source === "/:path*" && !r.has && !r.missing)
    .flatMap((r) => r.headers)
    .filter((h) => h.key.toLowerCase() === "strict-transport-security")
    .map((h) => h.value);
}

describe("HSTS", () => {
  it("is sent on every path in production, one year, no includeSubDomains or preload", async () => {
    process.env.SITE_ENV = "production";
    const values = await hsts();
    expect(values).toEqual(["max-age=31536000"]);
    expect(values[0]).not.toMatch(/includeSubDomains|preload/i);
  });

  it("is not sent off production", async () => {
    for (const env of ["staging", "development"]) {
      process.env.SITE_ENV = env;
      expect(await hsts()).toEqual([]);
    }
    delete process.env.SITE_ENV;
    expect(await hsts()).toEqual([]);
  });
});
