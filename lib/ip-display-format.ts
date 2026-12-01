export const MAX_IP_DISPLAY_TEXT = 120;

const SMALL_CAPS: Record<string, string> = {
  a: "ᴀ", b: "ʙ", c: "ᴄ", d: "ᴅ", e: "ᴇ", f: "ꜰ", g: "ɢ", h: "ʜ", i: "ɪ",
  j: "ᴊ", k: "ᴋ", l: "ʟ", m: "ᴍ", n: "ɴ", o: "ᴏ", p: "ᴘ", q: "ǫ", r: "ʀ",
  s: "ꜱ", t: "ᴛ", u: "ᴜ", v: "ᴠ", w: "ᴡ", x: "x", y: "ʏ", z: "ᴢ",
};

export function toSmallCapsIp(ip: string): string {
  return `ɪᴘ: ${Array.from(ip, (char) => SMALL_CAPS[char] ?? char).join("")}`;
}

/** Display-only helper: drops a trailing :port. The saved address keeps it. */
export function stripAddressPort(address: string): string {
  const trimmed = address.trim();
  const match = /^(.*):\d{1,5}$/.exec(trimmed);
  return match?.[1] ? match[1] : trimmed;
}
