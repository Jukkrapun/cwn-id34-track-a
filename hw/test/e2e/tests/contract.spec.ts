// TEST-PLAN §4.8 · TC-CONTRACT-1 · model API contract through NGINX (DESIGN §5.2) + answer recomputable from raw
import {
  test, expect, reset, submit, waitFinal, byItem, dc, sql, fx, showText, showResult, highlight,
} from '../helpers';

const FILE = 'c12_b1_t3.jpg';
const CLASSES = ['car', 'bus', 'truck'] as const;

interface Box { cls: string; conf: number; xyxy: number[] }
interface Detect { boxes: Box[]; conf_threshold: number; imgsz: number }

// Runs inside the web container; reads the key from its env and never prints it.
const NODE_SCRIPT = `
const fs = require('fs');
(async () => {
  const buf = fs.readFileSync('/tmp/${FILE}');
  const fd = new FormData();
  fd.append('image', new Blob([buf], { type: 'image/jpeg' }), '${FILE}');
  fd.append('name', '${FILE}');
  const r = await fetch(process.env.AI_BASE_URL + '/v1/detect', {
    method: 'POST',
    headers: { Authorization: 'Bearer ' + process.env.AI_API_KEY, 'X-Attempt': '1' },
    body: fd,
  });
  const body = await r.text();
  console.log(JSON.stringify({ status: r.status, rid: r.headers.get('x-request-id'), up: r.headers.get('x-upstream'), body }));
})();
`;

/** Validates a detect response against DESIGN §5.2 and returns per-class counts with conf >= conf_threshold. */
function checkSchema(d: Detect, w = 640, h = 640): Record<string, number> {
  expect(Array.isArray(d.boxes), 'boxes is array').toBe(true);
  expect(typeof d.conf_threshold).toBe('number');
  expect(d.conf_threshold).toBeGreaterThanOrEqual(0.1);
  expect(d.conf_threshold).toBeLessThanOrEqual(0.9);
  expect(Number.isInteger(d.imgsz) && d.imgsz > 0, 'imgsz positive int').toBe(true);
  const counts: Record<string, number> = { car: 0, bus: 0, truck: 0 };
  for (const b of d.boxes) {
    expect(CLASSES as readonly string[]).toContain(b.cls);
    expect(b.conf).toBeGreaterThanOrEqual(0.1);
    expect(b.conf).toBeLessThanOrEqual(1);
    expect(Math.round(b.conf * 1e4) / 1e4, 'conf has ≤ 4 decimals').toBe(b.conf);
    expect(b.xyxy.length).toBe(4);
    const [x1, y1, x2, y2] = b.xyxy;
    expect(x1 < x2 && y1 < y2, 'x1<x2, y1<y2').toBe(true);
    expect(x1 >= 0 && y1 >= 0 && x2 <= w && y2 <= h, 'box inside image').toBe(true);
    if (b.conf >= d.conf_threshold) counts[b.cls] += 1;
  }
  return counts;
}

test.describe('model API contract', () => {
  test.beforeEach(async () => {
    await reset();
  });

  test('TC-CONTRACT-1 สัญญา API ของบริการโมเดลผ่าน NGINX และ answer คำนวณซ้ำจาก raw ได้', async ({ as }) => {
    dc(['cp', fx(FILE)[0], `web:/tmp/${FILE}`]);
    const out = dc(['exec', '-T', 'web', 'node', '-'], NODE_SCRIPT).trim().split(/\r?\n/).pop() as string;
    const res = JSON.parse(out) as { status: number; rid: string; up: string; body: string };
    const s = await as('staff1');
    const body = JSON.parse(res.body) as Detect;
    await showText(s.page, `TC-CONTRACT-1 POST /v1/detect via NGINX (${FILE})`, [
      `HTTP ${res.status}`,
      `X-Request-Id: ${res.rid}`,
      `X-Upstream: ${res.up}`,
      `conf_threshold=${body.conf_threshold} imgsz=${body.imgsz} boxes=${body.boxes?.length}`,
      `first box: ${JSON.stringify(body.boxes?.[0])}`,
    ].join('\n'));
    expect(res.status).toBe(200);
    expect(res.rid).toMatch(/^[0-9a-f]{32}$/);
    expect(res.up).toMatch(/:(8101|8201)$/);
    const direct = checkSchema(body);
    expect(direct).toEqual({ car: 12, bus: 1, truck: 3 });

    const r = await submit(s.page, [FILE]);
    expect(r.status, r.body).toBeLessThan(300);
    const row = byItem(await waitFinal(s.page, 1), FILE);
    await highlight(s.page, `[data-testid=result-row][data-item="${FILE}"]`);
    expect([row.car, row.bus, row.truck, row.status]).toEqual(['12', '1', '3', 'WARN']);
    const [[rawText, answerText, rid, upstream]] = sql(
      `SELECT raw::text, answer::text, request_id, upstream FROM items WHERE item_name = '${FILE}'`,
    );
    const raw = JSON.parse(rawText) as Detect;
    const answer = JSON.parse(answerText) as Record<string, number>;
    const recomputed = checkSchema(raw);
    for (const c of CLASSES) expect(answer[c], `answer.${c} = boxes(${c}, conf ≥ threshold)`).toBe(recomputed[c]);
    expect(rid).toBe(row.requestId);
    expect(upstream).toBe(row.upstream);
    await showResult(s.page, 'TC-CONTRACT-1 PASS', [
      `direct: HTTP 200 · schema OK · counts(conf≥${body.conf_threshold}) = ${JSON.stringify(direct)}`,
      `web row: car/bus/truck=${row.car}/${row.bus}/${row.truck} status=${row.status}`,
      `DB answer=${answerText} = recomputed from raw.boxes ${JSON.stringify(recomputed)} · request_id matches`,
    ]);
  });
});
