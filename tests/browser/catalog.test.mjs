// Editing bhajans in the app, several devices at once, and keeping the catalog on the device
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { BHAJANS, check, click, goTo, open as openApp, seed, SERIES_ID, SESSIONS, toast, useBrowser, wait } from './app.mjs';

useBrowser();

// GitHub, as far as the catalog goes. `down`: unreachable; `onPut`: someone else commits
// just before; `loseReply`: the commit is made but its answer never arrives.
class GitHub {
  list = structuredClone(BHAJANS);
  v = 1;
  puts = [];
  down = false;
  onPut = null;
  loseReply = false;

  get(id) {
    return this.list.find(b => b.id === id);
  }

  async attach(page) {
    await page.context().route('https://api.github.com/**', route => this.answer(route));
  }

  answer(route) {
    const request = route.request(),
      url = request.url(),
      put = request.method() === 'PUT';
    if (this.down) return route.abort();
    if (url.includes('/contents/data?'))
      return route.fulfill({ json: [{ path: 'data/bhajans.json', sha: `v${this.v}` }] });
    if (url.endsWith(`/git/blobs/v${this.v}`)) return route.fulfill({ json: this.list });
    if (url.includes('/contents/data/bhajans.json') && put) return this.commit(route, JSON.parse(request.postData()));
    if (url.includes('/contents/data/series/')) {
      return route.fulfill({
        json: put
          ? { content: { sha: 's' } }
          : { sha: 's1', content: Buffer.from(JSON.stringify(SESSIONS)).toString('base64') },
      });
    }
    return route.fulfill({ status: 404, json: {} });
  }

  commit(route, body) {
    if (this.onPut) {
      this.onPut();
      this.onPut = null;
      this.v++;
    }
    if (body.sha !== `v${this.v}`) return route.fulfill({ status: 409, json: { message: 'does not match' } });
    this.list = JSON.parse(Buffer.from(body.content, 'base64').toString());
    this.v++;
    this.puts.push(body.message);
    if (this.loseReply) {
      this.loseReply = false;
      return route.abort();
    }
    return route.fulfill({ json: { commit: { sha: `c${this.v}`, committer: { date: new Date().toISOString() } } } });
  }
}

// One person's device, connected to that GitHub
async function device(gh, { sync = true } = {}) {
  const data = seed();
  if (sync) {
    data['melody-miracle'].series[SERIES_ID].sync = true;
    data['melody-miracle'].series_pat = { [SERIES_ID]: 'fake' };
  }
  const page = await openApp({ data, viewport: { width: 1000, height: 800 } });
  await gh.attach(page);
  await wait(page, 400);
  return page;
}

const passNoSync = async page => {
  if (!(await page.isVisible('#btn-mnopat-ok'))) return;
  await click(page, '#btn-mnopat-ok');
  await wait(page, 200);
};
const editForm = async (page, id) => {
  await page.evaluate(h => {
    location.hash = h;
  }, `#bhajan/${id}`);
  await wait(page, 300);
  await click(page, '#mbhajan-edit');
  await wait(page, 300);
  await passNoSync(page);
  await page.waitForSelector('#modal-new-bhajan:not(.hidden)');
};
const set = (page, values) =>
  page.evaluate(v => {
    for (const id in v) document.getElementById(id).value = v[id];
  }, values);
const add = async (page, title, lyrics) => {
  await goTo(page, '#browse');
  await click(page, '#btn-new-bhajan');
  await wait(page, 300);
  await passNoSync(page);
  await set(page, { 'mnb-title': title, 'mnb-lyrics': lyrics });
};
const pend = page =>
  page.evaluate(() =>
    Object.entries(JSON.parse(localStorage['mm-bhajan-overrides'] || '{}'))
      .filter(([, e]) => e.pending)
      .map(([id]) => id),
  );
// Until everything is uploaded
const idle = async page => {
  for (let i = 0; i < 60; i++) {
    await wait(page, 200);
    if (!(await pend(page)).length) break;
  }
  await wait(page, 200);
};
const save = async (page, ms) => {
  await click(page, '#btn-mnb-submit');
  await (ms ? wait(page, ms) : idle(page));
};
// Every other bhajan is as it was
const others = (gh, ids) => {
  const rest = list => JSON.stringify(list.filter(b => !ids.includes(b.id)));
  return rest(BHAJANS) === rest(gh.list);
};
const A = 'aao-aao-nandalala',
  B = 'aa-gyen-baba-ji';

check("two devices' edits are both kept", async () => {
  const gh = new GitHub(),
    p = await device(gh),
    q = await device(gh);
  await editForm(p, A);
  await set(p, { 'mnb-meaning': 'M from P' });
  await save(p);
  await editForm(q, B);
  await set(q, { 'mnb-meaning': 'M from Q' });
  await save(q); // stale Q
  await editForm(q, A);
  await set(q, { 'mnb-raga': 'Raga Q' });
  await save(q);
  return {
    am: gh.get(A).meaning.slice(0, 20),
    bm: gh.get(B).meaning.slice(0, 20),
    r: gh.get(A).raga,
    o: others(gh, [A, B]),
    ok:
      gh.get(A).meaning === 'M from P' &&
      gh.get(B).meaning === 'M from Q' &&
      gh.get(A).raga === 'Raga Q' &&
      others(gh, [A, B]) &&
      gh.list.length === BHAJANS.length,
    puts: gh.puts,
    t: await toast(q),
    errors: [...p.errors, ...q.errors],
  };
});

