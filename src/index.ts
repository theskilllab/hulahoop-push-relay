/**
 * The Hulahoop push relay: any Hulahoop server sends notifications to the iPhone and iPad
 * app through it. `POST /v1/register` gives a server an installation ID and a key;
 * `POST /v1/send` turns a strict, text-free message into one request per device. The
 * contract is in README.md. `GET /health` answers `{"ok":true}`.
 */
import { addressOf } from "./address";
import { today } from "./clock";
import {
  type DeviceStatus,
  invalidRequest,
  isRegisterBody,
  limitReached,
  parseSend,
  readJson,
  type SendMessage,
  unavailable,
  unknownKey,
} from "./contract";
import type { RelayEnv } from "./env";
import { hashKey, newInstallation, parseKey } from "./keys";
import { senderFor } from "./platforms";
import { readSettings } from "./settings";

export { Installation } from "./installation";
export { RegistrationGate } from "./registration-gate";

const BEARER = "Bearer ";

function methodNotAllowed(allow: string): Response {
  return new Response(null, { status: 405, headers: { allow } });
}

function health(request: Request): Response {
  if (request.method !== "GET") {
    return methodNotAllowed("GET");
  }
  return Response.json({ ok: true });
}

async function register(request: Request, env: RelayEnv): Promise<Response> {
  const body = await readJson(request);
  if (!body.ok) {
    return invalidRequest(body.detail);
  }
  if (!isRegisterBody(body.value)) {
    return invalidRequest("body");
  }
  const now = today(Date.now());
  const gate = env.REGISTRATION_GATES.getByName(`${now.day}|${addressOf(request)}`);
  const { registrationsPerAddressPerDay } = readSettings(env);
  if (!(await gate.admit(registrationsPerAddressPerDay, now.endsAt))) {
    return limitReached(now);
  }
  const { installationId, key } = newInstallation();
  await env.INSTALLATIONS.getByName(installationId).create(await hashKey(key));
  return Response.json({ installation_id: installationId, key }, { status: 201 });
}

function bearerKey(request: Request): string | null {
  const authorization = request.headers.get("authorization");
  return authorization?.startsWith(BEARER) ? authorization.slice(BEARER.length) : null;
}

/** The message, refused when a known platform's own rules refuse one of its devices. */
function checkPlatforms(message: SendMessage) {
  for (const device of message.devices) {
    const detail = senderFor(device.platform)?.check(device);
    if (detail) {
      return detail;
    }
  }
  return null;
}

function sendToDevices(message: SendMessage, env: RelayEnv, now: number) {
  const notification = { kind: message.kind, item: message.item, badge: message.badge, now };
  return Promise.all(
    message.devices.map(
      async (device, index): Promise<{ device: number; status: DeviceStatus }> => {
        const sender = senderFor(device.platform);
        const status = sender
          ? await sender.send(device, notification, env)
          : "unsupported_platform";
        return { device: index, status };
      },
    ),
  );
}

async function send(request: Request, env: RelayEnv): Promise<Response> {
  const body = await readJson(request);
  if (!body.ok) {
    return invalidRequest(body.detail);
  }
  const parsed = parseSend(body.value);
  if (!parsed.ok) {
    return invalidRequest(parsed.detail);
  }
  const message = parsed.value;
  const platformDetail = checkPlatforms(message);
  if (platformDetail) {
    return invalidRequest(platformDetail);
  }
  const key = bearerKey(request);
  const installationId = key === null ? null : parseKey(key);
  if (key === null || installationId === null) {
    return unknownKey();
  }
  const senders = message.devices.map((device) => senderFor(device.platform));
  if (senders.some((sender) => sender !== undefined && !sender.ready(env))) {
    return unavailable();
  }
  const timestamp = Date.now();
  const now = today(timestamp);
  const cost = senders.some((sender) => sender !== undefined) ? 1 : 0;
  const use = await env.INSTALLATIONS.getByName(installationId).use(
    await hashKey(key),
    cost,
    now.day,
    readSettings(env).dailyLimit,
  );
  if (use.outcome === "unknown") {
    return unknownKey();
  }
  if (use.outcome === "limit") {
    return limitReached(now);
  }
  const results = await sendToDevices(message, env, timestamp);
  return Response.json({ results, remaining: use.remaining });
}

const ROUTES: Record<string, (request: Request, env: RelayEnv) => Promise<Response>> = {
  "/v1/register": register,
  "/v1/send": send,
};

export default {
  async fetch(request, env) {
    const { pathname } = new URL(request.url);
    if (pathname === "/health") {
      return health(request);
    }
    const route = Object.hasOwn(ROUTES, pathname) ? ROUTES[pathname] : undefined;
    if (route === undefined) {
      return new Response("not found", { status: 404 });
    }
    if (request.method !== "POST") {
      return methodNotAllowed("POST");
    }
    return route(request, env);
  },
} satisfies ExportedHandler<RelayEnv>;
