#!/usr/bin/env node
/**
 * Turns each test case's recorded videos into hw/evidence/gif/TC-<id>.gif.
 *
 * - reads the Playwright JSON report (default hw/test/evidence/results-d4.json),
 * - concatenates a test's video attachments (rec-00, rec-01, …) in order,
 * - speeds up (setpts) instead of cutting when the total is longer than 19.5 s,
 * - 10 fps, 960 px wide, generated palette; lowers colours until ≤ SOFT size (hard cap 3 MB),
 * - verifies every GIF with ffprobe (fps, width, duration) and file size, prints a table,
 * - exits non-zero if any GIF breaks a limit or all GIFs together exceed 80 MB.
 *
 * Usage: node tools/make-gifs.mjs [report.json] [outDir]
 */
import { execFileSync, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const report = path.resolve(process.argv[2] ?? path.join(here, '../../evidence/results-d4.json'));
const outDir = path.resolve(process.argv[3] ?? path.join(here, '../../../evidence/gif'));
const MAX_BYTES = 3 * 1024 * 1024;
const SOFT_BYTES = 1.4 * 1024 * 1024; // keeps the average at about ≤ 1.2 MB
const TOTAL_MAX = 80 * 1024 * 1024;
const TARGET_S = 19.5;
const COLOURS = [64, 48, 32, 24, 16];

function run(cmd, args) {
  return execFileSync(cmd, args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], maxBuffer: 64 * 1024 * 1024 });
}

/** Real duration in seconds (Playwright webm often lacks a container duration, so decode as fallback). */
function seconds(file) {
  let d = NaN;
  try {
    d = parseFloat(run('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', file]));
  } catch {
    d = NaN;
  }
  if (Number.isFinite(d) && d > 0) return d;
  const r = spawnSync('ffmpeg', ['-hide_banner', '-i', file, '-f', 'null', '-'], { encoding: 'utf8' });
  const all = [...(r.stderr ?? '').matchAll(/time=(\d+):(\d+):([\d.]+)/g)];
  if (!all.length) return 0;
  const [, h, m, s] = all[all.length - 1];
  return Number(h) * 3600 + Number(m) * 60 + Number(s);
}

function collect(rep) {
  const out = [];
  const walk = (suite) => {
    for (const spec of suite.specs ?? []) {
      const id = spec.title.split(' ')[0];
      for (const t of spec.tests ?? []) {
        const res = t.results?.[t.results.length - 1];
        const vids = (res?.attachments ?? [])
          .filter((a) => a.contentType === 'video/webm' && a.path && fs.existsSync(a.path))
          .sort((a, b) => a.name.localeCompare(b.name))
          .map((a) => a.path);
        out.push({ id, status: res?.status ?? 'unknown', vids });
      }
    }
    for (const s of suite.suites ?? []) walk(s);
  };
  for (const s of rep.suites ?? []) walk(s);
  return out;
}

function makeGif(vids, total, colours, dest) {
  const speed = total > TARGET_S ? TARGET_S / total : 1;
  const inputs = vids.flatMap((v) => ['-i', v]);
  const concat = vids.map((_, i) => `[${i}:v]`).join('') + `concat=n=${vids.length}:v=1:a=0[c]`;
  const filter =
    `${concat};[c]setpts=${speed.toFixed(5)}*PTS,fps=10,scale=960:-2:flags=lanczos,split[a][b];` +
    `[a]palettegen=max_colors=${colours}:stats_mode=diff[p];` +
    '[b][p]paletteuse=dither=bayer:bayer_scale=5:diff_mode=rectangle';
  run('ffmpeg', ['-y', '-v', 'error', ...inputs, '-filter_complex', filter, '-t', '20', '-loop', '0', dest]);
  return speed;
}

function probe(gif) {
  const j = JSON.parse(
    run('ffprobe', ['-v', 'error', '-select_streams', 'v:0', '-show_entries', 'stream=width,r_frame_rate:format=duration', '-of', 'json', gif]),
  );
  const [n, d] = j.streams[0].r_frame_rate.split('/').map(Number);
  return { width: j.streams[0].width, fps: n / d, dur: parseFloat(j.format.duration) };
}

function main() {
  const rep = JSON.parse(fs.readFileSync(report, 'utf8'));
  fs.mkdirSync(outDir, { recursive: true });
  const rows = [];
  let total = 0;
  let bad = 0;
  for (const t of collect(rep)) {
    const dest = path.join(outDir, `${t.id}.gif`);
    if (!t.vids.length) {
      rows.push({ id: t.id, test: t.status, note: 'NO VIDEO', ok: false });
      bad++;
      continue;
    }
    const src = t.vids.reduce((s, v) => s + seconds(v), 0);
    let speed = 1;
    let colours = COLOURS[0];
    for (const c of COLOURS) {
      colours = c;
      speed = makeGif(t.vids, src, c, dest);
      if (fs.statSync(dest).size <= SOFT_BYTES) break;
    }
    const size = fs.statSync(dest).size;
    const p = probe(dest);
    const ok = size <= MAX_BYTES && p.width === 960 && Math.abs(p.fps - 10) < 0.01 && p.dur <= 20.05;
    if (!ok) bad++;
    total += size;
    rows.push({
      id: t.id, test: t.status, videos: t.vids.length, srcS: src.toFixed(1), speed: speed.toFixed(2),
      colours, w: p.width, fps: p.fps, durS: p.dur.toFixed(1), MB: (size / 1048576).toFixed(2), ok,
    });
  }
  console.table(rows);
  fs.mkdirSync(path.join(here, '../../.work'), { recursive: true });
  fs.writeFileSync(path.join(here, '../../.work/gif-table.json'), JSON.stringify(rows, null, 1));
  const max = rows.reduce((m, r) => (Number(r.MB ?? 0) > Number(m.MB ?? 0) ? r : m), { MB: 0 });
  const maxDur = rows.reduce((m, r) => Math.max(m, Number(r.durS ?? 0)), 0);
  console.log(
    `GIFs: ${rows.length} · total ${(total / 1048576).toFixed(1)} MB · average ${(total / 1048576 / Math.max(1, rows.length)).toFixed(2)} MB` +
      ` · largest ${max.id} ${max.MB} MB · longest ${maxDur.toFixed(1)} s`,
  );
  if (total > TOTAL_MAX) {
    console.error('total GIF size exceeds 80 MB');
    bad++;
  }
  if (bad) {
    console.error(`${bad} GIF problem(s)`);
    process.exit(1);
  }
}

main();
