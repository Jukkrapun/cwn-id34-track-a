/**
 * Shared helpers for the RoadCount D4/D5 suite (hw-34a-5rrb19).
 * The app is treated as a black box: only the web UI, documented APIs,
 * docker compose commands and read-mostly SQL from DESIGN.md are used.
 */
import { test as base, expect, Browser, BrowserContext, Page, request, APIRequestContext } from '@playwright/test';
import { execFileSync, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

export { expect };

export const BASE = 'http://127.0.0.1:3430';
export const PROJECT = 'roadcount34';
export const APP_DIR = path.resolve(__dirname, '../../app');
export const FX_DIR = path.resolve(__dirname, '../.work/fixtures');
export const NGINX_LOG = path.join(APP_DIR, 'logs', 'nginx_access.log');
export const PASSWORD = 'Hw-test-pass';
export const VIEW = { width: 960, height: 540 };
export const FINAL = ['OK', 'WARN', 'ALERT', 'INVALID', 'ERROR'];
export const TAG = 'hw-34a-5rrb19';

export type Role = 'staff1' | 'staff2' | 'reviewer1' | 'admin1' | 'anon';

export interface Row {
  item: string;
  unit: string;
  urgent: string;
  status: string;
  originalStatus: string;
  seq: string;
  attempts: string;
  upstream: string;
  requestId: string;
  car?: string;
  bus?: string;
  truck?: string;
}

export interface Actor {
  role: Role;
  ctx: BrowserContext;
  page: Page;
}

export interface SubmitResult {
  status: number;
  retryAfter: string | null;
  body: string;
  error: string;
}

// ---------------------------------------------------------------- utilities

export const sleep = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));

export function fx(...names: string[]): string[] {
  return names.map((n) => path.join(FX_DIR, n));
}

/** names('c5_b0_t0_', 1, 30, 2) -> c5_b0_t0_01.jpg … c5_b0_t0_30.jpg */
export function names(prefix: string, from: number, to: number, width: number, ext = '.jpg'): string[] {
  const out: string[] = [];
  for (let i = from; i <= to; i++) out.push(`${prefix}${String(i).padStart(width, '0')}${ext}`);
  return out;
}

export function chunk<T>(arr: readonly T[], size: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < arr.length; i += size) out.push(arr.slice(i, i + size));
  return out;
}

/** Date (YYYY-MM-DD) in Asia/Bangkok, offset by whole days. */
export function bangkokDate(offsetDays = 0): string {
  const ms = Date.now() + 7 * 3600_000 + offsetDays * 86_400_000;
  return new Date(ms).toISOString().slice(0, 10);
}

export function short(item: string): string {
  return item.replace(/^c5_b0_t0_/, '').replace(/\.jpg$/, '');
}

// ------------------------------------------------------------ docker / sql

/** Runs `docker compose -p roadcount34 <args>` in hw/app and returns stdout. Throws on non-zero exit. */
export function dc(args: string[], input?: string): string {
  return execFileSync('docker', ['compose', '-p', PROJECT, ...args], {
    cwd: APP_DIR,
    input,
    encoding: 'utf8',
    stdio: ['pipe', 'pipe', 'pipe'],
    timeout: 120_000,
  });
}

/** Like dc() but never throws; returns exit code, stdout and stderr. */
export function dcTry(args: string[]): { code: number; out: string; err: string } {
  const r = spawnSync('docker', ['compose', '-p', PROJECT, ...args], { cwd: APP_DIR, encoding: 'utf8', timeout: 120_000 });
  return { code: r.status ?? -1, out: r.stdout ?? '', err: r.stderr ?? '' };
}

/** Read-mostly SQL through psql in the db container. Returns rows of tab-separated columns. */
export function sql(query: string): string[][] {
  const out = dc(['exec', '-T', 'db', 'psql', '-U', 'roadcount', '-d', 'roadcount', '-At', '-F', '\t', '-c', query]);
  return out
    .split(/\r?\n/)
    .filter((l) => l.length > 0)
    .map((l) => l.split('\t'));
}

