"""End-to-end checks using Python's standard library. Invoke via scripts/smoke.sh."""
import csv
import http.client
import json
import os
from pathlib import Path
import re
import struct
import subprocess
import time
from urllib.parse import urljoin
import zlib

COMPOSE = ["docker", "compose", "-p", "roadcount34"]
KEY = {"X-Test-Key": os.environ.get("TEST_KEY", "hw-test-key")}
LOG = Path("logs/nginx_access.log")
COOKIES = {}
STAFF, OTHER, REVIEW, ADMIN = "staff1", "staff2", "reviewer1", "admin1"


def request(path, user=None, body=None, status=200, headers=None):
    h = dict(headers or {})
    if user in COOKIES:
        h["Cookie"] = COOKIES[user]
    if isinstance(body, dict):
        h["Content-Type"] = "application/json"
        body = json.dumps(body).encode()
    conn = http.client.HTTPConnection("127.0.0.1", 3430, timeout=15)
    try:
        conn.request("GET" if body is None else "POST", path, body, h)
        res = conn.getresponse()
        data = res.read().decode()
        if res.status != status:
            raise AssertionError((path, user, res.status, "expected", status, data[:300]))
        if "application/json" in res.getheader("Content-Type", ""):
            data = json.loads(data)
        return data, res.headers
    finally:
        conn.close()


def get(path, user):
    return request("/api/" + path, user)[0]


def reset():
    request("/api/test/reset", body={}, headers=KEY)


def pause(value):
    request("/api/test/dispatcher", body={"paused": value}, headers=KEY)


def png(w=640, h=640, size=None):
    def chunk(tag, data):
        return struct.pack(">I", len(data)) + tag + data + struct.pack(">I", zlib.crc32(tag + data))
    data = b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", struct.pack(">IIBBBBB", w, h, 8, 0, 0, 0, 0))
    data += chunk(b"IDAT", zlib.compress(bytes((1 + w) * h)))
    if size:
        data += chunk(b"tEXt", b"pad\0" + b"x" * (size - len(data) - 28))
    return data + chunk(b"IEND", b"")


IMAGE = png()


def images(n, prefix="photo"):
    return [(f"{prefix}_{i}.png", IMAGE) for i in range(n)]


def submit(files, urgent=False, status=201, user=STAFF):
    boundary = "----RoadCountSmoke"
    parts = [f'--{boundary}\r\nContent-Disposition: form-data; name="urgent"\r\n\r\n{int(urgent)}\r\n'.encode()]
    for name, image in files:
        parts.append((f'--{boundary}\r\nContent-Disposition: form-data; name="files"; filename="{name}"'
                      '\r\nContent-Type: image/png\r\n\r\n').encode() + image + b"\r\n")
    parts.append(f"--{boundary}--\r\n".encode())
    data, headers = request("/api/batches", user, b"".join(parts), status,
                            {"Content-Type": f"multipart/form-data; boundary={boundary}"})
    if status == 201:
        assert data["count"] == len(files) and data["urgent"] == urgent
        return data["batch_id"]
    assert data["error"]
    if status == 429:
        assert headers["Retry-After"] == "60"


def wait_batch(batch, n, start=None):
    start = time.monotonic() if start is None else start
    while time.monotonic() - start < 60:
        rows = get("results?batch_id=" + batch, STAFF)["items"]
        if len(rows) == n and all(r["status"] in {"OK", "WARN", "ALERT", "INVALID", "ERROR"} for r in rows):
            assert time.monotonic() - start <= 60
            return sorted(rows, key=lambda r: r["seq"])
        time.sleep(.1)
    raise AssertionError(f"Batch {batch} not completed within 60 seconds")


