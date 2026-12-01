"""Match titles from other sources (YouTube videos, Media Centre posts) to
bhajans in the catalog, tolerating the many ways a title gets transliterated.

    from bhajan_match import build_index, match
    by_key = build_index(catalog)
    bhajan = match('357 - Aao Aao Nandalala | Radio Sai Bhajans', by_key)
"""

import os
import re

# Bhajans whose titles are everyday phrases that turn up in unrelated titles
# ("Start the day with Shiva"); only a source's hand-pinned list can link these
NEVER = {'start-day'}

# Title boilerplate that never names the song
NOISE = re.compile(
    r'\b(sri\s+)?sathya\s+sai\s+(baba\s+)?bhajans?\b|\b(radio\s*)?sai\s+bhajans?\b|\bbhajans?\b|'
    r'\bprasanthi\s+nilayam\b|\bprashanti\s+nilayam\b|\bputtaparthi\b|\bwith\s+lyrics\b|'
    r'\blyrics?\b|\bofficial\b|\bvideo\b|\baudio\b|\blive\b|\bfull\b|\bhd\b|\b4k\b|'
    r'#\w+', re.I)
# Titles separate the song name from the rest with one of these
SEPARATORS = re.compile(r'\s*(?:\||｜|–|—|\s-\s|::|\(|\[)\s*', re.I)
CREDIT = re.compile(r'\s(?:by|sung by)\s.*$', re.I)  # "… by Bhagawan Sri Sathya Sai Baba" names the singer

MIN_KEY = 8      # squashed letters; shorter bhajan titles must match a whole segment
MIN_PARTIAL = 12  # a video title this long may name just the start of a catalog title
# Compilations ("Must Listen Rama Bhajans", "Vol - 6") are never one bhajan's recording
COMPILATION = re.compile(r'\bvol\b|volume|playlist|\btop\s+\d|jukebox|non\s*-?stop|medley|'
                         r'(?<!sathya sai )(?<!radio sai )(?<!sai )\bbhajans\b', re.I)
# Languages these sources don't sing in: a same-titled bhajan in one of these
# (e.g. the Japanese "Guru Baba Guru Baba") never competes for a match
FOREIGN = re.compile(r'english|spanish|japanese|chinese|french|german|italian|portuguese|russian|'
                     r'dutch|greek|hebrew|indonesian|malay|swahili|thai|vietnamese|polish|croatian', re.I)


def squash(text):
    """Spelling-tolerant key: transliterations of the same word vary a lot
    ("Shree"/"Sri", "Gajaanana"/"Gajanana", "Vittala"/"Vitthala")."""
    s = re.sub(r'ey\b', 'e', text.lower())   # "Harey" → "Hare"
    s = re.sub(r'bhajore\b', 'bhajare', s)
    s = re.sub(r'[^a-z]', '', s)
    s = s.replace('shree', 'sri').replace('shri', 'sri')
    s = re.sub(r'([bcdgjkptv])h', r'\1', s)  # aspirates: bh→b, th→t, …
    s = s.replace('sh', 's').replace('w', 'v').replace('z', 'j')
    s = s.replace('ee', 'i').replace('oo', 'u').replace('y', 'i')
    s = re.sub(r'(.)\1+', r'\1', s)          # doubled letters: aa→a, tt→t
    return s


def candidates(title):
    """Squashed keys for the parts of a title that could be the song name."""
    clean = NOISE.sub(' ', title)
    parts = [p for p in SEPARATORS.split(clean) if p and p.strip()]
    keys = [squash(CREDIT.sub('', p)) for p in parts]
    return [k for k in keys if k]


def build_index(catalog):
    by_key = {}
    for b in catalog:
        if b['id'] in NEVER:
            continue
        if b.get('type') not in (None, 'bhajan', 'stotram', 'prayer', 'arathi', 'kriti'):
            continue
        k = squash(b['title'])
        if k:
            by_key.setdefault(k, []).append(b)
    return by_key


def lyrics_key(b):
    return squash(b.get('lyrics') or '')


def is_compilation(title):
    t = re.sub(r'#\w+', ' ', title)                       # hashtags
    t = re.sub(r'instrumental\s+veena\s+devi\s+bhajans', ' ', t, flags=re.I)  # Nadasudha series label
    return bool(COMPILATION.search(re.sub(r'\s+', ' ', t)))


def match(title, by_key):
    """The bhajan a title is of, or None. A segment matches a bhajan whose
    squashed title equals it, or is a prefix of it (catalog titles are the
    opening words of the first line; other sources often spell out the whole line).
    The longest matching title wins. Failing that, a long enough segment
    may be the start of a catalog title, if only one title starts that way.
    Ties between same-titled bhajans are broken by how far the title follows
    each one's lyrics."""
    if is_compilation(title):
        return None
    best = None
    segs = candidates(title)
    for seg in segs:
        for k, bs in by_key.items():
            if seg == k or (len(k) >= MIN_KEY and seg.startswith(k)):
                if not best or len(k) > len(best[0]):
                    best = (k, bs, seg)
    if not best:
        for seg in segs:
            if len(seg) < MIN_PARTIAL:
                continue
            keys = [k for k in by_key if k.startswith(seg)]
            if len(keys) == 1:
                best = (keys[0], by_key[keys[0]], seg)
                break
    if not best:
        return None
    k, bs, seg = best
    if len(bs) > 1:
        bs = [b for b in bs if not FOREIGN.search(b.get('language') or '')] or bs
    if len(bs) == 1:
        return bs[0]
    scored = sorted(((len(os.path.commonprefix([seg, lyrics_key(b)])), b['id'], b) for b in bs), reverse=True)
    if scored[0][0] > scored[1][0]:
        return scored[0][2]
    return None  # same-titled bhajans the title can't tell apart


def replace_section(content, heading, lines):
    """content with its "## <heading>" section replaced by these lines (dropped
    when there are none), placed before the closing "---" footer."""
    new = re.sub(r'\n## ' + re.escape(heading) + r'\r?\n\r?\n.*?(?=\n## |\n---|\Z)', '', content, flags=re.DOTALL)
    if lines:
        section = f'\n## {heading}\n\n' + '\n'.join(lines) + '\n'
        m = re.search(r'\n---\s*\n', new)
        at = m.start() if m else len(new.rstrip('\n'))
        new = new[:at].rstrip('\n') + '\n' + section + new[at:]
    return new