function mockStates(): Record<string, string> {
  const out = dc(['ps', '-a', '--format', '{{.Service}} {{.State}}']);
  const states: Record<string, string> = {};
  for (const line of out.split(/\r?\n/)) {
    const [svc, state] = line.trim().split(/\s+/);
    if (svc) states[svc] = state;
  }
  return states;
}

/** Makes sure both mocks are running and not paused; waits past NGINX fail_timeout if anything changed. */
export async function ensureMocks(): Promise<void> {
  const st = mockStates();
  let changed = false;
  for (const svc of ['mock-ai-0', 'mock-ai-1']) {
    if (st[svc] === 'paused') {
      dc(['unpause', svc]);
      changed = true;
    } else if (st[svc] !== 'running') {
      dc(['start', svc]);
      changed = true;
    }
  }
  if (changed) await sleep(12_000);
}

// ------------------------------------------------------------- test APIs

async function control(): Promise<APIRequestContext> {
  return request.newContext({ baseURL: BASE, extraHTTPHeaders: { 'X-Test-Key': 'hw-test-key' } });
}

export async function reset(): Promise<void> {
  await ensureMocks();
  const c = await control();
  const r = await c.post('/api/test/reset');
  expect(r.status(), 'POST /api/test/reset').toBe(200);
  await c.dispose();
}

export async function setPaused(paused: boolean): Promise<void> {
  const c = await control();
  const r = await c.post('/api/test/dispatcher', { data: { paused } });
  expect(r.status(), `dispatcher paused=${paused}`).toBe(200);
  await c.dispose();
}

// ------------------------------------------------------------------ nginx log

export function logLineCount(): number {
  if (!fs.existsSync(NGINX_LOG)) return 0;
  return fs.readFileSync(NGINX_LOG, 'utf8').split('\n').filter((l) => l.trim()).length;
}

export interface LogLine {
  requestId: string;
  upstream: string;
  status: string;
  fields: string[];
}

export function logLinesSince(count: number): LogLine[] {
  const lines = fs.readFileSync(NGINX_LOG, 'utf8').split('\n').filter((l) => l.trim());
  return lines.slice(count).map((l) => {
    const f = l.trim().split('|');
    return { requestId: f[0], upstream: f[2], status: f[5], fields: f };
  });
}

// ----------------------------------------------------------- browser actors

export async function login(page: Page, user: string, password = PASSWORD): Promise<void> {
  await page.goto('/login');
  await page.getByTestId('login-username').fill(user);
  await page.getByTestId('login-password').fill(password);
  await page.getByTestId('login-submit').click();
  await expect(page).not.toHaveURL(/\/login/, { timeout: 15_000 });
}

type AsFn = (role: Role, opts?: { record?: boolean }) => Promise<Actor>;

/**
 * `as(role)` creates a fresh context per role and logs in. Recorded contexts keep a
 * video; on teardown the videos are attached in creation order (rec-00, rec-01, …)
 * so tools/make-gifs.mjs can concatenate them into one GIF per test case.
 */
export const test = base.extend<{ as: AsFn }>({
  as: async ({ browser }, use, testInfo) => {
    const made: { ctx: BrowserContext; page: Page; record: boolean }[] = [];
    const fn: AsFn = async (role, opts = {}) => {
      const record = opts.record ?? true;
      const ctx = await (browser as Browser).newContext({
        baseURL: BASE,
        viewport: VIEW,
        acceptDownloads: true,
        recordVideo: record ? { dir: testInfo.outputPath('videos'), size: VIEW } : undefined,
      });
      const page = await ctx.newPage();
      if (role !== 'anon') await login(page, role);
      made.push({ ctx, page, record });
      return { role, ctx, page };
    };
    await use(fn);
    let i = 0;
    for (const m of made) {
      const video = m.record ? m.page.video() : null;
      await m.ctx.close().catch(() => undefined);
      if (video) {
        const p = await video.path().catch(() => '');
        if (p && fs.existsSync(p)) {
          await testInfo.attach(`rec-${String(i++).padStart(2, '0')}`, { path: p, contentType: 'video/webm' });
        }
      }
    }
  },
});

// ------------------------------------------------------------------ submit

