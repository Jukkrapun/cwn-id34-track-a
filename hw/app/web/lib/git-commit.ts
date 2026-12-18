// Short commit id for build-stamp (FR-14 · DESIGN build-stamp).
// Order: GIT_SHA build arg (when set) → .git mounted by docker-compose at /app/.git (read-only).
// Reads HEAD and refs directly, so the image needs no git binary.

import fs from "node:fs";
import path from "node:path";

const SHA_RE = /^[0-9a-f]{40,64}$/i;

function readText(file: string): string | null {
  try {
    return fs.readFileSync(file, "utf8").trim();
  } catch {
    return null;
  }
}

/** `.git` may be a file `gitdir: <path>` (worktree/submodule). */
function resolveGitDir(dir: string): string | null {
  try {
    if (fs.statSync(dir).isDirectory()) return dir;
    const m = /^gitdir:\s*(.+)$/m.exec(fs.readFileSync(dir, "utf8"));
    return m ? path.resolve(path.dirname(dir), m[1].trim()) : null;
  } catch {
    return null;
  }
}

function commonDir(gitDir: string): string {
  const c = readText(path.join(gitDir, "commondir"));
  return c ? path.resolve(gitDir, c) : gitDir;
}

function readRef(gitDir: string, ref: string): string | null {
  for (const dir of [gitDir, commonDir(gitDir)]) {
    const loose = readText(path.join(dir, ref));
    if (loose && SHA_RE.test(loose)) return loose;
    const packed = readText(path.join(dir, "packed-refs"));
    if (!packed) continue;
    for (const line of packed.split("\n")) {
      const [sha, name] = line.trim().split(" ");
      if (name === ref && SHA_RE.test(sha)) return sha;
    }
  }
  return null;
}

function fromGitDir(candidate: string): string | null {
  const gitDir = resolveGitDir(candidate);
  if (!gitDir) return null;
  const head = readText(path.join(gitDir, "HEAD"));
  if (!head) return null;
  const m = /^ref:\s*(.+)$/.exec(head);
  const sha = m ? readRef(gitDir, m[1].trim()) : head;
  return sha && SHA_RE.test(sha) ? sha.slice(0, 7) : null;
}

export function shortCommit(): string {
  const fromEnv = process.env.GIT_SHA?.trim();
  if (fromEnv && fromEnv !== "unknown") return fromEnv.slice(0, 7);
  const candidates = [process.env.GIT_DIR, "/app/.git", path.join(process.cwd(), ".git")].filter(
    (d): d is string => !!d,
  );
  for (const candidate of candidates) {
    const sha = fromGitDir(candidate);
    if (sha) return sha;
  }
  return "unknown";
}
