#!/usr/bin/env python3
"""Take bhajans' titles, lyrics and meanings from their Sri Sathya Sai Bhajans
YouTube videos, over the Sai Rhythms text.

The channel's single-bhajan videos (the ones scripts/fetch-youtube.py links as
a bhajan's own video, not a compilation chapter) carry the bhajan as sung in
Prasanthi Nilayam: the video title names it, and the description has
"Lyrics:" and "Meaning:" sections. Where a video has them, they replace the
bhajan's title (# heading), ## Lyrics and ## Meaning; the bhajan keeps its id,
so sessions and links to it still work.

    python scripts/fetch-youtube-lyrics.py            # fetch descriptions + write
    python scripts/fetch-youtube-lyrics.py --offline  # use cached descriptions only
    python scripts/fetch-youtube-lyrics.py --dry-run  # report, write nothing

Descriptions are cached in .youtube/descriptions/ (a few requests/s, resumable).
Left alone:
  - a video linked to several same-titled bhajans (different tunes, and often
    different words — which one the video sings isn't known);
  - lyrics that share too little with the bhajan's current lyrics (the video
    is probably another bhajan with a similar title), listed for review.
Run scripts/transliterate-lyrics.py afterwards to redo the native-script lyrics.
"""

import json
import os
import re
import sys
import time
import urllib.request
from concurrent.futures import ThreadPoolExecutor
from difflib import SequenceMatcher

sys.path.insert(0, os.path.dirname(__file__))
from bhajan_match import lyrics_similarity, squash  # noqa: E402

from catalog import CATALOG, app_edits, put_back, save_catalog

BHAJANS = 'bhajans'
CACHE = os.path.join('.youtube', 'descriptions')  # <video id>.json: {title, description}
WATCH_URL = 'https://www.youtube.com/watch?v='
MIN_SIMILAR = 0.5  # squashed-lyrics similarity below which a video is taken for another bhajan
# Videos whose description is right but whose title isn't the bhajan's ("… Instrumental")
TITLE_NOISE = re.compile(r'\s*\b(instrumental|unplugged|karaoke|with lyrics|lyrical)\b.*$', re.I)
# Videos checked by hand: words differ a lot from Sai Rhythms', but it's the same bhajan
SAME = set()
# Videos checked by hand that sing another bhajan than the one they're linked to
SKIP = set()


def fetch_description(vid):
    req = urllib.request.Request(WATCH_URL + vid, headers={'User-Agent': 'Mozilla/5.0', 'Accept-Language': 'en'})
    page = urllib.request.urlopen(req, timeout=30).read().decode('utf-8', 'replace')
    desc = re.search(r'"shortDescription":"((?:[^"\\]|\\.)*)"', page)
    title = re.search(r'<meta name="title" content="([^"]*)"', page)
    return {'title': title.group(1) if title else '',
            'description': json.loads(f'"{desc.group(1)}"') if desc else ''}


def crawl(vids, workers=3):
    os.makedirs(CACHE, exist_ok=True)
    todo = [v for v in vids if not os.path.exists(os.path.join(CACHE, v + '.json'))]
    print(f'Descriptions: {len(vids) - len(todo)} cached, {len(todo)} to fetch', flush=True)

    def one(vid):
        try:
            out = fetch_description(vid)
        except Exception as e:  # network trouble: leave it uncached, to retry next run
            print(f'  {vid}: {e}', flush=True)
            time.sleep(5)
            return
        with open(os.path.join(CACHE, vid + '.json'), 'w', encoding='utf-8') as f:
            json.dump(out, f, ensure_ascii=False)
        time.sleep(0.5)

    with ThreadPoolExecutor(workers) as pool:
        for n, _ in enumerate(pool.map(one, todo), 1):
            if n % 50 == 0 or n == len(todo):
                print(f'  {n}/{len(todo)}', flush=True)


