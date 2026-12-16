# Working in hulahoop-push-relay

A Cloudflare Worker in TypeScript: the relay through which a Hulahoop server sends push
notifications to the iPhone and iPad app. It answers `POST /v1/register`, `POST /v1/send` and
`GET /health`; the contract a server follows is in `README.md` and changes only with it.

## Checks

- Run `just ci` before handing work over, and quote its result. It runs `just fmt-check`,
  `just lint` (Biome, then the type check) and `just test`.
- If `node_modules` is missing, run `just setup` first. It is the only recipe that uses the
  network; every other recipe runs offline.
- Tools come from the machine: node, pnpm and just. There is no Nix shell.
- `just fmt` fixes formatting.

## Tests

- Tests live in `tests/`, named `*.test.ts`.
- They run inside the Workers runtime (workerd) through `@cloudflare/vitest-plugin`, which
  starts the Worker from `wrangler.jsonc`.
- A test reaches the Worker with `exports.default.fetch(...)` from `cloudflare:workers`.
  Do not use `SELF` from `cloudflare:test`; it is deprecated.
- No test may need a Cloudflare account or the network.
- `just test` writes `.hulahoop/junit.xml`, on a red run too.

## Never in this repository

- No secret, key, token, account ID or real address in code, tests, logs or workflows. A
  real address is a real server, a real device token, a real `workers.dev` name or a
  custom domain.
- Tests use made-up values and `.test` host names.
- A secret the Worker needs is named in the README and set in Cloudflare by the owner.

## Nothing is deployed by an agent

- No `wrangler deploy`, `wrangler login`, `wrangler secret`, or any other command that
  reaches a Cloudflare account.
- No deployment workflow and no deploy recipe.

## Do not edit

- `justfile`, unless the task says so. Its recipes are the contract with the machine.
