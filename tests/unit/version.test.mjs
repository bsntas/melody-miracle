import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { nextVersion, problems, versionedFiles } from '../../scripts/bump.mjs';

test('one version everywhere', () => assert.deepEqual(problems(), []));

test('the service worker keeps every file the app loads', () => {
  const sw = readFileSync(new URL('../../sw.js', import.meta.url), 'utf8');
  const listed = [...sw.slice(sw.indexOf('const CODE = ['), sw.indexOf('];')).matchAll(/'(.+)'/g)].map(m => m[1]);
  assert.deepEqual(listed.sort(), ['css/style.css', ...versionedFiles().filter(f => f.startsWith('js/'))].sort());
});

test('the next version', () => {
  const now = new Date('2026-12-29T10:00:00Z');
  assert.equal(nextVersion('20261228.4', now), '20261229.1');
  assert.equal(nextVersion('20261229.9', now), '20261229.10');
  assert.equal(nextVersion('20261230.1', now), '20261230.2');
});