def load(vid):
    path = os.path.join(CACHE, vid + '.json')
    if not os.path.exists(path):
        return None
    with open(path, encoding='utf-8') as f:
        return json.load(f)


HEAD = re.compile(r'^\s*(lyrics|meaning)\s*[:\-–]?\s*$', re.I)
# Where the song text ends and the channel's boilerplate begins
STOP = re.compile(r'https?://|www\.|@\w|^\s*#|\bnow you can\b|prasanthi connect|for feedback|'
                  r'special thanks|recorded|media centre|for more updates|podcasts?\b|subscribe|whatsapp|telegram|explore more|'
                  r'^\s*(google|apple|website)\s*[:-]', re.I)


def sections(description):
    """{'lyrics': text, 'meaning': text} from a description's "Lyrics:" and
    "Meaning:" sections, each running to the next heading or the boilerplate."""
    out, cur = {}, None
    for line in description.splitlines():
        m = HEAD.match(line)
        if m:
            cur = m.group(1).lower()
            out[cur] = []
            continue
        if cur and STOP.search(line):
            cur = None
        if cur:
            out[cur].append(line.rstrip())
    return {k: re.sub(r'\n{3,}', '\n\n', '\n'.join(v)).strip() for k, v in out.items() if '\n'.join(v).strip()}


def video_name(title):
    """"742 - Madhusudana Hey Muralidhara | Sri Sathya Sai Bhajans" → "Madhusudana Hey Muralidhara"."""
    # "… I Baba Sings": a capital I stands in for the bar now and then
    name = re.split(r'\s*[|｜]\s*|\s+I\s+', re.sub(r'^\s*\d+\s*-\s*', '', title))[0]
    return re.sub(r'\s+', ' ', name).strip()


# A video of the bhajan in another language or arrangement: its words or name aren't the bhajan's own
VARIANT = re.compile(r'\bversion\b|instrumental|karaoke|unplugged|fusion|medley|tutorial|\blearn\b', re.I)


# Lyrics given line by line with their translation (stotrams): not singable text
ENGLISH = re.compile(r'\b(the|of|and|unto|they|them|who|is|are|which|with)\b', re.I)


def has_translation(lyrics):
    lines = [l for l in lyrics.splitlines() if l.strip()]
    return sum(len(ENGLISH.findall(l)) >= 2 for l in lines) > len(lines) / 5


def full_name(name, old, lyrics):
    """The video's name for the bhajan, unless it's cut short ("Prabhu
    Ramachandra Ke Doota" for "Prabhu Ramachandra Ke Dootha Hanumantha"): then
    as many words of the video's first lyric line as the old title has."""
    if not name:
        return old
    n = len(old.split())
    first = (lyrics.splitlines() or [''])[0].split()
    if (n > len(name.split()) and squash(old, True).startswith(squash(name, True)) and len(first) >= n
            and squash(' '.join(first[:len(name.split())]), True) == squash(name, True)):
        return re.sub(r'[,.;!]+$', '', ' '.join(first[:n]))
    return name


def set_title(content, title):
    return re.sub(r'^# .+$', lambda _: f'# {title}', content, count=1, flags=re.M)


def set_section(content, heading, text):
    """Replace "## <heading>"'s body (not "## Lyrics (Devanagari)"), or add the
    section before the native lyrics / Audio / footer."""
    pattern = r'(\n## ' + re.escape(heading) + r'\r?\n\r?\n).*?(?=\r?\n## |\r?\n---\r?\n|\Z)'
    if re.search(pattern, content, flags=re.S):
        return re.sub(pattern, lambda m: m.group(1) + text + '\n', content, count=1, flags=re.S)
    m = re.search(r'\n## (?!Details|Lyrics\r?\n)|\n---\s*\n', content)
    at = m.start() if m else len(content.rstrip('\n'))
    return content[:at].rstrip('\n') + f'\n\n## {heading}\n\n{text}\n' + content[at:]


