/** The relay's two limits, read from `vars` in wrangler.jsonc, with their defaults. */
export interface Settings {
  dailyLimit: number;
  registrationsPerAddressPerDay: number;
}

const DEFAULT_DAILY_LIMIT = 200;
const DEFAULT_REGISTRATIONS_PER_ADDRESS_PER_DAY = 5;

function positiveInteger(value: string | undefined, fallback: number): number {
  const parsed = Number(value);
  return Number.isInteger(parsed) && parsed > 0 ? parsed : fallback;
}

export function readSettings(env: {
  DAILY_LIMIT?: string;
  REGISTRATIONS_PER_ADDRESS_PER_DAY?: string;
}): Settings {
  return {
    dailyLimit: positiveInteger(env.DAILY_LIMIT, DEFAULT_DAILY_LIMIT),
    registrationsPerAddressPerDay: positiveInteger(
      env.REGISTRATIONS_PER_ADDRESS_PER_DAY,
      DEFAULT_REGISTRATIONS_PER_ADDRESS_PER_DAY,
    ),
  };
}
