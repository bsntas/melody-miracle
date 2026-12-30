import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

const read = file => readFileSync(new URL(`../../${file}`, import.meta.url), 'utf8');
const html = read('index.html'), css = read('css/style.css');

test('every label in index.html names its field', () => {
  const ids = new Set([...html.matchAll(/\bid="([^"]+)"/g)].map(m => m[1]));
  const wrong = [...html.matchAll(/<label class="form-label"[^>]*>/g)].map(m => m[0]).filter(tag => !ids.has(tag.match(/for="([^"]+)"/)?.[1]));
  assert.deepEqual(wrong, []);
  const groups = [...html.matchAll(/aria-labelledby="([^"]+)"/g)].map(m => m[1]).filter(id => !ids.has(id));
  assert.deepEqual(groups, []);
});

test('every CSS variable used without a fallback is defined', () => {
  const defined = new Set([...`${css}${html}`.matchAll(/(--[\w-]+)\s*:/g)].map(m => m[1]));
  const missing = [...new Set([...css.matchAll(/var\((--[\w-]+)\)/g)].map(m => m[1]))].filter(name => !defined.has(name));
  assert.deepEqual(missing, []);
});
