import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  type Answer,
  type BatchFile,
  CSV_HEADER,
  MAX_FILE_BYTES,
  alertOf,
  checkCapacity,
  checkFile,
  countAnswer,
  detectImageKind,
  evaluate,
  formatOkRate,
  okRate10,
  pickNext,
  reasonLength,
  reportRow,
  retryAfterSeconds,
  shouldRetry,
  validateBatch,
  validateOverride,
} from "../lib/rules";
import { apiDenied, canOpenPage, canSeeItem, visibleUnits, type SessionUser } from "../lib/access";
import { buildReport, bangkokToday, csvFilename, isReportDate, reportCsv, resolveReportDate } from "../lib/report";
import {
  SESSION_COOKIE,
  TEST_PASSWORD,
  createSessionToken,
  hashPassword,
  parseCookies,
  readSessionToken,
  userFromCookieHeader,
  verifyPassword,
} from "../lib/auth";

function fromName(name: string): Answer {
  const m = /^c(\d+)_b(\d+)_t(\d+)/.exec(name);
  return m ? { car: +m[1], bus: +m[2], truck: +m[3] } : { car: 5, bus: 0, truck: 0 };
}

const evalName = (name: string, w = 640, h = 640) => evaluate(fromName(name), w, h);

const JPEG = Uint8Array.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46]);
const PNG = Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00]);
const GIF = new TextEncoder().encode("GIF89a....");
const TEXT = new TextEncoder().encode("this is not an image");

const jpg = (name: string, size = 20_000): BatchFile => ({ name, size, bytes: JPEG });
const png = (name: string, size: number): BatchFile => ({ name, size, bytes: PNG });
const many = (n: number, prefix = "c5_b0_t0_") =>
  Array.from({ length: n }, (_, i) => jpg(`${prefix}${String(i + 1).padStart(2, "0")}.jpg`));

beforeEach(() => vi.stubEnv("BUG_MODE", "0"));
afterEach(() => vi.unstubAllEnvs());

// ---------------------------------------------------------------------------
describe("R1–R4 · G7 (TEST-DATA §2)", () => {
  it.each([
    ["TC-R1-1", "c15_b0_t0.jpg", 640, 640, "OK"],
    ["TC-R1-2", "c16_b0_t0.jpg", 640, 640, "WARN"],
    ["TC-R1-3", "c17_b0_t0.jpg", 640, 640, "WARN"],
    ["TC-R1-4", "c30_b0_t0.jpg", 640, 640, "WARN"],
    ["TC-R1-5", "c31_b0_t0.jpg", 640, 640, "ALERT"],
    ["TC-R1-6", "c32_b0_t0.jpg", 640, 640, "ALERT"],
    ["TC-R2-1", "c7_b3_t0.jpg", 640, 640, "OK"],
    ["TC-R2-2", "c6_b4_t0.jpg", 640, 640, "OK"],
    ["TC-R2-3", "c5_b5_t0.jpg", 640, 640, "WARN"],
    ["TC-R2-4", "c0_b0_t0.jpg", 640, 640, "OK"],
    ["TC-R3-1", "c9_b0_t7.jpg", 640, 640, "WARN"],
    ["TC-R3-2", "c8_b0_t8.jpg", 640, 640, "ALERT"],
    ["TC-R3-3", "c7_b0_t9.jpg", 640, 640, "ALERT"],
    ["TC-R4-1", "c5_b0_t0_h319.jpg", 640, 319, "INVALID"],
    ["TC-R4-2", "c5_b0_t0_h320.jpg", 640, 320, "OK"],
    ["TC-R4-3", "c5_b0_t0_h321.jpg", 640, 321, "OK"],
    ["TC-R4-4", "c5_b0_t0_w319.jpg", 319, 640, "INVALID"],
    ["TC-PRI-1", "c2_b0_t8_h319.jpg", 640, 319, "INVALID"],
    ["TC-G7-2", "c9_b0_t7.jpg", 640, 640, "WARN"],
    ["TC-MOCK-1", "photo.jpg", 640, 640, "OK"],
    ["TC-G8 row", "c16_b0_t0_w.jpg", 640, 640, "WARN"],
  ])("%s %s %ix%i → %s", (_tc, name, w, h, expected) => {
    expect(evalName(name, w, h)).toBe(expected);
  });

  it("R2 uses H*100 > 40*T only when T ≥ 1", () => {
    expect(evaluate({ car: 0, bus: 1, truck: 0 }, 640, 640)).toBe("WARN"); // T=1 H=1 → 100%
    expect(evaluate({ car: 3, bus: 2, truck: 0 }, 640, 640)).toBe("OK"); // 40% exactly
    expect(evaluate({ car: 2, bus: 1, truck: 1 }, 640, 640)).toBe("WARN"); // 50%
  });

  it("G7 takes the most severe status", () => {
    expect(evaluate({ car: 0, bus: 31, truck: 0 }, 640, 640)).toBe("ALERT"); // R1 alert + R2 warn
    expect(evaluate({ car: 0, bus: 20, truck: 0 }, 640, 640)).toBe("WARN"); // R1 warn + R2 warn
    expect(evaluate({ car: 0, bus: 0, truck: 8 }, 640, 640)).toBe("ALERT"); // R2 + R3
    expect(evaluate({ car: 40, bus: 0, truck: 9 }, 319, 319)).toBe("INVALID");
  });
});

