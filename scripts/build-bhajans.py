#!/usr/bin/env python3
"""Parse all bhajan markdown files and generate data/bhajans.json.

Run scripts/add-pitch-scale.py afterwards: this leaves out the split pitch and
scale fields it adds. Fields edited in the app (listed in the bhajan's `edited`)
keep the app's value over the markdown's; to go back to the markdown for some
bhajans, name them: build-bhajans.py --markdown <id> [<id> ...]
"""

import os
import re
import json
import sys


# ## Audio section headings -> track type (see fetch-sairhythms.py); the last three
# come from the ## Media Centre section (fetch-mediacentre.py)
TRACK_KINDS = {'Audio': 'main', "Swami's Voice": 'golden', 'Instrumental': 'instrumental',
               'Tutorial': 'tutorial', 'Karaoke': 'karaoke',
               'Prasanthi Mandir': 'mandir', 'Album': 'album', 'Bhajan Tutor': 'tutorial'}


# Song type, from Sai Rhythms' song tags plus title keywords (the site's tagging
# is incomplete — e.g. several ashtakams/mantras carry no "Prayers" tag).
# bhajan | stotram (stotrams, ashtakams, ashtothrams) | prayer (prayers & mantras,
# e.g. suprabhatham, gayathri mantra) | arathi | kriti | carol | song
ALBUM_TAGS = {'Abhayankara Sai', 'Ageless One', "Flyin' Free", 'Heart Voice', 'I Keep Feeling',
              'Living Love', 'Love To Love', 'My Light Never Dims', 'My Sweet', 'Now And Forever',
              'O Holy Presence', 'Reveal Yourself', 'Ribbons Of Light', 'Sai Of Love',
              'Second Coming', 'Solar Love'}
PRAYER_TAGS = {'Prayers', 'Suprabhatham', '108', 'Food'}
STOTRAM_TITLE = re.compile(r'sto?th?ram|ashtak|ashto?th?ram', re.I)
PRAYER_TITLE = re.compile(r'suprabha|\bmantr', re.I)
ARATHI_TITLE = re.compile(r'^(mangala\s+)?aa?rat(h)?i$', re.I)


def song_type(title, tags):
    tags = set(tags or [])
    if 'Kritis' in tags:
        return 'kriti'
    if 'Carols' in tags:
        return 'carol'
    if 'Arathi' in tags or ARATHI_TITLE.match(title or ''):
        return 'arathi'
    if STOTRAM_TITLE.search(title or ''):
        return 'stotram'
    if tags & PRAYER_TAGS or PRAYER_TITLE.search(title or ''):
        return 'prayer'
    if tags & ALBUM_TAGS:
        return 'song'
    return 'bhajan'


def clean_pitch(raw):
    """Extract just the pitch value (e.g., '2 Pancham / D') from raw field."""
    if not raw:
        return None
    raw = raw.strip()
    # Match patterns like "1 Pancham / C", "2.5 Madhyam / G#", "2.5 Pancham / E Flat"
    m = re.match(r'^(\d+\.?\d*\s+\w+)\s*/\s*([A-G])(#|♭|b|\s*Flat|\s*Sharp)?', raw)
    if m:
        note, acc = m.group(2), (m.group(3) or '').strip()
        if acc in ('#', 'Sharp'):
            note += '#'
        elif acc in ('♭', 'b', 'Flat'):
            # The app's pitch vocabulary uses sharps only (E♭ → D#, B♭ → A#)
            note = {'C': 'B', 'D': 'C#', 'E': 'D#', 'F': 'E', 'G': 'F#', 'A': 'G#', 'B': 'A#'}[note]
        return f'{m.group(1)} / {note}'
    # Match just a note or number as fallback
    return raw[:40].strip()


