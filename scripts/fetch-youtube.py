#!/usr/bin/env python3
"""Link bhajans to their videos on the @SriSathyaSaiBhajans YouTube channel.

Lists the channel's uploads, matches each video title to a bhajan in the
catalog, and records the matches so the bhajan detail view can play the video
inline.

    python scripts/fetch-youtube.py                    # list the channel with yt-dlp
    python scripts/fetch-youtube.py --from videos.json # use a saved listing instead
    python scripts/fetch-youtube.py --crawl            # also fetch compilations' chapters
    python scripts/fetch-youtube.py --dry-run          # report matches, write nothing

A saved listing is either yt-dlp's JSON (`yt-dlp -J --flat-playlist <url>`) or
a TSV of "video_id<TAB>title" lines. Listing the channel live needs yt-dlp
(`pip install yt-dlp`).

Most of the channel's ~2 900 full-length videos are compilations ("Vol - 12",
"5 Must Listen Shiva Bhajans", festival offerings), which never name one
bhajan. Many list their bhajans as chapters ("3:19 - Bhajan title" lines in
the description): `--crawl` fetches those (~1 request/s, cached in
.youtube/chapters/, resumable), and each chapter that names a bhajan links it
to that stretch of the video ("start" / "end" seconds).
Shorts are left out: they're clips, and many are sayings rather than songs.

A title is matched strictly first, then loosely (a word's final "a" dropped:
"Bhajan"/"Bhajana", "Ram"/"Rama"). A title that fits several same-titled
bhajans equally well (the same words sung to different tunes) links to all of them.

Matches go in a "## Video" section of each bhajan's markdown
("- [▶ Video title](https://www.youtube.com/watch?v=ID)" lines, read back
by build-bhajans.py) and in the `videos` field of data/bhajans.json. Re-running
replaces every Video section, so the result always mirrors the channel.
Unmatched titles are written to .youtube-unmatched.tsv for review; add a line
to MANUAL below to pin one by hand.
"""

import json
import os
import re
import subprocess
import sys
import time
import urllib.request

from bhajan_match import build_index, match, replace_section

from catalog import CATALOG, app_edits, put_back, save_catalog

BHAJANS = 'bhajans'
UNMATCHED = '.youtube-unmatched.tsv'
CACHE = '.youtube'                          # saved listings + per-video chapters (gitignored)
MIN_CHAPTER = 60                            # seconds; shorter chapters are preludes, not bhajans
CHAPTERS = os.path.join(CACHE, 'chapters')  # <video id>.json: {title, duration, chapters: [{start, end, title}]}
CHANNEL = 'https://www.youtube.com/@SriSathyaSaiBhajans'
WATCH_URL = 'https://www.youtube.com/watch?v='

# Hand-pinned video id → bhajan id, for titles the matcher can't place
MANUAL = {
    # "Bhajan" is read as title boilerplate, which leaves "Hari Bina Sukh …"
    **dict.fromkeys(['GO55CB87vE8', '0hDBmS62fPY', '35VaARPaTGw', 'RpOGZGsbEK0'], 'hari-bhajana-bina-sukh-shanthi'),
    'P-FKuuHwU-E': 'hey-brij-bal-yadu-nanda',
}
# Videos the matcher places wrongly: a title that runs on into another
# bhajan's name, or a compilation it takes for one bhajan
SKIP = {
    'pEguULSnloU',  # Jai Jai Sai Ma Hey … ≠ Jaya Jaya Sai Mahesha
    'rRYLJPzDyxM',  # Gananatha Pahi ≠ Gananatha Sai
    'DoZTHBHIMaE', 'daFTbmZQeQg',  # Sai Narayana Namasankirtan, Prathah Smaranam Sai Ramam: compilations
}


def list_channel(tab):
    try:
        out = subprocess.run(
            ['yt-dlp', '--flat-playlist', '--print', '%(id)s\t%(title)s', f'{CHANNEL}/{tab}'],
            capture_output=True, text=True, check=True).stdout
    except FileNotFoundError:
        sys.exit('yt-dlp not found — pip install yt-dlp, or pass --from <listing>')
    except subprocess.CalledProcessError as e:
        sys.exit(f'{tab}: {e.stderr.strip().splitlines()[-1] if e.stderr.strip() else e}')
    videos = {}
    for line in out.splitlines():
        vid, _, title = line.partition('\t')
        if vid and title:
            videos.setdefault(vid, title)
    print(f'  {tab}: {len(videos)} videos')
    return videos


