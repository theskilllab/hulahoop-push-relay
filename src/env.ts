import type { Installation } from "./installation";
import type { RegistrationGate } from "./registration-gate";

/**
 * The Worker's bindings. `wrangler types` knows only what `wrangler.jsonc` holds, so the
 * Durable Object namespaces are typed with their classes here, and the four Apple secrets,
 * which the owner sets in Cloudflare, are added by hand. Any of them may be missing.
 */
export interface RelayEnv extends Omit<Env, "INSTALLATIONS" | "REGISTRATION_GATES"> {
  INSTALLATIONS: DurableObjectNamespace<Installation>;
  REGISTRATION_GATES: DurableObjectNamespace<RegistrationGate>;
  APNS_KEY?: string;
  APNS_KEY_ID?: string;
  APNS_TEAM_ID?: string;
  APNS_TOPIC?: string;
}
