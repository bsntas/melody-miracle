#!/usr/bin/env python3
"""Link bhajans to their videos on the @SriSathyaSaiBhajans YouTube channel.

Lists the channel's uploads, matches each video title to a bhajan in the
catalog, and records the matches so the bhajan detail view can play the video
inline.

    python scripts/fetch-youtube.py                    # list the channel with yt-dlp
    python scripts/fetch-youtube.py --from videos.json # use a saved listing instead
    python scripts/fetch-youtube.py --dry-run          # report matches, write nothing

A saved listing is either yt-dlp's JSON (`yt-dlp -J --flat-playlist <url>`) or
a TSV of "video_id<TAB>title" lines. Listing the channel live needs yt-dlp
(`pip install yt-dlp`).

Matches go in a "## Video" section of each bhajan's markdown
("- [▶ Video title](https://www.youtube.com/watch?v=ID)" lines, read back by
build-bhajans.py) and in the `videos` field of data/bhajans.json. Re-running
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
TABS = ['videos', 'streams']

# Hand-pinned video id → bhajan id, for titles the matcher can't place
MANUAL = {}


def list_channel():
    videos = {}
    for tab in TABS:
        try:
            out = subprocess.run(
                ['yt-dlp', '--flat-playlist', '--print', '%(id)s\t%(title)s', f'{CHANNEL}/{tab}'],
                capture_output=True, text=True, check=True).stdout
        except FileNotFoundError:
            sys.exit('yt-dlp not found — pip install yt-dlp, or pass --from <listing>')
        except subprocess.CalledProcessError as e:
            print(f'  {tab}: {e.stderr.strip().splitlines()[-1] if e.stderr.strip() else e}', file=sys.stderr)
            continue
        for line in out.splitlines():
            vid, _, title = line.partition('\t')
            if vid and title:
                videos.setdefault(vid, title)
        print(f'  {tab}: {len(videos)} videos so far')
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
        f'- [▶ {v["title"].replace("]", ")").replace("[", "(")}](https://www.youtube.com/watch?v={v["id"]})'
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
    else:
        print(f'Listing {CHANNEL} …')
        listing = list_channel()
    print(f'{len(listing)} videos')

    with open(CATALOG, encoding='utf-8') as f:
        catalog = json.load(f)
    ids = {b['id'] for b in catalog}
    by_key = build_index(catalog)

    matched, unmatched = {}, []
    for vid, title in listing.items():
        b_id = MANUAL.get(vid)
        if not b_id:
            b = match(title, by_key)
            b_id = b and b['id']
        if b_id in ids:
            matched.setdefault(b_id, []).append({'id': vid, 'title': title})
        else:
            unmatched.append((vid, title))

    print(f'Matched {sum(map(len, matched.values()))} videos to {len(matched)} bhajans; '
          f'{len(unmatched)} unmatched (→ {UNMATCHED})')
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