TIMESTAMP = re.compile(r'^\s*\(?((?:\d+:)?\d+:\d\d)\)?\s*[-–—:|.]?\s*(.+?)\s*$')


def seconds(clock):
    return sum(int(n) * 60 ** i for i, n in enumerate(reversed(clock.split(':'))))


def chapters_from(description, duration):
    """[{start, end, title}] from "3:19 - Bhajan title" lines in a video's
    description, as YouTube reads chapters: the list must start at 0:00."""
    marks = []
    for line in description.splitlines():
        m = TIMESTAMP.match(line)
        if m:
            marks.append((seconds(m.group(1)), m.group(2)))
    if not marks or marks[0][0] != 0:
        return []
    ends = [t for t, _ in marks[1:]] + [duration]
    return [{'start': t, 'end': end, 'title': title} for (t, title), end in zip(marks, ends) if end and end > t]


def crawl_chapters(vids):
    """Fetch each video's watch page and read its chapters from the
    description, ~1 request/s, cached in .youtube/chapters/ so a stopped
    crawl resumes where it left off."""
    os.makedirs(CHAPTERS, exist_ok=True)
    todo = [v for v in vids if not os.path.exists(os.path.join(CHAPTERS, v + '.json'))]
    print(f'Chapters: {len(vids) - len(todo)} cached, {len(todo)} to fetch', flush=True)
    for n, vid in enumerate(todo, 1):
        req = urllib.request.Request(f'https://www.youtube.com/watch?v={vid}',
                                     headers={'User-Agent': 'Mozilla/5.0', 'Accept-Language': 'en'})
        try:
            page = urllib.request.urlopen(req, timeout=30).read().decode('utf-8', 'replace')
        except Exception as e:  # network trouble: leave it uncached, to retry next run
            print(f'  {vid}: {e}', flush=True)
            time.sleep(5)
            continue
        desc = re.search(r'"shortDescription":"((?:[^"\\]|\\.)*)"', page)
        length = re.search(r'"lengthSeconds":"(\d+)"', page)
        duration = int(length.group(1)) if length else None
        out = {'duration': duration,
               'chapters': chapters_from(json.loads(f'"{desc.group(1)}"'), duration) if desc else [],
               **({} if desc else {'error': 'no description (removed or private?)'})}
        with open(os.path.join(CHAPTERS, vid + '.json'), 'w', encoding='utf-8') as f:
            json.dump(out, f, ensure_ascii=False)
        if n % 50 == 0 or n == len(todo):
            print(f'  {n}/{len(todo)}', flush=True)
        time.sleep(0.5)


def load_chapters(vid):
    path = os.path.join(CHAPTERS, vid + '.json')
    if not os.path.exists(path):
        return []
    with open(path, encoding='utf-8') as f:
        return json.load(f).get('chapters') or []


def load_listing(path):
    with open(path, encoding='utf-8') as f:
        text = f.read()
    try:
        data = json.loads(text)
    except ValueError:
        rows = (line.split('\t', 1) for line in text.splitlines() if '\t' in line)
        return {vid.strip(): title.strip() for vid, title in rows}
    videos = {}

    def walk(node):
        if isinstance(node, list):
            for n in node:
                walk(n)
        elif isinstance(node, dict):
            if node.get('entries'):
                walk(node['entries'])
            elif node.get('id') and node.get('title'):
                videos.setdefault(node['id'], node['title'])
    walk(data)
    return videos


def clock(t):
    h, m, s = t // 3600, t // 60 % 60, t % 60
    return f'{h}:{m:02}:{s:02}' if h else f'{m}:{s:02}'


def video_line(v):
    """- [▶ Title](https://www.youtube.com/watch?v=ID), or
    …watch?v=ID&t=199s) · 3:19–7:44 for a compilation's chapter."""
    title = v['title'].replace(']', ')').replace('[', '(')
    if 'start' in v:
        return f'- [▶ {title}]({WATCH_URL}{v["id"]}&t={v["start"]}s) · {clock(v["start"])}–{clock(v["end"])}'
    return f'- [▶ {title}]({WATCH_URL}{v["id"]})'


