#!/usr/bin/env python3
"""Add the Sri Sathya Sai Media Centre's bhajan recordings to the catalog.

sssmediacentre.org's Listen library holds official Prasanthi Mandir recordings
(dated, with the singers), A Bhajan A Day, bhajan albums and Bhajan Tutor
lessons, each with deity, raga, tala, tempo, sruthi and often a meaning.

    python scripts/fetch-mediacentre.py crawl     # walk the sitemap, fetch likely posts
    python scripts/fetch-mediacentre.py write     # match posts and write them out
    python scripts/fetch-mediacentre.py write --dry-run

crawl is polite (1 request a second, as the site's robots.txt asks) and
resumable: the sitemap and every fetched post are cached in .mediacentre/, so
a re-run only fetches what is new. Only posts whose URL already looks like a
catalog title are fetched.

write matches each post's title to a bhajan and records, per bhajan:
  - a "## Media Centre" section in the markdown ("- **Prasanthi Mandir**
    (18 Oct 2005 · Students): [▶ Listen](mp3) · [Source](post)" lines, read
    back by build-bhajans.py as audio tracks with a source link). Kinds:
    Swami's Voice (incl. bhajans He sang in discourses), Prasanthi Mandir
    (dated Mandir recordings, live sessions from 2024 on, the students'
    albums), Album (devotees' and other albums), Instrumental, Karaoke and
    Bhajan Tutor;
  - deity, raga, beat, tempo and pitch where the bhajan has none (never
    overwriting Sai Rhythms data), and the lyrics (where a post has them) and
    meaning over Sai Rhythms' text — unless the bhajan takes those from its
    YouTube video (fetch-youtube-lyrics.py) — noted in that section.
Re-running replaces every Media Centre section, so the result mirrors the site.
"""

import hashlib
import html
import importlib.util
import json
import os
import re
import sys
import time
import urllib.request

sys.path.insert(0, os.path.dirname(__file__))
from bhajan_match import build_index, lyrics_similarity, match, replace_section  # noqa: E402

from catalog import CATALOG, app_edits, put_back, save_catalog

SITE = 'https://www.sssmediacentre.org'
UA = 'melody-miracle-bhajan-sync/1.0'
DELAY = 1.0  # robots.txt: Crawl-delay: 1
CACHE = '.mediacentre'
POSTS = os.path.join(CACHE, 'posts')
SITEMAP = os.path.join(CACHE, 'sitemap.txt')
BHAJANS = 'bhajans'
HEADING = 'Media Centre'


def fetch(url):
    req = urllib.request.Request(url, headers={'User-Agent': UA})
    with urllib.request.urlopen(req, timeout=60) as r:
        return r.read().decode('utf-8', errors='replace')


# ── crawl ─────────────────────────────────────────────────────────────────────

def walk_sitemap():
    """Every /listen/ post URL in the (paginated) Listen sitemap."""
    urls, page = [], 1
    while True:
        xml = fetch(f'{SITE}/listen/sitemap.xml?page={page}')
        locs = re.findall(r'<loc>([^<]+)</loc>', xml)
        if not locs:
            break
        urls += [u for u in locs if '/listen/' in u]
        print(f'  sitemap page {page}: {len(urls)} posts so far', flush=True)
        page += 1
        time.sleep(DELAY)
    return list(dict.fromkeys(urls))


def slug_title(url):
    """A post's title as far as its URL tells: the slug without the trailing
    24-hex id, e.g. ".../listen/jaya-gopala-jaya-gopala-5f6d81e2…" → "jaya gopala jaya gopala"."""
    slug = url.rstrip('/').rsplit('/', 1)[-1]
    slug = re.sub(r'-[0-9a-f]{24}$', '', slug)
    slug = re.sub(r'-bhajan-tutor-.*$', '', slug)   # "…-bhajan-tutor-telugu"
    return slug.replace('-', ' ')


def post_data(page):
    """The post object embedded in the page's Next.js flight data."""
    chunks = re.findall(r'self\.__next_f\.push\(\[1,"(.*?)"\]\)</script>', page, re.S)
    data = ''.join(json.loads('"' + c + '"') for c in chunks)
    i = data.find('"audioUrl"')
    if i < 0:
        return None
    dec, p = json.JSONDecoder(), i
    while True:
        p = data.rfind('{', 0, p)
        if p < 0 or i - p > 300000:
            return None
        try:
            obj, _ = dec.raw_decode(data, p)
        except ValueError:
            continue
        if isinstance(obj, dict) and 'audioUrl' in obj:
            return obj


