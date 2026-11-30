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
import re
import subprocess
import sys

BHAJANS = 'bhajans'
CATALOG = 'data/bhajans.json'
UNMATCHED = '.youtube-unmatched.tsv'
CHANNEL = 'https://www.youtube.com/@SriSathyaSaiBhajans'
TABS = ['videos', 'streams']

# Hand-pinned video id → bhajan id, for titles the matcher can't place
MANUAL = {}

# Title boilerplate that never names the song
NOISE = re.compile(
    r'\b(sri\s+)?sathya\s+sai\s+(baba\s+)?bhajans?\b|\bsai\s+bhajans?\b|\bbhajans?\b|'
    r'\bprasanthi\s+nilayam\b|\bprashanti\s+nilayam\b|\bputtaparthi\b|\bwith\s+lyrics\b|'
    r'\blyrics?\b|\bofficial\b|\bvideo\b|\baudio\b|\blive\b|\bfull\b|\bhd\b|\b4k\b|'
    r'#\w+', re.I)
# Video titles separate the song name from the rest with one of these
SEPARATORS = re.compile(r'\s*(?:\||｜|–|—|\s-\s|::|\(|\[|\bby\b)\s*', re.I)

MIN_KEY = 8  # squashed letters; shorter bhajan titles must match a whole segment


def squash(text):
    """Spelling-tolerant key: transliterations of the same word vary a lot
    ("Shree"/"Sri", "Gajaanana"/"Gajanana", "Vittala"/"Vitthala")."""
    s = re.sub(r'ey\b', 'e', text.lower())   # "Harey" → "Hare"
    s = re.sub(r'[^a-z]', '', s)
    s = s.replace('shree', 'sri').replace('shri', 'sri')
    s = re.sub(r'([bcdgjkptv])h', r'\1', s)  # aspirates: bh→b, th→t, …
    s = s.replace('sh', 's').replace('w', 'v').replace('z', 'j')
    s = s.replace('ee', 'i').replace('oo', 'u').replace('y', 'i')
    s = re.sub(r'(.)\1+', r'\1', s)          # doubled letters: aa→a, tt→t
    return s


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


def candidates(title):
    """Squashed keys for the parts of a video title that could be the song name."""
    clean = NOISE.sub(' ', title)
    parts = [p for p in SEPARATORS.split(clean) if p and p.strip()]
    keys = [squash(p) for p in parts]
    return [k for k in keys if k]


def build_index(catalog):
    by_key = {}
    for b in catalog:
        if b.get('type') not in (None, 'bhajan', 'stotram', 'prayer', 'arathi', 'kriti'):
            continue
        k = squash(b['title'])
        if k:
            by_key.setdefault(k, []).append(b)
    return by_key


def lyrics_key(b):
    return squash(b.get('lyrics') or '')


def match(title, by_key):
    """The bhajan a video is of, or None. A segment matches a bhajan whose
    squashed title equals it, or is a prefix of it (catalog titles are the
    opening words of the first line; videos often spell out the whole line).
    The longest matching title wins; ties between same-titled bhajans are
    broken by how far the title follows each one's lyrics."""
    best = None
    for seg in candidates(title):
        for k, bs in by_key.items():
            if seg == k or (len(k) >= MIN_KEY and seg.startswith(k)):
                if not best or len(k) > len(best[0]):
                    best = (k, bs, seg)
    if not best:
        return None
    k, bs, seg = best
    if len(bs) == 1:
        return bs[0]
    scored = sorted(((len(os.path.commonprefix([seg, lyrics_key(b)])), b['id'], b) for b in bs), reverse=True)
    if scored[0][0] > scored[1][0]:
        return scored[0][2]
    return None  # same-titled bhajans the title can't tell apart


def write_markdown(bhajan_id, videos):
    path = os.path.join(BHAJANS, bhajan_id + '.md')
    with open(path, encoding='utf-8') as f:
        content = f.read()
    new = re.sub(r'\n## Video\r?\n\r?\n.*?(?=\n## |\n---|\Z)', '', content, flags=re.DOTALL)
    if videos:
        section = '\n## Video\n\n' + '\n'.join(
            f'- [▶ {v["title"].replace("]", ")").replace("[", "(")}](https://www.youtube.com/watch?v={v["id"]})'
            for v in videos) + '\n'
        m = re.search(r'\n---\s*\n', new)
        at = m.start() if m else len(new.rstrip('\n'))
        new = new[:at].rstrip('\n') + '\n' + section + new[at:]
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
        json.dump(catalog, f, ensure_ascii=False, separators=(',', ':'))
    print(f'Updated {changed} markdown files and {CATALOG}')


if __name__ == '__main__':
    main()
