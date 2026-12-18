"use client";
import { useState, type FormEvent } from "react";

export default function Submit() {
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [count, setCount] = useState(0);
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setBusy(true);
    setError("");
    const form = new FormData(e.currentTarget);
    if (!count) form.delete("files");
    try {
      const res = await fetch("/api/batches", { method: "POST", body: form });
      if (res.ok) return location.assign("/results");
      const data = await res.json();
      setError(data.error + (data.retryAfter ? " ลองอีกครั้งใน " + data.retryAfter + " วินาที" : ""));
    } catch {
      setError("ส่งชุดภาพไม่ได้ กรุณาลองใหม่");
    }
    setBusy(false);
  }
  return <main className="panel">
    <h1>ส่งภาพนับรถ</h1>
    <p>เลือกภาพ JPG หรือ PNG ได้สูงสุด 30 ภาพ ขนาดไม่เกิน 5 MB ต่อภาพ</p>
    <form onSubmit={submit}>
      <label>ภาพที่ต้องการส่ง
        <input type="file" name="files" multiple accept=".jpg,.jpeg,.png" data-testid="submit-files"
          onChange={e => setCount(e.target.files?.length ?? 0)} />
      </label>
      <label><input type="checkbox" name="urgent" data-testid="submit-urgent" /> ชุดด่วน (สูงสุด 5 ภาพ)</label>
      {error && <div role="alert" data-testid="submit-error">{error}</div>}
      <button disabled={busy} data-testid="submit-send">{busy ? "กำลังส่ง…" : "ส่งตรวจ"} · {count} ภาพ</button>
    </form>
  </main>;
}
