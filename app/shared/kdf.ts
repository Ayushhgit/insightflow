/**
 * Client-side password stretching. The browser (or a test) turns the password into a 256-bit key with
 * PBKDF2-SHA256, 600,000 rounds, salted with the account email. Only this key is sent to the API, which then
 * stores HMAC-SHA256(PEPPER, salt || key). See docs/architecture.md → Security.
 *
 * Both the dashboard and Node (tests, scripts) run this; it uses only WebCrypto.
 */

export const KDF_ITERATIONS = 600_000;
export const KDF_PREFIX = "pbkdf2-sha256:";

export async function stretchPassword(email: string, password: string): Promise<string> {
  const enc = new TextEncoder();
  const base = await crypto.subtle.importKey("raw", enc.encode(password), "PBKDF2", false, ["deriveBits"]);
  const bits = await crypto.subtle.deriveBits(
    { name: "PBKDF2", hash: "SHA-256", salt: enc.encode("insightflow:v1:" + email.trim().toLowerCase()), iterations: KDF_ITERATIONS },
    base,
    256,
  );
  let s = "";
  for (const b of new Uint8Array(bits)) s += String.fromCharCode(b);
  return KDF_PREFIX + btoa(s);
}
