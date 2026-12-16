# hulahoop-push-relay

A small relay through which any Hulahoop server can send push notifications to the
Hulahoop app on iPhone and iPad. It runs as a Cloudflare Worker.

Today it only answers a health path, `GET /health`. The relay itself is not written yet.

## Run and test it locally

You need Node 22.19 or newer, pnpm 12 and [`just`](https://github.com/casey/just). No
Cloudflare account and no sign-in are needed.

```sh
just setup    # install dependencies; the only step that uses the network
just dev      # serve the Worker on http://127.0.0.1:8787
curl http://127.0.0.1:8787/health    # {"ok":true}
just ci       # formatting, lint, types and tests
```

The tests run inside the Workers runtime on your machine.

## The contract

Not written yet; it comes with the relay.

## Running your own copy

Not written yet; it comes with the relay.

## Licence

MIT, see [`LICENSE`](LICENSE).
