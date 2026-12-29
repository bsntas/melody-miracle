"""The bhajan catalog, for the other scripts: where it is (a checkout of the
melody-miracle-data repository, next to this one, or wherever MELODY_DATA says), how it
is written, and which parts of it were edited in the app and must be kept."""
import copy
import json
import os

DATA = os.environ.get('MELODY_DATA') or os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', '..', 'melody-miracle-data')
CATALOG = os.path.normpath(os.path.join(DATA, 'data', 'bhajans.json'))
if not os.path.exists(CATALOG):
    raise SystemExit(f'No catalog at {CATALOG}\nClone github.com/bsntas/melody-miracle-data next to this repository, or set MELODY_DATA.')


# One bhajan per line, the way the app writes it too (catalogText() in js/store.js):
# smaller than indented, and a change shows as one line
def save_catalog(bhajans, path=CATALOG):
    lines = (json.dumps(b, ensure_ascii=False, separators=(',', ':')) for b in bhajans)
    with open(path, 'w', encoding='utf-8') as f:
        f.write('[\n' + ',\n'.join(lines) + '\n]\n')


DERIVED = {'gents_pitch': ['gents_pitch_indian', 'gents_pitch_western'],
           'ladies_pitch': ['ladies_pitch_indian', 'ladies_pitch_western'], 'raga': ['scale']}


def app_edits(bhajans):
    """What was entered in the app: {id: {field: value}}. For a bhajan with a markdown
    file, the fields the app lists in `edited` (None: emptied there). One without was
    added in the app, so all its text was. Take it before changing the catalog, and
    hand it to put_back() before saving."""
    edits = {}
    for b in bhajans:
        fields = set(b.get('edited') or [])
        if not os.path.exists(os.path.join('bhajans', b['id'] + '.md')):
            fields |= {f for f in ('title', 'lyrics', 'meaning') if b.get(f)}
        for f in list(fields):
            fields.update(DERIVED.get(f, []))
        if fields:
            edits[b['id']] = {f: copy.deepcopy(b.get(f)) for f in fields}
    return edits


def put_back(bhajans, edits):
    """Undo a script's changes to what was entered in the app. Prints what it kept."""
    for b in bhajans:
        kept = []
        for field, value in edits.get(b['id'], {}).items():
            if (b.get(field) or None) == (value or None):
                continue
            kept.append(field)
            if value is None:
                b.pop(field, None)
            else:
                b[field] = value
        if kept:
            print(f"Kept from the app: {b['id']}: {', '.join(sorted(kept))}")