check("the same field changed by both: this device's wins, and it says so", async () => {
  const gh = new GitHub(),
    p = await device(gh);
  await editForm(p, A);
  gh.get(A).meaning = 'Theirs';
  gh.get(A).videos = [...(gh.get(A).videos || []), { id: 'ABCDEFGHIJK', title: 'new' }];
  gh.v++;
  await set(p, { 'mnb-meaning': 'Mine' });
  await p.evaluate(() => {
    document.querySelector('#mnb-videos .mnb-remove').click();
  });
  await save(p);
  const v = gh.get(A).videos.map(x => x.id),
    o = BHAJANS.find(b => b.id === A).videos.map(x => x.id);
  return {
    ok:
      gh.get(A).meaning === 'Mine' &&
      v.includes('ABCDEFGHIJK') &&
      v.length === o.length &&
      /Someone else/.test(await toast(p)),
    t: await toast(p),
    errors: p.errors,
  };
});

check('a commit in between is merged, not overwritten', async () => {
  const gh = new GitHub(),
    p = await device(gh);
  gh.onPut = () => {
    gh.get(B).raga = 'Raced';
  };
  await editForm(p, A);
  await set(p, { 'mnb-meaning': 'Mine' });
  await save(p);
  return {
    r: gh.get(B).raga,
    m: gh.get(A).meaning.slice(0, 20),
    pu: gh.puts,
    pe: await pend(p),
    t: await toast(p),
    ok: gh.get(B).raga === 'Raced' && gh.get(A).meaning === 'Mine' && gh.puts.length === 1 && !(await pend(p)).length,
    errors: p.errors,
  };
});

check('an edit made offline is uploaded later', async () => {
  const gh = new GitHub(),
    p = await device(gh);
  gh.down = true;
  await editForm(p, A);
  await set(p, { 'mnb-meaning': 'Offline 1' });
  await save(p, 800);
  const t = await toast(p);
  await editForm(p, A);
  await set(p, { 'mnb-raga': 'Offline 2' });
  await save(p, 800);
  const q = await pend(p);
  gh.get(A).tempo = 'Fast';
  gh.get(B).raga = 'Elsewhere';
  gh.v++;
  gh.down = false;
  await p.reload();
  await p.waitForTimeout(1500);
  await idle(p);
  const g = gh.get(A);
  return {
    ok:
      /kept on this device/.test(t) &&
      q.length === 1 &&
      g.meaning === 'Offline 1' &&
      g.raga === 'Offline 2' &&
      g.tempo === 'Fast' &&
      gh.get(B).raga === 'Elsewhere' &&
      !(await pend(p)).length,
    t,
    puts: gh.puts,
    errors: p.errors,
  };
});

check('new bhajans: a taken id gets a number, a lost reply adds no copy', async () => {
  const gh = new GitHub(),
    p = await device(gh);
  await add(p, 'Zz Test Song', 'mine');
  gh.list.push({ id: 'zz-test-song', title: 'Zz Test Song', lyrics: 'theirs' });
  gh.v++;
  await save(p);
  const x = gh.list.filter(b => b.id.startsWith('zz-test-song')).map(b => [b.id, b.lyrics]); // lost reply on an add must not duplicate
  gh.loseReply = true;
  await add(p, 'Yy Lost Reply', 'one');
  await save(p, 1500);
  await p.evaluate(() => window.dispatchEvent(new Event('online')));
  await idle(p);
  const y = gh.list.filter(b => b.id.startsWith('yy-lost')).length;
  return {
    pe: await pend(p),
    o: others(gh, ['zz-test-song', 'zz-test-song-2', 'yy-lost-reply']),
    t: await toast(p),
    ok:
      JSON.stringify(x) === '[["zz-test-song","theirs"],["zz-test-song-2","mine"]]' &&
      y === 1 &&
      !(await pend(p)).length &&
      others(gh, ['zz-test-song', 'zz-test-song-2', 'yy-lost-reply']),
    x,
    y,
    errors: p.errors,
  };
});

check('a second edit during the upload of the first', async () => {
  const gh = new GitHub(),
    p = await device(gh);
  await editForm(p, A);
  await set(p, { 'mnb-meaning': 'one' });
  await save(p, 20);
  await editForm(p, A);
  await set(p, { 'mnb-raga': 'two' });
  await save(p);
  const g = gh.get(A);
  return {
    ok: g.meaning === 'one' && g.raga === 'two' && !(await pend(p)).length,
    n: gh.puts.length,
    errors: p.errors,
  };
});

