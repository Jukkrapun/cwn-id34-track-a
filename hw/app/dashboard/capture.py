#!/usr/bin/env python3
"""Live Training Dashboard · timelapse capture (README ขั้นที่ 4). Runs on OUR machine with Playwright.

    pip install playwright && python3 -m playwright install chromium
    python3 app/dashboard/serve.py &                                   # page on http://127.0.0.1:8766/
    python3 app/dashboard/capture.py --storage-state ~/.vast-state.json \
        --remote root@<host> --ssh-port <port> --ssh-key ~/.ssh/id_ed25519

Every 20 s (fixed schedule, no drift):
  1. Vast.ai Instances (https://cloud.vast.ai/instances/, our own storage state): reload, inject the blur
     CSS/JS (email · balance and other money amounts except $/hr prices · API keys), check that it was
     applied, screenshot -> dashboard/out/vast.jpg (+ vast.json) = panel 1. Not blurred = not saved.
  2. Dashboard page 1280 x 720 -> JPEG quality 70 -> dashboard/out/frames/<phase>_0001.jpg, 0002, ...
     only while ~/hw/PHASE (read through the agent) is `train` or `eval` (or the fixed --phase)
  3. scp of that frame to <remote>:~/evidence/evidence/live/timelapse/frames/ right away
--once takes 1 frame and exits (rehearsal). The storage state file holds our Vast.ai login: never commit it.
"""
import argparse
import json
import subprocess
import sys
import threading
import time
from datetime import datetime, timezone
from pathlib import Path

HERE = Path(__file__).resolve().parent
OUT = HERE / "out"
FRAMES = OUT / "frames"
VAST_URL = "https://cloud.vast.ai/instances/"
REMOTE_DIR = "~/evidence/evidence/live/timelapse/frames/"
MAX_FRAME_BYTES = 150 * 1024

# Injected before every Vast.ai screenshot. CSS covers the account widgets by name; the JS marks every
# text node / input that looks like an email, an API key or a money amount (prices per hour stay visible,
# the panel must show the hourly rent). Returns how many elements are blurred.
BLUR_JS = r"""
() => {
  const css = `
    [class*="balance" i], [id*="balance" i], [class*="credit" i], [id*="credit" i],
    [class*="email" i], [id*="email" i], [class*="apikey" i], [class*="api-key" i], [class*="api_key" i],
    [class*="account" i] [class*="amount" i], input[type="email"], input[type="password"],
    [data-rc-blur] { filter: blur(8px) !important; }`;
  let st = document.getElementById("rc-blur");
  if (!st) { st = document.createElement("style"); st.id = "rc-blur"; (document.head || document.documentElement).appendChild(st); }
  st.textContent = css;
  const email = /[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/i;
  const key = /\b[a-f0-9]{32,}\b|\b[A-Za-z0-9_\-]{40,}\b/;
  const money = /(\$|USD|US\$)\s?-?[\d,]+(\.\d+)?|[\d,]+(\.\d+)?\s?(USD|\$)/i;
  const hourly = /\/\s?(hr|h|hour)\b|per\s+hour/i;
  let n = 0;
  const mark = el => { if (el && !el.hasAttribute("data-rc-blur")) { el.setAttribute("data-rc-blur", "1"); } n++; };
  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  let node;
  while ((node = walker.nextNode())) {
    const t = node.nodeValue;
    if (!t || !t.trim()) continue;
    const el = node.parentElement;
    if (!el) continue;
    if (email.test(t) || key.test(t)) { mark(el); continue; }
    if (money.test(t)) {
      const ctx = (el.parentElement ? el.parentElement.textContent : t).slice(0, 160);
      if (!hourly.test(t) && !hourly.test(ctx)) mark(el);
    }
  }
  document.querySelectorAll("input, textarea").forEach(i => {
    if (email.test(i.value) || key.test(i.value) || money.test(i.value)) mark(i);
  });
  return n + document.querySelectorAll(
    '[class*="balance" i],[id*="balance" i],[class*="credit" i],[class*="email" i],[class*="apikey" i],[class*="api-key" i]').length;
}
"""

CHECK_JS = r"""
() => {
  // after blurring: no visible email / long key text may remain unblurred
  const email = /[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/i, key = /\b[a-f0-9]{32,}\b|\b[A-Za-z0-9_\-]{40,}\b/;
  const blurred = el => { for (let e = el; e; e = e.parentElement) { if (getComputedStyle(e).filter.includes("blur")) return true; } return false; };
  const w = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  let node, leaks = 0;
  while ((node = w.nextNode())) {
    const el = node.parentElement;
    if (el && (email.test(node.nodeValue) || key.test(node.nodeValue)) && el.offsetParent !== null && !blurred(el)) leaks++;
  }
  return leaks;
}
"""


def utc_now():
    return datetime.now(timezone.utc).isoformat(timespec="milliseconds").replace("+00:00", "Z")


def next_index(prefix):
    nums = [int(p.stem.split("_")[-1]) for p in FRAMES.glob(f"{prefix}_*.jpg") if p.stem.split("_")[-1].isdigit()]
    return max(nums, default=0) + 1


def ssh_opts(args):
    o = ["-o", "BatchMode=yes", "-o", "StrictHostKeyChecking=accept-new", "-o", "ConnectTimeout=10"]
    if args.ssh_key:
        o += ["-i", str(Path(args.ssh_key).expanduser())]
    return o


