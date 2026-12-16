/**
 * One address on one UTC day (named `<day>|<address>`): how many installations it has
 * registered. Its alarm, at the end of that day, deletes everything it keeps, so nothing
 * tied to an address outlives its day.
 */
import { DurableObject } from "cloudflare:workers";

export class RegistrationGate extends DurableObject {
  /** Counts one registration if fewer than `limit` were made; `endsAt` is the day's end. */
  async admit(limit: number, endsAt: number): Promise<boolean> {
    const count = (await this.ctx.storage.get<number>("count")) ?? 0;
    if (count >= limit) {
      return false;
    }
    await this.ctx.storage.put("count", count + 1);
    if (count === 0) {
      await this.ctx.storage.setAlarm(endsAt);
    }
    return true;
  }

  async alarm(): Promise<void> {
    await this.ctx.storage.deleteAll();
  }
}
