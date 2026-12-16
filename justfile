set shell := ["bash", "-euo", "pipefail", "-c"]

# Recipes are the contract: `setup` prepares, `test` proves. Everything else is a
# convenience for humans and CI. Tools come from the machine: node, pnpm and just.

default:
    @just --list

# Install dependencies. The only recipe allowed to touch the network.
setup:
    pnpm install --frozen-lockfile

# Format every file in place.
fmt:
    pnpm exec biome format --write .

# Check formatting without changing files.
fmt-check:
    pnpm exec biome format .

# Generate the Workers runtime types from wrangler.jsonc, then type-check.
types:
    pnpm exec wrangler types
    pnpm exec tsc --noEmit

# Lint, then type-check.
lint:
    pnpm exec biome lint --error-on-warnings .
    just types

# Run the whole suite inside workerd and write the machine-readable verdict.
# Vitest writes the JUnit report on a red run too.
test:
    mkdir -p .hulahoop
    pnpm exec vitest run --reporter=default --reporter=junit --outputFile.junit=.hulahoop/junit.xml

# Serve the Worker locally on 127.0.0.1:8787. Local only: nothing is deployed.
dev:
    pnpm exec wrangler dev

# Everything CI runs.
ci: fmt-check lint test
