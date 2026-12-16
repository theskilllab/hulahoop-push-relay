// Done when: "send number 201 in a day is answered 'limit reached' with when it lifts, and
// the next day's first send goes through." One accepted send costs 1 (D4).
import { afterEach, describe, expect, it, vi } from "vitest";
import { appleDevice, fakeApple, freshAddress, message, register, send } from "./helpers";

const GROUP = 0x11;

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe("the daily limit of 200 sends per installation", () => {
  it("refuses send 201 with when it lifts, and lets the next day's first send through", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-12-16T10:00:00Z"));
    const { key } = await register(freshAddress(GROUP));
    const apple = fakeApple();

    for (let n = 1; n <= 200; n++) {
      const response = await send(key, message([appleDevice("a")], { item: `item-${n}` }));
      expect(response.status, `send ${n}`).toBe(200);
      const { remaining } = (await response.json()) as { remaining: number };
      expect(remaining, `send ${n}`).toBe(200 - n);
    }
    expect(apple.calls).toHaveLength(200);

    const refused = await send(key, message([appleDevice("a")], { item: "item-201" }));

    expect(refused.status).toBe(429);
    expect(await refused.json()).toEqual({
      error: "limit_reached",
      lifts_at: "2026-12-17T00:00:00Z",
    });
    expect(refused.headers.get("retry-after")).toBe(String(14 * 60 * 60));
    expect(apple.calls).toHaveLength(200);

    vi.setSystemTime(new Date("2026-12-17T00:00:01Z"));
    const nextDay = await send(key, message([appleDevice("a")], { item: "item-next-day" }));

    expect(nextDay.status).toBe(200);
    expect(await nextDay.json()).toEqual({
      results: [{ device: 0, status: "sent" }],
      remaining: 199,
    });
    expect(apple.calls).toHaveLength(201);
  });

  it("charges one send whatever the number of devices", async () => {
    const { key } = await register(freshAddress(GROUP));
    fakeApple();

    const devices = Array.from({ length: 20 }, (_, n) => appleDevice((n % 10).toString()));
    const response = await send(key, message(devices));

    expect(response.status).toBe(200);
    expect(((await response.json()) as { remaining: number }).remaining).toBe(199);
  });

  it("does not give the count back when Apple fails", async () => {
    const { key } = await register(freshAddress(GROUP));
    fakeApple(() => ({ status: 500, reason: "InternalServerError" }));

    const failed = await send(key, message([appleDevice("a")]));
    expect(await failed.json()).toEqual({
      results: [{ device: 0, status: "failed" }],
      remaining: 199,
    });

    const next = await send(key, message([appleDevice("a")]));
    expect(((await next.json()) as { remaining: number }).remaining).toBe(198);
  });
});
