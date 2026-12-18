// TEST-PLAN §4.8 · health/build-stamp · NGINX key · load balancing
import { request as pwRequest } from '@playwright/test';
import {
  test, expect, reset, submit, waitFinal, telemetry, byPort, logLineCount, logLinesSince, dc, dcTry, sleep,
  showResult, showText, BASE, TAG,
} from '../helpers';
import { names } from '../helpers';

const STAMP = new RegExp(`^${TAG} · AI_MODE=mock · [0-9a-f]{7} · (\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(?:\\.\\d+)?Z)$`);

test.describe('system', () => {
  test.beforeEach(async () => {
    await reset();
  });

  test('TC-SYS-1 /api/health และ build-stamp', async ({ as }) => {
    const ctl = await pwRequest.newContext({ baseURL: BASE });
    const h = await ctl.get('/api/health');
    const hBody = await h.json();
    await ctl.dispose();
    expect(h.status()).toBe(200);
    expect(hBody).toEqual({ status: 'ok' });
    const views: [Parameters<typeof as>[0], string][] = [
      ['anon', '/login'], ['staff1', '/submit'], ['staff1', '/results'], ['reviewer1', '/report'], ['admin1', '/telemetry'],
    ];
    const stamps: string[] = [];
    let lastPage = null;
    for (const [role, path] of views) {
      const a = await as(role, { record: role === 'admin1' || role === 'anon' });
      await a.page.goto(path);
      stamps.push(`${path}: ${(await a.page.getByTestId('build-stamp').innerText()).trim()}`);
      if (role === 'admin1') lastPage = a.page;
    }
    await showResult(lastPage!, 'TC-SYS-1', [`/api/health ${h.status()} ${JSON.stringify(hBody)}`, ...stamps], 1500);
    for (const line of stamps) {
      const stamp = line.slice(line.indexOf(': ') + 2);
      const m = stamp.match(STAMP);
      expect(m, `build-stamp format on ${line}`).not.toBeNull();
      expect(Math.abs(Date.parse(m![1]) - Date.now())).toBeLessThanOrEqual(120_000);
    }
  });

  test('TC-SYS-2 NGINX ตรวจ API key · API ทดสอบต้องมี key', async ({ as }) => {
    const noKey = dcTry(['exec', '-T', 'web', 'wget', '-q', '-S', '-O-', '--post-data=', 'http://nginx:8080/v1/detect']);
    const badKey = dcTry(['exec', '-T', 'web', 'wget', '-q', '-S', '-O-', '--header=Authorization: Bearer wrong',
      '--post-data=', 'http://nginx:8080/v1/detect']);
    const first = (s: string): string => (s.match(/HTTP\/1\.1 \d{3}[^\r\n]*/) ?? ['(no status line)'])[0];
    const ctl = await pwRequest.newContext({ baseURL: BASE });
    const r1 = (await ctl.post('/api/test/reset')).status();
    const r2 = (await ctl.post('/api/test/dispatcher', { headers: { 'X-Test-Key': 'wrong' }, data: { paused: true } })).status();
    await ctl.dispose();
    const a = await as('anon');
    await showText(a.page, 'TC-SYS-2 NGINX API key + test API key', [
      '$ docker compose exec web wget -S --post-data= http://nginx:8080/v1/detect',
      `  ${first(noKey.out + noKey.err)}`,
      "$ ... --header='Authorization: Bearer wrong' ...",
      `  ${first(badKey.out + badKey.err)}`,
      `POST /api/test/reset (no X-Test-Key) -> ${r1}`,
      `POST /api/test/dispatcher (X-Test-Key: wrong) -> ${r2}`,
    ].join('\n'));
    expect(first(noKey.out + noKey.err)).toContain('401');
    expect(first(badKey.out + badKey.err)).toContain('401');
    expect([r1, r2]).toEqual([403, 403]);
  });

  test('TC-LB-1 ชุด 30 ภาพ กระจาย 2 upstream ภายใน 60 วินาที (V15)', async ({ as }) => {
    const before = logLineCount();
    const s = await as('staff1');
    const t0 = Date.now();
    const r = await submit(s.page, names('c5_b0_t0_', 1, 30, 2));
    expect(r.status, r.body).toBeLessThan(300);
    const rows = await waitFinal(s.page, 30, 60_000);
    const secs = (Date.now() - t0) / 1000;
    expect(secs).toBeLessThanOrEqual(60);
    expect(rows.every((x) => x.status === 'OK' && x.attempts === '1')).toBe(true);
    const ad = await as('admin1');
    const t = await telemetry(ad.page);
    expect(t.rows.length).toBe(2);
    const a = byPort(t.rows, '8101');
    const b = byPort(t.rows, '8201');
    expect(Number(a.count)).toBeGreaterThan(0);
    expect(Number(b.count)).toBeGreaterThan(0);
    expect(Number(a.count) + Number(b.count)).toBe(30);
    expect([a.state, b.state]).toEqual(['up', 'up']);
    expect(t.pending).toBe('0');
    await sleep(500);
    const log = logLinesSince(before);
    expect(log.length).toBe(30);
    expect(log.every((l) => l.status === '200' && l.fields.length === 9 && l.fields[8] === TAG)).toBe(true);
    expect(new Set(log.map((l) => l.requestId)).size).toBe(30);
    const byRid = new Map(log.map((l) => [l.requestId, l.upstream]));
    for (const row of rows) {
      expect(byRid.get(row.requestId), `log line for ${row.item}`).toBe(row.upstream);
    }
    expect(log.some((l) => l.upstream.endsWith(':8101'))).toBe(true);
    expect(log.some((l) => l.upstream.endsWith(':8201'))).toBe(true);
    const conf = dc(['exec', '-T', 'nginx', 'nginx', '-T'])
      .split(/\r?\n/)
      .filter((l) => /^\s*(least_conn|server\s+[^\s{]+:\d+)/.test(l) && !/authorization|bearer/i.test(l))
      .map((l) => l.trim());
    expect(conf.some((l) => l.startsWith('least_conn'))).toBe(true);
    expect(conf.some((l) => /:8101\b/.test(l))).toBe(true);
    expect(conf.some((l) => /:8201\b/.test(l))).toBe(true);
    await showResult(ad.page, 'TC-LB-1 PASS', [
      `30 rows final in ${secs.toFixed(1)} s · all OK attempts=1`,
      `upstream-row ${a.upstream}=${a.count} ${a.state} · ${b.upstream}=${b.count} ${b.state} · pending=${t.pending}`,
      `nginx log: 30 new lines, 30 unique request ids, 1:1 with rows, tag ${TAG}`,
      `nginx -T: ${conf.join(' | ')}`,
    ]);
  });
});