/** Submits a batch through /submit and returns the POST /api/batches response. */
export async function submit(page: Page, files: string[], opts: { urgent?: boolean } = {}): Promise<SubmitResult> {
  await page.goto('/submit');
  if (files.length) await page.getByTestId('submit-files').setInputFiles(fx(...files));
  if (opts.urgent) await page.getByTestId('submit-urgent').check();
  const respP = page.waitForResponse(
    (r) => r.url().includes('/api/batches') && r.request().method() === 'POST',
    { timeout: 60_000 },
  );
  await page.getByTestId('submit-send').click();
  const r = await respP;
  const status = r.status();
  const retryAfter = await r.headerValue('retry-after');
  const body = await r.text().catch(() => '');
  let error = '';
  if (status >= 400) {
    const el = page.getByTestId('submit-error');
    await expect(el).toBeVisible();
    error = (await el.innerText()).trim();
  } else {
    await page.waitForLoadState('networkidle').catch(() => undefined);
  }
  return { status, retryAfter, body, error };
}

/** Submits many files in batches of `size`, waiting (via API) until each batch is final before the next. */
export async function submitMany(page: Page, files: string[], size = 30, opts: { urgent?: boolean; waitFinal?: boolean } = {}): Promise<void> {
  let total = await apiItemCount(page);
  for (const part of chunk(files, size)) {
    const r = await submit(page, part, { urgent: opts.urgent });
    expect(r.status, `batch of ${part.length} accepted: ${r.body}`).toBeLessThan(300);
    total += part.length;
    if (opts.waitFinal !== false) await waitFinalApi(page, total);
  }
}

// ------------------------------------------------------------------ results

export async function readRows(page: Page): Promise<Row[]> {
  return page
    .locator('[data-testid=result-row]')
    .evaluateAll((els) => els.map((e) => ({ ...(e as HTMLElement).dataset }) as unknown as Row));
}

export async function openResults(page: Page): Promise<Row[]> {
  await page.goto('/results');
  await page.waitForLoadState('networkidle').catch(() => undefined);
  return readRows(page);
}

/** Polls /results (reloading) until at least n rows exist and all are final. */
export async function waitFinal(page: Page, n: number, timeout = 60_000): Promise<Row[]> {
  await page.goto('/results');
  let rows: Row[] = [];
  await expect
    .poll(
      async () => {
        await page.reload();
        rows = await readRows(page);
        return rows.length >= n && rows.every((r) => FINAL.includes(r.status));
      },
      { timeout, intervals: [1000], message: `wait ${n} final rows` },
    )
    .toBe(true);
  return rows;
}

export interface ApiItem {
  id: string;
  item_name: string;
  unit: string;
  status: string;
  original_status: string | null;
  attempts: number;
  urgent: boolean;
}

export async function apiItems(page: Page): Promise<ApiItem[]> {
  const r = await page.request.get('/api/results');
  expect(r.status(), 'GET /api/results').toBe(200);
  return ((await r.json()) as { items: ApiItem[] }).items;
}

async function apiItemCount(page: Page): Promise<number> {
  return (await apiItems(page)).length;
}

export async function waitFinalApi(page: Page, n: number, timeout = 90_000): Promise<ApiItem[]> {
  let items: ApiItem[] = [];
  await expect
    .poll(
      async () => {
        items = await apiItems(page);
        return items.length >= n && items.every((i) => FINAL.includes(i.status));
      },
      { timeout, intervals: [500], message: `wait ${n} final items (api)` },
    )
    .toBe(true);
  return items;
}

export function byItem(rows: Row[], item: string): Row {
  const r = rows.find((x) => x.item === item);
  expect(r, `row ${item}`).toBeTruthy();
  return r as Row;
}

export async function itemId(page: Page, itemName: string): Promise<string> {
  const it = (await apiItems(page)).find((i) => i.item_name === itemName);
  expect(it, `item ${itemName} via /api/results`).toBeTruthy();
  return (it as ApiItem).id;
}

// ----------------------------------------------------------------- override

