// The health path of D5 in the plan: the only thing this Worker answers until the relay lands.
// Each test starts the Worker inside workerd (through @cloudflare/vitest-plugin, from
// wrangler.jsonc) and calls its default export's fetch. No account, no network.
import { exports } from "cloudflare:workers";
import { describe, expect, it } from "vitest";

// A made-up host: the Worker must not care which address it is reached on.
const BASE = "http://relay.test";

describe("GET /health", () => {
  it('answers 200 with {"ok":true} as JSON', async () => {
    const response = await exports.default.fetch(`${BASE}/health`);

    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toMatch(/^application\/json\b/);
    expect(await response.json()).toEqual({ ok: true });
  });

  it("refuses any other method with 405 and allow: GET", async () => {
    for (const method of ["POST", "PUT", "DELETE", "PATCH"]) {
      const response = await exports.default.fetch(`${BASE}/health`, { method });

      expect(response.status, method).toBe(405);
      expect(response.headers.get("allow"), method).toBe("GET");
      await response.body?.cancel();
    }
  });

  it("answers 404 not found on any other path", async () => {
    for (const path of ["/", "/healthz", "/health/extra", "/register", "/send"]) {
      const response = await exports.default.fetch(`${BASE}${path}`);

      expect(response.status, path).toBe(404);
      expect(await response.text(), path).toBe("not found");
    }
  });
});
