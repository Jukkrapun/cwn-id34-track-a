import Link from "next/link";
import { cookies } from "next/headers";
import { can, homeFor, type SessionUser } from "../lib/access";
import { readSessionToken, SESSION_COOKIE } from "../lib/auth";
import { shortCommit } from "../lib/git-commit";
import "./style.css";

export const metadata = { title: "RoadCount · ระบบนับรถ" };

function buildStamp(): string {
  const mode = process.env.AI_MODE || "mock";
  const sha = shortCommit();
  const parts = [process.env.STUDENT_TAG || "hw-34a-5rrb19", `AI_MODE=${mode}`, sha, new Date().toISOString()];
  if (mode === "gpu") parts.push(`vast:${process.env.VAST_INSTANCE_ID ?? ""}`);
  return parts.join(" · ");
}

function NavBar({ user }: { user: SessionUser }) {
  const links: Array<[string, string]> = [];
  if (can(user, "submit")) links.push(["/submit", "ส่งงาน"]);
  if (can(user, "results")) links.push(["/results", "ผล"]);
  if (can(user, "report")) links.push(["/report", "รายงานรายวัน"]);
  if (can(user, "telemetry")) links.push(["/telemetry", "สถานะระบบ"]);
  return (
    <header style={{ display: "flex", alignItems: "center", gap: 16, padding: "8px 16px", borderBottom: "1px solid #e2e8f0" }}>
      <Link href={homeFor(user.role)} style={{ display: "flex", alignItems: "center", gap: 8, color: "inherit", textDecoration: "none" }}>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src="/logo.png" alt="RoadCount" width={32} height={32} />
        <strong>RoadCount</strong>
      </Link>
      <nav style={{ display: "flex", gap: 12, flex: 1 }}>
        {links.map(([href, label]) => (
          <Link key={href} href={href}>
            {label}
          </Link>
        ))}
      </nav>
      <span style={{ color: "#475569" }}>
        {user.username} · {user.role}
        {user.unit ? ` · ${user.unit}` : ""}
      </span>
      <form method="post" action="/api/auth/logout">
        <button type="submit" className="secondary">
          ออกจากระบบ
        </button>
      </form>
    </header>
  );
}

export default async function Layout({ children }: { children: React.ReactNode }) {
  const user = readSessionToken((await cookies()).get(SESSION_COOKIE)?.value);
  return <html lang="th">
    <body>
      {user && <NavBar user={user} />}
      {children}
      <footer data-testid="build-stamp">{buildStamp()}</footer>
    </body>
  </html>;
}
