// Shared by the relay's tests: the made-up host, made-up addresses, the fake Apple, and
// readers for what the Durable Objects keep. Everything here is test-only and made up.
import { env as rawEnv, runInDurableObject } from "cloudflare:test";
import { exports } from "cloudflare:workers";
import { vi } from "vitest";

export const BASE = "http://relay.test";

export const KINDS = ["question", "ask", "stopped", "review", "done"] as const;

/** Each kind's sentence, as the plan (D6) fixes it. */
export const SENTENCES: Record<(typeof KINDS)[number], string> = {
  question: "A task has a question for you",
  ask: "Lumi has a question for you",
  stopped: "A task stopped and needs you",
  review: "A task is ready for review",
  done: "A task is finished",
};

/** The made-up Apple settings passed as bindings by vitest.config.ts. */
export const APNS = { keyId: "TESTKEY001", teamId: "TESTTEAM01", topic: "test.hulahoop.app" };

export const APPLE_PRODUCTION = "https://api.push.apple.com";
export const APPLE_SANDBOX = "https://api.sandbox.push.apple.com";

interface RelayTestEnv {
  INSTALLATIONS: DurableObjectNamespace;
  REGISTRATION_GATES: DurableObjectNamespace;
  TEST_APNS_PUBLIC_JWK: JsonWebKey;
}

/** The bindings the tests read; typed here so the tests do not depend on generated types. */
export const env = rawEnv as unknown as RelayTestEnv;

let addressCounter = 0;

/**
 * A fresh made-up address, so no test depends on another's registration count. Each file
 * passes its own group, so files never share a /64 either.
 */
export function freshAddress(group: number): string {
  addressCounter += 1;
  return `2001:db8:${group.toString(16)}:${addressCounter.toString(16)}::1`;
}

/** A made-up Apple device token: 64 hex digits built from one digit. */
export function appleToken(digit: string): string {
  return digit.repeat(64);
}

export interface Registered {
  installation_id: string;
  key: string;
}

export async function registerFrom(address: string, body?: string): Promise<Response> {
  return exports.default.fetch(`${BASE}/v1/register`, {
    method: "POST",
    headers: { "cf-connecting-ip": address, "content-type": "application/json" },
    body: body ?? "{}",
  });
}

export async function register(address: string): Promise<Registered> {
  const response = await registerFrom(address);
  if (response.status !== 201) {
    throw new Error(`register answered ${response.status}: ${await response.text()}`);
  }
  return (await response.json()) as Registered;
}

export async function send(key: string | null, body: unknown): Promise<Response> {
  return sendWithAuthorization(key === null ? null : `Bearer ${key}`, body);
}

/** A send with the Authorization header exactly as given, or none. */
export async function sendWithAuthorization(
  authorization: string | null,
  body: unknown,
): Promise<Response> {
  const headers: Record<string, string> = { "content-type": "application/json" };
  if (authorization !== null) {
    headers.authorization = authorization;
  }
  return exports.default.fetch(`${BASE}/v1/send`, {
    method: "POST",
    headers,
    body: typeof body === "string" ? body : JSON.stringify(body),
  });
}

export interface AppleCall {
  url: string;
  method: string;
  headers: Headers;
  body: string;
}

export type AppleAnswer = { status: number; reason?: string };

/**
 * The fake Apple: replaces the global fetch the Worker uses, records every request, and
 * answers what `answer` returns for it (200 by default). A request to any host other than
 * Apple's two fails the test.
 */