describe("answer from raw (conf ≥ conf_threshold)", () => {
  it("counts per class with integer comparison at 4 decimals", () => {
    const raw = {
      conf_threshold: 0.25,
      imgsz: 640,
      boxes: [
        { cls: "car", conf: 0.9134 },
        { cls: "car", conf: 0.25 },
        { cls: "car", conf: 0.2499 },
        { cls: "bus", conf: 0.3 },
        { cls: "truck", conf: 0.221 },
        { cls: "truck", conf: 0.7 },
        { cls: "person", conf: 0.99 },
      ],
    };
    expect(countAnswer(raw)).toEqual({ car: 2, bus: 1, truck: 1 });
  });

  it("is not fooled by float representation", () => {
    const raw = { conf_threshold: 0.1 + 0.2, boxes: [{ cls: "car", conf: 0.3 }] };
    expect(countAnswer(raw)).toEqual({ car: 1, bus: 0, truck: 0 });
  });

  it("empty boxes → zero answer", () => {
    expect(countAnswer({ conf_threshold: 0.5, boxes: [] })).toEqual({ car: 0, bus: 0, truck: 0 });
  });
});

// ---------------------------------------------------------------------------
describe("G1 · batch size", () => {
  it("TC-G1-1 0 files → reject", () => expect(validateBatch([], false).ok).toBe(false));
  it("TC-G1-2 29 files → accept", () => expect(validateBatch(many(29), false).ok).toBe(true));
  it("TC-G1-3 30 files → accept", () => expect(validateBatch(many(30), false).ok).toBe(true));
  it("TC-G1-4 31 files → reject", () => {
    const r = validateBatch(many(31), false);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.httpStatus).toBe(400);
  });
});

describe("G2 · file size and type", () => {
  it("limit is 5 × 1024 × 1024 = 5,242,880", () => expect(MAX_FILE_BYTES).toBe(5_242_880));
  it("TC-G2-1 PNG 5,242,879 → accept", () => expect(validateBatch([png("s5242879.png", 5_242_879)], false).ok).toBe(true));
  it("TC-G2-2 PNG 5,242,880 → accept", () => expect(validateBatch([png("s5242880.png", 5_242_880)], false).ok).toBe(true));
  it("TC-G2-3 PNG 5,242,881 + jpg → reject whole batch", () => {
    expect(validateBatch([png("s5242881.png", 5_242_881), jpg("c5_b0_t0_01.jpg")], false).ok).toBe(false);
  });
  it("TC-G2-4 text named .jpg + jpg → reject whole batch", () => {
    const fake: BatchFile = { name: "c5_b0_t0_fake.jpg", size: TEXT.length, bytes: TEXT };
    expect(validateBatch([fake, jpg("c5_b0_t0_02.jpg")], false).ok).toBe(false);
  });
  it("TC-G2-5 GIF → reject", () => {
    expect(validateBatch([{ name: "c5_b0_t0.gif", size: GIF.length, bytes: GIF }], false).ok).toBe(false);
  });
  it("magic bytes decide the type", () => {
    expect(detectImageKind(JPEG)).toBe("jpeg");
    expect(detectImageKind(PNG)).toBe("png");
    expect(detectImageKind(GIF)).toBeNull();
    expect(detectImageKind(new Uint8Array([0xff, 0xd8]))).toBeNull();
    expect(checkFile({ name: "x.png", size: 10, bytes: Uint8Array.from([0x89, 0x50, 0x4e, 0x47]) }).ok).toBe(false);
  });
});

