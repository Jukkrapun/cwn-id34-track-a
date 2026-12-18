// TEST-PLAN §4.3 · G4 order · G5 retries
import {
  test, expect, reset, setPaused, submit, waitFinal, openResults, names, short, byItem,
  logLineCount, logLinesSince, dc, dcTry, sleep, apiItems, showResult, Row,
} from '../helpers';

const N = (a: number, b: number): string[] => names('c5_b0_t0_n', a, b, 2);
const U = (a: number, b: number): string[] => names('c5_b0_t0_u', a, b, 2);
const IDLE_MS = 8_000;

function bySeq(rows: Row[]): string[] {
  return [...rows].sort((a, b) => Number(a.seq) - Number(b.seq)).map((r) => short(r.item));
}

test.describe('G4 · G5 dispatcher', () => {
  test.beforeEach(async () => {
    await reset();
  });

  test('TC-G4-1 ลำดับ 4:1 ปกติ 10 + ด่วน 5+5 (V9) · ลำดับแสดงตามเวลารับ', async ({ as }) => {
    await setPaused(true);
    const s = await as('staff1');
    expect((await submit(s.page, N(1, 10))).status).toBeLessThan(300);
    expect((await submit(s.page, U(1, 5), { urgent: true })).status).toBeLessThan(300);
    expect((await submit(s.page, U(6, 10), { urgent: true })).status).toBeLessThan(300);
    const queued = await openResults(s.page);
    expect(queued.length).toBe(20);
    expect(queued.every((r) => r.status === 'QUEUED' && r.seq === '' && r.attempts === '0')).toBe(true);
    await showResult(s.page, 'TC-G4-1 dispatcher paused', ['20 rows QUEUED · data-seq="" · data-attempts=0'], 1200);
    await setPaused(false);
    const rows = await waitFinal(s.page, 20);
    const order = bySeq(rows);
    expect(order).toEqual(['u01', 'u02', 'u03', 'u04', 'n01', 'u05', 'u06', 'u07', 'u08', 'n02', 'u09', 'u10',
      'n03', 'n04', 'n05', 'n06', 'n07', 'n08', 'n09', 'n10']);
    const display = rows.map((r) => short(r.item));
    expect(display).toEqual([...N(1, 10), ...U(1, 10)].map(short).reverse());
    await showResult(s.page, 'TC-G4-1 PASS', [
      `by data-seq: ${order.join(' ')}`,
      `display top→bottom: ${display.join(' ')}`,
    ]);
  });

  test('TC-G4-2 ด่วนติดกัน 3→ด่วน · 4→ปกติ · ปกติหมด→ด่วนต่อได้', async ({ as }) => {
    await setPaused(true);
    const s = await as('staff1');
    expect((await submit(s.page, N(1, 1))).status).toBeLessThan(300);
    expect((await submit(s.page, U(1, 5), { urgent: true })).status).toBeLessThan(300);
    expect((await submit(s.page, U(6, 10), { urgent: true })).status).toBeLessThan(300);
    await setPaused(false);
    const order = bySeq(await waitFinal(s.page, 11));
    expect(order).toEqual(['u01', 'u02', 'u03', 'u04', 'n01', 'u05', 'u06', 'u07', 'u08', 'u09', 'u10']);
    await showResult(s.page, 'TC-G4-2 PASS', [`by data-seq: ${order.join(' ')}`, 'seq4=urgent after 3 · seq5=normal after 4 · then 6 urgent in a row']);
  });

  test('TC-G4-3 ไม่มีปกติรอ ด่วนติดกันไม่จำกัด', async ({ as }) => {
    await setPaused(true);
    const s = await as('staff1');
    expect((await submit(s.page, U(1, 5), { urgent: true })).status).toBeLessThan(300);
    expect((await submit(s.page, U(6, 10), { urgent: true })).status).toBeLessThan(300);
    await setPaused(false);
    const rows = await waitFinal(s.page, 10);
    const order = bySeq(rows);
    expect(order).toEqual(U(1, 10).map(short));
    expect(rows.every((r) => r.urgent === 'true')).toBe(true);
    await showResult(s.page, 'TC-G4-3 PASS', [`by data-seq: ${order.join(' ')}`]);
  });

  test('TC-G5-1 fail2 สำเร็จครั้งที่ 3', async ({ as }) => {
    const before = logLineCount();
    const s = await as('staff1');
    expect((await submit(s.page, ['c5_b0_t0_fail2.jpg', 'c5_b0_t0_01.jpg'])).status).toBeLessThan(300);
    const rows = await waitFinal(s.page, 2);
    const f = byItem(rows, 'c5_b0_t0_fail2.jpg');
    const o = byItem(rows, 'c5_b0_t0_01.jpg');
    expect([f.status, f.attempts, f.originalStatus]).toEqual(['OK', '3', 'OK']);
    expect([o.status, o.attempts]).toEqual(['OK', '1']);
    await sleep(500);
    const st = logLinesSince(before).map((l) => l.status).sort();
    expect(st).toEqual(['200', '200', '500', '500']);
    await showResult(s.page, 'TC-G5-1 PASS', [
      `fail2: ${f.status} attempts=${f.attempts} · _01: ${o.status} attempts=${o.attempts}`,
      `new nginx lines: ${st.join(',')}`,
    ]);
  });

  test('TC-G5-2 poison ล้มเหลว 3 ครั้ง → ERROR ไม่มีครั้งที่ 4 · ส่งใหม่ได้', async ({ as }) => {
    const before = logLineCount();
    const s = await as('staff1');
    expect((await submit(s.page, ['c5_b0_t0_poison.jpg', 'c5_b0_t0_02.jpg'])).status).toBeLessThan(300);
    const rows = await waitFinal(s.page, 2);
    const p = byItem(rows, 'c5_b0_t0_poison.jpg');
    expect([p.status, p.attempts]).toEqual(['ERROR', '3']);
    expect([byItem(rows, 'c5_b0_t0_02.jpg').status, byItem(rows, 'c5_b0_t0_02.jpg').attempts]).toEqual(['OK', '1']);
    await sleep(500);
    const n500a = logLinesSince(before).filter((l) => l.status === '500').length;
    expect(n500a).toBe(3);
    await sleep(5000);
    const n500b = logLinesSince(before).filter((l) => l.status === '500').length;
    expect(n500b).toBe(3);
    const again = await submit(s.page, ['c5_b0_t0_poison.jpg']);
    expect(again.status, again.body).toBeLessThan(300);
    const rows2 = await waitFinal(s.page, 3);
    expect(rows2.length).toBe(3);
    const poisons = rows2.filter((r) => r.item === 'c5_b0_t0_poison.jpg');
    expect(poisons.map((r) => `${r.status}/${r.attempts}`)).toEqual(['ERROR/3', 'ERROR/3']);
    await showResult(s.page, 'TC-G5-2 PASS', [
      `poison: ERROR attempts=3 · nginx 500 lines=${n500a} (after +5 s: ${n500b})`,
      `resubmit poison: HTTP ${again.status} → new row ERROR attempts=3 (rows=${rows2.length})`,
    ]);
  });

  test('TC-G5-3 ไม่ได้คำตอบภายใน 60 วินาที (ใต้เส้น · เกินเส้น)', async ({ as }) => {
    test.setTimeout(480_000);
    const s = await as('staff1');
    const lines: string[] = [];
    // Idle > mock keep-alive (5 s) first: a pooled NGINX→mock connection that expires while the
    // mock is frozen is closed on unpause and NGINX answers 502 (seen in D4 run 1, script issue).
    await sleep(IDLE_MS);
    try {
      dc(['pause', 'mock-ai-0', 'mock-ai-1']);
      expect((await submit(s.page, ['c5_b0_t0_t1.jpg'])).status).toBeLessThan(300);
      await sleep(10_000);
      const t1Mid = (await apiItems(s.page)).find((i) => i.item_name === 'c5_b0_t0_t1.jpg');
      expect([t1Mid?.status, t1Mid?.attempts]).toEqual(['PROCESSING', 1]);
      lines.push(`t1 after 10 s with mocks paused: ${t1Mid?.status} attempts=${t1Mid?.attempts}`);
      dc(['unpause', 'mock-ai-0', 'mock-ai-1']);
      const t1 = byItem(await waitFinal(s.page, 1, 30_000), 'c5_b0_t0_t1.jpg');
      expect([t1.status, t1.attempts]).toEqual(['OK', '1']);
      lines.push(`t1 after unpause: ${t1.status} attempts=${t1.attempts} (answer < 60 s is not a failure)`);
      await showResult(s.page, 'TC-G5-3 below 60 s', lines, 1000);

      await sleep(IDLE_MS);
      dc(['pause', 'mock-ai-0', 'mock-ai-1']);
      const t0 = Date.now();
      expect((await submit(s.page, ['c5_b0_t0_t2.jpg'])).status).toBeLessThan(300);
      await sleep(30_000);
      const t2Mid = (await apiItems(s.page)).find((i) => i.item_name === 'c5_b0_t0_t2.jpg');
      expect([t2Mid?.status, t2Mid?.attempts]).toEqual(['PROCESSING', 1]);
      lines.push(`t2 at 30 s: ${t2Mid?.status} attempts=${t2Mid?.attempts}`);
      const rows = await waitFinal(s.page, 2, 240_000);
      const t2 = byItem(rows, 'c5_b0_t0_t2.jpg');
      expect([t2.status, t2.attempts]).toEqual(['ERROR', '3']);
      lines.push(`t2 final after ${Math.round((Date.now() - t0) / 1000)} s: ${t2.status} attempts=${t2.attempts}`);
      dc(['unpause', 'mock-ai-0', 'mock-ai-1']);
      await sleep(20_000);
      const t2Late = byItem(await openResults(s.page), 'c5_b0_t0_t2.jpg');
      expect([t2Late.status, t2Late.attempts]).toEqual(['ERROR', '3']);
      lines.push(`t2 20 s after unpause: ${t2Late.status} attempts=${t2Late.attempts} (no 4th attempt)`);
      await showResult(s.page, 'TC-G5-3 PASS', lines);
    } finally {
      dcTry(['unpause', 'mock-ai-0', 'mock-ai-1']);
    }
  });
});
