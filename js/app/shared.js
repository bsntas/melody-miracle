// Constants and helpers used by more than one part of the app.

import { entrySingers, splitDeities } from '../session-sync.js?v=20261230.4';

// ─── Closing Aarati ────────────────────────────────────────────────────────────
// Appended automatically as the last entry in play mode and stripped before the
// session is saved. Only the auto-appended entry (flag) is stripped, so the same
// bhajan added on purpose stays. 'mangala-aarati' is the old id of this entry
// (merged into Om Jai Jagadeesha Harey) and still appears in live/draft sessions.
export const AARTI_ID = 'om-jai-jagadeesha-harey';
export const _isAutoAarti = e => !!e.autoAarti || e.bhajan_id === 'mangala-aarati';

// ─── Singers of a session's entries ────────────────────────────────────────────
export { entrySingers, splitDeities };
export const isGanesha = deity => splitDeities(deity).some(d => d.toLowerCase() === 'ganesha');
const _allSingers = bhajans => new Set((bhajans || []).flatMap(entrySingers));

// A saved session with other entries, its own list of singers following them. Someone
// listed there without an entry stays: old sessions have those.
export function withBhajans(session, bhajans) {
  const before = _allSingers(session.bhajans), now = _allSingers(bhajans);
  const singers = [...new Set([...(session.singers || []).filter(n => !before.has(n) || now.has(n)), ...now])];
  return { ...session, bhajans, singers };
}

// ─── Song types ────────────────────────────────────────────────────────────────
// bhajan.type, from Sai Rhythms tags (scripts/build-bhajans.py song_type); missing = bhajan
export const SONG_TYPES = {
  bhajan: 'Bhajans', stotram: 'Stotrams', prayer: 'Prayers & Mantras', arathi: 'Arathi',
  kriti: 'Kritis', carol: 'Carols', song: 'Devotional Songs',
};

// ─── Media kinds ───────────────────────────────────────────────────────────────
// What Browse's Media filter and Listen / Watch modes sort a bhajan's media by.
// `types` are audio_tracks types, in the order a kind's track is picked; video is
// the bhajan's `videos` field. Audio kinds are listed in the order the detail
// player offers its sources, which is also the order Listen picks a track in.
export const MEDIA_KINDS = {
  golden:       { label: "Swami's Voice", types: ['golden'] },
  mandir:       { label: 'Prasanthi',     types: ['mandir'] },
  sairhythms:   { label: 'Sai Rhythms',   types: ['main', 'album'] },
  karaoke:      { label: 'Karaoke',       types: ['karaoke'] },
  tutorial:     { label: 'Bhajan Tutor',  types: ['tutorial'] },
  instrumental: { label: 'Instrumental',  types: ['instrumental'] },
  video:        { label: 'Video' },
};
// audio_tracks types and what the detail view's sources list calls them
export const TRACK_KINDS = {
  main: 'Recording', golden: "Swami's Voice", mandir: 'Prasanthi Mandir', album: 'Album',
  instrumental: 'Instrumental', tutorial: 'Bhajan Tutor', karaoke: 'Karaoke',
};

// Makes an element that isn't a <button> or a link work from the keyboard: Tab reaches
// it, Enter and Space click it (_setupDialogs)
export const KEY_BUTTON = ' role="button" tabindex="0"';
export const AUDIO_KINDS = Object.keys(MEDIA_KINDS).filter(k => MEDIA_KINDS[k].types);
export const BROWSE_MODES = ['all', 'listen', 'watch'];
export const BROWSE_PAGE = 30; // results per Browse page
// Watch mode's Video filter: a video of the bhajan alone, or its chapter in a compilation
export const VIDEO_SOURCES = {
  own:     { label: 'Own video',      test: v => v.start == null },
  chapter: { label: 'In compilation', test: v => v.start != null },
};
// How the search box and filter sheet speak in each Browse mode
export const BROWSE_NOUNS = {
  all:    { title: 'Filter Bhajans',    one: 'Result',    many: 'Results',    search: 'Search by title, deity, raga…' },
  listen: { title: 'Filter Recordings', one: 'Recording', many: 'Recordings', search: 'Search recordings by title, deity…' },
  watch:  { title: 'Filter Videos',     one: 'Video',     many: 'Videos',     search: 'Search videos by title, deity…' },
};