describe("G3 · urgent batch ≤ 5", () => {
  it("TC-G3-1 urgent 4 → accept", () => expect(validateBatch(many(4, "c5_b0_t0_u"), true).ok).toBe(true));
  it("TC-G3-2 urgent 5 → accept", () => expect(validateBatch(many(5, "c5_b0_t0_u"), true).ok).toBe(true));
  it("TC-G3-3 urgent 6 → reject", () => expect(validateBatch(many(6, "c5_b0_t0_u"), true).ok).toBe(false));
  it("TC-G3-4 6 files not urgent → accept", () => expect(validateBatch(many(6, "c5_b0_t0_u"), false).ok).toBe(true));
});

describe("G4 · pick order 4 : 1", () => {
  function simulate(normal: string[], urgent: string[]): string[] {
    const n = [...normal];
    const u = [...urgent];
    const out: string[] = [];
    let consecutiveUrgent = 0;
    for (;;) {
      const d = pickNext({ hasUrgent: u.length > 0, hasNormal: n.length > 0, consecutiveUrgent });
      if (d.pick === null) break;
      out.push((d.pick === "urgent" ? u : n).shift()!);
      consecutiveUrgent = d.consecutiveUrgent;
    }
    return out;
  }
  const N = Array.from({ length: 10 }, (_, i) => `n${String(i + 1).padStart(2, "0")}`);
  const U = Array.from({ length: 10 }, (_, i) => `u${String(i + 1).padStart(2, "0")}`);

  it("TC-G4-1 order of seq 1–20", () => {
    expect(simulate(N, U).join(" ")).toBe(
      "u01 u02 u03 u04 n01 u05 u06 u07 u08 n02 u09 u10 n03 n04 n05 n06 n07 n08 n09 n10",
    );
  });
  it("TC-G4-2 after 3 urgent, urgent is allowed", () => {
    expect(pickNext({ hasUrgent: true, hasNormal: true, consecutiveUrgent: 3 }).pick).toBe("urgent");
  });
  it("TC-G4-3 after 4 urgent, normal must follow", () => {
    expect(pickNext({ hasUrgent: true, hasNormal: true, consecutiveUrgent: 4 })).toEqual({ pick: "normal", consecutiveUrgent: 0 });
  });
  it("TC-G4-4 no normal waiting → urgent without limit", () => {
    expect(simulate([], U)).toEqual(U);
    expect(pickNext({ hasUrgent: true, hasNormal: false, consecutiveUrgent: 9 }).pick).toBe("urgent");
  });
  it("never 5 urgent in a row while normal waits", () => {
    const seq = simulate(N, U);
    let run = 0;
    for (const id of seq.slice(0, seq.lastIndexOf("n10"))) {
      run = id.startsWith("u") ? run + 1 : 0;
      expect(run).toBeLessThanOrEqual(4);
    }
  });
  it("nothing queued → no pick", () => {
    expect(pickNext({ hasUrgent: false, hasNormal: false, consecutiveUrgent: 2 })).toEqual({ pick: null, consecutiveUrgent: 2 });
  });
});

