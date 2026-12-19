#!/usr/bin/env node
/**
 * GPU-phase recordings through the real web UI (no test API, no reset).
 *
 * e2e mode (C1 · gpu-e2e.gif):
 *   node tools/record-gpu.mjs e2e --dir <folder with images> --ids id1,id2,... --out ../../evidence/gif/gpu-e2e.gif --json <out.json>
 *   staff1 submits the images as ONE batch in the given order, waits until all are final,
 *   then admin1 opens /telemetry. Writes item/request_id/upstream data to --json.
 *
 * telemetry mode (gpu-load.gif · gpu-failover.gif):
 *   node tools/record-gpu.mjs telemetry --seconds 40 --out ../../evidence/gif/gpu-load.gif [--feed 20] [--feed-every 5]
 *   admin1 watches /telemetry (reload every second) for N seconds. With --feed N, a separate
 *   unrecorded staff1 session submits a batch of N images every --feed-every seconds, because
 *   /telemetry counters/state only change from responses the web Dispatcher receives.
 *
 * Video → GIF: 10 fps, 960 px wide, speed-up to ≤ 19.5 s, palette 64 → 16 colours until ≤ 3 MB.
 * The NGINX key never appears here (the web reads it from hw/app/.env server-side).
 */
import { chromium } from '@playwright/test';
import { execFileSync, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const BASE = 'http://127.0.0.1:3430';
const PASSWORD = 'Hw-test-pass';
const VIEW = { width: 960, height: 720 };
const FINAL = ['OK', 'WARN', 'ALERT', 'INVALID', 'ERROR'];

function args() {
  const a = process.argv.slice(2);
  const o = { mode: a[0] };
  for (let i = 1; i < a.length; i += 2) o[a[i].replace(/^--/, '')] = a[i + 1];
  return o;
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function login(page, user) {
  await page.goto(`${BASE}/login`);
  await page.getByTestId('login-username').fill(user);
  await page.getByTestId('login-password').fill(PASSWORD);
  await page.getByTestId('login-submit').click();
  await page.waitForURL((u) => !u.pathname.startsWith('/login'), { timeout: 20_000 });
}

async function overlay(page, title, lines, holdMs = 1500) {
  await page.evaluate(({ title, lines }) => {
    document.getElementById('__ov')?.remove();
    const d = document.createElement('div');
    d.id = '__ov';
    d.style.cssText = 'position:fixed;left:8px;right:8px;bottom:40px;z-index:99999;background:#111d;color:#fff;font:13px/1.35 monospace;padding:8px 10px;border-radius:6px;white-space:pre-wrap';
    d.textContent = `${title}\n${lines.join('\n')}`;
    document.body.appendChild(d);
  }, { title, lines }).catch(() => {});
  await page.waitForTimeout(holdMs);
  await page.evaluate(() => document.getElementById('__ov')?.remove()).catch(() => {});
}

async function stamp(page) {
  return (await page.getByTestId('build-stamp').innerText().catch(() => '')).trim();
}

async function telemetryRows(page) {
  const pending = (await page.getByTestId('telemetry-pending').innerText()).trim();
  const rows = await page.locator('[data-testid=upstream-row]').evaluateAll((els) =>
    els.map((e) => ({ upstream: e.dataset.upstream, state: e.dataset.state, count: e.dataset.count })));
  return { pending, rows };
}

function seconds(file) {
  const r = spawnSync('ffmpeg', ['-hide_banner', '-i', file, '-f', 'null', '-'], { encoding: 'utf8' });
  const all = [...(r.stderr ?? '').matchAll(/time=(\d+):(\d+):([\d.]+)/g)];
  if (!all.length) return 0;
  const [, h, m, s] = all[all.length - 1];
  return Number(h) * 3600 + Number(m) * 60 + Number(s);
}

function toGif(vids, dest) {
  const total = vids.reduce((s, v) => s + seconds(v), 0);
  const speed = total > 19.5 ? 19.5 / total : 1;
  fs.mkdirSync(path.dirname(dest), { recursive: true });
  let size = 0;
  let colours = 64;
  for (colours of [64, 48, 32, 24, 16]) {
    const inputs = vids.flatMap((v) => ['-i', v]);
    const filter = vids.map((_, i) => `[${i}:v]`).join('') + `concat=n=${vids.length}:v=1:a=0[c];` +
      `[c]setpts=${speed.toFixed(5)}*PTS,fps=10,scale=960:-2:flags=lanczos,split[a][b];` +
      `[a]palettegen=max_colors=${colours}:stats_mode=diff[p];[b][p]paletteuse=dither=bayer:bayer_scale=5:diff_mode=rectangle`;
    execFileSync('ffmpeg', ['-y', '-v', 'error', ...inputs, '-filter_complex', filter, '-t', '20', '-loop', '0', dest]);
    size = fs.statSync(dest).size;
    if (size <= 2.8 * 1024 * 1024) break;
  }
  const j = JSON.parse(execFileSync('ffprobe', ['-v', 'error', '-select_streams', 'v:0', '-show_entries',
    'stream=width,r_frame_rate:format=duration', '-of', 'json', dest], { encoding: 'utf8' }));
  const [n, d] = j.streams[0].r_frame_rate.split('/').map(Number);
  const info = { gif: dest, srcS: total.toFixed(1), speed: speed.toFixed(3), colours, width: j.streams[0].width,
    fps: n / d, durS: Number(j.format.duration).toFixed(1), MB: (size / 1048576).toFixed(2) };
  const ok = size <= 3 * 1024 * 1024 && info.width === 960 && Math.abs(info.fps - 10) < 0.01 && Number(info.durS) <= 20.05;
  console.log(JSON.stringify({ ...info, ok }));
  if (!ok) process.exitCode = 1;
}

// Pins the real build-stamp element to the bottom-right corner so it is always in frame.
const PIN_STAMP = `addEventListener('DOMContentLoaded', () => { const s = document.createElement('style');
  s.textContent = '[data-testid=build-stamp]{position:fixed!important;right:0;bottom:0;z-index:99998;background:#fff;'
    + 'border:2px solid #2563eb;padding:4px 8px!important;font:13px monospace!important;color:#111!important}';
  document.head.appendChild(s); });`;

async function recordedContext(browser, dir) {
  const ctx = await browser.newContext({ viewport: VIEW, recordVideo: { dir, size: VIEW } });
  await ctx.addInitScript(PIN_STAMP);
  return ctx;
}

async function apiItems(page) {
  const r = await page.request.get(`${BASE}/api/results`);
  return (await r.json()).items;
}

/**
 * C1: staff1 submits ONE batch (or, with --batch <prefix>, replays an existing batch; with --dry,
 * selects the files but never clicks submit). Contexts are always closed in `finally`, so the
 * videos are finalized and converted even if a step throws.
 */
async function e2e(o) {
  const ids = o.ids.split(',').map((s) => s.trim()).filter(Boolean);
  const names = ids.map((id) => `${id}.jpg`);
  const files = ids.map((id) => path.join(o.dir, `${id}.jpg`));
  for (const f of files) if (!fs.existsSync(f)) throw new Error(`missing ${f}`);
  const dry = o.dry === 'true';
  const work = fs.mkdtempSync(path.join(os.tmpdir(), 'gpu-e2e-'));
  const browser = await chromium.launch();
  const ctx = await recordedContext(browser, work);
  const page = await ctx.newPage();
  let admin = null;
  let ap = null;
  let out = null;
  let failure = null;
  const t = () => ((Date.now() - t0) / 1000).toFixed(1);
  let t0 = Date.now();
  try {
    await login(page, 'staff1');
    const before = new Set((await apiItems(page)).map((x) => x.id));
    let httpStatus = o.batch ? 'existing' : dry ? 'dry-run' : null;
    await page.goto(`${BASE}/submit`);
    await page.getByTestId('submit-files').setInputFiles(files);
    await page.waitForTimeout(2500);
    if (!o.batch && !dry) {
      const respP = page
        .waitForResponse((r) => r.url().includes('/api/batches') && r.request().method() === 'POST', { timeout: 120_000 })
        .then((r) => r.status())
        .catch((e) => `no-response: ${e.message}`);
      await page.getByTestId('submit-send').click(); // exactly once, never retried
      t0 = Date.now();
      httpStatus = await respP;
      console.error(`submit: HTTP ${httpStatus}`);
      if (typeof httpStatus === 'number' && httpStatus >= 300) throw new Error(`batch rejected: HTTP ${httpStatus}`);
    }
    if (!page.url().includes('/results')) await page.goto(`${BASE}/results`);
    // pick this run's rows: new ids (live) / batch prefix (replay) / latest rows (dry)
    const pick = (all) =>
      names.map((n) =>
        all
          .filter((x) => x.item_name === n && (o.batch ? x.batch_id.startsWith(o.batch) : dry ? true : !before.has(x.id)))
          .sort((a, b) => (a.received_at < b.received_at ? 1 : -1))[0]);
    let items = [];
    const seen = [];
    while (Date.now() - t0 < 300_000) {
      items = pick(await apiItems(page));
      const states = items.map((x) => (x ? x.status : '-')).join(',');
      if (seen[seen.length - 1] !== states) seen.push(states);
      if (items.every((x) => x && FINAL.includes(x.status))) break;
      await page.waitForTimeout(500); // no reload: the page refreshes itself every second (live in the video)
    }
    console.error(`status progression (${seen.length} distinct): ${seen.join(' | ')}`);
    if (!items.every((x) => x && FINAL.includes(x.status))) throw new Error('not all items final within 300 s');
    await page.waitForTimeout(1500);
    for (const x of items) {
      await page.locator(`[data-testid=result-row][data-item="${x.item_name}"]`).first()
        .evaluate((e) => (e.style.outline = '3px solid #f59e0b')).catch(() => {});
    }
    await page.waitForTimeout(2000);
    const st = await stamp(page);
    const batchId = items[0].batch_id;
    await overlay(page, `C1 batch ${batchId} · ${items.length}/${items.length} final${o.batch || dry ? '' : ` in ${t()} s after submit`}`,
      items.map((x) => `${x.item_name.padEnd(14)} ${x.status.padEnd(7)} car/bus/truck=${x.car}/${x.bus}/${x.truck} ${x.upstream}`), 2500);
    admin = await recordedContext(browser, work);
    ap = await admin.newPage();
    await login(ap, 'admin1');
    await ap.goto(`${BASE}/telemetry`);
    await ap.waitForTimeout(1000);
    const tel = await telemetryRows(ap);
    await overlay(ap, '/telemetry after C1', [`telemetry-pending=${tel.pending}`,
      ...tel.rows.map((r) => `${r.upstream.padEnd(22)} ${r.state.padEnd(5)} count=${r.count}`)], 3000);
    out = { mode: o.batch ? 'replay' : dry ? 'dry' : 'live', batch_ids: [...new Set(items.map((x) => x.batch_id))],
      build_stamp: st, http_status: httpStatus, status_progression: seen,
      items: items.map((x) => ({ item: x.item_name, status: x.status, car: x.car, bus: x.bus, truck: x.truck,
        attempts: x.attempts, seq: x.seq, request_id: x.request_id, x_upstream: x.upstream, received_at: x.received_at })),
      telemetry: tel };
  } catch (e) {
    failure = e;
    console.error(`STEP FAILED: ${e.message}`);
  } finally {
    const vids = [];
    for (const [c, p] of [[ctx, page], [admin, ap]]) {
      if (!c) continue;
      const v = p?.video();
      await c.close().catch(() => {});
      const vp = v ? await v.path().catch(() => null) : null;
      if (vp && fs.existsSync(vp) && fs.statSync(vp).size > 0) vids.push(vp);
    }
    await browser.close().catch(() => {});
    if (out) {
      if (o.json) fs.writeFileSync(o.json, JSON.stringify(out, null, 2));
      console.log(JSON.stringify(out, null, 2));
    }
    if (vids.length) {
      toGif(vids, path.resolve(o.out));
      console.error(`videos kept in ${work}`);
    }
  }
  if (failure) {
    process.exitCode = 1;
  }
}

async function telemetry(o) {
  const secs = Number(o.seconds ?? 40);
  const feed = Number(o.feed ?? 0);
  const every = Number(o['feed-every'] ?? 5) * 1000;
  const work = fs.mkdtempSync(path.join(os.tmpdir(), 'gpu-tel-'));
  const browser = await chromium.launch();
  const ctx = await recordedContext(browser, work);
  const page = await ctx.newPage();
  await login(page, 'admin1');
  await page.goto(`${BASE}/telemetry`);
  let feeder = null;
  if (feed > 0) {
    const fctx = await browser.newContext({ viewport: VIEW });
    feeder = await fctx.newPage();
    await login(feeder, 'staff1');
  }
  // Feed images are generated on the fly (640×640 grey JPEG, unique names) in the temp folder.
  const feedFiles = [];
  for (let i = 1; i <= Math.min(30, feed); i++) {
    const f = path.join(work, `feed_${String(i).padStart(2, '0')}.jpg`);
    execFileSync('python', ['-c', `from PIL import Image; Image.new('RGB',(640,640),(90,90,90)).save(r'${f}', quality=85)`]);
    feedFiles.push(f);
  }
  const t0 = Date.now();
  let lastFeed = -Infinity;
  const log = [];
  while (Date.now() - t0 < secs * 1000) {
    if (feeder && Date.now() - lastFeed >= every) {
      lastFeed = Date.now();
      feeder.goto(`${BASE}/submit`)
        .then(() => feeder.getByTestId('submit-files').setInputFiles(feedFiles))
        .then(() => feeder.getByTestId('submit-send').click())
        .catch((e) => console.error('feed failed:', e.message));
    }
    await page.reload().catch(() => {});
    const t = await telemetryRows(page).catch(() => ({ pending: '?', rows: [] }));
    const s = ((Date.now() - t0) / 1000).toFixed(0);
    log.push({ t: Number(s), ...t });
    await page.evaluate(({ s, t }) => {
      document.getElementById('__ov')?.remove();
      const d = document.createElement('div');
      d.id = '__ov';
      d.style.cssText = 'position:fixed;right:8px;top:60px;z-index:99999;background:#111d;color:#fff;font:12px/1.3 monospace;padding:6px 8px;border-radius:6px;white-space:pre';
      d.textContent = `t=${s}s pending=${t.pending}\n` + t.rows.map((r) => `${r.upstream.split(':').pop()} ${r.state} ${r.count}`).join('\n');
      document.body.appendChild(d);
    }, { s, t }).catch(() => {});
    await page.waitForTimeout(1000);
  }
  const v = await page.video().path();
  await ctx.close();
  await browser.close();
  if (o.log) fs.writeFileSync(o.log, JSON.stringify(log, null, 1));
  const last = log[log.length - 1];
  console.log(JSON.stringify({ samples: log.length, first: log[0], last }, null, 1));
  toGif([v], path.resolve(o.out));
}

const o = args();
if (o.mode === 'e2e') await e2e(o);
else if (o.mode === 'telemetry') await telemetry(o);
else {
  console.error('usage: record-gpu.mjs e2e|telemetry ...');
  process.exit(2);
}