def write_markdown(bhajan_id, videos):
    path = os.path.join(BHAJANS, bhajan_id + '.md')
    with open(path, encoding='utf-8') as f:
        content = f.read()
    new = replace_section(content, 'Video', [video_line(v) for v in videos])
    if new != content:
        with open(path, 'w', encoding='utf-8') as f:
            f.write(new)
        return True
    return False


def main():
    args = sys.argv[1:]
    dry = '--dry-run' in args
    if not os.path.isdir(BHAJANS):
        sys.exit(f'{BHAJANS}/ not found — run from the repo root')
    if '--from' in args:
        listing = load_listing(args[args.index('--from') + 1])
    else:
        print(f'Listing {CHANNEL} …')
        listing = list_channel('videos')
    print(f'{len(listing)} videos')

    with open(CATALOG, encoding='utf-8') as f:
        catalog = json.load(f)
    ids = {b['id'] for b in catalog}
    strict, loose = build_index(catalog), build_index(catalog, loose=True)

    def bhajans_for(vid, title):
        if vid in MANUAL:
            return [MANUAL[vid]]
        if vid in SKIP:
            return []
        bs = match(title, strict, ties=True) or match(title, loose, loose=True, ties=True)
        return [b['id'] for b in bs]

    def link(source):
        found, missed = {}, []
        for vid, title in source.items():
            b_ids = [b for b in bhajans_for(vid, title) if b in ids]
            for b_id in b_ids:
                found.setdefault(b_id, []).append({'id': vid, 'title': title})
            if not b_ids:
                missed.append((vid, title))
        return found, missed

    matched, unmatched = link(listing)

    # Compilations: link each chapter that names a bhajan, as that stretch of the video
    if '--crawl' in args:
        crawl_chapters([vid for vid, _ in unmatched if vid not in SKIP])
    n_parts = 0
    for vid, title in unmatched:
        if vid in SKIP:
            continue
        for ch in load_chapters(vid):
            if not ch.get('end') or ch['end'] - ch['start'] < MIN_CHAPTER:
                continue  # an opening Omkaram, a prayer, a prelude
            for b_id in (b['id'] for b in (match(ch['title'], strict, ties=True)
                                           or match(ch['title'], loose, loose=True, ties=True))):
                vs = matched.setdefault(b_id, [])
                if b_id in ids and not any(v['id'] == vid for v in vs):  # a bhajan sung twice: its first take
                    vs.append({'id': vid, 'title': title, 'start': int(ch['start']), 'end': int(ch['end'])})
                    n_parts += 1

    matched = {b: vs for b, vs in matched.items() if vs}

    print(f'Linked {len(matched)} bhajans ({n_parts} compilation chapters); '
          f'{len(unmatched)} full videos unmatched (→ {UNMATCHED})')
    if dry:
        for b_id, vs in sorted(matched.items()):
            for v in vs:
                print(f'  {b_id}\t{v["title"]}')
        return

    with open(UNMATCHED, 'w', encoding='utf-8') as f:
        f.writelines(f'{vid}\t{title}\n' for vid, title in sorted(unmatched, key=lambda r: r[1].lower()))

    changed = sum(write_markdown(b['id'], matched.get(b['id'], [])) for b in catalog
                  if os.path.exists(os.path.join(BHAJANS, b['id'] + '.md')))
    edits = app_edits(catalog)
    for b in catalog:
        videos = matched.get(b['id'], [])
        if not os.path.exists(os.path.join(BHAJANS, b['id'] + '.md')):
            # Added in the app, maybe with a video this script wouldn't find
            videos = videos + [v for v in b.get('videos') or [] if v['id'] not in SKIP | {x['id'] for x in videos}]
        if videos:
            b['videos'] = videos
        else:
            b.pop('videos', None)
    put_back(catalog, edits)
    save_catalog(catalog, CATALOG)
    print(f'Updated {changed} markdown files and {CATALOG}')


if __name__ == '__main__':
    main()
