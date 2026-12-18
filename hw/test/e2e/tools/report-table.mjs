#!/usr/bin/env node
/**
 * Prints a Markdown table (one row per TC) from a Playwright JSON report, the plan's
 * priorities (TEST-PLAN.md) and the GIF files in hw/evidence/gif, plus summary counts.
 * Usage: node tools/report-table.mjs [report.json] [--no-gif]
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const report = path.resolve(process.argv[2] && !process.argv[2].startsWith('--') ? process.argv[2] : path.join(here, '../../evidence/results-d4.json'));
const withGif = !process.argv.includes('--no-gif');
const gifDir = path.join(here, '../../../evidence/gif');
const plan = fs.readFileSync(path.join(here, '../../TEST-PLAN.md'), 'utf8');

const prio = {};
for (const line of plan.split('\n')) {
  const m = line.trimEnd().match(/^\| (TC-[A-Z0-9-]+) \|.*\| (P[12]) \|$/);
  if (m) prio[m[1]] = m[2];
}

const rows = [];
const walk = (suite) => {
  for (const spec of suite.specs ?? []) {
    for (const t of spec.tests ?? []) {
      const r = t.results?.[t.results.length - 1] ?? {};
      const id = spec.title.split(' ')[0];
      const err = (r.errors?.[0]?.message ?? '').replace(/\x1b\[[0-9;]*m/g, '').split('\n').filter(Boolean).slice(0, 4).join(' / ');
      rows.push({ id, title: spec.title.slice(id.length + 1), status: r.status ?? 'unknown', ms: r.duration ?? 0, err, prio: prio[id] ?? '?' });
    }
  }
  for (const s of suite.suites ?? []) walk(s);
};
const rep = JSON.parse(fs.readFileSync(report, 'utf8'));
for (const s of rep.suites ?? []) walk(s);

const ok = (s) => (s === 'passed' ? 'ผ่าน' : s === 'skipped' ? 'ข้าม' : 'ไม่ผ่าน');
console.log('| รหัส | ชื่อ | P | ผล | เวลา (s) | GIF | ขนาด GIF (MB) |');
console.log('|---|---|---|---|---|---|---|');
for (const r of rows) {
  const gif = path.join(gifDir, `${r.id}.gif`);
  const size = withGif && fs.existsSync(gif) ? (fs.statSync(gif).size / 1048576).toFixed(2) : '—';
  const gifCell = withGif ? `\`hw/evidence/gif/${r.id}.gif\`` : '—';
  console.log(`| ${r.id} | ${r.title.replace(/\|/g, '/')} | ${r.prio} | ${ok(r.status)} | ${(r.ms / 1000).toFixed(1)} | ${gifCell} | ${size} |`);
}
const count = (f) => rows.filter(f).length;
console.log('');
console.log(`total=${rows.length} passed=${count((r) => r.status === 'passed')} failed=${count((r) => r.status !== 'passed' && r.status !== 'skipped')} skipped=${count((r) => r.status === 'skipped')}`);
for (const p of ['P1', 'P2']) {
  console.log(`${p}: total=${count((r) => r.prio === p)} passed=${count((r) => r.prio === p && r.status === 'passed')}`);
}
for (const r of rows.filter((x) => x.status !== 'passed')) console.log(`FAIL ${r.id}: ${r.err}`);
