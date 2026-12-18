// TEST-PLAN §4.8 · TC-FO-1 · stop mock-ai-1, work still succeeds, then recovery (V16)
import {
  test, expect, reset, submit, waitFinal, telemetry, byPort, names, dc, dcTry, sleep, showResult,
} from '../helpers';

test.describe('failover', () => {
  test.beforeEach(async () => {
    await reset();
  });

  test('TC-FO-1 หยุด mock-ai-1 แล้วงานยังสำเร็จ (V16) และกลับมาได้', async ({ as }) => {
    test.setTimeout(300_000);
    const lines: string[] = [];
    const s = await as('staff1');
    const ad = await as('admin1');
    try {
      dc(['stop', 'mock-ai-1']);
      await sleep(10_000);
      const r = await submit(s.page, names('c5_b0_t0_', 1, 20, 2));
      expect(r.status, r.body).toBeLessThan(300);
      const rows = await waitFinal(s.page, 20, 60_000);
      const errors = rows.filter((x) => x.status === 'ERROR').length;
      expect(errors).toBe(0);
      expect(rows.every((x) => x.status === 'OK')).toBe(true);
      lines.push(`mock-ai-1 stopped · 20 rows final · ERROR=${errors}`);
      const t = await telemetry(ad.page);
      const down = byPort(t.rows, '8201');
      const up = byPort(t.rows, '8101');
      lines.push(`telemetry: ${down.upstream} ${down.state} · ${up.upstream} ${up.state} count=${up.count}`);
      await showResult(ad.page, 'TC-FO-1 during failover', lines, 1200);
      expect(down.state).toBe('down');
      expect([up.state, up.count]).toEqual(['up', '20']);
    } finally {
      dcTry(['start', 'mock-ai-1']);
    }
    await expect.poll(() => dc(['ps', '--format', '{{.Service}} {{.State}}']).includes('mock-ai-1 running'), { timeout: 30_000 }).toBe(true);
    await sleep(12_000);
    const r2 = await submit(s.page, names('c5_b0_t0_', 21, 28, 2));
    expect(r2.status, r2.body).toBeLessThan(300);
    const rows2 = (await waitFinal(s.page, 28, 60_000)).filter((x) => Number(x.item.slice(9, 11)) >= 21);
    expect(rows2.length).toBe(8);
    expect(rows2.every((x) => x.status === 'OK')).toBe(true);
    const ups = rows2.map((x) => x.upstream);
    expect(ups.some((u) => /:8101$/.test(u))).toBe(true);
    expect(ups.some((u) => /:8201$/.test(u))).toBe(true);
    const t2 = await telemetry(ad.page);
    const b = byPort(t2.rows, '8201');
    const a = byPort(t2.rows, '8101');
    lines.push(`after restart: 8 rows OK via ${[...new Set(ups.map((u) => u.split(':').pop()))].join(' & ')}`);
    lines.push(`telemetry: ${a.upstream} ${a.state} · ${b.upstream} ${b.state} count=${b.count}`);
    await showResult(ad.page, 'TC-FO-1 PASS', lines);
    expect([a.state, b.state]).toEqual(['up', 'up']);
    expect(Number(b.count)).toBeGreaterThan(0);
  });
});
