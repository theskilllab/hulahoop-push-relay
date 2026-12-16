/**
 * One installation: the SHA-256 of its key, and the current UTC day with how many sends it
 * has made that day. Nothing else, and nothing about a message or a device. A Durable
 * Object is single-threaded, so the daily limit is exact.
 */
import { DurableObject } from "cloudflare:workers";

export type Use =
  { outcome: "ok"; remaining: number } | { outcome: "limit" } | { outcome: "unknown" };

function sameText(a: string, b: string): boolean {
  const encoder = new TextEncoder();
  const left = encoder.encode(a);
  const right = encoder.encode(b);
  return left.byteLength === right.byteLength && crypto.subtle.timingSafeEqual(left, right);
}

export class Installation extends DurableObject {
  async create(keyHash: string): Promise<void> {
    await this.ctx.storage.put("key_hash", keyHash);
  }

  /**
   * Checks the key and spends `cost` of `limit` for `day`. An unknown key or a limit
   * reached spends and writes nothing; neither does a cost of 0.
   */
  async use(keyHash: string, cost: number, day: string, limit: number): Promise<Use> {
    const stored = await this.ctx.storage.get<string>("key_hash");
    if (stored === undefined || !sameText(stored, keyHash)) {
      return { outcome: "unknown" };
    }
    const storedDay = await this.ctx.storage.get<string>("day");
    const spent = storedDay === day ? ((await this.ctx.storage.get<number>("count")) ?? 0) : 0;
    if (spent + cost > limit) {
      return { outcome: "limit" };
    }
    if (cost > 0) {
      await this.ctx.storage.put({ day, count: spent + cost });
    }
    return { outcome: "ok", remaining: limit - spent - cost };
  }
}