/** Opens the override dialog for `item`, submits and returns override-error text ('' if none). */
export async function override(page: Page, item: string, status: string, reason: string): Promise<string> {
  await page.goto('/results');
  await page.locator(`[data-testid=result-row][data-item="${item}"]`).getByTestId('override-open').click();
  await page.getByTestId('override-status').selectOption(status);
  await page.getByTestId('override-reason').fill(reason);
  await page.getByTestId('override-submit').click();
  await page.waitForURL((u) => !u.search.includes('override=') || u.search.includes('err='), { timeout: 15_000 });
  await page.waitForLoadState('networkidle').catch(() => undefined);
  const err = page.getByTestId('override-error');
  if (await err.isVisible().catch(() => false)) return (await err.innerText()).trim();
  return '';
}

// --------------------------------------------------------- telemetry/report

export interface Upstream {
  upstream: string;
  state: string;
  count: string;
}

export async function telemetry(page: Page): Promise<{ pending: string; rows: Upstream[] }> {
  await page.goto('/telemetry');
  const pending = (await page.getByTestId('telemetry-pending').innerText()).trim();
  const rows = await page
    .locator('[data-testid=upstream-row]')
    .evaluateAll((els) => els.map((e) => ({ ...(e as HTMLElement).dataset }) as unknown as Upstream));
  return { pending, rows };
}

export function byPort(rows: Upstream[], port: string): Upstream {
  const r = rows.find((x) => x.upstream.trim().endsWith(`:${port}`));
  expect(r, `upstream-row :${port}`).toBeTruthy();
  return r as Upstream;
}

export interface ReportRow {
  unit: string;
  okRate: string;
  alert: string;
  total: string;
  nOk: string;
  nWarn: string;
  nAlert: string;
  nInvalid: string;
  nError: string;
}

export async function reportRows(page: Page, date?: string): Promise<Record<string, ReportRow>> {
  await page.goto(date ? `/report?date=${date}` : '/report');
  const rows = await page
    .locator('[data-testid=report-row]')
    .evaluateAll((els) => els.map((e) => ({ ...(e as HTMLElement).dataset }) as unknown as ReportRow));
  return Object.fromEntries(rows.map((r) => [r.unit, r]));
}

// ------------------------------------------------------------------- GIF UX

/** Shows a result overlay (for the GIF) and holds it briefly. */
export async function showResult(page: Page, title: string, lines: string[], holdMs = 1500): Promise<void> {
  await page
    .evaluate(
      ({ title, lines }) => {
        const old = document.getElementById('__tc_overlay');
        if (old) old.remove();
        const d = document.createElement('div');
        d.id = '__tc_overlay';
        d.style.cssText =
          'position:fixed;left:8px;right:8px;bottom:8px;z-index:99999;background:#111c;color:#fff;' +
          'font:13px/1.35 monospace;padding:8px 10px;border-radius:6px;white-space:pre-wrap;max-height:60%;overflow:hidden';
        d.textContent = `${title}\n${lines.join('\n')}`;
        document.body.appendChild(d);
      },
      { title, lines },
    )
    .catch(() => undefined);
  await page.waitForTimeout(holdMs);
}

/** Renders a plain text "terminal" page (used for docker/SQL-only evidence). */
export async function showText(page: Page, title: string, text: string, holdMs = 2500): Promise<void> {
  const esc = (s: string): string => s.replace(/&/g, '&amp;').replace(/</g, '&lt;');
  await page.setContent(
    `<html><body style="margin:0;background:#0d1117;color:#c9d1d9;font:13px/1.4 monospace">` +
      `<div style="padding:10px 14px;background:#161b22;color:#58a6ff;font-weight:bold">${esc(title)}</div>` +
      `<pre style="margin:0;padding:10px 14px;white-space:pre-wrap">${esc(text)}</pre></body></html>`,
  );
  await page.waitForTimeout(holdMs);
}

/** Highlights rows matching a selector (for the GIF). */
export async function highlight(page: Page, selector: string): Promise<void> {
  await page
    .locator(selector)
    .evaluateAll((els) => els.forEach((e) => ((e as HTMLElement).style.outline = '3px solid #f59e0b')))
    .catch(() => undefined);
}
