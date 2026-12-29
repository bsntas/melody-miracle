// The app's version: one string, in sw.js (VERSION) and in every ?v=.
//
//   npm run bump                      set the next version (YYYYMMDD.N, UTC date)
//   npm run check:version             are they all the same?
//   … -- --base origin/main           and: has it changed, if the app's files have?
import { execFileSync } from 'node:child_process';
import { readFileSync, readdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const VERSION = /const VERSION = '([^']*)'/;
const QUERY = /\?v=([\w.]+)/g;
// What the service worker keeps, so a change goes unseen until the version changes
const SHELL = ['index.html', 'manifest.json', 'favicon.png', 'sw.js', 'css', 'js', 'icons'];

const read = f => readFileSync(path.join(ROOT, f), 'utf8');

// Files that hold a version
export function versionedFiles() {
  const js = dir => readdirSync(path.join(ROOT, dir), { withFileTypes: true })
    .flatMap(e => (e.isDirectory() ? js(`${dir}/${e.name}`) : e.name.endsWith('.js') ? [`${dir}/${e.name}`] : []));
  return ['index.html', ...js('js')];
}

export const currentVersion = () => VERSION.exec(read('sw.js'))[1];

export function nextVersion(current, now = new Date()) {
  const today = now.toISOString().slice(0, 10).replaceAll('-', '');
  const [day, n] = current.split('.');
  // Never go back: another device's clock, or a merge, may have put it ahead
  return day >= today ? `${day}.${Number(n) + 1}` : `${today}.1`;
}

export function problems(base = null) {
  const version = currentVersion();
  const found = [];
  for (const f of versionedFiles()) {
    const text = read(f);
    for (const [, v] of text.matchAll(QUERY)) if (v !== version) found.push(`${f}: ?v=${v}, but sw.js has ${version}`);
    for (const [, from] of text.matchAll(/^(?:import|export)[^'"]*from '(\.[^']*)'/gm)) {
      if (!from.includes('?v=')) found.push(`${f}: ${from} is imported without ?v=`);
    }
  }
  if (base) {
    const git = (...args) => execFileSync('git', args, { cwd: ROOT, encoding: 'utf8' });
    const from = git('merge-base', base, 'HEAD').trim();
    const changed = git('diff', '--name-only', from, '--', ...SHELL).trim();
    const old = VERSION.exec(git('show', `${from}:sw.js`))?.[1];
    if (changed && old === version) found.push(`still ${version}, but these changed:\n  ${changed.replaceAll('\n', '\n  ')}`);
  }
  return found;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2);
  if (args.includes('--check')) {
    const i = args.indexOf('--base');
    const found = problems(i < 0 ? null : args[i + 1]);
    if (found.length) {
      console.error(`${found.join('\n')}\nRun: npm run bump`);
      process.exit(1);
    }
    console.log(`Version ${currentVersion()} everywhere`);
  } else {
    const version = nextVersion(currentVersion());
    for (const f of versionedFiles()) writeFileSync(path.join(ROOT, f), read(f).replace(QUERY, `?v=${version}`));
    writeFileSync(path.join(ROOT, 'sw.js'), read('sw.js').replace(VERSION, `const VERSION = '${version}'`));
    console.log(`Version ${version}`);
  }
}
