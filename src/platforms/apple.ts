/**
 * Apple's push service (APNs). The relay signs a JWT with the project's key, which the
 * owner sets as the `APNS_KEY` secret beside its key ID, team and the app's identifier,
 * and sends one request per device. Apple's two host names are Apple's, not the project's.
 */
import type { Detail, Device, DeviceStatus, Environment } from "../contract";
import type { RelayEnv } from "../env";
import { SENTENCES } from "../kinds";
import type { Notification, Sender } from "./index";

const HOSTS: Record<Environment, string> = {
  production: "https://api.push.apple.com",
  sandbox: "https://api.sandbox.push.apple.com",
};
const TOKEN_PATTERN = /^[0-9a-fA-F]{64,200}$/;
const TIMEOUT_MS = 10_000;
const EXPIRATION_SECONDS = 24 * 60 * 60;
/** Apple refuses a JWT older than an hour, and one renewed too often. */
const JWT_REUSE_MS = 50 * 60 * 1000;
const DEAD_TOKEN_REASONS = ["BadDeviceToken", "DeviceTokenNotForTopic"];

interface AppleSettings {
  key: string;
  keyId: string;
  teamId: string;
  topic: string;
}

interface SignedJwt {
  /** The key it was signed with: `<keyId>|<teamId>|<key>`. */
  signer: string;
  issuedAt: number;
  jwt: string;
}

let cachedJwt: SignedJwt | null = null;

function settingsFrom(env: RelayEnv): AppleSettings | null {
  const { APNS_KEY, APNS_KEY_ID, APNS_TEAM_ID, APNS_TOPIC } = env;
  if (!APNS_KEY || !APNS_KEY_ID || !APNS_TEAM_ID || !APNS_TOPIC) {
    return null;
  }
  return { key: APNS_KEY, keyId: APNS_KEY_ID, teamId: APNS_TEAM_ID, topic: APNS_TOPIC };
}

function base64Url(bytes: Uint8Array): string {
  return btoa(String.fromCharCode(...bytes))
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/, "");
}

function base64UrlJson(value: unknown): string {
  return base64Url(new TextEncoder().encode(JSON.stringify(value)));
}

/** The DER bytes of a PKCS #8 PEM, the shape of Apple's `.p8` file. */
function pemBytes(pem: string): Uint8Array {
  const body = pem.replace(/-----(BEGIN|END) PRIVATE KEY-----/g, "").replace(/\s+/g, "");
  return Uint8Array.from(atob(body), (char) => char.charCodeAt(0));
}

async function signJwt(settings: AppleSettings, issuedAt: number): Promise<string> {
  const key = await crypto.subtle.importKey(
    "pkcs8",
    pemBytes(settings.key),
    { name: "ECDSA", namedCurve: "P-256" },
    false,
    ["sign"],
  );
  const unsigned = `${base64UrlJson({ alg: "ES256", kid: settings.keyId })}.${base64UrlJson({
    iss: settings.teamId,
    iat: Math.floor(issuedAt / 1000),
  })}`;
  // WebCrypto's ECDSA signature is already the raw r||s form a JWS wants.
  const signature = await crypto.subtle.sign(
    { name: "ECDSA", hash: "SHA-256" },
    key,
    new TextEncoder().encode(unsigned),
  );
  return `${unsigned}.${base64Url(new Uint8Array(signature))}`;
}

/** This isolate's JWT, signed again when the key changed or after 50 minutes. */
async function jwtFor(settings: AppleSettings, now: number): Promise<string> {
  const signer = `${settings.keyId}|${settings.teamId}|${settings.key}`;
  const age = cachedJwt ? now - cachedJwt.issuedAt : -1;
  if (cachedJwt?.signer === signer && age >= 0 && age < JWT_REUSE_MS) {
    return cachedJwt.jwt;
  }
  const jwt = await signJwt(settings, now);
  cachedJwt = { signer, issuedAt: now, jwt };
  return jwt;
}

async function reasonOf(response: Response): Promise<string | null> {
  try {
    const body = (await response.json()) as { reason?: unknown };
    return typeof body.reason === "string" ? body.reason : null;
  } catch {
    return null;
  }
}

/** Apple's answer as a device status. A failure logs Apple's status and reason only. */
async function statusOf(response: Response): Promise<DeviceStatus> {
  if (response.status === 200) {
    await response.body?.cancel();
    return "sent";
  }
  const reason = await reasonOf(response);
  if (
    response.status === 410 ||
    (response.status === 400 && DEAD_TOKEN_REASONS.includes(reason ?? ""))
  ) {
    return "invalid_token";
  }
  console.error(`apple answered ${response.status} ${reason ?? "without a reason"}`);
  return "failed";
}

async function send(
  device: Device,
  notification: Notification,
  env: RelayEnv,
): Promise<DeviceStatus> {
  const settings = settingsFrom(env);
  if (settings === null || device.environment === undefined) {
    return "failed";
  }
  const { kind, item, badge, now } = notification;
  const aps = {
    alert: { body: SENTENCES[kind] },
    badge,
    ...(device.sound === false ? {} : { sound: "default" }),
  };
  try {
    const response = await fetch(`${HOSTS[device.environment]}/3/device/${device.token}`, {
      method: "POST",
      headers: {
        authorization: `bearer ${await jwtFor(settings, now)}`,
        "apns-topic": settings.topic,
        "apns-push-type": "alert",
        "apns-priority": "10",
        "apns-expiration": String(Math.floor(now / 1000) + EXPIRATION_SECONDS),
        "content-type": "application/json",
      },
      body: JSON.stringify({ aps, kind, item }),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    return await statusOf(response);
  } catch (error) {
    console.error(`apple could not be reached: ${error instanceof Error ? error.name : "error"}`);
    return "failed";
  }
}

function check(device: Device): Detail | null {
  if (device.environment === undefined) {
    return "environment";
  }
  return TOKEN_PATTERN.test(device.token) ? null : "token";
}

export const apple: Sender = {
  check,
  ready: (env) => settingsFrom(env) !== null,
  send,
};
