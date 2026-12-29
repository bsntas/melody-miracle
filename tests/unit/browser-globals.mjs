// The little of a browser that the stores need. Import it before them.
const kept = new Map();
globalThis.localStorage = {
  getItem: k => kept.get(k) ?? null,
  setItem: (k, v) => { kept.set(k, String(v)); },
  removeItem: k => { kept.delete(k); },
  clear: () => kept.clear(),
};
