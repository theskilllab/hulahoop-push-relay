# hulahoop-push-relay

A small relay through which any Hulahoop server can send push notifications to the
Hulahoop app on iPhone and iPad. It runs as a Cloudflare Worker.

Apple accepts a notification only from whoever holds the key of the app's identifier. The
relay holds that key, so a person who runs their own Hulahoop server gets notifications
without the key ever leaving the relay. It is free, with no accounts: a server registers
once and gets a key, and each installation may send 200 notifications a day.

## Run and test it locally

You need Node 22.19 or newer, pnpm 12 and [`just`](https://github.com/casey/just). No
Cloudflare account and no sign-in are needed.

```sh
just setup    # install dependencies; the only step that uses the network
just dev      # serve the Worker on http://127.0.0.1:8787
curl http://127.0.0.1:8787/health    # {"ok":true}
just ci       # formatting, lint, types and tests
```

The tests run inside the Workers runtime on your machine, against a fake Apple and an
Apple key made in memory when the suite starts.

## The contract

This is what a Hulahoop server follows. All bodies are JSON. A request body over 16 KiB is
refused as `invalid_request`. Every error has the shape `{"error": "<code>"}` plus the
fields named below.

### `POST /v1/register`

Body: empty or `{}`. Anything else is `invalid_request`.

- `201` `{"installation_id": "<32 hex>", "key": "hpr1_<installation_id>_<secret>"}`. The
  key is shown once; the server keeps it and sends it with every notification. A server
  that loses its key registers again.
- `400` `{"error": "invalid_request", "detail": "..."}`.
- `429` `{"error": "limit_reached", "lifts_at": "2026-12-17T00:00:00Z"}`, with
  `Retry-After` in seconds. One address may register 5 installations per UTC day (an IPv6
  address counts by its /64).

### `POST /v1/send`

Header: `Authorization: Bearer <key>`.

```json
{
  "kind": "question",
  "item": "01a27ed2-2eb5-72b5-97a8-7bc9f9521cb8",
  "badge": 3,
  "devices": [{ "platform": "apple", "token": "<hex>", "environment": "production" }]
}
```

- Top level: exactly `kind`, `item`, `badge`, `devices`. Any other key is refused, so no
  title and no free text can pass through the relay.
- `kind`: one of the fixed set below.
- `item`: an opaque ID, matching `^[A-Za-z0-9_.:-]{1,64}$` (a UUID or a task key fits).
- `badge`: an integer from 0 to 99999.
- `devices`: 1 to 20 entries. Each has exactly `platform` (`^[a-z0-9_-]{1,32}$`), `token`
  (a string of 1 to 4096 characters) and, optionally, `environment` (`production` or
  `sandbox`) and `sound` (`true` or `false`; absent means `true`). Any other key is
  refused. These rules hold for every platform, known or not.
- For `apple`: `environment` is required (`sandbox` for a development build, `production`
  otherwise), and `token` must be 64 to 200 hex characters. An `apple` device that breaks
  this fails the whole request as `invalid_request`.
- `sound`: `false` delivers the notification without a sound; the alert and the badge are
  unchanged. A value that is not a boolean is refused.

The kinds, and what the device shows (no title is sent, so iOS shows the app's name):

| kind       | shown                         |
| ---------- | ----------------------------- |
| `question` | A task has a question for you |
| `ask`      | Lumi has a question for you   |
| `stopped`  | A task stopped and needs you  |
| `review`   | A task is ready for review    |
| `done`     | A task is finished            |

Answers:

- `200` `{"results": [{"device": 0, "status": "sent"}, ...], "remaining": 173}`. One
  result per device, in the order sent; `device` is the index. `remaining` is what is left
  of today's 200. `status` is one of:
  - `sent`;
  - `invalid_token`: the platform says this token is dead. The server forgets it.
  - `unsupported_platform`: the relay has no sender for this platform. The other devices
    are still sent.
  - `failed`: not delivered, for a reason that is not the token's. The server keeps the
    token and does not retry this notification.
- `400` `{"error": "invalid_request", "detail": "<which part>"}`. `detail` is one of
  `body_too_large`, `body_not_json`, `body`, `unknown_field`, `kind`, `item`, `badge`,
  `devices`, `device`, `device_unknown_field`, `platform`, `token`, `environment`,
  `sound`. It never repeats a value from the request.
- `401` `{"error": "unknown_key"}`: no header, a malformed key, or a key the relay does
  not know. The server registers again.
- `429` `{"error": "limit_reached", "lifts_at": "<RFC 3339, the next UTC midnight>"}`, with
  `Retry-After` in seconds.
- `503` `{"error": "unavailable"}`: the relay has no Apple key yet.

The checks run in this order: the body (400), the Apple settings (503), then the key and
today's count (401, 429), then sending. One accepted send costs 1 of the day's 200,
however many devices it names. A refused send costs nothing, and so does a send in which
no device has a platform the relay knows. A send that Apple fails is not given back.

### What Apple is sent

`POST https://api.push.apple.com/3/device/<token>` (or `api.sandbox.push.apple.com` for
`sandbox`), with a JWT signed by the relay's key (ES256, reused for 50 minutes),
`apns-topic` set to the app's identifier, `apns-push-type: alert`, `apns-priority: 10` and
an expiry a day later. Body:

```json
{
  "aps": { "alert": { "body": "A task has a question for you" }, "badge": 3, "sound": "default" },
  "kind": "question",
  "item": "<item>"
}
```

For a device with `"sound": false`, `aps` carries no `sound`:

```json
{
  "aps": { "alert": { "body": "A task has a question for you" }, "badge": 3 },
  "kind": "question",
  "item": "<item>"
}
```

## What the relay keeps

- Per installation: the SHA-256 of its key (never the key), the current UTC day and how
  many notifications it has sent that day.
- Per address: how many installations it registered today. That record is deleted at the
  end of the day.

No device tokens, no messages, and no log of who was sent what. When Apple refuses a
notification, the relay logs Apple's status and reason only.

## Setting it up (the owner's steps)

Done once, in this order, on your own machine, from a checkout of `main`. The address
below, `relay.example.com`, stands for the address you choose.

1. Create a Cloudflare account, then sign in: `pnpm exec wrangler login`.
2. Deploy: `pnpm exec wrangler deploy --domain relay.example.com`. This creates the Worker,
   its two Durable Object classes (`Installation`, `RegistrationGate`) and gives it its
   address. The domain must be a zone in your Cloudflare account. Pass `--domain` on every
   later deploy too, or add the custom domain once in the dashboard (Workers & Pages → the
   Worker → Settings → Domains & Routes) and deploy without it.
3. In the Apple developer account: create an APNs key (Certificates, Identifiers & Profiles
   → Keys, with Apple Push Notifications service enabled) and download its `.p8` file. Note
   its key ID, your team ID and the app's identifier (bundle ID).
4. Add the four secrets. Each command asks for the value; nothing is written to disk.

   ```sh
   pnpm exec wrangler secret put APNS_KEY       # paste the whole text of the .p8 file
   pnpm exec wrangler secret put APNS_KEY_ID
   pnpm exec wrangler secret put APNS_TEAM_ID
   pnpm exec wrangler secret put APNS_TOPIC     # the app's identifier
   ```

   Until all four are set, a send to an Apple device answers `503 unavailable`.
5. Check it: `curl https://relay.example.com/health` answers `{"ok":true}`. Then point a
   Hulahoop server at the address, let it register, and send one notification to a real
   device. This is the first time the relay talks to Apple: no test does.
6. Optional: add a Cloudflare rate-limiting rule on `/v1/register`, as a backstop against
   registrations from many addresses.

## Running your own copy

If you build the app under your own Apple account, run your own relay with your own key:
follow the same steps with your own Cloudflare account, your own address, and your own
APNs key, team and app identifier. Then point your Hulahoop server at your relay's
address. Nothing in the code names the project's address, team or identifier.

The two limits are `vars` in `wrangler.jsonc`: `DAILY_LIMIT` (sends per installation per
UTC day, 200) and `REGISTRATIONS_PER_ADDRESS_PER_DAY` (5). Change them there and deploy.

## Licence

MIT, see [`LICENSE`](LICENSE).