def check_auth():
    assert get("health", None) == {"status": "ok"}
    request("/api/test/reset", body={}, status=403)
    request("/api/results", status=401)
    _, headers = request("/api/auth/login", body={"username": STAFF, "password": "wrong"}, status=401)
    assert not headers.get("Set-Cookie")
    for name, role, unit in [(STAFF, "submitter", "U1"), (OTHER, "submitter", "U2"),
                             (REVIEW, "reviewer", None), (ADMIN, "admin", None)]:
        _, headers = request("/api/auth/login", body={"username": name, "password": "Hw-test-pass"})
        assert "httponly" in headers["Set-Cookie"].lower()
        COOKIES[name] = headers["Set-Cookie"].split(";")[0]
        me = get("auth/me", name)["user"]
        assert (me["username"], me["role"], me["unit"]) == (name, role, unit)
    for path, user, marker in [("login", None, "login-submit"), ("submit", STAFF, "submit-send"),
                               ("report", REVIEW, "report-date"), ("telemetry", ADMIN, "telemetry-pending")]:
        html = request("/" + path, user)[0]
        assert html.count('data-testid="build-stamp"') == 1 and f'data-testid="{marker}"' in html
    for path, user in [("telemetry", STAFF), ("results", ADMIN), ("report", OTHER), ("submit", REVIEW)]:
        _, headers = request("/" + path, user, status=307)
        assert urljoin("http://127.0.0.1:3430", headers["Location"]) == "http://127.0.0.1:3430/login", headers
        if path != "submit":
            request("/api/" + path, user, status=403)
    submit(images(1), status=403, user=ADMIN)
    print("PASS health, 4 logins, wrong password, page/API permissions, test key")


def check_rules():
    cases = [
        ("c15_b0_t0", "OK"), ("c16_b0_t0", "WARN"), ("c17_b0_t0", "WARN"),
        ("c30_b0_t0", "WARN"), ("c31_b0_t0", "ALERT"), ("c32_b0_t0", "ALERT"),
        ("c7_b3_t0", "OK"), ("c6_b4_t0", "OK"), ("c5_b5_t0", "WARN"), ("c0_b0_t0", "OK"),
        ("c9_b0_t7", "WARN"), ("c8_b0_t8", "ALERT"), ("c7_b0_t9", "ALERT"),
        ("c5_b0_t0_a", "INVALID", 640, 319), ("c5_b0_t0_b", "OK", 640, 320),
        ("c5_b0_t0_c", "OK", 640, 321), ("c5_b0_t0_d", "INVALID", 319, 640),
        ("c2_b0_t8", "INVALID", 640, 319), ("photo", "OK"),
        ("fail2", "OK"), ("poison", "ERROR"),
    ]
    files = [(name + ".png", png(*dims)) for name, _, *dims in cases]
    rows = wait_batch(submit(files), len(files))
    for row, (name, status, *dims) in zip(rows, cases):
        assert row["item_name"] == name + ".png" and row["status"] == status, row
        assert [row["width"], row["height"]] == (dims or [640, 640])
        assert row["attempts"] == (3 if name in ("fail2", "poison") else 1)
        if status != "ERROR":
            m = re.match(r"c(\d+)_b(\d+)_t(\d+)", name)
            counts = list(map(int, m.groups())) if m else [5, 0, 0]
            assert [row[k] for k in ("car", "bus", "truck")] == counts
    assert not get("results", OTHER)["items"]
    html = request("/results", REVIEW)[0]
    assert html.count('data-testid="result-row"') == len(files)
    assert html.count('data-testid="build-stamp"') == 1
    assert html.count('data-testid="override-open"') == len(files) - 1
    print("PASS R1-R4, G7, fallback, fail2 + poison (3 attempts), results visibility")
    path = "/api/results/" + rows[0]["id"] + "/override"
    for who, n, status in [(STAFF, 10, 403), (ADMIN, 10, 403), (REVIEW, 9, 400), (REVIEW, 10, 200)]:
        request(path, who, {"new_status": "ALERT", "reason": "x" * n}, status)
    row = wait_batch(rows[0]["batch_id"], len(files))[0]
    assert (row["original_status"], row["status"]) == ("OK", "ALERT")
    report = get("report", REVIEW)
    a, b = report["rows"]
    assert a["total"] == len(files) and a["alert"] == 5 and a["invalid"] == 3 and a["error"] == 1, a
    assert b["total"] == 0 and b["okRate"] == "NA"
    data = list(csv.DictReader(get("report/csv?date=" + report["date"], REVIEW).splitlines()))
    for record, unit in zip(data, [a, b], strict=True):
        assert record["ok_rate"] == unit["okRate"] and record["date"] == report["date"]
        for field in ("unit", "total", "ok", "warn", "alert", "invalid", "error"):
            assert record[field] == str(unit[field])
    print("PASS override, original status, daily report and CSV")


