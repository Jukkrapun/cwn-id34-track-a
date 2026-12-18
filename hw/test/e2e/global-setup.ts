import { execFileSync } from 'node:child_process';
import path from 'node:path';

// Generates and verifies all fixture images, then checks that the stack is up.
export default async function globalSetup(): Promise<void> {
  execFileSync('python', [path.join(__dirname, 'tools', 'make_fixtures.py')], { stdio: 'inherit' });
  const res = await fetch('http://127.0.0.1:3430/api/health');
  if (res.status !== 200) {
    throw new Error(`stack not healthy: /api/health -> ${res.status}`);
  }
}
