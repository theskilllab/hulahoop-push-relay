/**
 * The fixed set of kinds a server may send, and the one sentence the relay shows for each.
 * The message carries a kind, never words, so no text from a server reaches a device.
 */
export const SENTENCES = {
  question: "A task has a question for you",
  ask: "Lumi has a question for you",
  stopped: "A task stopped and needs you",
  review: "A task is ready for review",
  done: "A task is finished",
} as const;

export type Kind = keyof typeof SENTENCES;

export function isKind(value: unknown): value is Kind {
  return typeof value === "string" && Object.hasOwn(SENTENCES, value);
}
