/**
 * The address a registration is counted against: the `CF-Connecting-IP` header, which
 * Cloudflare's edge sets. An IPv6 address counts by its /64, since one host usually holds a
 * whole /64. Without the header (local `wrangler dev`) every caller is one bucket.
 */
const IPV6_GROUPS = 8;

function ipv6Prefix(address: string): string | null {
  const [head = "", tail, extra] = address.toLowerCase().split("::");
  if (extra !== undefined) {
    return null;
  }
  const left = head === "" ? [] : head.split(":");
  const right = tail === undefined || tail === "" ? [] : tail.split(":");
  const missing = IPV6_GROUPS - left.length - right.length;
  if (missing < 0 || (tail === undefined && missing !== 0)) {
    return null;
  }
  const groups = [...left, ...Array<string>(missing).fill("0"), ...right];
  const prefix = groups.slice(0, 4).map((group) => group.replace(/^0+(?=.)/, ""));
  return `${prefix.join(":")}::/64`;
}

export function addressOf(request: Request): string {
  const address = request.headers.get("cf-connecting-ip")?.trim();
  if (!address) {
    return "unknown";
  }
  if (!address.includes(":")) {
    return address;
  }
  if (address.includes(".")) {
    // An IPv4 address written as IPv6 (`::ffff:192.0.2.1`) counts as that IPv4 address.
    return address.slice(address.lastIndexOf(":") + 1);
  }
  return ipv6Prefix(address) ?? address;
}