def keep(obj, url):
    """The parts of a post we use."""
    id3 = obj.get('Id3') or {}
    return {
        'url': url, 'title': obj.get('title') or '', 'audio': obj.get('audioUrl') or '',
        'genre': id3.get('genre') or '', 'album': id3.get('album') or '',
        'group': (obj.get('groups') or {}).get('name') or '',
        'meta': {k: v for k, v in (obj.get('customMetaData') or {}).items()
                 if isinstance(v, str) and v.strip()},
    }


def crawl(refresh=False):
    os.makedirs(POSTS, exist_ok=True)
    if refresh or not os.path.exists(SITEMAP):
        print('Walking the Listen sitemap …', flush=True)
        urls = walk_sitemap()
        with open(SITEMAP, 'w') as f:
            f.write('\n'.join(urls) + '\n')
    with open(SITEMAP) as f:
        urls = [u.strip() for u in f if u.strip()]
    with open(CATALOG, encoding='utf-8') as f:
        by_key = build_index(json.load(f))
    likely = [u for u in urls if match(slug_title(u), by_key)]
    todo = [u for u in likely if not os.path.exists(post_path(u))]
    print(f'{len(urls)} posts in the sitemap, {len(likely)} look like catalog bhajans, '
          f'{len(todo)} still to fetch', flush=True)
    for n, u in enumerate(todo, 1):
        try:
            obj = post_data(fetch(u))
        except Exception as e:  # keep going; a re-run retries it
            print(f'  ! {u}: {e}', flush=True)
            time.sleep(DELAY)
            continue
        with open(post_path(u), 'w', encoding='utf-8') as f:
            json.dump(keep(obj, u) if obj else {'url': u, 'missing': True}, f, ensure_ascii=False)
        if n % 50 == 0 or n == len(todo):
            print(f'  fetched {n}/{len(todo)}', flush=True)
        time.sleep(DELAY)


def post_path(url):
    name = url.rstrip('/').rsplit('/', 1)[-1]
    if len(name) > 200:  # a few event posts have slugs past the filesystem's name limit
        name = name[:160] + '-' + hashlib.sha1(name.encode()).hexdigest()[:12]
    return os.path.join(POSTS, name + '.json')


# ── write ─────────────────────────────────────────────────────────────────────

# .md heading of each track kind (build-bhajans.py TRACK_KINDS reads them back)
HEADINGS = {'golden': "Swami's Voice", 'mandir': 'Prasanthi Mandir', 'album': 'Album',
            'instrumental': 'Instrumental', 'karaoke': 'Karaoke', 'tutorial': 'Bhajan Tutor'}
GOLDEN = re.compile(r'baba sings|divine voice|swami sings|bhagawan sings', re.I)
SWAMI = re.compile(r'^(?:bhagawan\s+)?(?:sri\s+)?sathya\s+sai\s+baba$|^swami$', re.I)
# Recordings from Prasanthi Nilayam itself; other albums (by devotees, choirs, …)
# are kept apart as plain albums
PRASANTHI_ALBUMS = {'prasanthi mandir bhajans', 'a bridge across time', 'a bhajan a day', 'bhajan a day'}
MONTHS = 'Jan Feb Mar Apr May Jun Jul Aug Sep Oct Nov Dec'.split()


def recording_date(file_name):
    """(sort key, "18 Oct 2005") from Mandir file names like MBV_2005_10_18_07_…"""
    m = re.search(r'(?:^|_)(19[5-9]\d|20[0-2]\d)_(\d\d)_(\d\d)', file_name or '')
    if not m or not 1 <= int(m.group(2)) <= 12:
        return '', ''
    y, mo, d = m.groups()
    return f'{y}{mo}{d}', f'{int(d)} {MONTHS[int(mo) - 1]} {y}'


