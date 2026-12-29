#!/usr/bin/env python3
"""Add native-script lyrics to bhajans whose lyrics are romanized Indic text.

Transliteration is word by word through a reviewed dictionary per script
(scripts/translit/<code>.tsv: "roman<TAB>native", one word per line). Words
missing from the dictionary are looked up with Google Input Tools and added,
so the dictionary only ever grows and stays hand-editable. An entry whose roman
side has several words ("bhava raga<TAB>भाव राग") is a phrase: it wins over the
single-word entries, for words whose spelling depends on context.

    python scripts/transliterate-lyrics.py           # fetch missing words + write
    python scripts/transliterate-lyrics.py --offline # write using the dictionary only

The result goes in a "## Lyrics (<Script>)" section after "## Lyrics" in each
bhajan's markdown, and in the lyrics_native / lyrics_script fields of
data/bhajans.json.
"""

import json
import os
import re
import sys
import time
import urllib.parse
import urllib.request

from catalog import CATALOG, save_catalog

BHAJANS = 'bhajans'
DICT_DIR = os.path.join(os.path.dirname(__file__), 'translit')

# Input Tools code → script name shown in the app
SCRIPTS = {
    'hi': 'Devanagari', 'mr': 'Devanagari', 'ne': 'Devanagari',
    'ta': 'Tamil', 'te': 'Telugu', 'kn': 'Kannada', 'ml': 'Malayalam',
    'bn': 'Bengali', 'pa': 'Gurmukhi', 'gu': 'Gujarati',
}
# Language field → Input Tools code. Songs mixing two of these are left alone:
# one language's words would come out garbled in the other's script.
LANGUAGES = {
    'Sanskrit / Hindi': 'hi', 'Hindi': 'hi', 'Sanskrit': 'hi', 'Sanskrit / Hindi, Awadhi': 'hi',
    'Marathi': 'mr', 'Nepali': 'ne', 'Tamil': 'ta', 'Telugu': 'te', 'Kannada': 'kn',
    'Malayalam': 'ml', 'Bengali': 'bn', 'Punjabi': 'pa', 'Gujarati': 'gu',
}
# Catalog entries with no Language field whose lyrics are plainly Sanskrit
UNLABELLED = {
    'asathoma-sath-gamaya': 'hi', 'bhajagovindham-bhajagovindham': 'hi',
    'hari-om-hari-om-hari-1': 'hi', 'jaya-hanuman-sri-hanuman': 'hi', 'sai-gayathri': 'hi',
}


def code_for(language):
    """Input Tools code for a Language field. A song in one of these languages
    plus English ("English, Sanskrit / Hindi") counts too: its English lines are
    kept as they are (is_english below)."""
    if language in LANGUAGES:
        return LANGUAGES[language]
    parts = [p.strip() for p in (language or '').split(',') if p.strip() and p.strip() != 'English']
    return LANGUAGES.get(parts[0]) if len(parts) == 1 else None

# A word is a run of letters (apostrophes inside, e.g. "Sai'Ram"). Tokens glued
# to digits — "2x", "x3" — are repeat marks and stay as they are.
WORD = re.compile(r"[A-Za-z]+(?:'[A-Za-z]+)*")
REPEAT = re.compile(r'^(?:\d+x|x\d+)$', re.I)


def key(word):
    return word.lower()


def load_dict(code):
    path = os.path.join(DICT_DIR, f'{code}.tsv')
    d = {}
    if os.path.exists(path):
        for line in open(path, encoding='utf-8'):
            if '\t' in line and not line.startswith('#'):
                roman, native = line.rstrip('\n').split('\t', 1)
                d[roman] = native
    return d


def save_dict(code, d):
    os.makedirs(DICT_DIR, exist_ok=True)
    with open(os.path.join(DICT_DIR, f'{code}.tsv'), 'w', encoding='utf-8') as f:
        for roman in sorted(d):
            f.write(f'{roman}\t{d[roman]}\n')


def google(code, words):
    """Top Input Tools candidate for each word (one request, comma-separated)."""
    url = 'https://inputtools.google.com/request?' + urllib.parse.urlencode(
        {'text': ','.join(words), 'itc': f'{code}-t-i0-und', 'num': 1})
    with urllib.request.urlopen(urllib.request.Request(url, headers={'User-Agent': 'Mozilla/5.0'}), timeout=30) as r:
        res = json.load(r)
    if res[0] != 'SUCCESS':
        raise RuntimeError(res)
    out = {}
    for src, cands, *_ in res[1]:
        if cands:
            out[src.strip().lower()] = cands[0].strip()
    return out


def schwa(roman, native, code):
    """Romanized Sanskrit writes the inherent vowel as a final "a" (Jaya, Shiva,
    Govinda); the Hindi keyboard reads it as a long ā (जाया). Drop that ā when the
    word ends in a single "a" after a consonant. Common Hindi words that really
    end in ā (mera, raja) are fixed by hand in the dictionary."""
    if code not in ('hi', 'mr', 'ne'):
        return native
    if re.search(r'[^aeiou]a$', roman) and not roman.endswith('aa') and native.endswith('ा'):
        return native[:-1]
    return native