describe("G5 · at most 3 sends", () => {
  it("TC-G5-1 fail2: 500, 500, 200 → 3 attempts", () => {
    const replies = [500, 500, 200];
    let attempts = 0;
    for (const s of replies) {
      attempts += 1;
      if (!shouldRetry(attempts, s)) break;
    }
    expect(attempts).toBe(3);
  });
  it("TC-G5-2 poison: 3 failures then stop (no 4th)", () => {
    expect(shouldRetry(1, 500)).toBe(true);
    expect(shouldRetry(2, 0)).toBe(true);
    expect(shouldRetry(3, 500)).toBe(false);
  });
  it("TC-G5-3 success first time → 1 attempt", () => expect(shouldRetry(1, 200)).toBe(false));
});

describe("G6 · cap 200 and Retry-After", () => {
  it("TC-G6-1 P+n = 199 → accept", () => expect(checkCapacity(180, 19, false).ok).toBe(true));
  it("TC-G6-2 P+n = 200 → accept", () => expect(checkCapacity(199, 1, false).ok).toBe(true));
  it("TC-G6-3 P+n = 201 → 429 Retry-After 60", () => {
    expect(checkCapacity(200, 1, false)).toMatchObject({ ok: false, httpStatus: 429, retryAfter: 60 });
  });
  it("TC-G6-4 P+n = 209 → 429 Retry-After 120", () => {
    expect(checkCapacity(200, 9, false)).toMatchObject({ ok: false, httpStatus: 429, retryAfter: 120 });
  });
  it("TC-G6-5 urgent batch with P = 200 → accept", () => expect(checkCapacity(200, 5, true).ok).toBe(true));
  it("formula max(60, ceil((P+n-200)/8)*60)", () => {
    expect(retryAfterSeconds(200, 8)).toBe(60);
    expect(retryAfterSeconds(200, 16)).toBe(120);
    expect(retryAfterSeconds(200, 17)).toBe(180);
    expect(retryAfterSeconds(195, 30)).toBe(240);
  });
});

describe("G8 · override reason ≥ 10 code points after trim", () => {
  it.each([
    ["TC-G8-1", "wrong cnt", 9, false],
    ["TC-G8-2", "wrong cnt!", 10, true],
    ["TC-G8-3", "wrong count", 11, true],
    ["TC-G8-4", "   wrong cnt   ", 9, false],
    ["TC-G8-5", "นับรถผิดหนึ่งคัน", 16, true],
  ])("%s %j → %i chars", (_tc, reason, len, ok) => {
    expect(reasonLength(reason)).toBe(len);
    expect(validateOverride("WARN", "OK", reason).ok).toBe(ok);
  });
  it("counts code points, not UTF-16 units", () => {
    expect(reasonLength("😀😀😀😀😀😀😀😀😀")).toBe(9);
    expect(validateOverride("WARN", "OK", "😀😀😀😀😀😀😀😀😀").ok).toBe(false);
  });
  it("returns the trimmed reason", () => {
    expect(validateOverride("WARN", "OK", "  wrong cnt!  ")).toEqual({ ok: true, reason: "wrong cnt!", newStatus: "OK" });
  });
  it("new status must be OK WARN ALERT INVALID", () => {
    expect(validateOverride("WARN", "ERROR", "wrong count").ok).toBe(false);
    expect(validateOverride("WARN", "QUEUED", "wrong count").ok).toBe(false);
    for (const s of ["OK", "WARN", "ALERT", "INVALID"]) expect(validateOverride("ALERT", s, "wrong count").ok).toBe(true);
  });
  it("ERROR / QUEUED / PROCESSING items cannot be overridden", () => {
    for (const s of ["ERROR", "QUEUED", "PROCESSING"]) expect(validateOverride(s, "OK", "wrong count").ok).toBe(false);
  });
  it("non-string reason → reject", () => expect(validateOverride("WARN", "OK", undefined).ok).toBe(false));
});