def track(post):
    """{type, label, url, source, sort} for a bhajan post, or None for posts
    that aren't a bhajan recording (discourses, talks, songs, …)."""
    genre, meta = post.get('genre', ''), post.get('meta', {})
    if not post.get('audio'):
        return None
    src = {'url': post['audio'], 'source': post['url']}
    artiste = meta.get('album_artiste', '')
    # Live Mandir sessions (2024 on) carry no genre, just a LIVE_2025_03_21_PM group
    live = re.match(r'LIVE_(\d{4})_(\d\d)_(\d\d)(?:_(AM|PM))?$', post.get('group', ''))
    if live and not genre:
        if meta.get('audioType', '').lower() != 'bhajans':
            return None
        y, mo, d, half = live.groups()
        when = f'{int(d)} {MONTHS[int(mo) - 1]} {y}' + {'AM': ' · morning', 'PM': ' · evening'}.get(half, '')
        label = ' · '.join(x for x in (when, artiste) if x)
        return {'type': 'mandir', 'label': label, 'sort': f'{y}{mo}{d}{half or ""}', **src}
    if genre == 'Discourses > Bhajans':   # Swami singing during His discourses
        return {'type': 'golden', 'label': 'Discourse', 'sort': '', **src}
    if genre == 'Instrumental > Bhajan':
        return {'type': 'instrumental', 'label': meta.get('instrument', ''), 'sort': '', **src}
    if not genre.lower().startswith('bhajans'):
        return None
    sub = genre.split('>')[-1].strip()
    if re.search(r'tutor|classroom', sub, re.I):
        lang = re.search(r'\(\s*(\w+)\s*\)', sub)
        label = f'Bhajan Tutor · {lang.group(1)}' if lang else (post.get('group') or sub)
        return {'type': 'tutorial', 'label': label, 'sort': '', **src}
    # "Anirudh Srinivasan | Prasanthi Mandir Bhajans": the part before the bar names it
    album = (post.get('album') or post.get('group') or sub).split(' | ')[0].strip()
    if SWAMI.match(artiste.strip()) or GOLDEN.search(f"{sub} {post.get('group', '')} {album} {post['title']}"):
        label = '' if album.lower() in PRASANTHI_ALBUMS else album
        return {'type': 'golden', 'label': label, 'sort': '', **src}
    if re.search(r'karaoke', f'{album} {sub}', re.I):  # practice tracks, with Sai Rhythms' karaoke
        return {'type': 'karaoke', 'label': karaoke_label(post['title']) or album, 'sort': '', **src}
    key, date = recording_date(meta.get('file_name'))
    # the Institute's students sing in the Mandir; their albums count as Prasanthi too
    prasanthi = (key or album.lower() in PRASANTHI_ALBUMS or sub.lower() in PRASANTHI_ALBUMS
                 or artiste.lower() == 'students')
    where = date or ('' if album == 'Prasanthi Mandir Bhajans' else album)
    # "Devotees" says nothing an album name doesn't ("Bhajans by Devotees · Devotees")
    who = '' if artiste.lower() == 'devotees' or artiste.lower() in where.lower() else artiste
    label = ' · '.join(x for x in (where, who) if x)
    return {'type': 'mandir' if prasanthi else 'album', 'label': label, 'sort': key, **src}


def karaoke_label(title):
    """The pitch a karaoke track is in, from its title: "… Jai Ma - Gents - G# - Pancham"
    → "Gents karaoke · G# Pancham"; "… - Reference Track" → "Reference Track"."""
    m = re.search(r'-\s*(Gents|Ladies)\s*-\s*([A-G][#b]?)\s*-?\s*(Pancham|Madhyam)\s*$', title, re.I)
    if m:
        return f'{m.group(1).title()} karaoke · {m.group(2)} {m.group(3).title()}'
    return 'Reference Track' if re.search(r'-\s*Reference(?: Track)?\s*$', title, re.I) else ''


def file_key(name):
    """A recording's file name, comparable across hosts and re-uploads."""
    name = re.sub(r'\.mp3$', '', name.rsplit('/', 1)[-1], flags=re.I)
    return re.sub(r'[^A-Z0-9]', '', name.upper()).replace('SAIPRASAD', '')


# Kinds Sai Rhythms also links, as radiosai's copy of the Media Centre's file
SHARED = {'karaoke', 'tutorial'}
SHARED_LINE = re.compile(r'^- \*\*(Karaoke|Tutorial)\*\*(?: \(.*\))?: \[▶ Listen\]\((\S+)\)$')