def lyrics_of(content):
    m = re.search(r'## Lyrics\r?\n\r?\n(.*?)(?=\r?\n## |\r?\n---\r?\n|\Z)', content, re.DOTALL)
    return m.group(1).strip() if m else None


def language_of(content):
    m = re.search(r'\|\s*\*\*Language\*\*\s*\|\s*([^|]+)\s*\|', content)
    return m.group(1).strip() if m else None


# Words that only ever appear in English — translations and singing notes
# ("only in 2nd speed", "7 Times") that some lyrics carry inline. Ambiguous
# ones that are also Hindi words (to, me, ho, he, hi) are left out.
ENGLISH = set('''the of and is are who whose from lead unreal real light darkness death
immortality us let our your you my with this that for all be we was will by on at an it
his her him its which what when where how love lord god heart divine truth peace only
speed low high repeat chorus times line verse slow fast once twice a chant each after
before end start both group leader second first third tempo then again praise glory
mother father children called born like towards english version
translation meaning bestows strength bliss liberation wears golden orange colored robe
performs astonishing unprecedented deeds good health removes calamities grants faster
across alive always away belong birthday break bring bringing come dearest earth every
everybody faith feet flow fly gather give grace happiness happy ignited joy lamps leave life
loves may merge mine need never new november pray precious revealing says see sharing shining
soul souls spread star take there thread together troubles up way wings words yours you're i'''.split())


def is_english(text):
    words = [w.lower() for w in WORD.findall(text)]
    hits = sum(w in ENGLISH for w in words)
    return hits >= 2 or (hits and len(words) <= 2)


# IAST (Ēkadantaṃ mahākāyaṃ …) is an exact scheme, so the few stotrams written in
# it are converted letter by letter rather than through the word dictionary.
IAST_MARKS = re.compile('[āīūṛṝḷṃṁḥṅñṭḍṇśṣēō\u0325]', re.I)
IAST_VOWELS = [('ai', 'ऐ', 'ै'), ('au', 'औ', 'ौ'), ('ou', 'औ', 'ौ'), ('ā', 'आ', 'ा'), ('ī', 'ई', 'ी'), ('ū', 'ऊ', 'ू'),
               ('ṝ', 'ॠ', 'ॄ'), ('ṛ', 'ऋ', 'ृ'), ('ḷ', 'ऌ', 'ॢ'), ('ē', 'ए', 'े'), ('ō', 'ओ', 'ो'),
               ('a', 'अ', ''), ('i', 'इ', 'ि'), ('u', 'उ', 'ु'), ('e', 'ए', 'े'), ('o', 'ओ', 'ो')]
IAST_CONSONANTS = [('kh', 'ख'), ('gh', 'घ'), ('ch', 'छ'), ('jh', 'झ'), ('ṭh', 'ठ'), ('ḍh', 'ढ'),
                   ('th', 'थ'), ('dh', 'ध'), ('ph', 'फ'), ('bh', 'भ'), ('k', 'क'), ('g', 'ग'),
                   ('ṅ', 'ङ'), ('c', 'च'), ('j', 'ज'), ('ñ', 'ञ'), ('ṭ', 'ट'), ('ḍ', 'ड'), ('ṇ', 'ण'),
                   ('t', 'त'), ('d', 'द'), ('n', 'न'), ('p', 'प'), ('b', 'ब'), ('m', 'म'), ('y', 'य'),
                   ('r', 'र'), ('l', 'ल'), ('v', 'व'), ('w', 'व'), ('ś', 'श'), ('ṣ', 'ष'), ('s', 'स'),
                   ('h', 'ह')]


def iast(text):
    # ṛ is sometimes typed as r + combining ring below (kr̥tā)
    s = text.lower().replace('r\u0325\u0304', 'ṝ').replace('r\u0325', 'ṛ').replace('l\u0325', 'ḷ')
    out, i, prev_consonant = [], 0, False
    while i < len(s):
        for roman, native in IAST_CONSONANTS:
            if s.startswith(roman, i):
                if prev_consonant:
                    out.append('्')
                out.append(native)
                i += len(roman)
                prev_consonant = True
                break
        else:
            for roman, full, sign in IAST_VOWELS:
                if s.startswith(roman, i):
                    out.append(sign if prev_consonant else full)
                    i += len(roman)
                    break
            else:
                ch = s[i]
                if prev_consonant and ch in "'’":
                    # A stray apostrophe inside a word (kan'yakā), not an avagraha
                    i += 1
                    continue
                if prev_consonant and ch not in 'ṃṁḥ':
                    out.append('्')
                out.append({'ṃ': 'ं', 'ṁ': 'ं', 'ḥ': 'ः', "'": 'ऽ', '’': 'ऽ'}.get(ch, ch))
                i += 1
            prev_consonant = False
    if prev_consonant:
        out.append('्')
    return ''.join(out)


