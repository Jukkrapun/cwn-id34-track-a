// TEST-PLAN §4.4 · G6 capacity 200 / HTTP 429 + Retry-After
import { Page } from '@playwright/test';
import {
  test, expect, reset, setPaused, submit, waitFinal, apiItems, telemetry, names, dc, dcTry, sleep,
  showResult, highlight,
} from '../helpers';

const B30 = names('c5_b0_t0_', 1, 30, 2);
const N = (a: number, b: number): string[] => names('c5_b0_t0_n', a, b, 2);
const U = (a: number, b: number): string[] => names('c5_b0_t0_u', a, b, 2);

/** Submits `total` normal images as batches of 30 (remainder last) without waiting for processing. */
async function fillNormal(page: Page, total: number): Promise<void> {
  let left = total;
  while (left > 0) {
    const n = Math.min(30, left);
    const r = await submit(page, B30.slice(0, n));
    expect(r.status, `prep batch of ${n}: ${r.body}`).toBeLessThan(300);
    left -= n;
  }
}

test.describe('G6 capacity', () => {
  test.beforeEach(async () => {
    await reset();
  });

  test('TC-G6-1 P นับ QUEUED+PROCESSING ทุกหน่วยงาน · 199 รับ · 201 ปฏิเสธทั้งชุด · 200 รับ', async ({ as }) => {
    test.setTimeout(300_000);
    const lines: string[] = [];
    await setPaused(true);
    const prep = await as('staff1', { record: false });
    await fillNormal(prep.page, 199);
    const s1 = await as('staff1');
    const r199 = await s1.page.goto('/results');
    expect(r199?.status()).toBe(200);
    lines.push('staff1 (U1): 30×6 + 19 accepted → P=199');
    const rev = await as('reviewer1');
    const adm = await as('admin1');
    const s2 = await as('staff2');
    try {
      dc(['pause', 'mock-ai-0', 'mock-ai-1']);
      await setPaused(false);
      const t0 = Date.now();
      await expect
        .poll(async () => (await apiItems(rev.page)).filter((i) => i.status === 'PROCESSING').length, { timeout: 15_000 })
        .toBeGreaterThan(0);
      const items = await apiItems(rev.page);
      const processing = items.filter((i) => i.status === 'PROCESSING').length;
      expect(items.length).toBe(199);
      await rev.page.goto('/results');
      await highlight(rev.page, '[data-testid=result-row][data-status=PROCESSING]');
      await showResult(rev.page, 'reviewer1 /results', [`199 rows · PROCESSING=${processing} · QUEUED=${199 - processing}`], 1000);
      lines.push(`reviewer1: 199 rows, PROCESSING=${processing}`);
      const t199 = await telemetry(adm.page);
      expect(t199.pending).toBe('199');
      lines.push(`admin1 telemetry-pending=${t199.pending}`);
      await showResult(adm.page, 'admin1 /telemetry', [`telemetry-pending=${t199.pending}`], 800);

      const r201 = await submit(s2.page, N(1, 2));
      expect(r201.status, r201.body).toBe(429);
      expect(r201.retryAfter).toBe('60');
      expect(r201.error).not.toBe('');
      const u2 = (await apiItems(rev.page)).filter((i) => i.unit === 'U2');
      expect(u2.length).toBe(0);
      lines.push(`staff2 (U2) n=2 → P+n=201: HTTP ${r201.status} Retry-After=${r201.retryAfter} · U2 rows=0`);
      await showResult(s2.page, 'staff2 n=2', [`HTTP ${r201.status} Retry-After: ${r201.retryAfter}`], 800);

      const r200 = await submit(s2.page, N(3, 3));
      expect(r200.status, r200.body).toBeLessThan(300);
      lines.push(`staff2 n=1 → P+n=200: HTTP ${r200.status}`);
      const t200 = await telemetry(adm.page);
      expect(t200.pending).toBe('200');
      lines.push(`admin1 telemetry-pending=${t200.pending} (elapsed ${Math.round((Date.now() - t0) / 1000)} s with mocks paused)`);
      expect(Date.now() - t0, 'steps must finish before the 60 s dispatcher timeout').toBeLessThan(55_000);
      await showResult(adm.page, 'TC-G6-1 PASS', lines);
    } finally {
      dcTry(['unpause', 'mock-ai-0', 'mock-ai-1']);
      await sleep(12_000);
    }
  });

  test('TC-G6-2 P+n = 201 · 208 · 209 → 429 + Retry-After', async ({ as }) => {
    test.setTimeout(240_000);
    await setPaused(true);
    const prep = await as('staff1', { record: false });
    await fillNormal(prep.page, 200);
    const s = await as('staff1');
    const r201 = await submit(s.page, N(2, 2));
    expect(r201.status).toBe(429);
    expect(r201.retryAfter).toBe('60');
    expect(r201.error).toContain('60');
    const r208 = await submit(s.page, N(1, 8));
    expect(r208.status).toBe(429);
    expect(r208.retryAfter).toBe('60');
    const r209 = await submit(s.page, N(1, 9));
    expect(r209.status).toBe(429);
    expect(r209.retryAfter).toBe('120');
    const adm = await as('admin1');
    const t = await telemetry(adm.page);
    expect(t.pending).toBe('200');
    await showResult(adm.page, 'TC-G6-2 PASS', [
      `P=200 · n=1 (201): HTTP ${r201.status} Retry-After=${r201.retryAfter} submit-error="${r201.error}"`,
      `n=8 (208): HTTP ${r208.status} Retry-After=${r208.retryAfter}`,
      `n=9 (209): HTTP ${r209.status} Retry-After=${r209.retryAfter}`,
      `telemetry-pending=${t.pending} (nothing stored)`,
    ]);
  });

  test('TC-G6-3 ชุดด่วนยังรับเมื่อ P = 200', async ({ as }) => {
    test.setTimeout(240_000);
    await setPaused(true);
    const prep = await as('staff1', { record: false });
    await fillNormal(prep.page, 200);
    const s = await as('staff1');
    const ru = await submit(s.page, U(1, 5), { urgent: true });
    expect(ru.status, ru.body).toBeLessThan(300);
    const urgentRows = (await apiItems(s.page)).filter((i) => i.urgent);
    expect(urgentRows.length).toBe(5);
    const adm = await as('admin1');
    const t = await telemetry(adm.page);
    expect(t.pending).toBe('200');
    await showResult(adm.page, 'admin1 /telemetry', [`telemetry-pending=${t.pending} after urgent 5`], 800);
    await setPaused(false);
    const rows = await waitFinal(s.page, 205, 90_000);
    expect(rows.length).toBe(205);
    expect(rows.filter((r) => r.status === 'ERROR').length).toBe(0);
    expect(rows.filter((r) => r.urgent === 'true').length).toBe(5);
    await showResult(s.page, 'TC-G6-3 PASS', [
      `P=200 · urgent 5: HTTP ${ru.status} · data-urgent=true ×5`,
      `telemetry-pending stayed ${t.pending}`,
      'after resume: 205 rows final, ERROR=0',
    ]);
  });

  test('TC-G6-4 งานด่วนที่ค้างไม่ถูกนับใน P', async ({ as }) => {
    test.setTimeout(240_000);
    await setPaused(true);
    const s = await as('staff1');
    for (const part of [U(1, 5), U(6, 10), U(1, 5), U(6, 10)]) {
      const r = await submit(s.page, part, { urgent: true });
      expect(r.status, r.body).toBeLessThan(300);
    }
    const prep = await as('staff1', { record: false });
    await fillNormal(prep.page, 180);
    const r20 = await submit(s.page, B30.slice(0, 20));
    expect(r20.status, `urgent must not count in P: ${r20.body}`).toBeLessThan(300);
    const adm = await as('admin1');
    const t = await telemetry(adm.page);
    expect(t.pending).toBe('200');
    const r1 = await submit(s.page, N(1, 1));
    expect(r1.status).toBe(429);
    expect(r1.retryAfter).toBe('60');
    await showResult(s.page, 'TC-G6-4 PASS', [
      'urgent queued: 20 · normal queued: 180',
      `normal 20 (P+n=200, urgent not counted): HTTP ${r20.status}`,
      `telemetry-pending=${t.pending}`,
      `normal 1 more: HTTP ${r1.status} Retry-After=${r1.retryAfter}`,
    ]);
  });
});
