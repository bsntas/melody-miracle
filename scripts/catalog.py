"""Writes data/bhajans.json: one bhajan per line, the way the app writes it too
(catalogText() in js/store.js). Smaller than indented, and a change shows as one line."""
import json

CATALOG = 'data/bhajans.json'


def save_catalog(bhajans, path=CATALOG):
    lines = (json.dumps(b, ensure_ascii=False, separators=(',', ':')) for b in bhajans)
    with open(path, 'w', encoding='utf-8') as f:
        f.write('[\n' + ',\n'.join(lines) + '\n]\n')
