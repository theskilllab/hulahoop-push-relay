/**
 * The contract a Hulahoop server follows (README.md, "The contract"): the send message,
 * its strict parsing, and the relay's answers. Parsing is exact: a missing field, a field
 * outside the list or a value outside its pattern is refused with one of the fixed
 * `detail` strings below, which never repeat anything from the request.
 */
import { rfc3339, type Today } from "./clock";
import { isKind, type Kind } from "./kinds";

export const MAX_BODY_BYTES = 16 * 1024;
export const MAX_DEVICES = 20;
const MAX_BADGE = 99999;
const MAX_TOKEN_LENGTH = 4096;
const ITEM_PATTERN = /^[A-Za-z0-9_.:-]{1,64}$/;
const PLATFORM_PATTERN = /^[a-z0-9_-]{1,32}$/;
const ENVIRONMENTS = ["production", "sandbox"] as const;
const MESSAGE_FIELDS = ["kind", "item", "badge", "devices"];
const DEVICE_FIELDS = ["platform", "token", "environment", "sound"];

export type Environment = (typeof ENVIRONMENTS)[number];

export interface Device {
  platform: string;
  token: string;
  environment?: Environment;
  sound?: boolean;
}

export interface SendMessage {
  kind: Kind;
  item: string;
  badge: number;
  devices: Device[];
}

export type Detail =
  | "body_too_large"
  | "body_not_json"
  | "body"
  | "unknown_field"
  | "kind"
  | "item"
  | "badge"
  | "devices"
  | "device"
  | "device_unknown_field"
  | "platform"
  | "token"
  | "environment"
  | "sound";

export type Parsed<T> = { ok: true; value: T } | { ok: false; detail: Detail };

export type DeviceStatus = "sent" | "invalid_token" | "unsupported_platform" | "failed";

function refuse(detail: Detail): { ok: false; detail: Detail } {
  return { ok: false, detail };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function hasOnly(record: Record<string, unknown>, allowed: string[]): boolean {
  return Object.keys(record).every((name) => allowed.includes(name));
}

/** The request's body as JSON, or `undefined` for an empty body. */
export async function readJson(request: Request): Promise<Parsed<unknown>> {
  const bytes = await request.arrayBuffer();
  if (bytes.byteLength > MAX_BODY_BYTES) {
    return refuse("body_too_large");
  }
  const text = new TextDecoder().decode(bytes);
  if (text.trim() === "") {
    return { ok: true, value: undefined };
  }
  try {
    return { ok: true, value: JSON.parse(text) };
  } catch {
    return refuse("body_not_json");
  }
}

/** A register body is empty or `{}`; anything else is refused. */
export function isRegisterBody(body: unknown): boolean {
  return body === undefined || (isRecord(body) && Object.keys(body).length === 0);
}

function parseDevice(value: unknown): Parsed<Device> {
  if (!isRecord(value)) {
    return refuse("device");
  }
  if (!hasOnly(value, DEVICE_FIELDS)) {
    return refuse("device_unknown_field");
  }
  const { platform, token, environment, sound } = value;
  if (typeof platform !== "string" || !PLATFORM_PATTERN.test(platform)) {
    return refuse("platform");
  }
  if (typeof token !== "string" || token.length === 0 || token.length > MAX_TOKEN_LENGTH) {
    return refuse("token");
  }
  const device: Device = { platform, token };
  if (environment !== undefined) {
    if (!ENVIRONMENTS.includes(environment as Environment)) {
      return refuse("environment");
    }
    device.environment = environment as Environment;
  }
  if (sound !== undefined) {
    if (typeof sound !== "boolean") {
      return refuse("sound");
    }
    device.sound = sound;
  }
  return { ok: true, value: device };
}

function parseDevices(value: unknown): Parsed<Device[]> {
  if (!Array.isArray(value) || value.length === 0 || value.length > MAX_DEVICES) {
    return refuse("devices");
  }
  const devices: Device[] = [];
  for (const entry of value) {
    const parsed = parseDevice(entry);
    if (!parsed.ok) {
      return parsed;
    }
    devices.push(parsed.value);
  }
  return { ok: true, value: devices };
}

export function parseSend(body: unknown): Parsed<SendMessage> {
  if (!isRecord(body)) {
    return refuse("body");
  }
  if (!hasOnly(body, MESSAGE_FIELDS)) {
    return refuse("unknown_field");
  }
  const { kind, item, badge } = body;
  if (!isKind(kind)) {
    return refuse("kind");
  }
  if (typeof item !== "string" || !ITEM_PATTERN.test(item)) {
    return refuse("item");
  }
  if (!Number.isInteger(badge) || (badge as number) < 0 || (badge as number) > MAX_BADGE) {
    return refuse("badge");
  }
  const devices = parseDevices(body.devices);
  if (!devices.ok) {
    return devices;
  }
  return { ok: true, value: { kind, item, badge: badge as number, devices: devices.value } };
}

export function invalidRequest(detail: Detail): Response {
  return Response.json({ error: "invalid_request", detail }, { status: 400 });
}

export function unknownKey(): Response {
  return Response.json({ error: "unknown_key" }, { status: 401 });
}

export function limitReached(today: Today): Response {
  return Response.json(
    { error: "limit_reached", lifts_at: rfc3339(today.endsAt) },
    { status: 429, headers: { "retry-after": String(today.secondsLeft) } },
  );
}

export function unavailable(): Response {
  return Response.json({ error: "unavailable" }, { status: 503 });
}
