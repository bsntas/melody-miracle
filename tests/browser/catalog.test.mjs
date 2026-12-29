// Editing bhajans in the app, several devices at once, and keeping the catalog on the device
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { acceptNoSync, BHAJANS, check, click, goTo, host, open as openApp, seed, SERIES_ID, SESSIONS, stored, toast, useBrowser, wait } from './app.mjs';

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
  return { ok: !gh.puts.length && !(await pend(p)).length && /on this device for 3 days/.test(t), t, errors: p.errors };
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
  const count = { api: 0, commit: 0, main: 0 };
  await page.context().route('https://api.github.com/repos/bsntas/melody-miracle-data/commits?**', route => {
    count.api++;
    if (state.limited) return route.fulfill({ status: 403, json: { message: 'rate limit' } });
    return route.fulfill({ json: [{ sha: state.sha, commit: { committer: { date: state.date } } }] });
  });
  await page.context().route('https://raw.githubusercontent.com/**', route => {
    count[route.request().url().includes(`/${state.sha}/`) ? 'commit' : 'main']++;
    return state.offline ? route.abort() : route.fulfill({ json: state.list });
  });
  return async () => {
    Object.assign(count, { api: 0, commit: 0, main: 0 });
    await page.reload();
    await wait(page, 1500);
    const title = await page.evaluate(() => window._app.bhajans.bhajans[0].title);
    return `${title} commit:${count.commit} main:${count.main}`;
  };
}
const forget = page => page.evaluate(() => caches.delete('melody-miracle-data'));

test('the catalog is downloaded again only when it has changed', async () => {
  const page = await openApp({ guest: true });
  const named = title => [{ ...BHAJANS[0], title }, ...BHAJANS.slice(1)];
  const state = { sha: 'c1', date: '2026-01-01T00:00:00Z', list: named('One') };
  const visit = await publicCatalog(page, state);

  await forget(page);
  assert.equal(await visit(), 'One commit:1 main:0', 'first visit');
  assert.equal(await visit(), 'One commit:0 main:0', 'unchanged: nothing is downloaded');
  Object.assign(state, { sha: 'c2', date: '2026-03-01T00:00:00Z', list: named('Two') });
  assert.equal(await visit(), 'Two commit:1 main:0', 'changed: the new one');
  assert.equal(await visit(), 'Two commit:0 main:0', 'and it is kept');

  // GitHub's hourly limit is used up
  Object.assign(state, { limited: true, list: named('Three') });
  assert.equal(await visit(), 'Three commit:0 main:1', 'main as it is');
  state.offline = true;
  assert.equal(await visit(), 'Three commit:0 main:1', 'no network: what is on the device');
  Object.assign(state, { offline: false });
  await forget(page);
  assert.equal(await visit(), 'Three commit:0 main:1', 'first visit without the API');
  Object.assign(state, { limited: false });
  assert.equal(await visit(), 'Three commit:1 main:0', 'the API is back: the exact commit');

  // A damaged copy counts as none; one from before the data moved has another commit
  await page.evaluate(async () => {
    const cache = await caches.open('melody-miracle-data');
    await cache.put('/data/bhajans.json', new Response('[{"id":', { headers: { 'x-mm-sha': 'c2' } }));
  });
  assert.equal(await visit(), 'Three commit:1 main:0', 'damaged: downloaded again');
  assert.deepEqual(page.errors, []);
});

check('a token must reach the data, and nothing else', async () => {
  const p = await openApp();
  const tries = { good: [201, 403], old: [403, 201], broad: [201, 201], bad: [401, 401] };
  let now;
  await p.context().route('https://api.github.com/repos/bsntas/*/git/blobs', route =>
    route.fulfill({ status: now[route.request().url().includes('melody-miracle-data') ? 0 : 1], json: {} }));
  const said = {};
  for (const [name, answers] of Object.entries(tries)) {
    now = answers;
    said[name] = await p.evaluate(async () => {
      const { GitHubStore } = await window.__import('github-store.js');
      return GitHubStore.testPat('t').then(() => 'ok', e => e.message);
    });
  }
  return {
    ok: said.good === 'ok' && /can't save/.test(said.old) && /change the app/.test(said.broad) && /Invalid/.test(said.bad), ...said,
  };
});

check('Add Bhajan: going back for another bhajan starts its pitch and notes afresh', async () => {
  const p = await openApp();
  await host(p);
  await click(p, '#btn-add-bhajan-live');
  await wait(p, 300);
  const pick = async (words, id) => {
    await p.fill('#mab-search', words);
    await wait(p);
    await click(p, `#mab-search-results [data-id="${id}"]`);
  };
  await pick('madhava mohana', 'madhava-mohana-harey-harey');
  await click(p, '#btn-pitch-ladies');
  await p.fill('#mab-notes', 'for the first');
  const first = await p.inputValue('#mab-pitch');
  await click(p, '#btn-mab-back');
  await pick('madhava mohana', 'madhava-mohana-harey-harey');
  const same = [await p.inputValue('#mab-pitch'), await p.inputValue('#mab-notes')];
  await click(p, '#btn-mab-back');
  await pick('raghava raghu', 'raghava-raghu-nandana');
  const other = [await p.inputValue('#mab-pitch'), await p.inputValue('#mab-notes'), await p.$$eval('#modal-add-bhajan .pitch-sugg-active', a => a.length)];
  // what the sheet offers for it when opened directly
  await click(p, '#mab-close');
  await goTo(p, '#bhajan/raghava-raghu-nandana');
  await click(p, '#mbhajan-add-to-session');
  await wait(p);
  const fresh = await p.inputValue('#mab-pitch');
  return { ok: same.join() === `${first},for the first` && other[0] === fresh && other[1] === '' && other[0] !== first, first, same, other, fresh };
});

check('a new bhajan titled in another script gets an id of its own', async () => {
  const p = await openApp();
  const add = async title => {
    await goTo(p, '#browse');
    await click(p, '#btn-new-bhajan');
    await wait(p, 300);
    await acceptNoSync(p);
    await p.fill('#mnb-title', title);
    await click(p, '#btn-mnb-submit');
    await wait(p);
    return toast(p);
  };
  await add('ॐ जय जगदीश हरे');
  await add('ॐ नमः शिवाय');
  await add('Sāī Títle');
  const again = await add('ॐ जय जगदीश हरे');
  const ids = Object.keys(await stored(p, 'mm-bhajan-overrides'));
  return { ok: ids.length === 3 && ids.every(Boolean) && ids.includes('sai-title') && /already exists/.test(again), ids, again };
});
