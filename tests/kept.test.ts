// Done when: "nothing is stored about the devices or the message after any send." After a
// successful, a refused, an unknown-key and a limited send, every Durable Object keeps only
// the names D1 allows, and no stored value holds a device token, the item or the kind.
import { listDurableObjectIds } from "cloudflare:test";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  appleDevice,
  appleToken,
  env,
  fakeApple,
  freshAddress,
  message,
  register,
  type StoredEntry,
  send,
  storedIn,
} from "./helpers";

const GROUP = 0x6b;

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

const ITEM = "kept-item-Q7";
const ANDROID_TOKEN = "kept-android-token-Z9";

function expectNothingAboutTheMessage(entries: StoredEntry[], where: string) {
  const serialised = JSON.stringify(entries);
  for (const secret of [appleToken("d"), appleToken("e"), ANDROID_TOKEN, ITEM, "stopped"]) {
    expect(serialised, `${where} keeps ${secret}`).not.toContain(secret);
  }
}

describe("what the relay keeps", () => {
  it("keeps a key hash and one day's count per installation, and a count per address", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-12-16T08:00:00Z"));
    const { key } = await register(freshAddress(GROUP));
    const limited = await register(freshAddress(GROUP));
    fakeApple();

    const devices = [
      appleDevice("d"),
      appleDevice("e", "sandbox"),
      { platform: "android", token: ANDROID_TOKEN },
    ];
    const body = message(devices, { kind: "stopped", item: ITEM });

    expect((await send(key, body)).status).toBe(200);
    expect((await send(key, { ...body, title: "Hello" })).status).toBe(400);
    expect((await send(`hpr1_${"e".repeat(32)}_${"A".repeat(43)}`, body)).status).toBe(401);
    for (let n = 0; n < 200; n++) {
      await (await send(limited.key, message([appleDevice("0")]))).body?.cancel();
    }
    expect((await send(limited.key, body)).status).toBe(429);

    const installations = await listDurableObjectIds(env.INSTALLATIONS);
    expect(installations.length).toBeGreaterThanOrEqual(2);
    for (const id of installations) {
      const entries = await storedIn(env.INSTALLATIONS, id);
      for (const entry of entries) {
        expect(["key_hash", "day", "count"], `installation ${id} keeps ${entry.name}`).toContain(
          entry.name,
        );
      }
      expectNothingAboutTheMessage(entries, `installation ${id}`);
    }

    const gates = await listDurableObjectIds(env.REGISTRATION_GATES);
    for (const id of gates) {
      const entries = await storedIn(env.REGISTRATION_GATES, id);
      for (const entry of entries) {
        expect(entry.name, `gate ${id}`).toBe("count");
      }
      expectNothingAboutTheMessage(entries, `gate ${id}`);
    }
  });

  it("keeps the day and its count beside the key hash after a send", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-12-16T08:00:00Z"));
    const { installation_id, key } = await register(freshAddress(GROUP));
    fakeApple();

    await (await send(key, message([appleDevice("d")], { item: ITEM }))).body?.cancel();

    const entries = await storedIn(
      env.INSTALLATIONS,
      env.INSTALLATIONS.idFromName(installation_id),
    );
    expect(entries.map((entry) => entry.name).sort()).toEqual(["count", "day", "key_hash"]);
    expect(entries.find((entry) => entry.name === "day")?.value).toBe("2026-12-16");
    expect(entries.find((entry) => entry.name === "count")?.value).toBe(1);
  });
});