describe("G9 · G10 · ok rate with integers", () => {
  it.each([
    ["BR-G9 round down", 2, 1, 0, "66.7", "red"],
    ["BR-G9 half up", 1, 15, 0, "6.3", "red"],
    ["TC-G9-1 exact (INVALID excluded)", 7, 2, 1, "70.0", "none"],
    ["TC-G10-1 51/73", 51, 22, 0, "69.9", "red"],
    ["TC-G10-2 7/10", 7, 3, 0, "70.0", "none"],
    ["TC-G10-3 47/67", 47, 20, 0, "70.1", "none"],
    ["TC-G9-4 6/10 after override", 6, 4, 0, "60.0", "red"],
    ["all OK", 3, 0, 0, "100.0", "none"],
    ["no OK", 0, 2, 1, "0.0", "red"],
  ])("%s → %s %s", (_c, ok, warn, alert, rate, color) => {
    const r10 = okRate10(ok, warn, alert);
    expect(formatOkRate(r10)).toBe(rate);
    expect(alertOf(r10)).toBe(color);
  });
  it("TC-G9-2 D = 0 → NA · none", () => {
    expect(okRate10(0, 0, 0)).toBeNull();
    expect(formatOkRate(null)).toBe("NA");
    expect(alertOf(null)).toBe("none");
  });
  it("TC-G9-1 total counts every final status", () => {
    const r = reportRow({ unit: "U1", ok: 7, warn: 2, alert: 1, invalid: 5, error: 0 });
    expect(r.total).toBe(15);
    expect(r.okRate).toBe("70.0");
  });
});

describe("G11 · CSV and report", () => {
  it("TC-G11-1 header and U1 row of TC-G9-1", () => {
    const rows = buildReport([{ unit: "U1", ok: 7, warn: 2, alert: 1, invalid: 5, error: 0 }]);
    const lines = reportCsv("2026-12-18", rows).trimEnd().split("\n");
    expect(lines[0]).toBe("date,unit,total,ok,warn,alert,invalid,error,ok_rate");
    expect(lines[0]).toBe(CSV_HEADER);
    expect(lines[1]).toBe("2026-12-18,U1,15,7,2,1,5,0,70.0");
    expect(lines[2]).toBe("2026-12-18,U2,0,0,0,0,0,0,NA");
    expect(lines).toHaveLength(3);
  });
  it("TC-G9-2 row from DB strings → NA, total 4", () => {
    const [u1] = buildReport([{ unit: "U1", ok: "0", warn: "0", alert: "0", invalid: "3", error: "1" }]);
    expect(u1).toMatchObject({ total: 4, okRate: "NA", alertColor: "none" });
  });
  it("unknown units are ignored, order is U1 then U2", () => {
    const rows = buildReport([{ unit: "U2", ok: 1 }, { unit: "X9", ok: 5 }]);
    expect(rows.map((r) => r.unit)).toEqual(["U1", "U2"]);
    expect(rows[1].okRate).toBe("100.0");
  });
  it("report date defaults to today in Asia/Bangkok", () => {
    expect(bangkokToday(new Date("2026-12-18T17:30:00Z"))).toBe("2026-12-19");
    expect(bangkokToday(new Date("2026-12-18T16:59:59Z"))).toBe("2026-12-18");
    expect(resolveReportDate("2026-02-30", new Date("2026-12-18T00:00:00Z"))).toBe("2026-12-18");
    expect(resolveReportDate("2026-12-01")).toBe("2026-12-01");
    expect(isReportDate("2026-1-01")).toBe(false);
    expect(csvFilename("2026-12-18")).toBe("report-2026-12-18.csv");
  });
});

