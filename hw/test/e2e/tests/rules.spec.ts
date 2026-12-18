// TEST-PLAN §4.1 · R1–R4 · G7 · mock (section-9 minimum ids + TC-R2-4 · TC-R4-4 · TC-G7-2)
import { test, expect, reset, submit, waitFinal, byItem, sql, showResult, highlight } from '../helpers';

interface RuleCase {
  id: string;
  title: string;
  steps: { file: string; status: string }[];
  dims?: { w: number; h: number }; // stored width/height checked in DB for every file of the case
}

const CASES: RuleCase[] = [
  { id: 'TC-R1-1', title: 'R1 ใต้เส้น T=16 (c15) → OK', steps: [{ file: 'c15_b0_t0.jpg', status: 'OK' }] },
  { id: 'TC-R1-2', title: 'R1 เท่าเส้น T=16 → WARN', steps: [{ file: 'c16_b0_t0.jpg', status: 'WARN' }] },
  { id: 'TC-R1-3', title: 'R1 เหนือเส้น T=17 → WARN', steps: [{ file: 'c17_b0_t0.jpg', status: 'WARN' }] },
  { id: 'TC-R1-4', title: 'R1 ใต้เส้น T=30 → WARN', steps: [{ file: 'c30_b0_t0.jpg', status: 'WARN' }] },
  { id: 'TC-R1-5', title: 'R1 เท่าเส้น T=31 → ALERT', steps: [{ file: 'c31_b0_t0.jpg', status: 'ALERT' }] },
  { id: 'TC-R1-6', title: 'R1 เหนือเส้น T=32 → ALERT', steps: [{ file: 'c32_b0_t0.jpg', status: 'ALERT' }] },
  { id: 'TC-R2-1', title: 'R2 ใต้เส้น 30% → OK', steps: [{ file: 'c7_b3_t0.jpg', status: 'OK' }] },
  { id: 'TC-R2-2', title: 'R2 เท่าเส้น 40% → OK', steps: [{ file: 'c6_b4_t0.jpg', status: 'OK' }] },
  { id: 'TC-R2-3', title: 'R2 เหนือเส้น 50% → WARN', steps: [{ file: 'c5_b5_t0.jpg', status: 'WARN' }] },
  {
    id: 'TC-R2-4',
    title: 'R2 เงื่อนไข T≥1 (T=0 → OK · T=1 → WARN)',
    steps: [
      { file: 'c0_b0_t0.jpg', status: 'OK' },
      { file: 'c0_b1_t0.jpg', status: 'WARN' },
    ],
  },
  { id: 'TC-R3-1', title: 'R3 ใต้เส้น truck=7 → WARN', steps: [{ file: 'c9_b0_t7.jpg', status: 'WARN' }] },
  { id: 'TC-R3-2', title: 'R3 เท่าเส้น truck=8 → ALERT', steps: [{ file: 'c8_b0_t8.jpg', status: 'ALERT' }] },
  { id: 'TC-R3-3', title: 'R3 เหนือเส้น truck=9 → ALERT', steps: [{ file: 'c7_b0_t9.jpg', status: 'ALERT' }] },
  {
    id: 'TC-R4-1',
    title: 'R4 ด้านสั้น 319 → INVALID (รวมชื่อไฟล์หลอก)',
    steps: [
      { file: 'c5_b0_t0_h319.jpg', status: 'INVALID' },
      { file: 'c5_b0_t0_h320_decoy.jpg', status: 'INVALID' },
    ],
    dims: { w: 640, h: 319 },
  },
  {
    id: 'TC-R4-2',
    title: 'R4 ด้านสั้น 320 → OK (รวมชื่อไฟล์หลอก)',
    steps: [
      { file: 'c5_b0_t0_h320.jpg', status: 'OK' },
      { file: 'c5_b0_t0_h319_decoy.jpg', status: 'OK' },
    ],
    dims: { w: 640, h: 320 },
  },
  { id: 'TC-R4-3', title: 'R4 ด้านสั้น 321 → OK', steps: [{ file: 'c5_b0_t0_h321.jpg', status: 'OK' }] },
  {
    id: 'TC-R4-4',
    title: 'R4 ด้านสั้นเป็นความกว้าง 319 → INVALID',
    steps: [{ file: 'c5_b0_t0_w319.jpg', status: 'INVALID' }],
    dims: { w: 319, h: 640 },
  },
  { id: 'TC-PRI-1', title: 'G7 INVALID ชนะ ALERT (640×319 c2_b0_t8)', steps: [{ file: 'c2_b0_t8_h319.jpg', status: 'INVALID' }] },
  { id: 'TC-G7-2', title: 'G7 ALERT ชนะ WARN ที่ T ต่ำ (c0_b0_t8)', steps: [{ file: 'c0_b0_t8.jpg', status: 'ALERT' }] },
  { id: 'TC-MOCK-1', title: 'ชื่อไฟล์ไม่ตรงรูปแบบ photo.jpg → OK (c5_b0_t0)', steps: [{ file: 'photo.jpg', status: 'OK' }] },
];

