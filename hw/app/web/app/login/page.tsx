"use client";
import { useState, type FormEvent } from "react";

export default function Login() {
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  async function login(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setBusy(true);
    setError("");
    try {
      const res = await fetch("/api/auth/login", { method: "POST", body: new FormData(e.currentTarget) });
      const data = await res.json();
      if (res.ok) return location.assign(data.redirect);
      setError(data.error);
    } catch {
      setError("เชื่อมต่อระบบไม่ได้ กรุณาลองใหม่");
    }
    setBusy(false);
  }
  return <main className="panel login">
    <img src="/logo.png" alt="" width="60" height="60" />
    <h1>RoadCount</h1>
    <p>เข้าสู่ระบบนับรถ</p>
    <form onSubmit={login}>
      <label>ชื่อผู้ใช้<input name="username" autoComplete="username" data-testid="login-username" /></label>
      <label>รหัสผ่าน<input type="password" name="password" autoComplete="current-password" data-testid="login-password" /></label>
      {error && <div role="alert" data-testid="login-error">{error}</div>}
      <button disabled={busy} data-testid="login-submit">เข้าสู่ระบบ</button>
    </form>
  </main>;
}