_PUSH_LOCK = threading.Lock()


def push_async(args, path):
    """scp in a background thread (one at a time) so a slow link never delays the 20 s frame schedule (K15)."""
    def run():
        with _PUSH_LOCK:
            try:
                msg = push(args, path)
            except Exception as exc:  # noqa: BLE001
                msg = f"scp failed {type(exc).__name__}"
            print(f"[capture] {utc_now()}   upload {path.name}: {msg}", flush=True)
    threading.Thread(target=run, daemon=True).start()
    return "upload queued"


def push(args, path):
    """Copy the frame to the rented machine right away (recorder hashes it in the next heartbeat)."""
    if not args.remote:
        return "local only"
    t = time.time()
    p = subprocess.run(["scp", "-q", "-P", str(args.ssh_port), *ssh_opts(args), str(path),
                        f"{args.remote}:{REMOTE_DIR}"], capture_output=True, text=True, timeout=40)
    return f"scp rc={p.returncode} {time.time() - t:.1f}s" + (f" {p.stderr.strip()[:120]}" if p.returncode else "")


def phase_of(page_url):
    try:
        import urllib.request
        with urllib.request.urlopen(page_url.rstrip("/") + "/state", timeout=5) as r:
            return json.loads(r.read()).get("phase")
    except Exception:
        return None


def capture_vast(vast, args):
    """Reload the Instances page, blur, verify, screenshot -> out/vast.jpg. Returns a status string."""
    try:
        vast.reload(wait_until="domcontentloaded", timeout=10_000)  # keep the 20 s frame cadence (K15 +-5 s)
        vast.wait_for_timeout(args.vast_settle_ms)
        n = vast.evaluate(BLUR_JS)
        vast.wait_for_timeout(150)
        vast.evaluate(BLUR_JS)                          # content that rendered meanwhile
        leaks = vast.evaluate(CHECK_JS)
        if leaks:
            return f"vast NOT saved: {leaks} unblurred email/key text"
        tmp = OUT / "vast.tmp.jpg"
        vast.screenshot(path=str(tmp), type="jpeg", quality=70)
        tmp.replace(OUT / "vast.jpg")
        (OUT / "vast.json").write_text(json.dumps({"captured_utc": utc_now(), "blurred_elements": n}))
        return f"vast ok ({n} blurred)"
    except Exception as exc:
        return f"vast failed: {type(exc).__name__}: {str(exc)[:120]}"


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--page", default="http://127.0.0.1:8766/", help="serve.py")
    ap.add_argument("--storage-state", type=Path, help="Playwright storage state logged in to cloud.vast.ai")
    ap.add_argument("--phase", choices=["auto", "train", "eval"], default="auto")
    ap.add_argument("--interval", type=float, default=20.0)
    ap.add_argument("--quality", type=int, default=70)
    ap.add_argument("--remote", help="user@host of the rented machine (scp target)")
    ap.add_argument("--ssh-port", type=int, default=22)
    ap.add_argument("--ssh-key")
    ap.add_argument("--vast-settle-ms", type=int, default=2500)
    ap.add_argument("--once", action="store_true")
    args = ap.parse_args()
    if args.interval != 20.0 or args.quality != 70:
        print("[capture] NOTE README fixes 20 s and JPEG quality 70", flush=True)
    try:
        from playwright.sync_api import sync_playwright
    except ImportError:
        sys.exit("pip install playwright && python3 -m playwright install chromium")
    FRAMES.mkdir(parents=True, exist_ok=True)
    if args.remote:
        subprocess.run(["ssh", "-p", str(args.ssh_port), *ssh_opts(args), args.remote, f"mkdir -p {REMOTE_DIR}"],
                       check=False, timeout=30)

    with sync_playwright() as pw:
        browser = pw.chromium.launch()
        view = {"width": 1280, "height": 720}
        dash = browser.new_context(viewport=view, device_scale_factor=1).new_page()
        dash.goto(args.page, wait_until="load")
        vast = None
        if args.storage_state:
            vast = browser.new_context(viewport=view, device_scale_factor=1,
                                       storage_state=str(args.storage_state.expanduser())).new_page()
            vast.goto(VAST_URL, wait_until="domcontentloaded", timeout=60_000)
        else:
            print("[capture] WARNING no --storage-state: panel 1 (Vast.ai) stays empty", flush=True)
        t0 = time.time()
        k = 0
        while True:
            phase = args.phase if args.phase != "auto" else phase_of(args.page)
            vs = capture_vast(vast, args) if vast else "vast skipped"
            if phase in ("train", "eval"):
                dash.wait_for_timeout(2200)              # one poll of the page after the new vast.jpg
                idx = next_index(phase)
                path = FRAMES / f"{phase}_{idx:04d}.jpg"
                dash.screenshot(path=str(path), type="jpeg", quality=args.quality, clip={"x": 0, "y": 0, **view})
                size = path.stat().st_size
                warn = f" WARNING {size // 1024} KB > 150 KB" if size > MAX_FRAME_BYTES else ""
                print(f"[capture] {utc_now()} {path.name} {size // 1024} KB{warn} · {vs} · {push_async(args, path)}",
                      flush=True)
            else:
                print(f"[capture] {utc_now()} phase={phase}: no frame · {vs}", flush=True)
            if args.once:
                break
            k += 1
            time.sleep(max(0.0, t0 + k * args.interval - time.time()))
        browser.close()


if __name__ == "__main__":
    main()
