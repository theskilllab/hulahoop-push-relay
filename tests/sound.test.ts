// Done when: "a send with `sound` true, false and absent is accepted; a string is refused
// with detail `sound`", and "the fake Apple receives no `sound` for `false` and `"default"`
// otherwise". Everything here is made up.
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  APPLE_PRODUCTION,
  appleDevice,
  appleToken,
  fakeApple,
  freshAddress,
  message,
  register,
  SENTENCES,
  send,
} from "./helpers";

const GROUP = 0x50;

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe("POST /v1/send with a device's sound", () => {
  it("accepts true, false and absent; Apple gets no sound only for false", async () => {
    const { key } = await register(freshAddress(GROUP));
    const apple = fakeApple();

    const response = await send(
      key,
      message(
        [
          { ...appleDevice("a"), sound: true },
          { ...appleDevice("b"), sound: false },
          appleDevice("c"),
        ],
        { kind: "question", item: "HUL-sound-1", badge: 4 },
      ),
    );

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({
      results: [
        { device: 0, status: "sent" },
        { device: 1, status: "sent" },
        { device: 2, status: "sent" },
      ],
      remaining: 199,
    });
    expect(apple.calls).toHaveLength(3);

    const bodyFor = (digit: string) => {
      const call = apple.calls.find(
        (c) => c.url === `${APPLE_PRODUCTION}/3/device/${appleToken(digit)}`,
      );
      expect(call, `a call for device ${digit}`).toBeDefined();
      return JSON.parse(call?.body ?? "{}");
    };

    const alert = { body: SENTENCES.question };
    for (const digit of ["a", "c"]) {
      expect(bodyFor(digit)).toEqual({
        aps: { alert, badge: 4, sound: "default" },
        kind: "question",
        item: "HUL-sound-1",
      });
    }
    const silent = bodyFor("b");
    expect(silent).toEqual({ aps: { alert, badge: 4 }, kind: "question", item: "HUL-sound-1" });
    expect("sound" in silent.aps).toBe(false);

    for (const call of apple.calls) {
      expect(call.headers.get("apns-push-type")).toBe("alert");
      expect(call.headers.get("apns-priority")).toBe("10");
    }
  });

  it.each([
    ["the string default", "default"],
    ["the string false", "false"],
    ["the number 0", 0],
    ["the number 1", 1],
    ["null", null],
    ["an object", {}],
  ])(
    "refuses %s as invalid_request with detail sound, and Apple sees nothing",
    async (_name, sound) => {
      const { key } = await register(freshAddress(GROUP));
      const apple = fakeApple();

      const response = await send(key, message([{ ...appleDevice("a"), sound }]));

      expect(response.status).toBe(400);
      expect(await response.json()).toEqual({ error: "invalid_request", detail: "sound" });
      expect(apple.calls).toHaveLength(0);
    },
  );

  it("refuses a bad sound in any device of the send, and Apple sees nothing", async () => {
    const { key } = await register(freshAddress(GROUP));
    const apple = fakeApple();

    const response = await send(
      key,
      message([appleDevice("a"), { ...appleDevice("b"), sound: "default" }]),
    );

    expect(response.status).toBe(400);
    expect(await response.json()).toEqual({ error: "invalid_request", detail: "sound" });
    expect(apple.calls).toHaveLength(0);
  });

  it("checks a bad environment before a bad sound", async () => {
    const { key } = await register(freshAddress(GROUP));
    fakeApple();

    const response = await send(
      key,
      message([{ ...appleDevice("a"), environment: "staging", sound: "default" }]),
    );

    expect(response.status).toBe(400);
    expect(await response.json()).toEqual({ error: "invalid_request", detail: "environment" });
  });

  it("accepts a boolean sound for a platform it has no sender for", async () => {
    const { key } = await register(freshAddress(GROUP));
    const apple = fakeApple();

    const response = await send(
      key,
      message([{ platform: "pigeon", token: "made-up-pigeon-token", sound: false }]),
    );

    expect(response.status).toBe(200);
    const answer = (await response.json()) as { results: unknown[] };
    expect(answer.results).toEqual([{ device: 0, status: "unsupported_platform" }]);
    expect(apple.calls).toHaveLength(0);
  });

  it("refuses a sound that is not a boolean for a platform it has no sender for", async () => {
    const { key } = await register(freshAddress(GROUP));
    fakeApple();

    const response = await send(
      key,
      message([{ platform: "pigeon", token: "made-up-pigeon-token", sound: "loud" }]),
    );

    expect(response.status).toBe(400);
    expect(await response.json()).toEqual({ error: "invalid_request", detail: "sound" });
  });

  it("does not spend the count on a refused sound", async () => {
    const { key } = await register(freshAddress(GROUP));
    fakeApple();

    await (await send(key, message([{ ...appleDevice("a"), sound: "default" }]))).body?.cancel();
    await (await send(key, message([{ ...appleDevice("a"), sound: null }]))).body?.cancel();
    const response = await send(key, message([{ ...appleDevice("a"), sound: false }]));

    expect(response.status).toBe(200);
    expect(((await response.json()) as { remaining: number }).remaining).toBe(199);
  });

  it("still refuses sound as a top-level field", async () => {
    const { key } = await register(freshAddress(GROUP));
    const apple = fakeApple();

    const response = await send(key, { ...message([appleDevice("a")]), sound: false });

    expect(response.status).toBe(400);
    expect(await response.json()).toEqual({ error: "invalid_request", detail: "unknown_field" });
    expect(apple.calls).toHaveLength(0);
  });
});
