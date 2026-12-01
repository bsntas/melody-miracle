#!/usr/bin/env python3
"""Link bhajans to their videos on the @SriSathyaSaiBhajans YouTube channel.

Lists the channel's uploads, matches each video title to a bhajan in the
catalog, and records the matches so the bhajan detail view can play the video
inline.

    python scripts/fetch-youtube.py                    # list the channel with yt-dlp
    python scripts/fetch-youtube.py --from videos.json # use a saved listing instead
    python scripts/fetch-youtube.py --from videos.json --shorts shorts.tsv
    python scripts/fetch-youtube.py --dry-run          # report matches, write nothing

A saved listing is either yt-dlp's JSON (`yt-dlp -J --flat-playlist <url>`) or
a TSV of "video_id<TAB>title" lines. Listing the channel live needs yt-dlp
(`pip install yt-dlp`).

Most of the channel's ~2 900 full-length videos are compilations ("Vol - 12",
"5 Must Listen Shiva Bhajans", festival offerings), which never name one
bhajan. Its Shorts are clips of single bhajans; a bhajan with no full-length
video gets its Shorts instead (marked "short": true), so they fill gaps
without crowding out the full recordings.

A title is matched strictly first, then loosely (a word's final "a" dropped:
"Bhajan"/"Bhajana", "Ram"/"Rama"). A title that fits several same-titled
bhajans equally well (the same words sung to different tunes) links to all of them.

Matches go in a "## Video" section of each bhajan's markdown
("- [▶ Video title](https://www.youtube.com/watch?v=ID)" lines, or
".../shorts/ID" for a Short, read back by build-bhajans.py) and in the `videos` field of data/bhajans.json. Re-running
replaces every Video section, so the result always mirrors the channel.
Unmatched titles are written to .youtube-unmatched.tsv for review; add a line
to MANUAL below to pin one by hand.
"""

import json
import os
import subprocess
import sys

from bhajan_match import build_index, match, replace_section

BHAJANS = 'bhajans'
CATALOG = 'data/bhajans.json'
UNMATCHED = '.youtube-unmatched.tsv'
CHANNEL = 'https://www.youtube.com/@SriSathyaSaiBhajans'
WATCH_URL = 'https://www.youtube.com/watch?v='
SHORT_URL = 'https://www.youtube.com/shorts/'

# Hand-pinned video id → bhajan id, for titles the matcher can't place
MANUAL = {
    # "Bhajan" is read as title boilerplate, which leaves "Hari Bina Sukh …"
    **dict.fromkeys(['GO55CB87vE8', '0hDBmS62fPY', '35VaARPaTGw', 'RpOGZGsbEK0'], 'hari-bhajana-bina-sukh-shanthi'),
    'P-FKuuHwU-E': 'hey-brij-bal-yadu-nanda',
}
# Videos the matcher places wrongly: a title that runs on into another
# bhajan's name, or a Short of a saying that shares a song's title
SKIP = {
    'pEguULSnloU', 'OO4g4Qr-1W0', 'Q3NQAmOOHOw', 'Pl5uDAzlVxY',  # Jai Jai Sai Ma Hey … ≠ Jaya Jaya Sai Mahesha
    '1qNY9loJDkA', 'd9wpJUQ2ArQ', 'gkTDzfBLuic', 'tZ9k7QWwHOU', 'rRYLJPzDyxM',  # Gananatha Pahi ≠ Gananatha Sai
    'DoZTHBHIMaE', 'daFTbmZQeQg',  # Sai Narayana Namasankirtan, Prathah Smaranam Sai Ramam: compilations
    'i5yoXgyPaLY', 'nXL9w1J4WvA', 'WFvOn8sJE_Y', '3tRMLqazGY4', 'SHyWGBUX8Fo', '-8bfGtCqRQQ', 'VSPoXObEgm0',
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


def write_markdown(bhajan_id, videos):
    path = os.path.join(BHAJANS, bhajan_id + '.md')
    with open(path, encoding='utf-8') as f:
        content = f.read()
    new = replace_section(content, 'Video', [
        f'- [▶ {v["title"].replace("]", ")").replace("[", "(")}]({SHORT_URL if v.get("short") else WATCH_URL}{v["id"]})'
        for v in videos])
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
        shorts = load_listing(args[args.index('--shorts') + 1]) if '--shorts' in args else {}
    else:
        print(f'Listing {CHANNEL} …')
        listing, shorts = list_channel('videos'), list_channel('shorts')
    print(f'{len(listing)} videos, {len(shorts)} shorts')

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

    def link(source, short=False):
        found, missed = {}, []
        for vid, title in source.items():
            b_ids = [b for b in bhajans_for(vid, title) if b in ids]
            for b_id in b_ids:
                found.setdefault(b_id, []).append({'id': vid, 'title': title, **({'short': True} if short else {})})
            if not b_ids:
                missed.append((vid, title))
        return found, missed

    matched, unmatched = link(listing)
    clips, _ = link(shorts, short=True)
    for b_id, vs in clips.items():
        matched.setdefault(b_id, vs)   # Shorts only where there's no full video

    n_short = sum(1 for vs in matched.values() if vs[0].get('short'))
    print(f'Linked {len(matched)} bhajans ({n_short} by Shorts only); '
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
    for b in catalog:
        if b['id'] in matched:
            b['videos'] = matched[b['id']]
        else:
            b.pop('videos', None)
    with open(CATALOG, 'w', encoding='utf-8') as f:
        json.dump(catalog, f, ensure_ascii=False, indent=2)
    print(f'Updated {changed} markdown files and {CATALOG}')


if __name__ == '__main__':
    main()
