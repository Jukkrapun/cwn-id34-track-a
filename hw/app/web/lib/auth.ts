// Login and signed session cookie (HttpOnly · SameSite=Lax · secret random per process start).
import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import type { Role, SessionUser } from "./access";

export type { Role, SessionUser } from "./access";

export const SESSION_COOKIE = "rc_session";
export const SESSION_TTL_SECONDS = 12 * 60 * 60;
export const TEST_PASSWORD = "Hw-test-pass";

export const TEST_ACCOUNTS: ReadonlyArray<{ username: string; role: Role; unit: string | null }> = [
  { username: "staff1", role: "submitter", unit: "U1" },
  { username: "staff2", role: "submitter", unit: "U2" },
  { username: "reviewer1", role: "reviewer", unit: null },
  { username: "admin1", role: "admin", unit: null },
];

const ROLES: readonly Role[] = ["submitter", "reviewer", "admin"];

const g = globalThis as typeof globalThis & { __rcSessionSecret?: Buffer };

export function sessionSecret(): Buffer {
  if (!g.__rcSessionSecret) g.__rcSessionSecret = randomBytes(32);
  return g.__rcSessionSecret;
}

function sign(payload: string, secret: Buffer): string {
  return createHmac("sha256", secret).update(payload).digest("base64url");
}

export function createSessionToken(
  user: SessionUser,
  nowMs: number = Date.now(),
  secret: Buffer = sessionSecret(),
): string {
  const body = { u: user, exp: Math.floor(nowMs / 1000) + SESSION_TTL_SECONDS };
  const payload = Buffer.from(JSON.stringify(body)).toString("base64url");
  return `${payload}.${sign(payload, secret)}`;
}

export function readSessionToken(
  token: string | null | undefined,
  nowMs: number = Date.now(),
  secret: Buffer = sessionSecret(),
): SessionUser | null {
  if (!token) return null;
  const dot = token.indexOf(".");
  if (dot <= 0) return null;
  const payload = token.slice(0, dot);
  const given = Buffer.from(token.slice(dot + 1));
  const expected = Buffer.from(sign(payload, secret));
  if (given.length !== expected.length || !timingSafeEqual(given, expected)) return null;
  try {
    const body = JSON.parse(Buffer.from(payload, "base64url").toString("utf8"));
    if (typeof body?.exp !== "number" || body.exp <= Math.floor(nowMs / 1000)) return null;
    const u = body.u;
    if (typeof u?.id !== "number" || typeof u?.username !== "string" || !ROLES.includes(u?.role)) return null;
    return { id: u.id, username: u.username, role: u.role, unit: typeof u.unit === "string" ? u.unit : null };
  } catch {
    return null;
  }
}

export function sessionCookieOptions() {
  return {
    httpOnly: true,
    sameSite: "lax" as const,
    path: "/",
    secure: false,
    maxAge: SESSION_TTL_SECONDS,
  };
}

export function parseCookies(header: string | null | undefined): Record<string, string> {
  const out: Record<string, string> = {};
  for (const part of (header ?? "").split(";")) {
    const i = part.indexOf("=");
    if (i < 0) continue;
    const k = part.slice(0, i).trim();
    if (!k) continue;
    const raw = part.slice(i + 1).trim();
    try {
      out[k] = decodeURIComponent(raw);
    } catch {
      out[k] = raw;
    }
  }
  return out;
}

export function userFromCookieHeader(header: string | null | undefined): SessionUser | null {
  return readSessionToken(parseCookies(header)[SESSION_COOKIE]);
}

// Passwords are stored as bcrypt hashes ($2a$/$2b$/$2y$). Self-contained: no npm package needed.
// Blowfish initial P/S tables are the fractional hex digits of pi, computed once with BigInt (Machin).
const BF_WORDS = 18 + 4 * 256;
let piTable: Uint32Array | null = null;

function piWords(): Uint32Array {
  if (piTable) return piTable;
  const guard = 64n;
  const one = 1n << (BigInt(BF_WORDS * 32) + guard);
  const arctanInv = (x: bigint): bigint => {
    const x2 = x * x;
    let sum = 0n;
    let term = one / x;
    for (let k = 1n, sign = 1n; term !== 0n; k += 2n, sign = -sign, term /= x2) sum += (sign * term) / k;
    return sum;
  };
  let frac = ((16n * arctanInv(5n) - 4n * arctanInv(239n)) & (one - 1n)) >> guard;
  const out = new Uint32Array(BF_WORDS);
  for (let i = BF_WORDS - 1; i >= 0; i--) {
    out[i] = Number(frac & 0xffffffffn);
    frac >>= 32n;
  }
  return (piTable = out);
}

class EksBlowfish {
  readonly p: Uint32Array;
  readonly s: Uint32Array;
  private readonly lr = new Uint32Array(2);

  constructor() {
    const pi = piWords();
    this.p = pi.slice(0, 18);
    this.s = pi.slice(18);
  }

