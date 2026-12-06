"""Match titles from other sources (YouTube videos, Media Centre posts) to
bhajans in the catalog, tolerating the many ways a title gets transliterated.

    from bhajan_match import build_index, match
    by_key = build_index(catalog)
    bhajan = match('357 - Aao Aao Nandalala | Radio Sai Bhajans', by_key)
"""

import os
import re
from difflib import SequenceMatcher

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
MIN_FUZZY = 10    # loose matching may also place a title this long that's spelled a little differently
FUZZY = 0.87      # … if it's this similar to one catalog title (difflib ratio) and clearly closer than the rest,
FUZZY_PREFIX = 0.93  # or, compared on its first words only, this similar
# Compilations ("Must Listen Rama Bhajans", "Vol - 6") and series episodes are never one bhajan's recording
COMPILATION = re.compile(r'\bvol\b|volume|playlist|\btop\s+\d|jukebox|non\s*-?stop|medley|\bepisode\b|\bpromo\b|'
                         r'(?<!sathya sai )(?<!radio sai )(?<!sai )\bbhajans\b', re.I)
# Languages these sources don't sing in: a same-titled bhajan in one of these
# (e.g. the Japanese "Guru Baba Guru Baba") never competes for a match
FOREIGN = re.compile(r'english|spanish|japanese|chinese|french|german|italian|portuguese|russian|'
                     r'dutch|greek|hebrew|indonesian|malay|swahili|thai|vietnamese|polish|croatian', re.I)


def squash(text, loose=False):
    """Spelling-tolerant key: transliterations of the same word vary a lot
    ("Shree"/"Sri", "Gajaanana"/"Gajanana", "Vittala"/"Vitthala"). Loose keys
    also drop a word's final "a" ("Bhajan"/"Bhajana", "Ram"/"Rama") and read
    "Mein" as "Mey", "Hain" as "Hai" and "ou" as "au", which
    places more titles but makes more of them collide."""
    s = text.lower()
    if loose:
        s = re.sub(r'(?<=[a-z]{3})a\b', '', s)
        s = re.sub(r'\bmein\b', 'mey', s)   # "Mandir Mein" / "Mandir Mey"
        s = re.sub(r'\bhain\b', 'hai', s).replace('ou', 'au')  # "Sai Hain" / "Sai Hai", "Kousalya" / "Kausalya"
    s = re.sub(r'ey\b', 'e', s)   # "Harey" → "Hare"
    s = re.sub(r'bhajore\b', 'bhajare', s)
    s = re.sub(r'[^a-z]', '', s)
    s = s.replace('shree', 'sri').replace('shri', 'sri')
    s = re.sub(r'([bcdgjkptv])h', r'\1', s)  # aspirates: bh→b, th→t, …
    s = s.replace('sh', 's').replace('w', 'v').replace('z', 'j')
    s = s.replace('ee', 'i').replace('oo', 'u').replace('y', 'i')
    s = re.sub(r'(.)\1+', r'\1', s)          # doubled letters: aa→a, tt→t
    return s


def candidates(title, loose=False):
    """Squashed keys for the parts of a title that could be the song name."""
    clean = NOISE.sub(' ', title)
    parts = [p for p in SEPARATORS.split(clean) if p and p.strip()]
    keys = [squash(CREDIT.sub('', p), loose) for p in parts]
    return [k for k in keys if k]


def build_index(catalog, loose=False):
    by_key = {}
    for b in catalog:
        if b['id'] in NEVER:
            continue
        if b.get('type') not in (None, 'bhajan', 'stotram', 'prayer', 'arathi', 'kriti'):
            continue
        k = squash(b['title'], loose)
        if k:
            by_key.setdefault(k, []).append(b)
    return by_key


def lyrics_key(b, loose=False):
    return squash(b.get('lyrics') or '', loose)


def is_compilation(title):
    t = re.sub(r'#\w+', ' ', title)                       # hashtags
    t = re.sub(r'instrumental\s+veena\s+devi\s+bhajans', ' ', t, flags=re.I)  # Nadasudha series label
    return bool(COMPILATION.search(re.sub(r'\s+', ' ', t)))