def check_queue():
    reset()
    pause(True)
    submit([], status=400)
    submit(images(31), status=400)
    submit(images(6), urgent=True, status=400)
    submit([("fake.jpg", b"not a photo")], status=400)
    submit([("large.png", png(size=5242881))], status=400)
    assert not get("results", STAFF)["items"]
    normal = submit([("exact.png", png(size=5242880))] + images(9))
    first = submit(images(5, "u1"), urgent=True)
    second = submit(images(5, "u2"), urgent=True)
    assert get("telemetry", ADMIN)["pending"] == 10
    pause(False)
    rows = wait_batch(normal, 10) + wait_batch(first, 5) + wait_batch(second, 5)
    rows.sort(key=lambda r: r["seq"])
    assert [r["seq"] for r in rows] == list(range(1, 21))
    assert [r["urgent"] for r in rows] == ([True] * 4 + [False]) * 2 + [True] * 2 + [False] * 8
    assert all(r["status"] == "OK" for r in rows)
    pause(True)
    for n in [30] * 6 + [20]:
        submit(images(n))
    submit(images(1), status=429)
    submit(images(1), urgent=True)
    assert get("telemetry", ADMIN)["pending"] == 200
    print("PASS batch/file limits, 4:1 queue, capacity 200, 429 Retry-After=60 and urgent bypass")


def measured_batch(n, ports):
    start = time.monotonic()
    rows = wait_batch(submit(images(n)), n, start)
    elapsed = time.monotonic() - start
    assert all(r["status"] == "OK" for r in rows), rows
    ids = {r["request_id"]: r["upstream"] for r in rows}
    assert len(ids) == n and all(re.fullmatch("[0-9a-f]{32}", i or "") for i in ids)
    matched = {}
    with LOG.open() as log:
        for line in log:
            parts = line.rstrip().split("|")
            if parts[0] in ids:
                assert parts[5:] == ["200", "POST", "/v1/detect", "hw-34a-5rrb19"], parts
                matched[parts[0]] = parts[2]
    assert matched == ids, (matched, ids)
    counts = {p: sum(addr.endswith(":" + p) for addr in ids.values()) for p in ports}
    assert sum(counts.values()) == n and min(counts.values()) > 0, counts
    print(f"PASS {n}/{n} OK in {elapsed:.3f}s; matched {len(ids)} NGINX request IDs; final ports {counts}")
    return counts


def main():
    if not __debug__:
        raise RuntimeError("Assertions must be enabled")
    check_auth()
    reset()
    check_rules()
    check_queue()
    reset()
    counts = measured_batch(30, ["8101", "8201"])
    stats = get("telemetry", ADMIN)
    upstreams = stats["upstreams"]
    assert len(upstreams) == 2 and stats["pending"] == 0
    assert all(r["state"] == "up" for r in upstreams)
    assert {r["upstream"].split(":")[-1]: r["count"] for r in upstreams} == counts
    try:
        subprocess.run(COMPOSE + ["stop", "mock-ai-1"], check=True)
        time.sleep(10)
        running = subprocess.check_output(COMPOSE + ["ps", "--services", "--status", "running"], text=True).splitlines()
        assert "mock-ai-1" not in running and "mock-ai-0" in running
        measured_batch(20, ["8101"])
    finally:
        subprocess.run(COMPOSE + ["start", "mock-ai-1"], check=True)
    _, headers = request("/api/auth/logout", STAFF, {})
    assert "Max-Age=0" in headers["Set-Cookie"] or "1970" in headers["Set-Cookie"]
    print("PASS failover, restored mock-ai-1, logout")


if __name__ == "__main__":
    main()