  private f(x: number): number {
    const s = this.s;
    return (((s[x >>> 24] + s[256 | ((x >>> 16) & 255)]) ^ s[512 | ((x >>> 8) & 255)]) + s[768 | (x & 255)]) >>> 0;
  }

  encipher(l: number, r: number): Uint32Array {
    const p = this.p;
    for (let i = 0; i < 16; i += 2) {
      l = (l ^ p[i]) >>> 0;
      r = (r ^ this.f(l) ^ p[i + 1]) >>> 0;
      l = (l ^ this.f(r)) >>> 0;
    }
    this.lr[0] = (r ^ p[17]) >>> 0;
    this.lr[1] = (l ^ p[16]) >>> 0;
    return this.lr;
  }

  expand(key: Uint8Array, salt?: Uint8Array): void {
    let kp = 0;
    let sp = 0;
    const word = (b: Uint8Array, at: number): [number, number] => {
      let w = 0;
      for (let j = 0; j < 4; j++, at = (at + 1) % b.length) w = ((w << 8) | b[at]) >>> 0;
      return [w, at];
    };
    for (let i = 0; i < 18; i++) {
      const [w, next] = word(key, kp);
      kp = next;
      this.p[i] = (this.p[i] ^ w) >>> 0;
    }
    let l = 0;
    let r = 0;
    const fill = (box: Uint32Array) => {
      for (let i = 0; i < box.length; i += 2) {
        if (salt) {
          const [a, n1] = word(salt, sp);
          const [b, n2] = word(salt, n1);
          sp = n2;
          l = (l ^ a) >>> 0;
          r = (r ^ b) >>> 0;
        }
        const out = this.encipher(l, r);
        l = box[i] = out[0];
        r = box[i + 1] = out[1];
      }
    };
    fill(this.p);
    fill(this.s);
  }
}

const B64 = "./ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789";

function bcryptEncode(bytes: Uint8Array): string {
  let out = "";
  for (let i = 0; i < bytes.length; i += 3) {
    const b0 = bytes[i];
    const b1 = i + 1 < bytes.length ? bytes[i + 1] : 0;
    const b2 = i + 2 < bytes.length ? bytes[i + 2] : 0;
    out += B64[b0 >> 2] + B64[((b0 & 3) << 4) | (b1 >> 4)];
    if (i + 1 < bytes.length) out += B64[((b1 & 15) << 2) | (b2 >> 6)];
    if (i + 2 < bytes.length) out += B64[b2 & 63];
  }
  return out;
}

function bcryptDecode(text: string, length: number): Uint8Array {
  const out = new Uint8Array(length);
  let acc = 0;
  let bits = 0;
  let n = 0;
  for (const ch of text) {
    acc = (acc << 6) | B64.indexOf(ch);
    bits += 6;
    if (bits >= 8) {
      bits -= 8;
      if (n < length) out[n++] = (acc >> bits) & 255;
      acc &= (1 << bits) - 1;
    }
  }
  return out;
}

const BCRYPT_RE = /^\$2[aby]\$(\d\d)\$([./A-Za-z0-9]{22})([./A-Za-z0-9]{31})$/;

function bcryptRaw(plain: string, salt: Uint8Array, cost: number): string {
  const key = new Uint8Array(Buffer.concat([Buffer.from(plain, "utf8"), Buffer.from([0])]).subarray(0, 72));
  const bf = new EksBlowfish();
  bf.expand(key, salt);
  for (let i = 0; i < 2 ** cost; i++) {
    bf.expand(key);
    bf.expand(salt);
  }
  const text = Buffer.from("OrpheanBeholderScryDoubt", "latin1");
  const c = new Uint32Array(6);
  for (let i = 0; i < 6; i++) c[i] = text.readUInt32BE(i * 4);
  for (let round = 0; round < 64; round++) {
    for (let j = 0; j < 6; j += 2) {
      const out = bf.encipher(c[j], c[j + 1]);
      c[j] = out[0];
      c[j + 1] = out[1];
    }
  }
  const raw = Buffer.alloc(24);
  for (let i = 0; i < 6; i++) raw.writeUInt32BE(c[i], i * 4);
  return bcryptEncode(raw.subarray(0, 23));
}

export async function hashPassword(plain: string, cost = 10): Promise<string> {
  const salt = randomBytes(16);
  const c = String(cost).padStart(2, "0");
  return `$2b$${c}$${bcryptEncode(salt)}${bcryptRaw(plain, salt, cost)}`;
}

export async function verifyPassword(plain: string, hash: string | null | undefined): Promise<boolean> {
  if (!hash || typeof plain !== "string" || plain.length === 0) return false;
  const m = BCRYPT_RE.exec(hash);
  if (!m) return false;
  const cost = Number(m[1]);
  if (cost < 4 || cost > 31) return false;
  const given = Buffer.from(m[3]);
  const actual = Buffer.from(bcryptRaw(plain, bcryptDecode(m[2], 16), cost));
  return given.length === actual.length && timingSafeEqual(given, actual);
}