def parse_bhajan(filepath):
    with open(filepath, encoding='utf-8') as f:
        content = f.read()

    filename = os.path.basename(filepath)
    bhajan_id = filename[:-3]  # strip .md

    # Title
    m = re.search(r'^# (.+)$', content, re.MULTILINE)
    title = m.group(1).strip() if m else bhajan_id.replace('-', ' ').title()

    # Source URL
    m = re.search(r'\[Sai Rhythms\]\(([^)]+)\)', content)
    source_url = m.group(1) if m else None

    # Audio — "- **Kind** (caption): [▶ Listen](url)" lines, or the older single
    # "[▶ Listen](url)" line, in the ## Audio section; then the Media Centre's
    # recordings, whose lines end in " · [Source](post url)"
    audio_tracks = []
    m = re.search(r'## Audio\r?\n\r?\n(.*?)(?=\r?\n## |\r?\n---|\Z)', content, re.DOTALL)
    mc = re.search(r'## Media Centre\r?\n\r?\n(.*?)(?=\r?\n## |\r?\n---|\Z)', content, re.DOTALL)
    for line in (m.group(1).splitlines() if m else []) + (mc.group(1).splitlines() if mc else []):
        t = re.match(r'^- \*\*(.+?)\*\*(?: \((.*)\))?: \[▶ Listen\]\((\S+)\)(?: · \[Source\]\((\S+)\))?$', line.strip())
        if t and t.group(1) in TRACK_KINDS:
            audio_tracks.append({'type': TRACK_KINDS[t.group(1)], 'label': t.group(2) or '', 'url': t.group(3),
                                 **({'source': t.group(4)} if t.group(4) else {})})
            continue
        t = re.match(r'^\[▶ Listen\]\((\S+)\)$', line.strip())
        if t:
            audio_tracks.append({'type': 'main', 'label': '', 'url': t.group(1)})
    audio_url = next((t['url'] for t in audio_tracks if t['type'] == 'main'), None)

    # YouTube videos — "- [▶ Title](https://www.youtube.com/watch?v=ID)" (or
    # "…&t=199s) · 3:19–7:44" for a compilation's chapter) lines in
    # the ## Video section (scripts/fetch-youtube.py)
    videos = []
    m = re.search(r'## Video\r?\n\r?\n(.*?)(?=\r?\n## |\r?\n---|\Z)', content, re.DOTALL)
    for line in (m.group(1).splitlines() if m else []):
        t = re.match(r'^- \[▶ (.*)\]\(https://www\.youtube\.com/watch\?v=([\w-]{11})(?:&t=\d+s)?\)'
                     r'(?: · ([\d:]+)–([\d:]+))?$', line.strip())
        if t:
            v = {'id': t.group(2), 'title': t.group(1)}
            if t.group(3):  # a compilation's chapter: "· 3:19–7:44"
                secs = lambda c: sum(int(n) * 60 ** i for i, n in enumerate(reversed(c.split(':'))))
                v['start'], v['end'] = secs(t.group(3)), secs(t.group(4))
            videos.append(v)

    # Details table fields
    def get_field(field_name):
        pattern = rf'\|\s*\*\*{re.escape(field_name)}\*\*\s*\|\s*([^|]+)\s*\|'
        m = re.search(pattern, content)
        return m.group(1).strip() if m else None

    # Sai Rhythms song tags, e.g. "Prayers, Vintage"
    tags = [t.strip() for t in (get_field('Tags') or '').split(',') if t.strip()]

    # Lyrics section
    m = re.search(r'## Lyrics\r?\n\r?\n(.*?)(?=\r?\n## |\r?\n---\r?\n|\Z)', content, re.DOTALL)
    lyrics = m.group(1).strip() if m else None

    # Native-script lyrics, e.g. "## Lyrics (Devanagari)" (scripts/transliterate-lyrics.py)
    m = re.search(r'## Lyrics \(([^)]+)\)\r?\n\r?\n(.*?)(?=\r?\n## |\r?\n---\r?\n|\Z)', content, re.DOTALL)
    lyrics_script, lyrics_native = (m.group(1), m.group(2).strip()) if m else (None, None)

    # Meaning section
    m = re.search(r'## Meaning\r?\n\r?\n(.*?)(?=\r?\n## |\r?\n---\r?\n|\Z)', content, re.DOTALL)
    meaning = m.group(1).strip() if m else None

    return {
        'id': bhajan_id,
        'title': title,
        'deity': get_field('Deity'),
        'language': get_field('Language'),
        'raga': get_field('Raga'),
        'beat': get_field('Beat'),
        'tempo': get_field('Tempo'),
        'level': get_field('Level'),
        'gents_pitch': clean_pitch(get_field('Gents Pitch')),
        'ladies_pitch': clean_pitch(get_field('Ladies Pitch')),
        'lyrics': lyrics,
        'lyrics_native': lyrics_native,
        'lyrics_script': lyrics_script,
        'meaning': meaning,
        'audio_url': audio_url,
        'audio_tracks': audio_tracks,
        **({'videos': videos} if videos else {}),
        'tags': tags,
        'type': song_type(title, tags),
        'source_url': source_url,
    }


def keep_app_edits(built, current):
    """Carry the fields edited in the app (js/store.js, applyBhajanEdits) over to a
    bhajan built from markdown. A field the markdown has caught up with is let go.
    Returns the fields where the two differ."""
    kept = []
    for field in current.get('edited') or []:
        if field in built and (built[field] or None) == (current.get(field) or None):
            continue
        if field in current:
            built[field] = current[field]
        else:
            built.pop(field, None)
        kept.append(field)
    if kept:
        built['edited'] = kept
    return kept


def main():
    use_markdown = set(sys.argv[2:]) if sys.argv[1:2] == ['--markdown'] else set()
    # Run from repo root
    bhajans_dir = 'bhajans'
    if not os.path.isdir(bhajans_dir):
        print(f'Error: {bhajans_dir}/ not found. Run from repo root.', file=sys.stderr)
        sys.exit(1)

    os.makedirs('data', exist_ok=True)

    files = sorted(f for f in os.listdir(bhajans_dir) if f.endswith('.md'))
    bhajans = []
    errors = []

    for filename in files:
        filepath = os.path.join(bhajans_dir, filename)
        try:
            bhajan = parse_bhajan(filepath)
            bhajans.append(bhajan)
        except Exception as e:
            errors.append(f'{filename}: {e}')

    # Bhajans added or edited in the app live only in data/bhajans.json (the
    # app commits that file, not markdown); keep the ones with no markdown file
    kept = []
    if os.path.exists('data/bhajans.json'):
        with open('data/bhajans.json', encoding='utf-8') as f:
            current = json.load(f)
        built = {b['id'] for b in bhajans}
        kept = [b for b in current if b.get('id') and b['id'] not in built]
        by_id = {b.get('id'): b for b in current}
        for b in bhajans:
            fields = keep_app_edits(b, by_id.get(b['id'], {})) if b['id'] not in use_markdown else []
            if fields:
                print(f"Kept from the app: {b['id']}: {', '.join(fields)}")
        bhajans.extend(kept)

    # Sort by title (case-insensitive)
    bhajans.sort(key=lambda b: b['title'].lower())

    output_path = 'data/bhajans.json'
    with open(output_path, 'w', encoding='utf-8') as f:
        json.dump(bhajans, f, ensure_ascii=False, separators=(',', ':'))

    size_kb = os.path.getsize(output_path) / 1024
    print(f'Generated {len(bhajans)} bhajans → {output_path} ({size_kb:.0f} KB)'
          + (f', incl. {len(kept)} added in the app' if kept else ''))

    if errors:
        print(f'\n{len(errors)} errors:')
        for e in errors:
            print(f'  {e}')


if __name__ == '__main__':
    main()
