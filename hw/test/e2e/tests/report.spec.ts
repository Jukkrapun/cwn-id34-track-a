// TEST-PLAN §4.6 · G9 · G10 · G11 daily report and CSV
import fs from 'node:fs';
import { Page } from '@playwright/test';
import {
  test, expect, reset, submitMany, override, reportRows, sql, names, bangkokDate, showResult, highlight, ReportRow,
} from '../helpers';

const OK = (a: number, b: number): string[] => names('c5_b0_t0_k', a, b, 3);
const WARN = (a: number, b: number): string[] => names('c16_b0_t0_k', a, b, 2);
const ALERT1 = ['c31_b0_t0_k01.jpg'];
const INVALID = (n: number): string[] => names('c5_b0_t0_h319_k', 1, n, 2);
const ERROR1 = ['c5_b0_t0_poison_k01.jpg'];

function summary(r: ReportRow): string {
  return `${r.unit}: ok-rate=${r.okRate} alert=${r.alert} total=${r.total} ok=${r.nOk} warn=${r.nWarn} alert=${r.nAlert} invalid=${r.nInvalid} error=${r.nError}`;
}

async function showReport(page: Page, title: string, lines: string[]): Promise<void> {
  await highlight(page, '[data-testid=report-row][data-unit=U1]');
  await showResult(page, title, lines);
}

/** TC-G9-1 / TC-G11-1 data: 7·2·1·5·1 plus d1/d2 moved across the Bangkok day boundary. */
async function dayBoundaryData(page: Page): Promise<{ d: string; dm1: string }> {
  await submitMany(page, [...OK(1, 7), ...WARN(1, 2), ...ALERT1, ...INVALID(5), ...ERROR1, 'c5_b0_t0_d1.jpg', 'c5_b0_t0_d2.jpg']);
  const d = bangkokDate(0);
  const dm1 = bangkokDate(-1);
  sql(`UPDATE items SET received_at = '${dm1} 17:00:00+00' WHERE item_name = 'c5_b0_t0_d1.jpg'`);
  sql(`UPDATE items SET received_at = '${dm1} 16:59:59+00' WHERE item_name = 'c5_b0_t0_d2.jpg'`);
  return { d, dm1 };
}

