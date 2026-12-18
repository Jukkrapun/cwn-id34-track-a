// TEST-PLAN §4.7 · login and G12 permissions
import fs from 'node:fs';
import { Page } from '@playwright/test';
import {
  test, expect, reset, submit, waitFinalApi, openResults, apiItems, itemId, byItem, sql, fx, bangkokDate,
  PASSWORD, showResult, Role,
} from '../helpers';

const VALID_OVERRIDE = { status: 'OK', reason: 'valid reason here' };

function imagePart(name: string): { name: string; mimeType: string; buffer: Buffer } {
  return { name, mimeType: 'image/jpeg', buffer: fs.readFileSync(fx(name)[0]) };
}

async function denied(page: Page, path: string): Promise<string> {
  const resp = await page.goto(path);
  const url = new URL(page.url()).pathname;
  return url === '/login' ? '/login' : String(resp?.status());
}

test.describe('login and G12 permissions', () => {
  test.beforeEach(async () => {
    await reset();
  });

  test('TC-LOGIN-1 ล็อกอินครบ 4 บัญชี', async ({ as }) => {
    const expected: Record<string, string> = { staff1: '/submit', staff2: '/submit', reviewer1: '/results', admin1: '/telemetry' };
    const lines: string[] = [];
    let last: Page | null = null;
    for (const role of Object.keys(expected) as Role[]) {
      const a = await as(role);
      const p = new URL(a.page.url()).pathname;
      const cookies = await a.ctx.cookies();
      expect(p, `${role} landing page`).toBe(expected[role]);
      expect(cookies.length, `${role} session cookie`).toBeGreaterThan(0);
      lines.push(`${role}: landed on ${p} · cookies=${cookies.length}`);
      last = a.page;
    }
    await showResult(last as Page, 'TC-LOGIN-1 PASS', lines);
  });

  test('TC-LOGIN-2 รหัสผิด · ผู้ใช้ไม่มีอยู่ · ยังไม่ล็อกอิน', async ({ as }) => {
    const a = await as('anon');
    const lines: string[] = [];
    for (const [u, p] of [['staff1', 'wrongpass'], ['nobody', PASSWORD]]) {
      await a.page.goto('/login');
      await a.page.getByTestId('login-username').fill(u);
      await a.page.getByTestId('login-password').fill(p);
      await a.page.getByTestId('login-submit').click();
      const err = a.page.getByTestId('login-error');
      await expect(err).toBeVisible();
      const text = (await err.innerText()).trim();
      expect(text).not.toBe('');
      expect(new URL(a.page.url()).pathname).toBe('/login');
      expect((await a.ctx.cookies()).length).toBe(0);
      lines.push(`${u}/${p === PASSWORD ? '<valid pw>' : p}: stays /login · login-error="${text}" · cookies=0`);
    }
    for (const path of ['/submit', '/results', '/report', '/telemetry']) {
      expect(await denied(a.page, path), `anon ${path}`).toBe('/login');
    }
    lines.push('anon /submit /results /report /telemetry → /login');
    const d = bangkokDate();
    const codes = [
      (await a.page.request.get('/api/results')).status(),
      (await a.page.request.get(`/api/report/csv?date=${d}`)).status(),
      (await a.page.request.post('/api/batches', { multipart: { files: imagePart('c5_b0_t0_01.jpg') } })).status(),
    ];
    expect(codes).toEqual([401, 401, 401]);
    lines.push(`anon API: GET /api/results ${codes[0]} · GET /api/report/csv ${codes[1]} · POST /api/batches ${codes[2]}`);
    await a.page.goto('/login');
    await showResult(a.page, 'TC-LOGIN-2 PASS', lines);
  });

  test('TC-G12-1 staff2 ไม่เห็นงานของ U1', async ({ as }) => {
    const s1 = await as('staff1', { record: false });
    expect((await submit(s1.page, ['c5_b0_t0_01.jpg', 'c5_b0_t0_02.jpg', 'c5_b0_t0_03.jpg'])).status).toBeLessThan(300);
    const s2 = await as('staff2');
    expect((await submit(s2.page, ['c5_b0_t0_04.jpg'])).status).toBeLessThan(300);
    const rv = await as('reviewer1', { record: false });
    await waitFinalApi(rv.page, 4);
    const rows = await openResults(s2.page);
    expect(rows.length).toBe(1);
    expect(rows[0].unit).toBe('U2');
    expect(rows.filter((r) => r.unit === 'U1').length).toBe(0);
    const api = await apiItems(s2.page);
    expect(api.filter((i) => i.unit === 'U1').length).toBe(0);
    expect(await s2.page.getByTestId('override-open').count()).toBe(0);
    await showResult(s2.page, 'TC-G12-1 PASS', [
      `staff2 /results: ${rows.length} row (U2) · U1 rows=0`,
      `staff2 GET /api/results: ${api.length} item(s), U1=0 · override-open=0`,
    ]);
  });

  test('TC-G12-2 admin1 ส่งงาน ดูผล แก้ผล ดูรายงานไม่ได้', async ({ as }) => {
    const s1 = await as('staff1', { record: false });
    expect((await submit(s1.page, ['c16_b0_t0_w.jpg'])).status).toBeLessThan(300);
    const rv = await as('reviewer1', { record: false });
    await waitFinalApi(rv.page, 1);
    const id = await itemId(rv.page, 'c16_b0_t0_w.jpg');
    const ad = await as('admin1');
    const pages = [];
    for (const p of ['/submit', '/results', '/report']) pages.push(`${p}→${await denied(ad.page, p)}`);
    expect(pages).toEqual(['/submit→/login', '/results→/login', '/report→/login']);
    const post = (await ad.page.request.post('/api/batches', { multipart: { files: imagePart('c5_b0_t0_01.jpg') } })).status();
    const ovr = (await ad.page.request.post(`/api/results/${id}/override`, { data: VALID_OVERRIDE })).status();
    const csv = (await ad.page.request.get(`/api/report/csv?date=${bangkokDate()}`)).status();
    expect([post, ovr, csv]).toEqual([403, 403, 403]);
    const items = await apiItems(rv.page);
    expect(items.length).toBe(1);
    expect(byItem((await openResults(rv.page)), 'c16_b0_t0_w.jpg').status).toBe('WARN');
    const [[ovrRows]] = sql('SELECT count(*) FROM overrides');
    expect(ovrRows).toBe('0');
    await ad.page.goto('/telemetry');
    await showResult(ad.page, 'TC-G12-2 PASS', [
      `admin1 pages: ${pages.join(' · ')}`,
      `POST /api/batches ${post} · POST override ${ovr} · GET csv ${csv}`,
      `items still 1 · row still WARN · overrides=${ovrRows}`,
    ]);
  });

  test('TC-G12-3 staff1 เปิด /telemetry /report และแก้ผลไม่ได้', async ({ as }) => {
    const s1 = await as('staff1');
    expect((await submit(s1.page, ['c16_b0_t0_w.jpg'])).status).toBeLessThan(300);
    const rv = await as('reviewer1', { record: false });
    await waitFinalApi(rv.page, 1);
    const id = await itemId(rv.page, 'c16_b0_t0_w.jpg');
    const tel = await denied(s1.page, '/telemetry');
    const rep = await denied(s1.page, '/report');
    expect(['/login', '403']).toContain(tel);
    expect(['/login', '403']).toContain(rep);
    await openResults(s1.page);
    const opens = await s1.page.getByTestId('override-open').count();
    expect(opens).toBe(0);
    const codes = [
      (await s1.page.request.post(`/api/results/${id}/override`, { data: VALID_OVERRIDE })).status(),
      (await s1.page.request.get('/api/report')).status(),
      (await s1.page.request.get(`/api/report/csv?date=${bangkokDate()}`)).status(),
      (await s1.page.request.get('/api/telemetry')).status(),
    ];
    expect(codes).toEqual([403, 403, 403, 403]);
    const row = byItem(await openResults(rv.page), 'c16_b0_t0_w.jpg');
    expect([row.status, row.originalStatus]).toEqual(['WARN', 'WARN']);
    await openResults(s1.page);
    await showResult(s1.page, 'TC-G12-3 PASS', [
      `staff1 /telemetry→${tel} · /report→${rep} · override-open=${opens}`,
      `override API ${codes[0]} · /api/report ${codes[1]} · csv ${codes[2]} · /api/telemetry ${codes[3]}`,
      'row unchanged WARN/WARN',
    ]);
  });

  test('TC-G12-4 reviewer1 เห็นทุกหน่วยงาน · ส่งงานไม่ได้', async ({ as }) => {
    const s1 = await as('staff1', { record: false });
    expect((await submit(s1.page, ['c5_b0_t0_01.jpg'])).status).toBeLessThan(300);
    const s2 = await as('staff2', { record: false });
    expect((await submit(s2.page, ['c5_b0_t0_02.jpg'])).status).toBeLessThan(300);
    const rv = await as('reviewer1');
    const items = await waitFinalApi(rv.page, 2);
    expect(items.every((i) => i.status === 'OK')).toBe(true);
    const rows = await openResults(rv.page);
    expect(rows.map((r) => r.unit).sort()).toEqual(['U1', 'U2']);
    const opens = await rv.page.getByTestId('override-open').count();
    expect(opens).toBe(2);
    const sub = await denied(rv.page, '/submit');
    const tel = await denied(rv.page, '/telemetry');
    expect([sub, tel]).toEqual(['/login', '/login']);
    const post = (await rv.page.request.post('/api/batches', { multipart: { files: imagePart('c5_b0_t0_03.jpg') } })).status();
    expect(post).toBe(403);
    expect((await apiItems(rv.page)).length).toBe(2);
    await openResults(rv.page);
    await showResult(rv.page, 'TC-G12-4 PASS', [
      `reviewer1 sees units ${rows.map((r) => r.unit).join(',')} · override-open=${opens}`,
      `/submit→${sub} · /telemetry→${tel} · POST /api/batches ${post} · items still 2`,
    ]);
  });
});
