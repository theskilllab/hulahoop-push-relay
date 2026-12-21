// Done when: "a message with an unknown kind, a title, or any extra field is refused and
// nothing reaches the fake Apple", and "an unknown key is refused" (the 401 half; what is
// stored afterwards is in kept.test.ts).
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  appleDevice,
  env,
  fakeApple,
  freshAddress,
  installationId,
  message,
  register,
  send,
  sendWithAuthorization,
  storedIn,
} from "./helpers";

const GROUP = 0x4e;

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

const INVALID: Array<[string, unknown]> = [
  ["an unknown kind", message([appleDevice("a")], { kind: "promotion" })],
  ["a title", { ...message([appleDevice("a")]), title: "Hello" }],
  ["an extra top-level field", { ...message([appleDevice("a")]), sound: "chime" }],
  ["an extra device field", message([{ ...appleDevice("a"), body: "Hello" }])],
  ["an item with free text", message([appleDevice("a")], { item: "Your build failed" })],
  ["an item over 64 characters", message([appleDevice("a")], { item: "x".repeat(65) })],
  [
    "a non-hex Apple token",
    message([{ platform: "apple", token: "z".repeat(64), environment: "production" }]),
  ],
  ["an Apple device without environment", message([{ platform: "apple", token: "a".repeat(64) }])],
  ["an unknown environment", message([{ ...appleDevice("a"), environment: "staging" }])],
  ["a sound that is not a boolean", message([{ ...appleDevice("a"), sound: "default" }])],
  ["a negative badge", message([appleDevice("a")], { badge: -1 })],
  ["a badge over 99999", message([appleDevice("a")], { badge: 100000 })],
  ["a fractional badge", message([appleDevice("a")], { badge: 1.5 })],
  ["no devices", message([])],
  ["21 devices", message(Array.from({ length: 21 }, () => appleDevice("a")))],
  ["a missing kind", { item: "x", badge: 1, devices: [appleDevice("a")] }],
  ["a body that is not JSON", "kind=question"],
  ["a body over 16 KiB", { ...message([appleDevice("a")]), item: "a".repeat(17 * 1024) }],
];

describe("POST /v1/send refuses", () => {
  it.each(INVALID)("%s as invalid_request, and Apple sees nothing", async (_name, body) => {
    const { key } = await register(freshAddress(GROUP));
    const apple = fakeApple();

    const response = await send(key, body);

    expect(response.status).toBe(400);
    const answer = (await response.json()) as Record<string, unknown>;
    expect(answer.error).toBe("invalid_request");
    expect(typeof answer.detail).toBe("string");
    expect(apple.calls).toHaveLength(0);
  });

  it("never repeats a value from the request in detail", async () => {
    const { key } = await register(freshAddress(GROUP));
    fakeApple();

    const response = await send(key, {
      ...message([appleDevice("a")]),
      title: "SECRET-TITLE-TEXT",
    });
    const text = await response.text();

    expect(response.status).toBe(400);
    expect(text).not.toContain("SECRET-TITLE-TEXT");
  });

  it("does not spend the count on a refused send", async () => {
    const { key } = await register(freshAddress(GROUP));
    fakeApple();

    for (const [, body] of INVALID) {
      await (await send(key, body)).body?.cancel();
    }
    const response = await send(key, message([appleDevice("a")]));

    expect(response.status).toBe(200);
    expect(((await response.json()) as { remaining: number }).remaining).toBe(199);
  });
});

describe("POST /v1/send with a key the relay does not know", () => {
  it.each([
    ["no Authorization header", null],
    ["a malformed key", "Bearer hpr1_not-a-key"],
    ["a scheme other than Bearer", "Basic dXNlcjpwYXNz"],
    ["a well-formed key for no installation", `Bearer hpr1_${"0".repeat(32)}_${"A".repeat(43)}`],
  ])("answers 401 unknown_key for %s, and Apple sees nothing", async (_name, authorization) => {
    const apple = fakeApple();

    const response = await sendWithAuthorization(authorization, message([appleDevice("a")]));

    expect(response.status).toBe(401);
    expect(await response.json()).toEqual({ error: "unknown_key" });
    expect(apple.calls).toHaveLength(0);
  });

  it("answers 401 for a real installation with the wrong secret, and spends nothing", async () => {
    const { installation_id, key } = await register(freshAddress(GROUP));
    const apple = fakeApple();
    const wrong = `hpr1_${installation_id}_${"B".repeat(43)}`;

    const refused = await send(wrong, message([appleDevice("a")]));

    expect(refused.status).toBe(401);
    expect(await refused.json()).toEqual({ error: "unknown_key" });
    expect(apple.calls).toHaveLength(0);

    const accepted = await send(key, message([appleDevice("a")]));
    expect(((await accepted.json()) as { remaining: number }).remaining).toBe(199);
  });

  it("writes nothing for a well-formed key of an installation that does not exist", async () => {
    fakeApple();
    const missing = "f".repeat(32);

    await (
      await send(`hpr1_${missing}_${"A".repeat(43)}`, message([appleDevice("a")]))
    ).body?.cancel();

    expect(await storedIn(env.INSTALLATIONS, installationId(missing))).toEqual([]);
  });
});