def drop_shared(content, keys):
    """Remove the ## Audio lines whose file is one of `keys` (a Media Centre track
    the bhajan has). Returns the new content and how many lines went."""
    sec = re.search(r'(## Audio\r?\n\r?\n)(.*?)(?=\r?\n## |\r?\n---|\Z)', content, re.S)
    if not sec or not keys:
        return content, 0
    lines = sec.group(2).split('\n')
    keep = [ln for ln in lines
            if not ((m := SHARED_LINE.match(ln.strip())) and file_key(m.group(2)) in keys)]
    if len(keep) == len(lines):
        return content, 0
    if not any(ln.strip() for ln in keep):  # nothing left: drop the heading too
        return content[:sec.start(1)] + content[sec.end(2):].lstrip('\r\n'), len(lines) - len(keep)
    return content[:sec.start(2)] + '\n'.join(keep) + content[sec.end(2):], len(lines) - len(keep)


def dedupe_key(t, post):
    """The same recording is sometimes posted twice (an old and a re-uploaded
    copy); their file names agree once spacing and the extension are dropped."""
    fn = file_key(post.get('meta', {}).get('file_name', ''))
    if t['type'] == 'tutorial':
        return ('tutorial', t['label'])  # one lesson per language
    return (t['type'], fn or t['url'])


def tracks_lines(tracks):
    out = []
    for t in tracks:
        cap = f" ({t['label']})" if t['label'] else ''
        out.append(f"- **{HEADINGS[t['type']]}**{cap}: [▶ Listen]({t['url'].replace(' ', '%20')})"
                   f" · [Source]({t['source']})")
    return out


# Fill-ins: catalog field → .md Details row; filled only where the bhajan has none
FIELDS = [('deity', 'Deity'), ('raga', 'Raga'), ('beat', 'Beat'), ('tempo', 'Tempo'),
          ('gents_pitch', 'Gents Pitch'), ('ladies_pitch', 'Ladies Pitch')]
ROW_ORDER = ['Deity', 'Language', 'Raga', 'Beat', 'Tempo', 'Level', 'Gents Pitch', 'Ladies Pitch']
TEMPOS = {'slow': 'Slow', 'medium slow': 'Medium Slow', 'medium': 'Medium',
          'medium fast': 'Medium Fast', 'fast': 'Fast'}
BEATS = {'6': '6 Beat / Dadra', '7': '7 Beat / Rupak / Misrachapu', '8': '8 Beat / Keherwa / Adi',
         '10': '10 Beat / Jhap Taal'}
NOTES = 'C C# D D# E F F# G G# A A# B'.split()


def pitch(sruthi):
    """"F# - 11/2 M" → "1.5 Madhyam / F#", if the note and number agree."""
    m = re.match(r'^\s*([A-G]#?)\s*-\s*(\d)(1/2)?\s*([PM])\b', sruthi or '')
    if not m:
        return None
    note, n, half, series = m.groups()
    num = int(n) + (0.5 if half else 0)
    # 1 Pancham = C, 1 Madhyam = F; every half step up the scale is the next note
    steps = [1, 1.5, 2, 2.5, 3, 4, 4.5, 5, 5.5, 6, 6.5, 7]
    if num not in steps:
        return None
    base = 0 if series == 'P' else 5
    if NOTES[(base + steps.index(num)) % 12] != note:
        return None
    name = 'Pancham' if series == 'P' else 'Madhyam'
    return f"{num:g} {name} / {note}"


def fill_values(posts):
    """Most common value of each field across a bhajan's posts, in catalog form."""
    from collections import Counter
    votes = {f: Counter() for f, _ in FIELDS}
    votes['meaning'], votes['lyrics'] = Counter(), Counter()
    for p in posts:
        m = p.get('meta', {})
        if m.get('deity'):
            votes['deity'][m['deity'].strip()] += 1
        if m.get('raga'):
            votes['raga'][m['raga'].strip()] += 1
        beat = re.match(r'(\d+)\s*beat', m.get('tala', ''), re.I)
        if beat and beat.group(1) in BEATS:
            votes['beat'][BEATS[beat.group(1)]] += 1
        if m.get('tempo', '').lower().strip() in TEMPOS:
            votes['tempo'][TEMPOS[m['tempo'].lower().strip()]] += 1
        for f, k in (('gents_pitch', 'sruthi_male'), ('ladies_pitch', 'sruthi_female')):
            if pitch(m.get(k)):
                votes[f][pitch(m[k])] += 1
        if len(m.get('meaning', '')) > 20:
            votes['meaning'][re.sub(r'\s+', ' ', m['meaning']).strip()] += 1
        if len(m.get('lyrics', '')) > 20:
            votes['lyrics'][re.sub(r'\n{3,}', '\n\n', m['lyrics'].replace('\r\n', '\n')).strip()] += 1
    return {f: c.most_common(1)[0][0] for f, c in votes.items() if c}


