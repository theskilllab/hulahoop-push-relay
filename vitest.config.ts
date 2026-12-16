import { generateKeyPairSync } from "node:crypto";
import { cloudflareTest } from "@cloudflare/vitest-plugin";
import { defineConfig } from "vitest/config";

// The Apple key the tests sign with is made here, in memory, each time the suite starts:
// no key is committed, not even a made-up one. The private half is the Worker's APNS_KEY
// (PKCS #8 PEM, the shape of Apple's .p8 file); the public half lets the fake Apple
// verify the signature for real. Key ID, team and topic are made up.
const apnsKey = generateKeyPairSync("ec", { namedCurve: "P-256" });

export default defineConfig({
  plugins: [
    cloudflareTest({
      wrangler: { configPath: "./wrangler.jsonc" },
      miniflare: {
        bindings: {
          APNS_KEY: apnsKey.privateKey.export({ type: "pkcs8", format: "pem" }).toString(),
          APNS_KEY_ID: "TESTKEY001",
          APNS_TEAM_ID: "TESTTEAM01",
          APNS_TOPIC: "test.hulahoop.app",
          // An EC public JWK holds only string members.
          TEST_APNS_PUBLIC_JWK: apnsKey.publicKey.export({ format: "jwk" }) as Record<
            string,
            string
          >,
        },
      },
    }),
  ],
  // Two tests make over 200 sends through a Durable Object each, which takes a few seconds
  // on a busy machine: more than Vitest's default of 5.
  test: { include: ["tests/**/*.test.ts"], testTimeout: 30_000 },
});