// ─── Pitch lookup ──────────────────────────────────────────────────────────────

export const PITCH_OPTIONS = [
  { combined:'1 Pancham / C',    indian:'1 Pancham',   western:'C',  series:'Pancham' },
  { combined:'1.5 Pancham / C#', indian:'1.5 Pancham', western:'C#', series:'Pancham' },
  { combined:'2 Pancham / D',    indian:'2 Pancham',   western:'D',  series:'Pancham' },
  { combined:'2.5 Pancham / D#', indian:'2.5 Pancham', western:'D#', series:'Pancham' },
  { combined:'3 Pancham / E',    indian:'3 Pancham',   western:'E',  series:'Pancham' },
  { combined:'4 Pancham / F',    indian:'4 Pancham',   western:'F',  series:'Pancham' },
  { combined:'4.5 Pancham / F#', indian:'4.5 Pancham', western:'F#', series:'Pancham' },
  { combined:'5 Pancham / G',    indian:'5 Pancham',   western:'G',  series:'Pancham' },
  { combined:'5.5 Pancham / G#', indian:'5.5 Pancham', western:'G#', series:'Pancham' },
  { combined:'6 Pancham / A',    indian:'6 Pancham',   western:'A',  series:'Pancham' },
  { combined:'6.5 Pancham / A#', indian:'6.5 Pancham', western:'A#', series:'Pancham' },
  { combined:'7 Pancham / B',    indian:'7 Pancham',   western:'B',  series:'Pancham' },
  { combined:'1 Madhyam / F',    indian:'1 Madhyam',   western:'F',  series:'Madhyam' },
  { combined:'1.5 Madhyam / F#', indian:'1.5 Madhyam', western:'F#', series:'Madhyam' },
  { combined:'2 Madhyam / G',    indian:'2 Madhyam',   western:'G',  series:'Madhyam' },
  { combined:'2.5 Madhyam / G#', indian:'2.5 Madhyam', western:'G#', series:'Madhyam' },
  { combined:'3 Madhyam / A',    indian:'3 Madhyam',   western:'A',  series:'Madhyam' },
  { combined:'4 Madhyam / A#',   indian:'4 Madhyam',   western:'A#', series:'Madhyam' },
  { combined:'4.5 Madhyam / B',  indian:'4.5 Madhyam', western:'B',  series:'Madhyam' },
  { combined:'5 Madhyam / C',    indian:'5 Madhyam',   western:'C',  series:'Madhyam' },
  { combined:'5.5 Madhyam / C#', indian:'5.5 Madhyam', western:'C#', series:'Madhyam' },
  { combined:'6 Madhyam / D',    indian:'6 Madhyam',   western:'D',  series:'Madhyam' },
  { combined:'6.5 Madhyam / D#', indian:'6.5 Madhyam', western:'D#', series:'Madhyam' },
  { combined:'7 Madhyam / E',    indian:'7 Madhyam',   western:'E',  series:'Madhyam' },
];

// lyrics_script values (scripts/transliterate-lyrics.py) → switch label, written
// in the script itself, and the lang attribute for the native lyrics
export const LYRICS_SCRIPTS = {
  Devanagari: { label: 'देवनागरी', lang: 'hi' },
  Tamil:      { label: 'தமிழ்', lang: 'ta' },
  Telugu:     { label: 'తెలుగు', lang: 'te' },
  Kannada:    { label: 'ಕನ್ನಡ', lang: 'kn' },
  Malayalam:  { label: 'മലയാളം', lang: 'ml' },
  Bengali:    { label: 'বাংলা', lang: 'bn' },
  Gurmukhi:   { label: 'ਗੁਰਮੁਖੀ', lang: 'pa' },
  Gujarati:   { label: 'ગુજરાતી', lang: 'gu' },
};

export function pitchByIndian(indian)   { return PITCH_OPTIONS.find(p => p.indian   === indian)   || null; }
export function pitchByCombined(combined) { return PITCH_OPTIONS.find(p => p.combined === combined) || null; }