describe("G12 · RBAC", () => {
  const staff1: SessionUser = { id: 1, username: "staff1", role: "submitter", unit: "U1" };
  const staff2: SessionUser = { id: 2, username: "staff2", role: "submitter", unit: "U2" };
  const reviewer1: SessionUser = { id: 3, username: "reviewer1", role: "reviewer", unit: null };
  const admin1: SessionUser = { id: 4, username: "admin1", role: "admin", unit: null };

  it.each([
    [staff1, { "/submit": true, "/results": true, "/report": false, "/telemetry": false }],
    [reviewer1, { "/submit": false, "/results": true, "/report": true, "/telemetry": false }],
    [admin1, { "/submit": false, "/results": false, "/report": false, "/telemetry": true }],
  ])("page matrix for %o", (user, expected) => {
    for (const [path, allowed] of Object.entries(expected)) expect(canOpenPage(user, path)).toBe(allowed);
  });

  it("not logged in → only public pages", () => {
    expect(canOpenPage(null, "/submit")).toBe(false);
    expect(canOpenPage(null, "/login")).toBe(true);
    expect(apiDenied(null, "submit")).toBe(401);
  });
  it("TC-G12-1 staff2 does not see U1", () => {
    expect(visibleUnits(staff2)).toEqual(["U2"]);
    expect(canSeeItem(staff2, "U1")).toBe(false);
    expect(canSeeItem(staff1, "U1")).toBe(true);
  });
  it("TC-G12-2 admin1 cannot submit", () => {
    expect(canOpenPage(admin1, "/submit")).toBe(false);
    expect(apiDenied(admin1, "submit")).toBe(403);
  });
  it("TC-G12-3 admin1 cannot override · TC-G8-6 staff1 cannot override", () => {
    expect(apiDenied(admin1, "override")).toBe(403);
    expect(apiDenied(staff1, "override")).toBe(403);
    expect(apiDenied(reviewer1, "override")).toBeNull();
  });
  it("TC-G12-4 staff1 cannot open /telemetry", () => {
    expect(canOpenPage(staff1, "/telemetry")).toBe(false);
    expect(apiDenied(staff1, "telemetry")).toBe(403);
  });
  it("TC-G12-5 reviewer1 sees U1 and U2", () => {
    expect(visibleUnits(reviewer1)).toBeNull();
    expect(canSeeItem(reviewer1, "U1")).toBe(true);
    expect(canSeeItem(reviewer1, "U2")).toBe(true);
  });
  it("admin1 sees no results rows", () => expect(visibleUnits(admin1)).toEqual([]));
});

describe("session cookie", () => {
  const user: SessionUser = { id: 3, username: "reviewer1", role: "reviewer", unit: null };
  const secret = Buffer.alloc(32, 7);
  it("round-trips and rejects tampering / expiry / wrong secret", () => {
    const now = Date.UTC(2026, 11, 18);
    const token = createSessionToken(user, now, secret);
    expect(readSessionToken(token, now, secret)).toEqual(user);
    expect(readSessionToken(token + "x", now, secret)).toBeNull();
    expect(readSessionToken(token, now + 13 * 3600_000, secret)).toBeNull();
    expect(readSessionToken(token, now, Buffer.alloc(32, 8))).toBeNull();
    expect(readSessionToken("", now, secret)).toBeNull();
  });
  it("reads the cookie header", () => {
    const token = createSessionToken(user);
    expect(userFromCookieHeader(`a=b; ${SESSION_COOKIE}=${token}`)).toEqual(user);
    expect(userFromCookieHeader("a=b")).toBeNull();
  });
  it("malformed percent-encoding gives null instead of throwing", () => {
    expect(() => userFromCookieHeader(`${SESSION_COOKIE}=%`)).not.toThrow();
    expect(userFromCookieHeader(`${SESSION_COOKIE}=%`)).toBeNull();
    expect(userFromCookieHeader(`${SESSION_COOKIE}=%E0%A4%A`)).toBeNull();
    expect(userFromCookieHeader(`other=%; ${SESSION_COOKIE}=${createSessionToken(user)}`)).toEqual(user);
    expect(parseCookies("a=%; b=%41")).toEqual({ a: "%", b: "A" });
  });
});