def set_note(content, vid):
    """"> **Lyrics:** [Sri Sathya Sai Bhajans](video)" under the source line."""
    note = f'> **Lyrics:** [Sri Sathya Sai Bhajans]({WATCH_URL}{vid})'
    content = re.sub(r'\n> \*\*Lyrics:\*\* .*\n', '\n', content)
    m = re.search(r'^> \*\*Source:\*\*.*$', content, flags=re.M)
    if m:
        return content[:m.end()] + '\n>\n' + note + content[m.end():]
    m = re.search(r'^# .+$', content, flags=re.M)
    return content[:m.end()] + '\n\n' + note + content[m.end():]


def main():
    args = sys.argv[1:]
    with open(CATALOG, encoding='utf-8') as f:
        catalog = json.load(f)
    owners = {}
    for b in catalog:
        for v in b.get('videos') or []:
            if 'start' not in v:
                owners.setdefault(v['id'], []).append(b['id'])
    if '--offline' not in args:
        crawl(sorted(owners))
    dry = '--dry-run' in args

    by_id = {b['id']: b for b in catalog}
    changed, doubtful, tied, no_lyrics = [], [], 0, 0
    for b in catalog:
        own = [v for v in b.get('videos') or [] if 'start' not in v and v['id'] not in SKIP]
        if any(len(owners[v['id']]) > 1 for v in own):
            tied += 1
            continue
        # The plain video first, then arrangements (an Unplugged take still has the words)
        own.sort(key=lambda v: bool(VARIANT.search(v['title'])))
        for v in own:
            d = load(v['id'])
            parts = sections(d['description']) if d else {}
            if (not parts.get('lyrics') or re.search(r'\bversion\b', v['title'], re.I)
                    or has_translation(parts['lyrics'])):
                continue
            score = lyrics_similarity(parts['lyrics'], b.get('lyrics'))
            if b.get('lyrics') and score < MIN_SIMILAR and v['id'] not in SAME:
                doubtful.append((score, b['id'], v['id'], v['title']))
                break
            title = b['title'] if VARIANT.search(v['title']) else full_name(video_name(v['title']), b['title'], parts['lyrics'])
            changed.append((b['id'], v['id'], title, parts))
            break
        else:
            no_lyrics += bool(own)

    print(f'{len(changed)} bhajans take their YouTube title/lyrics; {tied} skipped (video shared by '
          f'same-titled bhajans), {no_lyrics} videos without lyrics, {len(doubtful)} doubtful')
    for score, b_id, vid, title in sorted(doubtful):
        print(f'  doubtful {score:.2f}  {b_id}  {WATCH_URL}{vid}  {title}')
    if dry:
        for b_id, vid, title, parts in changed:
            if title != by_id[b_id]['title']:
                print(f'  title  {by_id[b_id]["title"]!r} → {title!r}')
        return

    n_md = 0
    edits = app_edits(catalog)
    for b_id, vid, title, parts in changed:
        entry = by_id[b_id]
        entry['title'], entry['lyrics'] = title, parts['lyrics']
        if parts.get('meaning'):
            entry['meaning'] = parts['meaning']
        path = os.path.join(BHAJANS, b_id + '.md')
        if not os.path.exists(path):
            continue  # added in the app: only what it has no text for yet is filled in
        with open(path, encoding='utf-8') as f:
            content = f.read()
        new = set_section(set_title(content, title), 'Lyrics', parts['lyrics'])
        if parts.get('meaning'):
            new = set_section(new, 'Meaning', parts['meaning'])
        new = set_note(new, vid)
        if new != content:
            with open(path, 'w', encoding='utf-8') as f:
                f.write(new)
            n_md += 1
    put_back(catalog, edits)
    save_catalog(catalog, CATALOG)
    print(f'Updated {n_md} markdown files and {CATALOG}')


if __name__ == '__main__':
    main()