export function fakeApple(answer: (call: AppleCall) => AppleAnswer = () => ({ status: 200 })) {
  const calls: AppleCall[] = [];
  const spy = vi
    .spyOn(globalThis, "fetch")
    .mockImplementation(async (input: RequestInfo | URL, init?: RequestInit) => {
      const request = new Request(input, init);
      const call: AppleCall = {
        url: request.url,
        method: request.method,
        headers: request.headers,
        body: await request.text(),
      };
      if (
        !call.url.startsWith(`${APPLE_PRODUCTION}/`) &&
        !call.url.startsWith(`${APPLE_SANDBOX}/`)
      ) {
        throw new Error(`unexpected fetch to ${call.url}`);
      }
      calls.push(call);
      const { status, reason } = answer(call);
      if (status === 200) {
        return new Response(null, { status, headers: { "apns-id": crypto.randomUUID() } });
      }
      return Response.json({ reason: reason ?? "InternalServerError" }, { status });
    });
  return { calls, spy };
}

function base64UrlDecode(part: string): Uint8Array {
  const base64 = part.replace(/-/g, "+").replace(/_/g, "/");
  const padded = base64 + "=".repeat((4 - (base64.length % 4)) % 4);
  return Uint8Array.from(atob(padded), (c) => c.charCodeAt(0));
}

/**
 * Verifies an ES256 JWT against the test key's public half and returns its header and
 * claims, or throws when the signature does not verify.
 */
export async function verifyJwt(
  jwt: string,
): Promise<{ header: Record<string, unknown>; claims: Record<string, unknown> }> {
  const parts = jwt.split(".");
  if (parts.length !== 3) {
    throw new Error("not a JWT");
  }
  const [header, claims, signature] = parts as [string, string, string];
  const key = await crypto.subtle.importKey(
    "jwk",
    env.TEST_APNS_PUBLIC_JWK,
    { name: "ECDSA", namedCurve: "P-256" },
    false,
    ["verify"],
  );
  const valid = await crypto.subtle.verify(
    { name: "ECDSA", hash: "SHA-256" },
    key,
    base64UrlDecode(signature),
    new TextEncoder().encode(`${header}.${claims}`),
  );
  if (!valid) {
    throw new Error("the JWT's signature does not verify against the test key");
  }
  const decode = (part: string) =>
    JSON.parse(new TextDecoder().decode(base64UrlDecode(part))) as Record<string, unknown>;
  return { header: decode(header), claims: decode(claims) };
}

export async function sha256Hex(text: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

/** One stored name (a key-value key or a SQL column) and its value. */
export interface StoredEntry {
  name: string;
  value: unknown;
}

/**
 * Everything one Durable Object keeps: its key-value entries and every row of its own SQL
 * tables (Cloudflare's internal `_cf_` tables and SQLite's own are left out).
 */
export async function storedIn(namespace: DurableObjectNamespace, id: DurableObjectId) {
  const stub = namespace.get(id);
  return runInDurableObject(stub, async (_instance: unknown, state: DurableObjectState) => {
    const entries: StoredEntry[] = [];
    for (const [name, value] of await state.storage.list()) {
      entries.push({ name, value });
    }
    const tables = state.storage.sql
      .exec<{ name: string }>("SELECT name FROM sqlite_master WHERE type = 'table'")
      .toArray()
      .map((row) => row.name)
      .filter((name) => !name.startsWith("_cf_") && !name.startsWith("sqlite_"));
    for (const table of tables) {
      for (const row of state.storage.sql.exec(`SELECT * FROM "${table}"`).toArray()) {
        for (const [name, value] of Object.entries(row)) {
          entries.push({ name, value });
        }
      }
    }
    return entries;
  });
}

export function installationId(name: string): DurableObjectId {
  return env.INSTALLATIONS.idFromName(name);
}

/** A message the relay accepts, with the given devices. */
export function message(
  devices: unknown[],
  overrides: Partial<{ kind: string; item: string; badge: number }> = {},
) {
  return {
    kind: "question",
    item: "01a27ed2-2eb5-72b5-97a8-7bc9f9521cb8",
    badge: 3,
    devices,
    ...overrides,
  };
}

export function appleDevice(digit: string, environment: "production" | "sandbox" = "production") {
  return { platform: "apple", token: appleToken(digit), environment };
}
