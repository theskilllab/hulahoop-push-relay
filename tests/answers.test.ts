// Done when: "when the fake Apple says a token is no longer valid, the answer names that
// device", and "a device with a platform the relay does not have is answered per device,
// without failing the others."
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  type AppleAnswer,
  appleDevice,
  appleToken,
  fakeApple,
  freshAddress,
  message,
  register,
  send,
} from "./helpers";

const GROUP = 0xa5;

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

/** The fake Apple answers `dead` for device b's token and 200 for every other. */
function appleWhere(dead: AppleAnswer) {
  return fakeApple((call) =>
    call.url.endsWith(`/3/device/${appleToken("b")}`) ? dead : { status: 200 },
  );
}

describe("answers per device", () => {
  it.each<[string, AppleAnswer, string]>([
    ["410 Unregistered", { status: 410, reason: "Unregistered" }, "invalid_token"],
    ["400 BadDeviceToken", { status: 400, reason: "BadDeviceToken" }, "invalid_token"],
    [
      "400 DeviceTokenNotForTopic",
      { status: 400, reason: "DeviceTokenNotForTopic" },
      "invalid_token",
    ],
    ["400 BadExpirationDate", { status: 400, reason: "BadExpirationDate" }, "failed"],
    ["500", { status: 500, reason: "InternalServerError" }, "failed"],
    ["503", { status: 503, reason: "ServiceUnavailable" }, "failed"],
  ])(
    "Apple's %s for one device is answered at that device's index",
    async (_name, dead, status) => {
      const { key } = await register(freshAddress(GROUP));
      const apple = appleWhere(dead);

      const response = await send(
        key,
        message([appleDevice("a"), appleDevice("b"), appleDevice("c")]),
      );

      expect(response.status).toBe(200);
      expect(await response.json()).toEqual({
        results: [
          { device: 0, status: "sent" },
          { device: 1, status },
          { device: 2, status: "sent" },
        ],
        remaining: 199,
      });
      expect(apple.calls).toHaveLength(3);
    },
  );

  it("answers failed when Apple cannot be reached", async () => {
    const { key } = await register(freshAddress(GROUP));
    vi.spyOn(globalThis, "fetch").mockRejectedValue(new TypeError("network connection lost"));

    const response = await send(key, message([appleDevice("a")]));

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({
      results: [{ device: 0, status: "failed" }],
      remaining: 199,
    });
  });

  it("answers an unknown platform per device and still sends the others", async () => {
    const { key } = await register(freshAddress(GROUP));
    const apple = fakeApple();

    const response = await send(
      key,
      message([
        appleDevice("a"),
        { platform: "android", token: "made-up-android-token" },
        appleDevice("c"),
      ]),
    );

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({
      results: [
        { device: 0, status: "sent" },
        { device: 1, status: "unsupported_platform" },
        { device: 2, status: "sent" },
      ],
      remaining: 199,
    });
    expect(apple.calls.map((call) => call.url).sort()).toEqual(
      [appleToken("a"), appleToken("c")]
        .map((token) => `https://api.push.apple.com/3/device/${token}`)
        .sort(),
    );
  });

  it("charges nothing for a send with only platforms the relay does not have", async () => {
    const { key } = await register(freshAddress(GROUP));
    const apple = fakeApple();
    await (await send(key, message([appleDevice("a")]))).body?.cancel();

    const response = await send(
      key,
      message([
        { platform: "android", token: "made-up-android-token" },
        { platform: "web", token: "made-up-web-token", environment: "production" },
      ]),
    );

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({
      results: [
        { device: 0, status: "unsupported_platform" },
        { device: 1, status: "unsupported_platform" },
      ],
      remaining: 199,
    });
    expect(apple.calls).toHaveLength(1);
  });
});
