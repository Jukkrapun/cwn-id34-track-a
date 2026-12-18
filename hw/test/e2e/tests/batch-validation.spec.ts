// TEST-PLAN §4.2 · G1 · G2 · G3 batch validation
import fs from 'node:fs';
import {
  test, expect, reset, submit, submitMany, waitFinal, openResults, sql, names, fx,
  showResult,
} from '../helpers';

test.describe('G1 · G2 · G3 batch validation', () => {
  test.beforeEach(async () => {
    await reset();
  });

  test('TC-G1-1 ชุด 0 ภาพ (หน้าเว็บและ API) → 400', async ({ as }) => {
    const s = await as('staff1');
    const ui = await submit(s.page, []);
    expect(ui.status).toBe(400);
    expect(ui.error).not.toBe('');
    const api = await s.page.request.post('/api/batches', { multipart: { urgent: 'false' } });
    expect(api.status(), 'POST /api/batches without files').toBe(400);
    const [[batches]] = sql('SELECT count(*) FROM batches');
    const [[items]] = sql('SELECT count(*) FROM items');
    expect([batches, items]).toEqual(['0', '0']);
    const rows = await openResults(s.page);
    expect(rows.length).toBe(0);
    await showResult(s.page, 'TC-G1-1 PASS', [
      `UI: HTTP ${ui.status} submit-error="${ui.error}"`,
      `API multipart no files: HTTP ${api.status()}`,
      `DB batches=${batches} items=${items} · result-row=0`,
    ]);
  });

  test('TC-G1-2 ชุด 29 และ 30 ภาพ · /results ≥ 300 แถวหน้าเดียว ใหม่อยู่บน', async ({ as }) => {
    test.setTimeout(300_000);
    const all = names('c5_b0_t0_p', 1, 329, 3);
    const s = await as('staff1');
    const r29 = await submit(s.page, all.slice(0, 29));
    expect(r29.status, r29.body).toBeLessThan(300);
    const r30 = await submit(s.page, all.slice(29, 59));
    expect(r30.status, r30.body).toBeLessThan(300);
    await waitFinal(s.page, 59);
    const prep = await as('staff1', { record: false });
    await submitMany(prep.page, all.slice(59), 30);
    const rows = await openResults(s.page);
    expect(rows.length).toBe(329);
    expect(new Set(rows.map((r) => r.item)).size).toBe(329);
    expect(rows.every((r) => r.status === 'OK' && r.urgent === 'false')).toBe(true);
    expect(rows.map((r) => r.item)).toEqual([...all].reverse());
    expect(await s.page.locator('a[href*="page="]').count()).toBe(0);
    expect(await s.page.getByText(/ถัดไป|Next/).count()).toBe(0);
    await s.page.mouse.wheel(0, 200_000);
    await s.page.waitForTimeout(500);
    await showResult(s.page, 'TC-G1-2 PASS', [
      `batch 29: HTTP ${r29.status} · batch 30: HTTP ${r30.status}`,
      `result-row=${rows.length} unique=329 all OK urgent=false · no pagination`,
      `order top→bottom: ${rows[0].item} … ${rows[328].item} (newest first)`,
    ]);
  });

  test('TC-G1-3 ชุด 31 ภาพ → ปฏิเสธทั้งชุด', async ({ as }) => {
    const s = await as('staff1');
    const r = await submit(s.page, names('c5_b0_t0_', 1, 31, 2));
    expect(r.status).toBe(400);
    expect(r.error).not.toBe('');
    const rows = await openResults(s.page);
    expect(rows.length).toBe(0);
    await showResult(s.page, 'TC-G1-3 PASS', [`31 files: HTTP ${r.status} submit-error="${r.error}"`, 'result-row=0']);
  });

  test('TC-G2-1 ไฟล์ 5,242,879 และ 5,242,880 ไบต์ → รับ', async ({ as }) => {
    const files = ['c5_b0_t0_s5242879.png', 'c5_b0_t0_s5242880.png'];
    const sizes = fx(...files).map((p) => fs.statSync(p).size);
    expect(sizes).toEqual([5_242_879, 5_242_880]);
    const s = await as('staff1');
    const r = await submit(s.page, files);
    expect(r.status, r.body).toBeLessThan(300);
    const rows = await waitFinal(s.page, 2);
    expect(rows.map((x) => x.status)).toEqual(['OK', 'OK']);
    await showResult(s.page, 'TC-G2-1 PASS', [`sizes ${sizes.join(' / ')} bytes → HTTP ${r.status}`, '2 rows data-status=OK']);
  });

  test('TC-G2-2 ไฟล์ 5,242,881 ไบต์ → ปฏิเสธทั้งชุด', async ({ as }) => {
    const s = await as('staff1');
    const r = await submit(s.page, ['c5_b0_t0_s5242881.png', 'c5_b0_t0_01.jpg']);
    expect(r.status).toBe(400);
    expect(r.error).not.toBe('');
    expect((await openResults(s.page)).length).toBe(0);
    await showResult(s.page, 'TC-G2-2 PASS', [`5,242,881 B + _01.jpg: HTTP ${r.status}`, `submit-error="${r.error}"`, 'result-row=0 (no _01 row)']);
  });

  test('TC-G2-3 ชนิดไฟล์ผิด (ข้อความ .jpg และ GIF) → ปฏิเสธ', async ({ as }) => {
    const s = await as('staff1');
    const fake = await submit(s.page, ['c5_b0_t0_fake.jpg', 'c5_b0_t0_02.jpg']);
    expect(fake.status).toBe(400);
    expect(fake.error).not.toBe('');
    const gif = await submit(s.page, ['c5_b0_t0.gif']);
    expect(gif.status).toBe(400);
    expect(gif.error).not.toBe('');
    expect((await openResults(s.page)).length).toBe(0);
    await showResult(s.page, 'TC-G2-3 PASS', [
      `fake.jpg + _02: HTTP ${fake.status} "${fake.error}"`,
      `gif: HTTP ${gif.status} "${gif.error}"`,
      'result-row=0',
    ]);
  });

  test('TC-G3-1 ชุดด่วน 4 และ 5 ภาพ → รับ data-urgent=true', async ({ as }) => {
    const s = await as('staff1');
    const r4 = await submit(s.page, names('c5_b0_t0_u', 1, 4, 2), { urgent: true });
    expect(r4.status, r4.body).toBeLessThan(300);
    const r5 = await submit(s.page, names('c5_b0_t0_u', 5, 9, 2), { urgent: true });
    expect(r5.status, r5.body).toBeLessThan(300);
    const rows = await waitFinal(s.page, 9);
    expect(rows.length).toBe(9);
    expect(rows.every((x) => x.urgent === 'true' && x.status === 'OK')).toBe(true);
    await showResult(s.page, 'TC-G3-1 PASS', [`urgent 4: HTTP ${r4.status} · urgent 5: HTTP ${r5.status}`, '9 rows data-urgent=true data-status=OK']);
  });

  test('TC-G3-2 ชุดด่วน 6 ภาพ → ปฏิเสธทั้งชุด', async ({ as }) => {
    const s = await as('staff1');
    const r = await submit(s.page, names('c5_b0_t0_u', 1, 6, 2), { urgent: true });
    expect(r.status).toBe(400);
    expect(r.error).not.toBe('');
    expect((await openResults(s.page)).length).toBe(0);
    await showResult(s.page, 'TC-G3-2 PASS', [`urgent 6: HTTP ${r.status} submit-error="${r.error}"`, 'result-row=0']);
  });
});