check('without sync an edit stays on the device', async () => {
  const gh = new GitHub(),
    p = await device(gh, { sync: false });
  await editForm(p, A);
  await set(p, { 'mnb-meaning': 'local' });
  await save(p, 800);
  const t = await toast(p);
  return { ok: !gh.puts.length && !(await pend(p)).length && /session only/.test(t), t, errors: p.errors };
});

check('opening a bhajan in the form and saving it changes nothing', async () => {
  const gh = new GitHub(),
    p = await device(gh);
  const ids = BHAJANS.filter((_, i) => i % 12 === 0).map(b => b.id);
  const bad = await p.evaluate(async ids => {
    const S = await window.__import('store.js');
    const orig = S.BhajanStore.prototype.recordLocalEdit;
    const bad = [];
    S.BhajanStore.prototype.recordLocalEdit = function (o, e) {
      const f = [];
      for (const k of new Set([...Object.keys(o), ...Object.keys(e)])) {
        const m = S.mergeBhajan({ [k]: o[k] }, { [k]: '#' }, { [k]: e[k] });
        if (m[k] !== '#') f.push(k);
      }
      if (f.length) bad.push([o.id, ...f]);
      return e;
    };
    for (const id of ids) {
      location.hash = '#bhajan/' + encodeURIComponent(id);
      await new Promise(r => setTimeout(r, 8));
      document.getElementById('mbhajan-edit').click();
      await new Promise(r => setTimeout(r, 8));
      if (document.getElementById('modal-new-bhajan').classList.contains('hidden')) {
        bad.push([id, 'NOT OPEN']);
        continue;
      }
      document.getElementById('btn-mnb-submit').click();
      await new Promise(r => setTimeout(r, 2));
    }
    S.BhajanStore.prototype.recordLocalEdit = orig;
    return bad;
  }, ids);
  return {
    ok: !bad.length && !gh.puts.length,
    tested: ids.length,
    bad: bad.slice(0, 5),
    n: bad.length,
    errors: p.errors,
  };
});

// The public side of GitHub: which commit the catalog is at, and its text
async function publicCatalog(page, state) {
  const count = { api: 0, raw: 0, page: 0 };
  await page.context().route('https://api.github.com/repos/*/*/commits?**', route => {
    count.api++;
    if (state.limited) return route.fulfill({ status: 403, json: { message: 'rate limit' } });
    return route.fulfill({ json: [{ sha: state.sha, commit: { committer: { date: state.date } } }] });
  });
  await page.context().route('https://raw.githubusercontent.com/**', route => {
    count.raw++;
    return route.fulfill({ json: state.list });
  });
  await page.context().route('http://localhost:*/data/bhajans.json', route => {
    count.page++;
    return state.offline ? route.abort()
      : route.fulfill({ json: state.list, headers: { 'last-modified': new Date(state.deployed).toUTCString() } });
  });
  const visit = async () => {
    Object.assign(count, { api: 0, raw: 0, page: 0 });
    await page.reload();
    await wait(page, 1500);
    const title = await page.evaluate(() => window._app.bhajans.bhajans[0].title);
    return `${title} api:${count.api} raw:${count.raw} page:${count.page}`;
  };
  return visit;
}

test('the catalog is downloaded again only when it has changed', async () => {
  const page = await openApp({ guest: true });
  const named = title => [{ ...BHAJANS[0], title }, ...BHAJANS.slice(1)];
  const state = { sha: 'c1', date: '2026-01-01T00:00:00Z', deployed: '2026-01-02T00:00:00Z', list: named('One') };
  const visit = await publicCatalog(page, state);

  assert.equal(await visit(), 'One api:1 raw:0 page:1', 'first visit: the deployed copy');
  state.deployed = '2026-02-01T00:00:00Z';
  assert.equal(await visit(), 'One api:1 raw:0 page:0', 'deployed again, catalog unchanged: nothing is downloaded');

  Object.assign(state, { sha: 'c2', date: '2026-03-01T00:00:00Z', list: named('Two') });
  assert.equal(await visit(), 'Two api:1 raw:1 page:0', 'changed: the new one');
  assert.equal(await visit(), 'Two api:1 raw:0 page:0', 'and it is kept');

  // GitHub's hourly limit is used up: the deployed copy, if it is newer
  Object.assign(state, { limited: true, list: named('Three'), deployed: '2026-02-15T00:00:00Z' });
  assert.equal(await visit(), 'Two api:1 raw:0 page:1', 'an older deployed copy is not used');
  state.deployed = '2026-04-01T00:00:00Z';
  assert.equal(await visit(), 'Three api:1 raw:0 page:1', 'a newer one is');

  // No network at all
  Object.assign(state, { offline: true });
  assert.equal(await visit(), 'Two api:1 raw:0 page:1', 'offline: what is on the device');

  // A damaged copy counts as none
  Object.assign(state, { offline: false, limited: false });
  await page.evaluate(async () => {
    const cache = await caches.open('melody-miracle-data');
    await cache.put('/data/bhajans.json', new Response('[{"id":', { headers: { 'x-mm-sha': 'c2' } }));
  });
  assert.equal(await visit(), 'Three api:1 raw:0 page:1', 'damaged: downloaded again');
  assert.deepEqual(page.errors, []);
});