def set_row(content, label, value):
    """Add a "| **label** | value |" row to the Details table, in ROW_ORDER."""
    lines = content.split('\n')
    rows = [i for i, l in enumerate(lines) if re.match(r'\|\s*\*\*[^*]+\*\*\s*\|', l)]
    if not rows:
        return content
    labels = {re.match(r'\|\s*\*\*([^*]+)\*\*', lines[i]).group(1): i for i in rows}
    at = rows[-1] + 1
    for prev in reversed(ROW_ORDER[:ROW_ORDER.index(label)]):
        if prev in labels:
            at = labels[prev] + 1
            break
    else:
        at = rows[0]
    lines.insert(at, f'| **{label}** | {value} |')
    return '\n'.join(lines)


def add_meaning(content, meaning):
    m = re.search(r'\n## (?:Audio|Video|Media Centre)\b|\n---\s*\n', content)
    at = m.start() if m else len(content.rstrip('\n'))
    return content[:at].rstrip('\n') + f'\n\n## Meaning\n\n{meaning}\n' + content[at:]


def write(dry=False):
    with open(CATALOG, encoding='utf-8') as f:
        catalog = json.load(f)
    by_id = {b['id']: b for b in catalog}
    by_key = build_index(catalog)
    posts = []
    for name in sorted(os.listdir(POSTS)) if os.path.isdir(POSTS) else []:
        with open(os.path.join(POSTS, name), encoding='utf-8') as f:
            p = json.load(f)
        if not p.get('missing'):
            posts.append(p)

    from collections import Counter, defaultdict
    per_bhajan, skipped = defaultdict(list), Counter()
    for p in posts:
        t = track(p)
        if not t:
            skipped[p.get('genre') or '(no genre)'] += 1
            continue
        b = match(p['title'], by_key)
        if b:
            per_bhajan[b['id']].append((t, p))
        else:
            skipped['(title not matched)'] += 1

    rank = {'golden': 0, 'mandir': 1, 'album': 2, 'instrumental': 3, 'karaoke': 4, 'tutorial': 5}
    result = {}
    for b_id, items in per_bhajan.items():
        seen, tracks = set(), []
        # posts with the long-lived Audio_96 copy first, so they win the dedupe
        for t, p in sorted(items, key=lambda x: 'Audio_96' not in x[0]['url']):
            k = dedupe_key(t, p)
            if k not in seen:
                seen.add(k); tracks.append(t)
        tracks.sort(key=lambda t: (rank[t['type']], t['type'] != 'mandir' or not t['sort'],
                                   ''.join(chr(255 - ord(c)) for c in t['sort']), t['label']))
        # karaoke tracks and lessons that Sai Rhythms also links (radiosai's copy of
        # the same file): Sai Rhythms took them from here, so they stay here only
        dups = {file_key(p['meta']['file_name']) for t, p in items
                if t['type'] in SHARED and p.get('meta', {}).get('file_name')}
        result[b_id] = (tracks, fill_values([p for _, p in items]), dups)

    kinds = Counter(t['type'] for tr, _, _ in result.values() for t in tr)
    print(f'{len(posts)} posts fetched → {sum(kinds.values())} recordings for {len(result)} bhajans '
          f'({", ".join(f"{n} {k}" for k, n in kinds.most_common())})')
    for g, n in skipped.most_common(12):
        print(f'  skipped {n:5} {g}')

    filled, changed, dropped = Counter(), [], 0
    for b in catalog:
        path = os.path.join(BHAJANS, b['id'] + '.md')
        if not os.path.exists(path):
            continue
        with open(path, encoding='utf-8') as f:
            content = f.read()
        tracks, values, dups = result.get(b['id'], ([], {}, set()))
        old = re.search(r'\n## Media Centre\r?\n\r?\n.*?(?=\n## |\n---|\Z)', content, re.S)
        noted = re.search(r'^- Filled in from here: (.+)$', old.group(0), re.M) if old else None
        done = [x.strip() for x in noted.group(1).split(',')] if noted else []
        new = content
        for field, label in FIELDS:
            if not b.get(field) and values.get(field):
                new = set_row(new, label, values[field])
                done.append(label); filled[label] += 1
        # Lyrics and meaning as Prasanthi Nilayam has them replace Sai Rhythms' text,
        # unless the bhajan already takes them from its YouTube video (fetch-youtube-lyrics.py)
        from_youtube = '> **Lyrics:** [Sri Sathya Sai Bhajans]' in new
        if from_youtube:
            done = [d for d in done if d not in ('Lyrics', 'Meaning')]
        lyr = values.get('lyrics')
        if lyr and not from_youtube and b.get('lyrics') != lyr and lyrics_similarity(lyr, b.get('lyrics')) >= 0.5:
            new = replace_section(new, 'Lyrics', [lyr])
            done.append('Lyrics'); filled['Lyrics'] += 1
        mean = values.get('meaning')
        if mean and not b.get('meaning'):
            new = add_meaning(new, mean)
            done.append('Meaning'); filled['Meaning'] += 1
        elif mean and not from_youtube and b.get('meaning') != mean:
            new = replace_section(new, 'Meaning', [mean])
            done.append('Meaning'); filled['Meaning'] += 1
        lines = tracks_lines(tracks)
        if lines and done:
            lines.append(f'- Filled in from here: {", ".join(dict.fromkeys(done))}')
        new = replace_section(new, HEADING, lines)
        new, n = drop_shared(new, dups)
        dropped += n
        if new != content:
            changed.append(b['id'])
            if not dry:
                with open(path, 'w', encoding='utf-8') as f:
                    f.write(new)
    print(f'Dropped {dropped} Sai Rhythms tracks that duplicate a Media Centre one')
    print(f'Filled in: {", ".join(f"{k} {n}" for k, n in filled.most_common()) or "nothing"}')
    print(f'{len(changed)} markdown files {"would change" if dry else "updated"}')
    if dry:
        for b_id in sorted(result)[:40]:
            for t in result[b_id][0]:
                print(f'  {b_id}\t{t["type"]}\t{t["label"]}')
        return
    refresh_catalog(catalog, changed)