describe("password (bcrypt, no npm dependency)", () => {
  it("matches the Openwall crypt_blowfish vector", async () => {
    expect(await verifyPassword("U*U", "$2a$05$CCCCCCCCCCCCCCCCCCCCC.E5YPO9kmyuRGyh0XouQYb4YMJKvyOeW")).toBe(true);
    expect(await verifyPassword("U*U*", "$2a$05$CCCCCCCCCCCCCCCCCCCCC.E5YPO9kmyuRGyh0XouQYb4YMJKvyOeW")).toBe(false);
  });
  it("accepts Hw-test-pass for the seeded staff1 / admin1 hashes and rejects wrong passwords", async () => {
    const staff1 = "$2a$11$vdxljVnRtWyodXrSSVscxuOXMS9bELpBZ8aIbkEtdzF4ADxuRASKa";
    const admin1 = "$2a$11$6rccomVscdHC6g9hPNy1IuTxTeFUQFgbUYZQa1WQouGwNglShHulG";
    expect(await verifyPassword(TEST_PASSWORD, staff1)).toBe(true);
    expect(await verifyPassword(TEST_PASSWORD, admin1)).toBe(true);
    expect(await verifyPassword("hw-test-pass", staff1)).toBe(false);
    expect(await verifyPassword("", staff1)).toBe(false);
    expect(await verifyPassword(TEST_PASSWORD, null)).toBe(false);
    expect(await verifyPassword(TEST_PASSWORD, "plain-text")).toBe(false);
  });
  it("hashPassword round-trips (UTF-8, 72-byte limit)", async () => {
    const thai = await hashPassword("รหัสผ่านไทย", 4);
    expect(thai).toMatch(/^\$2b\$04\$[./A-Za-z0-9]{53}$/);
    expect(await verifyPassword("รหัสผ่านไทย", thai)).toBe(true);
    expect(await verifyPassword("รหัสผ่านไท", thai)).toBe(false);
    const long = await hashPassword("x".repeat(80), 4);
    expect(await verifyPassword("x".repeat(72) + "ignored", long)).toBe(true);
    expect(await verifyPassword("x".repeat(71), long)).toBe(false);
  });
});

// ---------------------------------------------------------------------------
describe("BUG_MODE=1 (BUGS-SECRET.md)", () => {
  beforeEach(() => vi.stubEnv("BUG_MODE", "1"));

  it("BUG-1 R1: c16_b0_t0 → OK, neighbours unchanged", () => {
    expect(evalName("c15_b0_t0.jpg")).toBe("OK");
    expect(evalName("c16_b0_t0.jpg")).toBe("OK");
    expect(evalName("c17_b0_t0.jpg")).toBe("WARN");
    expect(evalName("c30_b0_t0.jpg")).toBe("WARN");
    expect(evalName("c31_b0_t0.jpg")).toBe("ALERT");
  });
  it("BUG-2 R3: c8_b0_t8 → WARN, neighbours unchanged", () => {
    expect(evalName("c9_b0_t7.jpg")).toBe("WARN");
    expect(evalName("c8_b0_t8.jpg")).toBe("WARN");
    expect(evalName("c7_b0_t9.jpg")).toBe("ALERT");
  });
  it("BUG-3 G3: urgent 6 accepted, 7 rejected", () => {
    expect(validateBatch(many(5, "c5_b0_t0_u"), true).ok).toBe(true);
    expect(validateBatch(many(6, "c5_b0_t0_u"), true).ok).toBe(true);
    expect(validateBatch(many(7, "c5_b0_t0_u"), true).ok).toBe(false);
  });
  it("all other rules behave as BUG_MODE=0", () => {
    expect(evalName("c6_b4_t0.jpg")).toBe("OK");
    expect(evalName("c5_b5_t0.jpg")).toBe("WARN");
    expect(evalName("c5_b0_t0_h319.jpg", 640, 319)).toBe("INVALID");
    expect(evalName("c5_b0_t0_h320.jpg", 640, 320)).toBe("OK");
    expect(evalName("c2_b0_t8_h319.jpg", 640, 319)).toBe("INVALID");
    expect(validateBatch(many(30), false).ok).toBe(true);
    expect(validateBatch(many(31), false).ok).toBe(false);
    expect(validateBatch([png("big.png", 5_242_881)], false).ok).toBe(false);
    expect(checkCapacity(200, 1, false)).toMatchObject({ httpStatus: 429, retryAfter: 60 });
    expect(pickNext({ hasUrgent: true, hasNormal: true, consecutiveUrgent: 4 }).pick).toBe("normal");
    expect(shouldRetry(3, 500)).toBe(false);
    expect(validateOverride("WARN", "OK", "wrong cnt").ok).toBe(false);
    expect(formatOkRate(okRate10(51, 22, 0))).toBe("69.9");
  });
});
