// TEST-PLAN §4.5 · G8 override (reason length, history in DB)
import {
  test, expect, reset, submit, waitFinal, openResults, byItem, override, sql, showResult, highlight, Actor,
} from '../helpers';

const ITEM = 'c16_b0_t0_w.jpg';
const HISTORY_SQL =
  'SELECT u.username, o.old_status, o.new_status, o.reason, ' +
  'round(extract(epoch from (now() - o.created_at)))::int ' +
  'FROM overrides o JOIN users u ON u.id = o.reviewer_id JOIN items i ON i.id = o.item_id ' +
  `WHERE i.item_name = '${ITEM}' ORDER BY o.created_at, o.id`;

/** staff1 submits the WARN row (not recorded); returns a recorded reviewer1 actor. */
async function prepare(as: (r: 'staff1' | 'reviewer1', o?: { record?: boolean }) => Promise<Actor>): Promise<Actor> {
  const s = await as('staff1', { record: false });
  expect((await submit(s.page, [ITEM])).status).toBeLessThan(300);
  expect(byItem(await waitFinal(s.page, 1), ITEM).status).toBe('WARN');
  return as('reviewer1');
}

async function rowOf(a: Actor): Promise<{ status: string; original: string }> {
  const r = byItem(await openResults(a.page), ITEM);
  await highlight(a.page, `[data-testid=result-row][data-item="${ITEM}"]`);
  return { status: r.status, original: r.originalStatus };
}

test.describe('G8 override', () => {
  test.beforeEach(async () => {
    await reset();
  });

  test('TC-G8-1 เหตุผล 9 ตัวอักษร (รวมช่องว่างหัวท้าย) → ปฏิเสธ', async ({ as }) => {
    const rv = await prepare(as);
    const e1 = await override(rv.page, ITEM, 'OK', 'wrong cnt');
    expect(e1).not.toBe('');
    expect(await rowOf(rv)).toEqual({ status: 'WARN', original: 'WARN' });
    const e2 = await override(rv.page, ITEM, 'OK', '   wrong cnt   ');
    expect(e2).not.toBe('');
    expect(await rowOf(rv)).toEqual({ status: 'WARN', original: 'WARN' });
    const hist = sql(HISTORY_SQL);
    expect(hist.length).toBe(0);
    await showResult(rv.page, 'TC-G8-1 PASS', [
      `"wrong cnt" (9): override-error="${e1}"`,
      `"   wrong cnt   " (9 after trim): override-error="${e2}"`,
      'row still WARN / original WARN · overrides rows=0',
    ]);
  });

  test('TC-G8-2 เหตุผล 10 ตัวอักษร · เก็บสถานะเดิม ผู้แก้ เวลา', async ({ as }) => {
    const rv = await prepare(as);
    const e = await override(rv.page, ITEM, 'OK', 'wrong cnt!');
    expect(e).toBe('');
    expect(await rowOf(rv)).toEqual({ status: 'OK', original: 'WARN' });
    const hist = sql(HISTORY_SQL);
    expect(hist.length).toBe(1);
    const [user, oldS, newS, reason, ageS] = hist[0];
    expect([user, oldS, newS, reason]).toEqual(['reviewer1', 'WARN', 'OK', 'wrong cnt!']);
    expect(Math.abs(Number(ageS))).toBeLessThanOrEqual(120);
    await showResult(rv.page, 'TC-G8-2 PASS', [
      '"wrong cnt!" (10) accepted · data-status=OK · data-original-status=WARN',
      `DB overrides: ${user} ${oldS}→${newS} "${reason}" created ${ageS}s ago`,
    ]);
  });

  test('TC-G8-3 เหตุผล 11 ตัวอักษร · แก้ซ้ำได้ · ประวัติครบ', async ({ as }) => {
    const rv = await prepare(as);
    expect(await override(rv.page, ITEM, 'ALERT', 'wrong count')).toBe('');
    expect(await rowOf(rv)).toEqual({ status: 'ALERT', original: 'WARN' });
    expect(await override(rv.page, ITEM, 'OK', 'wrong count')).toBe('');
    expect(await rowOf(rv)).toEqual({ status: 'OK', original: 'WARN' });
    const hist = sql(HISTORY_SQL).map((r) => `${r[0]}:${r[1]}->${r[2]}`);
    expect(hist).toEqual(['reviewer1:WARN->ALERT', 'reviewer1:ALERT->OK']);
    await showResult(rv.page, 'TC-G8-3 PASS', [
      '"wrong count" (11): WARN→ALERT then ALERT→OK · original stays WARN',
      `DB history: ${hist.join(' , ')}`,
    ]);
  });

  test('TC-G8-4 เหตุผลภาษาไทย 10 code point → รับ', async ({ as }) => {
    const rv = await prepare(as);
    const reason = 'นับรถผิดคน';
    expect([...reason].length).toBe(10);
    expect(await override(rv.page, ITEM, 'ALERT', reason)).toBe('');
    expect(await rowOf(rv)).toEqual({ status: 'ALERT', original: 'WARN' });
    await showResult(rv.page, 'TC-G8-4 PASS', [`"${reason}" = 10 code points → accepted · ALERT (original WARN)`]);
  });
});