def match(title, by_key, loose=False, ties=False):
    """The bhajan a title is of, or None. A segment matches a bhajan whose
    squashed title equals it, or is a prefix of it (catalog titles are the
    opening words of the first line; other sources often spell out the whole line).
    The longest matching title wins. Failing that, a long enough segment
    may be the start of a catalog title, if only one title starts that way.
    Ties between same-titled bhajans are broken by how far the title follows
    each one's lyrics; with ties=True, bhajans that still tie (the same opening
    words sung to different tunes) are all returned, as a list. by_key must be
    built with the same loose setting, which also allows near-spellings
    (fuzzy())."""
    if is_compilation(title):
        return [] if ties else None
    best = None
    segs = candidates(title, loose)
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
    if not best and loose:
        best = fuzzy(segs, by_key)
    if not best:
        return [] if ties else None
    k, bs, seg = best
    if len(bs) > 1:
        bs = [b for b in bs if not FOREIGN.search(b.get('language') or '')] or bs
    if len(bs) == 1:
        return bs if ties else bs[0]
    scored = sorted(((len(os.path.commonprefix([seg, lyrics_key(b, loose)])), b['id'], b) for b in bs),
                    key=lambda r: (r[0], r[1]), reverse=True)
    if scored[0][0] > scored[1][0]:
        return [scored[0][2]] if ties else scored[0][2]
    if ties:
        return [b for n, _, b in scored if n == scored[0][0]]
    return None  # same-titled bhajans the title can't tell apart


def fuzzy(segs, by_key):
    """(key, bhajans, segment) for the catalog title a segment is a near-spelling
    of ("Mandir Mein Aao Madhava" / "Mandir Mey Aao Madhava"), or None. A segment
    longer than the title is compared on its first words only, as titles are the
    opening words of the first line, and must then be closer still."""
    scores = {}
    for seg in segs:
        if len(seg) < MIN_FUZZY:
            continue
        for k in by_key:
            if len(k) < MIN_FUZZY or k[0] != seg[0]:
                continue
            if len(seg) > len(k):
                r = SequenceMatcher(None, seg[:len(k)], k).ratio()
                r = r if r >= FUZZY_PREFIX else 0
            else:
                r = SequenceMatcher(None, seg, k).ratio()
            if r > scores.get(k, (0,))[0]:
                scores[k] = (r, seg)
    ranked = sorted(scores.items(), key=lambda kv: kv[1][0], reverse=True)
    if not ranked or ranked[0][1][0] < FUZZY:
        return None
    if len(ranked) > 1 and ranked[1][1][0] > ranked[0][1][0] - 0.04:
        return None  # two titles about as close: can't tell which
    k, (_, seg) = ranked[0]
    return k, by_key[k], seg


def lyrics_similarity(new, old):
    """Share of the new lyrics' words (spelling-tolerant) that the old lyrics
    also have: low means the source is probably singing another bhajan."""
    words = lambda t: {squash(w, loose=True) for w in re.findall(r'[A-Za-z]+', t or '') if len(w) > 2}
    a, b = words(new), words(old)
    return len(a & b) / len(a) if a else 0.0


def replace_section(content, heading, lines):
    """content with its "## <heading>" section replaced by these lines (dropped
    when there are none). An existing section is replaced where it stands; a
    new one goes before the closing "---" footer."""
    pattern = r'\n## ' + re.escape(heading) + r'\r?\n\r?\n.*?(?=\n## |\n---|\Z)'
    if lines and re.search(pattern, content, flags=re.DOTALL):
        section = f'\n## {heading}\n\n' + '\n'.join(lines) + '\n'
        return re.sub(pattern, lambda _: section, content, count=1, flags=re.DOTALL)
    new = re.sub(pattern, '', content, flags=re.DOTALL)
    if lines:
        section = f'\n## {heading}\n\n' + '\n'.join(lines) + '\n'
        m = re.search(r'\n---\s*\n', new)
        at = m.start() if m else len(new.rstrip('\n'))
        new = new[:at].rstrip('\n') + '\n' + section + new[at:]
    return new
