import './browser-globals.mjs';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { BhajanStore, applyBhajanEdits, catalogText, mergeBhajan, seriesPath } from '../../js/store.js';

const BHAJANS = JSON.parse(readFileSync(new URL('../fixtures/bhajans.json', import.meta.url), 'utf8'));

function catalog(list) {
  const store = new BhajanStore();
  store._setCatalog(structuredClone(list), Date.now());
  return store;
}

test('search finds a title however it is spelt', () => {
  const store = catalog([
    { id: 'a', title: 'Eshwara Nandana Gajanana', deity: 'Ganesha' },
    { id: 'b', title: 'Vittala Panduranga', deity: 'Vittala' },
    { id: 'c', title: 'Shree Rama Jaya Rama', deity: 'Rama' },
  ]);
  const first = q => store.search(q)[0]?.id;
  assert.equal(first('ishwar nandan'), 'a');
  assert.equal(first('vitthala'), 'b');
  assert.equal(first('sri ram jay ram'), 'c');
  assert.equal(store.search('zzzzqqq').length, 0);
});

test('every bhajan is found by its own title', () => {
  const store = catalog(BHAJANS);
  const missed = BHAJANS.filter(b => !store.search(b.title).slice(0, 5).some(x => x.title === b.title)).map(b => b.title);
  assert.deepEqual(missed, []);
});

test('the catalog as text: one line per bhajan, nothing lost', () => {
  const text = catalogText(BHAJANS);
  assert.equal(text.trim().split('\n').length, BHAJANS.length + 2);
  assert.deepEqual(JSON.parse(text), BHAJANS);
});

test('merging: each side keeps what only it changed', () => {
  const base = { id: 'x', title: 'T', raga: 'Old', meaning: '', tags: ['a', 'b'] };
  const conflicts = [];
  const merged = mergeBhajan(base,
    { ...base, raga: 'Theirs', tags: ['a', 'b', 'theirs'] },
    { ...base, meaning: 'Mine', tags: ['b', 'mine'] }, conflicts);
  assert.equal(merged.raga, 'Theirs');
  assert.equal(merged.meaning, 'Mine');
  assert.deepEqual([...merged.tags].sort(), ['b', 'mine', 'theirs']);
  assert.deepEqual(conflicts, []);
});

test('merging: the same field changed by both is ours, and is reported', () => {
  const base = { id: 'x', title: 'T', raga: 'Old' };
  const conflicts = [];
  assert.equal(mergeBhajan(base, { ...base, raga: 'Theirs' }, { ...base, raga: 'Mine' }, conflicts).raga, 'Mine');
  assert.equal(conflicts.length, 1);
});

test('an edit touches no other bhajan', () => {
  const [a, ...rest] = BHAJANS;
  const { list, changed } = applyBhajanEdits(structuredClone(BHAJANS), { [a.id]: { base: a, bhajan: { ...a, meaning: 'New' } } });
  assert.ok(changed);
  assert.equal(list.find(b => b.id === a.id).meaning, 'New');
  assert.deepEqual(list.filter(b => b.id !== a.id), rest);
});

test("a series' file keeps the breaks between words, and the name it started with", () => {
  assert.equal(seriesPath({ name: 'Weekend Bhajans E-City HSR' }), 'data/series/weekend-bhajans-e-city-hsr.json');
  assert.equal(seriesPath({ name: 'Renamed', file: 'Thursday Satsang' }), 'data/series/thursday-satsang.json');
});