test.describe('rules R1–R4 · G7 · mock', () => {
  test.beforeEach(async () => {
    await reset();
  });

  for (const c of CASES) {
    test(`${c.id} ${c.title}`, async ({ as }) => {
      const s = await as('staff1');
      const lines: string[] = [];
      for (const [i, st] of c.steps.entries()) {
        const r = await submit(s.page, [st.file]);
        expect(r.status, `submit ${st.file}: ${r.body}`).toBeLessThan(300);
        const rows = await waitFinal(s.page, i + 1);
        const row = byItem(rows, st.file);
        await highlight(s.page, `[data-testid=result-row][data-item="${st.file}"]`);
        lines.push(`${st.file}: data-status=${row.status} (expected ${st.status}) car/bus/truck=${row.car}/${row.bus}/${row.truck}`);
        expect(row.status, `${st.file} data-status`).toBe(st.status);
        expect(row.seq, `${st.file} data-seq set (sent to model)`).not.toBe('');
      }

      if (c.id === 'TC-R1-1') {
        const row = byItem(await waitFinal(s.page, 1), 'c15_b0_t0.jpg');
        expect(row.originalStatus).toBe('OK');
        expect([row.car, row.bus, row.truck]).toEqual(['15', '0', '0']);
        expect(row.unit).toBe('U1');
        expect(row.urgent).toBe('false');
        expect(row.attempts).toBe('1');
        expect(row.seq).toBe('1');
        expect(row.requestId).toMatch(/^[0-9a-f]{32}$/);
        expect(row.upstream).toMatch(/:(8101|8201)$/);
        lines.push(`seq=${row.seq} attempts=${row.attempts} request-id=${row.requestId} upstream=${row.upstream}`);
      }
      if (c.id === 'TC-R4-1') {
        expect(byItem(await waitFinal(s.page, 2), 'c5_b0_t0_h319.jpg').car).toBe('5');
      }
      if (c.id === 'TC-PRI-1') {
        expect(byItem(await waitFinal(s.page, 1), 'c2_b0_t8_h319.jpg').truck).toBe('8');
      }
      if (c.id === 'TC-MOCK-1') {
        const row = byItem(await waitFinal(s.page, 1), 'photo.jpg');
        expect([row.car, row.bus, row.truck]).toEqual(['5', '0', '0']);
      }
      if (c.dims) {
        const files = c.steps.map((x) => `'${x.file}'`).join(',');
        const dbRows = sql(`SELECT item_name, width, height FROM items WHERE item_name IN (${files}) ORDER BY item_name`);
        expect(dbRows.length).toBe(c.steps.length);
        for (const [name, w, h] of dbRows) {
          lines.push(`DB ${name}: width=${w} height=${h}`);
          expect([Number(w), Number(h)], `${name} stored size`).toEqual([c.dims.w, c.dims.h]);
        }
      }
      await showResult(s.page, `${c.id} PASS`, lines);
    });
  }
});
