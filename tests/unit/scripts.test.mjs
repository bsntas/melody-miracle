// The Python data scripts, run on a small made-up catalog: what was entered in the app stays
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

const SCRIPTS = fileURLToPath(new URL('../../scripts/', import.meta.url));
const video = id => ({ id, title: `Video ${id}` });
const LYRICS = 'Hari Hari Govinda Narayana\nJaya Jaya Gopala Radhe Krishna';

const markdown = title => `# ${title}

> **Source:** [Sai Rhythms](https://example.org/x)

## Details

| Field | Value |
|---|---|
| **Deity** | Krishna |
| **Language** | Hindi |
| **Raga** | Bhairavi |

## Lyrics

${LYRICS}

---
`;
const bhajan = (id, title, more = {}) => ({ id, title, deity: 'Krishna', language: 'Hindi', raga: 'Bhairavi', type: 'bhajan', lyrics: LYRICS, tags: [], ...more });

// Runs scripts in a folder of their own; returns the catalog by id
function run(catalog, scripts, files = {}) {
  const dir = mkdtempSync(path.join(tmpdir(), 'mm-'));
  try {
    const write = (name, text) => {
      mkdirSync(path.dirname(path.join(dir, name)), { recursive: true });
      writeFileSync(path.join(dir, name), text);
    };
    write('data/bhajans.json', JSON.stringify(catalog));
    write('bhajans/plain-song.md', markdown('Plain Song'));
    write('bhajans/edited-song.md', markdown('Edited Song'));
    for (const [name, text] of Object.entries(files)) write(name, text);
    for (const [script, ...args] of scripts) {
      execFileSync('python3', [script === '-c' ? script : path.join(SCRIPTS, script), ...args], {
        cwd: dir, env: { ...process.env, MELODY_DATA: dir, PYTHONDONTWRITEBYTECODE: '1' }, stdio: 'pipe',
      });
    }
    return Object.fromEntries(JSON.parse(readFileSync(path.join(dir, 'data/bhajans.json'), 'utf8')).map(b => [b.id, b]));
  } finally {
    rmSync(dir, { recursive: true });
  }
}

test('fetch-youtube keeps videos chosen in the app', () => {
  const b = run([
    bhajan('plain-song', 'Plain Song', { videos: [video('old')] }),
    bhajan('edited-song', 'Edited Song', { videos: [video('mine')], edited: ['videos'] }),
    bhajan('app-song', 'Gopala Nandana', { videos: [video('hand')] }),
  ], [['fetch-youtube.py', '--from', 'list.tsv']], { 'list.tsv': 'new1\tPlain Song\nnew2\tEdited Song\nnew3\tGopala Nandana\n' });
  const ids = id => b[id].videos.map(v => v.id).join();
  assert.equal(ids('plain-song'), 'new1');
  assert.equal(ids('edited-song'), 'mine');
  assert.equal(ids('app-song'), 'new3,hand');
});

test('fetch-youtube-lyrics keeps text entered in the app', () => {
  const words = `${LYRICS}\nVideo Line`;
  const files = Object.fromEntries(['v1', 'v2', 'v3'].map(v => [`.youtube/descriptions/${v}.json`,
    JSON.stringify({ title: v, description: `Lyrics:\n${words}\nMeaning:\nFrom the video` })]));
  const b = run([
    bhajan('plain-song', 'Plain Song', { videos: [{ id: 'v1', title: 'Plain Song' }] }),
    bhajan('edited-song', 'Edited Song', { videos: [{ id: 'v2', title: 'Edited Song' }], meaning: 'Mine', edited: ['lyrics', 'meaning'] }),
    bhajan('app-song', 'Gopala Nandana', { videos: [{ id: 'v3', title: 'Gopala Nandana' }] }),
  ], [['fetch-youtube-lyrics.py', '--offline']], files);
  assert.equal(b['plain-song'].lyrics, words);
  assert.equal(b['plain-song'].meaning, 'From the video');
  assert.equal(b['edited-song'].lyrics, LYRICS);
  assert.equal(b['edited-song'].meaning, 'Mine');
  assert.equal(b['app-song'].lyrics, LYRICS);
  assert.equal(b['app-song'].meaning, 'From the video', 'it had none');
});

