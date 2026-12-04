// RFC 6238 TOTP(SHA-1·30초·6자리), node:crypto만 사용(otplib는 허용 목록 밖, ASM-166 ③).
import { createHmac, randomBytes } from "node:crypto";

const B32 = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
export const TOTP_STEP_S = 30;
export const TOTP_DIGITS = 6;
/** 허용 스텝 오차(±1). */
export const TOTP_WINDOW = 1;

export function base32Encode(b: Buffer): string {
  let bits = "";
  for (const x of b) bits += x.toString(2).padStart(8, "0");
  let out = "";
  for (let i = 0; i + 5 <= bits.length; i += 5) out += B32[parseInt(bits.slice(i, i + 5), 2)];
  return out;
}
export function base32Decode(s: string): Buffer {
  let bits = "";
  for (const ch of s.replace(/=+$/, "").toUpperCase()) {
    const v = B32.indexOf(ch);
    if (v < 0) throw new Error("base32");
    bits += v.toString(2).padStart(5, "0");
  }
  const out: number[] = [];
  for (let i = 0; i + 8 <= bits.length; i += 8) out.push(parseInt(bits.slice(i, i + 8), 2));
  return Buffer.from(out);
}
/** 새 비밀(20바이트 → base32 32자). */
export const newTotpSecret = (): string => base32Encode(randomBytes(20));
export const stepOf = (ms: number): number => Math.floor(ms / 1000 / TOTP_STEP_S);

export function totpAt(secret: string, step: number): string {
  const ctr = Buffer.alloc(8);
  ctr.writeBigUInt64BE(BigInt(step));
  const h = createHmac("sha1", base32Decode(secret)).update(ctr).digest();
  const o = (h[h.length - 1] ?? 0) & 0x0f;
  return String((h.readUInt32BE(o) & 0x7fffffff) % 10 ** TOTP_DIGITS).padStart(TOTP_DIGITS, "0");
}
/** code가 맞는 스텝(now ± window, lastStep 이후만) 또는 null. */
export function matchStep(
  secret: string,
  code: string,
  nowMs: number,
  lastStep: number | null,
): number | null {
  if (!/^\d{6}$/.test(code)) return null;
  const s0 = stepOf(nowMs);
  for (let k = -TOTP_WINDOW; k <= TOTP_WINDOW; k++) {
    const s = s0 + k;
    if (lastStep !== null && s <= lastStep) continue;
    if (totpAt(secret, s) === code) return s;
  }
  return null;
}
