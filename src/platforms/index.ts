/**
 * The platforms the relay can send to. A second platform is one more file here and one
 * more entry in `senders`; the message and the answers do not change.
 */
import type { Detail, Device, DeviceStatus } from "../contract";
import type { RelayEnv } from "../env";
import type { Kind } from "../kinds";
import { apple } from "./apple";

/** What every sender is given: the message without its devices, and the time. */
export interface Notification {
  kind: Kind;
  item: string;
  badge: number;
  now: number;
}

export interface Sender {
  /** The platform's own rules for a device, or null when the device is fine. */
  check(device: Device): Detail | null;
  /** Whether the relay has what it needs (keys, settings) to send to this platform. */
  ready(env: RelayEnv): boolean;
  send(device: Device, notification: Notification, env: RelayEnv): Promise<DeviceStatus>;
}

export const senders: Record<string, Sender> = { apple };

export function senderFor(platform: string): Sender | undefined {
  return Object.hasOwn(senders, platform) ? senders[platform] : undefined;
}