test.describe('G9 · G10 · G11 report', () => {
  test.beforeEach(async () => {
    await reset();
  });

  test('TC-G10-1 อัตรา 69.9 → แดง', async ({ as }) => {
    const s = await as('staff1', { record: false });
    await submitMany(s.page, [...OK(1, 51), ...WARN(1, 22)]);
    const rv = await as('reviewer1');
    const u1 = (await reportRows(rv.page)).U1;
    expect([u1.okRate, u1.alert, u1.total, u1.nOk, u1.nWarn]).toEqual(['69.9', 'red', '73', '51', '22']);
    await showReport(rv.page, 'TC-G10-1 PASS', [summary(u1)]);
  });

  test('TC-G10-2 อัตรา 70.0 → ไม่แดง (ลงตัว และ 69.95 ปัดขึ้น)', async ({ as }) => {
    test.setTimeout(300_000);
    const s = await as('staff1', { record: false });
    await submitMany(s.page, [...OK(1, 7), ...WARN(1, 3)]);
    const rv = await as('reviewer1');
    const a = (await reportRows(rv.page)).U1;
    expect([a.okRate, a.alert, a.total]).toEqual(['70.0', 'none', '10']);
    await showReport(rv.page, 'TC-G10-2 step 1 (7/10)', [summary(a)]);
    await submitMany(s.page, [...OK(8, 142), ...WARN(4, 61)]);
    const b = (await reportRows(rv.page)).U1;
    expect([b.okRate, b.alert, b.total, b.nOk, b.nWarn]).toEqual(['70.0', 'none', '203', '142', '61']);
    await showReport(rv.page, 'TC-G10-2 PASS', [summary(a), `${summary(b)}  (raw 69.95% → 70.0, not red)`]);
  });

  test('TC-G10-3 อัตรา 70.1 → ไม่แดง', async ({ as }) => {
    const s = await as('staff1', { record: false });
    await submitMany(s.page, [...OK(1, 47), ...WARN(1, 20)]);
    const rv = await as('reviewer1');
    const u1 = (await reportRows(rv.page)).U1;
    expect([u1.okRate, u1.alert, u1.total]).toEqual(['70.1', 'none', '67']);
    await showReport(rv.page, 'TC-G10-3 PASS', [summary(u1)]);
  });

  test('TC-G9-1 ไม่นับ INVALID และ ERROR · วันตามเวลาส่ง Asia/Bangkok', async ({ as }) => {
    const s = await as('staff1', { record: false });
    const { d, dm1 } = await dayBoundaryData(s.page);
    const rv = await as('reviewer1');
    const today = await reportRows(rv.page);
    expect(await rv.page.getByTestId('report-date').inputValue()).toBe(d);
    const u1 = today.U1;
    expect([u1.okRate, u1.alert, u1.total, u1.nOk, u1.nWarn, u1.nAlert, u1.nInvalid, u1.nError])
      .toEqual(['72.7', 'none', '17', '8', '2', '1', '5', '1']);
    expect([today.U2.total, today.U2.okRate]).toEqual(['0', 'NA']);
    await showReport(rv.page, `report ${d}`, [summary(u1), summary(today.U2)]);
    await rv.page.getByTestId('report-date').fill(dm1);
    await rv.page.getByTestId('report-date').dispatchEvent('change');
    await rv.page.waitForURL(new RegExp(`date=${dm1}`), { timeout: 10_000 }).catch(() => rv.page.goto(`/report?date=${dm1}`));
    const yRows = await reportRows(rv.page, dm1);
    const y = yRows.U1;
    expect([y.total, y.nOk, y.okRate]).toEqual(['1', '1', '100.0']);
    await showReport(rv.page, 'TC-G9-1 PASS', [
      `${d}: ${summary(u1)}`,
      `${dm1}: ${summary(y)}`,
      'd1 received D-1 17:00:00Z (= D 00:00 ICT) → D · d2 received D-1 16:59:59Z → D-1',
    ]);
  });

  test('TC-G9-2 ตัวหาร 0 → NA', async ({ as }) => {
    const s = await as('staff1', { record: false });
    await submitMany(s.page, [...INVALID(3), ...ERROR1]);
    const rv = await as('reviewer1');
    const u1 = (await reportRows(rv.page)).U1;
    expect([u1.okRate, u1.alert, u1.total, u1.nInvalid, u1.nError]).toEqual(['NA', 'none', '4', '3', '1']);
    await showReport(rv.page, 'TC-G9-2 PASS', [summary(u1)]);
  });

  test('TC-G9-3 ปัดครึ่งขึ้น 6.25 → 6.3', async ({ as }) => {
    const s = await as('staff1', { record: false });
    await submitMany(s.page, [...OK(1, 1), ...WARN(1, 15)]);
    const rv = await as('reviewer1');
    const u1 = (await reportRows(rv.page)).U1;
    expect([u1.okRate, u1.alert]).toEqual(['6.3', 'red']);
    await showReport(rv.page, 'TC-G9-3 PASS', [summary(u1), '1/16 = 6.25 → 6.3 (half-up)']);
  });

  test('TC-G9-4 อัตราเปลี่ยนตามการแก้ผล', async ({ as }) => {
    const s = await as('staff1', { record: false });
    await submitMany(s.page, [...OK(1, 7), ...WARN(1, 3)]);
    const rv = await as('reviewer1');
    const before = (await reportRows(rv.page)).U1;
    expect([before.okRate, before.alert]).toEqual(['70.0', 'none']);
    await showReport(rv.page, 'before override', [summary(before)]);
    expect(await override(rv.page, 'c5_b0_t0_k001.jpg', 'WARN', 'recount shows 16')).toBe('');
    const after = (await reportRows(rv.page)).U1;
    expect([after.okRate, after.alert, after.nOk, after.nWarn, after.total]).toEqual(['60.0', 'red', '6', '4', '10']);
    await showReport(rv.page, 'TC-G9-4 PASS', [summary(before), summary(after)]);
  });

  test('TC-G11-1 CSV คอลัมน์และตัวเลขตรงกับ report-row', async ({ as }) => {
    const s = await as('staff1', { record: false });
    const { d } = await dayBoundaryData(s.page);
    const rv = await as('reviewer1');
    const rows = await reportRows(rv.page);
    const [dl] = await Promise.all([rv.page.waitForEvent('download'), rv.page.getByTestId('report-export-csv').click()]);
    expect(dl.suggestedFilename()).toBe(`report-${d}.csv`);
    const text = fs.readFileSync(await dl.path(), 'utf8').replace(/^\uFEFF/, '');
    const lines = text.split(/\r?\n/).filter((l) => l.trim());
    expect(lines[0]).toBe('date,unit,total,ok,warn,alert,invalid,error,ok_rate');
    const byUnit = Object.fromEntries(lines.slice(1).map((l) => [l.split(',')[1], l]));
    expect(byUnit.U1).toBe(`${d},U1,17,8,2,1,5,1,72.7`);
    for (const unit of ['U1', 'U2']) {
      const r = rows[unit];
      expect(byUnit[unit], `CSV row ${unit} = report-row`).toBe(
        [d, unit, r.total, r.nOk, r.nWarn, r.nAlert, r.nInvalid, r.nError, r.okRate].join(','),
      );
    }
    await showReport(rv.page, 'TC-G11-1 PASS', [`file ${dl.suggestedFilename()}`, ...lines]);
  });
});
