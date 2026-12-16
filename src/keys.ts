/**
 * Installation keys: `hpr1_<installation_id>_<secret>`. The installation ID is 16 random
 * bytes in hex; the secret is 32 random bytes in base64url. The relay keeps only the
 * SHA-256 of the whole key: the secret's 256 bits make a slow hash unnecessary.
 */
const KEY_PATTERN = /^hpr1_([0-9a-f]{32})_[A-Za-z0-9_-]{43}$/;

export interface NewInstallation {
  installationId: string;
  key: string;
}

function hex(bytes: Uint8Array): string {
  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("");
}

function base64Url(bytes: Uint8Array): string {
  return btoa(String.fromCharCode(...bytes))
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/, "");
}

function randomBytes(length: number): Uint8Array {
  return crypto.getRandomValues(new Uint8Array(length));
}

export function newInstallation(): NewInstallation {
  const installationId = hex(randomBytes(16));
  return { installationId, key: `hpr1_${installationId}_${base64Url(randomBytes(32))}` };
}

/** The installation a key names, or null when the key is not in the key's shape. */
export function parseKey(key: string): string | null {
  return KEY_PATTERN.exec(key)?.[1] ?? null;
}

export async function hashKey(key: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(key));
  return hex(new Uint8Array(digest));
}