def convert(text, d, code):
    def words(chunk):
        # Phrases first, longest first; their output has no roman letters left
        # for the word pass below to touch
        for roman in sorted((r for r in d if ' ' in r), key=len, reverse=True):
            pattern = r"(?<![A-Za-z'])" + r'\s+'.join(map(re.escape, roman.split())) + r"(?![A-Za-z'])"
            chunk = re.sub(pattern, lambda m: d[roman], chunk, flags=re.I)

        def sub(m):
            w = m.group(0)
            s, e = m.span()
            # Repeat marks like "2x" / "x3" (letters touching a digit)
            if (s > 0 and chunk[s - 1].isdigit()) or (e < len(chunk) and chunk[e].isdigit()):
                return w
            return d.get(key(w), w)
        return WORD.sub(sub, chunk)

    lines = []
    for line in text.split('\n'):
        if code == 'hi' and IAST_MARKS.search(line):
            # Plain words in an IAST line are IAST too (candra, hi, mauli), except
            # the odd Sai Rhythms spelling with "th" for त ("guru bhakthi")
            line = line.replace('| |', '॥').replace('||', '॥').replace('|', '।')
            lines.append(re.sub(r'\S+', lambda m: words(m.group(0)) if 'th' in m.group(0).lower() and not IAST_MARKS.search(m.group(0)) else iast(m.group(0)), line))
        elif is_english(line):
            lines.append(line)
        else:
            # Bracketed notes — "(low 2x)", "[ Jaya Jaya ... ]" — are judged on their own
            lines.append(re.sub(r'[^()\[\]]+', lambda m: m.group(0) if is_english(m.group(0)) else words(m.group(0)), line))
    return '\n'.join(lines)


def main(argv):
    offline = '--offline' in argv
    with open(CATALOG, encoding='utf-8') as f:
        catalog = json.load(f)
    # id → (code, lyrics, path, content); markdown is the source where there is
    # one, else the catalog entry itself (a few bhajans exist only in the JSON)
    songs = {}
    for name in sorted(os.listdir(BHAJANS)):
        if not name.endswith('.md'):
            continue
        path = os.path.join(BHAJANS, name)
        content = open(path, encoding='utf-8').read()
        code = code_for(language_of(content)) or UNLABELLED.get(name[:-3])
        lyrics = lyrics_of(content)
        if code and lyrics:
            songs[name[:-3]] = (code, lyrics, path, content)
    by_hand = set()  # native lyrics typed in the app
    for b in catalog:
        edited = b.get('edited') or []
        if 'lyrics_native' in edited:
            by_hand.add(b['id'])
        elif 'lyrics' in edited or 'language' in edited or not os.path.exists(os.path.join(BHAJANS, b['id'] + '.md')):
            songs.pop(b['id'], None)
            code = code_for(b.get('language')) or UNLABELLED.get(b['id'])
            if code and WORD.search(b.get('lyrics') or ''):  # else it's in its own script already
                songs[b['id']] = (code, b['lyrics'], None, None)

    for code in sorted({s[0] for s in songs.values()}):
        d = load_dict(code)
        words = sorted({key(w) for c, l, *_ in songs.values() if c == code for w in WORD.findall(l)} - set(d))
        print(f'{code}: {len(words)} new words', file=sys.stderr)
        if words and not offline:
            for i in range(0, len(words), 40):
                chunk = words[i:i + 40]
                got = google(code, chunk)
                for w in chunk:
                    if w in got:
                        d[w] = schwa(w, got[w], code)
                time.sleep(0.3)
            save_dict(code, d)

    dicts = {c: load_dict(c) for c in {s[0] for s in songs.values()}}
    native = {}
    changed = 0
    for id_, (code, lyrics, path, content) in songs.items():
        native[id_] = (SCRIPTS[code], convert(lyrics, dicts[code], code))
        if not path:
            continue
        section = f'## Lyrics ({SCRIPTS[code]})\n\n{native[id_][1]}\n'
        # Replace an earlier native section, else insert right after ## Lyrics
        new = re.sub(r'## Lyrics \([^)]+\)\r?\n\r?\n.*?(?=\r?\n## |\r?\n---\r?\n|\Z)',
                     lambda m: section.rstrip('\n'), content, count=1, flags=re.DOTALL)
        if new == content and f'## Lyrics ({SCRIPTS[code]})' not in content:
            new = re.sub(r'(## Lyrics\r?\n\r?\n.*?\r?\n)(?=\r?\n## |\r?\n---\r?\n|\Z)',
                         lambda m: m.group(1) + '\n' + section, content, count=1, flags=re.DOTALL)
        if new != content:
            open(path, 'w', encoding='utf-8').write(new)
            changed += 1
    print(f'{changed} of {len(songs)} bhajan files updated', file=sys.stderr)

    # Only the two native fields change in the catalog — it also holds edits
    # made in the app that a full build-bhajans.py run would undo
    for b in catalog:
        if b['id'] in by_hand:
            continue
        b.pop('lyrics_script', None), b.pop('lyrics_native', None)
        if b['id'] in native:
            b['lyrics_script'], b['lyrics_native'] = native[b['id']]
    save_catalog(catalog, CATALOG)
    print(f'{len(native)} bhajans with native lyrics in {CATALOG}', file=sys.stderr)


if __name__ == '__main__':
    main(sys.argv[1:])
