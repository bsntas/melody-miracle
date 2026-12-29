"""Where the catalog is (a checkout of the melody-miracle-data repository, next to this
one, or wherever MELODY_DATA says), and how it is written: one
bhajan per line, the way the app writes it too (catalogText() in js/store.js). Smaller than indented, and a change shows as one line."""
import json
import os

DATA = os.environ.get('MELODY_DATA') or os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', '..', 'melody-miracle-data')
CATALOG = os.path.normpath(os.path.join(DATA, 'data', 'bhajans.json'))
if not os.path.exists(CATALOG):
    raise SystemExit(f'No catalog at {CATALOG}\nClone github.com/bsntas/melody-miracle-data next to this repository, or set MELODY_DATA.')


def save_catalog(bhajans, path=CATALOG):
    lines = (json.dumps(b, ensure_ascii=False, separators=(',', ':')) for b in bhajans)
    with open(path, 'w', encoding='utf-8') as f:
        f.write('[\n' + ',\n'.join(lines) + '\n]\n')
