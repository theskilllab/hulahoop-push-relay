// Done when: "for each kind in the fixed set, a send with a valid key reaches the fake Apple
// once per device, signed, with the kind, the opaque ID and the badge count."
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  APNS,
  APPLE_PRODUCTION,
  APPLE_SANDBOX,
  appleDevice,
  appleToken,
  fakeApple,
  freshAddress,
  KINDS,
  message,
  register,
  SENTENCES,
  send,
  verifyJwt,
} from "./helpers";

const GROUP = 0x5e;

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe("POST /v1/send", () => {
  it.each(KINDS)("sends kind %s to Apple once per device, signed", async (kind) => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-12-16T09:30:00Z"));
    const { key } = await register(freshAddress(GROUP));
    const apple = fakeApple();
    const item = `HUL-${kind}-42`;

    const response = await send(
      key,
      message([appleDevice("a", "production"), appleDevice("b", "sandbox")], {
        kind,
        item,
        badge: 7,
      }),
    );

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({
      results: [
        { device: 0, status: "sent" },
        { device: 1, status: "sent" },
      ],
      remaining: 199,
    });

    expect(apple.calls).toHaveLength(2);
    const urls = apple.calls.map((call) => call.url).sort();
    expect(urls).toEqual(
      [
        `${APPLE_PRODUCTION}/3/device/${appleToken("a")}`,
        `${APPLE_SANDBOX}/3/device/${appleToken("b")}`,
      ].sort(),
    );

    const now = Math.floor(Date.parse("2026-12-16T09:30:00Z") / 1000);
    for (const call of apple.calls) {
      expect(call.method).toBe("POST");
      expect(call.headers.get("apns-topic")).toBe(APNS.topic);
      expect(call.headers.get("apns-push-type")).toBe("alert");
      expect(call.headers.get("apns-priority")).toBe("10");
      expect(call.headers.get("apns-expiration")).toBe(String(now + 24 * 60 * 60));

      const authorization = call.headers.get("authorization") ?? "";
      expect(authorization).toMatch(/^bearer /i);
      const { header, claims } = await verifyJwt(authorization.slice("bearer ".length));
      expect(header).toMatchObject({ alg: "ES256", kid: APNS.keyId });
      expect(claims).toMatchObject({ iss: APNS.teamId });
      expect(typeof claims.iat).toBe("number");

      expect(JSON.parse(call.body)).toEqual({
        aps: { alert: { body: SENTENCES[kind] }, badge: 7, sound: "default" },
        kind,
        item,
      });
    }
  });

  it("sends nothing but the kind's sentence: no title reaches Apple", async () => {
    const { key } = await register(freshAddress(GROUP));
    const apple = fakeApple();

    await send(key, message([appleDevice("c")], { kind: "review" }));

    expect(apple.calls).toHaveLength(1);
    const body = JSON.parse(apple.calls[0]?.body ?? "{}");
    expect(Object.keys(body.aps.alert)).toEqual(["body"]);
  });
});
