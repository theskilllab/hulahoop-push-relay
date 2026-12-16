/**
 * The relay's day is the UTC day. The Worker reads the clock once per request and hands
 * the day to the Durable Objects, which never read it themselves.
 */
export interface Today {
  /** `YYYY-MM-DD`, UTC. */
  day: string;
  /** The next UTC midnight, in milliseconds since the epoch: when today's limits lift. */
  endsAt: number;
  /** Whole seconds until `endsAt`, at least 1. */
  secondsLeft: number;
}

const DAY_MS = 24 * 60 * 60 * 1000;

export function today(now: number): Today {
  const endsAt = Math.floor(now / DAY_MS) * DAY_MS + DAY_MS;
  return {
    day: new Date(now).toISOString().slice(0, 10),
    endsAt,
    secondsLeft: Math.max(1, Math.ceil((endsAt - now) / 1000)),
  };
}

/** RFC 3339 without fractions, as `2026-12-17T00:00:00Z`. */
export function rfc3339(ms: number): string {
  return `${new Date(ms).toISOString().slice(0, 19)}Z`;
}