test('fetch-mediacentre keeps fields edited in the app', () => {
  const post = title => JSON.stringify({
    url: 'https://example.org/p', title, audio: `https://example.org/${title}.mp3`, genre: 'Bhajans', album: '', group: '',
    meta: { sruthi_male: 'C - 1 P', tala: '8 beat', meaning: 'What the Media Centre says about it' },
  });
  const b = run([
    bhajan('plain-song', 'Plain Song'),
    bhajan('edited-song', 'Edited Song', { meaning: 'Mine', raga: 'Mine', scale: 'S R G', edited: ['meaning', 'raga', 'gents_pitch'] }),
  ], [['fetch-mediacentre.py', 'write']], { '.mediacentre/posts/a.json': post('Plain Song'), '.mediacentre/posts/b.json': post('Edited Song') });
  const { meaning, raga, scale, beat, gents_pitch, gents_pitch_western } = b['edited-song'];
  assert.match(b['plain-song'].meaning, /Media Centre/);
  assert.equal(b['plain-song'].gents_pitch_western, 'C');
  assert.deepEqual({ meaning, raga, scale }, { meaning: 'Mine', raga: 'Mine', scale: 'S R G' });
  assert.ok(!gents_pitch && !gents_pitch_western, 'emptied in the app');
  assert.match(beat, /8 Beat/, 'not edited: filled in');
});

test('transliterate-lyrics follows lyrics edited in the app', () => {
  const b = run([
    bhajan('plain-song', 'Plain Song'),
    bhajan('edited-song', 'Edited Song', { lyrics: 'Govinda', edited: ['lyrics'] }),
    bhajan('typed', 'Typed', { lyrics_native: 'मेरा', lyrics_script: 'Devanagari', edited: ['lyrics_native', 'lyrics_script'] }),
    bhajan('nepali', 'Nepali', { language: 'Nepali', lyrics: 'हरि दर्शनमा' }),
  ], [['transliterate-lyrics.py', '--offline']]);
  assert.equal(b['plain-song'].lyrics_native.split('\n').length, 2);
  assert.equal(b['edited-song'].lyrics_native.split('\n').length, 1);
  assert.equal(b.typed.lyrics_native, 'मेरा');
  assert.equal(b.nepali.lyrics_native, undefined, 'already in its own script');
});

test('a rebuild keeps app edits and app-only bhajans', () => {
  const b = run([
    bhajan('plain-song', 'Plain Song', { lyrics: 'stale' }),
    bhajan('edited-song', 'Edited Song', { lyrics: 'Mine', videos: [video('mine')], edited: ['lyrics', 'videos'] }),
    bhajan('app-song', 'Gopala Nandana'),
  ], [['build-bhajans.py'], ['add-pitch-scale.py']]);
  assert.equal(b['plain-song'].lyrics, LYRICS);
  assert.equal(b['edited-song'].lyrics, 'Mine');
  assert.equal(b['edited-song'].videos[0].id, 'mine');
  assert.equal(b['app-song'].title, 'Gopala Nandana');
});

test('fetch-sairhythms leaves a bhajan added in the app alone', () => {
  // Nothing is fetched: the site is out of reach, and a known bhajan isn't asked for
  const b = run([bhajan('app-song', 'Gopala Nandana', { lyrics: 'Mine' })], [['fetch-sairhythms.py', 'app-song']]);
  assert.equal(b['app-song'].lyrics, 'Mine');
});

test('fetch-sairhythms --force keeps app edits', () => {
  const merge = "import sys, importlib.util as u; sys.path.insert(0, sys.argv[1]); s = u.spec_from_file_location('f', sys.argv[1] + 'fetch-sairhythms.py'); m = u.module_from_spec(s); s.loader.exec_module(m); m.merge_into_catalog(['plain-song', 'edited-song'])";
  const b = run([
    bhajan('plain-song', 'Plain Song', { lyrics: 'stale' }),
    bhajan('edited-song', 'Edited Song', { lyrics: 'Mine', edited: ['lyrics'] }),
  ], [['-c', merge, SCRIPTS]]);
  assert.equal(b['plain-song'].lyrics, LYRICS);
  assert.equal(b['edited-song'].lyrics, 'Mine');
  assert.deepEqual(b['edited-song'].edited, ['lyrics']);
});