// When choosing by Western note: prefer given series, take last match in that series
export function pitchByWestern(western, preferredSeries = 'Pancham') {
  const matches = PITCH_OPTIONS.filter(p => p.western === western);
  if (!matches.length) return null;
  const inSeries = matches.filter(p => p.series === preferredSeries);
  const pool = inSeries.length ? inSeries : matches;
  return pool[pool.length - 1];
}

// Split a combined pitch string into { pitch_indian, pitch_western }
export function splitPitchCombined(combined) {
  if (!combined) return { pitch_indian: null, pitch_western: null };
  const p = pitchByCombined(combined);
  if (p) return { pitch_indian: p.indian, pitch_western: p.western };
  const parts = combined.split(' / ');
  return { pitch_indian: parts[0]?.trim() || null, pitch_western: parts[1]?.trim() || null };
}

// ─── SVG Icon Library ─────────────────────────────────────────────────────────
export const ICONS = {
  person:       `<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="8" r="4"/><path d="M4 20c0-4 3.6-7 8-7s8 3 8 7"/></svg>`,
  persons:      `<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="9" cy="7" r="4"/><path d="M3 20c0-3.3 2.7-6 6-6s6 2.7 6 6"/><path d="M16 3.13a4 4 0 0 1 0 7.75"/><path d="M21 20c0-3.3-2-5.6-4.5-6"/></svg>`,
  video:        `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="2" y="5" width="20" height="14" rx="3"/><polygon points="10 9 15 12 10 15 10 9" fill="currentColor"/></svg>`,
  temple:       `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 2v3"/><path d="M8 9l4-4 4 4"/><path d="M5 21V11h14v10"/><path d="M3 21h18"/><path d="M10 21v-5a2 2 0 0 1 4 0v5"/></svg>`,
  headphones:   `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 18v-6a9 9 0 0 1 18 0v6"/><path d="M21 19a2 2 0 0 1-2 2h-1v-6h3zM3 19a2 2 0 0 0 2 2h1v-6H3z"/></svg>`,
  mic:          `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="9" y="2" width="6" height="12" rx="3"/><path d="M5 10a7 7 0 0 0 14 0"/><path d="M12 17v4"/></svg>`,
  play:         `<svg width="16" height="16" viewBox="0 0 24 24" aria-hidden="true"><polygon points="7 4 20 12 7 20 7 4" fill="currentColor"/></svg>`,
  pause:        `<svg width="16" height="16" viewBox="0 0 24 24" aria-hidden="true"><rect x="6" y="4" width="4" height="16" rx="1" fill="currentColor"/><rect x="14" y="4" width="4" height="16" rx="1" fill="currentColor"/></svg>`,
  music:        `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9 18V5l12-2v13"/><circle cx="6" cy="18" r="3"/><circle cx="18" cy="16" r="3"/></svg>`,
  heart:        `<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M20.84 4.61a5.5 5.5 0 0 0-7.78 0L12 5.67l-1.06-1.06a5.5 5.5 0 0 0-7.78 7.78l1.06 1.06L12 21.23l7.78-7.78 1.06-1.06a5.5 5.5 0 0 0 0-7.78z"/></svg>`,
  heartFilled:  `<svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M20.84 4.61a5.5 5.5 0 0 0-7.78 0L12 5.67l-1.06-1.06a5.5 5.5 0 0 0-7.78 7.78l1.06 1.06L12 21.23l7.78-7.78 1.06-1.06a5.5 5.5 0 0 0 0-7.78z"/></svg>`,
  heartSm:      `<svg width="10" height="10" viewBox="0 0 24 24" fill="currentColor" stroke="currentColor" stroke-width="1" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M20.84 4.61a5.5 5.5 0 0 0-7.78 0L12 5.67l-1.06-1.06a5.5 5.5 0 0 0-7.78 7.78l1.06 1.06L12 21.23l7.78-7.78 1.06-1.06a5.5 5.5 0 0 0 0-7.78z"/></svg>`,
  star:         `<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2"/></svg>`,
  x:            `<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M18 6 6 18M6 6l12 12"/></svg>`,
  xSm:          `<svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M18 6 6 18M6 6l12 12"/></svg>`,
  check:        `<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="20 6 9 17 4 12"/></svg>`,
  pencil:       `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7"/><path d="M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z"/></svg>`,
  trash:        `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="3 6 5 6 21 6"/><path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6"/><path d="M10 11v6"/><path d="M14 11v6"/><path d="M9 6V4a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v2"/></svg>`,
  warning:      `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M10.29 3.86 1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z"/><line x1="12" y1="9" x2="12" y2="13"/><line x1="12" y1="17" x2="12.01" y2="17"/></svg>`,
  xCircle:      `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="10"/><line x1="15" y1="9" x2="9" y2="15"/><line x1="9" y1="9" x2="15" y2="15"/></svg>`,
  info:         `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="10"/><line x1="12" y1="8" x2="12" y2="12"/><line x1="12" y1="16" x2="12.01" y2="16"/></svg>`,
  bulb:         `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><line x1="9" y1="18" x2="15" y2="18"/><line x1="10" y1="22" x2="14" y2="22"/><path d="M15.09 14c.18-.98.65-1.74 1.41-2.5A4.65 4.65 0 0 0 18 8 6 6 0 0 0 6 8c0 1 .23 2.23 1.5 3.5A4.61 4.61 0 0 1 8.91 14"/></svg>`,
  eye:          `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"/><circle cx="12" cy="12" r="3"/></svg>`,
  editSm:       `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 20h9"/><path d="M16.5 3.5a2.121 2.121 0 0 1 3 3L7 19l-4 1 1-4 12.5-12.5z"/></svg>`,
  refresh:      `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="23 4 23 10 17 10"/><polyline points="1 20 1 14 7 14"/><path d="M3.51 9a9 9 0 0 1 14.85-3.36L23 10M1 14l4.64 4.36A9 9 0 0 0 20.49 15"/></svg>`,
  moon:         `<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z"/></svg>`,
  sun:          `<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="5"/><line x1="12" y1="1" x2="12" y2="3"/><line x1="12" y1="21" x2="12" y2="23"/><line x1="4.22" y1="4.22" x2="5.64" y2="5.64"/><line x1="18.36" y1="18.36" x2="19.78" y2="19.78"/><line x1="1" y1="12" x2="3" y2="12"/><line x1="21" y1="12" x2="23" y2="12"/><line x1="4.22" y1="19.78" x2="5.64" y2="18.36"/><line x1="18.36" y1="5.64" x2="19.78" y2="4.22"/></svg>`,
  clock:        `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="10"/><polyline points="12 6 12 12 16 14"/></svg>`,
  calendarLg:   `<svg width="48" height="48" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="4" width="18" height="18" rx="2.5"/><line x1="16" y1="2" x2="16" y2="6"/><line x1="8" y1="2" x2="8" y2="6"/><line x1="3" y1="10" x2="21" y2="10"/></svg>`,
  searchLg:     `<svg width="48" height="48" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="11" cy="11" r="8"/><path d="M21 21l-4.35-4.35"/></svg>`,
  microphoneLg: `<svg width="48" height="48" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 1a3 3 0 0 0-3 3v8a3 3 0 0 0 6 0V4a3 3 0 0 0-3-3z"/><path d="M19 10v2a7 7 0 0 1-14 0v-2"/><line x1="12" y1="19" x2="12" y2="23"/><line x1="8" y1="23" x2="16" y2="23"/></svg>`,
  heartLg:      `<svg width="48" height="48" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M20.84 4.61a5.5 5.5 0 0 0-7.78 0L12 5.67l-1.06-1.06a5.5 5.5 0 0 0-7.78 7.78l1.06 1.06L12 21.23l7.78-7.78 1.06-1.06a5.5 5.5 0 0 0 0-7.78z"/></svg>`,
  musicLg:      `<svg width="52" height="52" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9 18V5l12-2v13"/><circle cx="6" cy="18" r="3"/><circle cx="18" cy="16" r="3"/></svg>`,
  chevronLeft:  `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M15 18l-6-6 6-6"/></svg>`,
  plus:         `<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" aria-hidden="true"><path d="M12 5v14M5 12h14"/></svg>`,
  arrowUp:      `<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m18 15-6-6-6 6"/></svg>`,
  arrowDown:    `<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m6 9 6 6 6-6"/></svg>`,
  chevronRight: `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9 18l6-6-6-6"/></svg>`,
};