def _load_script(name):
    spec = importlib.util.spec_from_file_location(
        name.replace('-', '_'), os.path.join(os.path.dirname(__file__), name + '.py'))
    mod = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mod)
    return mod


def refresh_catalog(catalog, ids):
    """Re-read the changed bhajans' markdown into their catalog entries, touching
    only the fields that changed (empty fields stay absent, as they were)."""
    build, pitch_split = _load_script('build-bhajans'), _load_script('add-pitch-scale')
    index = {b['id']: b for b in catalog}
    edits = app_edits(catalog)
    for b_id in ids:
        fresh = build.parse_bhajan(os.path.join(BHAJANS, b_id + '.md'))
        for who in ('gents', 'ladies'):
            fresh[f'{who}_pitch_indian'], fresh[f'{who}_pitch_western'] = pitch_split.split_pitch(fresh[f'{who}_pitch'])
        fresh['scale'] = pitch_split.get_scale(fresh['raga'])
        entry = index[b_id]
        for k, v in fresh.items():
            if v in (None, [], '') and k not in entry:
                continue
            if entry.get(k) != v:
                entry[k] = v
    put_back(catalog, edits)
    save_catalog(catalog, CATALOG)
    print(f'Updated {len(ids)} entries in {CATALOG}')


def main():
    args = sys.argv[1:]
    if not os.path.isdir(BHAJANS):
        sys.exit(f'{BHAJANS}/ not found — run from the repo root')
    if args[:1] == ['crawl']:
        crawl(refresh='--refresh' in args)
    elif args[:1] == ['write']:
        write(dry='--dry-run' in args)
    else:
        sys.exit(__doc__)


if __name__ == '__main__':
    main()
