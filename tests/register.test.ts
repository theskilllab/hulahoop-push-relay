// Done when: "registering returns an installation ID and a key, and the stored record does
// not contain the key." Also the registration limit of D5: 5 per address per UTC day, an
// IPv6 address counted by its /64, and nothing tied to an address outliving its day.
import { runDurableObjectAlarm } from "cloudflare:test";
import { afterEach, describe, expect, it, vi } from "vitest";
import { env, installationId, registerFrom, sha256Hex, storedIn } from "./helpers";

// The fixed days below are far in the future on purpose. A gate's alarm is set at the end of
// its day, and workerd fires an alarm by the real clock, not the faked one: a day already
// past would fire it at once and clear the count in the middle of a test.

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe("POST /v1/register", () => {
  it("answers 201 with an installation ID and a key in the contract's shapes", async () => {
    const response = await registerFrom("192.0.2.1");

    expect(response.status).toBe(201);
    expect(response.headers.get("content-type")).toMatch(/^application\/json\b/);
    const body = (await response.json()) as Record<string, string>;
    expect(Object.keys(body).sort()).toEqual(["installation_id", "key"]);
    expect(body.installation_id).toMatch(/^[0-9a-f]{32}$/);
    expect(body.key).toMatch(new RegExp(`^hpr1_${body.installation_id}_[A-Za-z0-9_-]{43}$`));
  });

  it("gives every registration its own ID and key", async () => {
    const first = (await (await registerFrom("192.0.2.2")).json()) as Record<string, string>;
    const second = (await (await registerFrom("192.0.2.2")).json()) as Record<string, string>;

    expect(second.installation_id).not.toBe(first.installation_id);
    expect(second.key).not.toBe(first.key);
  });

  it("accepts an empty body as well as {}", async () => {
    const response = await registerFrom("192.0.2.3", "");

    expect(response.status).toBe(201);
  });

  it("stores the key's SHA-256 and never the key or its secret part", async () => {
    const response = await registerFrom("192.0.2.4");
    const { installation_id, key } = (await response.json()) as Record<string, string>;
    const secret = key.split("_").slice(2).join("_");

    const stored = await storedIn(env.INSTALLATIONS, installationId(installation_id));
    const serialised = JSON.stringify(stored);

    expect(stored.map((entry) => entry.name)).toContain("key_hash");
    expect(stored.find((entry) => entry.name === "key_hash")?.value).toBe(await sha256Hex(key));
    expect(serialised).not.toContain(key);
    expect(serialised).not.toContain(secret);
    for (const entry of stored) {
      expect(["key_hash", "day", "count"]).toContain(entry.name);
    }
  });

  it("refuses a body other than empty or {} as invalid_request", async () => {
    const response = await registerFrom(
      "192.0.2.5",
      JSON.stringify({ email: "someone@example.test" }),
    );

    expect(response.status).toBe(400);
    expect(await response.json()).toMatchObject({ error: "invalid_request" });
  });

  it("refuses the sixth registration from one address in a day, with when it lifts", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2099-12-16T18:00:00Z"));

    for (let n = 1; n <= 5; n++) {
      const response = await registerFrom("192.0.2.10");
      expect(response.status, `registration ${n}`).toBe(201);
    }
    const sixth = await registerFrom("192.0.2.10");

    expect(sixth.status).toBe(429);
    expect(await sixth.json()).toEqual({
      error: "limit_reached",
      lifts_at: "2099-12-17T00:00:00Z",
    });
    expect(sixth.headers.get("retry-after")).toBe(String(6 * 60 * 60));

    const other = await registerFrom("192.0.2.11");
    expect(other.status).toBe(201);
  });

  it("lets the address register again the next UTC day", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2099-12-16T23:00:00Z"));
    for (let n = 1; n <= 5; n++) {
      await registerFrom("192.0.2.12");
    }
    expect((await registerFrom("192.0.2.12")).status).toBe(429);

    vi.setSystemTime(new Date("2099-12-17T00:00:01Z"));

    expect((await registerFrom("192.0.2.12")).status).toBe(201);
  });

  it("counts IPv6 addresses by their /64", async () => {
    for (let n = 1; n <= 5; n++) {
      const response = await registerFrom(`2001:db8:aa:1::${n}`);
      expect(response.status, `registration ${n}`).toBe(201);
    }

    expect((await registerFrom("2001:db8:aa:1:ffff:ffff:ffff:ffff")).status).toBe(429);
    expect((await registerFrom("2001:db8:aa:2::1")).status).toBe(201);
  });

  it("counts an IPv4 address written as IPv6 as that IPv4 address", async () => {
    for (let n = 1; n <= 5; n++) {
      const response = await registerFrom(n % 2 === 0 ? "192.0.2.14" : "::ffff:192.0.2.14");
      expect(response.status, `registration ${n}`).toBe(201);
    }

    expect((await registerFrom("::ffff:192.0.2.14")).status).toBe(429);
    expect((await registerFrom("::ffff:192.0.2.15")).status).toBe(201);
  });

  it("keeps only a count per address per day, deleted by the gate's alarm", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2099-12-16T12:00:00Z"));
    await registerFrom("192.0.2.13");

    const gate = env.REGISTRATION_GATES.idFromName("2099-12-16|192.0.2.13");
    const before = await storedIn(env.REGISTRATION_GATES, gate);
    expect(before.map((entry) => entry.name)).toEqual(["count"]);
    expect(before[0]?.value).toBe(1);

    expect(await runDurableObjectAlarm(env.REGISTRATION_GATES.get(gate))).toBe(true);

    expect(await storedIn(env.REGISTRATION_GATES, gate)).toEqual([]);
  });
});
