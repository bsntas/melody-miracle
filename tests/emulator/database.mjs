// Firebase's own database emulator, with this app's rules. Needs Java; the emulator is
// downloaded once into node_modules/.cache.
import { initializeTestEnvironment } from '@firebase/rules-unit-testing';
import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:net';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '../..');
export const CACHE = path.join(ROOT, 'node_modules/.cache/melody-miracle');
const VERSION = '4.11.2';
const SHA256 = 'b70d99344caf17c98b6f910fa8f6edf32a7c016cb1035e8915f70d38901eb97f';
const URL_ = `https://storage.googleapis.com/firebase-preview-drop/emulator/firebase-database-emulator-v${VERSION}.jar`;

export const wait = ms => new Promise(done => setTimeout(done, ms));

async function download() {
  const file = path.join(CACHE, `database-${VERSION}.jar`);
  if (existsSync(file)) return file;
  const res = await fetch(URL_);
  if (!res.ok) throw new Error(`Could not download the emulator: ${res.status}`);
  const jar = Buffer.from(await res.arrayBuffer());
  if (createHash('sha256').update(jar).digest('hex') !== SHA256) throw new Error('The emulator is not the expected file');
  mkdirSync(CACHE, { recursive: true });
  writeFileSync(file, jar);
  return file;
}

const freePort = () => new Promise(done => {
  const server = createServer().listen(0, '127.0.0.1', () => {
    const { port } = server.address();
    server.close(() => done(port));
  });
});

// Returns { env, stop }
export async function startDatabase() {
  const [jar, port] = [await download(), await freePort()];
  const java = spawn('java', ['-jar', jar, '--host', '127.0.0.1', '--port', String(port)], { stdio: 'ignore' });
  let failed = null;
  java.on('error', e => { failed = e; });
  const rules = readFileSync(path.join(ROOT, 'firebase-access-rules.json'), 'utf8');
  for (let i = 0; ; i++) {
    await wait(500);
    if (failed) throw failed;
    try {
      const env = await initializeTestEnvironment({ projectId: 'demo-melody', database: { host: '127.0.0.1', port, rules } });
      return { env, stop: async () => { await env.cleanup().catch(() => {}); java.kill(); } };
    } catch (e) {
      if (i > 60) { java.kill(); throw e; }
    }
  }
}
