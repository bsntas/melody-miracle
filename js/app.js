import { BhajanStore, SessionStore, genId, formatDate, formatTime, todayISO, monthLabel, escHtml } from './store.js?v=20261222.1';
import { GitHubStore } from './github-store.js?v=20261222.1';
import { LiveSession, listOpenSessions } from './live.js?v=20260811.3';
import { AuthManager } from './auth.js?v=20260818.3';
import { FavouritesStore, PlaylistStore } from './favourites.js?v=20261201.5';
import { FundsLive } from './funds-live.js?v=20260903.1';

console.log('[MM] app.js v20261128.2 loaded');

const _localDate = d => {
  const y = d.getFullYear(), m = String(d.getMonth() + 1).padStart(2, '0'), day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
};

// ─── Closing Aarati ────────────────────────────────────────────────────────────
// Appended automatically as the last entry in play mode and stripped before the
// session is saved. Only the auto-appended entry (flag) is stripped, so the same
// bhajan added on purpose stays. 'mangala-aarati' is the old id of this entry
// (merged into Om Jai Jagadeesha Harey) and still appears in live/draft sessions.
const AARTI_ID = 'om-jai-jagadeesha-harey';
const _isAutoAarti = e => !!e.autoAarti || e.bhajan_id === 'mangala-aarati';

// ─── Song types ────────────────────────────────────────────────────────────────
// bhajan.type, from Sai Rhythms tags (scripts/build-bhajans.py song_type); missing = bhajan
const SONG_TYPES = {
  bhajan: 'Bhajans', stotram: 'Stotrams', prayer: 'Prayers & Mantras', arathi: 'Arathi',
  kriti: 'Kritis', carol: 'Carols', song: 'Devotional Songs',
};

// ─── Media kinds ───────────────────────────────────────────────────────────────
// What Browse's Media filter and Listen / Watch modes sort a bhajan's media by.
// `types` are audio_tracks types, in the order a kind's track is picked; video is
// the bhajan's `videos` field. Audio kinds are listed in the order the detail
// player offers its sources, which is also the order Listen picks a track in.
const MEDIA_KINDS = {
  golden:       { label: "Swami's Voice", types: ['golden'] },
  mandir:       { label: 'Prasanthi',     types: ['mandir'] },
  sairhythms:   { label: 'Sai Rhythms',   types: ['main', 'album'] },
  karaoke:      { label: 'Karaoke',       types: ['karaoke'] },
  tutorial:     { label: 'Bhajan Tutor',  types: ['tutorial'] },
  instrumental: { label: 'Instrumental',  types: ['instrumental'] },
  video:        { label: 'Video' },
};
// audio_tracks types and what the detail view's sources list calls them
const TRACK_KINDS = {
  main: 'Recording', golden: "Swami's Voice", mandir: 'Prasanthi Mandir', album: 'Album',
  instrumental: 'Instrumental', tutorial: 'Bhajan Tutor', karaoke: 'Karaoke',
};
const AUDIO_KINDS = Object.keys(MEDIA_KINDS).filter(k => MEDIA_KINDS[k].types);
const BROWSE_MODES = ['all', 'listen', 'watch'];
const BROWSE_PAGE = 30; // results per Browse page
// Watch mode's Video filter: a video of the bhajan alone, or its chapter in a compilation
const VIDEO_SOURCES = {
  own:     { label: 'Own video',      test: v => v.start == null },
  chapter: { label: 'In compilation', test: v => v.start != null },
};
// How the search box and filter sheet speak in each Browse mode
const BROWSE_NOUNS = {
  all:    { title: 'Filter Bhajans',    one: 'Result',    many: 'Results',    search: 'Search by title, deity, raga…' },
  listen: { title: 'Filter Recordings', one: 'Recording', many: 'Recordings', search: 'Search recordings by title, deity…' },
  watch:  { title: 'Filter Videos',     one: 'Video',     many: 'Videos',     search: 'Search videos by title, deity…' },
};

// ─── Pitch lookup ──────────────────────────────────────────────────────────────

const PITCH_OPTIONS = [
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
const LYRICS_SCRIPTS = {
  Devanagari: { label: 'देवनागरी', lang: 'hi' },
  Tamil:      { label: 'தமிழ்', lang: 'ta' },
  Telugu:     { label: 'తెలుగు', lang: 'te' },
  Kannada:    { label: 'ಕನ್ನಡ', lang: 'kn' },
  Malayalam:  { label: 'മലയാളം', lang: 'ml' },
  Bengali:    { label: 'বাংলা', lang: 'bn' },
  Gurmukhi:   { label: 'ਗੁਰਮੁਖੀ', lang: 'pa' },
  Gujarati:   { label: 'ગુજરાતી', lang: 'gu' },
};

function pitchByIndian(indian)   { return PITCH_OPTIONS.find(p => p.indian   === indian)   || null; }
function pitchByCombined(combined) { return PITCH_OPTIONS.find(p => p.combined === combined) || null; }

// When choosing by Western note: prefer given series, take last match in that series
function pitchByWestern(western, preferredSeries = 'Pancham') {
  const matches = PITCH_OPTIONS.filter(p => p.western === western);
  if (!matches.length) return null;
  const inSeries = matches.filter(p => p.series === preferredSeries);
  const pool = inSeries.length ? inSeries : matches;
  return pool[pool.length - 1];
}

// Split a combined pitch string into { pitch_indian, pitch_western }
function splitPitchCombined(combined) {
  if (!combined) return { pitch_indian: null, pitch_western: null };
  const p = pitchByCombined(combined);
  if (p) return { pitch_indian: p.indian, pitch_western: p.western };
  const parts = combined.split(' / ');
  return { pitch_indian: parts[0]?.trim() || null, pitch_western: parts[1]?.trim() || null };
}

// ─── SVG Icon Library ─────────────────────────────────────────────────────────
const ICONS = {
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

// ─── App ──────────────────────────────────────────────────────────────────────

class App {
  // Whichever session store is in use reads bhajan titles from the catalog
  get sessions() { return this._sessionStore; }
  set sessions(store) {
    this._sessionStore = store;
    if (store) store.titleOf = id => this.bhajans?.getById(id)?.title;
  }

  constructor() {
    this.bhajans   = new BhajanStore();
    this.sessions  = new SessionStore();  // replaced by GitHubStore if PAT set
    this.live           = null;  // LiveSession instance when active
    this.liveState      = null;  // current live session state (host or observer)
    this._liveObservers = [];    // observer details list kept by host

    this._toastTimer      = null;
    this._browseSearchTimer = null;
    this._browseFiltered  = [];
    this._browsePage      = 0;
    this._mabSelected  = null; // bhajan selected in Add Bhajan modal
    this._mabStep      = 1;
    this._mabSingers   = [];   // currently-selected singers for the entry being added
    this._mabSuggestions = []; // full singer list for the select dropdown
    this._bhajanModalContext = null;

    this._wakeLock = null;          // Screen Wake Lock (play mode, host only)
    this._wakeLockVis = null;       // visibilitychange handler for wake lock re-acquisition
    this._installDeferredPrompt = null; // beforeinstallprompt event, captured for later use

    // Dashboard period filter
    this._dashPeriod = 'all';

    this.auth        = null;
    this._userProfile = null;  // { singerName, displayName, email, photoURL }
    this.favourites  = new FavouritesStore();
    this.playlistStore = new PlaylistStore();
    // Listen playlist; sessionStorage holds this tab's copy (see _setPlaylist)
    this._playlist = [];
    try {
      const saved = JSON.parse(sessionStorage.getItem('mm-playlist') || '[]');
      if (Array.isArray(saved)) this._playlist = saved.filter(id => typeof id === 'string');
    } catch {}

    // Funds
    this._fundsData    = null;   // { cashier, rate, startWeek, households[], payments[] } from GitHub
    this._fundsPending = [];     // pending submissions from Firebase
    this._fundsMonth   = null;   // YYYY-MM filter (null = current month)
    this._fundsLive    = null;   // FundsLive instance
    this._fundsLoaded  = false;
    this._fundsTab     = 'weekly';  // 'weekly' | 'transactions'
    this._fundsPicker  = null;   // { prefix, editId, selected:Set<weekKey> } for the open pay/submit modal

    // Series filter (null = all series)
    try {
      this._selectedSeries = localStorage.getItem('mm-series-filter') || null;
    } catch { this._selectedSeries = null; }

    // Locally-created series names (persisted until browser data cleared)
    try {
      this._localSeries = JSON.parse(localStorage.getItem('mm-local-series') || '[]');
    } catch { this._localSeries = []; }

    // Singer aliases: { aliasName -> canonicalName }
    try {
      this._singerAliases = JSON.parse(localStorage.getItem('mm-singer-aliases') || '{}');
    } catch { this._singerAliases = {}; }

    // Backgrounded sessions: [{roomCode, label, series, date}]
    // Persists across page reloads; auto-cleaned when dates expire.
    try {
      this._bgSessions = JSON.parse(localStorage.getItem('mm-bg-sessions') || '[]');
    } catch { this._bgSessions = []; }

    this._init();
  }

  async _init() {
    let bhajansOk = true;
    let pat;
    try {
      try {
        await this.bhajans.load();
      } catch (e) {
        bhajansOk = false;
      }

      // Upgrade to GitHub-backed store if a PAT is saved
      pat = GitHubStore.getPat();
      if (pat) {
        const ghStore = new GitHubStore(pat);
        ghStore.onSyncChange = (status, msg) => this._onSyncChange(status, msg);
        this.sessions = ghStore;
        document.getElementById('loading-text').textContent = 'Syncing sessions…';
        try { await this.sessions.load(); } catch (e) { console.warn('GitHub sync failed on startup:', e); }
      } else {
        // No PAT: load public sessions.json in the background — never block app startup
        this.sessions.load().then(changed => {
          if (changed) { this._initSeriesFilter(); this._route(); }
        });
      }

      this._migratePitchFields();
      this._migrateSingersFields();
      this._populateFilters();
      this._bindGlobal();
      this._bindSettings();
      this._bindFunds();
      this._initKeyboardAdjust();
    } catch (e) {
      console.error('App init error:', e);
    } finally {
      this._hideLoading();
    }
    this._updateSyncIndicator(pat ? this.sessions.syncStatus : 'local');
    if (!bhajansOk) this._toast('Bhajan catalog failed to load — browse & search unavailable', 'error');
    this._initSeriesFilter();
    this._route();
    window.addEventListener('hashchange', e => {
      this._route();
      // Leaving a past session without tapping Done still uploads its edits
      if (e.oldURL?.includes('#session-detail/')) this.sessions.syncPending?.('Save session to GitHub');
    });
    this._initInstallPrompt();
    this._cleanupExpiredBgSessions();
    this._updateBgBadge();
    this._initAuth();
    if (bhajansOk) this._initBhajanRefresh();
  }

  // Pull bhajan edits straight from the repo instead of waiting for GitHub Pages
  // to redeploy: once after startup, then whenever the app comes back to the
  // foreground (throttled so we stay well inside GitHub's API rate limit).
  _initBhajanRefresh() {
    let last = 0;
    const refresh = async () => {
      if (!navigator.onLine || Date.now() - last < 2 * 60 * 1000) return;
      last = Date.now();
      const changed = await this.bhajans.refreshFromRepo(GitHubStore.getPat());
      if (!changed) return;
      const view = (this._viewHash().slice(1) || 'dashboard').split('/')[0];
      if (view === 'browse') this._renderBrowse();
    };
    refresh();
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible') refresh();
    });
  }

  // Backfill pitch_indian / pitch_western on any session entries that pre-date this feature
  _migratePitchFields() {
    for (const s of this.sessions.all()) {
      const bhajans = s.bhajans || [];
      if (!bhajans.some(e => e.pitch && !e.pitch_indian)) continue;
      this.sessions.save({
        ...s,
        bhajans: bhajans.map(e => {
          if (e.pitch && !e.pitch_indian) {
            const { pitch_indian, pitch_western } = splitPitchCombined(e.pitch);
            return { ...e, pitch_indian, pitch_western };
          }
          return e;
        }),
      }, { migration: true });
    }
  }

  // Migrate from e.singer (single string) to e.singers (array of strings)
  _migrateSingersFields() {
    for (const s of this.sessions.all()) {
      const bhajans = s.bhajans || [];
      if (!bhajans.some(e => ('singer' in e))) continue;
      this.sessions.save({
        ...s,
        bhajans: bhajans.map(e => {
          if ('singer' in e) {
            const singers = e.singers || (e.singer ? [e.singer] : []);
            const newEntry = { ...e, singers };
            delete newEntry.singer;
            return newEntry;
          }
          return e;
        }),
      }, { migration: true });
    }
  }

  _hideLoading() {
    document.getElementById('loading-screen').style.display = 'none';
    document.getElementById('app').classList.remove('hidden');
  }

  // ─── Singer alias helpers ─────────────────────────────────────────────────

  _canonName(name) {
    return this._singerAliases[name] || name;
  }

  _allAliasesOf(canonName) {
    const result = [canonName];
    for (const [alias, canon] of Object.entries(this._singerAliases)) {
      if (canon === canonName && !result.includes(alias)) result.push(alias);
    }
    return result;
  }

  _singerHistoryMerged(canonName) {
    const names = this._allAliasesOf(canonName);
    if (names.length === 1) return this.sessions.singerHistory(canonName);
    const allSessionsMap = new Map();
    const allBhajans = [];
    for (const n of names) {
      const { sessions, bhajans } = this.sessions.singerHistory(n);
      for (const s of sessions) allSessionsMap.set(s.id, s);
      allBhajans.push(...bhajans);
    }
    const sessions = [...allSessionsMap.values()].sort((a, b) => b.date.localeCompare(a.date));
    const pitchCounts = {};
    for (const e of allBhajans) {
      if (e.pitch) pitchCounts[e.pitch] = (pitchCounts[e.pitch] || 0) + 1;
    }
    const usualPitch = Object.entries(pitchCounts).sort((a, b) => b[1] - a[1])[0]?.[0];
    const bhajansById = {};
    for (const e of allBhajans) {
      if (!bhajansById[e.bhajan_id]) {
        bhajansById[e.bhajan_id] = { id: e.bhajan_id, title: this._entryTitle(e), count: 0, lastPitch: e.pitch };
      }
      bhajansById[e.bhajan_id].count++;
    }
    const uniqueBhajans = Object.values(bhajansById).sort((a, b) => b.count - a.count);
    return { sessions, bhajans: allBhajans, usualPitch, uniqueBhajans };
  }

  _saveAliases() {
    localStorage.setItem('mm-singer-aliases', JSON.stringify(this._singerAliases));
  }

  _addAlias(fromName, toName) {
    if (!fromName || !toName || fromName === toName) return false;
    // Prevent cycles: if toName is already an alias of fromName
    if (this._canonName(toName) === fromName) return false;
    this._singerAliases[fromName] = toName;
    this._saveAliases();
    return true;
  }

  _removeAlias(fromName) {
    delete this._singerAliases[fromName];
    this._saveAliases();
  }

  // Return singer names with aliases applied (canonical names only, merged counts)
  _canonSingers(rawList) {
    const merged = {};
    for (const { name, count } of rawList) {
      const canon = this._canonName(name);
      merged[canon] = (merged[canon] || 0) + count;
    }
    return Object.entries(merged)
      .sort((a, b) => b[1] - a[1])
      .map(([name, count]) => ({ name, count }));
  }

  // ─── Routing ──────────────────────────────────────────────────────────────

  _route() {
    // #bhajan/<id> is a bhajan's permalink: the detail modal over the view it
    // was opened from (Browse when the link was opened directly). The modal has
    // its own history entry, so Back closes it like any other page.
    const modalOpen = !document.getElementById('modal-bhajan').classList.contains('hidden');
    if (this._bhajanSkipRoute != null) {
      // The modal's ✕ went back: the view behind it is already on screen
      const skip = location.hash === this._bhajanSkipRoute;
      this._bhajanSkipRoute = null;
      if (skip) return;
    }
    if (modalOpen && !location.hash.startsWith('#bhajan/')) {
      const toBase = location.hash === this._bhajanHashBase;
      this._closeBhajanModal({ fromHistory: true });
      if (toBase) return;
    }
    let pendingBhajan = null;
    if (location.hash.startsWith('#bhajan/')) {
      const id = decodeURIComponent(location.hash.slice('#bhajan/'.length));
      // Forward (or a reload) onto the modal's entry: it remembers the view behind
      if (this._bhajanHashBase == null && history.state?.bhajanBase) this._bhajanHashBase = history.state.bhajanBase;
      if (!this.bhajans.getById(id)) {
        history.replaceState(null, '', this._bhajanHashBase || '#browse');
        this._bhajanHashBase = null;
        if (this.bhajans.bhajans.length) this._toast('Bhajan not found', 'warn');
      } else if (!modalOpen || this._bhajanModalId !== id) {
        pendingBhajan = id;
      }
    } else {
      this._bhajanHashBase = null;
    }
    const hash = this._viewHash().slice(1) || 'dashboard';
    const [view, param] = hash.split('/');

    const views = ['dashboard', 'browse', 'session', 'history', 'singers', 'sung', 'singer', 'session-detail', 'funds'];
    views.forEach(v => document.getElementById(`view-${v}`)?.classList.remove('active'));

    const viewEl = document.getElementById(`view-${view}`);
    if (viewEl) viewEl.classList.add('active');

    document.querySelectorAll('[data-view]').forEach(el => {
      el.classList.toggle('active', el.dataset.view === view);
    });

    // Series strip is shown on the dashboard and all its analytics sub-views so
    // the filter context is always visible and the stats stay consistent.
    const dashboardViews = new Set(['dashboard', 'singers', 'sung', 'singer', 'browse']);
    if (dashboardViews.has(view)) {
      this._renderSeriesStrip();
    } else {
      document.getElementById('series-strip')?.classList.add('hidden');
    }

    if (view !== 'browse') this._closeWatch();

    // Stop the Live Now auto-refresh when leaving the session home.
    if (view !== 'session') clearInterval(this._openSessionsInterval);


    this._updateLiveRibbon();

    switch (view) {
      case 'dashboard':     this._renderDashboard(); break;
      case 'browse':
        this._browseMode = BROWSE_MODES.includes(param) ? param : 'all';
        this._renderBrowse();
        break;
      case 'session':       this._renderSession(); break;
      case 'history':       this._renderHistory(); break;
      case 'singers':       this._renderSingers(); break;
      case 'sung':          this._renderSung(); break;
      case 'singer':        if (param) this._renderSinger(decodeURIComponent(param)); break;
      case 'session-detail': if (param) this._renderSessionDetail(param); break;
      case 'funds':
        if (!this._fundsLoaded) this._loadFunds();
        else this._renderFunds();
        break;
    }

    if (pendingBhajan) this._openBhajanModal(pendingBhajan);
  }

  // The hash of the view on screen — behind the bhajan modal when the URL is
  // a bhajan permalink.
  _viewHash() {
    if (!location.hash.startsWith('#bhajan/')) return location.hash;
    return this._bhajanHashBase || '#browse';
  }

  // ─── Toast ────────────────────────────────────────────────────────────────

  _toast(msg, type = '') {
    const t = document.getElementById('toast');
    t.textContent = msg;
    t.className = `toast show ${type ? 'toast-' + type : ''}`;
    clearTimeout(this._toastTimer);
    this._toastTimer = setTimeout(() => t.classList.remove('show'), 3200);
  }

  // ─── Series Filter ────────────────────────────────────────────────────────

  _initSeriesFilter() {
    const allSeries = this.sessions.knownSeries();
    const draft = this.sessions.getDraft?.();

    // If a series is already selected (restored from localStorage), keep it —
    // it may belong to a live draft session not yet in knownSeries().
    // Only auto-select if there is genuinely no preference saved.
    // Default is "All" (null); only override when there's an in-progress draft.
    if (!this._selectedSeries) {
      let stored = null;
      try { stored = localStorage.getItem('mm-series-filter'); } catch {}
      if (stored !== null) {
        // Any stored value (including "") is an explicit choice — respect it.
        // stored === "" means "All" → _selectedSeries stays null.
        this._selectedSeries = stored || null;
      } else if (draft?.series) {
        // No stored preference and a draft is in progress — highlight its series.
        this._selectedSeries = draft.series;
      }
      // Otherwise: no stored preference, no draft → default "All" (null).
    }

    this.sessions.setSeriesFilter(this._selectedSeries);
    this._renderSeriesStrip();
    // Background-fetch data/series.json so the strip shows series that exist on
    // GitHub but haven't been completed locally yet (e.g. observer joining a new series).
    this._fetchKnownSeries().then(() => this._renderSeriesStrip()).catch(() => {});
  }

  _setSeriesFilter(series) {
    this._selectedSeries = series || null;
    try { localStorage.setItem('mm-series-filter', this._selectedSeries || ''); } catch {}
    this.sessions.setSeriesFilter(this._selectedSeries);
    this._renderSeriesStrip();
    this._route();
    // Persist selection to user profile so it roams across devices.
    // When "All" is selected (series falsy), clear the stored preference so the
    // other device doesn't re-apply a named series on next login.
    if (series) {
      this._saveSeriesPreference(series);
    } else {
      this._clearSeriesPreference();
    }
  }

  async _saveSeriesPreference(series) {
    const user = this.auth?.currentUser;
    if (!user || !this._userProfile) return;
    const existing = this._userProfile.preferredSeries || [];
    if (existing[0] === series) return; // already at front, nothing to do
    const updated = [series, ...existing.filter(s => s !== series)];
    const profile = { ...this._userProfile, preferredSeries: updated };
    try {
      await this.auth.saveProfile(user.uid, profile);
      this._userProfile = profile;
    } catch { /* non-critical */ }
  }

  async _clearSeriesPreference() {
    const user = this.auth?.currentUser;
    if (!user || !this._userProfile) return;
    if (!this._userProfile.preferredSeries?.length) return;
    const profile = { ...this._userProfile, preferredSeries: [] };
    try {
      await this.auth.saveProfile(user.uid, profile);
      this._userProfile = profile;
    } catch { /* non-critical */ }
  }

  _renderSeriesStrip() {
    const strip = document.getElementById('series-strip');
    if (!strip) return;
    const sel = this._selectedSeries;
    let allSeries = this.sessions.knownSeries();
    // Merge locally-created series (persisted in localStorage, survive until
    // browser data is cleared — independent of which series is currently active).
    for (const s of this._localSeries) {
      if (!allSeries.includes(s)) allSeries.push(s);
    }
    // Include series fetched from data/series.json (covers remote/observer devices
    // that haven't completed any sessions locally for a given series).
    for (const s of (this._remoteSeries || [])) {
      if (!allSeries.includes(s)) allSeries.push(s);
    }
    // Also include the draft's series (live session in progress).
    const draftSeries = this.sessions.getDraft?.()?.series;
    if (draftSeries && !allSeries.includes(draftSeries)) allSeries.push(draftSeries);
    // Also include the currently selected series (catches edge cases).
    if (sel && !allSeries.includes(sel)) allSeries.push(sel);
    // Sort by session count descending; ties broken alphabetically.
    const counts = {};
    for (const s of this.sessions.all()) if (s.series) counts[s.series] = (counts[s.series] || 0) + 1;
    allSeries.sort((a, b) => (counts[b] || 0) - (counts[a] || 0) || a.localeCompare(b));
    strip.classList.remove('hidden');
    const pillsEl = document.getElementById('series-pills');

    const seriesPillHtml = (s) => {
      const active = s === sel;
      if (active) {
        return `<span class="series-pill series-pill-active">${escHtml(s)}</span>`;
      }
      return `<button class="series-pill" data-series="${escHtml(s)}">${escHtml(s)}</button>`;
    };

    if (allSeries.length === 0) {
      strip.classList.add('hidden');
      return;
    }
    // For 1 or more series: always show an "All" pill so the active-state accurately
    // reflects the filter (null → All active) and the user can always opt out of a filter.
    pillsEl.innerHTML =
      `<button class="series-pill${!sel ? ' series-pill-active' : ''}" data-series="">All</button>` +
      allSeries.map(s => seriesPillHtml(s)).join('');
    pillsEl.querySelectorAll('.series-pill[data-series]').forEach(btn => {
      btn.addEventListener('click', () => this._setSeriesFilter(btn.dataset.series));
    });
  }

  _addLongPress(el, seriesOrCb) {
    const MS = 600;
    let timer = null, startX = 0, startY = 0;
    const invoke = () => typeof seriesOrCb === 'function'
      ? seriesOrCb()
      : this._confirmDeleteSeries(seriesOrCb);
    const trigger = () => {
      timer = null;
      el.classList.remove('series-pill-pressing');
      invoke();
    };
    const start = (e) => {
      if (e.button === 2) return;
      startX = e.clientX; startY = e.clientY;
      el.classList.add('series-pill-pressing');
      timer = setTimeout(trigger, MS);
    };
    const cancel = () => {
      clearTimeout(timer); timer = null;
      el.classList.remove('series-pill-pressing');
    };
    el.addEventListener('pointerdown', start);
    el.addEventListener('pointerup', cancel);
    el.addEventListener('pointercancel', cancel);
    el.addEventListener('pointermove', (e) => {
      if (!timer) return;
      const dx = e.clientX - startX, dy = e.clientY - startY;
      if (dx * dx + dy * dy > 100) cancel();
    });
    el.addEventListener('contextmenu', (e) => {
      e.preventDefault(); cancel(); invoke();
    });
  }

  async _openNewSeriesModal() {
    if (!await this._warnNoPat('This new series')) return;
    document.getElementById('mnewseries-name').value = '';
    this._openModal('modal-new-series');
    setTimeout(() => document.getElementById('mnewseries-name').focus(), 100);
  }

  _submitNewSeries() {
    const name = document.getElementById('mnewseries-name').value.trim();
    if (!name) { this._toast('Please enter a series name', 'error'); return; }

    const newSlug = this._seriesSlug(name);
    const allKnown = [...new Set([...this._localSeries, ...this.sessions.knownSeries()])];

    // Block names that share a room-code slug with an existing series — they would
    // collide in Firebase (same series+date → same room code).
    const slugCollision = allKnown.find(s => s !== name && this._seriesSlug(s) === newSlug);
    if (slugCollision) {
      this._toast(`'${slugCollision}' already uses an equivalent name`, 'error');
      return;
    }

    this._closeModal('modal-new-series');
    // Only add to _localSeries if the name isn't already tracked anywhere.
    if (!allKnown.includes(name)) {
      this._localSeries.push(name);
      try { localStorage.setItem('mm-local-series', JSON.stringify(this._localSeries)); } catch {}
      // Commit the new series to GitHub immediately so observers can discover it
      // within ~30 s via the existing Live Now auto-refresh.
      this.sessions.addSeries(name);
    }
    this._setSeriesFilter(name);
  }

  _confirmDeleteSeries(series) {
    const count = this.sessions.all().filter(s => s.series === series).length;
    const hasPat = this.sessions instanceof GitHubStore;
    const syncNote = this.sessions.deleteSeries && this.sessions.constructor?.name !== 'SessionStore'
      ? ' Synced data will be removed from GitHub.'
      : '';
    document.getElementById('mdel-series-name').textContent = series;
    document.getElementById('mdel-session-count').textContent =
      count === 0 ? 'no sessions' : `${count} session${count !== 1 ? 's' : ''}`;
    document.getElementById('mdel-sync-note').textContent = syncNote;
    this._pendingDeleteSeries = series;
    this._openModal('modal-del-series');
  }

  async _executeDeleteSeries() {
    const series = this._pendingDeleteSeries;
    if (!series) return;
    this._pendingDeleteSeries = null;
    this._closeModal('modal-del-series');

    // Remove from locally-tracked series
    this._localSeries = this._localSeries.filter(s => s !== series);
    try { localStorage.setItem('mm-local-series', JSON.stringify(this._localSeries)); } catch {}

    // Clear any draft that belongs to this series
    if (this.sessions.getDraft?.()?.series === series) this.sessions.clearDraft?.();

    try {
      await this.sessions.deleteSeries?.(series);
    } catch {
      this._toast(`Could not sync deletion to GitHub`, 'error');
      return;
    }

    // Drop from in-memory remote-series cache so the strip and home page
    // don't re-show the series before the next _fetchKnownSeries() call.
    if (this._remoteSeries) this._remoteSeries = this._remoteSeries.filter(s => s !== series);

    // Switch away from the deleted series
    if (this._selectedSeries === series) {
      const remaining = [...this.sessions.knownSeries(), ...this._localSeries].filter(s => s !== series);
      this._setSeriesFilter(remaining[0] || null);
    } else {
      this._renderSeriesStrip();
      this._route();
    }
    this._toast(`"${series}" deleted`, 'success');
  }

  // ─── Refresh ──────────────────────────────────────────────────────────────

  async _refreshData() {
    const btn = document.getElementById('btn-refresh');
    if (btn) { btn.disabled = true; btn.classList.add('spinning'); }
    try {
      await this.sessions.load(true);
      this._initSeriesFilter();
      this._route();
      this._toast('Data refreshed', 'success');
    } catch {
      this._toast('Refresh failed', 'error');
    } finally {
      if (btn) { btn.disabled = false; btn.classList.remove('spinning'); }
    }
  }

  // ─── Global bindings ──────────────────────────────────────────────────────

  _initTheme() {
    const apply = (theme) => {
      const root = document.documentElement;
      const btn = document.getElementById('btn-theme');
      if (theme === 'dark') {
        root.dataset.theme = 'dark';
        if (btn) { btn.innerHTML = `${ICONS.sun} Light mode`; btn.title = 'Switch to light mode'; }
      } else {
        root.dataset.theme = 'light';
        if (btn) { btn.innerHTML = `${ICONS.moon} Dark mode`; btn.title = 'Switch to dark mode'; }
      }
    };
    const saved = localStorage.getItem('mm-theme');
    const sysDark = window.matchMedia('(prefers-color-scheme: dark)').matches;
    apply(saved || (sysDark ? 'dark' : 'light'));
    document.addEventListener('click', e => {
      if (e.target.closest('#btn-theme')) {
        const isDark = document.documentElement.dataset.theme === 'dark';
        const next = isDark ? 'light' : 'dark';
        try { localStorage.setItem('mm-theme', next); } catch {}
        apply(next);
      }
    });
  }

  _bindGlobal() {
    this._initTheme();

    // Refresh button
    document.getElementById('btn-refresh')?.addEventListener('click', () => this._refreshData());

    // Dashboard
    document.getElementById('btn-goto-live')?.addEventListener('click', () => { location.hash = '#session'; });

    // Browse — debounce typing to avoid Levenshtein search on every keystroke;
    // 'search' covers the clear-X button which should respond immediately.
    const browseSearch = document.getElementById('browse-search');
    browseSearch?.addEventListener('input', () => {
      clearTimeout(this._browseSearchTimer);
      this._browseSearchTimer = setTimeout(() => this._applyBrowseFilters(), 220);
    });
    browseSearch?.addEventListener('search', () => this._applyBrowseFilters());
    document.getElementById('filter-deity')?.addEventListener('change', () => this._applyBrowseFilters());
    document.getElementById('filter-language')?.addEventListener('change', () => this._applyBrowseFilters());
    // filter-tempo and filter-level are hidden selects managed by chip buttons — no change listener needed
    // filter-sung is a hidden select managed by the filter modal — no change listener needed
    document.querySelectorAll('.browse-mode-btn').forEach(btn =>
      btn.addEventListener('click', () => this._setBrowseMode(btn.dataset.mode)));
    document.getElementById('browse-play-all')?.addEventListener('click', () => this._playBrowseQueue(0));
    this._initMiniPlayer();
    window.addEventListener('message', e => this._onWatchMessage(e));
    this._initPlaylist();

    // History
    document.getElementById('btn-add-backdated')?.addEventListener('click', () => this._openNewSession(this._selectedSeries, true));
    document.getElementById('btn-history-back')?.addEventListener('click', () => {
      location.hash = this._historyBackTo || '#dashboard';
      this._historyBackTo = null;
    });

    // Singers directory back
    document.getElementById('btn-singers-back')?.addEventListener('click', () => { location.hash = '#dashboard'; });

    // Funds back
    document.getElementById('btn-funds-back')?.addEventListener('click', () => { history.back(); });

    // Sung bhajans back
    document.getElementById('btn-sung-back')?.addEventListener('click', () => { location.hash = '#dashboard'; });

    // Filter modal
    document.getElementById('btn-clear-filters')?.addEventListener('click', () => this._openFilterModal());
    document.getElementById('mfilter-close')?.addEventListener('click', () => this._closeFilterModal());
    document.getElementById('modal-filters')?.addEventListener('click', e => {
      if (e.target === document.getElementById('modal-filters')) this._closeFilterModal();
    });
    document.getElementById('fmodal-clear')?.addEventListener('click', () => this._clearBrowseFilters());
    document.getElementById('fmodal-done')?.addEventListener('click', () => this._closeFilterModal());
    document.getElementById('filter-by-singer')?.addEventListener('change', () => {
      const val = document.getElementById('filter-by-singer').value;
      const sungEl = document.getElementById('filter-sung');
      if (sungEl) sungEl.value = val;
      this._syncFilterModalUI();
      this._applyBrowseFilters();
    });

    // New / Edit Bhajan
    document.getElementById('btn-new-bhajan')?.addEventListener('click', () => this._openNewBhajanModal());
    document.getElementById('mbhajan-edit')?.addEventListener('click', () => {
      // The form opens over the details, which show the changes once it's saved
      const id = document.getElementById('mbhajan-add-to-session').dataset.bhajanId;
      this._openEditBhajanModal(id);
    });

    // New Bhajan modal
    document.getElementById('mnb-close')?.addEventListener('click', () => this._closeModal('modal-new-bhajan'));
    document.getElementById('btn-mnb-cancel')?.addEventListener('click', () => this._closeModal('modal-new-bhajan'));
    document.getElementById('modal-new-bhajan')?.addEventListener('click', e => {
      if (e.target === document.getElementById('modal-new-bhajan')) this._closeModal('modal-new-bhajan');
    });
    document.getElementById('btn-mnb-submit')?.addEventListener('click', () => this._submitNewBhajanForm());

    // Singer profile back
    document.getElementById('btn-singer-back')?.addEventListener('click', () => history.back());
    document.getElementById('btn-session-detail-back')?.addEventListener('click', () => { location.hash = '#history'; });

    // Bhajan modal
    document.getElementById('mbhajan-close')?.addEventListener('click', () => this._closeBhajanModal());
    document.getElementById('modal-bhajan')?.addEventListener('click', e => {
      if (e.target === document.getElementById('modal-bhajan')) this._closeBhajanModal();
    });
    document.getElementById('mbhajan-add-to-session')?.addEventListener('click', () => {
      const id = document.getElementById('mbhajan-add-to-session').dataset.bhajanId;
      this._closeBhajanModal();
      if (!this.liveState) {
        this._toast('No active session. Start a session first.', 'warn');
        return;
      }
      if (this.liveState.phase === 'playing') {
        this._toast('Session is playing — exit play mode to add bhajans.', 'warn');
        return;
      }
      const bhajan = this.bhajans.getById(id);
      if (bhajan) this._openAddBhajanModal(bhajan);
    });
    document.getElementById('mbhajan-share')?.addEventListener('click', () => this._shareBhajan());
    document.getElementById('mbhajan-sources')?.addEventListener('click', () => this._openBhajanSources());
    document.getElementById('sources-close')?.addEventListener('click', () => this._closeModal('modal-sources'));
    document.getElementById('modal-sources')?.addEventListener('click', e => {
      if (e.target.id === 'modal-sources') this._closeModal('modal-sources');
    });
    document.getElementById('mbhajan-fav')?.addEventListener('click', () => {
      const id = document.getElementById('mbhajan-add-to-session')?.dataset.bhajanId;
      if (id) this._toggleBhajanFavourite(id);
    });
    document.getElementById('mbhajan-prev')?.addEventListener('click', () => {
      const ctx = this._bhajanModalContext;
      if (!ctx || ctx.index <= 0) return;
      const newIdx = ctx.index - 1;
      this._openBhajanModal(ctx.bhajans[newIdx], { ...ctx, index: newIdx });
    });
    document.getElementById('mbhajan-next')?.addEventListener('click', () => {
      const ctx = this._bhajanModalContext;
      if (!ctx || ctx.index >= ctx.bhajans.length - 1) return;
      const newIdx = ctx.index + 1;
      this._openBhajanModal(ctx.bhajans[newIdx], { ...ctx, index: newIdx });
    });

    // Session form modal
    document.getElementById('mform-close')?.addEventListener('click', () => this._closeModal('modal-session-form'));
    document.getElementById('btn-mform-cancel')?.addEventListener('click', () => this._closeModal('modal-session-form'));
    document.getElementById('modal-session-form')?.addEventListener('click', e => {
      if (e.target === document.getElementById('modal-session-form')) this._closeModal('modal-session-form');
    });
    document.getElementById('btn-mform-submit')?.addEventListener('click', () => this._submitSessionForm());
    // New Series modal
    document.getElementById('mnewseries-close')?.addEventListener('click', () => this._closeModal('modal-new-series'));
    document.getElementById('btn-mnewseries-cancel')?.addEventListener('click', () => this._closeModal('modal-new-series'));
    document.getElementById('btn-mnewseries-create')?.addEventListener('click', () => this._submitNewSeries());
    document.getElementById('mnewseries-name')?.addEventListener('keydown', e => { if (e.key === 'Enter') this._submitNewSeries(); });
    document.getElementById('modal-new-series')?.addEventListener('click', e => {
      if (e.target === document.getElementById('modal-new-series')) this._closeModal('modal-new-series');
    });
    // Delete Series modal
    document.getElementById('btn-mdel-close')?.addEventListener('click', () => this._closeModal('modal-del-series'));
    document.getElementById('btn-mdel-cancel')?.addEventListener('click', () => this._closeModal('modal-del-series'));
    document.getElementById('btn-mdel-confirm')?.addEventListener('click', () => this._executeDeleteSeries());
    document.getElementById('modal-del-series')?.addEventListener('click', e => {
      if (e.target === document.getElementById('modal-del-series')) this._closeModal('modal-del-series');
    });
    // Add Bhajan modal
    document.getElementById('mab-close')?.addEventListener('click', () => this._closeModal('modal-add-bhajan'));
    document.getElementById('btn-mab-cancel')?.addEventListener('click', () => this._closeModal('modal-add-bhajan'));
    document.getElementById('modal-add-bhajan')?.addEventListener('click', e => {
      if (e.target === document.getElementById('modal-add-bhajan')) this._closeModal('modal-add-bhajan');
    });
    document.getElementById('mab-search')?.addEventListener('input', () => {
      clearTimeout(this._mabSearchTimer);
      this._mabSearchTimer = setTimeout(() => this._mabSearch(), 180);
    });
    document.getElementById('mab-search')?.addEventListener('search', () => this._mabSearch());
    document.getElementById('btn-mab-back')?.addEventListener('click', () => this._mabGoStep(1));
    document.getElementById('btn-mab-add')?.addEventListener('click', () => this._mabConfirmAdd());
    document.getElementById('btn-pitch-gents')?.addEventListener('click', () => {
      const b = this._mabSelected;
      if (b?.gents_pitch) { this._setMabPitch(b.gents_pitch); this._setPitchSuggActive('gents'); }
    });
    document.getElementById('btn-pitch-ladies')?.addEventListener('click', () => {
      const b = this._mabSelected;
      if (b?.ladies_pitch) { this._setMabPitch(b.ladies_pitch); this._setPitchSuggActive('ladies'); }
    });
    // Dual pitch selects — bidirectional linking
    document.getElementById('mab-pitch-indian')?.addEventListener('change', e => {
      const p = pitchByIndian(e.target.value);
      document.getElementById('mab-pitch-western').value = p?.western || '';
      document.getElementById('mab-pitch').value         = p?.combined || '';
      this._clearPitchSuggActive();
    });
    document.getElementById('mab-pitch-western')?.addEventListener('change', e => {
      const series = pitchByIndian(document.getElementById('mab-pitch-indian').value)?.series || 'Pancham';
      const p = pitchByWestern(e.target.value, series);
      document.getElementById('mab-pitch-indian').value = p?.indian || '';
      document.getElementById('mab-pitch').value        = p?.combined || '';
      this._clearPitchSuggActive();
    });
    const singerInp = document.getElementById('mab-singer');
    if (singerInp) {
      singerInp.addEventListener('keydown', e => {
        if (e.key === 'Enter') { e.preventDefault(); this._mabAddSingerFromInput(); }
        if (e.key === 'Backspace' && !singerInp.value && this._mabSingers.length) {
          this._mabSingers.pop();
          this._mabRenderSingerChips();
          this._mabUpdatePitchHint();
          this._mabUpdateSuggChips();
        }
      });
      singerInp.addEventListener('input', () => {
        if (singerInp.value.includes(',')) {
          singerInp.value = singerInp.value.replace(/,/g, '').trim();
          this._mabAddSingerFromInput();
        }
      });
      // datalist selection fires 'change' in most browsers
      singerInp.addEventListener('change', () => {
        if (singerInp.value.trim()) this._mabAddSingerFromInput();
      });
    }
    const singerSel = document.getElementById('mab-singer-select');
    if (singerSel) {
      singerSel.addEventListener('change', () => {
        const name = singerSel.value;
        if (name && !this._mabSingers.includes(name)) {
          this._mabSingers.push(name);
          this._mabRenderSingerChips();
          this._mabUpdatePitchHint();
          this._mabUpdateSuggChips();
        }
        singerSel.value = '';
      });
    }

    // Join modal
    document.getElementById('mjoin-close')?.addEventListener('click', () => this._closeModal('modal-join-session'));
    document.getElementById('btn-mjoin-cancel')?.addEventListener('click', () => this._closeModal('modal-join-session'));
    document.getElementById('btn-mjoin-join')?.addEventListener('click', () => this._joinSession());
    document.getElementById('mjoin-date')?.addEventListener('keydown', e => {
      if (e.key === 'Enter') this._joinSession();
    });
    document.getElementById('modal-join-session')?.addEventListener('click', e => {
      if (e.target === document.getElementById('modal-join-session')) this._closeModal('modal-join-session');
    });

    // Observer list modal
    document.getElementById('mobservers-close')?.addEventListener('click', () => this._closeModal('modal-observers'));
    document.getElementById('btn-mobservers-done')?.addEventListener('click', () => this._closeModal('modal-observers'));
    document.getElementById('modal-observers')?.addEventListener('click', e => {
      if (e.target === document.getElementById('modal-observers')) this._closeModal('modal-observers');
    });

    // Onboarding modal
    this._bindOnboarding();

    // Persistent delegated listeners on the stable session container.
    // Per-element listeners attached during _renderLiveSession are lost whenever Firebase
    // triggers a re-render (onStateChange → innerHTML replaced). Delegation on #session-content
    // (which is never replaced, only its children are) survives every re-render.
    const sessionContent = document.getElementById('session-content');

    // Click anywhere on a bhajan entry in view mode → open bhajan detail modal.
    sessionContent?.addEventListener('click', e => {
      if (e.target.closest('.session-offline-banner')) {
        this.live?.reconnect();
        return;
      }
      if (this._liveEditMode) return;
      if (e.target.closest('.entry-action-btn')) return;
      const entry = e.target.closest('.session-bhajan-entry[data-entry-id]');
      if (!entry) return;
      const st = this.liveState;
      if (!st) return;
      const bhajans = st.bhajans || [];
      const entryData = bhajans.find(b => b.id === entry.dataset.entryId);
      if (!entryData) return;
      const bhajanIds = bhajans.map(b => b.bhajan_id);
      const idx = bhajans.findIndex(b => b.id === entry.dataset.entryId);
      this._openBhajanModal(entryData.bhajan_id, { bhajans: bhajanIds, index: idx });
    });

    // Swipe-to-remove in edit mode: horizontal left swipe on a bhajan entry deletes it.
    {
      let swipeEl = null, contentEl = null, startX = 0, startY = 0, swiping = false, armed = false;

      const onSwipeMove = (e) => {
        if (!swipeEl) return;
        const dx = e.clientX - startX;
        const dy = e.clientY - startY;
        if (!swiping) {
          if (Math.abs(dx) < 6 && Math.abs(dy) < 6) return;
          if (Math.abs(dx) >= Math.abs(dy)) {
            swiping = true;
          } else {
            swipeEl = null; contentEl = null; return; // vertical scroll wins
          }
        }
        e.preventDefault();
        const clamped = Math.min(0, dx);
        contentEl.style.transition = 'none';
        contentEl.style.transform = `translateX(${clamped}px)`;
        const wasArmed = armed;
        armed = clamped < -90;
        if (armed !== wasArmed) swipeEl.classList.toggle('swipe-delete-armed', armed);
      };

      const onSwipeEnd = () => {
        document.removeEventListener('pointermove', onSwipeMove);
        document.removeEventListener('pointerup', onSwipeEnd);
        document.removeEventListener('pointercancel', onSwipeCancel);
        if (!swipeEl) return;
        const el = swipeEl, cel = contentEl, del = armed;
        swipeEl = null; contentEl = null; swiping = false; armed = false;
        if (del) {
          const entryId = el.dataset.entryId;
          cel.style.transition = 'transform 0.18s ease-out';
          cel.style.transform = 'translateX(-110%)';
          setTimeout(() => {
            el.style.transition = 'max-height 0.18s ease, padding-top 0.18s ease, padding-bottom 0.18s ease';
            el.style.overflow = 'hidden';
            el.style.maxHeight = el.offsetHeight + 'px';
            el.offsetHeight; // force reflow
            el.style.maxHeight = '0';
            el.style.paddingTop = '0';
            el.style.paddingBottom = '0';
            setTimeout(() => this._removeBhajanEntry(entryId), 200);
          }, 170);
        } else {
          cel.style.transition = 'transform 0.25s ease';
          cel.style.transform = '';
          el.classList.remove('swipe-delete-armed');
        }
      };

      const onSwipeCancel = () => {
        document.removeEventListener('pointermove', onSwipeMove);
        document.removeEventListener('pointerup', onSwipeEnd);
        document.removeEventListener('pointercancel', onSwipeCancel);
        if (swipeEl) {
          contentEl.style.transition = 'transform 0.25s ease';
          contentEl.style.transform = '';
          swipeEl.classList.remove('swipe-delete-armed');
          swipeEl = null; contentEl = null; swiping = false; armed = false;
        }
      };

      sessionContent?.addEventListener('pointerdown', e => {
        if (!this._liveEditMode) return;
        if (e.target.closest('.drag-handle')) return;
        const entry = e.target.closest('.session-bhajan-entry[data-entry-id]');
        if (!entry) return;
        const cel = entry.querySelector('.entry-content');
        if (!cel) return;
        swipeEl = entry;
        contentEl = cel;
        startX = e.clientX;
        startY = e.clientY;
        swiping = false;
        armed = false;
        document.addEventListener('pointermove', onSwipeMove, { passive: false });
        document.addEventListener('pointerup', onSwipeEnd);
        document.addEventListener('pointercancel', onSwipeCancel);
      }, { passive: true });
    }

    // Persistent delegated drag-reorder for live session bhajans.
    // Same rationale: per-element listeners on .drag-handle are destroyed on every
    // Firebase re-render. Listening on #session-content (stable) + document (for
    // pointermove/up/cancel once a drag starts) survives re-renders.
    {
      const sc = document.getElementById('session-content');
      if (sc) {
        let dragSrc = null, dragOver = null;

        const liveRows = () => [
          ...(document.getElementById('live-bhajans-list')
            ?.querySelectorAll('.session-bhajan-entry[data-entry-id]') || []),
        ];
        const clearClasses = () =>
          liveRows().forEach(r => r.classList.remove('dragging', 'drag-over-above', 'drag-over-below'));

        const onMove = (e) => {
          if (!dragSrc) return;
          e.preventDefault();
          const others = liveRows().filter(r => r !== dragSrc);
          let newOver = null;
          for (const row of others) {
            const { top, height } = row.getBoundingClientRect();
            if (e.clientY < top + height / 2) { newOver = row; break; }
          }
          if (newOver !== dragOver) {
            clearClasses();
            dragSrc.classList.add('dragging');
            dragOver = newOver;
            if (dragOver) dragOver.classList.add('drag-over-above');
            else if (others.length) others[others.length - 1].classList.add('drag-over-below');
          }
        };

        const endDrag = (commit) => {
          document.removeEventListener('pointermove', onMove);
          document.removeEventListener('pointerup', doCommit);
          document.removeEventListener('pointercancel', doCancel);
          if (!dragSrc) return;
          const src = dragSrc, over = dragOver;
          clearClasses();
          dragSrc = null; dragOver = null;
          if (!commit) return;

          const srcId = src.dataset.entryId;
          const bhajans = this.liveState?.bhajans || [];
          const srcEntry = bhajans.find(b => b.id === srcId);
          if (!srcEntry) return;

          const without = bhajans.filter(b => b.id !== srcId);
          let newBhajans;
          if (!over) {
            newBhajans = [...without, srcEntry];
          } else {
            const tIdx = without.findIndex(b => b.id === over.dataset.entryId);
            newBhajans = tIdx < 0 ? [...without, srcEntry]
              : [...without.slice(0, tIdx), srcEntry, ...without.slice(tIdx)];
          }

          // Only block non-Ganesha from position 0 when a Ganesha is already in the session.
          // Without this guard, ANY reorder among non-Ganesha bhajans is blocked when no
          // Ganesha has been added yet (since one of them would inevitably land at index 0).
          const srcDeity = srcEntry.bhajan_deity || '';
          const srcIsGanesha = srcDeity.split(/[,/]/).map(d => d.trim()).some(d => d.toLowerCase() === 'ganesha');
          const sessionHasGanesha = newBhajans.some(b => {
            const d = b.bhajan_deity || '';
            return d.split(/[,/]/).map(x => x.trim()).some(x => x.toLowerCase() === 'ganesha');
          });
          if (!srcIsGanesha && sessionHasGanesha && newBhajans[0]?.id === srcId) {
            this._toast('Only a Ganesh bhajan can be first', 'warn');
            return;
          }

          if (newBhajans.map(b => b.id).join() !== bhajans.map(b => b.id).join()) {
            const updated = { ...this.liveState, bhajans: newBhajans };
            this._applyLiveEdit(updated, { type: 'reorder-full', order: newBhajans.map(b => b.id) });
            this._renderSession();
          }
        };

        const doCommit = () => endDrag(true);
        const doCancel = () => endDrag(false);

        sc.addEventListener('pointerdown', e => {
          if (!e.target.closest('.drag-handle') || e.button > 0) return;
          e.preventDefault();
          dragSrc = e.target.closest('.session-bhajan-entry');
          if (!dragSrc) return;
          dragSrc.classList.add('dragging');
          document.addEventListener('pointermove', onMove, { passive: false });
          document.addEventListener('pointerup', doCommit);
          document.addEventListener('pointercancel', doCancel);
        }, { passive: false });
      }
    }
  }

  // ─── Styled confirm dialog (replaces native window.confirm) ─────────────────
  // Returns a Promise that resolves true (confirmed) or false (cancelled/dismissed).
  _confirm(title, body, confirmLabel = 'Confirm', { danger = false } = {}) {
    return new Promise(resolve => {
      document.getElementById('mconfirm-title').textContent = title;
      document.getElementById('mconfirm-body').textContent  = body;
      const okBtn = document.getElementById('btn-mconfirm-ok');
      okBtn.textContent = confirmLabel;
      okBtn.className   = `btn ${danger ? 'btn-danger' : 'btn-primary'}`;

      let settled = false;
      const settle = (val) => {
        if (settled) return;
        settled = true;
        this._closeModal('modal-confirm');
        resolve(val);
      };

      document.getElementById('btn-mconfirm-ok').onclick     = () => settle(true);
      document.getElementById('btn-mconfirm-cancel').onclick  = () => settle(false);
      document.getElementById('mconfirm-close').onclick       = () => settle(false);
      document.getElementById('modal-confirm').onclick        = (e) => {
        if (e.target === document.getElementById('modal-confirm')) settle(false);
      };

      this._openModal('modal-confirm');
    });
  }

  // ─── Background sessions badge (bottom nav Session tab) ──────────────────
  _updateBgBadge() {
    const badge = document.getElementById('bnav-bg-badge');
    if (!badge) return;
    const count = (this._bgSessions || []).length;
    badge.textContent = count || '';
    badge.classList.toggle('hidden', count === 0);
  }

  // ─── Observer bookmark ────────────────────────────────────────────────────
  // When an observer makes an edit, save a lightweight entry to _bgSessions so
  // they can find the session in My Sessions after navigating away or closing
  // the tab. Only added once per session; does not save any session state.
  _saveObserverBookmark(state) {
    const { roomCode, label, series, date } = state || {};
    if (!roomCode) return;
    if (this._bgSessions.some(s => s.roomCode === roomCode)) return;
    this._bgSessions.unshift({ roomCode, label: label || roomCode, series, date: date || todayISO(), isHost: false });
    this._saveBgSessions();
  }

  // ─── Leave an observer bg-session entry ───────────────────────────────────
  // Removes the entry from My Sessions WITHOUT destroying the Firebase node.
  async _leaveBgSession(roomCode) {
    const entry = this._bgSessions.find(s => s.roomCode === roomCode);
    if (!entry) return;
    const label = entry.label || 'this session';
    if (!await this._confirm(
      `Leave "${label}"?`,
      'This removes it from My Sessions. The session stays open — the host can continue without you.',
      'Leave'
    )) return;
    this._bgSessions = this._bgSessions.filter(s => s.roomCode !== roomCode);
    this._saveBgSessions();
    this._renderSession();
    this._toast(`Left "${label}"`);
  }

  _openModal(id) {
    document.getElementById(id).classList.remove('hidden');
  }

  _closeModal(id) {
    document.getElementById(id).classList.add('hidden');
    const cleanup = this._modalCleanup?.[id];
    if (cleanup) {
      delete this._modalCleanup[id];
      cleanup();
    }
  }

  _initKeyboardAdjust() {
    if (!window.visualViewport) return;
    window.visualViewport.addEventListener('resize', () => {
      const vh = window.visualViewport.height;
      document.querySelectorAll('.modal-overlay:not(.hidden) .modal-box').forEach(box => {
        box.style.maxHeight = `${Math.floor(vh - 16)}px`;
      });
      const focused = document.activeElement;
      if (focused && focused.closest('.modal-overlay:not(.hidden)')) {
        setTimeout(() => focused.scrollIntoView({ block: 'center', behavior: 'smooth' }), 100);
      }
    });
  }

  // ─── Sync indicator ───────────────────────────────────────────────────────

  _onSyncChange(status, message) {
    this._updateSyncIndicator(status);
    if (status === 'error') this._toast(`Sync error: ${message}`, 'error');
  }

  _updateSyncIndicator(status) {
    const dot = document.getElementById('sync-indicator');
    if (!dot) return;
    dot.className = `sync-dot sync-${status}`;
    const titles = { idle: 'Not connected', syncing: 'Syncing…', ok: 'Synced to GitHub', error: 'Sync error', local: 'Local storage only', pending: 'Changes not uploaded yet' };
    dot.title = titles[status] || status;
  }

  // ─── Settings Modal ───────────────────────────────────────────────────────

  _bindSettings() {
    document.getElementById('btn-settings').addEventListener('click', () => this._openSettings());
    document.getElementById('msettings-close').addEventListener('click', () => this._closeModal('modal-settings'));
    document.getElementById('btn-settings-cancel').addEventListener('click', () => this._closeModal('modal-settings'));
    document.getElementById('modal-settings').addEventListener('click', e => {
      if (e.target === document.getElementById('modal-settings')) this._closeModal('modal-settings');
    });
    document.getElementById('btn-settings-save').addEventListener('click', () => this._savePatSettings());
    document.getElementById('btn-clear-pat').addEventListener('click', () => this._clearPat());
    document.getElementById('btn-add-alias')?.addEventListener('click', () => {
      const from = document.getElementById('alias-from').value.trim();
      const to   = document.getElementById('alias-to').value.trim();
      if (!from || !to) { this._toast('Enter both variant and canonical name', 'warn'); return; }
      if (from === to) { this._toast('Names must be different', 'warn'); return; }
      if (!this._addAlias(from, to)) { this._toast('Cannot add alias — would create a cycle', 'warn'); return; }
      document.getElementById('alias-from').value = '';
      document.getElementById('alias-to').value = '';
      this._renderAliasList();
      this._toast(`"${from}" will now count as "${to}"`, 'success');
    });
    document.getElementById('btn-migrate')?.addEventListener('click', () => this._migrateLocalToGitHub());
    document.getElementById('btn-settings-toggle-pat').addEventListener('click', () => {
      const inp = document.getElementById('settings-pat');
      const btn = document.getElementById('btn-settings-toggle-pat');
      if (inp.type === 'password') { inp.type = 'text'; btn.textContent = 'Hide token'; }
      else { inp.type = 'password'; btn.textContent = 'Show token'; }
    });
    document.getElementById('btn-gh-info')?.addEventListener('click', () => {
      document.getElementById('settings-how')?.classList.toggle('hidden');
    });
    document.getElementById('btn-share-pat')?.addEventListener('click', () => this._sharePatToFirebase());
    document.getElementById('btn-request-access')?.addEventListener('click', () => this._requestGithubAccess());
    document.getElementById('btn-refresh-access')?.addEventListener('click', () => this._loadAccessManagement());
    document.getElementById('btn-check-sync')?.addEventListener('click', () => this._recheckGithubAccess());
  }

  _openSettings() {
    // Sync theme button label to current state
    const isDark = document.documentElement.dataset.theme === 'dark';
    const themeBtn = document.getElementById('btn-theme');
    if (themeBtn) {
      themeBtn.innerHTML = isDark ? `${ICONS.sun} Light mode` : `${ICONS.moon} Dark mode`;
      themeBtn.title = isDark ? 'Switch to light mode' : 'Switch to dark mode';
    }

    const pat = GitHubStore.getPat();
    document.getElementById('settings-pat').value = pat ? '••••••••••••••••' : '';
    document.getElementById('settings-pat').dataset.hasExisting = pat ? 'true' : 'false';
    document.getElementById('settings-pat').type = 'password';
    document.getElementById('btn-settings-toggle-pat').textContent = 'Show token';

    // Status banner
    const banner = document.getElementById('sync-status-banner');
    if (pat) {
      const last = GitHubStore.lastSynced();
      const msg = last ? `Connected · Last synced ${last.toLocaleString()}` : 'Connected to GitHub';
      banner.className = 'sync-banner sync-banner-ok';
      banner.innerHTML = `${ICONS.check} ${msg}`;
      banner.classList.remove('hidden');
    } else {
      banner.className = 'sync-banner sync-banner-info';
      banner.innerHTML = `${ICONS.info} Session history is saved locally only on this device`;
      banner.classList.remove('hidden');
    }

    // Last sync time
    const last = GitHubStore.lastSynced();
    document.getElementById('settings-last-sync').textContent = last
      ? `Last synced: ${last.toLocaleString()}` : '';

    // PAT status
    const statusEl = document.getElementById('settings-pat-status');
    statusEl.className = 'pat-status hidden';

    // Migrate row: show if there are local sessions not on GitHub
    // (show whenever we're not using GitHub store, as a convenience)
    const migrateRow = document.getElementById('settings-migrate-row');
    const localSessions = new SessionStore().all();
    migrateRow.classList.toggle('hidden', !(localSessions.length && !pat));

    // Singer alias management
    this._renderAliasList();
    const allSingers = this.sessions.allSingerNames?.() || [];
    const canonSingers = [...new Set(allSingers.map(n => this._canonName(n)))].sort();
    const datalistOpts = singerNames => singerNames.map(n => `<option value="${escHtml(n)}">`).join('');
    document.getElementById('alias-from-list').innerHTML = datalistOpts(allSingers);
    document.getElementById('alias-to-list').innerHTML = datalistOpts(canonSingers);

    document.getElementById('settings-how')?.classList.add('hidden');
    this._refreshGithubSection();
    this._openModal('modal-settings');
  }

  _renderAliasList() {
    const listEl = document.getElementById('settings-alias-list');
    if (!listEl) return;
    const entries = Object.entries(this._singerAliases);
    if (!entries.length) {
      listEl.innerHTML = '<div class="alias-empty">No aliases set</div>';
      return;
    }
    listEl.innerHTML = entries.map(([from, to]) => `
      <div class="alias-item" data-from="${escHtml(from)}">
        <span class="alias-from-name">${escHtml(from)}</span>
        <span class="alias-arrow">→</span>
        <span class="alias-canonical">${escHtml(to)}</span>
        <button class="alias-delete" data-from="${escHtml(from)}" title="Remove alias">×</button>
      </div>`).join('');
    listEl.querySelectorAll('.alias-delete').forEach(btn => {
      btn.addEventListener('click', () => {
        this._removeAlias(btn.dataset.from);
        this._renderAliasList();
      });
    });
  }

  async _savePatSettings() {
    const input = document.getElementById('settings-pat');
    const rawVal = input.value.trim();
    const statusEl = document.getElementById('settings-pat-status');

    // If unchanged placeholder, just close
    if (rawVal === '••••••••••••••••' && input.dataset.hasExisting === 'true') {
      this._closeModal('modal-settings');
      return;
    }

    if (!rawVal) { this._toast('Please enter a token', 'warn'); return; }

    // Test the PAT
    statusEl.className = 'pat-status pat-testing';
    statusEl.textContent = 'Testing token…';
    statusEl.classList.remove('hidden');
    document.getElementById('btn-settings-save').disabled = true;

    try {
      await GitHubStore.testPat(rawVal);
    } catch (err) {
      statusEl.className = 'pat-status pat-error';
      statusEl.innerHTML = `${ICONS.xCircle} ${err.message}`;
      document.getElementById('btn-settings-save').disabled = false;
      return;
    }

    statusEl.className = 'pat-status pat-ok';
    statusEl.innerHTML = `${ICONS.check} Token valid!`;

    // Save PAT and switch to GitHub store
    GitHubStore.setPat(rawVal);
    const ghStore = new GitHubStore(rawVal);
    ghStore.onSyncChange = (status, msg) => this._onSyncChange(status, msg);

    // Migrate any existing local sessions before switching
    const localStore = new SessionStore();
    const localSessions = localStore.all();

    this.sessions = ghStore;
    this._updateSyncIndicator('syncing');

    // Initial load from GitHub (merges with local)
    await this.sessions.load();

    // Ensure any local sessions that weren't on GitHub are pushed
    if (localSessions.length) {
      for (const s of localSessions) {
        if (!this.sessions.get(s.id)) this.sessions.save(s);
      }
    }

    // Push any bhajans added in-memory before the PAT was configured
    const locallyAdded = this.bhajans.bhajans.length - (this.bhajans._originalCount ?? this.bhajans.bhajans.length);
    if (locallyAdded > 0) {
      try {
        this._updateSyncIndicator('syncing');
        await this.sessions.commitBhajans(
          this.bhajans.bhajans,
          `Add ${locallyAdded} bhajan${locallyAdded === 1 ? '' : 's'} added offline`,
        );
      } catch (e) {
        console.error('Failed to sync offline bhajans:', e);
      }
    }

    document.getElementById('btn-settings-save').disabled = false;
    this._closeModal('modal-settings');
    this._toast('Connected to GitHub — sessions synced!', 'success');
    this._route(); // re-render current view with fresh data
  }

  async _clearPat() {
    if (!await this._confirm(
      'Stop syncing to GitHub?',
      'Sessions will still be stored locally on this device.',
      'Disconnect'
    )) return;
    GitHubStore.clearPat();
    this.sessions = new SessionStore();
    this._updateSyncIndicator('local');
    this._closeModal('modal-settings');
    this._toast('Disconnected from GitHub');
  }

  // Auto-connect to GitHub using a PAT fetched from Firebase (for whitelisted users).
  async _tryAutoConnectGitHub() {
    if (this.sessions instanceof GitHubStore) return;
    if (!this.auth?.currentUser) return;
    try {
      const pat = await this.auth.fetchGithubPat();
      if (!pat) return;
      const ghStore = new GitHubStore(pat);
      ghStore.onSyncChange = (status, msg) => this._onSyncChange(status, msg);
      const localSessions = new SessionStore().all();
      this.sessions = ghStore;
      this._updateSyncIndicator('syncing');
      try { await this.sessions.load(); } catch (e) { console.warn('Firebase PAT GitHub sync failed:', e); }
      for (const s of localSessions) {
        if (!this.sessions.get(s.id)) this.sessions.save(s);
      }
    } catch (_e) {
      // User is not whitelisted or Firebase is unreachable — silently continue without sync
    }
  }

  // Watch for access being granted in real time and auto-connect when it is.
  _setupAccessGrantWatcher(uid) {
    if (this._accessGrantWatcher) return;
    this._accessGrantWatcher = this.auth.watchAccessGrant(uid, async () => {
      if (this._accessGrantWatcher) { this._accessGrantWatcher(); this._accessGrantWatcher = null; }
      await this._tryAutoConnectGitHub();
      this._refreshGithubSection();
      if (this.sessions instanceof GitHubStore) {
        this._toast('GitHub sync access granted — you\'re now connected!', 'success');
      }
    });
  }

  // Non-admin: manually re-check access state (handles both grant and revoke).
  async _recheckGithubAccess() {
    const btn = document.getElementById('btn-check-sync');
    if (btn) { btn.disabled = true; btn.textContent = 'Checking…'; }
    try {
      const hasSharedPat = (this.sessions instanceof GitHubStore) && !GitHubStore.getPat();
      if (hasSharedPat) {
        // Currently connected — verify PAT is still readable (not revoked)
        const pat = await this.auth.fetchGithubPat();
        if (!pat) {
          this.sessions = new SessionStore();
          this._updateSyncIndicator('local');
          this._toast('GitHub sync access has been revoked', 'warn');
        }
      } else {
        // Not yet connected — try to connect now
        await this._tryAutoConnectGitHub();
        if (this.sessions instanceof GitHubStore) {
          this._toast('GitHub sync access granted — you\'re now connected!', 'success');
        }
      }
      this._refreshGithubSection();
    } finally {
      if (btn) { btn.disabled = false; btn.textContent = '↺ Refresh sync status'; }
    }
  }

  // Admin: publish the locally-stored PAT to Firebase so whitelisted users can sync automatically.
  async _sharePatToFirebase() {
    const pat = GitHubStore.getPat();
    if (!pat) { this._toast('Save a token first', 'warn'); return; }
    const btn = document.getElementById('btn-share-pat');
    if (btn) { btn.disabled = true; btn.textContent = 'Sharing…'; }
    try {
      await this.auth.setRemotePat(pat);
      this._toast('Token shared — whitelisted users will sync automatically', 'success');
    } catch (e) {
      this._toast('Failed to share token — check Firebase rules', 'error');
    } finally {
      if (btn) { btn.disabled = false; btn.textContent = 'Share this token with allowed users'; }
    }
  }

  // Non-admin user: submit a request for GitHub sync access to the admin.
  async _requestGithubAccess() {
    const btn = document.getElementById('btn-request-access');
    if (btn) { btn.disabled = true; btn.textContent = 'Sending…'; }
    try {
      await this.auth.submitAccessRequest();
      this._toast('Access request sent — admin will grant access soon', 'success');
      if (btn) { btn.textContent = 'Request sent ✓'; }
    } catch (e) {
      this._toast('Failed to send request', 'error');
      if (btn) { btn.disabled = false; btn.textContent = 'Request GitHub sync access'; }
    }
  }

  // Admin: load and render the access management section in Settings.
  async _loadAccessManagement() {
    if (!this.auth?.isAdmin?.()) return;
    const requestsSection = document.getElementById('settings-access-requests');
    const requestsList    = document.getElementById('settings-access-requests-list');
    const grantedList     = document.getElementById('settings-access-granted-list');
    if (requestsList) requestsList.innerHTML = '<p class="text-small text-muted">Loading…</p>';
    if (grantedList)  grantedList.innerHTML  = '<p class="text-small text-muted">Loading…</p>';
    try {
      const [requests, allowed] = await Promise.all([
        this.auth.getAccessRequests(),
        this.auth.getAllowedUids(),
      ]);

      // Pending requests
      if (requests.length) {
        requestsSection?.classList.remove('hidden');
        requestsList.innerHTML = requests.map(r => `
          <div style="display:flex;align-items:center;justify-content:space-between;padding:.3rem 0;border-bottom:1px solid var(--border)">
            <span style="font-size:.83rem;color:var(--text-1)">${escHtml(r.email)}</span>
            <button class="btn btn-primary btn-sm btn-grant" data-uid="${escHtml(r.uid)}" data-email="${escHtml(r.email)}">Grant</button>
          </div>`).join('');
        requestsList.querySelectorAll('.btn-grant').forEach(btn => {
          btn.addEventListener('click', async () => {
            btn.disabled = true; btn.textContent = 'Granting…';
            try {
              await this.auth.grantAccess(btn.dataset.uid, btn.dataset.email);
              this._toast(`Access granted to ${btn.dataset.email}`, 'success');
              this._loadAccessManagement();
            } catch {
              this._toast('Failed to grant access', 'error');
              btn.disabled = false; btn.textContent = 'Grant';
            }
          });
        });
      } else {
        requestsSection?.classList.add('hidden');
      }

      // Allowed users
      if (allowed.length) {
        grantedList.innerHTML = allowed.map(u => `
          <div style="display:flex;align-items:center;justify-content:space-between;padding:.3rem 0;border-bottom:1px solid var(--border)">
            <span style="font-size:.83rem;color:var(--text-1)">${escHtml(u.email)}</span>
            <button class="btn btn-ghost btn-sm btn-revoke" data-uid="${escHtml(u.uid)}" data-email="${escHtml(u.email)}" style="color:var(--text-3)">Revoke</button>
          </div>`).join('');
        grantedList.querySelectorAll('.btn-revoke').forEach(btn => {
          btn.addEventListener('click', async () => {
            if (!await this._confirm(`Remove access for ${btn.dataset.email}?`, 'They will no longer sync automatically.', 'Remove')) return;
            btn.disabled = true;
            try {
              await this.auth.revokeAccess(btn.dataset.uid);
              this._toast(`Access revoked for ${btn.dataset.email}`);
              this._loadAccessManagement();
            } catch {
              this._toast('Failed to revoke access', 'error');
              btn.disabled = false;
            }
          });
        });
      } else {
        grantedList.innerHTML = '<p class="text-small text-muted">No users granted access yet.</p>';
      }
    } catch {
      if (requestsList) requestsList.innerHTML = '<p class="text-small text-muted">Failed to load.</p>';
      if (grantedList)  grantedList.innerHTML  = '<p class="text-small text-muted">Failed to load.</p>';
    }
  }

  // Update the GitHub sync section of the Settings modal based on auth state and access level.
  _refreshGithubSection() {
    const user        = this.auth?.currentUser;
    const isAdmin     = this.auth?.isAdmin?.();
    const hasLocalPat = !!GitHubStore.getPat();
    const hasSharedPat = (this.sessions instanceof GitHubStore) && !hasLocalPat;

    const patGroup   = document.getElementById('settings-pat-group');
    const ghInfoBtn  = document.getElementById('btn-gh-info');
    const howSection = document.getElementById('settings-how');
    const clearRow   = document.getElementById('settings-clear-row');
    const banner     = document.getElementById('sync-status-banner');

    // Reset the sections added for shared-access
    ['settings-shared-banner','settings-check-sync-row','settings-request-row','settings-admin-share-row','settings-access-mgmt']
      .forEach(id => document.getElementById(id)?.classList.add('hidden'));
    // Restore elements that may have been hidden in a prior open
    patGroup?.classList.remove('hidden');
    ghInfoBtn?.classList.remove('hidden');
    clearRow?.classList.remove('hidden');

    if (!user) return; // Not signed in — show default PAT entry flow

    if (hasSharedPat && !isAdmin) {
      // Whitelisted non-admin: hide PAT entry, show a status banner
      patGroup?.classList.add('hidden');
      ghInfoBtn?.classList.add('hidden');
      howSection?.classList.add('hidden');
      clearRow?.classList.add('hidden');
      const sharedBanner = document.getElementById('settings-shared-banner');
      if (sharedBanner) {
        sharedBanner.className = 'sync-banner sync-banner-ok';
        sharedBanner.innerHTML = `${ICONS.check} GitHub sync enabled via shared access`;
        sharedBanner.classList.remove('hidden');
      }
      if (banner) {
        const last = GitHubStore.lastSynced();
        banner.className = 'sync-banner sync-banner-ok';
        banner.innerHTML = `${ICONS.check} ${last ? `Synced ${last.toLocaleTimeString()}` : 'Connected via shared access'}`;
        banner.classList.remove('hidden');
      }
      document.getElementById('settings-check-sync-row')?.classList.remove('hidden');
      return;
    }

    if (isAdmin) {
      // Admin: keep the normal PAT section, add share button and access management
      if (hasLocalPat) document.getElementById('settings-admin-share-row')?.classList.remove('hidden');
      document.getElementById('settings-access-mgmt')?.classList.remove('hidden');
      this._loadAccessManagement();
      return;
    }

    // Signed in, not whitelisted, no local PAT → show request-access row + refresh button
    if (!hasLocalPat) {
      document.getElementById('settings-request-row')?.classList.remove('hidden');
      document.getElementById('settings-check-sync-row')?.classList.remove('hidden');
    }
  }

  async _migrateLocalToGitHub() {
    const pat = document.getElementById('settings-pat').value.trim();
    if (!pat || pat === '••••••••••••••••') {
      this._toast('Save your token first', 'warn');
      return;
    }
    // Just trigger save — handled in _savePatSettings
    this._savePatSettings();
  }

  // ─── Live Ribbon (global, visible across all tabs) ───────────────────────

  _updateLiveRibbon() {
    const ribbon = document.getElementById('global-live-ribbon');
    if (!ribbon) return;
    const app = document.getElementById('app');
    const onSession = document.getElementById('view-session')?.classList.contains('active');
    if (this.liveState && !onSession) {
      const liveDate = this.liveState.date
        ? new Date(this.liveState.date + 'T00:00:00').toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })
        : '';
      document.getElementById('global-live-text').textContent =
        `Live: ${this.liveState.label || 'Bhajan Session'}${liveDate ? ' · ' + liveDate : ''} · ${(this.liveState.bhajans || []).length} bhajans`;
      ribbon.classList.remove('hidden');
      app?.classList.add('live-ribbon-active');
    } else {
      ribbon.classList.add('hidden');
      app?.classList.remove('live-ribbon-active');
    }
  }

  // ─── Dashboard ────────────────────────────────────────────────────────────

  _renderDashboard() {
    // Date / greeting
    const now = new Date();
    const singerName = this._userProfile?.singerName;
    const greeting = singerName ? `Sairam, ${singerName}` : 'Sairam';
    document.getElementById('dash-greeting').textContent = greeting;
    document.getElementById('dash-date').textContent = now.toLocaleDateString('en-IN', {
      weekday: 'long', day: 'numeric', month: 'long', year: 'numeric'
    });

    // Stats
    const s = this.sessions.stats();
    document.getElementById('stat-sessions').textContent    = s.total;
    document.getElementById('stat-bhajans-sung').textContent = s.totalBhajans;
    document.getElementById('stat-singers').textContent      = s.singers;
    document.getElementById('stat-this-month').textContent   = s.thisMonth;

    // Stat cards → navigate to respective views
    document.getElementById('stat-sessions-card')?.addEventListener('click', () => { location.hash = '#history'; }, { once: true });
    document.getElementById('stat-bhajans-card')?.addEventListener('click', () => { location.hash = '#sung'; }, { once: true });
    document.getElementById('stat-singers-card')?.addEventListener('click', () => { location.hash = '#singers'; }, { once: true });

    this._updateLiveRibbon();

    // Period tabs — must bind before chart so fromDate is ready
    document.querySelectorAll('#dash-period-tabs .period-tab').forEach(btn => {
      btn.classList.toggle('active', btn.dataset.period === this._dashPeriod);
      btn.onclick = () => { this._dashPeriod = btn.dataset.period; this._renderDashboard(); };
    });

    const fromDate = this._periodFromDate(this._dashPeriod);

    // Activity chart — weekly for 3M/6M, monthly for 1Y/All Time
    const isMonthly = this._dashPeriod === 'all' || this._dashPeriod === '1y';
    const activity = isMonthly
      ? this.sessions.activityByMonth(12)
      : this.sessions.activityByWeek(this._dashPeriod === '6m' ? 26 : 13);
    const maxCount = Math.max(...activity.map(w => w.count), 1);
    const barsEl = document.getElementById('dash-activity-bars');
    barsEl.innerHTML = `<div class="activity-chart-wrap">
      <div class="activity-bars">
        ${activity.map(w => `<div class="activity-bar-col">
          <div class="activity-bar ${w.count > 0 ? 'has-data' : ''}"
            style="height:${Math.max(4, (w.count / maxCount) * 56)}px"
            title="${isMonthly ? w.label : 'Week of ' + w.label}: ${w.count} bhajan${w.count !== 1 ? 's' : ''}"></div>
        </div>`).join('')}
      </div>
      <div class="activity-bar-labels">
        ${activity.map((w, i) => {
          const showLabel = isMonthly || i === 0 || activity[i - 1].month !== w.month;
          return `<div class="activity-bar-label-col">${showLabel ? w.month : ''}</div>`;
        }).join('')}
      </div>
    </div>`;

    // Top bhajans (time-filtered)
    const top = this.sessions.topBhajansFrom(5, fromDate);
    const maxBhajan = top[0]?.count || 1;
    document.getElementById('dash-top-bhajans').innerHTML = top.length
      ? `<ul class="rank-list">${top.map((b, i) => `
          <li class="rank-item">
            <span class="rank-num">${i + 1}</span>
            <span class="rank-name" title="${escHtml(b.title)}">${escHtml(b.title)}</span>
            <div class="rank-bar-wrap"><div class="rank-bar" style="width:${(b.count / maxBhajan) * 100}%"></div></div>
            <span class="rank-count">${b.count}×</span>
          </li>`).join('')}</ul>`
      : '<p class="text-muted text-small">No data for this period</p>';

    // Top singers (time-filtered, merge aliases into canonical names)
    const singers = this._canonSingers(this.sessions.topSingersFrom(20, fromDate)).slice(0, 5);
    const maxSinger = singers[0]?.count || 1;
    document.getElementById('dash-top-singers').innerHTML = singers.length
      ? `<ul class="rank-list">${singers.map((s, i) => `
          <li class="rank-item">
            <span class="rank-num">${i + 1}</span>
            <a href="#singer/${encodeURIComponent(s.name)}" class="rank-name">${escHtml(s.name)}</a>
            <div class="rank-bar-wrap"><div class="rank-bar" style="width:${(s.count / maxSinger) * 100}%"></div></div>
            <span class="rank-count">${s.count}</span>
          </li>`).join('')}</ul>`
      : '<p class="text-muted text-small">No data for this period</p>';

    // Deity distribution
    const deities = this.sessions.deityDistribution();
    const maxDeity = deities[0]?.count || 1;
    document.getElementById('dash-deities').innerHTML = deities.length
      ? `<ul class="rank-list">${deities.map((d) => `
          <li class="rank-item">
            <span class="rank-name deity-label deity-${this._deitySlug(d.name)}">${escHtml(d.name)}</span>
            <div class="rank-bar-wrap"><div class="rank-bar deity-bar-accent deity-fill-${this._deitySlug(d.name)}" style="width:${(d.count / maxDeity) * 100}%"></div></div>
            <span class="rank-count">${d.count}</span>
          </li>`).join('')}</ul>`
      : '<p class="text-muted text-small">No sessions yet</p>';

    // Recent sessions
    const recent = this.sessions.activeAll().slice(0, 4);
    document.getElementById('dash-recent-sessions').innerHTML = recent.length
      ? recent.map(s => this._sessionCardHTML(s)).join('')
      : `<div class="empty-state"><div class="empty-icon">${ICONS.calendarLg}</div><p>No sessions recorded yet. Start one!</p></div>`;

    // Click on session cards (singer links inside handle their own navigation)
    document.querySelectorAll('#dash-recent-sessions .session-card').forEach(el => {
      el.addEventListener('click', e => {
        if (e.target.closest('a')) return;
        location.hash = `#session-detail/${el.dataset.id}`;
      });
    });
  }

  _sessionCardHTML(s) {
    const singers = s.singers || [];
    const bCount = (s.bhajans || []).length;
    const badge = s.status === 'live'
      ? `<span class="session-card-badge badge-live">LIVE</span>`
      : s.isBackdated
      ? `<span class="session-card-badge badge-backdated">Backdated</span>`
      : '';

    const singerLinks = singers.slice(0, 3)
      .map(n => `<a href="#singer/${encodeURIComponent(this._canonName(n))}" class="singer-link">${escHtml(n)}</a>`)
      .join(', ');
    const singerExtra = singers.length > 3 ? ` +${singers.length - 3}` : '';

    // Calendar tile: weekday / day / month, with the year only when it isn't this year
    const d = s.date ? new Date(s.date + 'T00:00:00') : null;
    const valid = d && !isNaN(d);
    const dateTile = valid
      ? `<div class="session-card-cal" aria-hidden="true">
          <span class="scc-dow">${d.toLocaleDateString('en-IN', { weekday: 'short' })}</span>
          <span class="scc-day">${d.getDate()}</span>
          <span class="scc-mon">${d.toLocaleDateString('en-IN', { month: 'short' })}${d.getFullYear() !== new Date().getFullYear() ? ` ’${String(d.getFullYear()).slice(2)}` : ''}</span>
        </div>`
      : '';

    return `<div class="session-card" data-id="${s.id}">
      ${dateTile}
      <div class="session-card-body">
        <div class="session-card-header">
          <div class="session-card-label">${escHtml(s.label || 'Bhajan Session')}</div>
          ${badge}
        </div>
        <span class="sr-only">${formatDate(s.date)}</span>
        <div class="session-card-meta">
          <span class="session-meta-item">${ICONS.music} ${bCount} bhajan${bCount !== 1 ? 's' : ''}</span>
          ${s.duration ? `<span class="session-meta-item">${ICONS.clock} ${this._formatDuration(s.duration)}</span>` : ''}
        </div>
        ${singerLinks ? `<div class="session-card-singers session-meta-singers">${ICONS.persons}<span>${singerLinks}${singerExtra}</span></div>` : ''}
      </div>
    </div>`;
  }

  _formatDuration(secs) {
    const h = Math.floor(secs / 3600);
    const m = Math.floor((secs % 3600) / 60);
    return h > 0 ? `${h}h ${m}m` : `${m}m`;
  }

  _seriesSlug(name) {
    // Strips all non-alphanumeric chars. Intentionally different from GitHubStore._slugify
    // (which replaces with hyphens) — the two slugs serve different namespaces: this produces
    // Firebase room codes like "thursdaysatsang-2026-08-17"; _slugify produces GitHub file
    // paths like data/series/thursday-satsang.json. Never derive one from the other.
    return (name || '').toLowerCase().replace(/[^a-z0-9]/g, '');
  }

  _sessionRoomCode(series, date) {
    const slug = this._seriesSlug(series);
    return slug ? `${slug}-${date}` : date;
  }

  async _fetchKnownSeries() {
    const series = new Set(this.sessions.knownSeries?.() || []);
    // Include locally-created series that may not yet have any completed sessions
    // or committed data/series.json entries (e.g. a brand-new series with only a draft).
    (this._localSeries || []).forEach(s => series.add(s));
    // Include the active session and any draft so the Join modal and Live Now probe
    // see a brand-new series immediately, before any GitHub sync runs.
    if (this.liveState?.series) series.add(this.liveState.series);
    const draft = this.sessions.getDraft?.();
    if (draft?.series) series.add(draft.series);
    try {
      const res = await fetch('./data/series.json');
      if (res.ok) {
        const defaults = await res.json();
        if (Array.isArray(defaults)) defaults.forEach(s => series.add(s));
      }
    } catch {}
    const result = [...series].sort();
    this._remoteSeries = result; // keep strip in sync with GitHub-sourced series
    return result;
  }

  _populateSeriesSelect(select, series, includeNew) {
    const opts = series.map(s => `<option value="${escHtml(s)}">${escHtml(s)}</option>`).join('');
    const newOpt = includeNew ? '<option value="__new__">— New series —</option>' : '';
    select.innerHTML = opts + newOpt;
    if (series.length) {
      const preferred = this._selectedSeries && series.includes(this._selectedSeries)
        ? this._selectedSeries : series[0];
      select.value = preferred;
    }
  }

  _moveBhajanEntry(entryId, direction, bhajansArray) {
    const idx = bhajansArray.findIndex(e => e.id === entryId);
    if (idx < 0) return bhajansArray;
    const newIdx = direction === 'earlier' ? idx - 1 : idx + 1;
    if (newIdx < 0 || newIdx >= bhajansArray.length) return bhajansArray;
    if (newIdx === 0) {
      const deity = bhajansArray[idx].bhajan_deity || '';
      const isGanesha = deity.split(/[,/]/).map(d => d.trim()).some(d => d.toLowerCase() === 'ganesha');
      if (!isGanesha) {
        // Only block when a Ganesha bhajan is already in the list and must stay first.
        const hasGanesha = bhajansArray.some(e => {
          const d = e.bhajan_deity || '';
          return d.split(/[,/]/).map(x => x.trim()).some(x => x.toLowerCase() === 'ganesha');
        });
        if (hasGanesha) return null;
      }
    }
    const arr = [...bhajansArray];
    [arr[idx], arr[newIdx]] = [arr[newIdx], arr[idx]];
    return arr;
  }

  // Sequencing rules: Ganesha → position 0; others sorted slow→fast; unknown tempo → end.
  // Only called on initial add — manual reorders are not affected.
  _insertWithSequencing(bhajans, newEntry, catalogBhajan) {
    const TEMPO_RANK = { 'Slow': 1, 'Medium Slow': 2, 'Medium, Slow': 2.5, 'Medium': 3, 'Medium Fast': 4, 'Fast': 5 };

    const isGanesha = (entry) => {
      const deity = entry.bhajan_deity || '';
      return deity.split(/[,/]/).map(d => d.trim()).some(d => d.toLowerCase() === 'ganesha');
    };

    if (isGanesha(newEntry)) {
      return [newEntry, ...bhajans];
    }

    const newRank = TEMPO_RANK[catalogBhajan?.tempo] ?? Infinity;
    if (newRank === Infinity) {
      return [...bhajans, newEntry];
    }

    // Find insertion point: after the last entry (Ganesha or non-Ganesha with rank ≤ newRank).
    // Ganesha always stays before all non-Ganesha entries.
    const result = [...bhajans];
    let insertAt = 0;

    for (let i = 0; i < result.length; i++) {
      if (isGanesha(result[i])) {
        insertAt = i + 1; // keep Ganesha before new entry
        continue;
      }
      const b = this.bhajans.getById(result[i].bhajan_id);
      const rank = TEMPO_RANK[b?.tempo] ?? Infinity;
      if (rank <= newRank) insertAt = i + 1;
    }

    result.splice(insertAt, 0, newEntry);
    return result;
  }

  // ─── Browse ───────────────────────────────────────────────────────────────

  _populateFilters() {
    const deityEl    = document.getElementById('filter-deity');
    const langEl     = document.getElementById('filter-language');
    const tempoEl    = document.getElementById('filter-tempo');
    const levelEl    = document.getElementById('filter-level');
    const tempoChips = document.getElementById('fmodal-tempo-chips');
    const levelChips = document.getElementById('fmodal-level-chips');
    const typeEl     = document.getElementById('filter-type');
    const typeChips  = document.getElementById('fmodal-type-chips');

    // Only offer types the catalog actually has
    const present = new Set(this.bhajans.bhajans.map(b => b.type || 'bhajan'));
    Object.entries(SONG_TYPES).filter(([k]) => present.has(k)).forEach(([key, label]) => {
      typeEl?.append(new Option(label, key));
      if (!typeChips) return;
      const btn = document.createElement('button');
      btn.type = 'button'; btn.className = 'fmodal-chip-btn';
      btn.textContent = label; btn.dataset.type = key;
      btn.addEventListener('click', () => {
        typeEl.value = typeEl.value === key ? '' : key;
        this._syncFilterModalUI();
        this._applyBrowseFilters();
      });
      typeChips.append(btn);
    });

    const deities = this.bhajans.uniqueValues('deity');
    const langs   = this.bhajans.uniqueValues('language');
    const tempos  = ['Slow', 'Medium Slow', 'Medium', 'Medium Fast', 'Fast'];
    const levels  = ['Simple', 'Intermediate', 'Advanced'];

    deities.forEach(d => deityEl.append(new Option(d, d)));
    langs.forEach(l => langEl.append(new Option(l, l)));

    tempos.forEach(t => {
      tempoEl.append(new Option(t, t));
      if (tempoChips) {
        const btn = document.createElement('button');
        btn.type = 'button'; btn.className = 'fmodal-chip-btn';
        btn.textContent = t;
        btn.addEventListener('click', () => {
          const val = tempoEl.value === t ? '' : t;
          tempoEl.value = val;
          document.querySelectorAll('#fmodal-tempo-chips .fmodal-chip-btn')
            .forEach(b => b.classList.toggle('active', b.textContent === val));
          this._applyBrowseFilters();
        });
        tempoChips.append(btn);
      }
    });

    levels.forEach(l => {
      levelEl.append(new Option(l, l));
      if (levelChips) {
        const btn = document.createElement('button');
        btn.type = 'button'; btn.className = 'fmodal-chip-btn';
        btn.textContent = l;
        btn.addEventListener('click', () => {
          const val = levelEl.value === l ? '' : l;
          levelEl.value = val;
          document.querySelectorAll('#fmodal-level-chips .fmodal-chip-btn')
            .forEach(b => b.classList.toggle('active', b.textContent === val));
          this._applyBrowseFilters();
        });
        levelChips.append(btn);
      }
    });

    // Media: any number of kinds; a bhajan matches if it has any of them
    const mediaChips = document.getElementById('fmodal-media-chips');
    Object.entries(MEDIA_KINDS).forEach(([kind, { label }]) => {
      const btn = document.createElement('button');
      btn.type = 'button'; btn.className = 'fmodal-chip-btn';
      btn.textContent = label; btn.dataset.kind = kind;
      btn.addEventListener('click', () => this._toggleMediaFilter(kind));
      mediaChips?.append(btn);
    });

    // Video (Watch mode): one source at a time
    const videoEl = document.getElementById('filter-video');
    const videoChips = document.getElementById('fmodal-video-chips');
    Object.entries(VIDEO_SOURCES).forEach(([src, { label }]) => {
      const btn = document.createElement('button');
      btn.type = 'button'; btn.className = 'fmodal-chip-btn';
      btn.textContent = label; btn.dataset.src = src;
      btn.addEventListener('click', () => {
        videoEl.value = videoEl.value === src ? '' : src;
        this._syncFilterModalUI();
        this._applyBrowseFilters();
      });
      videoChips?.append(btn);
    });
  }

  _renderBrowse() {
    this._bhajanCounts = this.sessions.bhajanSungCounts();

    const mySingerName = this._userProfile?.singerName;
    const singers = this._canonSingers(this.sessions.topSingersFrom(200)).map(s => s.name).sort();

    // Keep filter-sung hidden select populated (needed by _sungIdsForFilter for valid .value assignment)
    const sungEl = document.getElementById('filter-sung');
    if (sungEl) {
      const prev = sungEl.value;
      sungEl.innerHTML = `<option value="">All Bhajans</option>
        ${this.auth?.currentUser ? '<option value="favourites">⭐ My Favourites</option>' : ''}
        ${mySingerName ? `<option value="${escHtml(mySingerName)}">⭐ Sung by me</option>` : ''}
        <option value="sung">Sung Bhajans</option>
        ${singers.map(n => `<option value="${escHtml(n)}">${escHtml(n)}</option>`).join('')}`;
      if (this._pendingBrowseFilter) {
        sungEl.value = this._pendingBrowseFilter;
        this._pendingBrowseFilter = null;
      } else if (prev) {
        sungEl.value = prev;
      }
    }

    // Populate by-singer select in the modal (only static option: All Singers)
    const bySingerEl = document.getElementById('filter-by-singer');
    if (bySingerEl) {
      const prevSinger = bySingerEl.value;
      while (bySingerEl.options.length > 1) bySingerEl.remove(1);
      singers.forEach(n => bySingerEl.append(new Option(n, n)));
      if (prevSinger) bySingerEl.value = prevSinger;
    }

    // Rebuild modal toggle row based on current auth / singer state
    const toggleRow = document.getElementById('fmodal-toggle-row');
    if (toggleRow) {
      toggleRow.innerHTML = '';
      if (this.auth?.currentUser) {
        const btn = document.createElement('button');
        btn.type = 'button'; btn.className = 'fmodal-toggle-btn';
        btn.id = 'fmodal-toggle-favs'; btn.innerHTML = `${ICONS.star} My Favourites`;
        btn.addEventListener('click', () => {
          const sEl = document.getElementById('filter-sung');
          if (!sEl) return;
          sEl.value = sEl.value === 'favourites' ? '' : 'favourites';
          const bsEl = document.getElementById('filter-by-singer');
          if (bsEl) bsEl.value = '';
          this._syncFilterModalUI();
          this._applyBrowseFilters();
        });
        toggleRow.append(btn);
      }
      if (mySingerName) {
        const btn = document.createElement('button');
        btn.type = 'button'; btn.className = 'fmodal-toggle-btn';
        btn.id = 'fmodal-toggle-sung'; btn.innerHTML = `${ICONS.star} Sung by Me`;
        btn.addEventListener('click', () => {
          const sEl = document.getElementById('filter-sung');
          if (!sEl) return;
          sEl.value = sEl.value === mySingerName ? '' : mySingerName;
          const bsEl = document.getElementById('filter-by-singer');
          if (bsEl) bsEl.value = '';
          this._syncFilterModalUI();
          this._applyBrowseFilters();
        });
        toggleRow.append(btn);
      }
      {
        const btn = document.createElement('button');
        btn.type = 'button'; btn.className = 'fmodal-toggle-btn';
        btn.id = 'fmodal-toggle-allsung'; btn.innerHTML = `${ICONS.star} All Sung`;
        btn.addEventListener('click', () => {
          const sEl = document.getElementById('filter-sung');
          if (!sEl) return;
          sEl.value = sEl.value === 'sung' ? '' : 'sung';
          const bsEl = document.getElementById('filter-by-singer');
          if (bsEl) bsEl.value = '';
          this._syncFilterModalUI();
          this._applyBrowseFilters();
        });
        toggleRow.append(btn);
      }
      const showSection = document.getElementById('fmodal-section-show');
      if (showSection) showSection.classList.toggle('hidden', !toggleRow.children.length);
    }

    this._syncFilterModalUI();
    this._applyBrowseFilters();
  }

  _applyBrowseFilters() {
    const q        = document.getElementById('browse-search').value;
    const deity    = document.getElementById('filter-deity').value;
    const language = document.getElementById('filter-language').value;
    const tempo    = document.getElementById('filter-tempo').value;
    const level    = document.getElementById('filter-level').value;
    const sung     = document.getElementById('filter-sung')?.value || '';
    const type     = document.getElementById('filter-type')?.value || '';
    const mode     = this._browseMode || 'all';
    // Each mode applies only the media filters its sheet offers: Listen its
    // recording kinds, Watch its video source (every result has a video)
    const media    = this._mediaFilter().filter(k => mode === 'all' || (mode === 'listen' && AUDIO_KINDS.includes(k)));
    const video    = mode === 'watch' ? this._videoFilter() : '';
    this._syncBrowseModeUI();

    if (sung === 'favourites' && !this.auth?.currentUser) {
      this._browseFiltered = [];
      document.getElementById('browse-count-badge').textContent = '0';
      document.getElementById('browse-list').classList.remove('watch-grid');
      if (mode === 'listen') this._renderListenChips([], media);
      this._syncPlayAll();
      document.getElementById('browse-list').innerHTML = `
        <div class="empty-state">
          <div class="empty-icon">${ICONS.heartLg}</div>
          <p>Sign in to see your favourites</p>
          <button class="btn btn-primary btn-sm" id="browse-signin-btn">Sign in with Google</button>
        </div>`;
      document.getElementById('browse-signin-btn')?.addEventListener('click', () => this._handleSignIn());
      return;
    }

    this._browseFiltered = this.bhajans.search(q, { deity, language, tempo, level });
    if (type) this._browseFiltered = this._browseFiltered.filter(b => (b.type || 'bhajan') === type);
    // Listen lists what can be played, Watch what has a video
    if (mode === 'listen') this._browseFiltered = this._browseFiltered.filter(b => this._bhajanTracks(b).length);
    if (mode === 'watch') this._browseFiltered = this._browseFiltered.filter(b => this._hasMedia(b, 'video'));

    if (sung) {
      const sungIds = this._sungIdsForFilter(sung);
      this._browseFiltered = this._browseFiltered.filter(b => sungIds.has(b.id));
      // Sort by sung count (most first) when no text query
      if (!q) {
        const counts = this._bhajanCounts || {};
        this._browseFiltered.sort((a, b) => (counts[b.id] || 0) - (counts[a.id] || 0));
      }
    }

    if (mode === 'listen') this._renderListenChips(this._browseFiltered, media);
    if (mode === 'watch') this._videoCounts = Object.fromEntries(Object.entries(VIDEO_SOURCES).map(([src, { test }]) =>
      [src, this._browseFiltered.filter(b => (b.videos || []).some(test)).length]));
    if (video) this._browseFiltered = this._browseFiltered.filter(b => (b.videos || []).some(VIDEO_SOURCES[video].test));
    if (media.length) this._browseFiltered = this._browseFiltered.filter(b => media.some(k => this._hasMedia(b, k)));

    this._browsePage = 0;
    const count = this._browseFiltered.length;
    this._syncPlayAll();
    document.getElementById('browse-count-badge').textContent = count;

    // Reflect active state on modal selects
    document.getElementById('filter-deity')?.classList.toggle('active', !!deity);
    document.getElementById('filter-language')?.classList.toggle('active', !!language);
    const mySingerName = this._userProfile?.singerName;
    const isSingerToggle = sung === 'favourites' || (mySingerName && sung === mySingerName);
    document.getElementById('filter-by-singer')?.classList.toggle('active', !!(sung && !isSingerToggle));

    // Update done button text with current result count
    const doneBtn = document.getElementById('fmodal-done');
    const noun = BROWSE_NOUNS[mode];
    if (doneBtn) doneBtn.textContent = count ? `Show ${count} ${count === 1 ? noun.one : noun.many}` : `Show ${noun.many}`;
    this._syncFilterSheetMode();

    // Update funnel/✕ button state
    const hasActiveFilter = !!(q || deity || language || tempo || level || sung || media.length || type || video);
    const clearBtn = document.getElementById('btn-clear-filters');
    if (clearBtn) {
      clearBtn.classList.toggle('active', hasActiveFilter);
      clearBtn.title = hasActiveFilter ? 'Filters active' : 'Open filters';
      clearBtn.setAttribute('aria-label', hasActiveFilter ? 'Filters active — open modal' : 'Open filters');
    }

    // Render read-only active filter chips in the strip
    this._renderActiveFilterChips({ q, deity, language, tempo, level, sung, media, type, video });

    this._renderBrowsePage();
  }

  _clearBrowseFilters() {
    document.getElementById('browse-search').value = '';
    ['filter-sung', 'filter-deity', 'filter-language', 'filter-tempo', 'filter-level', 'filter-media', 'filter-video', 'filter-type'].forEach(id => {
      const el = document.getElementById(id);
      if (el) el.value = '';
    });
    const bsEl = document.getElementById('filter-by-singer');
    if (bsEl) bsEl.value = '';
    this._syncFilterModalUI();
    this._applyBrowseFilters();
  }

  _renderActiveFilterChips({ q, deity, language, tempo, level, sung, media, type, video }) {
    const strip = document.getElementById('browse-filter-chips');
    if (!strip) return;
    strip.innerHTML = '';
    const wrap = strip.closest('.filter-bar-wrap');
    const mySingerName = this._userProfile?.singerName;
    const labels = [];
    if (sung === 'favourites') labels.push('⭐ My Favourites');
    else if (mySingerName && sung === mySingerName) labels.push('⭐ Sung by Me');
    else if (sung === 'sung') labels.push('All Sung Bhajans');
    else if (sung) labels.push(sung);
    if (deity) labels.push(deity);
    if (language) labels.push(language);
    if (tempo) labels.push(tempo);
    if (level) labels.push(level);
    if (type) labels.push(SONG_TYPES[type] || type);
    // Listen mode shows its recording kinds as chips of their own
    if (this._browseMode !== 'listen') media.forEach(k => labels.push(MEDIA_KINDS[k].label));
    if (video) labels.push(VIDEO_SOURCES[video].label);
    if (wrap) wrap.classList.toggle('hidden', labels.length === 0);
    if (labels.length === 0) return;
    const clearChip = document.createElement('button');
    clearChip.className = 'filter-clear-chip';
    clearChip.innerHTML = ICONS.xSm;
    clearChip.setAttribute('aria-label', 'Clear all filters');
    clearChip.addEventListener('click', e => { e.stopPropagation(); this._clearBrowseFilters(); });
    strip.append(clearChip);
    labels.forEach(label => {
      const chip = document.createElement('span');
      chip.className = 'filter-active-chip';
      chip.textContent = label;
      strip.append(chip);
    });
  }

  _syncFilterModalUI() {
    const sungVal = document.getElementById('filter-sung')?.value || '';
    const mySingerName = this._userProfile?.singerName;

    const favsBtn = document.getElementById('fmodal-toggle-favs');
    if (favsBtn) favsBtn.classList.toggle('active', sungVal === 'favourites');
    const sungBtn = document.getElementById('fmodal-toggle-sung');
    if (sungBtn) sungBtn.classList.toggle('active', !!(mySingerName && sungVal === mySingerName));
    const allSungBtn = document.getElementById('fmodal-toggle-allsung');
    if (allSungBtn) allSungBtn.classList.toggle('active', sungVal === 'sung');
    const media = this._mediaFilter();
    document.querySelectorAll('#fmodal-media-chips .fmodal-chip-btn')
      .forEach(b => b.classList.toggle('active', media.includes(b.dataset.kind)));

    const isSingerToggle = sungVal === 'favourites' || sungVal === 'sung' || (mySingerName && sungVal === mySingerName);
    const bySingerEl = document.getElementById('filter-by-singer');
    if (bySingerEl) {
      bySingerEl.value = isSingerToggle ? '' : sungVal;
      bySingerEl.classList.toggle('active', !isSingerToggle && !!sungVal);
    }

    const tempo = document.getElementById('filter-tempo')?.value || '';
    document.querySelectorAll('#fmodal-tempo-chips .fmodal-chip-btn')
      .forEach(b => b.classList.toggle('active', b.textContent === tempo));

    const level = document.getElementById('filter-level')?.value || '';
    document.querySelectorAll('#fmodal-level-chips .fmodal-chip-btn')
      .forEach(b => b.classList.toggle('active', b.textContent === level));

    const type = document.getElementById('filter-type')?.value || '';
    document.querySelectorAll('#fmodal-type-chips .fmodal-chip-btn')
      .forEach(b => b.classList.toggle('active', b.dataset.type === type));

    const video = this._videoFilter();
    document.querySelectorAll('#fmodal-video-chips .fmodal-chip-btn')
      .forEach(b => b.classList.toggle('active', b.dataset.src === video));
  }

  // Fit the filter sheet to the Browse mode: All filters by any media, Listen by
  // recording kind (with how many results have each, as on its chips), Watch by
  // whether the video is the bhajan's own or a chapter of a compilation
  _syncFilterSheetMode() {
    const mode = this._browseMode || 'all';
    const title = document.getElementById('mfilter-title');
    if (title) title.textContent = BROWSE_NOUNS[mode].title;
    document.getElementById('fmodal-section-media')?.classList.toggle('hidden', mode === 'watch');
    document.getElementById('fmodal-section-video')?.classList.toggle('hidden', mode !== 'watch');
    const label = document.getElementById('fmodal-media-label');
    if (label) label.textContent = mode === 'listen' ? 'Recording' : 'Media';
    const media = this._mediaFilter();
    const counts = this._listenCounts || {};
    document.querySelectorAll('#fmodal-media-chips .fmodal-chip-btn').forEach(b => {
      const k = b.dataset.kind;
      const listen = mode === 'listen';
      b.classList.toggle('hidden', listen && (k === 'video' || (!counts[k] && !media.includes(k))));
      b.textContent = MEDIA_KINDS[k].label;
      if (listen && k !== 'video') b.insertAdjacentHTML('beforeend', ` <span class="fmodal-chip-count">${counts[k] || 0}</span>`);
    });
    const vCounts = this._videoCounts || {};
    document.querySelectorAll('#fmodal-video-chips .fmodal-chip-btn').forEach(b => {
      b.textContent = VIDEO_SOURCES[b.dataset.src].label;
      b.insertAdjacentHTML('beforeend', ` <span class="fmodal-chip-count">${vCounts[b.dataset.src] || 0}</span>`);
    });
  }

  _openFilterModal() {
    this._syncFilterModalUI();
    this._openModal('modal-filters');
  }

  _closeFilterModal() {
    this._closeModal('modal-filters');
  }

  _sungIdsForFilter(value) {
    if (value === 'favourites') {
      return this.favourites.allIds;
    }
    const ids = new Set();
    if (value === 'sung') {
      for (const s of this.sessions.activeAll())
        for (const e of (s.bhajans || []))
          if (e.bhajan_id) ids.add(e.bhajan_id);
    } else {
      // Specific canonical singer — include all alias names
      const aliases = Object.entries(this._singerAliases)
        .filter(([, canon]) => canon === value)
        .map(([alias]) => alias);
      const allNames = new Set([value, ...aliases]);
      for (const s of this.sessions.activeAll())
        for (const e of (s.bhajans || []))
          if ((e.singers || (e.singer ? [e.singer] : [])).some(n => allNames.has(n)))
            if (e.bhajan_id) ids.add(e.bhajan_id);
    }
    return ids;
  }

  _renderBrowsePage(scrollToList = false) {
    const PAGE = BROWSE_PAGE;
    const results = this._browseFiltered;
    const totalPages = Math.max(1, Math.ceil(results.length / PAGE));
    const page  = Math.min(this._browsePage, totalPages - 1);
    const start = page * PAGE;
    const end   = Math.min(start + PAGE, results.length);

    this._renderBrowseList(results.slice(start, end));

    if (results.length > PAGE) {
      document.getElementById('browse-list').insertAdjacentHTML('beforeend', `
        <div class="browse-pagination">
          <button class="btn browse-pg-btn" id="browse-pg-prev" ${page === 0 ? 'disabled' : ''}>&#8249; Prev</button>
          <span class="browse-pg-info">${start + 1}–${end} of ${results.length}</span>
          <button class="btn browse-pg-btn" id="browse-pg-next" ${page >= totalPages - 1 ? 'disabled' : ''}>Next &#8250;</button>
        </div>`);

      document.getElementById('browse-pg-prev')?.addEventListener('click', () => {
        this._browsePage = Math.max(0, page - 1);
        this._renderBrowsePage(true);
      });
      document.getElementById('browse-pg-next')?.addEventListener('click', () => {
        this._browsePage = Math.min(totalPages - 1, page + 1);
        this._renderBrowsePage(true);
      });
    }

    if (scrollToList) {
      document.getElementById('browse-list').scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  }

  _renderBrowseList(bhajans) {
    const el = document.getElementById('browse-list');
    const mode = this._browseMode || 'all';
    el.classList.toggle('watch-grid', mode === 'watch' && bhajans.length > 0);
    // The Watch player (and its <iframe>) stays through a re-render that still
    // lists its bhajan, and when autoplay turns the page
    const keep = mode === 'watch' && (this._watchKeep || bhajans.some(b => b.id === this._watch?.id));
    const stage = keep ? this._watch?.stage : null;
    if (!stage) this._closeWatch();
    if (!bhajans.length) {
      const empty = { all: 'No bhajans match your search', listen: 'No recordings match your search', watch: 'No videos match your search' };
      el.innerHTML = `<div class="empty-state"><div class="empty-icon">${ICONS.searchLg}</div><p>${empty[mode]}</p></div>`;
      return;
    }
    const allIds = (this._browseFiltered || bhajans).map(b => b.id);
    const itemHTML = { all: b => this._bhajanItemHTML(b), listen: b => this._listenItemHTML(b), watch: (b, i) => this._watchCardHTML(b, i) }[mode];
    const html = bhajans.map(itemHTML).join('');
    if (stage) {
      [...el.children].forEach(c => { if (c !== stage) c.remove(); });
      el.insertAdjacentHTML('afterbegin', html);
    } else {
      el.innerHTML = html;
    }
    el.querySelectorAll('[data-id]').forEach(item => {
      if (item.classList.contains('listen-play')) return;
      const idx = allIds.indexOf(item.dataset.id);
      item.addEventListener('click', () => mode === 'watch'
        ? this._openWatch(item.dataset.id)
        : this._openBhajanModal(item.dataset.id, { bhajans: allIds, index: idx }));
    });
    el.querySelectorAll('.listen-add').forEach(btn => btn.addEventListener('click', e => {
      e.stopPropagation();
      this._togglePlaylist(btn.dataset.add);
    }));
    el.querySelectorAll('.listen-play').forEach(btn => btn.addEventListener('click', e => {
      e.stopPropagation();
      const mini = this._mini;
      if (mini?.queue[mini.index] === btn.dataset.id) mini.audio.paused ? mini.audio.play().catch(() => {}) : mini.audio.pause();
      else this._playBrowseQueue(allIds.indexOf(btn.dataset.id));
    }));
    if (stage) this._placeWatch();
    this._syncListenRows();
  }

  // ─── Browse modes: All / Listen / Watch ───────────────────────────────────
  // One catalog, three lenses: Listen lists what can be played (row ▶ plays it in
  // the mini-player, queued with the rest of the results), Watch shows video
  // thumbnails. The mode lives in the hash (#browse/listen), and the Browse nav
  // links follow it so the tab returns to the mode last used.

  _setBrowseMode(mode) {
    if (!BROWSE_MODES.includes(mode) || mode === this._browseMode) return;
    this._browseMode = mode;
    // Switching lenses isn't a navigation step, so Back still leaves Browse
    history.replaceState(null, '', mode === 'all' ? '#browse' : `#browse/${mode}`);
    this._applyBrowseFilters();
  }

  _syncBrowseModeUI() {
    const mode = this._browseMode || 'all';
    document.querySelectorAll('.browse-mode-btn').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.mode === mode)));
    document.getElementById('browse-listen-bar')?.classList.toggle('hidden', mode !== 'listen');
    const search = document.getElementById('browse-search');
    if (search) search.placeholder = BROWSE_NOUNS[mode].search;
    document.querySelectorAll('a[data-view="browse"]').forEach(a => {
      a.setAttribute('href', mode === 'all' ? '#browse' : `#browse/${mode}`);
    });
  }

  _syncPlayAll() {
    const btn = document.getElementById('browse-play-all');
    if (btn) btn.disabled = !this._browseFiltered?.length;
  }

  // Selected media kinds, kept comma-separated in the modal's hidden #filter-media
  _mediaFilter() {
    const v = document.getElementById('filter-media')?.value || '';
    return v.split(',').filter(k => MEDIA_KINDS[k]);
  }

  _videoFilter() {
    const v = document.getElementById('filter-video')?.value || '';
    return VIDEO_SOURCES[v] ? v : '';
  }

  _toggleMediaFilter(kind) {
    const el = document.getElementById('filter-media');
    if (!el) return;
    const media = this._mediaFilter();
    el.value = (media.includes(kind) ? media.filter(k => k !== kind) : [...media, kind]).join(',');
    this._syncFilterModalUI();
    this._applyBrowseFilters();
  }

  // Listen mode's kind chips, each with how many of the current results have it
  _renderListenChips(results, media) {
    const el = document.getElementById('browse-listen-chips');
    if (!el) return;
    const counts = Object.fromEntries(AUDIO_KINDS.map(k => [k, results.filter(b => this._hasMedia(b, k)).length]));
    this._listenCounts = counts;
    el.innerHTML = AUDIO_KINDS.filter(k => counts[k] || media.includes(k)).map(k => `
      <button type="button" class="listen-chip${k === 'golden' ? ' listen-chip-golden' : ''}" data-kind="${k}"
              aria-pressed="${media.includes(k)}">${escHtml(MEDIA_KINDS[k].label)}<span class="listen-chip-count">${counts[k]}</span></button>`).join('');
    el.querySelectorAll('.listen-chip').forEach(btn =>
      btn.addEventListener('click', () => this._toggleMediaFilter(btn.dataset.kind)));
  }

  // A bhajan's recordings; older/hand-added entries only have audio_url
  _bhajanTracks(b) {
    return b.audio_tracks?.length ? b.audio_tracks
      : b.audio_url ? [{ type: 'main', label: '', url: b.audio_url }] : [];
  }

  _hasMedia(b, kind) {
    if (kind === 'video') return (b.videos || []).length > 0;
    const types = MEDIA_KINDS[kind]?.types || [];
    return this._bhajanTracks(b).some(t => types.includes(t.type));
  }

  // The track Listen plays for a bhajan: the first of `kinds` it has (in
  // MEDIA_KINDS order), or of every audio kind when none are picked
  _pickTrack(b, kinds = []) {
    const tracks = this._bhajanTracks(b);
    const order = AUDIO_KINDS.filter(k => !kinds.length || kinds.includes(k));
    for (const kind of order) {
      for (const type of MEDIA_KINDS[kind].types) {
        const track = tracks.find(t => t.type === type);
        if (track) return { kind, track };
      }
    }
    return null;
  }

  // Small icons on All-mode rows: recordings, Swami's Voice, karaoke, video
  _mediaIconsHTML(b) {
    const icons = [
      this._bhajanTracks(b).length && [ICONS.headphones, 'Recordings'],
      this._hasMedia(b, 'golden') && [ICONS.star, "Swami's Voice", 'bhajan-media-golden'],
      this._hasMedia(b, 'karaoke') && [ICONS.mic, 'Karaoke'],
      this._hasMedia(b, 'video') && [ICONS.video, 'Video'],
    ].filter(Boolean);
    if (!icons.length) return '';
    return `<span class="bhajan-media" role="img" aria-label="Has ${icons.map(i => i[1]).join(', ')}">
      ${icons.map(([icon, title, cls]) => `<span class="bhajan-media-icon ${cls || ''}" title="${escHtml(title)}">${icon}</span>`).join('')}
    </span>`;
  }

  _listenItemHTML(b) {
    const firstDeity = b.deity ? b.deity.split(/[,/]/)[0].trim() : '';
    const kinds = AUDIO_KINDS.filter(k => this._hasMedia(b, k));
    return `<div class="bhajan-item listen-item" data-id="${b.id}">
      <button type="button" class="listen-play" data-id="${b.id}" aria-label="Play ${escHtml(b.title)}">
        <span class="listen-icon-play">${ICONS.play}</span><span class="listen-icon-pause">${ICONS.pause}</span>
      </button>
      <div class="listen-body">
        <div class="bhajan-item-header">
          <div class="bhajan-item-title">${escHtml(b.title)}</div>
          ${b.deity ? `<span class="deity-pill deity-${this._deitySlug(firstDeity)}" style="flex-shrink:0">${escHtml(b.deity)}</span>` : ''}
        </div>
        <div class="listen-kinds">${kinds.map(k => `<span class="listen-kind${k === 'golden' ? ' listen-kind-golden' : ''}">${escHtml(MEDIA_KINDS[k].label)}</span>`).join('')}</div>
      </div>
      <button type="button" class="listen-add" data-add="${b.id}" aria-pressed="false" aria-label="Add ${escHtml(b.title)} to playlist">
        <span class="listen-icon-add">${ICONS.plus}</span><span class="listen-icon-added">${ICONS.check}</span>
      </button>
    </div>`;
  }

  _watchCardHTML(b, i) {
    const videos = this._videosOf(b);
    const firstDeity = b.deity ? b.deity.split(/[,/]/)[0].trim() : '';
    // `order` places the Watch player among the cards without moving it in the DOM
    return `<button type="button" class="watch-card" data-id="${b.id}" style="order:${i * 2}" aria-label="Watch ${escHtml(b.title)}">
      <span class="watch-thumb">
        ${videos[0] ? `<img src="https://i.ytimg.com/vi/${videos[0].id}/mqdefault.jpg" alt="" loading="lazy">` : ''}
        <span class="watch-play">${ICONS.play}</span>
        ${videos.length > 1 ? `<span class="watch-count">${videos.length} videos</span>` : ''}
      </span>
      <span class="watch-title">${escHtml(b.title)}</span>
      ${b.deity ? `<span class="deity-pill deity-${this._deitySlug(firstDeity)}">${escHtml(firstDeity)}</span>` : ''}
    </button>`;
  }

  // ─── Watch: inline player ─────────────────────────────────────────────────
  // A tapped Watch card turns into a player in its place: a full-width row of
  // the grid, with the bhajan's other videos as chips, Lyrics (the detail sheet,
  // carrying on from the same moment) and an Autoplay switch that plays through
  // the results after a short "Up next" countdown. One <iframe> serves the whole
  // run: CSS `order` moves it from card to card (moving it in the DOM would
  // reload it), and the next video is loaded into it over the embed's
  // postMessage API, so autoplay needs no new tap (iOS only lets a tapped player
  // start). The page follows the player the same way — no YouTube script.

  _openWatch(id, vIdx = 0) {
    const b = this.bhajans.getById(id);
    const videos = this._videosOf(b);
    if (!videos.length) return;
    let w = this._watch;
    if (!w) {
      const stage = document.createElement('div');
      stage.className = 'watch-stage';
      stage.setAttribute('role', 'region');
      stage.innerHTML = `
        <div class="watch-stage-frame">
          <iframe allow="autoplay; encrypted-media; picture-in-picture; fullscreen" allowfullscreen
            referrerpolicy="strict-origin-when-cross-origin"></iframe>
          <div class="watch-next" role="status" hidden></div>
        </div>
        <div class="watch-stage-info"></div>`;
      document.getElementById('browse-list').appendChild(stage);
      w = this._watch = { stage, frame: stage.querySelector('iframe'), ready: false };
      w.frame.addEventListener('load', () => {
        w.ready = false;
        this._watchSend({ event: 'listening' });
        ['onStateChange', 'onError'].forEach(ev => this._watchCmd('addEventListener', [ev]));
      });
      stage.addEventListener('click', e => this._onWatchClick(e));
      stage.addEventListener('keydown', e => { if (e.key === 'Escape') this._closeWatch(true); });
    }
    const moved = w.id !== id;
    const v = videos[vIdx];
    this._watchCancelNext();
    Object.assign(w, { id, vIdx, started: false, time: v.start ?? 0 });
    // One thing at a time: recordings stop while a video plays
    document.querySelectorAll('audio').forEach(a => a.pause());
    if (w.ready) {
      this._watchCmd('loadVideoById', [{ videoId: v.id, startSeconds: Math.floor(v.start ?? 0),
        ...(v.end ? { endSeconds: Math.ceil(v.end) } : {}) }]);
    } else {
      w.frame.src = this._videoEmbedSrc(v, { api: true });
    }
    w.frame.title = v.title;
    w.stage.setAttribute('aria-label', `Playing: ${b.title}`);
    this._renderWatchInfo(b, videos);
    this._placeWatch();
    if (moved) {
      const smooth = !matchMedia('(prefers-reduced-motion: reduce)').matches;
      w.stage.scrollIntoView({ behavior: smooth ? 'smooth' : 'auto', block: 'start' });
    }
  }

  // In the playing bhajan's card's place
  _placeWatch() {
    const w = this._watch;
    document.querySelectorAll('#browse-list .watch-card').forEach(c => {
      const open = c.dataset.id === w.id;
      c.classList.toggle('is-open', open);
      if (open) w.stage.style.order = parseInt(c.style.order, 10) + 1;
    });
  }

  _renderWatchInfo(b, videos) {
    const w = this._watch;
    const firstDeity = b.deity ? b.deity.split(/[,/]/)[0].trim() : '';
    w.stage.querySelector('.watch-stage-info').innerHTML = `
      <div class="watch-stage-head">
        <div class="watch-stage-titles">
          <span class="watch-stage-title">${escHtml(b.title)}</span>
          ${firstDeity ? `<span class="deity-pill deity-${this._deitySlug(firstDeity)}">${escHtml(firstDeity)}</span>` : ''}
        </div>
        <button type="button" class="watch-stage-close" data-act="close" aria-label="Close video">${ICONS.x}</button>
      </div>
      ${videos.length > 1 ? `
        <div class="watch-chips" role="group" aria-label="Videos">
          ${videos.map((v, i) => `<button type="button" class="watch-chip" data-video="${i}" aria-pressed="${i === w.vIdx}"
            title="${escHtml(this._videoLabel(v))}">${escHtml(this._videoShortLabel(v))}</button>`).join('')}
        </div>` : `<div class="watch-stage-video" title="${escHtml(this._videoLabel(videos[0]))}">${escHtml(this._videoShortLabel(videos[0]))}</div>`}
      <div class="watch-stage-actions">
        <button type="button" class="btn btn-sm watch-lyrics" data-act="lyrics">Lyrics &amp; details</button>
        <button type="button" class="watch-autoplay" data-act="autoplay" role="switch" aria-checked="${this._watchAutoplay()}">
          <span class="watch-switch" aria-hidden="true"></span>Autoplay
        </button>
      </div>`;
  }

  _onWatchClick(e) {
    const btn = e.target.closest('button');
    const w = this._watch;
    if (!btn || !w) return;
    if (btn.dataset.video != null) {
      if (+btn.dataset.video !== w.vIdx) this._openWatch(w.id, +btn.dataset.video);
      return;
    }
    switch (btn.dataset.act) {
      case 'close':       this._closeWatch(true); break;
      case 'lyrics':      this._watchToSheet(); break;
      case 'next-play':   this._watchNext(); break;
      case 'next-cancel': this._watchCancelNext(); break;
      case 'autoplay': {
        const on = !this._watchAutoplay();
        localStorage.setItem('mm-watch-autoplay', on ? '1' : '0');
        btn.setAttribute('aria-checked', String(on));
        // An "Up next" on screen starts (or stops) counting down
        if (!w.stage.querySelector('.watch-next').hidden) this._watchShowNext();
        break;
      }
    }
  }

  _watchAutoplay() {
    return localStorage.getItem('mm-watch-autoplay') !== '0';
  }

  _watchSend(msg) {
    this._watch?.frame.contentWindow?.postMessage(JSON.stringify({ ...msg, id: 1, channel: 'widget' }),
      'https://www.youtube-nocookie.com');
  }

  _watchCmd(func, args = []) {
    this._watchSend({ event: 'command', func, args });
  }

  // The embed's events: onReady, onStateChange (1 playing, 0 ended), onError,
  // and infoDelivery with the current time
  _onWatchMessage(e) {
    const w = this._watch;
    if (!w || e.source !== w.frame.contentWindow) return;
    let d;
    try { d = JSON.parse(e.data); } catch { return; }
    if (d.event === 'onReady') {
      w.ready = true;
    } else if (d.event === 'infoDelivery' && typeof d.info?.currentTime === 'number') {
      w.time = d.info.currentTime;
    } else if (d.event === 'onStateChange' && d.info === 1) {
      w.started = true;
      this._watchCancelNext();
      document.querySelectorAll('audio').forEach(a => a.pause());
    } else if (d.event === 'onStateChange' && d.info === 0 && w.started) {
      // (a video being loaded passes through "ended" before it plays: not counted)
      w.started = false;
      this._watchShowNext();
    } else if (d.event === 'onError') {
      this._toast("This video can't be played here", 'warn');
      if (this._watchAutoplay()) this._watchShowNext();
    }
  }

  _watchNextId() {
    const ids = (this._browseFiltered || []).map(b => b.id);
    const i = ids.indexOf(this._watch?.id);
    return i >= 0 ? ids[i + 1] ?? null : null;
  }

  // "Up next" over the ended video: with Autoplay on it counts down and plays
  // the next result; off, it waits for Play now. Nothing after the last one.
  _watchShowNext() {
    const w = this._watch;
    this._watchCancelNext();
    const nb = this.bhajans.getById(this._watchNextId());
    const nv = this._videosOf(nb)[0];
    if (!w || !nv) return;
    const auto = this._watchAutoplay();
    const box = w.stage.querySelector('.watch-next');
    box.innerHTML = `
      <img class="watch-next-thumb" src="https://i.ytimg.com/vi/${nv.id}/mqdefault.jpg" alt="">
      <div class="watch-next-text">
        <span class="watch-next-eyebrow">${auto ? 'Up next in <span class="watch-next-count">5</span>' : 'Up next'}</span>
        <span class="watch-next-title">${escHtml(nb.title)}</span>
        <div class="watch-next-actions">
          <button type="button" class="btn btn-sm watch-next-cancel" data-act="next-cancel">Cancel</button>
          <button type="button" class="btn btn-sm btn-primary watch-next-play" data-act="next-play">${ICONS.play}Play now</button>
        </div>
      </div>
      ${auto ? '<span class="watch-next-bar"></span>' : ''}`;
    box.hidden = false;
    if (!auto) return;
    let n = 5;
    const count = box.querySelector('.watch-next-count');
    w.timer = setInterval(() => {
      if (--n <= 0) this._watchNext();
      else count.textContent = n;
    }, 1000);
  }

  _watchCancelNext() {
    const w = this._watch;
    if (!w) return;
    clearInterval(w.timer);
    const box = w.stage.querySelector('.watch-next');
    box.hidden = true;
    box.innerHTML = '';
  }

  // Play the next result, turning the page under the player if it's on the next one
  _watchNext() {
    const nextId = this._watchNextId();
    if (!nextId) return this._watchCancelNext();
    const page = Math.floor(this._browseFiltered.findIndex(b => b.id === nextId) / BROWSE_PAGE);
    if (page !== this._browsePage) {
      this._browsePage = page;
      this._watchKeep = true;
      this._renderBrowsePage();
      this._watchKeep = false;
    }
    this._openWatch(nextId);
  }

  // Lyrics & details: the detail sheet takes the video over from where it had got to
  _watchToSheet() {
    const { id, vIdx, time, started } = this._watch;
    const ids = (this._browseFiltered || []).map(b => b.id);
    this._closeWatch();
    this._openBhajanModal(id, { bhajans: ids, index: ids.indexOf(id) },
      { playVideo: { index: vIdx, at: started ? time : undefined } });
  }

  _closeWatch(refocus = false) {
    const w = this._watch;
    if (!w) return;
    clearInterval(w.timer);
    this._watch = null;
    w.stage.remove();
    const cards = document.querySelectorAll('#browse-list .watch-card.is-open');
    cards.forEach(c => c.classList.remove('is-open'));
    if (refocus) cards[0]?.focus({ preventScroll: true });
  }

  // ─── Mini-player ──────────────────────────────────────────────────────────
  // Listen mode's player, docked above the bottom nav so playback carries on
  // while browsing or moving around the app. It plays a queue (the results it
  // was started from), using the Listen chips' kinds to pick each bhajan's
  // track, and moves on when a track ends.

  _initMiniPlayer() {
    const el = document.getElementById('mini-player');
    if (!el) return;
    const audio = el.querySelector('audio');
    this._mini = { el, audio, queue: [], index: 0, kinds: [], errors: 0 };
    const playBtn = document.getElementById('mini-play');
    const bar = el.querySelector('.mini-progress-bar');

    playBtn.addEventListener('click', () => audio.paused ? audio.play().catch(() => {}) : audio.pause());
    document.getElementById('mini-prev').addEventListener('click', () => this._miniStep(-1));
    document.getElementById('mini-next').addEventListener('click', () => this._miniStep(1));
    document.getElementById('mini-close').addEventListener('click', () => this._closeMiniPlayer());
    document.getElementById('mini-info').addEventListener('click', () => {
      const id = this._mini.queue[this._mini.index];
      if (id) this._openBhajanModal(id);
    });

    const sync = () => {
      el.classList.toggle('is-playing', !audio.paused);
      playBtn.setAttribute('aria-label', audio.paused ? 'Play' : 'Pause');
      this._syncListenRows();
    };
    audio.addEventListener('play', () => { sync(); this._miniMediaSession(); });
    audio.addEventListener('pause', () => { sync(); el.classList.remove('is-loading'); });
    audio.addEventListener('waiting', () => el.classList.add('is-loading'));
    audio.addEventListener('playing', () => { el.classList.remove('is-loading'); this._mini.errors = 0; });
    // Seek bar: the progress line, with a taller invisible strip over it to tap
    // or drag (pointer events, as iOS doesn't jump a range input to a tap) and
    // arrow keys for 5 s steps. While seeking, the time shows in place of the subtitle.
    const seek = document.getElementById('mini-seek');
    const time = el.querySelector('.mini-time');
    const fmt = t => `${Math.floor(t / 60)}:${String(Math.floor(t % 60)).padStart(2, '0')}`;
    const duration = () => (isFinite(audio.duration) && audio.duration > 0 ? audio.duration : 0);
    let seeking = false;
    const showTime = t => {
      const d = duration();
      bar.style.width = `${d ? Math.min(100, (t / d) * 100) : 0}%`;
      time.textContent = d ? `${fmt(t)} / ${fmt(d)}` : '';
      seek.setAttribute('aria-valuemax', String(Math.floor(d)));
      seek.setAttribute('aria-valuenow', String(Math.floor(t)));
      seek.setAttribute('aria-valuetext', d ? `${fmt(t)} of ${fmt(d)}` : 'Loading');
      seek.setAttribute('aria-disabled', String(!d));
    };
    const timeAt = e => {
      const r = seek.getBoundingClientRect();
      return Math.min(1, Math.max(0, (e.clientX - r.left) / r.width)) * duration();
    };
    const stopSeeking = () => { seeking = false; el.classList.remove('is-seeking'); };
    seek.addEventListener('pointerdown', e => {
      if (!duration()) return;
      seeking = true;
      el.classList.add('is-seeking');
      seek.setPointerCapture(e.pointerId);
      showTime(timeAt(e));
    });
    seek.addEventListener('pointermove', e => { if (seeking) showTime(timeAt(e)); });
    seek.addEventListener('pointerup', e => {
      if (!seeking) return;
      stopSeeking();
      audio.currentTime = timeAt(e);
      showTime(audio.currentTime);
    });
    seek.addEventListener('pointercancel', () => { stopSeeking(); showTime(audio.currentTime); });
    seek.addEventListener('keydown', e => {
      const d = duration();
      const steps = { ArrowLeft: -5, ArrowDown: -5, ArrowRight: 5, ArrowUp: 5, PageDown: -30, PageUp: 30 };
      const t = e.key in steps ? audio.currentTime + steps[e.key] : e.key === 'Home' ? 0 : e.key === 'End' ? d : null;
      if (!d || t === null) return;
      e.preventDefault();
      audio.currentTime = Math.min(d, Math.max(0, t));
      showTime(audio.currentTime);
    });
    audio.addEventListener('timeupdate', () => { if (!seeking) showTime(audio.currentTime); });
    audio.addEventListener('durationchange', () => { if (!seeking) showTime(audio.currentTime); });
    audio.addEventListener('ended', () => this._miniStep(1));
    audio.addEventListener('error', () => {
      if (!audio.getAttribute('src')) return; // _closeMiniPlayer() clears src
      el.classList.remove('is-loading');
      // A few failures in a row is the connection, not the recordings: stop there
      if (++this._mini.errors >= 3) {
        this._toast("Recordings aren't loading — check your connection", 'error');
        return;
      }
      this._toast("Couldn't load this recording — skipping");
      this._miniStep(1);
    });

    // One thing plays at a time, app-wide: whichever player starts pauses the
    // others, and the mini-player sends a playing bhajan video back to its thumbnail
    document.addEventListener('play', e => {
      document.querySelectorAll('audio').forEach(a => { if (a !== e.target) a.pause(); });
      this._closeWatch();
      if (e.target === audio) {
        document.querySelectorAll('#modal-bhajan .bd-video').forEach(v => { if (v.querySelector('iframe')) v._reset?.(); });
      } else if ('mediaSession' in navigator) {
        // The detail player has no queue, so the lock-screen skip buttons go
        ['nexttrack', 'previoustrack'].forEach(a => { try { navigator.mediaSession.setActionHandler(a, null); } catch {} });
      }
    }, true);
  }

  _playBrowseQueue(index) {
    this._playQueue((this._browseFiltered || []).map(b => b.id), index);
  }

  // Play `queue` (bhajan ids) from `index`, picking tracks by the Listen kinds.
  // `fromPlaylist` keeps the queue following edits to the playlist.
  _playQueue(queue, index, fromPlaylist = false) {
    if (!this._mini || !queue.length) return;
    const kinds = this._mediaFilter().filter(k => AUDIO_KINDS.includes(k));
    Object.assign(this._mini, { queue: [...queue], kinds, errors: 0, fromPlaylist });
    this._miniLoad(Math.max(0, index));
  }

  // ─── Playlist ─────────────────────────────────────────────────────────────
  // One queue built from Listen rows (+). Signed out, it's temporary: kept in
  // sessionStorage, so it lasts while the app is open. Signed in, it's saved to
  // the account (PlaylistStore) and follows the user across devices; a
  // temporary playlist built before signing in is added onto the saved one.
  // The sheet reorders, removes and plays; edits carry into the mini-player
  // when it's playing the playlist.

  _initPlaylist() {
    document.getElementById('browse-playlist-btn')?.addEventListener('click', () => this._openPlaylist());
    document.getElementById('playlist-close')?.addEventListener('click', () => this._closeModal('modal-playlist'));
    document.getElementById('modal-playlist')?.addEventListener('click', e => {
      if (e.target.id === 'modal-playlist') this._closeModal('modal-playlist');
    });
    document.getElementById('playlist-play')?.addEventListener('click', () => {
      this._closeModal('modal-playlist');
      this._playQueue(this._playlist, 0, true);
    });
    document.getElementById('playlist-clear')?.addEventListener('click', async () => {
      if (!this._playlist.length) return;
      if (!await this._confirm('Clear playlist?', `Remove all ${this._playlist.length} bhajans from the playlist?`, 'Clear', { danger: true })) return;
      this._setPlaylist([]);
    });
    document.getElementById('playlist-signin')?.addEventListener('click', () => this._handleSignIn());
    document.getElementById('playlist-list')?.addEventListener('click', e => {
      const btn = e.target.closest('[data-act]');
      if (!btn) return;
      const i = Number(btn.closest('[data-index]').dataset.index);
      const list = [...this._playlist];
      if (btn.dataset.act === 'play') {
        this._closeModal('modal-playlist');
        this._playQueue(list, i, true);
        return;
      }
      if (btn.dataset.act === 'remove') list.splice(i, 1);
      const j = btn.dataset.act === 'up' ? i - 1 : btn.dataset.act === 'down' ? i + 1 : -1;
      if (j >= 0 && j < list.length) [list[i], list[j]] = [list[j], list[i]];
      this._setPlaylist(list);
      // Keep focus on the moved row's same button for keyboard reordering
      const at = btn.dataset.act === 'remove' ? Math.min(i, list.length - 1) : j;
      document.querySelector(`#playlist-list [data-index="${at}"] [data-act="${btn.dataset.act}"]`)?.focus();
    });
    this._syncPlaylistUI();
  }

  _togglePlaylist(id) {
    const has = this._playlist.includes(id);
    this._setPlaylist(has ? this._playlist.filter(x => x !== id) : [...this._playlist, id]);
    if (!has) this._toast('Added to playlist');
  }

  async _loadAccountPlaylist(uid) {
    try {
      const saved = await this.playlistStore.load(uid, items => {
        // Another device's edit (our own writes echo back unchanged)
        if (items.join() !== this._playlist.join()) this._setPlaylist(items, { remote: true });
      });
      // Only a temporary playlist is added on; a copy cached from an account
      // (this tab, before a reload) is stale next to the saved one
      const temp = sessionStorage.getItem('mm-playlist-owner') ? [] : this._playlist;
      const merged = [...saved, ...temp.filter(id => !saved.includes(id))];
      this._setPlaylist(merged, { remote: merged.length === saved.length });
    } catch (e) {
      console.warn('Playlist load failed:', e);
    }
  }

  // `remote`: the list came from the account, so don't write it back
  _setPlaylist(list, { remote = false } = {}) {
    this._playlist = list;
    try {
      sessionStorage.setItem('mm-playlist', JSON.stringify(list));
      sessionStorage.setItem('mm-playlist-owner', this.playlistStore.uid || '');
    } catch {}
    if (!remote && this.playlistStore.loaded) {
      this.playlistStore.save(list).catch(e => {
        console.warn('Playlist save failed:', e);
        this._toast("Couldn't save the playlist to your account", 'error');
      });
    }
    // A playing playlist follows the edit: same bhajan carries on, and if it
    // was removed, the next one up plays after it
    const m = this._mini;
    if (m?.fromPlaylist && m.queue.length) {
      const cur = m.queue[m.index];
      const at = list.indexOf(cur);
      if (at >= 0) Object.assign(m, { queue: [...list], index: at });
      else {
        const before = m.queue.slice(0, m.index).filter(id => list.includes(id)).length;
        Object.assign(m, { queue: [...list.slice(0, before), cur, ...list.slice(before)], index: before });
      }
      this._renderMiniPlayer();
    }
    this._syncPlaylistUI();
  }

  _openPlaylist() {
    this._renderPlaylist();
    this._openModal('modal-playlist');
  }

  _renderPlaylist() {
    const el = document.getElementById('playlist-list');
    if (!el) return;
    const list = this._playlist;
    const kinds = this._mediaFilter().filter(k => AUDIO_KINDS.includes(k));
    const m = this._mini;
    const curId = m?.fromPlaylist && m.queue.length ? m.queue[m.index] : null;
    el.innerHTML = list.length ? list.map((id, i) => {
      const b = this.bhajans.getById(id);
      if (!b) return '';
      const pick = this._pickTrack(b, kinds);
      const sub = pick ? [MEDIA_KINDS[pick.kind].label, pick.track.label].filter(Boolean).join(' · ') : 'No recording of the picked kinds — skipped';
      return `<li class="playlist-row${id === curId ? ' is-current' : ''}${pick ? '' : ' is-unplayable'}" data-index="${i}">
        <button type="button" class="playlist-main" data-act="play" aria-label="Play from ${escHtml(b.title)}">
          <span class="playlist-num">${i + 1}</span>
          <span class="playlist-text"><span class="playlist-name">${escHtml(b.title)}</span><span class="playlist-sub">${escHtml(sub)}</span></span>
        </button>
        <button type="button" class="playlist-btn" data-act="up" aria-label="Move up" ${i === 0 ? 'disabled' : ''}>${ICONS.arrowUp}</button>
        <button type="button" class="playlist-btn" data-act="down" aria-label="Move down" ${i === list.length - 1 ? 'disabled' : ''}>${ICONS.arrowDown}</button>
        <button type="button" class="playlist-btn playlist-remove" data-act="remove" aria-label="Remove ${escHtml(b.title)}">${ICONS.xSm}</button>
      </li>`;
    }).join('') : `<li class="playlist-empty">Tap <span class="playlist-empty-plus">${ICONS.plus}</span> on a recording in Listen to add it here.</li>`;
    document.getElementById('playlist-title-count').textContent = list.length ? `· ${list.length}` : '';
    const play = document.getElementById('playlist-play');
    if (play) { play.disabled = !list.length; play.textContent = list.length ? `Play ${list.length}` : 'Play'; }
    const clear = document.getElementById('playlist-clear');
    if (clear) clear.disabled = !list.length;
    const saved = this.playlistStore.loaded;
    document.getElementById('playlist-hint-saved')?.classList.toggle('hidden', !saved);
    document.getElementById('playlist-hint-temp')?.classList.toggle('hidden', saved);
  }

  // Bar button + count, the rows' + / ✓, and the open sheet
  _syncPlaylistUI() {
    const n = this._playlist?.length || 0;
    document.getElementById('browse-playlist-btn')?.classList.toggle('hidden', !n);
    const count = document.getElementById('browse-playlist-count');
    if (count && count.textContent !== String(n)) {
      count.textContent = n;
      count.classList.remove('bump'); void count.offsetWidth; count.classList.add('bump');
    }
    const ids = new Set(this._playlist || []);
    document.querySelectorAll('#browse-list .listen-add').forEach(btn => {
      const on = ids.has(btn.dataset.add);
      btn.setAttribute('aria-pressed', String(on));
      const title = btn.closest('.listen-item')?.querySelector('.bhajan-item-title')?.textContent || '';
      btn.setAttribute('aria-label', `${on ? 'Remove' : 'Add'} ${title} ${on ? 'from' : 'to'} playlist`);
    });
    if (!document.getElementById('modal-playlist')?.classList.contains('hidden')) this._renderPlaylist();
  }

  // Load the queue's track at `index`, passing over (in `dir`) any bhajan
  // without one. Returns false when the queue runs out.
  _miniLoad(index, dir = 1) {
    const m = this._mini;
    for (; index >= 0 && index < m.queue.length; index += dir) {
      const b = this.bhajans.getById(m.queue[index]);
      const pick = b && this._pickTrack(b, m.kinds);
      if (!pick) continue;
      Object.assign(m, { index, bhajan: b, pick });
      m.audio.src = pick.track.url;
      this._renderMiniPlayer();
      m.audio.play().catch(() => {});
      return true;
    }
    return false;
  }

  _miniStep(dir) {
    const m = this._mini;
    if (!m?.queue.length) return;
    // Back restarts the track unless it has only just begun, as players do
    if (dir < 0 && m.audio.currentTime > 3) { m.audio.currentTime = 0; return; }
    if (!this._miniLoad(m.index + dir, dir)) {
      // Back at the start of the queue restarts this track; past the end, it
      // stays on the last one, stopped at its start
      if (dir > 0) m.audio.pause();
      m.audio.currentTime = 0;
    }
  }

  _renderMiniPlayer() {
    const { el, bhajan, pick, queue, index } = this._mini;
    el.hidden = false;
    document.body.classList.add('has-mini-player');
    el.classList.toggle('mini-golden', pick.kind === 'golden');
    el.querySelector('.mini-title').textContent = bhajan.title;
    document.getElementById('mini-info').setAttribute('aria-label', `Open ${bhajan.title}`);
    el.querySelector('.mini-sub').textContent = [
      MEDIA_KINDS[pick.kind].label, pick.track.label,
      queue.length > 1 ? `${this._mini.fromPlaylist ? 'Playlist ' : ''}${index + 1} of ${queue.length}` : '',
    ].filter(Boolean).join(' · ');
    el.querySelector('.mini-progress-bar').style.width = '0%';
    document.getElementById('mini-next').disabled = index >= queue.length - 1;
    this._syncListenRows();
  }

  _closeMiniPlayer() {
    const m = this._mini;
    if (!m) return;
    m.audio.pause();
    m.audio.removeAttribute('src');
    m.audio.load();
    m.queue = [];
    m.el.hidden = true;
    m.el.classList.remove('is-playing', 'is-loading');
    document.body.classList.remove('has-mini-player');
    if ('mediaSession' in navigator) navigator.mediaSession.metadata = null;
    this._syncListenRows();
  }

  _miniMediaSession() {
    if (!('mediaSession' in navigator)) return;
    const { bhajan, pick, audio } = this._mini;
    if (window.MediaMetadata) {
      navigator.mediaSession.metadata = new MediaMetadata({
        title: bhajan.title,
        artist: [MEDIA_KINDS[pick.kind].label, pick.track.label].filter(Boolean).join(' — '),
        album: 'Melody Miracle',
      });
    }
    const handlers = {
      play: () => audio.play().catch(() => {}),
      pause: () => audio.pause(),
      nexttrack: () => this._miniStep(1),
      previoustrack: () => this._miniStep(-1),
    };
    Object.entries(handlers).forEach(([a, fn]) => { try { navigator.mediaSession.setActionHandler(a, fn); } catch {} });
  }

  // Mark the Listen row that's loaded in the mini-player, and whether it's playing
  _syncListenRows() {
    const m = this._mini;
    const id = m?.queue.length ? m.queue[m.index] : null;
    const playing = !!(id && !m.audio.paused);
    document.querySelectorAll('#browse-list .listen-item').forEach(row => {
      const cur = row.dataset.id === id;
      row.classList.toggle('is-current', cur);
      row.classList.toggle('is-playing', cur && playing);
      const title = row.querySelector('.bhajan-item-title')?.textContent || '';
      row.querySelector('.listen-play')?.setAttribute('aria-label', `${cur && playing ? 'Pause' : 'Play'} ${title}`);
    });
    this._syncPlaylistUI();
  }

  _bhajanItemHTML(b) {
    const tempoClass = b.tempo
      ? 'bhajan-tag-tempo-' + (b.tempo.toLowerCase().includes('fast') ? 'fast' : b.tempo.toLowerCase().includes('slow') ? 'slow' : 'medium')
      : '';
    const levelClass = b.level ? 'bhajan-tag-level-' + b.level.toLowerCase() : '';
    const sungCount  = this._bhajanCounts?.[b.id] || 0;
    const isFav = !!(this.auth?.currentUser && this.favourites?.isFavourite(b.id));
    const firstDeity = b.deity ? b.deity.split(/[,/]/)[0].trim() : '';
    const deitySlug = this._deitySlug(firstDeity);
    const deityPill = b.deity
      ? `<span class="deity-pill deity-${deitySlug}" style="flex-shrink:0">${escHtml(b.deity)}</span>`
      : '';
    return `<div class="bhajan-item" data-id="${b.id}">
      <div class="bhajan-item-header">
        <div class="bhajan-item-title">${escHtml(b.title)}${isFav ? `<span class="bhajan-fav-mark">${ICONS.heartSm}</span>` : ''}</div>
        ${deityPill}
      </div>
      <div class="bhajan-item-pitches">
        ${b.gents_pitch ? `<span class="pitch-badge pitch-gents" title="Gents pitch: ${escHtml(b.gents_pitch_indian||'')} / ${escHtml(b.gents_pitch_western||'')}"><span class="pitch-label">G</span> ${escHtml(b.gents_pitch_indian || b.gents_pitch.split('/')[0].trim())}<span class="pitch-western"> ${escHtml(b.gents_pitch_western || b.gents_pitch.split('/')[1]?.trim() || '')}</span>${b.scale ? `<span class="pitch-scale"> ${escHtml(b.scale)}</span>` : ''}</span>` : ''}
        ${b.ladies_pitch ? `<span class="pitch-badge pitch-ladies" title="Ladies pitch: ${escHtml(b.ladies_pitch_indian||'')} / ${escHtml(b.ladies_pitch_western||'')}"><span class="pitch-label">L</span> ${escHtml(b.ladies_pitch_indian || b.ladies_pitch.split('/')[0].trim())}<span class="pitch-western"> ${escHtml(b.ladies_pitch_western || b.ladies_pitch.split('/')[1]?.trim() || '')}</span>${b.scale ? `<span class="pitch-scale"> ${escHtml(b.scale)}</span>` : ''}</span>` : ''}
      </div>
      <div class="bhajan-item-tags">
        ${b.tempo ? `<span class="bhajan-tag ${tempoClass}">${escHtml(b.tempo)}</span>` : ''}
        ${b.level ? `<span class="bhajan-tag ${levelClass}">${escHtml(b.level)}</span>` : ''}
        ${sungCount ? `<span class="bhajan-tag bhajan-tag-sung">${sungCount}× sung</span>` : ''}
        ${this._mediaIconsHTML(b)}
      </div>
      ${b.raga || b.beat ? `<div class="bhajan-item-meta">${[b.raga ? b.raga.split('/')[0].replace(/^~\s*/, '').trim() : '', b.beat || ''].filter(Boolean).map(escHtml).join('<span aria-hidden="true"> · </span>')}</div>` : ''}
    </div>`;
  }

  // ─── New / Edit Bhajan ────────────────────────────────────────────────────

  _editBhajanId = null;

  async _openNewBhajanModal() {
    if (!await this._warnNoPat('This new bhajan')) return;
    this._editBhajanId = null;
    document.getElementById('mnb-modal-title').textContent = 'New Bhajan';
    document.getElementById('btn-mnb-submit').textContent = 'Add Bhajan';
    document.getElementById('mnb-hint').textContent =
      'If GitHub sync is enabled, this entry will be saved permanently. Otherwise it is session-only.';
    this._mnbFill({});
    this._modalCleanup = this._modalCleanup || {};
    this._modalCleanup['modal-new-bhajan'] = () => { this._editBhajanId = null; };
    this._openModal('modal-new-bhajan');
    setTimeout(() => document.getElementById('mnb-title').focus(), 100);
  }

  async _openEditBhajanModal(id) {
    const b = this.bhajans.getById(id);
    if (!b) return;
    if (!await this._warnNoPat('Changes to this bhajan')) return;
    this._editBhajanId = id;
    document.getElementById('mnb-modal-title').textContent = 'Edit Bhajan';
    document.getElementById('btn-mnb-submit').textContent = 'Save Changes';
    document.getElementById('mnb-hint').textContent =
      'Changes are applied immediately. With GitHub sync enabled they are committed to the catalog.';
    this._mnbFill(b);
    this._modalCleanup = this._modalCleanup || {};
    this._modalCleanup['modal-new-bhajan'] = () => { this._editBhajanId = null; };
    this._openModal('modal-new-bhajan');
    setTimeout(() => document.getElementById('mnb-title').focus(), 100);
  }

  // Fixed option lists and the row buttons; built once
  _mnbInit() {
    if (this._mnbReady) return;
    this._mnbReady = true;
    document.getElementById('mnb-type').innerHTML = Object.entries(SONG_TYPES)
      .map(([v, label]) => `<option value="${v}">${escHtml(label.replace(/s$/, '').replace(/s &/, ' &'))}</option>`).join('');
    document.getElementById('mnb-lyrics-script').innerHTML = '<option value="">Script…</option>' +
      Object.entries(LYRICS_SCRIPTS).map(([k, { label }]) => `<option value="${k}">${k} — ${label}</option>`).join('');
    document.getElementById('mnb-add-track').addEventListener('click', () => {
      const row = this._mnbTrackRow({ type: 'main', label: '', url: '' });
      document.getElementById('mnb-tracks').append(row);
      row.querySelector('.mnb-url').focus();
    });
    document.getElementById('mnb-add-video').addEventListener('click', () => {
      const row = this._mnbVideoRow({ id: '', title: '' });
      document.getElementById('mnb-videos').append(row);
      row.querySelector('.mnb-url').focus();
    });
    ['mnb-tracks', 'mnb-videos'].forEach(id => document.getElementById(id).addEventListener('click', e => {
      e.target.closest('.mnb-remove')?.closest('.mnb-row').remove();
    }));
  }

  _mnbFill(b) {
    this._mnbInit();
    const uniq = (field, split) => [...new Set(this.bhajans.bhajans.flatMap(x =>
      (x[field] ? (split ? x[field].split(',') : [x[field]]) : []).map(v => v.trim()).filter(Boolean)))].sort();
    const list = (id, vals) => document.getElementById(id).innerHTML =
      vals.map(v => `<option value="${escHtml(v)}">`).join('');
    list('mnb-deity-list', uniq('deity', true));
    // "Sanskrit / Hindi" is one language — split on commas only
    list('mnb-lang-list', uniq('language', true));
    list('mnb-raga-list', uniq('raga', false).map(r => r.replace(/^~\s*/, '')).filter((r, i, a) => a.indexOf(r) === i));
    list('mnb-beat-list', uniq('beat', false));

    const set = (id, v) => { document.getElementById(id).value = v || ''; };
    set('mnb-title', b.title);
    set('mnb-type', b.type || 'bhajan');
    set('mnb-deity', b.deity);
    set('mnb-language', b.language);
    set('mnb-raga', b.raga);
    set('mnb-beat', b.beat);
    this._mnbSelect('mnb-tempo', b.tempo);
    this._mnbSelect('mnb-level', b.level);
    this._mnbSelect('mnb-scale', b.scale);
    this._mnbPitchSelect('mnb-gents-pitch', b.gents_pitch_indian || b.gents_pitch);
    this._mnbPitchSelect('mnb-ladies-pitch', b.ladies_pitch_indian || b.ladies_pitch);
    set('mnb-tags', (b.tags || []).join(', '));
    set('mnb-lyrics', b.lyrics);
    this._mnbSelect('mnb-lyrics-script', b.lyrics_script);
    set('mnb-lyrics-native', b.lyrics_native);
    document.getElementById('mnb-native-section').open = !!b.lyrics_native;
    set('mnb-meaning', b.meaning);
    set('mnb-source-url', b.source_url);
    document.getElementById('mnb-tracks').replaceChildren(...this._bhajanTracks(b).map(t => this._mnbTrackRow(t)));
    document.getElementById('mnb-videos').replaceChildren(...(b.videos || []).map(v => this._mnbVideoRow(v)));
  }

  // Set a <select>, adding the value as an option first if the list lacks it
  // (older entries carry values like "Medium, Slow"), so saving doesn't drop it
  _mnbSelect(id, value) {
    const sel = document.getElementById(id);
    sel.querySelectorAll('option[data-extra]').forEach(o => o.remove());
    if (value && ![...sel.options].some(o => o.value === value)) {
      const o = new Option(value, value);
      o.dataset.extra = '1';
      sel.add(o);
    }
    sel.value = value || '';
  }

  _mnbPitchSelect(id, value) {
    const sel = document.getElementById(id);
    sel.innerHTML = '<option value="">—</option>' + ['Pancham', 'Madhyam'].map(series => `
      <optgroup label="${series}">${PITCH_OPTIONS.filter(p => p.series === series)
        .map(p => `<option value="${escHtml(p.indian)}">${escHtml(p.combined)}</option>`).join('')}</optgroup>`).join('');
    const p = pitchByIndian(value) || pitchByCombined(value);
    this._mnbSelect(id, p ? p.indian : value);
  }

  _mnbTrackRow(t) {
    const row = document.createElement('div');
    row.className = 'mnb-row mnb-track';
    if (t.source) { row.dataset.source = t.source; row.dataset.url = t.url; }
    row.innerHTML = `
      <select class="form-input mnb-kind" aria-label="Kind">${Object.entries(TRACK_KINDS)
        .map(([k, label]) => `<option value="${k}">${escHtml(label)}</option>`).join('')}</select>
      <input type="url" class="form-input mnb-url" placeholder="https://…/bhajan.mp3" aria-label="Audio URL" autocomplete="off">
      <input type="text" class="form-input mnb-label" placeholder="Label (optional), e.g. 19 Oct 2025 · Students" aria-label="Label" autocomplete="off">
      <button type="button" class="btn btn-ghost btn-sm mnb-remove" aria-label="Remove recording">✕</button>`;
    const kind = row.querySelector('.mnb-kind');
    if (!TRACK_KINDS[t.type]) kind.add(new Option(t.type, t.type));
    kind.value = t.type;
    row.querySelector('.mnb-url').value = t.url || '';
    row.querySelector('.mnb-label').value = t.label || '';
    return row;
  }

  _mnbVideoRow(v) {
    const row = document.createElement('div');
    row.className = 'mnb-row mnb-video';
    // Keep what the link doesn't say (title, chapter times) for videos left as they were
    if (v.id) row.dataset.video = JSON.stringify(v);
    row.innerHTML = `
      <input type="url" class="form-input mnb-url" placeholder="https://youtu.be/…" aria-label="YouTube link" autocomplete="off">
      <button type="button" class="btn btn-ghost btn-sm mnb-remove" aria-label="Remove video">✕</button>
      ${v.id ? `<p class="form-hint mnb-video-title">${escHtml(this._videoLabel(v))}${v.end != null ? `–${this._clock(v.end)}` : ''}</p>` : ''}`;
    row.querySelector('.mnb-url').value = v.id ? `https://youtu.be/${v.id}` : '';
    return row;
  }

  _mnbTracks() {
    return [...document.querySelectorAll('#mnb-tracks .mnb-track')].map(row => {
      const url = row.querySelector('.mnb-url').value.trim();
      const t = { type: row.querySelector('.mnb-kind').value, label: row.querySelector('.mnb-label').value.trim(), url };
      // The post link describes the recording it came with, not a URL typed over it
      if (row.dataset.source && row.dataset.url === url) t.source = row.dataset.source;
      return t;
    }).filter(t => t.url);
  }

  // Videos from the rows; null (with a toast) if a link isn't a YouTube video
  _mnbVideos() {
    const out = [];
    for (const row of document.querySelectorAll('#mnb-videos .mnb-video')) {
      const raw = row.querySelector('.mnb-url').value.trim();
      if (!raw) continue;
      const id = /^[\w-]{11}$/.test(raw) ? raw : this._youtubeId(raw);
      if (!id) { this._toast(`Not a YouTube video link: ${raw}`, 'error'); return null; }
      const old = row.dataset.video ? JSON.parse(row.dataset.video) : null;
      const v = old?.id === id ? old : { id, title: '' };
      if (!out.some(o => o.id === v.id && o.start === v.start)) out.push(v);
    }
    return out;
  }

  async _submitNewBhajanForm() {
    const title = document.getElementById('mnb-title').value.trim();
    if (!title) { this._toast('Title is required', 'error'); return; }
    const videos = this._mnbVideos();
    if (!videos) return;
    const tracks = this._mnbTracks();
    const bad = tracks.find(t => !/^https?:\/\//.test(t.url));
    if (bad) { this._toast(`Recording links must start with https://: ${bad.url}`, 'error'); return; }

    const isEdit = !!this._editBhajanId;
    let id;

    if (isEdit) {
      id = this._editBhajanId;
    } else {
      id = title.toLowerCase().replace(/[^a-z0-9\s-]/g, '').trim().replace(/\s+/g, '-');
      if (this.bhajans.getById(id)) {
        this._toast('A bhajan with a similar title already exists', 'warn');
        return;
      }
      // A YouTube video that's already one bhajan's own video means the
      // bhajan is in the catalog, often under another spelling of its title
      const ytIds = new Set([this._youtubeId(document.getElementById('mnb-source-url').value),
        ...videos.map(v => v.id)].filter(Boolean));
      const dup = this.bhajans.bhajans.find(b => b.videos?.some(v => ytIds.has(v.id) && v.start == null));
      if (dup) {
        const open = await this._confirm('Already in the catalog',
          `This video is already linked to “${dup.title}”. It's most likely the same bhajan — open it instead?`,
          'Open it');
        if (open) {
          this._closeModal('modal-new-bhajan');
          this._openBhajanModal(dup.id);
        }
        return;
      }
    }

    const existing = isEdit ? (this.bhajans.getById(id) || {}) : {};
    const val = id => document.getElementById(id).value.trim();

    const gentsRaw  = val('mnb-gents-pitch');
    const ladiesRaw = val('mnb-ladies-pitch');
    const gp = pitchByIndian(gentsRaw);
    const lp = pitchByIndian(ladiesRaw);
    const native = val('mnb-lyrics-native');
    const script = val('mnb-lyrics-script');
    if (native && !script) { this._toast('Pick the script of the native lyrics', 'error'); return; }

    const bhajan = {
      ...existing,
      id,
      title,
      type:                val('mnb-type') || 'bhajan',
      deity:               val('mnb-deity'),
      language:            val('mnb-language'),
      raga:                val('mnb-raga'),
      tempo:               val('mnb-tempo'),
      level:               val('mnb-level'),
      gents_pitch:         gp ? gp.combined : gentsRaw,
      gents_pitch_indian:  gp ? gp.indian   : null,
      gents_pitch_western: gp ? gp.western  : null,
      ladies_pitch:         lp ? lp.combined : ladiesRaw,
      ladies_pitch_indian:  lp ? lp.indian   : null,
      ladies_pitch_western: lp ? lp.western  : null,
      scale:        val('mnb-scale'),
      beat:         val('mnb-beat'),
      tags:         [...new Set(val('mnb-tags').split(',').map(t => t.trim()).filter(Boolean))],
      source_url:   val('mnb-source-url'),
      lyrics:       val('mnb-lyrics'),
      meaning:      val('mnb-meaning'),
      // audio_url is the main (Sai Rhythms) recording, as build-bhajans.py sets it
      audio_tracks: tracks,
      audio_url:    tracks.find(t => t.type === 'main')?.url || null,
    };
    // A video added here has no title of its own; the Watch picker shows it as the bhajan
    videos.forEach(v => { v.title ||= title; });
    if (videos.length) bhajan.videos = videos; else delete bhajan.videos;
    if (native) Object.assign(bhajan, { lyrics_native: native, lyrics_script: script });
    else { delete bhajan.lyrics_native; delete bhajan.lyrics_script; }

    if (isEdit) {
      const idx = this.bhajans.bhajans.findIndex(b => b.id === id);
      if (idx >= 0) this.bhajans.bhajans[idx] = bhajan;
    } else {
      this.bhajans.bhajans.push(bhajan);
    }

    this.bhajans._buildIndex();
    // Keep the edit visible across reloads until GitHub Pages serves it
    this.bhajans.recordLocalEdit(bhajan);
    this._editBhajanId = null;
    this._closeModal('modal-new-bhajan');
    this._renderBrowse();
    if (isEdit && this._bhajanModalId === id) this._openBhajanModal(id, this._bhajanModalContext);

    const action    = isEdit ? 'updated' : 'added';
    const commitMsg = isEdit ? `Edit bhajan: ${title}` : `Add bhajan: ${title}`;

    if (this.sessions instanceof GitHubStore) {
      this._toast(`"${title}" ${action} — saving to GitHub…`);
      this._updateSyncIndicator('syncing');
      this.sessions.commitBhajans(this.bhajans.bhajans, commitMsg)
        .then(() => {
          this._updateSyncIndicator('ok');
          this._toast(`"${title}" saved to GitHub`, 'success');
        })
        .catch(err => {
          this._updateSyncIndicator('error');
          this._toast(`Saved locally — GitHub sync failed: ${err.message}`, 'error');
        });
    } else {
      this._toast(`"${title}" ${action} (session only — no GitHub sync)`, 'success');
    }
  }

  // Video id of a YouTube link (watch?v=, youtu.be/, shorts/, embed/), or null
  _youtubeId(url) {
    const m = (url || '').match(/(?:youtu\.be\/|[?&]v=|\/(?:shorts|embed|live)\/)([\w-]{11})/);
    return m ? m[1] : null;
  }

  // ─── Sung Bhajans ─────────────────────────────────────────────────────────

  _renderSung() {
    const titleEl = document.querySelector('#view-sung .page-title');
    if (titleEl) titleEl.textContent = this._selectedSeries ? `${this._selectedSeries} — Bhajans Sung` : 'Sung Bhajans';

    this._bhajanCounts = this.sessions.bhajanSungCounts();
    const counts = this._bhajanCounts;
    const sorted = Object.entries(counts)
      .sort((a, b) => b[1] - a[1])
      .map(([id]) => this.bhajans.getById(id))
      .filter(Boolean);

    document.getElementById('sung-count-badge').textContent = sorted.length;
    const el = document.getElementById('sung-list');
    if (!sorted.length) {
      el.innerHTML = `<div class="empty-state"><div class="empty-icon">${ICONS.musicLg}</div><p>No bhajans sung yet. Start a session!</p></div>`;
      return;
    }
    el.innerHTML = sorted.map(b => this._bhajanItemHTML(b)).join('');
    el.querySelectorAll('.bhajan-item').forEach(item => {
      item.addEventListener('click', () => this._openBhajanModal(item.dataset.id));
    });
  }

  // ─── Bhajan Modal ─────────────────────────────────────────────────────────

  // A session entry's bhajan title as the catalog has it now: entries keep a
  // copy of the title from when they were added, which goes stale on a retitle
  _entryTitle(e) {
    return this.bhajans.getById(e.bhajan_id)?.title || e.bhajan_title;
  }

  _openBhajanModal(id, context = null, { playVideo = null } = {}) {
    const b = this.bhajans.getById(id);
    if (!b) return;

    this._bhajanModalContext = context;
    this._bhajanModalId = id;
    // Show the permalink in the address bar, as a history entry of its own so
    // Back closes the modal. pushState / replaceState fire no hashchange, so
    // the view behind the modal isn't re-rendered; prev / next replace the entry.
    const hash = `#bhajan/${encodeURIComponent(id)}`;
    if (this._bhajanHashBase == null) {
      this._bhajanHashBase = this._viewHash() || '#dashboard';
      // Opened from a link: put the view it sits over behind it
      if (location.hash.startsWith('#bhajan/')) window.history.replaceState(null, '', this._bhajanHashBase);
      window.history.pushState({ bhajanBase: this._bhajanHashBase }, '', hash);
    } else {
      window.history.replaceState({ bhajanBase: this._bhajanHashBase }, '', hash);
    }
    // A playing <audio> keeps playing after innerHTML replaces it, so stop it
    // before rendering the next bhajan (prev/next) or it plays under the new one.
    this._stopBhajanAudio();

    const prevBtn = document.getElementById('mbhajan-prev');
    const nextBtn = document.getElementById('mbhajan-next');
    if (context && context.bhajans.length > 1) {
      prevBtn.classList.remove('invis');
      nextBtn.classList.remove('invis');
      prevBtn.disabled = context.index <= 0;
      nextBtn.disabled = context.index >= context.bhajans.length - 1;
    } else {
      prevBtn.classList.add('invis');
      nextBtn.classList.add('invis');
    }

    document.getElementById('mbhajan-title').textContent = b.title;
    document.getElementById('mbhajan-add-to-session').dataset.bhajanId = id;

    const alreadyInSession = !!(this.liveState && (this.liveState.bhajans || []).some(e => e.bhajan_id === id));
    const canAdd = !!(this.liveState && this.liveState.phase === 'setup') && !alreadyInSession;
    document.getElementById('mbhajan-add-to-session').style.display = canAdd ? '' : 'none';

    document.getElementById('mbhajan-sources').style.display = this._bhajanSources(b).length ? '' : 'none';

    // Pitch is what a singer needs first, so it leads; the rest is supporting detail.
    const pitchTile = (who, indian, western, combined) => {
      const main = indian || western || combined;
      if (!main) return '';
      const sub = [indian ? western : '', b.scale].filter(Boolean).join(' · ');
      return `
        <div class="bd-pitch pitch-${who.toLowerCase()}">
          <span class="bd-pitch-label">${who}</span>
          <span class="bd-pitch-main">${escHtml(main)}</span>
          ${sub ? `<span class="bd-pitch-sub">${escHtml(sub)}</span>` : ''}
        </div>`;
    };
    const pitchHTML = pitchTile('Gents', b.gents_pitch_indian, b.gents_pitch_western, b.gents_pitch)
                    + pitchTile('Ladies', b.ladies_pitch_indian, b.ladies_pitch_western, b.ladies_pitch);

    const typeLabel = b.type && b.type !== 'bhajan' ? SONG_TYPES[b.type] : '';
    const deityPills = (b.deity || '').split(',').map(d => d.trim()).filter(Boolean)
      .map(d => `<span class="deity-pill deity-${this._deitySlug(d)}">${escHtml(d)}</span>`).join('');
    // Beat and tempo matter to the accompanists as much as pitch does to the singer
    const tempoClass = b.tempo
      ? 'bhajan-tag-tempo-' + (b.tempo.toLowerCase().includes('fast') ? 'fast' : b.tempo.toLowerCase().includes('slow') ? 'slow' : 'medium')
      : '';
    const rhythmHTML = [
      b.beat ? `<span class="bhajan-tag">${escHtml(b.beat)}</span>` : '',
      b.tempo ? `<span class="bhajan-tag ${tempoClass}">${escHtml(b.tempo)}</span>` : '',
    ].join('');
    const facts = [
      ['Raga', b.raga], ['Level', b.level],
      ['Language', b.language],
      // Scale rides along with the pitch when there is one
      ['Scale', pitchHTML ? '' : b.scale],
      ['Tags', (b.tags || []).join(', ')],
    ].filter(([, v]) => v);

    const history = this.sessions.bhajanHistory(b.id);
    // Order: tags + pitch → lyrics/meaning → watch → listen → details → history
    const audio = this._audioTracksHTML(b);
    const video = this._videoHTML(b);

    document.getElementById('mbhajan-body').innerHTML = `
      ${deityPills || typeLabel || rhythmHTML ? `
        <div class="bd-tags">
          ${deityPills}
          ${typeLabel ? `<span class="bd-type-pill">${escHtml(typeLabel)}</span>` : ''}
          ${rhythmHTML}
        </div>` : ''}
      ${pitchHTML ? `<div class="bd-pitch-grid">${pitchHTML}</div>` : ''}
      ${b.lyrics || b.meaning ? `
        <section class="bd-text-card">
          ${b.lyrics ? this._lyricsHTML(b) : ''}
          ${b.meaning ? `
            <details class="bd-meaning">
              <summary>Meaning</summary>
              <div class="bhajan-meaning">${escHtml(b.meaning)}</div>
            </details>` : ''}
        </section>` : ''}
      ${video}
      ${audio}
      ${facts.length ? `
        <dl class="bd-facts">
          ${facts.map(([k, v]) => `
            <div class="bd-fact">
              <dt>${escHtml(k)}</dt>
              <dd>${escHtml(v)}</dd>
            </div>`).join('')}
        </dl>` : ''}
      <div class="bhajan-section-title">Session History${history.length ? ` (${history.length})` : ''}</div>
      ${history.length ? `
        <div class="bhajan-history">
          ${history.map(h => {
            const pitch = [h.pitch_indian, h.pitch_western].filter(Boolean).join(' · ');
            return `<div class="bhajan-history-item">
              <span class="bh-date">${escHtml(formatDate(h.date))}${h.sessionLabel ? ` — ${escHtml(h.sessionLabel)}` : ''}</span>
              <div class="bh-details">
                ${h.singer ? `<span class="bh-singer">${ICONS.person} ${escHtml(h.singer)}</span>` : ''}
                ${pitch    ? `<span class="bh-pitch">${escHtml(pitch)}</span>` : ''}
              </div>
            </div>`;
          }).join('')}
        </div>` :
        `<p class="text-muted text-small">Not recorded in any session yet</p>`}
    `;

    this._bindLyricsScript(document.getElementById('mbhajan-body'));
    this._bindAudioPlayers(document.getElementById('mbhajan-body'), b);
    this._bindVideoPlayer(document.getElementById('mbhajan-body'));
    this._updateFavButton(id);
    this._openModal('modal-bhajan');
    // From Watch: carry on with its video straight away (still inside the tap,
    // so autoplay is allowed). `playVideo` is { index, at }.
    const videoEl = playVideo && document.querySelector('#mbhajan-body .bd-video');
    if (videoEl) {
      videoEl._play(playVideo.index ?? 0, playVideo.at);
      videoEl.scrollIntoView({ block: 'nearest' });
    }
  }

  // fromHistory: Back already left the modal's history entry
  _closeBhajanModal({ fromHistory = false } = {}) {
    this._closeModal('modal-sources');
    this._bhajanModalContext = null;
    this._bhajanModalId = null;
    if (this._bhajanHashBase != null) {
      // Leave the modal's entry the way Back does, onto the view behind it
      if (!fromHistory && location.hash.startsWith('#bhajan/')) {
        this._bhajanSkipRoute = this._bhajanHashBase;
        history.back();
      }
      this._bhajanHashBase = null;
    }
    this._closeModal('modal-bhajan');
    this._stopBhajanAudio();
  }

  // Share the open bhajan's permalink: the share sheet where there is one,
  // otherwise copy it.
  async _shareBhajan() {
    const b = this.bhajans.getById(this._bhajanModalId);
    if (!b) return;
    const url = `${location.origin}${location.pathname}#bhajan/${encodeURIComponent(b.id)}`;
    if (navigator.share) {
      try { await navigator.share({ title: b.title, url }); } catch {}
      return;
    }
    try {
      await navigator.clipboard.writeText(url);
      this._toast('Link copied', 'success');
    } catch {
      this._toast('Could not copy the link', 'error');
    }
  }

  // Every page the bhajan's details, recordings and videos come from, grouped
  // by site: the catalog page, each Media Centre post, each YouTube video.
  _bhajanSources(b) {
    const SITES = {
      'sairhythms.sathyasai.org': 'Sai Rhythms',
      'www.sssmediacentre.org': 'Sri Sathya Sai Media Centre',
      'youtu.be': 'YouTube', 'www.youtube.com': 'YouTube',
    };
    const site = url => { try { const h = new URL(url).hostname; return SITES[h] || h; } catch { return ''; } };
    const seen = new Set();
    const out = [];
    const add = (url, name) => {
      if (!/^https?:\/\//.test(url || '') || seen.has(url)) return;
      seen.add(url);
      out.push({ site: site(url), name, url });
    };
    add(b.source_url, 'Song page');
    this._bhajanTracks(b).forEach(t => add(t.source, [TRACK_KINDS[t.type] || 'Recording', t.label].filter(Boolean).join(' · ')));
    (b.videos || []).filter(v => /^[\w-]{11}$/.test(v.id)).forEach(v =>
      add(`https://www.youtube.com/watch?v=${v.id}${v.start != null ? `&t=${Math.floor(v.start)}s` : ''}`, this._videoLabel(v)));
    return out;
  }

  _openBhajanSources() {
    const b = this.bhajans.getById(this._bhajanModalId);
    const sources = b ? this._bhajanSources(b) : [];
    if (!sources.length) return;
    if (sources.length === 1) { window.open(sources[0].url, '_blank', 'noopener'); return; }
    const groups = {};
    sources.forEach(s => (groups[s.site] ||= []).push(s));
    document.getElementById('sources-count').textContent = sources.length;
    document.getElementById('sources-list').innerHTML = Object.entries(groups).map(([site, list]) => `
      <section class="sources-group">
        <h4 class="sources-site">${escHtml(site)}</h4>
        ${list.map(s => `
          <a class="sources-link" href="${escHtml(s.url)}" target="_blank" rel="noopener">
            <span>${escHtml(s.name)}</span>
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6"/><polyline points="15 3 21 3 21 9"/><line x1="10" y1="14" x2="21" y2="3"/></svg>
          </a>`).join('')}
      </section>`).join('');
    this._openModal('modal-sources');
  }

  _stopBhajanAudio() {
    this._bdLinkAbort?.abort();
    document.querySelectorAll('#modal-bhajan audio').forEach(a => {
      a.pause();
      a.removeAttribute('src');
      a.load();
    });
    document.querySelectorAll('#modal-bhajan .bd-video').forEach(el => el._reset?.());
  }

  // Videos of the bhajan on the Sri Sathya Sai Bhajans YouTube channel
  // (scripts/fetch-youtube.py). Shows the thumbnail only; the YouTube embed is
  // loaded on tap, so opening a bhajan never pulls in YouTube. A video with
  // start / end is a compilation, played from this bhajan's chapter only.
  _videosOf(b) {
    return (b?.videos || []).filter(v => /^[\w-]{11}$/.test(v.id));
  }

  // The youtube-nocookie embed, from `at` (else the chapter's start) to the
  // chapter's end. `api` lets the page follow it over postMessage (Watch's autoplay).
  _videoEmbedSrc(v, { at = v.start, api = false } = {}) {
    const range = at != null ? `&start=${Math.floor(at)}${v.end ? `&end=${Math.ceil(v.end)}` : ''}` : '';
    const js = api ? `&enablejsapi=1&origin=${encodeURIComponent(location.origin)}` : '';
    return `https://www.youtube-nocookie.com/embed/${v.id}?autoplay=1&rel=0&playsinline=1${range}${js}`;
  }

  _videoHTML(b) {
    const videos = this._videosOf(b);
    if (!videos.length) return '';
    return `
      <section class="bd-video" data-videos="${escHtml(JSON.stringify(videos))}">
        <div class="bd-player-head">
          <span class="bd-player-title">${ICONS.video}Watch</span>
          ${videos.length > 1 ? `
            <div class="bd-track-slot"><div class="bd-track-picker">
              <select class="bd-track-select bd-video-select" aria-label="Video">
                ${videos.map((v, i) => `<option value="${i}">${escHtml(this._videoLabel(v))}</option>`).join('')}
              </select>
            </div></div>` : `<span class="bd-track-name">${escHtml(this._videoLabel(videos[0]))}</span>`}
        </div>
        <div class="bd-video-frame"></div>
      </section>`;
  }

  _videoLabel(v) {
    return v.start != null ? `${v.title} · ${this._clock(v.start)}` : v.title;
  }

  // "2685 - Sai Bhajanamrutam Vol - 15 | Sri Sathya Sai Bhajans" → "Sai Bhajanamrutam Vol - 15 · 0:00"
  _videoShortLabel(v) {
    const name = v.title.replace(/^\d+\s*-\s*/, '').split(' | ')[0];
    return v.start != null ? `${name} · ${this._clock(v.start)}` : name;
  }

  _clock(t) {
    const s = Math.floor(t);
    const h = Math.floor(s / 3600), m = Math.floor(s / 60) % 60, ss = String(s % 60).padStart(2, '0');
    return h ? `${h}:${String(m).padStart(2, '0')}:${ss}` : `${m}:${ss}`;
  }

  _bindVideoPlayer(root) {
    const el = root.querySelector('.bd-video');
    if (!el) return;
    const videos = JSON.parse(el.dataset.videos);
    const frame = el.querySelector('.bd-video-frame');
    const select = el.querySelector('.bd-video-select');
    let idx = 0;
    const poster = () => {
      const v = videos[idx];
      frame.innerHTML = `
        <button type="button" class="bd-video-poster" aria-label="Play video: ${escHtml(v.title)}">
          <img src="https://i.ytimg.com/vi/${v.id}/hqdefault.jpg" alt="" loading="lazy">
          <span class="bd-video-play"><svg width="28" height="28" viewBox="0 0 24 24" aria-hidden="true"><polygon points="8 5 19 12 8 19 8 5" fill="currentColor"/></svg></span>
          ${v.start != null ? `<span class="bd-video-at">${this._clock(v.start)}${v.end ? `–${this._clock(v.end)}` : ''}</span>` : ''}
        </button>`;
      frame.querySelector('button').addEventListener('click', () => play());
    };
    const play = at => {
      // One thing at a time: recordings (here and in the mini-player) and Watch's player stop
      document.querySelectorAll('audio').forEach(a => a.pause());
      this._closeWatch();
      const v = videos[idx];
      frame.innerHTML = `<iframe src="${this._videoEmbedSrc(v, { at: at ?? v.start })}"
        title="${escHtml(v.title)}" allow="autoplay; encrypted-media; picture-in-picture; fullscreen"
        allowfullscreen referrerpolicy="strict-origin-when-cross-origin"></iframe>`;
    };
    el._reset = poster;
    // Watch's "Lyrics" hands its video over: this one, from where it had got to
    el._play = (i, at) => { idx = i; if (select) select.value = i; play(at); };
    select?.addEventListener('change', () => { idx = +select.value; poster(); });
    // And the video goes back to its thumbnail when a recording starts
    root.querySelectorAll('.bd-player audio').forEach(a => a.addEventListener('play', () => {
      if (frame.querySelector('iframe')) poster();
    }));
    poster();
  }

  // Lyrics in Roman letters, plus the native script (lyrics_native, from
  // scripts/transliterate-lyrics.py) behind a Roman / native switch. The last
  // pick is remembered across bhajans.
  _lyricsHTML(b) {
    const native = b.lyrics_native && LYRICS_SCRIPTS[b.lyrics_script];
    if (!native) return `
      <div class="bd-card-label">Lyrics</div>
      <div class="bhajan-lyrics">${escHtml(b.lyrics)}</div>`;
    const pick = this._lyricsScriptPick();
    return `
      <div class="bd-lyrics-head">
        <div class="bd-card-label">Lyrics</div>
        ${this._lyricsScriptSwitchHTML(b, native, pick)}
      </div>
      <div class="bhajan-lyrics lyrics-pane" data-script="roman"${pick === 'roman' ? '' : ' hidden'}>${escHtml(b.lyrics)}</div>
      <div class="bhajan-lyrics bhajan-lyrics-native lyrics-pane" data-script="native" lang="${native.lang}"${pick === 'native' ? '' : ' hidden'}>${escHtml(b.lyrics_native)}</div>`;
  }

  // Lyrics on the now-playing card in a live session, with the same switch.
  _playingLyricsHTML(b) {
    const native = b?.lyrics_native && LYRICS_SCRIPTS[b.lyrics_script];
    if (!b?.lyrics) return '';
    if (!native) return `<div class="playing-lyrics"><div class="playing-entry-lyrics">${escHtml(b.lyrics)}</div></div>`;
    const pick = this._lyricsScriptPick();
    return `
      <div class="playing-lyrics">
        <div class="playing-lyrics-head">${this._lyricsScriptSwitchHTML(b, native, pick)}</div>
        <div class="playing-entry-lyrics lyrics-pane" data-script="roman"${pick === 'roman' ? '' : ' hidden'}>${escHtml(b.lyrics)}</div>
        <div class="playing-entry-lyrics bhajan-lyrics-native lyrics-pane" data-script="native" lang="${native.lang}"${pick === 'native' ? '' : ' hidden'}>${escHtml(b.lyrics_native)}</div>
      </div>`;
  }

  _lyricsScriptPick() {
    try { return localStorage.getItem('mm-lyrics-script') === 'native' ? 'native' : 'roman'; } catch { return 'roman'; }
  }

  _lyricsScriptSwitchHTML(b, native, pick) {
    return `
        <div class="bd-script" role="group" aria-label="Lyrics script">
          <button type="button" class="bd-script-btn" data-script="roman" aria-pressed="${pick === 'roman'}">Roman</button>
          <button type="button" class="bd-script-btn" data-script="native" lang="${native.lang}"
                  aria-pressed="${pick === 'native'}" title="${escHtml(b.lyrics_script)}">${native.label}</button>
        </div>`;
  }

  _bindLyricsScript(root) {
    root?.querySelectorAll('.bd-script-btn').forEach(btn => btn.addEventListener('click', () => {
      const pick = btn.dataset.script;
      root.querySelectorAll('.bd-script-btn').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.script === pick)));
      root.querySelectorAll('.lyrics-pane').forEach(el => { el.hidden = el.dataset.script !== pick; });
      try { localStorage.setItem('mm-lyrics-script', pick); } catch {}
    }));
  }

  // Every recording on the bhajan in one player: Sai Rhythms' audio rows, plus the
  // Media Centre's Prasanthi Mandir recordings and Bhajan Tutor lessons
  // (scripts/fetch-mediacentre.py). Regular recordings sit behind a track picker
  // (main selected first); Swami's own voice and the Mandir recordings get a
  // quick-pick switch beside them rather than dropdown entries, ordered Swami's
  // Voice, Prasanthi, Sai Rhythms; the player starts on the first one present.
  // Older/hand-added entries only have audio_url.
  _audioTracksHTML(b) {
    const tracks = this._bhajanTracks(b);
    if (!tracks.length) return '';
    const KIND = {
      main: 'Main recording', golden: 'Recording', instrumental: 'Instrumental',
      tutorial: 'Tutorial', karaoke: 'Karaoke', mandir: 'Prasanthi Mandir', album: 'Album',
    };
    const ORDER = ['main', 'album', 'karaoke', 'tutorial', 'instrumental'];
    const rank = t => { const i = ORDER.indexOf(t.type); return i < 0 ? ORDER.length : i; };
    // Uncaptioned tracks of the same kind are numbered, e.g. two recordings → "Main recording 2"
    const named = list => {
      const perKind = {}, seen = {};
      list.forEach(t => { perKind[t.type] = (perKind[t.type] || 0) + 1; });
      return list.map(t => {
        seen[t.type] = (seen[t.type] || 0) + 1;
        const kind = KIND[t.type] || 'Audio';
        return { url: t.url, kind, label: t.label || '',
                 name: t.label || (perKind[t.type] > 1 ? `${kind} ${seen[t.type]}` : kind) };
      });
    };
    const regular = named(tracks.filter(t => t.type !== 'golden' && t.type !== 'mandir')
      .map((t, i) => ({ t, i })).sort((x, y) => rank(x.t) - rank(y.t) || x.i - y.i).map(x => x.t));
    const mandir = named(tracks.filter(t => t.type === 'mandir'));
    const golden = named(tracks.filter(t => t.type === 'golden'));
    // Sources in switch order: Swami's Voice, then Prasanthi Mandir, then the rest;
    // the player starts on the first one the bhajan has
    const sets = { golden, mandir, regular };
    const present = Object.keys(sets).filter(k => sets[k].length);
    const start = present[0];

    const icon = (d, size = 20) => `<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`;
    const SOURCES = {
      regular: `${ICONS.music}Sai Rhythms`,
      mandir: `${ICONS.temple}Prasanthi`,
      golden: `${ICONS.star}Swami's Voice`,
    };
    const header = present.length > 1
      ? `<div class="bd-source" role="group" aria-label="Recording source">
          ${present.map(k => `<button type="button" class="bd-source-btn${k === 'golden' ? ' bd-source-golden' : ''}" data-set="${k}"
                  aria-pressed="${start === k}">${SOURCES[k]}</button>`).join('')}
        </div>`
      : `<span class="bd-player-title">${start === 'golden' ? `${ICONS.star}Swami's Voice`
          : start === 'mandir' ? `${ICONS.temple}Prasanthi Mandir` : `${ICONS.music}Listen`}</span>`;
    return `
      <section class="bd-player${start === 'golden' ? ' bd-player-golden' : ''}${present.length > 1 ? ' has-source' : ''}"
               data-sets="${escHtml(JSON.stringify(sets))}" data-set="${start}">
        <div class="bd-player-head">
          ${header}
          <div class="bd-track-slot"></div>
        </div>
        <div class="bd-seek-row">
          <input type="range" class="bd-seek" min="0" max="100" step="1" value="0" aria-label="Seek">
          <div class="bd-times"><span class="bd-time-cur">0:00</span><span class="bd-time-dur">–:––</span></div>
        </div>
        <div class="bd-controls">
          <span class="bd-controls-side"></span>
          <div class="bd-controls-main">
            <button type="button" class="bd-skip" data-skip="-10" aria-label="Back 10 seconds">
              ${icon('<path d="M3 12a9 9 0 1 0 3-6.7L3 8"/><polyline points="3 3 3 8 8 8"/>', 26)}<span>10</span>
            </button>
            <button type="button" class="bd-play" aria-label="Play">
              <span class="bd-icon-play">${icon('<polygon points="7 4 20 12 7 20 7 4" fill="currentColor"/>', 24)}</span>
              <span class="bd-icon-pause">${icon('<rect x="6" y="4" width="4" height="16" rx="1" fill="currentColor"/><rect x="14" y="4" width="4" height="16" rx="1" fill="currentColor"/>', 24)}</span>
            </button>
            <button type="button" class="bd-skip" data-skip="10" aria-label="Forward 10 seconds">
              ${icon('<path d="M21 12a9 9 0 1 1-3-6.7L21 8"/><polyline points="21 3 21 8 16 8"/>', 26)}<span>10</span>
            </button>
          </div>
          <span class="bd-controls-side bd-controls-end">
            <button type="button" class="bd-speed" aria-label="Playback speed 1×">1×</button>
          </span>
        </div>
        <div class="bd-player-error" hidden>Couldn't load this recording.</div>
        <audio preload="none" src="${escHtml(sets[start][0].url)}"></audio>
      </section>`;
  }

  _bindAudioPlayers(root, bhajan) {
    const players = [...root.querySelectorAll('.bd-player')];
    const fmt = s => {
      if (!isFinite(s)) return '–:––';
      s = Math.max(0, Math.floor(s));
      return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
    };
    // Slower first — learners mostly want to slow down; then back up past normal
    const SPEEDS = [1, 0.9, 0.75, 1.25];
    // While the mini-player has one of this bhajan's recordings loaded, the
    // player here drives the mini-player's <audio> (same position, play state
    // and seek) instead of starting its own; its listeners go on close.
    const mini = this._mini;
    const miniUrl = mini?.queue.length && mini.bhajan?.id === bhajan.id ? mini.pick.track.url : null;
    this._bdLinkAbort?.abort();
    const linkAbort = this._bdLinkAbort = new AbortController();

    players.forEach(el => {
      const sets = JSON.parse(el.dataset.sets);
      const trackIdx = { regular: 0, mandir: 0, golden: 0 }; // remembered per source
      let set = el.dataset.set;
      const current = () => sets[set][trackIdx[set]];
      const local = el.querySelector('audio');
      let audio = local;
      const linked = () => audio !== local;
      // Handlers follow whichever <audio> the player is on
      const on = (type, fn) => {
        local.addEventListener(type, e => { if (!linked()) fn(e); });
        mini?.audio.addEventListener(type, e => { if (linked()) fn(e); }, { signal: linkAbort.signal });
      };
      const seek = el.querySelector('.bd-seek');
      const cur = el.querySelector('.bd-time-cur');
      const dur = el.querySelector('.bd-time-dur');
      const playBtn = el.querySelector('.bd-play');
      const speedBtn = el.querySelector('.bd-speed');
      const slot = el.querySelector('.bd-track-slot');
      const errEl = el.querySelector('.bd-player-error');
      let dragging = false;
      let pendingFrac = null; // seek requested before the duration was known
      let speedIdx = 0;

      const paint = t => {
        const max = +seek.max || 1;
        seek.style.setProperty('--pct', `${Math.min(100, (t / max) * 100)}%`);
        cur.textContent = fmt(t);
        seek.setAttribute('aria-valuetext', isFinite(audio.duration) ? `${fmt(t)} of ${fmt(audio.duration)}` : fmt(t));
      };
      const reset = () => {
        seek.max = 100; seek.value = 0; paint(0);
        dur.textContent = '–:––';
        errEl.hidden = true;
        el.classList.remove('is-loading');
      };
      const play = () => {
        // One recording at a time across the whole modal
        players.forEach(p => { if (p !== el) p.querySelector('audio').pause(); });
        audio.play().catch(() => {});
      };

      playBtn.addEventListener('click', () => audio.paused ? play() : audio.pause());
      el.querySelectorAll('.bd-skip').forEach(btn => btn.addEventListener('click', () => {
        if (!isFinite(audio.duration)) return;
        audio.currentTime = Math.min(audio.duration, Math.max(0, audio.currentTime + +btn.dataset.skip));
      }));
      const showSpeed = () => {
        speedBtn.textContent = `${SPEEDS[speedIdx]}×`;
        speedBtn.setAttribute('aria-label', `Playback speed ${SPEEDS[speedIdx]}×`);
        speedBtn.classList.toggle('is-active', SPEEDS[speedIdx] !== 1);
      };
      speedBtn.addEventListener('click', () => {
        speedIdx = (speedIdx + 1) % SPEEDS.length;
        audio.playbackRate = SPEEDS[speedIdx];
        showSpeed();
      });

      seek.addEventListener('input', () => { dragging = true; paint(+seek.value); });
      seek.addEventListener('change', () => {
        dragging = false;
        if (isFinite(audio.duration)) {
          audio.currentTime = +seek.value;
        } else if (!linked()) {
          pendingFrac = +seek.value / (+seek.max || 100);
          audio.preload = 'metadata';
          audio.load();
        }
      });

      // Picker for the current source: a dropdown when it has several tracks,
      // the caption when it has one labelled track, nothing otherwise.
      const renderPicker = () => {
        const items = sets[set];
        if (items.length < 2) {
          slot.innerHTML = items[0].label ? `<span class="bd-track-name">${escHtml(items[0].label)}</span>` : '';
          return;
        }
        const kinds = [...new Set(items.map(t => t.kind))];
        const option = (t, i) => `<option value="${i}"${i === trackIdx[set] ? ' selected' : ''}>${escHtml(t.name)}</option>`;
        slot.innerHTML = `
          <label class="bd-track-picker">
            <span class="sr-only">Choose recording</span>
            <select class="bd-track-select">
              ${kinds.length < 2 ? items.map(option).join('') : kinds.map(k => `
                <optgroup label="${escHtml(k)}">
                  ${items.map((t, i) => t.kind === k ? option(t, i) : '').join('')}
                </optgroup>`).join('')}
            </select>
          </label>`;
        slot.querySelector('select').addEventListener('change', e => {
          trackIdx[set] = +e.target.value;
          load();
        });
      };
      // Back to this player's own <audio> (the mini-player stays where it is)
      const unlink = () => {
        audio = local;
        el.classList.remove('is-playing', 'is-loading');
        playBtn.setAttribute('aria-label', 'Play');
        speedIdx = 0;
        showSpeed();
      };
      const load = () => {
        const wasPlaying = !audio.paused;
        audio.pause();
        if (linked()) unlink();
        audio.src = current().url;
        reset();
        if (wasPlaying) play();
      };
      renderPicker();

      el.querySelectorAll('.bd-source-btn').forEach(btn => btn.addEventListener('click', () => {
        if (btn.dataset.set === set) return;
        set = el.dataset.set = btn.dataset.set;
        el.classList.toggle('bd-player-golden', set === 'golden');
        el.querySelectorAll('.bd-source-btn').forEach(b => b.setAttribute('aria-pressed', String(b === btn)));
        renderPicker();
        load();
      }));

      on('loadedmetadata', () => {
        seek.max = Math.floor(audio.duration) || 100;
        dur.textContent = fmt(audio.duration);
        audio.playbackRate = SPEEDS[speedIdx];
        if (pendingFrac != null) { audio.currentTime = pendingFrac * audio.duration; pendingFrac = null; }
        paint(audio.currentTime);
      });
      on('timeupdate', () => {
        if (dragging) return;
        seek.value = audio.currentTime;
        paint(audio.currentTime);
      });
      on('play', () => {
        el.classList.add('is-playing');
        playBtn.setAttribute('aria-label', 'Pause');
        if (!linked() && 'mediaSession' in navigator && window.MediaMetadata) {
          navigator.mediaSession.metadata = new MediaMetadata({ title: bhajan.title, artist: set === 'golden' ? `Swami's Voice — ${current().name}`
            : set === 'mandir' ? `Prasanthi Mandir — ${current().name}` : current().name });
        }
      });
      on('pause', () => {
        el.classList.remove('is-playing', 'is-loading');
        playBtn.setAttribute('aria-label', 'Play');
      });
      on('ended', () => { seek.value = 0; paint(0); });
      on('waiting', () => el.classList.add('is-loading'));
      on('playing', () => el.classList.remove('is-loading'));
      on('canplay', () => el.classList.remove('is-loading'));
      local.addEventListener('error', () => {
        if (!audio.getAttribute('src')) return; // _stopBhajanAudio() clears src on close
        el.classList.remove('is-playing', 'is-loading');
        errEl.hidden = false;
      });

      // Pick up the mini-player's track, if it's one of these
      const found = miniUrl && Object.entries(sets).flatMap(([k, list]) => list.map((t, i) => ({ k, i, url: t.url })))
        .find(t => t.url === miniUrl);
      if (!found) return;
      if (found.k !== set) {
        set = el.dataset.set = found.k;
        el.classList.toggle('bd-player-golden', set === 'golden');
        el.querySelectorAll('.bd-source-btn').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.set === set)));
      }
      trackIdx[set] = found.i;
      renderPicker();
      audio = mini.audio;
      if (isFinite(audio.duration)) {
        seek.max = Math.floor(audio.duration) || 100;
        dur.textContent = fmt(audio.duration);
      }
      seek.value = audio.currentTime;
      paint(audio.currentTime);
      speedIdx = Math.max(0, SPEEDS.indexOf(audio.playbackRate));
      showSpeed();
      el.classList.toggle('is-playing', !audio.paused);
      el.classList.toggle('is-loading', !audio.paused && mini.el.classList.contains('is-loading'));
      playBtn.setAttribute('aria-label', audio.paused ? 'Play' : 'Pause');
      // The mini-player moving on (next track, closed) leaves this player behind
      const leave = () => {
        if (!linked() || mini.audio.getAttribute('src') === current().url) return;
        unlink();
        local.src = current().url;
        reset();
      };
      mini.audio.addEventListener('loadstart', leave, { signal: linkAbort.signal });
      mini.audio.addEventListener('emptied', leave, { signal: linkAbort.signal });
    });
  }

  // ─── Session View ─────────────────────────────────────────────────────────

  _renderSession() {
    clearInterval(this._openSessionsInterval);
    const el = document.getElementById('session-content');

    if (this.liveState) {
      this._renderLiveSession(el);
    } else {
      // Check for draft
      const draft = this.sessions.getDraft();
      el.innerHTML = this._sessionHomeHTML(draft);
      this._bindSessionHome(draft);
    }
  }

  _sessionHomeHTML(draft) {
    // Merge draft + backgrounded sessions into a single "My Sessions" list.
    // Three semantically distinct card types are rendered differently:
    //   1. Draft    — an incomplete form submit; not yet connected to Firebase.
    //   2. Host bg  — a session you own, backgrounded; Firebase node is alive.
    //   3. Observer — a session you joined (or edited) but do not own.
    // No series filter applied here — all in-progress sessions are shown.
    const ownSessions = [];
    if (draft) {
      ownSessions.push({ roomCode: draft.roomCode, label: draft.label, series: draft.series, date: draft.date, isHost: true, _isDraft: true });
    }
    for (const s of (this._bgSessions || [])) {
      if (!draft || s.roomCode !== draft.roomCode) ownSessions.push(s);
    }

    const ownCardsHTML = ownSessions.map(s => {
      const isDraft   = !!s._isDraft;
      const isHost    = s.isHost === true || isDraft;
      const dateStr   = s.date ? escHtml(formatDate(s.date)) : '';

      if (isDraft) {
        return `
        <div class="own-session-card own-session-draft-card">
          <div class="own-session-eyebrow">Draft — not started</div>
          <div class="own-session-top">
            <div class="open-session-label">${escHtml(s.label || s.roomCode)}</div>
          </div>
          <div class="own-session-bottom">
            <div class="open-session-meta">${dateStr}</div>
            <div class="own-session-actions">
              <button class="btn btn-sm btn-warning" data-own-resume="${escHtml(s.roomCode)}" data-own-is-draft="1">Resume</button>
              <button class="btn btn-sm btn-outline" data-own-discard="${escHtml(s.roomCode)}" data-own-is-draft="1">Discard</button>
            </div>
          </div>
        </div>`;
      }

      if (isHost) {
        return `
        <div class="own-session-card">
          <div class="own-session-top">
            <div class="open-session-label">${escHtml(s.label || s.roomCode)}</div>
            <span class="session-role-badge session-role-host">Host</span>
          </div>
          <div class="own-session-bottom">
            <div class="open-session-meta">${dateStr}</div>
            <div class="own-session-actions">
              <button class="btn btn-sm btn-warning" data-own-resume="${escHtml(s.roomCode)}">Resume</button>
              <button class="btn btn-sm btn-outline" data-own-discard="${escHtml(s.roomCode)}">Discard</button>
            </div>
          </div>
        </div>`;
      }

      // Observer card
      return `
        <div class="own-session-card own-session-observer-card">
          <div class="own-session-top">
            <div class="open-session-label">${escHtml(s.label || s.roomCode)}</div>
            <span class="session-role-badge session-role-observer">Joined</span>
          </div>
          <div class="own-session-bottom">
            <div class="open-session-meta">${dateStr}</div>
            <div class="own-session-actions">
              <button class="btn btn-sm btn-outline" data-own-rejoin="${escHtml(s.roomCode)}">Rejoin</button>
              <button class="btn btn-sm btn-outline" data-own-leave="${escHtml(s.roomCode)}">Leave</button>
            </div>
          </div>
        </div>`;
    }).join('');

    // Build per-series creation rows — include GitHub-sourced remote series so
    // observers see series that have no local completed sessions yet.
    const allSeries = [...new Set([
      ...this.sessions.knownSeries(),
      ...this._localSeries,
      ...(this._remoteSeries || []),
    ])].sort();
    this._seriesSectionFingerprint = allSeries.join('|');

    return `
      <div class="session-home">
        <div class="session-section">
          <div class="open-sessions-header">Series</div>
          <div class="series-list" id="session-series-section">${this._seriesRowsHTML(allSeries)}</div>
          <button class="series-new-card" id="btn-session-new-series">+ New Series</button>
        </div>
        <div class="open-sessions-section"${ownSessions.length ? '' : ' hidden'} id="my-sessions-section">
          <div class="open-sessions-header">My Sessions</div>
          <div class="open-sessions-list" id="my-sessions-list">${ownCardsHTML}</div>
        </div>
        <div class="open-sessions-section">
          <div class="open-sessions-header">Open Sessions</div>
          <div id="open-sessions-list" class="open-sessions-list">
            <div class="open-sessions-loading"><span class="open-sessions-spinner"></span> Looking for active sessions…</div>
          </div>
        </div>
        <div class="session-home-actions" style="margin-top:0.25rem">
          <button class="btn btn-outline btn-block" id="btn-session-join">Join by Series &amp; Date →</button>
        </div>
      </div>`;
  }

  _seriesRowsHTML(allSeries) {
    if (allSeries.length === 0) {
      return `<div class="series-empty-state">No series yet. Create one to get started.</div>`;
    }
    const counts = {};
    for (const s of this.sessions.all()) {
      if (s.series) counts[s.series] = (counts[s.series] || 0) + 1;
    }
    return allSeries.map(s => {
      const n = counts[s] || 0;
      const meta = n === 0 ? 'No sessions yet' : `${n} session${n !== 1 ? 's' : ''}`;
      return `
        <div class="series-card">
          <div class="series-card-accent"></div>
          <div class="series-card-content">
            <button class="series-card-name" data-series-history="${escHtml(s)}">${escHtml(s)}</button>
            <div class="series-card-meta">${escHtml(meta)}</div>
          </div>
          <div class="series-card-actions">
            <div class="series-card-secondary">
              <button class="series-delete-btn" data-delete-series="${escHtml(s)}" aria-label="Delete ${escHtml(s)}">
                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                  <polyline points="3 6 5 6 21 6"/>
                  <path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6"/>
                  <path d="M10 11v6M14 11v6"/>
                  <path d="M9 6V4h6v2"/>
                </svg>
              </button>
            </div>
            <button class="series-more-btn" data-series-more="${escHtml(s)}" aria-label="More options for ${escHtml(s)}">···</button>
            <button class="btn btn-sm btn-primary" data-start-series="${escHtml(s)}">+ Live</button>
          </div>
        </div>`;
    }).join('');
  }

  // Bind event handlers for the series rows inside `container` (an Element or document).
  // Safe to call again after an in-place innerHTML update — old listeners are gone with old nodes.
  _bindSeriesRows(container) {
    container.querySelectorAll('[data-start-series]').forEach(btn =>
      btn.addEventListener('click', () => this._openNewSession(btn.dataset.startSeries, false))
    );
    container.querySelectorAll('[data-delete-series]').forEach(btn =>
      btn.addEventListener('click', () => this._confirmDeleteSeries(btn.dataset.deleteSeries))
    );
    // Tap series name → navigate to its history.
    container.querySelectorAll('[data-series-history]').forEach(nameBtn => {
      const series = nameBtn.dataset.seriesHistory;
      nameBtn.addEventListener('click', () => {
        hideAllSecondary();
        this._historyBackTo = '#session';
        this._setSeriesFilter(series);
        location.hash = '#history';
      });
    });
    // ··· button → toggle the delete button for that card; dismiss others.
    const hideAllSecondary = () =>
      document.querySelectorAll('.series-card-secondary.visible')
        .forEach(el => el.classList.remove('visible'));
    container.querySelectorAll('[data-series-more]').forEach(btn => {
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        const secondary = btn.closest('.series-card-actions').querySelector('.series-card-secondary');
        const wasVisible = secondary.classList.contains('visible');
        hideAllSecondary();
        if (!wasVisible) secondary.classList.add('visible');
      });
    });
    // Dismiss on outside tap — re-register so there's only ever one listener.
    if (this._seriesSecondaryDismiss) {
      document.removeEventListener('click', this._seriesSecondaryDismiss);
    }
    this._seriesSecondaryDismiss = (e) => {
      if (!e.target.closest('.series-card')) hideAllSecondary();
    };
    document.addEventListener('click', this._seriesSecondaryDismiss);
  }

  _bindSessionHome(draft) {
    document.getElementById('btn-session-join')?.addEventListener('click', () => this._openJoinModal());
    document.getElementById('btn-session-new-series')?.addEventListener('click', () => this._openNewSeriesModal());

    this._bindSeriesRows(document);
    document.querySelectorAll('[data-own-resume]').forEach(btn => {
      const roomCode = btn.dataset.ownResume;
      const isDraft = btn.dataset.ownIsDraft === '1';
      btn.addEventListener('click', () => isDraft ? this._resumeDraftSession(draft) : this._resumeBgSession(roomCode));
    });
    document.querySelectorAll('[data-own-rejoin]').forEach(btn =>
      btn.addEventListener('click', () => this._joinSessionWithCode(btn.dataset.ownRejoin))
    );
    document.querySelectorAll('[data-own-discard]').forEach(btn => {
      const roomCode = btn.dataset.ownDiscard;
      const isDraft = btn.dataset.ownIsDraft === '1';
      btn.addEventListener('click', () => isDraft ? this._discardDraftFromHome(draft) : this._discardBgSession(roomCode));
    });
    document.querySelectorAll('[data-own-leave]').forEach(btn =>
      btn.addEventListener('click', () => this._leaveBgSession(btn.dataset.ownLeave))
    );

    this._loadOpenSessions();
    // Keep the Live Now list fresh: re-probe Firebase every 30 s so a session
    // that starts after this page loaded still appears without a manual refresh.
    this._openSessionsInterval = setInterval(() => this._loadOpenSessions(), 30_000);
  }

  async _loadOpenSessions() {
    const el = document.getElementById('open-sessions-list');
    if (!el) return;

    const draft = this.sessions.getDraft();
    // Codes already shown in My Sessions via local storage (draft + bgSessions)
    const ownCodes = new Set([
      ...(draft?.roomCode ? [draft.roomCode] : []),
      ...(this._bgSessions || []).map(s => s.roomCode),
    ]);

    try {
      const allSeries = await this._fetchKnownSeries();

      // If _fetchKnownSeries() returned new series not yet in the rendered list,
      // update the series section in-place so the user sees them without a reload.
      const sectionEl = document.getElementById('session-series-section');
      if (sectionEl?.isConnected) {
        const merged = [...new Set([
          ...this.sessions.knownSeries(),
          ...this._localSeries,
          ...(this._remoteSeries || []),
        ])].sort();
        const fp = merged.join('|');
        if (fp !== this._seriesSectionFingerprint) {
          this._seriesSectionFingerprint = fp;
          sectionEl.innerHTML = this._seriesRowsHTML(merged);
          this._bindSeriesRows(sectionEl);
        }
      }

      // Always probe all known series — Live Now is independent of the series strip filter.
      const series = allSeries;
      // Check yesterday through 6 days ahead — covers sessions created for upcoming weekends
      const now = new Date();
      const dates = Array.from({ length: 8 }, (_, i) => {
        const d = new Date(now);
        d.setDate(d.getDate() + i - 1);
        return _localDate(d);
      });
      const codes = [...new Set(
        dates.flatMap(date => series.map(s => this._sessionRoomCode(s, date)))
      )];

      const open = await listOpenSessions(codes);

      if (!el.isConnected) return;

      // Sessions not already tracked in My Sessions (draft or bgSessions)
      const joinable = open.filter(({ code }) => !ownCodes.has(code));

      if (!joinable.length) {
        el.innerHTML = '<div class="open-sessions-empty">No other active sessions right now</div>';
        return;
      }

      el.innerHTML = joinable.map(({ code, state }) => `
        <div class="open-session-card" data-code="${escHtml(code)}">
          <div class="open-session-info">
            <div class="open-session-label">${escHtml(state.label || code)}</div>
            <div class="open-session-meta">
              <span class="live-dot"></span>
              ${state.phase === 'playing' ? 'Playing now' : 'In setup'}
              · ${escHtml(formatDate(state.date || ''))}
            </div>
          </div>
          <span class="open-session-join">Join →</span>
        </div>`).join('');

      el.querySelectorAll('.open-session-card').forEach(btn => {
        btn.addEventListener('click', () => this._joinSessionWithCode(btn.dataset.code));
      });
    } catch {
      const el2 = document.getElementById('open-sessions-list');
      if (el2?.isConnected) el2.innerHTML = '<div class="open-sessions-empty">Could not check for active sessions</div>';
    }
  }

  async _loadDashOpenSessions() {
    const container = document.getElementById('dash-open-sessions');
    if (!container) return;

    const draft = this.sessions.getDraft();
    const draftCode = draft?.roomCode || null;
    // Build a map of roomCode → {isHost, isDraft} for sessions known locally
    const ownMap = new Map();
    if (draftCode) ownMap.set(draftCode, { isHost: true, isDraft: true });
    for (const s of (this._bgSessions || [])) {
      if (!ownMap.has(s.roomCode)) ownMap.set(s.roomCode, { isHost: s.isHost === true, isDraft: false });
    }

    try {
      const allSeries = await this._fetchKnownSeries();
      // Always probe all series — Live Now is independent of the series strip filter.
      const series = allSeries;

      const now = new Date();
      const dates = Array.from({ length: 8 }, (_, i) => {
        const d = new Date(now);
        d.setDate(d.getDate() + i - 1);
        return _localDate(d);
      });
      const codes = [...new Set(
        dates.flatMap(date => series.map(s => this._sessionRoomCode(s, date)))
      )];

      const open = await listOpenSessions(codes);

      if (!container.isConnected) return;

      if (!open.length) {
        container.classList.add('hidden');
        return;
      }

      container.classList.remove('hidden');
      container.innerHTML = `
        <div class="dash-open-sessions-header">
          <span class="dash-open-sessions-title">Open Sessions</span>
          <a href="#session" class="section-link">Session →</a>
        </div>
        <div class="open-sessions-list">
          ${open.map(({ code, state }) => {
            const own = ownMap.get(code);
            const actionLabel = own
              ? (own.isHost ? 'Resume →' : 'Rejoin →')
              : 'Join →';
            const noAction = own?.isDraft && !own.isHost;
            return `
              <div class="open-session-card${noAction ? ' open-session-card--no-action' : ''}" data-code="${escHtml(code)}" data-own-is-host="${own?.isHost ? '1' : '0'}" data-own-is-draft="${own?.isDraft ? '1' : '0'}">
                <div class="open-session-info">
                  <div class="open-session-label">${escHtml(state.label || code)}</div>
                  <div class="open-session-meta">
                    <span class="live-dot"></span>
                    ${state.phase === 'playing' ? 'Playing now' : 'In setup'}
                    · ${escHtml(formatDate(state.date || ''))}
                  </div>
                </div>
                ${noAction ? '' : `<span class="open-session-join">${actionLabel}</span>`}
              </div>`;
          }).join('')}
        </div>
      `;

      container.querySelectorAll('.open-session-card:not(.open-session-card--no-action)').forEach(btn => {
        const code = btn.dataset.code;
        const isHost = btn.dataset.ownIsHost === '1';
        const isDraft = btn.dataset.ownIsDraft === '1';
        btn.addEventListener('click', () => {
          if (isDraft) {
            this._resumeDraftSession();
          } else if (ownMap.has(code)) {
            if (isHost) {
              this._resumeBgSession(code);
            } else {
              this._joinSessionWithCode(code);
            }
          } else {
            this._joinSessionWithCode(code);
          }
        });
      });
    } catch {
      document.getElementById('dash-open-sessions')?.classList.add('hidden');
    }
  }

  _renderLiveSession(el) {
    const st = this.liveState;
    const isHost = this.live?.isHost;
    const phase = st.phase || 'setup';
    const isPlaying = phase === 'playing';
    const displayBhajans = st.bhajans || [];

    el.innerHTML = `
      <div class="live-session-view">
        <button class="session-offline-banner" aria-live="polite" title="Tap to retry connection">${ICONS.refresh} Reconnecting… · Tap to retry</button>
        ${!isHost ? `<div class="observer-meta">
          <span class="observer-meta-role">${isPlaying ? `${ICONS.eye} Observer` : `${ICONS.editSm} Co-editor`}</span>
          <button class="btn btn-sm btn-outline" id="btn-claim-host">Claim host</button>
        </div>` : ''}

        ${(() => {
          const singers = [...new Set((st.bhajans || []).flatMap(e => e.singers || (e.singer ? [e.singer] : [])))];
          const deityTally = {};
          for (const e of st.bhajans || []) {
            const d = e.bhajan_deity ? e.bhajan_deity.split(/[,/]/)[0].trim() : '';
            if (d) deityTally[d] = (deityTally[d] || 0) + 1;
          }
          const deityPillsHTML = Object.entries(deityTally)
            .sort((a, b) => b[1] - a[1])
            .map(([deity, count]) => {
              const slug = this._deitySlug(deity);
              return `<span class="deity-pill deity-${slug}">${escHtml(deity)}${count > 1 ? ` ×${count}` : ''}</span>`;
            }).join('');
          return `
        <button class="btn-live-back" id="btn-live-back" aria-label="Background session and go back">
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M15 18l-6-6 6-6"/></svg>
          Back
        </button>
        <div class="live-header">
          <div class="live-header-top">
            <div>
              <div class="live-session-label">${escHtml(st.label || 'Bhajan Session')}</div>
              <div class="live-session-date">${formatDate(st.date)}</div>
            </div>
            <div class="live-header-right">
              ${isHost ? (() => { const n = this.live?.peerCount || 0; return `<button class="btn-observer-count" id="btn-observer-count" title="View observer list">${n} observer${n !== 1 ? 's' : ''}</button>`; })() : ''}
            </div>
          </div>
          ${deityPillsHTML ? `<div class="deity-summary-strip">${deityPillsHTML}</div>` : ''}
        </div>`;
        })()}

        ${!isPlaying ? `<div class="session-setup-bar">
          <button class="btn btn-primary btn-sm" id="btn-add-bhajan-live">+ Add Bhajan</button>
          ${isHost ? `<button class="btn btn-success btn-sm" id="btn-start-playing" ${displayBhajans.length === 0 ? 'disabled' : ''}>▶ Start</button>` : ''}
        </div>` : ''}
        ${isHost && !isPlaying ? `<div class="session-mgmt-links">
          <button class="btn-link-muted" id="btn-end-session">Save &amp; Close</button>
          <span aria-hidden="true">·</span>
          <button class="btn-link-muted" id="btn-background-session" title="Leave open for others to add bhajans while you manage another series">Background</button>
          <span aria-hidden="true">·</span>
          <button class="btn-link-muted btn-link-danger" id="btn-discard-session">Discard</button>
        </div>` : ''}

        <div class="section-header section-header-flush">
          <h3 class="section-title">${isPlaying ? 'Sequence' : 'Bhajans'} (${displayBhajans.length})</h3>
          ${!isPlaying ? `<button class="btn btn-ghost btn-sm btn-icon-text" id="btn-live-edit-toggle">${this._liveEditMode ? `${ICONS.check} Done` : `${ICONS.pencil} Edit`}</button>` : ''}
        </div>
        <div class="session-bhajans-list" id="live-bhajans-list">
          ${this._sessionBhajansHTML(displayBhajans, isHost, phase, this._liveEditMode)}
        </div>

        ${!isHost ? '<div class="session-offline-note">Live updates as bhajans are added</div>' : ''}
        ${isPlaying && isHost ? (() => {
          const bh = st.bhajans || [];
          const ci = bh.findIndex(e => e.id === st.currentBhajan);
          return `
        <div class="playing-float-pill">
          <button class="float-nav-btn" id="btn-float-prev" ${ci > 0 ? '' : 'disabled'} title="Previous bhajan">
            <svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="15 18 9 12 15 6"/></svg>
          </button>
          <div class="float-pill-center">
            <button class="float-ctrl-btn" id="btn-float-setup" title="Return to setup mode" aria-label="Return to setup mode">
              <svg xmlns="http://www.w3.org/2000/svg" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9 14L4 9l5-5"/><path d="M4 9h10.5a5.5 5.5 0 0 1 0 11H11"/></svg>
            </button>
            <span class="float-divider" aria-hidden="true">·</span>
            <button class="float-ctrl-btn float-ctrl-danger" id="btn-float-end" title="End and save session" aria-label="End and save session">
              <svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><rect x="4" y="4" width="16" height="16" rx="2"/></svg>
            </button>
          </div>
          <button class="float-nav-btn" id="btn-float-next" ${ci >= bh.length - 1 ? 'disabled' : ''} title="Next bhajan">
            <svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="9 18 15 12 9 6"/></svg>
          </button>
        </div>
        <div class="playing-float-spacer"></div>`;
        })() : ''}
      </div>`;

    // Singer avatar clicks (compact header strip)
    document.querySelectorAll('.singer-avatar-sm.clickable').forEach(av => {
      av.addEventListener('click', () => {
        location.hash = `#singer/${encodeURIComponent(av.dataset.singer)}`;
      });
    });

    // Singer chip clicks (kept for any remaining full chips)
    document.querySelectorAll('.singer-chip.clickable').forEach(chip => {
      chip.addEventListener('click', () => {
        location.hash = `#singer/${encodeURIComponent(chip.dataset.singer)}`;
      });
    });

    // Bhajan title / full-row click → handled by persistent delegated listener in _bindGlobal.

    document.getElementById('btn-claim-host')?.addEventListener('click', async () => {
      if (!await this.requireAuth('Sign in to claim host')) return;
      this.live.claimHost();
      this._renderLiveSession(el);
    });

    document.getElementById('btn-observer-count')?.addEventListener('click', () => {
      this._showObserverList();
    });

    document.getElementById('btn-live-back')?.addEventListener('click', () => {
      this._backgroundSession();
    });

    document.getElementById('btn-add-bhajan-live')?.addEventListener('click', () => this._openAddBhajanModal());
    this._bindLyricsScript(document.querySelector('#live-bhajans-list .session-entry-playing'));

    if (!isPlaying) {
      document.getElementById('btn-live-edit-toggle')?.addEventListener('click', async () => {
        if (!this._liveEditMode && !await this.requireAuth('Sign in to edit the session')) return;
        this._liveEditMode = !this._liveEditMode;
        this._renderLiveSession(el);
      });
      if (isHost) {
        document.getElementById('btn-discard-session')?.addEventListener('click', () => this._discardSession());
        document.getElementById('btn-background-session')?.addEventListener('click', () => this._backgroundSession());
      }

      // Drag-reorder and remove-button clicks are handled by persistent delegated
      // listeners bound to #session-content in _bindGlobal(), so no per-element binding here.

      if (this._liveEditMode) {
        document.querySelectorAll('#live-bhajans-list .pitch-editable').forEach(pitchEl => {
          pitchEl.addEventListener('click', e => {
            e.stopPropagation();
            this._inlinePitchEdit(pitchEl, pitchEl.dataset.entryId, 'live');
          });
        });

        document.querySelectorAll('#live-bhajans-list .notes-editable').forEach(notesEl => {
          notesEl.addEventListener('click', e => {
            e.stopPropagation();
            this._inlineNotesEdit(notesEl, notesEl.dataset.entryId, 'live');
          });
        });

        document.querySelectorAll('#live-bhajans-list .singer-editable').forEach(singerEl => {
          singerEl.addEventListener('click', e => {
            e.stopPropagation();
            this._inlineSingerEdit(singerEl, singerEl.dataset.entryId, 'live');
          });
        });
      }

      // Setup controls: host only
      if (isHost) {
        document.getElementById('btn-start-playing').addEventListener('click', () => this._startPlaying());
        document.getElementById('btn-end-session').addEventListener('click', () => this._confirmEndSession());
      }
    } else {
      // Playing phase — controls in floating pill (host only)
      if (isHost) {
        document.getElementById('btn-float-prev')?.addEventListener('click', () => this._prevBhajan());
        document.getElementById('btn-float-next')?.addEventListener('click', () => this._nextBhajan());
        document.getElementById('btn-float-setup')?.addEventListener('click', () => this._exitPlay());
        document.getElementById('btn-float-end')?.addEventListener('click', () => this._confirmEndSession());
      }
    }

    document.getElementById('bnav-session-icon').classList.add('is-live');
  }

  _nowSingingHTML(st) {
    const currentId = st.currentBhajan;
    const entry = currentId ? (st.bhajans || []).find(e => e.id === currentId) : (st.bhajans || []).at(-1);
    if (!entry) return '<span class="now-singing-empty">Session started — add first bhajan</span>';

    const bhajan = this.bhajans.getById(entry.bhajan_id);
    const lyrics = bhajan?.lyrics || '';
    const scale  = bhajan?.scale  || '';

    const pitchDisplay = entry.pitch
      ? [entry.pitch_indian || entry.pitch.split(' / ')[0], entry.pitch_western || entry.pitch.split(' / ')[1], scale]
          .filter(Boolean).join(' · ')
      : '';

    return `<div class="now-singing-info">
      <div class="now-singing-bhajan-title">${escHtml(this._entryTitle(entry))}</div>
      <div class="now-singing-bhajan-meta">
        ${(entry.singers?.join(' · ') || entry.singer) ? `${ICONS.person} ${escHtml(entry.singers?.join(' · ') || entry.singer)}` : ''}
        ${(entry.singers?.length || entry.singer) && pitchDisplay ? ' · ' : ''}
        ${pitchDisplay ? escHtml(pitchDisplay) : ''}
      </div>
      ${lyrics ? `<div class="now-singing-lyrics">${escHtml(lyrics)}</div>` : ''}
    </div>`;
  }

  _sessionBhajansHTML(bhajans, isHost = false, phase = 'setup', isEditMode = false) {
    const isPlaying = phase === 'playing';
    const currentId = this.liveState?.currentBhajan;

    const hasGanesha = bhajans.some(e => {
      const deity = e.bhajan_deity || '';
      return deity.split(/[,/]/).map(d => d.trim()).some(d => d.toLowerCase() === 'ganesha');
    });
    const showPlaceholder = !isPlaying && !hasGanesha;

    if (!bhajans.length) {
      if (showPlaceholder) {
        return `<div class="session-bhajan-entry ganesh-placeholder">
          <div class="entry-num">1</div>
          <div class="entry-main">
            <div class="entry-title ganesh-placeholder-label">Ganesh bhajan — not yet added</div>
          </div>
        </div>`;
      }
      return '<div class="empty-state" style="padding:1.5rem 0"><p class="text-muted">No bhajans added yet</p></div>';
    }

    const placeholderHTML = showPlaceholder ? `<div class="session-bhajan-entry ganesh-placeholder">
      <div class="entry-num">1</div>
      <div class="entry-main">
        <div class="entry-title ganesh-placeholder-label">Ganesh bhajan — not yet added</div>
      </div>
    </div>` : '';
    const indexOffset = showPlaceholder ? 1 : 0;

    return placeholderHTML + bhajans.map((e, i) => {
      const displayNum = i + 1 + indexOffset;
      const isCurrent = isPlaying && e.id === currentId;
      const eScale = this.bhajans.getById(e.bhajan_id)?.scale || '';
      const eDeity = e.bhajan_deity ? e.bhajan_deity.split(/[,/]/)[0].trim() : '';
      const eDeitySlug = this._deitySlug(eDeity);

      if (isCurrent) {
        const bhajanRec = this.bhajans.getById(e.bhajan_id);
        const pitchIndian  = e.pitch_indian  || e.pitch?.split(' / ')[0] || '';
        const pitchWestern = e.pitch_western || e.pitch?.split(' / ')[1] || '';
        return `
        <div class="session-bhajan-entry session-entry-current session-entry-playing">
          <div class="playing-entry-header">
            <span class="entry-num entry-num-playing">▶</span>
            <div class="entry-main">
              <div class="entry-title-row">
                <span class="entry-title entry-title-link" data-bhajan-id="${e.bhajan_id}" data-entry-idx="${i}">${escHtml(this._entryTitle(e))}</span>
                ${eDeity ? `<span class="deity-pill deity-${eDeitySlug}">${escHtml(eDeity)}</span>` : ''}
              </div>
              ${e.notes ? `<div class="entry-meta"><em>${escHtml(e.notes)}</em></div>` : ''}
            </div>
          </div>
          ${(e.singers?.length || e.singer) ? `<div class="playing-singer-display">
            <span class="playing-singer-pill" title="${escHtml(e.singers?.join(' · ') || e.singer)}">${ICONS.person} ${escHtml(e.singers?.join(' · ') || e.singer)}</span>
          </div>` : ''}
          ${e.pitch ? `<div class="playing-pitch-display">
            <span class="playing-pitch-indian">${escHtml(pitchIndian)}</span>
            ${pitchWestern ? `<span class="playing-pitch-sep">•</span><span class="playing-pitch-western">${escHtml(pitchWestern)}</span>` : ''}
            ${eScale ? `<span class="playing-pitch-scale">${escHtml(eScale)}</span>` : ''}
          </div>` : ''}
          ${this._playingLyricsHTML(bhajanRec)}
        </div>`;
      }

      const pitchIndian  = e.pitch_indian  || e.pitch?.split(' / ')[0] || '';
      const pitchWestern = e.pitch_western || e.pitch?.split(' / ')[1] || '';
      return `
      <div class="session-bhajan-entry${!isEditMode ? ' entry-view-mode' : ''}" data-entry-id="${e.id}">
        ${isEditMode ? `<div class="entry-delete-bg"><span class="entry-delete-icon">${ICONS.trash}</span></div>` : ''}
        <div class="entry-content">
          ${!isPlaying && isEditMode ? `<div class="drag-handle" title="Hold and drag to reorder">⠿</div>` : ''}
          <div class="entry-num">${displayNum}</div>
          <div class="entry-main">
            <div class="entry-title-row">
              <span class="entry-title entry-title-link" data-bhajan-id="${e.bhajan_id}" data-entry-idx="${i}">${escHtml(this._entryTitle(e))}</span>
              ${eDeity ? `<span class="deity-pill deity-${eDeitySlug}">${escHtml(eDeity)}</span>` : ''}
            </div>
            ${(e.singers?.length || e.singer) ? `<div class="entry-singer-row">
              <span class="entry-singer-chip${!isPlaying && isEditMode ? ' singer-editable' : ''}" data-entry-id="${e.id}" data-mode="live" title="${!isPlaying && isEditMode ? 'Edit singer' : ''}">${ICONS.person} ${escHtml(e.singers?.join(' · ') || e.singer)}</span>
              ${!isPlaying && isEditMode ? `<span class="notes-editable entry-notes-inline" data-entry-id="${e.id}" data-mode="live" title="Edit notes">${e.notes ? `<em>${escHtml(e.notes)}</em>` : '+ notes'}</span>` : (e.notes ? `<em class="entry-notes-inline">${escHtml(e.notes)}</em>` : '')}
            </div>` : `<div class="entry-meta">
              ${!isPlaying && isEditMode ? `<span class="singer-editable singer-empty" data-entry-id="${e.id}" data-mode="live" title="Add singer">+ singer</span>` : ''}
              ${!isPlaying && isEditMode ? `<span class="notes-editable" data-entry-id="${e.id}" data-mode="live" title="Edit notes">${e.notes ? `<em>${escHtml(e.notes)}</em>` : '<span class="pitch-unset">+ notes</span>'}</span>` : (e.notes ? `<em>${escHtml(e.notes)}</em>` : '')}
            </div>`}
            <div class="entry-pitch-row">
              <span class="${!isPlaying && isEditMode ? 'pitch-editable' : ''}" data-entry-id="${e.id}" data-mode="live" title="${!isPlaying && isEditMode ? 'Tap to edit pitch' : ''}">
                ${e.pitch
                  ? `<span class="pitch-badge pitch-gents session-pitch-badge">${escHtml(pitchIndian)}${pitchWestern ? `<span class="pitch-sep"> •</span><span class="pitch-western-bold"> ${escHtml(pitchWestern)}</span>` : ''}${eScale ? `<span class="pitch-scale"> ${escHtml(eScale)}</span>` : ''}</span>`
                  : (!isPlaying && isEditMode ? `<span class="pitch-unset">+ pitch</span>` : '')}
              </span>
            </div>
          </div>
        </div>
      </div>`;
    }).join('');
  }

  // ─── New Session Modal ────────────────────────────────────────────────────

  _sfIsBackdated = false;
  _pendingDeleteSeries = null;
  _detailEditMode = false;
  _liveEditMode = false;

  async _openNewSession(series = null, backdated = false) {
    if (!await this.requireAuth('Sign in to create or manage sessions')) return;
    if (!await this._warnNoPat('This session')) return;

    // If a session is currently live, background it before starting a new one.
    if (this.liveState) {
      const label = this.liveState.label || 'the current session';
      if (!await this._confirm(
        `"${label}" is active`,
        'It will be moved to My Sessions so you can start a new one.',
        'Continue'
      )) return;
      this._backgroundSession();
    } else {
      // No active liveState but there may be an orphaned draft (user navigated away
      // from a session without ending it). Guard it so the draft isn't silently
      // overwritten when starting a new session from the home screen.
      const draft = this.sessions.getDraft();
      if (draft?.roomCode) {
        if (this._bgSessions.some(s => s.roomCode === draft.roomCode)) {
          // Already tracked in My Sessions — just clear the stale draft, no prompt needed.
          this.sessions.clearDraft();
        } else {
          const label = draft.label || 'a previous session';
          if (!await this._confirm(
            `"${label}" was not ended`,
            'Move it to My Sessions before starting a new one?',
            'Move to My Sessions'
          )) return;
          this._bgSessions = this._bgSessions.filter(s => s.roomCode !== draft.roomCode);
          this._bgSessions.unshift({ roomCode: draft.roomCode, label: draft.label, series: draft.series, date: draft.date || todayISO(), isHost: true });
          this._saveBgSessions();
        }
      }
    }

    this._sfIsBackdated = backdated;

    // Populate series dropdown; pre-select the series this was opened from
    const allSeries = [...new Set([...this.sessions.knownSeries(), ...this._localSeries])].sort();
    const seriesSelect = document.getElementById('sf-series');
    if (seriesSelect) {
      seriesSelect.innerHTML = allSeries.length
        ? allSeries.map(s => `<option value="${escHtml(s)}"${s === series ? ' selected' : ''}>${escHtml(s)}</option>`).join('')
        : `<option value="">— no series yet —</option>`;
    }

    const dateInput = document.getElementById('sf-date');
    if (dateInput) dateInput.value = todayISO();

    document.getElementById('sf-time-group').style.display = backdated ? '' : 'none';
    document.getElementById('sf-backdated-note').style.display = backdated ? '' : 'none';

    document.getElementById('btn-mform-submit').textContent = backdated ? 'Add Session' : 'Start Session';
    document.getElementById('mform-title').textContent = backdated ? 'Add Past Session' : 'New Session';

    this._openModal('modal-session-form');
    setTimeout(() => document.getElementById('sf-date')?.focus(), 100);
  }

  _submitSessionForm() {
    const series    = document.getElementById('sf-series')?.value || this._selectedSeries;
    const backdated = this._sfIsBackdated;

    if (!series) { this._toast('Please select a series', 'error'); return; }

    const date = document.getElementById('sf-date')?.value;
    if (!date) { this._toast('Please set a date', 'error'); return; }

    this._closeModal('modal-session-form');

    const roomCode = this._sessionRoomCode(series, date);

    if (backdated) {
      if (this.sessions.get(roomCode)) {
        this._toast('A session for this series on this date already exists', 'warn');
        location.hash = `#session-detail/${roomCode}`;
        return;
      }
      this.sessions.save({
        id: roomCode, label: series, series, date, roomCode,
        singers: [], bhajans: [],
        status: 'completed', isBackdated: true,
        createdAt: new Date().toISOString(),
        startTime: document.getElementById('sf-start-time')?.value || null,
        duration: null,
      }, { local: true });
      location.hash = `#session-detail/${roomCode}`;
    } else {
      // Live session
      if (this.sessions.get(roomCode)) {
        this._toast('A session for this series on this date already exists', 'warn');
        location.hash = `#session-detail/${roomCode}`;
        return;
      }

      this._startLiveSession({
        id: roomCode, label: series, series, date, roomCode,
        singers: [], bhajans: [],
        status: 'live', isBackdated: false,
        createdAt: new Date().toISOString(),
        startTime: document.getElementById('sf-start-time')?.value || null,
        duration: null,
      });
    }
  }

  // ─── Observer count helpers ───────────────────────────────────────────────

  _updateObserverCount(count) {
    const n     = count ?? this.live?.peerCount ?? 0;
    const label = `${n} observer${n !== 1 ? 's' : ''}`;
    const btn   = document.getElementById('btn-observer-count');
    if (btn) btn.textContent = label;
  }

  _renderObserverListBody(body) {
    const observers = this._liveObservers;
    if (!observers.length) {
      body.innerHTML = '<p class="observer-list-empty">No observers yet.</p>';
      return;
    }
    const now = Date.now();
    body.innerHTML = observers.map(o => {
      const displayName = o.name || o.email || 'Anonymous';
      const initials    = displayName.slice(0, 2).toUpperCase();
      const minutesAgo  = Math.max(0, Math.round((now - (o.joined || now)) / 60000));
      const joinedLabel = minutesAgo === 0 ? 'Just joined' : `${minutesAgo}m ago`;
      return `
        <div class="observer-list-item">
          <div class="observer-list-avatar">${escHtml(initials)}</div>
          <div class="observer-list-info">
            <div class="observer-list-name">${escHtml(displayName)}</div>
            ${o.email && o.name ? `<div class="observer-list-email">${escHtml(o.email)}</div>` : ''}
          </div>
          <div class="observer-list-time">${escHtml(joinedLabel)}</div>
        </div>`;
    }).join('');
  }

  _showObserverList() {
    const n     = this._liveObservers.length;
    const title = document.getElementById('mobservers-title');
    const body  = document.getElementById('mobservers-body');
    if (title) title.textContent = `Observers (${n})`;
    if (body)  this._renderObserverListBody(body);
    this._openModal('modal-observers');
  }

  // ─── Start Live Session ───────────────────────────────────────────────────

  _startLiveSession(sessionData, { resuming = false } = {}) {
    // Detach any existing connection without destroying its Firebase node,
    // so a backgrounded session stays open for collaborators to add bhajans.
    if (this.live) { this.live.detach(); this.live = null; }
    // Clear any stale offline banner left from the previous session. detach()/_cleanup()
    // removes the .info/connected listener but cannot call _handleConnectionChange(true),
    // so the class can linger and show the banner immediately when the new session renders.
    document.getElementById('session-content')?.classList.remove('session-offline');

    this.live = new LiveSession({
      onStateChange: (state) => {
        this.liveState = state;
        this._onLiveStateChange();
      },
      onPeerChange: (count) => this._updateObserverCount(count),
      onObserversChange: (observers) => {
        this._liveObservers = observers;
        // Refresh the popover if it's open
        const body = document.getElementById('mobservers-body');
        if (body) this._renderObserverListBody(body);
      },
      onConnectionChange: (isOnline) => this._handleConnectionChange(isOnline),
      onError: (msg) => this._toast(msg, 'error'),
    });

    const code = this.live.host(sessionData, sessionData.roomCode || null);
    sessionData.roomCode = code;
    // Preserve a snapshot's phase when resuming; only default to 'setup' for new sessions.
    if (!sessionData.phase) sessionData.phase = 'setup';

    this.liveState = { ...sessionData };
    this.sessions.saveDraft(this.liveState);

    location.hash = '#session';
    this._renderSession();
    if (!resuming) this._toast('Session started! Add bhajans then tap ▶ Start.', 'success');
  }

  _startPlaying() {
    const bhajans = this.liveState?.bhajans || [];
    if (!bhajans.length) {
      this._toast('Add at least one bhajan before starting', 'warn');
      return;
    }
    // Append the Aarati as the final navigable entry for play mode (stripped before save in _endSession/_exitPlay)
    const aarti = this.bhajans.getById(AARTI_ID);
    const hasAarti = bhajans.some(e => e.bhajan_id === AARTI_ID || _isAutoAarti(e));
    const aartiEntry = (aarti && !hasAarti) ? {
      id: genId('e'), bhajan_id: aarti.id, bhajan_title: aarti.title,
      bhajan_deity: aarti.deity, singers: null, pitch: null,
      pitch_indian: null, pitch_western: null, notes: null, addedAt: Date.now(),
      autoAarti: true,
    } : null;
    const newBhajans = aartiEntry ? [...bhajans, aartiEntry] : bhajans;
    const today = _localDate(new Date());
    const updated = { ...this.liveState, phase: 'playing', currentBhajan: newBhajans[0].id, startedAt: new Date().toISOString(), date: today, bhajans: newBhajans };
    this.liveState = updated;
    this.live.updateState(updated);
    this.sessions.saveDraft(updated);
    this._acquireWakeLock();
    this._renderSession();
  }

  _nextBhajan() {
    const bhajans = this.liveState?.bhajans || [];
    const currentIdx = bhajans.findIndex(e => e.id === this.liveState?.currentBhajan);
    const nextIdx = currentIdx + 1;
    if (nextIdx >= bhajans.length) return;
    const updated = { ...this.liveState, currentBhajan: bhajans[nextIdx].id };
    this.liveState = updated;
    this.live.updateState(updated);
    this.sessions.saveDraft(updated);
    this._renderSession();
    setTimeout(() => document.querySelector('.session-entry-current')?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 0);
  }

  _prevBhajan() {
    const bhajans = this.liveState?.bhajans || [];
    const currentIdx = bhajans.findIndex(e => e.id === this.liveState?.currentBhajan);
    if (currentIdx <= 0) return;
    const updated = { ...this.liveState, currentBhajan: bhajans[currentIdx - 1].id };
    this.liveState = updated;
    this.live.updateState(updated);
    this.sessions.saveDraft(updated);
    this._renderSession();
    setTimeout(() => document.querySelector('.session-entry-current')?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 0);
  }

  _exitPlay() {
    this._liveEditMode = false;
    const bhajans = (this.liveState?.bhajans || []).filter(e => !_isAutoAarti(e));
    const updated = { ...this.liveState, phase: 'setup', bhajans };
    this.liveState = updated;
    this.live.updateState(updated);
    this.sessions.saveDraft(updated);
    this._releaseWakeLock();
    this._renderSession();
  }

  async _resumeDraftSession(draft) {
    if (!await this.requireAuth('Sign in to resume your session')) return;
    const sessionData = { ...draft, status: 'live' };
    // Pass resuming:true so host() checks Firebase first and won't overwrite
    // participant edits. Phase and bhajans are delivered via onStateChange once
    // Firebase resolves; no manual updateState() call needed here.
    this._startLiveSession(sessionData, { resuming: true });
    this._toast('Session resumed', 'success');
  }

  _onLiveStateChange() {
    this._updateLiveRibbon();
    // If session view is active, re-render live portion
    if (document.getElementById('view-session').classList.contains('active')) {
      const el = document.getElementById('session-content');
      if (this.liveState) this._renderLiveSession(el);
    }
    if (this.live?.isHost && this.liveState) {
      // Don't persist ended state — clearDraft() already ran in _endSession(), and
      // Firebase's synchronous local echo from end()'s set() would otherwise
      // re-write the draft here before _endSession() nulls this.live.
      if (this.liveState.phase !== 'ended') {
        this.sessions.saveDraft(this.liveState);
      }
      if (this.liveState.phase === 'playing' && !this._wakeLock) this._acquireWakeLock();
    }
  }

  _handleConnectionChange(isOnline) {
    document.getElementById('session-content')?.classList.toggle('session-offline', !isOnline);
  }

  // ─── Wake Lock ────────────────────────────────────────────────────────────
  // Prevents device sleep during play mode so timers/MQTT stay active.

  async _acquireWakeLock() {
    if (!('wakeLock' in navigator)) return;
    this._releaseWakeLock(); // clear any previous lock first
    try {
      this._wakeLock = await navigator.wakeLock.request('screen');
      // Re-acquire after tab becomes visible (browser releases the lock on hide)
      this._wakeLockVis = async () => {
        if (document.visibilityState === 'visible' && this.liveState?.phase === 'playing') {
          await this._acquireWakeLock();
        }
      };
      document.addEventListener('visibilitychange', this._wakeLockVis);
    } catch {}
  }

  _releaseWakeLock() {
    if (this._wakeLockVis) {
      document.removeEventListener('visibilitychange', this._wakeLockVis);
      this._wakeLockVis = null;
    }
    this._wakeLock?.release().catch(() => {});
    this._wakeLock = null;
  }

  // ─── Join Session ─────────────────────────────────────────────────────────

  async _openJoinModal() {
    if (!await this.requireAuth('Sign in to join a session')) return;

    const select = document.getElementById('mjoin-series');
    const errEl  = document.getElementById('mjoin-fetch-error');
    select.innerHTML = '<option value="" disabled selected>Loading…</option>';
    errEl.style.display = 'none';
    document.getElementById('mjoin-date').value = todayISO();

    this._openModal('modal-join-session');
    setTimeout(() => select.focus(), 100);

    const series = await this._fetchKnownSeries();
    if (!series.length) {
      errEl.textContent = 'No series found yet. Ask the host for the session code.';
      errEl.style.display = '';
      select.innerHTML = '<option value="" disabled selected>No series available</option>';
    } else {
      this._populateSeriesSelect(select, series, false);
      errEl.style.display = 'none';
    }
  }

  _joinSession() {
    const series = document.getElementById('mjoin-series').value;
    const date   = document.getElementById('mjoin-date').value;

    if (!series) { this._toast('Please select a series', 'error'); return; }
    if (!date)   { this._toast('Please select a date', 'error'); return; }

    const code = this._sessionRoomCode(series, date);
    this._closeModal('modal-join-session');
    this._joinSessionWithCode(code);
  }

  async _joinSessionWithCode(code) {
    if (!await this.requireAuth('Sign in to join a session')) return;
    // Detach any existing connection without destroying its Firebase node
    if (this.live) { this.live.detach(); this.live = null; }

    const el = document.getElementById('session-content');
    el.innerHTML = `<div class="connecting-state">
      <div class="connecting-spinner"></div>
      <p>Connecting to session <strong>${escHtml(code)}</strong>…</p>
    </div>`;
    location.hash = '#session';

    const _exitObserver = () => {
      this.live = null;
      this.liveState = null;
      this._updateLiveRibbon();
      el.innerHTML = this._sessionHomeHTML(this.sessions.getDraft());
      this._bindSessionHome(this.sessions.getDraft());
    };

    this.live = new LiveSession({
      onStateChange: (state) => {
        if (state?.phase === 'ended') {
          this._toast('The bhajan session has ended.', 'info');
          _exitObserver();
          return;
        }
        this.liveState = state;
        this._updateLiveRibbon();
        if (document.getElementById('view-session').classList.contains('active')) {
          this._renderLiveSession(el);
        }
      },
      onPeerChange: () => {},
      onConnectionChange: (isOnline) => this._handleConnectionChange(isOnline),
      onError: (msg) => this._toast(msg, 'error'),
    });

    try {
      const user = this.auth?.currentUser;
      await this.live.join(code, {
        uid:   user?.uid     || null,
        email: user?.email   || null,
        name:  this._userProfile?.singerName || user?.displayName || null,
      });
    } catch (err) {
      this._toast(err.message, 'error');
      this.live?.leave();
      this.live = null;
      el.innerHTML = this._sessionHomeHTML(this.sessions.getDraft());
      this._bindSessionHome(this.sessions.getDraft());
    }
  }

  // ─── Add Bhajan Modal ─────────────────────────────────────────────────────

  async _openAddBhajanModal(preselect = null) {
    if (!await this.requireAuth('Sign in to add bhajans')) return;
    this._mabSelected = preselect || null;
    this._mabStep = preselect ? 2 : 1;

    document.getElementById('mab-search').value = '';
    document.getElementById('mab-notes').value = '';
    document.getElementById('mab-pitch').value = '';
    document.getElementById('mab-pitch-indian').value = '';
    document.getElementById('mab-pitch-western').value = '';
    document.getElementById('mab-pitch-hint').textContent = '';
    document.getElementById('pitch-suggestions-wrap')?.classList.add('hidden');
    document.getElementById('pitch-or-divider')?.classList.add('hidden');
    this._clearPitchSuggActive();

    // Populate singer autocomplete: session bhajan singers first, then all historical
    this._mabSingers = [];
    this._mabRenderSingerChips();
    const sessionSingers = new Set((this.liveState?.bhajans || []).flatMap(e => e.singers || (e.singer ? [e.singer] : [])));
    const allSingers = this.sessions.allSingerNames?.() || [];
    // Deduplicate by canonical name, prefer canonical form in suggestions
    const seenCanon = new Set();
    const suggestions = [];
    for (const n of [...sessionSingers, ...allSingers.filter(n => !sessionSingers.has(n))]) {
      const canon = this._canonName(n);
      if (!seenCanon.has(canon)) { seenCanon.add(canon); suggestions.push(canon); }
    }
    this._mabSuggestions = suggestions;
    document.getElementById('mab-singer-list').innerHTML =
      suggestions.map(s => `<option value="${escHtml(s)}">`).join('');

    // Singer dropdown: all known singers
    const singerSel = document.getElementById('mab-singer-select');
    if (singerSel) {
      singerSel.innerHTML = `<option value="">Select singer…</option>` +
        suggestions.map(n => `<option value="${escHtml(n)}">${escHtml(n)}</option>`).join('');
      singerSel.value = '';
    }

    // Auto-add the logged-in user's singer name as the first chip
    const mySingerName = this._userProfile?.singerName;
    if (mySingerName && !this._mabSingers.includes(mySingerName)) {
      this._mabSingers.push(mySingerName);
      this._mabRenderSingerChips();
      this._mabUpdatePitchHint?.();
      this._mabUpdateSuggChips?.();
    }

    if (preselect) {
      this._mabShowStep2(preselect);
    } else {
      this._mabGoStep(1);
      this._mabSearch('');
    }

    this._openModal('modal-add-bhajan');
    if (!preselect) setTimeout(() => document.getElementById('mab-search').focus(), 100);
  }

  _mabGoStep(step) {
    this._mabStep = step;
    const s1 = document.getElementById('mab-step-search');
    const s2 = document.getElementById('mab-step-details');
    const backBtn = document.getElementById('btn-mab-back');
    const addBtn  = document.getElementById('btn-mab-add');

    if (step === 1) {
      s1.classList.remove('hidden');
      s2.classList.add('hidden');
      backBtn.classList.add('hidden');
      addBtn.classList.add('hidden');
      this._mabSelected = null;
    } else {
      s1.classList.add('hidden');
      s2.classList.remove('hidden');
      backBtn.classList.remove('hidden');
      addBtn.classList.remove('hidden');
    }
  }

  _mabSearch(q) {
    const query = q !== undefined ? q : document.getElementById('mab-search').value;
    const results = this.bhajans.search(query).slice(0, 50);
    const el = document.getElementById('mab-search-results');
    if (!results.length) {
      el.innerHTML = `<div class="empty-state" style="padding:1rem 0"><p class="text-muted">No results</p></div>`;
      return;
    }
    el.innerHTML = results.map(b => this._bhajanItemHTML(b)).join('');
    el.querySelectorAll('.bhajan-item').forEach(item => {
      item.addEventListener('click', () => {
        const b = this.bhajans.getById(item.dataset.id);
        if (b) this._mabShowStep2(b);
      });
    });
  }

  _mabShowStep2(b) {
    this._mabSelected = b;
    this._mabGoStep(2);

    document.getElementById('mab-selected-info').innerHTML = `
      <div class="mab-sel-title">${escHtml(b.title)}</div>
      <div class="mab-sel-meta">${escHtml([b.deity, b.language, b.tempo].filter(Boolean).join(' · '))}</div>`;

    // Deity / duplicate hint
    const existing = this.liveState?.bhajans || [];
    const hintEl = document.getElementById('mab-session-hint');
    if (existing.some(e => e.bhajan_id === b.id)) {
      hintEl.innerHTML = `<div class="mab-hint mab-hint-error">${ICONS.xCircle} Already in this session</div>`;
    } else {
      const deities = b.deity ? b.deity.split(/[,/]/).map(d => d.trim()).filter(Boolean) : [];
      const sameCount = deities.length ? existing.filter(e =>
        e.bhajan_deity && deities.some(d =>
          e.bhajan_deity.split(/[,/]/).map(x => x.trim()).includes(d)
        )
      ).length : 0;
      const isGanesha = deities.some(d => d.toLowerCase() === 'ganesha');
      if (isGanesha && sameCount > 0) {
        hintEl.innerHTML = `<div class="mab-hint mab-hint-warn">${ICONS.warning} ${sameCount} Ganesha bhajan${sameCount > 1 ? 's' : ''} already in session — add only if intentional</div>`;
      } else if (sameCount > 0) {
        const label = deities.join(', ');
        hintEl.innerHTML = `<div class="mab-hint mab-hint-info">${ICONS.info} ${sameCount} ${label} bhajan${sameCount > 1 ? 's' : ''} already in session</div>`;
      } else {
        hintEl.innerHTML = '';
      }
    }

    // Set pitch buttons labels (show Indian · Western · Scale)
    const scaleSuffix = b.scale ? ` · ${b.scale}` : '';
    const gpLabel = b.gents_pitch_indian
      ? `${b.gents_pitch_indian} · ${b.gents_pitch_western}${scaleSuffix}`
      : (b.gents_pitch ? b.gents_pitch.split('/')[0].trim() : '');
    const lpLabel = b.ladies_pitch_indian
      ? `${b.ladies_pitch_indian} · ${b.ladies_pitch_western}${scaleSuffix}`
      : (b.ladies_pitch ? b.ladies_pitch.split('/')[0].trim() : '');
    document.getElementById('btn-pitch-gents').textContent = gpLabel ? `G: ${gpLabel}` : 'Gents';
    document.getElementById('btn-pitch-ladies').textContent = lpLabel ? `L: ${lpLabel}` : 'Ladies';
    document.getElementById('btn-pitch-gents').style.display = b.gents_pitch ? '' : 'none';
    document.getElementById('btn-pitch-ladies').style.display = b.ladies_pitch ? '' : 'none';
    const hasAnySugg = !!(b.gents_pitch || b.ladies_pitch);
    document.getElementById('pitch-suggestions-wrap')?.classList.toggle('hidden', !hasAnySugg);
    document.getElementById('pitch-or-divider')?.classList.toggle('hidden', !hasAnySugg);

    this._mabUpdatePitchHint();
  }

  // Set all three pitch fields (combined, Indian, Western) from a combined string
  _setMabPitch(combined) {
    const p = pitchByCombined(combined);
    document.getElementById('mab-pitch').value         = p?.combined || combined || '';
    document.getElementById('mab-pitch-indian').value  = p?.indian   || combined.split(' / ')[0]?.trim() || '';
    document.getElementById('mab-pitch-western').value = p?.western  || combined.split(' / ')[1]?.trim() || '';
  }

  _setPitchSuggActive(which) {
    document.getElementById('btn-pitch-gents')?.classList.toggle('pitch-sugg-active', which === 'gents');
    document.getElementById('btn-pitch-ladies')?.classList.toggle('pitch-sugg-active', which === 'ladies');
  }

  _clearPitchSuggActive() {
    document.getElementById('btn-pitch-gents')?.classList.remove('pitch-sugg-active');
    document.getElementById('btn-pitch-ladies')?.classList.remove('pitch-sugg-active');
  }

  _mabAddSingerFromInput() {
    const inp = document.getElementById('mab-singer');
    const name = inp.value.trim();
    if (name && !this._mabSingers.includes(name)) {
      this._mabSingers.push(name);
      this._mabRenderSingerChips();
      this._mabUpdatePitchHint();
      this._mabUpdateSuggChips();
    }
    inp.value = '';
    inp.focus();
  }

  _mabRenderSingerChips() {
    const box = document.getElementById('mab-singers-box');
    const inp = document.getElementById('mab-singer');
    if (!box || !inp) return;
    box.querySelectorAll('.singer-chip-sm').forEach(c => c.remove());
    for (const name of this._mabSingers) {
      const chip = document.createElement('span');
      chip.className = 'singer-chip-sm';
      chip.innerHTML = `${escHtml(name)}<button type="button" class="chip-x" aria-label="Remove ${escHtml(name)}">×</button>`;
      chip.querySelector('.chip-x').addEventListener('click', () => {
        this._mabSingers = this._mabSingers.filter(n => n !== name);
        this._mabRenderSingerChips();
        this._mabUpdatePitchHint();
        this._mabUpdateSuggChips();
      });
      box.insertBefore(chip, inp);
    }
    inp.placeholder = this._mabSingers.length ? 'Add another…' : 'Or type a new name…';
  }

  _mabUpdateSuggChips() {
    const singerSel = document.getElementById('mab-singer-select');
    if (singerSel) {
      [...singerSel.options].forEach(opt => {
        if (opt.value) opt.disabled = this._mabSingers.includes(opt.value);
      });
    }
  }

  _mabUpdatePitchHint() {
    const singer = this._mabSingers[0] || null;
    const b = this._mabSelected;
    const hintEl   = document.getElementById('mab-pitch-hint');
    const combined = document.getElementById('mab-pitch').value;

    if (singer && b) {
      const prevPitch = this.sessions.singerBhajanPitch(singer, b.id);
      if (prevPitch) {
        this._setMabPitch(prevPitch);
        hintEl.textContent = `↺ ${singer} sang this at ${prevPitch} before`;
        return;
      }
      const usual = this.sessions.singerUsualPitch(singer);
      if (usual) {
        hintEl.innerHTML = `${ICONS.bulb} ${escHtml(singer)}'s usual pitch: ${escHtml(usual)}`;
        if (!combined) this._setMabPitch(usual);
        return;
      }
    }
    hintEl.textContent = '';
    if (!combined && b?.gents_pitch) { this._setMabPitch(b.gents_pitch); this._setPitchSuggActive('gents'); }
  }

  async _mabConfirmAdd() {
    const b = this._mabSelected;
    if (!b) return;

    const allBhajans = this.liveState?.bhajans || [];
    // Strip Aarti for duplicate/sequencing checks; it gets re-appended after insertion
    const aartiEntry = allBhajans.find(_isAutoAarti);
    const existing = aartiEntry ? allBhajans.filter(e => !_isAutoAarti(e)) : allBhajans;

    // Hard block: same bhajan already in session
    if (existing.some(e => e.bhajan_id === b.id)) {
      this._toast(`"${b.title}" is already in this session`, 'error');
      return;
    }

    // Ganesha warning: confirm before adding a second+ Ganesha bhajan
    const deities = b.deity ? b.deity.split(/[,/]/).map(d => d.trim()) : [];
    if (deities.some(d => d.toLowerCase() === 'ganesha')) {
      const ganeshCount = existing.filter(e =>
        e.bhajan_deity && e.bhajan_deity.split(/[,/]/).map(x => x.trim()).some(d => d.toLowerCase() === 'ganesha')
      ).length;
      if (ganeshCount > 0 && !await this._confirm(
        'Another Ganesha bhajan?',
        `There ${ganeshCount === 1 ? 'is' : 'are'} already ${ganeshCount} Ganesha bhajan${ganeshCount > 1 ? 's' : ''} in this session.`,
        'Add Anyway'
      )) {
        return;
      }
    }

    // Flush any name still typed but not yet chip-added
    const typedName = document.getElementById('mab-singer').value.trim();
    if (typedName && !this._mabSingers.includes(typedName)) this._mabSingers.push(typedName);

    if (!this._mabSingers.length) {
      this._toast('Singer name is required', 'error');
      document.getElementById('mab-singer').focus();
      return;
    }

    const singers = [...this._mabSingers];
    const pitch  = document.getElementById('mab-pitch').value.trim();
    const notes  = document.getElementById('mab-notes').value.trim();
    const { pitch_indian, pitch_western } = splitPitchCombined(pitch);

    const entry = {
      id: genId('e'),
      bhajan_id:    b.id,
      bhajan_title: b.title,
      bhajan_deity: b.deity,
      singers:       singers,
      pitch:         pitch || null,
      pitch_indian:  pitch_indian || null,
      pitch_western: pitch_western || null,
      notes:         notes || null,
      addedAt:       Date.now(),
    };

    const inserted = this._insertWithSequencing(existing, entry, b);
    // Re-append Aarti at the end so it always stays last during play mode —
    // unless the Aarati itself was just added on purpose (no second copy)
    const newBhajans = aartiEntry && b.id !== AARTI_ID ? [...inserted, aartiEntry] : inserted;

    const updated = { ...this.liveState, bhajans: newBhajans };
    this._applyLiveEdit(updated, { type: 'add-bhajan', entry });
    this._closeModal('modal-add-bhajan');
    this._renderSession();
    this._toast(`Added: ${b.title}`, 'success');
  }

  // ─── Live edit helper ─────────────────────────────────────────────────────

  _applyLiveEdit(updatedState, _action) {
    this.liveState = updatedState;
    this.live?.updateState(updatedState);
    if (this.live?.isHost) {
      this.sessions.saveDraft(updatedState);
    } else if (this.live && !this.live.isHost) {
      // Save an observer bookmark so the session appears in My Sessions even if
      // the observer didn't join explicitly (e.g. they joined then navigated away).
      this._saveObserverBookmark(updatedState);
    }
  }

  // ─── Remove / set current bhajan ─────────────────────────────────────────

  _removeBhajanEntry(entryId) {
    if (!entryId) { console.warn('[MM] delete: no entryId'); return; }
    if (!this.liveState) { console.warn('[MM] delete: no liveState'); return; }
    if (this.liveState.phase === 'playing') { console.warn('[MM] delete: phase is playing'); return; }
    const bhajans = this.liveState.bhajans;
    console.log('[MM] delete state:', { phase: this.liveState.phase, bhajansType: Array.isArray(bhajans) ? 'array' : typeof bhajans, count: Array.isArray(bhajans) ? bhajans.length : Object.keys(bhajans || {}).length, ids: Array.isArray(bhajans) ? bhajans.map(b => b.id) : Object.values(bhajans || {}).map(b => b.id), entryId });
    const bhajansArr = Array.isArray(bhajans) ? bhajans : Object.values(bhajans || {});
    if (!bhajansArr.some(e => e.id === entryId)) { console.warn('[MM] delete: entryId not found in bhajans'); return; }
    const updated = {
      ...this.liveState,
      bhajans: bhajansArr.filter(e => e.id !== entryId),
      currentBhajan: this.liveState.currentBhajan === entryId ? null : (this.liveState.currentBhajan ?? null),
    };
    console.log('[MM] delete: applying edit, new bhajans count:', updated.bhajans.length);
    this._applyLiveEdit(updated, { type: 'remove-bhajan', entryId });
    this._renderSession();
  }


  // ─── End / Discard Session ────────────────────────────────────────────────

  async _confirmEndSession() {
    if (!await this._warnNoPat('This session')) return;
    const bhCount = (this.liveState?.bhajans || []).length;
    if (!await this._confirm(
      'End session?',
      `${bhCount} bhajan${bhCount !== 1 ? 's' : ''} will be saved to history.`,
      'End Session'
    )) return;
    this._endSession();
  }

  _backgroundSession({ silent = false } = {}) {
    const label    = this.liveState?.label || 'Session';
    const roomCode = this.live?.roomCode;
    const series   = this.liveState?.series || null;
    const date     = this.liveState?.date || todayISO();
    const isHost   = this.live?.isHost ?? true; // capture before this.live is nulled
    // Snapshot the current state so Resume can seed the local view before Firebase replies.
    const snapshot = this.liveState ? { ...this.liveState } : null;

    this.live?.detach();
    this.live = null;
    this.liveState = null;
    this._updateLiveRibbon();

    // Track so the session can be resumed or discarded later even after the
    // localStorage draft is overwritten by a new session.
    if (roomCode) {
      this._bgSessions = this._bgSessions.filter(s => s.roomCode !== roomCode);
      this._bgSessions.unshift({ roomCode, label, series, date, isHost, snapshot });
      this._saveBgSessions();
    }
    // Clear the draft so a stale localStorage entry doesn't trigger the
    // "was not ended" confirm when starting a new session. Resume rebuilds
    // from Firebase via _resumeBgSession(), so the draft is not needed.
    this.sessions.clearDraft();

    document.getElementById('bnav-session-icon').classList.remove('is-live');
    if (!silent) {
      this._renderSession();
      this._toast(`"${label}" is open — others can add bhajans via Live Now`);
    }
  }

  _saveBgSessions() {
    if (this._bgSessions.length > 10) this._bgSessions = this._bgSessions.slice(0, 10);
    try { localStorage.setItem('mm-bg-sessions', JSON.stringify(this._bgSessions)); } catch {}
    this._updateBgBadge();
  }

  async _cleanupExpiredBgSessions() {
    if (!this._bgSessions.length) return;
    // Keep sessions within the Live Now probe window (yesterday through +6 days).
    // Anything older than 2 days ago is outside the window and can never be
    // discovered or joined — remove its Firebase node to prevent orphans.
    const cutoffDate = new Date();
    cutoffDate.setDate(cutoffDate.getDate() - 2);
    const cutoff = _localDate(cutoffDate);
    // Entries without a date are also treated as expired (no way to verify they're current).
    const expired = this._bgSessions.filter(s => !s.date || s.date < cutoff);
    if (!expired.length) return;
    this._bgSessions = this._bgSessions.filter(s => s.date && s.date >= cutoff);
    this._saveBgSessions();
    // Only clean up Firebase nodes for host-owned sessions; observer entries don't own the node.
    await Promise.allSettled(expired.filter(s => s.isHost !== false).map(s => LiveSession.cleanupOrphan(s.roomCode)));
  }

  async _resumeBgSession(roomCode) {
    const entry = this._bgSessions.find(s => s.roomCode === roomCode);
    if (!entry) return;
    if (!await this.requireAuth('Sign in to resume your session')) return;
    // Seed from the snapshot so the UI is populated immediately; Firebase then
    // overwrites with authoritative state once the connection is established.
    const sessionData = entry.snapshot ? { ...entry.snapshot } : {
      id: entry.roomCode,
      roomCode: entry.roomCode,
      label: entry.label,
      series: entry.series,
      date: entry.date,
      status: 'live',
      phase: 'setup',
      bhajans: [],
    };
    // Remove from background list — it becomes the foreground session, so the
    // badge count must not include it (avoids red dot + count clashing on the tab).
    this._bgSessions = this._bgSessions.filter(s => s.roomCode !== roomCode);
    this._saveBgSessions();
    this._startLiveSession(sessionData, { resuming: true });
    this._toast('Session resumed', 'success');
  }

  async _discardBgSession(roomCode) {
    const entry = this._bgSessions.find(s => s.roomCode === roomCode);
    if (!entry) return;
    const label = entry.label || 'this session';
    if (!await this._confirm(
      `Discard "${label}"?`,
      'This will close the session for all collaborators. Bhajans will not be saved.',
      'Discard', { danger: true }
    )) return;
    this._bgSessions = this._bgSessions.filter(s => s.roomCode !== roomCode);
    this._saveBgSessions();
    // Only the host owns the Firebase node; observers must never destroy it.
    if (entry.isHost !== false) LiveSession.cleanupOrphan(roomCode).catch(() => {});
    this._renderSession();
    this._toast(`"${label}" discarded`);
  }

  async _discardDraftFromHome(draft) {
    if (!draft) return;
    const label = draft.label || 'this session';
    const bhCount = (draft.bhajans || []).length;
    const body = bhCount
      ? `${bhCount} bhajan${bhCount !== 1 ? 's' : ''} will not be saved.`
      : 'Nothing will be saved.';
    if (!await this._confirm(`Discard "${label}"?`, body, 'Discard', { danger: true })) return;
    this.sessions.clearDraft();
    this._bgSessions = (this._bgSessions || []).filter(s => s.roomCode !== draft.roomCode);
    this._saveBgSessions();
    LiveSession.cleanupOrphan(draft.roomCode).catch(() => {});
    this._renderSession();
    this._toast(`"${label}" discarded`);
  }

  async _discardSession() {
    const label         = this.liveState?.label || 'this session';
    if (!await this._confirm(`Discard "${label}"?`, 'Nothing will be saved.', 'Discard', { danger: true })) return;

    const discardedCode = this.liveState?.roomCode;
    this.sessions.clearDraft();
    this._releaseWakeLock();
    this.live?.leave();
    this.live = null;
    this.liveState = null;

    if (discardedCode) {
      this._bgSessions = this._bgSessions.filter(s => s.roomCode !== discardedCode);
      this._saveBgSessions();
    }

    document.getElementById('bnav-session-icon').classList.remove('is-live');
    location.hash = '#dashboard';
    this._toast('Session discarded');
  }

  _endSession() {
    const startTs   = this.liveState.startedAt || this.liveState.createdAt;
    const started   = startTs ? new Date(startTs) : null;
    const duration  = started ? Math.round((Date.now() - started.getTime()) / 1000) : null;
    const endedCode = this.liveState.roomCode;

    const bhajans = (this.liveState.bhajans || []).filter(e => !_isAutoAarti(e));
    const singers = [...new Set(bhajans.flatMap(e => e.singers || (e.singer ? [e.singer] : [])))];

    const finalSession = {
      ...this.liveState,
      bhajans,
      singers,
      status: 'completed',
      endedAt: new Date().toISOString(),
      duration,
    };

    this.sessions.save(finalSession);
    this.sessions.commitNow?.('End bhajan session');
    this.sessions.clearDraft();

    this._releaseWakeLock();
    this.live?.end(); // broadcasts 'ended' to observers before leaving
    this.live = null;
    this.liveState = null;

    if (endedCode) {
      this._bgSessions = this._bgSessions.filter(s => s.roomCode !== endedCode);
      this._saveBgSessions();
    }

    document.getElementById('bnav-session-icon').classList.remove('is-live');

    this._renderSessionEndSummary(finalSession);
  }

  _renderSessionEndSummary(s) {
    const el = document.getElementById('session-content');
    el.innerHTML = `
      <div class="session-end-card">
        <div class="session-end-icon">${ICONS.musicLg}</div>
        <div class="session-end-title">${escHtml(s.label || 'Bhajan Session')} Completed</div>
        <div class="text-muted text-small">${formatDate(s.date)}</div>
        <div class="session-end-stats">
          <div><div class="end-stat-num">${(s.bhajans || []).length}</div><div class="end-stat-label">Bhajans</div></div>
          ${s.singers?.length ? `<div><div class="end-stat-num">${s.singers.length}</div><div class="end-stat-label">Singers</div></div>` : ''}
          ${s.duration ? `<div><div class="end-stat-num">${this._formatDuration(s.duration)}</div><div class="end-stat-label">Duration</div></div>` : ''}
        </div>
        <button class="btn btn-primary" onclick="location.hash='#session-detail/${s.id}'">View Session →</button>
      </div>`;
  }

  // ─── Backdated Session ────────────────────────────────────────────────────

  _openBackdatedEntry(sessionData) {
    // Open session detail directly in "edit" mode so user can add bhajans
    // We save the session immediately and open its detail
    this.sessions.save(sessionData, { local: true });
    location.hash = `#session-detail/${sessionData.id}`;
    this._toast('Session created. Add bhajans below.', 'success');
  }

  // ─── History ──────────────────────────────────────────────────────────────

  _renderHistory() {
    const titleEl = document.querySelector('#view-history .page-title');
    if (titleEl) titleEl.textContent = this._selectedSeries ? `${this._selectedSeries} — History` : 'Session History';
    const backBtn = document.getElementById('btn-history-back');
    if (backBtn) backBtn.innerHTML = this._historyBackTo === '#session'
      ? `${ICONS.chevronLeft}Sessions`
      : `${ICONS.chevronLeft}Dashboard`;

    const all = this.sessions.activeAll();
    const el  = document.getElementById('history-list');

    if (!all.length) {
      el.innerHTML = `<div class="empty-state"><div class="empty-icon">${ICONS.calendarLg}</div>
        <p>No sessions recorded yet.</p></div>`;
      return;
    }

    // Group by month
    const byMonth = {};
    for (const s of all) {
      const m = monthLabel(s.date);
      if (!byMonth[m]) byMonth[m] = [];
      byMonth[m].push(s);
    }

    el.innerHTML = Object.entries(byMonth).map(([month, sessions]) => `
      <div class="history-month">${month}</div>
      ${sessions.map(s => this._sessionCardHTML(s)).join('')}
    `).join('');

    el.querySelectorAll('.session-card').forEach(card => {
      card.addEventListener('click', e => {
        if (e.target.closest('a')) return;
        location.hash = `#session-detail/${card.dataset.id}`;
      });
    });
  }

  // ─── Inline pitch edit ───────────────────────────────────────────────────

  _pitchIndianOptionsHTML(current = '') {
    const mk = (p) => `<option${p.indian === current ? ' selected' : ''}>${escHtml(p.indian)}</option>`;
    const pancham = PITCH_OPTIONS.filter(p => p.series === 'Pancham').map(mk).join('');
    const madhyam = PITCH_OPTIONS.filter(p => p.series === 'Madhyam').map(mk).join('');
    return `<option value="">Indian…</option><optgroup label="Pancham">${pancham}</optgroup><optgroup label="Madhyam">${madhyam}</optgroup>`;
  }

  _pitchWesternOptionsHTML(current = '') {
    const notes = ['C','C#','D','D#','E','F','F#','G','G#','A','A#','B'];
    return `<option value="">Western…</option>` +
      notes.map(n => `<option${n === current ? ' selected' : ''}>${escHtml(n)}</option>`).join('');
  }

  _inlinePitchEdit(triggerEl, entryId, mode) {
    const entries = mode === 'live'
      ? (this.liveState?.bhajans || [])
      : (this.sessions.get(this._detailSessionId)?.bhajans || []);
    const entry = entries.find(e => e.id === entryId);
    if (!entry) return;

    const currentP = pitchByCombined(entry.pitch || '') || null;

    const container = document.createElement('div');
    container.className = 'pitch-inline-dual';

    const indianSel = document.createElement('select');
    indianSel.className = 'pitch-inline-select form-input';
    indianSel.innerHTML = this._pitchIndianOptionsHTML(currentP?.indian || '');

    const westernSel = document.createElement('select');
    westernSel.className = 'pitch-inline-select form-input';
    westernSel.innerHTML = this._pitchWesternOptionsHTML(currentP?.western || '');

    container.append(indianSel, westernSel);
    triggerEl.replaceWith(container);
    indianSel.focus();

    const save = () => {
      const p = pitchByIndian(indianSel.value);
      const newPitch   = p?.combined || null;
      const newIndian  = p?.indian   || null;
      const newWestern = p?.western  || null;
      if (mode === 'live') {
        const updated = {
          ...this.liveState,
          bhajans: (this.liveState.bhajans || []).map(e =>
            e.id === entryId ? { ...e, pitch: newPitch, pitch_indian: newIndian, pitch_western: newWestern } : e),
        };
        this._applyLiveEdit(updated, { type: 'update-pitch', entryId, pitch: newPitch, pitch_indian: newIndian, pitch_western: newWestern });
        this._renderSession();
      } else {
        const session = this.sessions.get(this._detailSessionId);
        if (!session) return;
        const updated = {
          ...session,
          bhajans: session.bhajans.map(e =>
            e.id === entryId ? { ...e, pitch: newPitch, pitch_indian: newIndian, pitch_western: newWestern } : e),
        };
        this.sessions.save(updated, { local: true });
        this._renderSessionDetail(this._detailSessionId);
      }
    };

    // Indian → auto-set Western → save
    indianSel.addEventListener('change', () => {
      const p = pitchByIndian(indianSel.value);
      westernSel.value = p?.western || '';
      save();
    });

    // Western → keep current series → auto-set Indian → save
    westernSel.addEventListener('change', () => {
      const series = pitchByIndian(indianSel.value)?.series || 'Pancham';
      const p = pitchByWestern(westernSel.value, series);
      if (p) { indianSel.value = p.indian; save(); }
    });

    // Escape: cancel without saving
    container.addEventListener('keydown', ev => {
      if (ev.key === 'Escape') container.replaceWith(triggerEl);
    });

    // Blur away from the whole container: cancel
    container.addEventListener('focusout', () => {
      setTimeout(() => { if (!container.contains(document.activeElement)) container.replaceWith(triggerEl); }, 0);
    });
  }

  // ─── Inline notes edit ────────────────────────────────────────────────────

  _inlineNotesEdit(triggerEl, entryId, mode) {
    const entries = mode === 'live'
      ? (this.liveState?.bhajans || [])
      : (this.sessions.get(this._detailSessionId)?.bhajans || []);
    const entry = entries.find(e => e.id === entryId);
    if (!entry) return;

    const inp = document.createElement('input');
    inp.type = 'text';
    inp.className = 'notes-inline-input form-input';
    inp.value = entry.notes || '';
    inp.placeholder = 'Add notes…';

    triggerEl.replaceWith(inp);
    inp.focus();
    inp.select();

    const save = () => {
      const newNotes = inp.value.trim() || null;
      if (mode === 'live') {
        const updated = {
          ...this.liveState,
          bhajans: (this.liveState.bhajans || []).map(e =>
            e.id === entryId ? { ...e, notes: newNotes } : e),
        };
        this._applyLiveEdit(updated, { type: 'update-notes', entryId, notes: newNotes });
        this._renderSession();
      } else {
        const session = this.sessions.get(this._detailSessionId);
        if (!session) return;
        const updated = {
          ...session,
          bhajans: session.bhajans.map(e =>
            e.id === entryId ? { ...e, notes: newNotes } : e),
        };
        this.sessions.save(updated, { local: true });
        this._renderSessionDetail(this._detailSessionId);
      }
    };

    let done = false;
    inp.addEventListener('keydown', ev => {
      if (ev.key === 'Enter')  inp.blur(); // blur saves
      if (ev.key === 'Escape') { done = true; inp.replaceWith(triggerEl); }
    });
    inp.addEventListener('blur', () => { if (!done) { done = true; save(); } });
  }

  // ─── Inline date edit ────────────────────────────────────────────────────

  _inlineDateEdit(triggerEl, sessionId) {
    const session = this.sessions.get(sessionId);
    if (!session) return;

    const inp = document.createElement('input');
    inp.type = 'date';
    inp.className = 'notes-inline-input form-input';
    inp.value = session.date;
    inp.max = todayISO();

    triggerEl.replaceWith(inp);
    inp.focus();

    const save = () => {
      const newDate = inp.value;
      if (!newDate || newDate === session.date) {
        inp.replaceWith(triggerEl);
        return;
      }
      if (newDate > todayISO()) {
        this._toast('Date cannot be in the future', 'warn');
        inp.replaceWith(triggerEl);
        return;
      }
      const isNowBackdated = newDate < todayISO();
      const updated = { ...session, date: newDate, isBackdated: isNowBackdated };
      this.sessions.save(updated, { local: true });
      this._renderSessionDetail(sessionId);
      this._toast('Session date updated', 'success');
    };

    let done = false;
    // A date typed by keyboard fires 'change' on every digit (each partial entry is
    // a valid date), so wait for Enter / blur then; a picked date saves at once.
    let typing = false;
    inp.addEventListener('change', () => { if (!done && !typing) { done = true; save(); } });
    inp.addEventListener('keydown', ev => {
      typing = true;
      if (ev.key === 'Enter')  inp.blur(); // blur saves
      if (ev.key === 'Escape') { done = true; inp.replaceWith(triggerEl); }
    });
    inp.addEventListener('blur', () => { if (!done) { done = true; save(); } });
  }

  // ─── Inline singer edit ───────────────────────────────────────────────────

  _inlineSingerEdit(triggerEl, entryId, mode) {
    const entries = mode === 'live'
      ? (this.liveState?.bhajans || [])
      : (this.sessions.get(this._detailSessionId)?.bhajans || []);
    const entry = entries.find(e => e.id === entryId);
    if (!entry) return;

    const currentSingers = entry.singers || (entry.singer ? [entry.singer] : []);

    const inp = document.createElement('input');
    inp.type = 'text';
    inp.className = 'notes-inline-input form-input';
    inp.value = currentSingers.join(', ');
    inp.placeholder = 'Singer(s), comma-separated…';

    triggerEl.replaceWith(inp);
    inp.focus();
    inp.select();

    const save = () => {
      const newSingers = inp.value.split(',').map(s => s.trim()).filter(Boolean);
      if (mode === 'live') {
        const updated = {
          ...this.liveState,
          bhajans: (this.liveState.bhajans || []).map(e =>
            e.id === entryId ? { ...e, singers: newSingers.length ? newSingers : null } : e),
        };
        this._applyLiveEdit(updated, { type: 'update-singers', entryId, singers: newSingers });
        this._renderSession();
      } else {
        const session = this.sessions.get(this._detailSessionId);
        if (!session) return;
        const updated = {
          ...session,
          bhajans: session.bhajans.map(e =>
            e.id === entryId ? { ...e, singers: newSingers.length ? newSingers : null } : e),
        };
        this.sessions.save(updated, { local: true });
        this._renderSessionDetail(this._detailSessionId);
      }
    };

    let done = false;
    inp.addEventListener('keydown', ev => {
      if (ev.key === 'Enter')  inp.blur(); // blur saves
      if (ev.key === 'Escape') { done = true; inp.replaceWith(triggerEl); }
    });
    inp.addEventListener('blur', () => { if (!done) { done = true; save(); } });
  }

  // ─── Session Detail ───────────────────────────────────────────────────────

  _renderSessionDetail(id) {
    if (id !== this._detailSessionId) { this._detailEditMode = false; this._detailEditSnapshot = null; }
    this._detailSessionId = id;
    const s = this.sessions.get(id);
    if (!s) {
      document.getElementById('session-detail-content').innerHTML =
        `<div class="empty-state"><p>Session not found</p></div>`;
      return;
    }

    const canEdit   = s.status === 'completed' || s.isBackdated;
    const hasPat    = this.sessions instanceof GitHubStore;
    const isEditMode = canEdit && this._detailEditMode;

    const _bCount = (s.bhajans || []).length;
    const _MAX_AVS = 8;
    const _singers = s.singers || [];
    const _shownSingers = _singers.slice(0, _MAX_AVS);
    const _extraSingers = _singers.length - _MAX_AVS;
    const _singerStackHTML = _singers.length ? `
      <div class="sdh-singer-stack">
        ${_shownSingers.map(name => `<button class="sdh-avatar" data-singer="${escHtml(name)}" title="${escHtml(name)}" aria-label="View ${escHtml(name)}">${escHtml(name[0]?.toUpperCase() || '?')}</button>`).join('')}
        ${_extraSingers > 0 ? `<span class="sdh-avatar sdh-avatar-more" title="${escHtml(_singers.slice(_MAX_AVS).join(', '))}">+${_extraSingers}</span>` : ''}
      </div>` : '';

    document.getElementById('session-detail-content').innerHTML = `
      <div class="session-detail-header">
        <div class="sdh-top">
          <div class="session-detail-title">${escHtml(s.label || 'Bhajan Session')}</div>
          <div class="sdh-more-wrap">
            <button class="sdh-more-btn" id="btn-detail-more" aria-label="More options">···</button>
            <div class="sdh-more-menu" id="sdh-more-menu">
              <button class="sdh-more-item sdh-more-danger" id="btn-detail-delete">Delete session</button>
            </div>
          </div>
        </div>
        <div class="sdh-meta">
          <span class="${isEditMode ? 'date-editable' : ''}" id="session-detail-date-display">${formatDate(s.date)}${s.isBackdated ? ' · Backdated' : ''}</span>
          <span class="sdh-sep">·</span>
          <span>${_bCount} bhajan${_bCount !== 1 ? 's' : ''}</span>
          ${s.duration ? `<span class="sdh-sep">·</span><span>${this._formatDuration(s.duration)}</span>` : ''}
        </div>
        ${_singerStackHTML}
        <div class="sdh-actions">
          ${isEditMode && hasPat ? `<button class="btn btn-outline btn-sm" id="btn-detail-save">↑ Save</button>` : ''}
          ${canEdit ? `<button class="btn btn-outline btn-sm" id="btn-detail-add-bhajan">+ Bhajan</button>` : ''}
          ${isEditMode ? `<button class="btn btn-outline btn-sm" id="btn-detail-cancel">Cancel</button>` : ''}
          ${canEdit ? `<button class="btn ${isEditMode ? 'btn-success' : 'btn-outline'} btn-sm btn-icon-text" id="btn-detail-edit-toggle">${isEditMode ? `${ICONS.check} Done` : `${ICONS.pencil} Edit`}</button>` : ''}
        </div>
      </div>

      ${(s.bhajans || []).length
        ? `<div class="session-bhajan-timeline">
            ${(s.bhajans).map((e, i) => {
              const eScale = this.bhajans.getById(e.bhajan_id)?.scale || '';
              const eDeity = e.bhajan_deity ? e.bhajan_deity.split(/[,/]/)[0].trim() : '';
              const eDeitySlug = this._deitySlug(eDeity);
              const pitchIndian  = e.pitch_indian  || e.pitch?.split(' / ')[0] || '';
              const pitchWestern = e.pitch_western || e.pitch?.split(' / ')[1] || '';
              const hasSinger = e.singers?.length || e.singer;
              return `
              <div class="session-bhajan-entry${!isEditMode ? ' entry-view-mode' : ''}" data-entry-id="${e.id}">
                <div class="entry-content">
                  ${isEditMode ? '<div class="drag-handle" title="Hold and drag to reorder">⠿</div>' : ''}
                  <div class="entry-num">${i + 1}</div>
                  <div class="entry-main">
                    <div class="entry-title-row">
                      <span class="entry-title tl-title-link" data-bhajan-id="${e.bhajan_id}" data-entry-idx="${i}">${escHtml(this._entryTitle(e))}</span>
                      ${eDeity ? `<span class="deity-pill deity-${eDeitySlug}">${escHtml(eDeity)}</span>` : ''}
                    </div>
                    ${hasSinger ? `
                      <div class="entry-singer-row">
                        <span class="entry-singer-chip${isEditMode ? ' singer-editable' : ''}" data-entry-id="${e.id}" data-mode="detail" title="${isEditMode ? 'Edit singer' : ''}">${escHtml(e.singers?.join(' · ') || e.singer)}</span>
                        ${isEditMode
                          ? `<span class="notes-editable entry-notes-inline" data-entry-id="${e.id}" data-mode="detail" title="Edit notes">${e.notes ? `<em>${escHtml(e.notes)}</em>` : '+ notes'}</span>`
                          : (e.notes ? `<em class="entry-notes-inline">${escHtml(e.notes)}</em>` : '')}
                      </div>` : `
                      <div class="entry-meta">
                        ${isEditMode ? `<span class="singer-editable singer-empty" data-entry-id="${e.id}" data-mode="detail" title="Add singer">+ singer</span>` : ''}
                        ${isEditMode ? `<span class="notes-editable" data-entry-id="${e.id}" data-mode="detail" title="Edit notes">${e.notes ? `<em>${escHtml(e.notes)}</em>` : '<span class="pitch-unset">+ notes</span>'}</span>` : (e.notes ? `<em>${escHtml(e.notes)}</em>` : '')}
                      </div>`}
                    <div class="entry-pitch-row">
                      <span class="${isEditMode ? 'pitch-editable' : ''}" data-entry-id="${e.id}" data-mode="detail" title="${isEditMode ? 'Edit pitch' : ''}">
                        ${e.pitch
                          ? `<span class="pitch-badge pitch-gents session-pitch-badge">${escHtml(pitchIndian)}${pitchWestern ? `<span class="pitch-sep"> •</span><span class="pitch-western-bold"> ${escHtml(pitchWestern)}</span>` : ''}${eScale ? `<span class="pitch-scale"> ${escHtml(eScale)}</span>` : ''}</span>`
                          : (isEditMode ? `<span class="pitch-unset">+ pitch</span>` : '')}
                      </span>
                    </div>
                  </div>
                  <div class="entry-actions">
                    <span class="tl-time">${formatTime(e.addedAt)}</span>
                    ${isEditMode ? `<button class="entry-action-btn" data-action="remove" data-entry-id="${e.id}" aria-label="Remove ${escHtml(this._entryTitle(e))}">${ICONS.xSm}</button>` : ''}
                  </div>
                </div>
              </div>`;
            }).join('')}
          </div>`
        : `<div class="empty-state"><p class="text-muted">No bhajans in this session${canEdit ? '. Use "+ Bhajan" to add.' : '.'}</p></div>`}
    `;

    // Bind singer avatar clicks
    document.querySelectorAll('#session-detail-content .sdh-avatar[data-singer]').forEach(el => {
      el.addEventListener('click', () => { location.hash = `#singer/${encodeURIComponent(el.dataset.singer)}`; });
    });

    // Clickable bhajan titles → open modal with session context
    document.querySelectorAll('#session-detail-content .tl-title-link').forEach(el => {
      el.addEventListener('click', () => {
        const bhajanIds = (s.bhajans || []).map(e => e.bhajan_id);
        const idx = parseInt(el.dataset.entryIdx);
        this._openBhajanModal(el.dataset.bhajanId, { bhajans: bhajanIds, index: idx });
      });
    });

    // Edit mode toggle
    document.getElementById('btn-detail-edit-toggle')?.addEventListener('click', async () => {
      if (!this._detailEditMode && !await this._warnNoPat('Changes to this session')) return;
      if (!this._detailEditMode) {
        this._detailEditSnapshot = JSON.parse(JSON.stringify(this.sessions.get(id)));
      } else {
        this._detailEditSnapshot = null;
        if (this.sessions.syncPending?.('Save session to GitHub')) this._toast('Saving to GitHub…', 'success');
      }
      this._detailEditMode = !this._detailEditMode;
      this._renderSessionDetail(id);
    });

    // Add bhajan (always available when canEdit, regardless of edit mode)
    if (canEdit) {
      document.getElementById('btn-detail-add-bhajan')?.addEventListener('click', async () => {
        if (!await this._warnNoPat('Adding a bhajan to this session')) return;
        this._openDetailAddBhajan(s);
      });
    }

    // Edit-mode-only controls
    if (isEditMode) {
      document.getElementById('btn-detail-save')?.addEventListener('click', () => {
        // Same as Done. Staying in edit mode would let Cancel undo what was just
        // uploaded, including other people's changes merged in by the sync.
        document.getElementById('btn-detail-edit-toggle')?.click();
      });

      document.getElementById('btn-detail-cancel')?.addEventListener('click', () => {
        if (this._detailEditSnapshot) {
          this.sessions.save(this._detailEditSnapshot, { local: true });
          this._detailEditSnapshot = null;
          // If a sync ran while editing, undo the cancelled edits on GitHub too
          this.sessions.syncPending?.('Save session to GitHub');
        }
        this._detailEditMode = false;
        this._renderSessionDetail(id);
      });

      // Drag-to-reorder for session detail timeline
      {
        const dc = document.getElementById('session-detail-content');
        if (dc) {
          let dragSrc = null, dragOver = null;
          const tlRows = () => [...dc.querySelectorAll('.session-bhajan-entry[data-entry-id]')];
          const clearCls = () => tlRows().forEach(r => r.classList.remove('dragging', 'drag-over-above', 'drag-over-below'));

          const onMove = (e) => {
            if (!dragSrc) return;
            e.preventDefault();
            const others = tlRows().filter(r => r !== dragSrc);
            let newOver = null;
            for (const row of others) {
              const { top, height } = row.getBoundingClientRect();
              if (e.clientY < top + height / 2) { newOver = row; break; }
            }
            if (newOver !== dragOver) {
              clearCls();
              dragSrc.classList.add('dragging');
              dragOver = newOver;
              if (dragOver) dragOver.classList.add('drag-over-above');
              else if (others.length) others[others.length - 1].classList.add('drag-over-below');
            }
          };

          const endDrag = (commit) => {
            document.removeEventListener('pointermove', onMove);
            document.removeEventListener('pointerup', doCommit);
            document.removeEventListener('pointercancel', doCancel);
            if (!dragSrc) return;
            const src = dragSrc, over = dragOver;
            clearCls();
            dragSrc = null; dragOver = null;
            if (!commit) return;

            const srcId = src.dataset.entryId;
            const current = this.sessions.get(id);
            if (!current) return;
            const bhajans = current.bhajans || [];
            const srcEntry = bhajans.find(b => b.id === srcId);
            if (!srcEntry) return;

            const without = bhajans.filter(b => b.id !== srcId);
            let newBhajans;
            if (!over) {
              newBhajans = [...without, srcEntry];
            } else {
              const tIdx = without.findIndex(b => b.id === over.dataset.entryId);
              newBhajans = tIdx < 0 ? [...without, srcEntry]
                : [...without.slice(0, tIdx), srcEntry, ...without.slice(tIdx)];
            }

            // Guard: only a Ganesha bhajan can be first when one exists in the session
            const srcDeity = srcEntry.bhajan_deity || '';
            const srcIsGanesha = srcDeity.split(/[,/]/).map(d => d.trim()).some(d => d.toLowerCase() === 'ganesha');
            const sessionHasGanesha = newBhajans.some(b => {
              const d = b.bhajan_deity || '';
              return d.split(/[,/]/).map(x => x.trim()).some(x => x.toLowerCase() === 'ganesha');
            });
            if (!srcIsGanesha && sessionHasGanesha && newBhajans[0]?.id === srcId) {
              this._toast('Only a Ganesh bhajan can be first', 'warn');
              return;
            }

            if (newBhajans.map(b => b.id).join() !== bhajans.map(b => b.id).join()) {
              this.sessions.save({ ...current, bhajans: newBhajans }, { local: true });
              this._renderSessionDetail(id);
            }
          };

          const doCommit = () => endDrag(true);
          const doCancel = () => endDrag(false);

          dc.addEventListener('pointerdown', e => {
            if (!e.target.closest('.drag-handle') || e.button > 0) return;
            e.preventDefault();
            dragSrc = e.target.closest('.session-bhajan-entry');
            if (!dragSrc) return;
            dragSrc.classList.add('dragging');
            document.addEventListener('pointermove', onMove, { passive: false });
            document.addEventListener('pointerup', doCommit);
            document.addEventListener('pointercancel', doCancel);
          }, { passive: false });
        }
      }

      document.querySelectorAll('#session-detail-content .entry-action-btn[data-action="remove"]').forEach(btn => {
        btn.addEventListener('click', () => {
          const updated = { ...s, bhajans: (s.bhajans || []).filter(e => e.id !== btn.dataset.entryId) };
          this.sessions.save(updated, { local: true });
          this._renderSessionDetail(id);
        });
      });

      document.querySelectorAll('#session-detail-content .pitch-editable').forEach(el => {
        el.addEventListener('click', e => {
          e.stopPropagation();
          this._inlinePitchEdit(el, el.dataset.entryId, 'detail');
        });
      });

      document.querySelectorAll('#session-detail-content .notes-editable').forEach(el => {
        el.addEventListener('click', e => {
          e.stopPropagation();
          this._inlineNotesEdit(el, el.dataset.entryId, 'detail');
        });
      });

      document.querySelectorAll('#session-detail-content .singer-editable').forEach(el => {
        el.addEventListener('click', e => {
          e.stopPropagation();
          this._inlineSingerEdit(el, el.dataset.entryId, 'detail');
        });
      });

      document.getElementById('session-detail-date-display')?.addEventListener('click', e => {
        e.stopPropagation();
        this._inlineDateEdit(e.currentTarget, id);
      });
    }

    // ··· menu toggle (reveals Delete)
    if (this._detailMoreDismiss) {
      document.removeEventListener('click', this._detailMoreDismiss);
      this._detailMoreDismiss = null;
    }
    const _moreBtn = document.getElementById('btn-detail-more');
    const _moreMenu = document.getElementById('sdh-more-menu');
    if (_moreBtn && _moreMenu) {
      _moreBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        _moreMenu.classList.toggle('visible');
      });
      this._detailMoreDismiss = (e) => {
        if (!e.target.closest('#sdh-more-menu') && e.target !== _moreBtn)
          _moreMenu.classList.remove('visible');
      };
      document.addEventListener('click', this._detailMoreDismiss);
    }

    document.getElementById('btn-detail-delete').addEventListener('click', async () => {
      if (await this._confirm('Delete this session?', 'This cannot be undone.', 'Delete', { danger: true })) {
        this.sessions.delete(id);
        location.hash = '#history';
        this._toast('Session deleted');
      }
    });
  }

  _openDetailAddBhajan(session) {
    // Temporarily set liveState for the add modal to work.
    // Store prevLive so we can restore on ANY close path (confirm, cancel, backdrop).
    const prevLive = this.liveState;
    const prevLiveConn = this.live;
    const origConfirm = this._mabConfirmAdd.bind(this);
    this.liveState = { ...session };
    this.live = null; // not actually live; prevents broadcasting via _applyLiveEdit

    // Restore on every close path via the _modalCleanup hook
    if (!this._modalCleanup) this._modalCleanup = {};
    this._modalCleanup['modal-add-bhajan'] = () => {
      this.liveState = prevLive;
      this.live = prevLiveConn;
      this._mabConfirmAdd = origConfirm;
    };

    this._openAddBhajanModal();

    // Override the confirm button to save to history instead of broadcasting
    this._mabConfirmAdd = () => {
      const b = this._mabSelected;
      if (!b) return;

      // Flush any name still typed but not yet chip-added
      const typedName = document.getElementById('mab-singer').value.trim();
      if (typedName && !this._mabSingers.includes(typedName)) this._mabSingers.push(typedName);

      const singers = this._mabSingers.length ? [...this._mabSingers] : null;
      const pitch  = document.getElementById('mab-pitch').value.trim();
      const notes  = document.getElementById('mab-notes').value.trim();
      const { pitch_indian, pitch_western } = splitPitchCombined(pitch);

      const entry = {
        id: genId('e'),
        bhajan_id:    b.id,
        bhajan_title: b.title,
        bhajan_deity: b.deity,
        singers:       singers,
        pitch:         pitch || null,
        pitch_indian:  pitch_indian || null,
        pitch_western: pitch_western || null,
        notes:         notes || null,
        addedAt:       Date.now(),
      };
      const newBhajans = this._insertWithSequencing(session.bhajans || [], entry, b);
      const sessionSingers = [...new Set(newBhajans.flatMap(e => e.singers || (e.singer ? [e.singer] : [])))];
      const updated = { ...session, bhajans: newBhajans, singers: sessionSingers };
      // In edit mode, Done uploads; outside it there's no Done, so upload shortly
      this.sessions.save(updated, { local: this._detailEditMode });

      this._closeModal('modal-add-bhajan'); // cleanup hook restores liveState/live/origConfirm
      this._renderSessionDetail(session.id);
      this._toast(`Added: ${b.title}`, 'success');
    };
  }

  // ─── Helpers ─────────────────────────────────────────────────────────────

  _periodFromDate(period) {
    if (!period || period === 'all') return null;
    const d = new Date();
    if (period === '1y') d.setFullYear(d.getFullYear() - 1);
    else if (period === '6m') d.setMonth(d.getMonth() - 6);
    else if (period === '3m') d.setMonth(d.getMonth() - 3);
    return _localDate(d);
  }

  _singerHue(name) {
    let h = 0;
    for (let i = 0; i < name.length; i++) h = (h * 37 + name.charCodeAt(i)) % 360;
    return h;
  }

  _deitySlug(deity) {
    if (!deity) return 'other';
    const d = deity.toLowerCase();
    if (d.includes('ganesha') || d.includes('ganesh') || d.includes('ganapati')) return 'ganesha';
    if (d.includes('shiva') || d.includes('siva') || d.includes('mahadeva')) return 'shiva';
    if (d.includes('vishnu') || d.includes('narayana') || d.includes('venkatesha')) return 'vishnu';
    if (d.includes('devi') || d.includes('durga') || d.includes('lakshmi') || d.includes('saraswati') || d.includes('parvati') || d.includes('shakti') || d.includes('amba')) return 'devi';
    if (d.includes('rama') || d.includes('ram')) return 'rama';
    if (d.includes('krishna') || d.includes('govinda') || d.includes('hari')) return 'krishna';
    if (d.includes('hanuman') || d.includes('anjaneya')) return 'hanuman';
    if (d.includes('subramanya') || d.includes('murugan') || d.includes('kartikeya')) return 'murugan';
    if (d.includes('ayyappa') || d.includes('sastha')) return 'ayyappa';
    return 'other';
  }

  // ─── Singers Directory ───────────────────────────────────────────────────

  _renderSingers() {
    const titleEl = document.querySelector('#view-singers .page-title');
    if (titleEl) titleEl.textContent = this._selectedSeries ? `${this._selectedSeries} — Singers` : 'All Singers';

    const rawStats = this.sessions.allSingersWithStats();

    // Merge aliases into canonical names
    const canonMap = {};
    for (const s of rawStats) {
      const canon = this._canonName(s.name);
      if (!canonMap[canon]) {
        canonMap[canon] = { ...s, name: canon, _deityMerged: { ...s.deities }, _pitchMerged: { ...s.pitches } };
      } else {
        canonMap[canon].sessionCount += s.sessionCount;
        canonMap[canon].bhajanCount += s.bhajanCount;
        for (const [d, c] of Object.entries(s.deities)) {
          canonMap[canon]._deityMerged[d] = (canonMap[canon]._deityMerged[d] || 0) + c;
        }
        for (const [p, c] of Object.entries(s.pitches || {})) {
          canonMap[canon]._pitchMerged[p] = (canonMap[canon]._pitchMerged[p] || 0) + c;
        }
      }
    }

    const allSingers = Object.values(canonMap).map(s => ({
      ...s,
      topDeity: Object.entries(s._deityMerged).sort((a,b) => b[1]-a[1])[0]?.[0] || null,
      usualPitch: Object.entries(s._pitchMerged).sort((a,b) => b[1]-a[1])[0]?.[0] || null,
    })).sort((a, b) => b.bhajanCount - a.bhajanCount);

    document.getElementById('singers-count-badge').textContent = allSingers.length;

    if (!allSingers.length) {
      document.getElementById('singers-grid').innerHTML =
        `<div class="empty-state"><div class="empty-icon">${ICONS.microphoneLg}</div><p>No singers recorded yet.</p></div>`;
      return;
    }

    document.getElementById('singers-grid').innerHTML = allSingers.map(s => {
      const hue = this._singerHue(s.name);
      const initials = s.name.split(/\s+/).map(w => w[0] || '').slice(0, 2).join('').toUpperCase() || '?';
      const deitySlug = this._deitySlug(s.topDeity);
      const pitchShort = s.usualPitch ? (s.usualPitch.split(' / ')[1] || s.usualPitch.split(' ')[0]) : null;
      return `<div class="singer-card" data-name="${escHtml(s.name)}">
        <div class="singer-card-avatar" style="background:hsl(${hue},55%,88%);color:hsl(${hue},55%,32%)">${initials}</div>
        <div class="singer-card-name">${escHtml(s.name)}</div>
        <div class="singer-card-stats">${s.sessionCount} session${s.sessionCount !== 1 ? 's' : ''} · ${s.bhajanCount} bhajans</div>
        ${s.topDeity ? `<div class="singer-card-deity"><span class="deity-pill deity-${deitySlug}">${escHtml(s.topDeity)}</span></div>` : ''}
        ${pitchShort ? `<div class="singer-card-pitch">${escHtml(pitchShort)}</div>` : ''}
      </div>`;
    }).join('');

    document.querySelectorAll('#singers-grid .singer-card').forEach(el => {
      el.addEventListener('click', () => {
        location.hash = `#singer/${encodeURIComponent(el.dataset.name)}`;
      });
    });
  }

  _renderSinger(name) {
    // Resolve to canonical name and load merged history (including aliases)
    const canonName = this._canonName(name);
    const aliases = this._allAliasesOf(canonName).filter(n => n !== canonName);
    const { sessions, bhajans, usualPitch, uniqueBhajans } = this._singerHistoryMerged(canonName);

    // Deity stats (merge across all alias names)
    const deityRaw = {};
    for (const n of this._allAliasesOf(canonName)) {
      for (const d of this.sessions.singerDeityStats(n)) {
        deityRaw[d.deity] = (deityRaw[d.deity] || 0) + d.count;
      }
    }
    const deityTotal = Object.values(deityRaw).reduce((a, b) => a + b, 0);
    const deityStats = Object.entries(deityRaw).sort((a, b) => b[1] - a[1])
      .map(([deity, count]) => ({ deity, count, pct: deityTotal ? Math.round(count / deityTotal * 100) : 0 }));

    // Co-singers (merge across alias names)
    const coRaw = {};
    for (const n of this._allAliasesOf(canonName)) {
      for (const c of this.sessions.coSingers(n)) {
        const cc = this._canonName(c.name);
        if (cc !== canonName) coRaw[cc] = (coRaw[cc] || 0) + c.count;
      }
    }
    const coSingers = Object.entries(coRaw).sort((a, b) => b[1] - a[1]).slice(0, 6)
      .map(([n, count]) => ({ name: n, count }));

    const hue = this._singerHue(canonName);
    const initials = canonName.split(/\s+/).map(w => w[0] || '').slice(0, 2).join('').toUpperCase() || '?';
    const pitchShort = usualPitch ? (usualPitch.split(' / ')[1] || usualPitch.split(' ')[0]) : null;

    // Variety: when each bhajan first entered the singer's repertoire. "New" =
    // first sung in the last 90 days — surfaced to nudge fresh picks over repeats.
    const NEW_WINDOW_DAYS = 90;
    const firstSung = {};
    for (const e of bhajans) {
      const d = e.sessionDate || '';
      if (d && (!firstSung[e.bhajan_id] || d < firstSung[e.bhajan_id])) firstSung[e.bhajan_id] = d;
    }
    const cutoff = new Date(Date.now() - NEW_WINDOW_DAYS * 86400000).toISOString().slice(0, 10);
    const isNew = id => (firstSung[id] || '') >= cutoff;
    const newCount = uniqueBhajans.filter(b => isNew(b.id)).length;
    const repeatCount = bhajans.length - uniqueBhajans.length;

    document.getElementById('singer-content').innerHTML = `
      <div class="singer-header">
        <div class="singer-big-avatar" style="background:hsl(${hue},55%,88%);color:hsl(${hue},55%,30%)">${initials}</div>
        <div class="singer-header-info">
          <div class="singer-info-name">${escHtml(canonName)}</div>
          ${aliases.length ? `<div class="singer-aliases">Also: ${aliases.map(a => escHtml(a)).join(', ')}</div>` : ''}
          <div class="singer-stats-row">
            <span class="singer-stat-pill">${sessions.length} session${sessions.length !== 1 ? 's' : ''}</span>
            <span class="singer-stat-pill">${bhajans.length} sung</span>
            <span class="singer-stat-pill">${uniqueBhajans.length} unique</span>
            ${newCount ? `<span class="singer-stat-pill new-pill" title="First sung in the last 3 months">${newCount} new</span>` : ''}
            ${pitchShort ? `<span class="singer-stat-pill pitch-pill">Key: ${escHtml(pitchShort)}</span>` : ''}
          </div>
        </div>
      </div>

      ${deityStats.length ? `
        <div class="section-header">
          <h3 class="section-title">Deity Affinity</h3>
        </div>
        <div class="deity-breakdown">
          ${deityStats.map(d => `
            <div class="deity-bar-row">
              <span class="deity-bar-label deity-${this._deitySlug(d.deity)}">${escHtml(d.deity)}</span>
              <div class="deity-bar-track">
                <div class="deity-bar-fill deity-fill-${this._deitySlug(d.deity)}" style="width:${d.pct}%"></div>
              </div>
              <span class="deity-bar-pct">${d.pct}%</span>
              <span class="deity-bar-count">${d.count}</span>
            </div>`).join('')}
        </div>` : ''}

      ${coSingers.length ? `
        <div class="section-header section-header-spaced">
          <h3 class="section-title">Often Sings With</h3>
        </div>
        <div class="co-singers-row">
          ${coSingers.map(c => {
            const ch = this._singerHue(c.name);
            return `<a href="#singer/${encodeURIComponent(c.name)}" class="co-singer-chip"
              style="background:hsl(${ch},50%,92%);color:hsl(${ch},50%,30%);border-color:hsl(${ch},40%,78%)">
              ${escHtml(c.name)}<span class="co-singer-count">${c.count}</span>
            </a>`;
          }).join('')}
        </div>` : ''}

      <div class="section-header section-header-spaced">
        <h3 class="section-title">Bhajans Sung</h3>
        <span class="section-count">${uniqueBhajans.length} unique · ${newCount} new</span>
      </div>
      ${uniqueBhajans.length ? `<p class="singer-variety-note">${newCount
        ? `${newCount} new bhajan${newCount !== 1 ? 's' : ''} added in the last 3 months`
        : 'No new bhajans in the last 3 months'}${repeatCount > 0
        ? ` · ${repeatCount} repeat${repeatCount !== 1 ? 's' : ''} overall`
        : ''}. Try something new next time!</p>` : ''}

      ${uniqueBhajans.length
        ? `<div class="bhajan-list">
            ${uniqueBhajans.map(b => `
              <div class="singer-bhajan-item" data-bhajan-id="${b.id}">
                <div class="bhajan-item-main">
                  <div class="bhajan-item-title">${escHtml(b.title || b.id)}${isNew(b.id) ? ' <span class="singer-new-tag">New</span>' : ''}</div>
                  ${b.lastPitch ? `<div class="bhajan-item-meta">Last key: ${escHtml(b.lastPitch.split(' / ')[1] || b.lastPitch)}</div>` : ''}
                </div>
                <span class="singer-bhajan-count">${b.count}×</span>
              </div>`).join('')}
          </div>`
        : `<div class="empty-state"><p class="text-muted">No bhajans recorded for ${escHtml(name)} yet</p></div>`}

      ${sessions.length ? `
        <div class="section-header section-header-spaced">
          <h3 class="section-title">Sessions</h3>
        </div>
        ${sessions.slice(0, 10).map(s => this._sessionCardHTML(s)).join('')}` : ''}
    `;

    // Bhajan click → detail modal
    document.querySelectorAll('#singer-content .singer-bhajan-item').forEach(el => {
      el.addEventListener('click', () => this._openBhajanModal(el.dataset.bhajanId));
    });
    document.querySelectorAll('#singer-content .session-card').forEach(card => {
      card.addEventListener('click', e => {
        if (e.target.closest('a')) return;
        location.hash = `#session-detail/${card.dataset.id}`;
      });
    });
  }

  // ─── Auth ─────────────────────────────────────────────────────────────────

  // Shows a dialog explaining why sign-in is needed. Resolves true if the user
  // clicks "Sign in", false if they dismiss or click "Go back".
  _openAuthRequiredDialog(reason = '') {
    return new Promise(resolve => {
      const modal = document.getElementById('modal-require-auth');
      document.getElementById('mrauth-message').textContent =
        reason || 'This feature requires you to be signed in.';

      let settled = false;
      const settle = (val) => {
        if (settled) return;
        settled = true;
        modal.classList.add('hidden');
        resolve(val);
      };

      document.getElementById('btn-mrauth-signin').onclick = () => settle(true);
      document.getElementById('btn-mrauth-cancel').onclick  = () => settle(false);
      document.getElementById('mrauth-close').onclick       = () => settle(false);
      modal.onclick = (e) => { if (e.target === modal) settle(false); };

      modal.classList.remove('hidden');
    });
  }

  // Returns true if the user is (or becomes) signed in. Shows a confirmation
  // dialog first so the user can opt out before the sign-in popup appears.
  // Call with `if (!await this.requireAuth()) return;` at the top of any write
  // action that requires an authenticated user.
  async requireAuth(reason = '') {
    if (this.auth?.currentUser) return true;
    const confirmed = await this._openAuthRequiredDialog(reason);
    if (!confirmed) return false;
    try { await this._handleSignIn(); } catch { return false; }
    return !!(this.auth?.currentUser);
  }

  // Shows a non-blocking info modal when an action is taken without a GitHub PAT.
  // Resolves when dismissed so callers can `await` it before opening a form modal.
  // Returns true if the action should proceed, false if the user chose to set up sync instead.
  _warnNoPat(actionLabel = 'This change') {
    if (this.sessions instanceof GitHubStore) return Promise.resolve(true);
    return new Promise(resolve => {
      const modal = document.getElementById('modal-no-pat-warn');
      document.getElementById('mnopat-message').textContent =
        `${actionLabel} will be saved to this device only and won't be visible to other users. ` +
        `Session history, bhajans, and series are all stored in GitHub — set up a GitHub token ` +
        `in Settings to enable sync.`;

      let settled = false;
      const settle = (proceed) => {
        if (settled) return;
        settled = true;
        modal.classList.add('hidden');
        resolve(proceed);
      };

      document.getElementById('btn-mnopat-ok').onclick = () => settle(true);
      document.getElementById('mnopat-close').onclick  = () => settle(true);
      modal.onclick = (e) => { if (e.target === modal) settle(true); };
      document.getElementById('btn-mnopat-settings').onclick = () => {
        settle(false);
        this._openSettings();
      };

      modal.classList.remove('hidden');
    });
  }

  _bindOnboarding() {
    document.getElementById('monboard-close')?.addEventListener('click', () => this._closeModal('modal-onboarding'));
    document.getElementById('modal-onboarding')?.addEventListener('click', e => {
      if (e.target === document.getElementById('modal-onboarding')) this._closeModal('modal-onboarding');
    });
    document.getElementById('btn-onboard-save')?.addEventListener('click', () => this._submitOnboarding());
    document.getElementById('btn-onboard-skip')?.addEventListener('click', () => {
      this._closeModal('modal-onboarding');
      this._toast('You can set your singer name anytime from the account menu');
    });
    document.getElementById('onboard-singer-new')?.addEventListener('keydown', e => {
      if (e.key === 'Enter') this._submitOnboarding();
    });
    // "Set singer name" from the auth dropdown
    document.getElementById('btn-set-singer-name')?.addEventListener('click', () => {
      document.getElementById('auth-dropdown')?.classList.add('hidden');
      if (this.auth?.currentUser) this._openOnboardingModal();
    });
  }

  _openOnboardingModal() {
    const allSingers = this._canonSingers(this.sessions.topSingersFrom(200)).map(s => s.name).sort();
    const select = document.getElementById('onboard-singer-select');
    if (select) {
      select.innerHTML = `<option value="">— Pick from existing singers —</option>` +
        allSingers.map(n => `<option value="${escHtml(n)}">${escHtml(n)}</option>`).join('');
      if (this._userProfile?.singerName) select.value = this._userProfile.singerName;
      else select.value = '';
    }
    const textInp = document.getElementById('onboard-singer-new');
    if (textInp) textInp.value = '';

    // Populate series selector
    const seriesSelect = document.getElementById('onboard-series-select');
    if (seriesSelect) {
      const allSeries = this.sessions.knownSeries();
      for (const s of this._localSeries) if (!allSeries.includes(s)) allSeries.push(s);
      seriesSelect.innerHTML =
        `<option value="">— Pick your series (optional) —</option>` +
        allSeries.sort().map(s => `<option value="${escHtml(s)}">${escHtml(s)}</option>`).join('');
      const prefSeries = this._userProfile?.preferredSeries?.[0] || this._selectedSeries;
      if (prefSeries) seriesSelect.value = prefSeries;
    }

    this._openModal('modal-onboarding');
    setTimeout(() => select?.focus(), 100);
  }

  async _submitOnboarding() {
    const user = this.auth?.currentUser;
    if (!user) return;
    const select   = document.getElementById('onboard-singer-select');
    const textInp  = document.getElementById('onboard-singer-new');
    const singerName = (textInp?.value.trim() || select?.value || '').trim();
    if (!singerName) { this._toast('Please enter or select a name', 'warn'); return; }
    const seriesEl = document.getElementById('onboard-series-select');
    const selectedSeries = seriesEl?.value || '';
    const existingPreferred = this._userProfile?.preferredSeries || [];
    const preferredSeries = selectedSeries
      ? [selectedSeries, ...existingPreferred.filter(s => s !== selectedSeries)]
      : existingPreferred;

    const profile = {
      singerName,
      displayName: user.displayName || '',
      email:       user.email       || '',
      photoURL:    user.photoURL    || '',
      updatedAt:   Date.now(),
      ...(preferredSeries.length ? { preferredSeries } : {}),
    };
    try {
      await this.auth.saveProfile(user.uid, profile);
      this._userProfile = profile;
      this._closeModal('modal-onboarding');
      this._renderAuthButton(user);
      // Apply selected series immediately
      if (selectedSeries && selectedSeries !== this._selectedSeries) {
        this._setSeriesFilter(selectedSeries);
      } else {
        this._route();
      }
      this._toast(`Singer name set to "${singerName}"`, 'success');
    } catch {
      this._toast('Could not save — please try again', 'error');
    }
  }

  _initAuth() {
    try {
      this.auth = new AuthManager(user => this._onAuthStateChange(user));
      this._bindAuth();
    } catch (e) {
      console.warn('Auth init failed:', e);
    }
  }

  _bindAuth() {
    document.getElementById('btn-auth')?.addEventListener('click', async () => {
      if (this.auth?.currentUser) {
        document.getElementById('auth-dropdown')?.classList.toggle('hidden');
      } else {
        if (!await this._confirm(
          'Sign in with Google?',
          'Your sessions, favourites, and live collaboration all require a Google account.',
          'Sign in'
        )) return;
        await this._handleSignIn();
      }
    });

    document.getElementById('btn-sign-out')?.addEventListener('click', async () => {
      document.getElementById('auth-dropdown')?.classList.add('hidden');
      await this.auth?.signOut();
      this._toast('Signed out');
    });

    document.getElementById('auth-favourites-link')?.addEventListener('click', e => {
      e.preventDefault();
      document.getElementById('auth-dropdown')?.classList.add('hidden');
      this._pendingBrowseFilter = 'favourites';
      if (location.hash.startsWith('#browse')) {
        this._renderBrowse();
      } else {
        window.location.hash = '#browse';
      }
    });

    document.addEventListener('click', e => {
      if (!e.target.closest('#btn-auth') && !e.target.closest('#auth-dropdown')) {
        document.getElementById('auth-dropdown')?.classList.add('hidden');
      }
    });
  }

  async _handleSignIn() {
    try {
      await this.auth?.signIn();
    } catch (e) {
      if (e.code !== 'auth/popup-closed-by-user' && e.code !== 'auth/cancelled-popup-request') {
        this._toast('Sign-in failed. Please try again.', 'error');
      }
    }
  }

  async _onAuthStateChange(user) {
    if (user) {
      // Load profile first so _renderAuthButton can show singerName
      try {
        this._userProfile = await this.auth.loadProfile(user.uid);
      } catch {
        this._userProfile = null;
      }
      this._renderAuthButton(user);
      // First sign-in or no singer name set — show onboarding
      if (!this._userProfile?.singerName) {
        this._openOnboardingModal();
      } else {
        // Apply series preference from profile across devices
        const preferred = this._userProfile.preferredSeries;
        if (preferred?.length) {
          // Only override the local filter if the user hasn't already made a choice
          // in this session (i.e. the localStorage value is absent or matches the profile).
          // localStorage value of "" means the user explicitly chose "All" — don't override.
          const localFilter = localStorage.getItem('mm-series-filter');
          const localIsAll = localFilter === '';
          if (!localIsAll && (!localFilter || localFilter === preferred[0])) {
            this.sessions.setSeriesFilter(preferred[0]);
            this._selectedSeries = preferred[0];
            try { localStorage.setItem('mm-series-filter', preferred[0]); } catch {}
            this._renderSeriesStrip();
          }
        } else if (this._selectedSeries) {
          // Silently migrate: user has singerName but no preferredSeries stored yet
          this._saveSeriesPreference(this._selectedSeries);
        }
      }
      this._loadAccountPlaylist(user.uid);
      try {
        await this.favourites.load(user.uid, () => this._syncFavUI());
        this._syncFavUI();
        const name = this._userProfile?.singerName || user.displayName || user.email;
        this._toast(`Welcome, ${name}!`, 'success');
      } catch (e) {
        console.warn('Favourites load failed:', e);
      }
      // Auto-connect via Firebase-hosted PAT if the user is whitelisted
      await this._tryAutoConnectGitHub();
      // If still not connected, watch for the admin granting access in real time
      if (!(this.sessions instanceof GitHubStore) && !this.auth.isAdmin()) {
        this._setupAccessGrantWatcher(user.uid);
      }
      this._route(); // re-render to apply personalization (greeting, browse filter, etc.)
    } else {
      this._userProfile = null;
      this._renderAuthButton(user);
      this.favourites.unload();
      this._syncFavUI();
      // The saved playlist stays with the account: drop it from this device
      if (this.playlistStore.loaded) {
        this.playlistStore.unload();
        this._setPlaylist([], { remote: true });
      }
      // Tear down any access-grant watcher
      if (this._accessGrantWatcher) { this._accessGrantWatcher(); this._accessGrantWatcher = null; }
      // If the session was using a Firebase-sourced PAT (no local PAT), revert to local store
      if (this.sessions instanceof GitHubStore && !GitHubStore.getPat()) {
        this.sessions = new SessionStore();
        this._updateSyncIndicator('local');
      }
      this._route();
    }
  }

  _syncFavUI() {
    // Update fav button if bhajan modal is open
    const addBtn = document.getElementById('mbhajan-add-to-session');
    if (addBtn?.dataset.bhajanId && !document.getElementById('modal-bhajan').classList.contains('hidden')) {
      this._updateFavButton(addBtn.dataset.bhajanId);
    }
    // Refresh browse if currently visible (updates "My Favourites" option and filter results)
    if (document.getElementById('view-browse')?.classList.contains('active')) {
      this._renderBrowse();
    }
  }

  _renderAuthButton(user) {
    const btn      = document.getElementById('btn-auth');
    const avatarEl = document.getElementById('auth-avatar');
    if (!btn || !avatarEl) return;

    const profileLink    = document.getElementById('auth-profile-link');
    const favouritesLink = document.getElementById('auth-favourites-link');
    const setSingerBtn   = document.getElementById('btn-set-singer-name');

    if (user) {
      const singerName = this._userProfile?.singerName;
      avatarEl.className = 'auth-avatar auth-avatar-signed-in';
      btn.title = singerName || user.displayName || user.email || 'Account';
      if (user.photoURL) {
        const img = document.createElement('img');
        img.src = user.photoURL;
        img.alt = singerName || user.displayName || '';
        img.referrerPolicy = 'no-referrer';
        avatarEl.replaceChildren(img);
      } else {
        const initial = (singerName || user.displayName || user.email || '?')[0].toUpperCase();
        avatarEl.textContent = initial;
      }

      const nameEl  = document.getElementById('auth-user-name');
      const emailEl = document.getElementById('auth-user-email');
      if (nameEl)  nameEl.textContent  = singerName ? `${singerName}` : (user.displayName || '');
      if (emailEl) emailEl.textContent = user.email || '';

      if (profileLink) {
        if (singerName) {
          profileLink.href = `#singer/${encodeURIComponent(singerName)}`;
          profileLink.textContent = `My Profile (${singerName})`;
          profileLink.classList.remove('hidden');
          profileLink.onclick = () => document.getElementById('auth-dropdown')?.classList.add('hidden');
        } else {
          profileLink.classList.add('hidden');
        }
      }
      if (setSingerBtn) {
        setSingerBtn.textContent = singerName ? 'Change singer name' : 'Set singer name';
      }
      favouritesLink?.classList.remove('hidden');
    } else {
      avatarEl.replaceChildren();
      avatarEl.innerHTML = ICONS.person;
      avatarEl.className = 'auth-avatar';
      btn.title = 'Sign in with Google';
      profileLink?.classList.add('hidden');
      favouritesLink?.classList.add('hidden');
      if (setSingerBtn) setSingerBtn.textContent = 'Set singer name';
    }
  }

  // ─── Funds ────────────────────────────────────────────────────────────────
  //
  // Data model (data/funds.json):
  //   cashier     email of the cashier
  //   rate        ₹ per house per week (default 100)
  //   startWeek   first week dues are collected (week key, see _fundsWeekKey)
  //   households  [{ id, name, members[], emails[], since, until }]  — cashier-managed roster;
  //               members[] are the payer names that belong to the house
  //   payments    [{ id, household, member, memberEmail, amount, date, transactionId,
  //                  note, weeks[], recordedAt, recordedBy, approvedAt, approvedBy }]
  //
  // A week (Mon–Sun, keyed by its Saturday — the usual session day) is due for
  // every active house only if a session was held that week. The current week
  // becomes due once its session is completed; future weeks can be paid ahead. A payment covers the weeks listed in
  // `weeks[]`; any amount beyond weeks × rate is shown as unallocated credit.

  _isFundsCashier() {
    const email = this.auth?.currentUser?.email;
    return !!(email && this._fundsData && email === this._fundsData.cashier);
  }

  _fundsCurrentMonth() {
    if (this._fundsMonth) return this._fundsMonth;
    const now = new Date();
    return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
  }

  _fundsMonthLabel(ym) {
    const [y, m] = ym.split('-');
    return new Date(+y, +m - 1, 1).toLocaleDateString('en-IN', { month: 'long', year: 'numeric' });
  }

  _fundsFormatAmount(n) {
    return '₹' + Number(n).toLocaleString('en-IN');
  }

  _fundsRate() {
    return Number(this._fundsData?.rate) || 100;
  }

  // Saturday of the Mon–Sun week containing dateStr (YYYY-MM-DD).
  _fundsWeekKey(dateStr) {
    const d = new Date(dateStr + 'T00:00:00');
    const dow = d.getDay();
    d.setDate(d.getDate() + (dow === 0 ? -1 : 6 - dow));
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  }

  _fundsAddWeeks(weekKey, n) {
    const d = new Date(weekKey + 'T00:00:00');
    d.setDate(d.getDate() + 7 * n);
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  }

  _fundsWeekLabel(weekKey, withYear = false) {
    return new Date(weekKey + 'T00:00:00').toLocaleDateString('en-IN',
      withYear ? { day: 'numeric', month: 'short', year: 'numeric' } : { day: 'numeric', month: 'short' });
  }

  // "Mon 17 – Sun 23 Aug 2026" for a week key
  _fundsWeekRangeLabel(weekKey) {
    const mon = new Date(weekKey + 'T00:00:00'); mon.setDate(mon.getDate() - 5);
    const sun = new Date(weekKey + 'T00:00:00'); sun.setDate(sun.getDate() + 1);
    return `Mon ${mon.toLocaleDateString('en-IN', { day: 'numeric', month: 'short' })} – Sun ${sun.toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' })}`;
  }

  _fundsThisWeek() {
    return this._fundsWeekKey(todayISO());
  }

  // Week keys from `from` to `to` inclusive.
  _fundsWeekRange(from, to) {
    const out = [];
    for (let w = from; w <= to; w = this._fundsAddWeeks(w, 1)) out.push(w);
    return out;
  }

  _fundsHouseholds() {
    return [...(this._fundsData?.households || [])]
      .sort((a, b) => a.name.localeCompare(b.name, 'en', { sensitivity: 'base' }));
  }

  _fundsHousehold(id) {
    return (this._fundsData?.households || []).find(h => h.id === id) || null;
  }

  // Weeks a house owes for, up to and including the current week.
  // Week keys in which a completed session was held (optionally limited to fundsData.series).
  _fundsSessionWeeks() {
    const series = this._fundsData?.series || null;
    return new Set((this.sessions?.all?.() || [])
      .filter(s => s.date && s.status === 'completed' && (!series || s.series === series))
      .map(s => this._fundsWeekKey(s.date)));
  }

  // Can a payment be assigned to this week? Past weeks only if a session was held;
  // the current and future weeks always (the session may still happen).
  _fundsIsPayableWeek(w, sessionWeeks, thisWeek = this._fundsThisWeek()) {
    return w >= thisWeek || sessionWeeks.has(w);
  }

  // Weeks a house owes for: session weeks from its start, up to and including the current week.
  _fundsDueWeeks(hh, sessionWeeks = this._fundsSessionWeeks()) {
    const start = this._fundsWeekKey(hh.since || this._fundsData.startWeek || todayISO());
    let end = this._fundsThisWeek();
    if (hh.until) { const u = this._fundsWeekKey(hh.until); if (u < end) end = u; }
    return start <= end ? this._fundsWeekRange(start, end).filter(w => sessionWeeks.has(w)) : [];
  }

  // Map<weekKey, payment> of weeks covered for a house, optionally ignoring one payment.
  _fundsCoverage(hhId, excludePaymentId = null) {
    const map = new Map();
    for (const p of this._fundsData?.payments || []) {
      if (p.household !== hhId || p.id === excludePaymentId) continue;
      for (const w of p.weeks || []) if (!map.has(w)) map.set(w, p);
    }
    return map;
  }

  // Oldest-first unpaid weeks for a house (past dues, then future weeks in advance).
  _fundsSuggestWeeks(hhId, n, excludePaymentId = null) {
    const hh = this._fundsHousehold(hhId);
    if (!hh || n <= 0) return [];
    const covered = this._fundsCoverage(hhId, excludePaymentId);
    const start = this._fundsWeekKey(hh.since || this._fundsData.startWeek || todayISO());
    const sessionWeeks = this._fundsSessionWeeks();
    const thisWeek = this._fundsThisWeek();
    const out = [];
    for (let w = start, i = 0; out.length < n && i < 520; w = this._fundsAddWeeks(w, 1), i++) {
      if (hh.until && w > this._fundsWeekKey(hh.until)) break;
      if (!covered.has(w) && this._fundsIsPayableWeek(w, sessionWeeks, thisWeek)) out.push(w);
    }
    return out;
  }

  _fundsFindHousehold(name, email) {
    const hhs = this._fundsData?.households || [];
    const e = (email || '').toLowerCase();
    if (e) {
      const byEmail = hhs.find(h => (h.emails || []).some(x => x.toLowerCase() === e));
      if (byEmail) return byEmail;
    }
    const n = (name || '').trim().toLowerCase();
    if (!n) return null;
    return hhs.find(h => h.name.toLowerCase() === n)
        || hhs.find(h => (h.members || []).some(m => m.toLowerCase() === n)) || null;
  }

  // Fix a house's week assignments: a week covered twice (e.g. after a merge) stays
  // with the earliest payment, and past weeks with no session are released. The
  // freed weeks move to the house's next unpaid session weeks.
  _fundsResolveOverlaps(hhId, sessionWeeks = this._fundsSessionWeeks()) {
    const thisWeek = this._fundsThisWeek();
    const payable  = w => !sessionWeeks.size || this._fundsIsPayableWeek(w, sessionWeeks, thisWeek);
    const payments = (this._fundsData.payments || [])
      .filter(p => p.household === hhId)
      .sort((a, b) => (a.date || '').localeCompare(b.date || '') || (a.recordedAt || '').localeCompare(b.recordedAt || ''));
    const claimed = new Set();
    const short = [];
    for (const p of payments) {
      const keep = (p.weeks || []).filter(w => !claimed.has(w) && payable(w));
      keep.forEach(w => claimed.add(w));
      if (keep.length < (p.weeks || []).length) short.push([p, (p.weeks || []).length - keep.length]);
      p.weeks = keep;
    }
    const hh = this._fundsHousehold(hhId);
    let w = this._fundsWeekKey(hh?.since || this._fundsData.startWeek || todayISO());
    for (const [p, n] of short) {
      for (let added = 0; added < n; w = this._fundsAddWeeks(w, 1)) {
        if (!claimed.has(w) && payable(w)) { p.weeks.push(w); claimed.add(w); added++; }
      }
      p.weeks.sort();
    }
  }

  // Bring older funds.json shapes up to date: defaults, roster, and week allocations.
  _fundsNormalize(data) {
    data.rate      = Number(data.rate) || 100;
    data.startWeek = data.startWeek || this._fundsWeekKey(
      (data.payments || []).map(p => p.date).filter(Boolean).sort()[0] || todayISO());
    data.households = data.households || [];
    data.payments   = data.payments || [];
    this._fundsData = data;
    for (const h of data.households) h.members = h.members || [h.name];
    for (const p of data.payments) {
      if (!p.household || !this._fundsHousehold(p.household)) {
        let hh = this._fundsFindHousehold(p.member, p.memberEmail);
        if (!hh) {
          hh = { id: genId('hh'), name: p.member || p.memberEmail || 'Unknown', members: p.member ? [p.member] : [],
                 emails: p.memberEmail ? [p.memberEmail] : [], since: data.startWeek, until: null };
          data.households.push(hh);
        }
        p.household = hh.id;
      }
    }
    for (const p of data.payments) {
      if (!Array.isArray(p.weeks)) {
        p.weeks = [];
        p.weeks = this._fundsSuggestWeeks(p.household, Math.floor(Number(p.amount || 0) / data.rate), p.id);
      }
    }
    // Shift weeks covered twice in a house, or past weeks with no session. Skipped
    // only while session history is unavailable, so nothing moves on bad data.
    const sessionWeeks = this._fundsSessionWeeks();
    const thisWeek = this._fundsThisWeek();
    for (const h of data.households) {
      const weeks = data.payments.filter(p => p.household === h.id).flatMap(p => p.weeks);
      const skipped = sessionWeeks.size && weeks.some(w => !this._fundsIsPayableWeek(w, sessionWeeks, thisWeek));
      if (skipped || new Set(weeks).size !== weeks.length) this._fundsResolveOverlaps(h.id, sessionWeeks);
    }
    return data;
  }

  // Per-house ledger used by the weekly grid.
  _fundsLedger() {
    const rate = this._fundsRate();
    const sessionWeeks = this._fundsSessionWeeks();
    return this._fundsHouseholds().map(hh => {
      const due      = this._fundsDueWeeks(hh, sessionWeeks);
      const coverage = this._fundsCoverage(hh.id);
      const unpaid   = due.filter(w => !coverage.has(w));
      const payments = (this._fundsData.payments || []).filter(p => p.household === hh.id);
      const paidAmt  = payments.reduce((s, p) => s + Number(p.amount || 0), 0);
      const allocAmt = payments.reduce((s, p) => s + (p.weeks || []).length * rate, 0);
      const thisWeek = this._fundsThisWeek();
      const advance  = [...coverage.keys()].filter(w => w > thisWeek).length;
      return { hh, due, coverage, unpaid, owes: unpaid.length * rate, credit: Math.max(0, paidAmt - allocAmt), advance };
    });
  }

  async _fundsRefresh() {
    const btn = document.getElementById('btn-funds-refresh');
    if (btn) { btn.disabled = true; btn.classList.add('loading'); }
    try {
      if (this.sessions?.fetchFunds) {
        this._fundsNormalize(await this.sessions.fetchFunds());
      } else {
        const res = await fetch('./data/funds.json?_=' + Date.now());
        if (res.ok) this._fundsNormalize(await res.json());
      }
    } catch (e) {
      console.warn('[Funds] Refresh failed:', e.message);
    } finally {
      this._renderFunds();
    }
  }

  async _loadFunds() {
    const container = document.getElementById('funds-content');
    if (!container) return;
    container.innerHTML = '<div class="funds-loading">Loading…</div>';

    let data;
    try {
      if (this.sessions?.fetchFunds) {
        data = await this.sessions.fetchFunds();
      } else {
        // Fall back to local fetch (no PAT)
        const res = await fetch('./data/funds.json');
        data = res.ok ? await res.json() : null;
      }
    } catch { data = null; }
    this._fundsNormalize(data || { cashier: 'anishalingsey1994@gmail.com', payments: [] });

    // Start listening to Firebase pending queue
    if (this._fundsLive) { this._fundsLive.destroy(); this._fundsLive = null; }
    this._fundsPending = [];
    try {
      const live = new FundsLive({
        onPendingAdded: (id, item) => {
          if (!this._fundsPending.find(p => p.id === id)) {
            this._fundsPending.push(item);
          }
          if (location.hash === '#funds') this._renderFunds();
        },
        onPendingRemoved: (id) => {
          this._fundsPending = this._fundsPending.filter(p => p.id !== id);
          if (location.hash === '#funds') this._renderFunds();
        },
      });
      live.listen();
      this._fundsLive = live;
      // One-shot fetch of existing pending entries
      const existing = await live.getAll();
      this._fundsPending = existing;
    } catch (e) {
      console.warn('[Funds] Firebase pending unavailable:', e.message);
    }

    this._fundsLoaded = true;
    this._renderFunds();
  }

  _renderFunds() {
    const container = document.getElementById('funds-content');
    if (!container) return;

    if (!this._fundsLoaded || !this._fundsData) {
      container.innerHTML = '<div class="funds-loading">Loading funds data…</div>';
      return;
    }
    // commitFunds() may have merged in remote payments without houses/weeks
    this._fundsNormalize(this._fundsData);

    const tab         = this._fundsTab || 'weekly';
    const isCashier   = this._isFundsCashier();
    const allPayments = this._fundsData.payments || [];
    const cumAmt      = allPayments.reduce((s, p) => s + Number(p.amount || 0), 0);
    const ledger      = this._fundsLedger();
    const outstanding = ledger.reduce((s, l) => s + l.owes, 0);
    const pending     = this._fundsPending;
    const isSignedIn  = !!this.auth?.currentUser;

    const cashierSection = isCashier && pending.length ? `
      <div class="section-header">
        <h3 class="section-title">Pending Approval <span class="funds-pending-badge">${pending.length}</span></h3>
      </div>
      <div class="funds-pending-list" id="funds-pending-list">
        ${pending.map(p => this._fundsPendingCardHTML(p)).join('')}
      </div>` : '';

    container.innerHTML = `
      <div class="funds-cumulative">
        <div class="funds-cum-item">
          <div class="funds-cum-num">${this._fundsFormatAmount(cumAmt)}</div>
          <div class="funds-cum-label">Collected</div>
        </div>
        <div class="funds-cum-divider"></div>
        <div class="funds-cum-item">
          <div class="funds-cum-num">${this._fundsFormatAmount(outstanding)}</div>
          <div class="funds-cum-label">Outstanding</div>
        </div>
        <div class="funds-cum-divider"></div>
        <div class="funds-cum-item">
          <div class="funds-cum-num">${ledger.length}</div>
          <div class="funds-cum-label">Houses</div>
        </div>
      </div>

      <div class="funds-header-row">
        <div class="period-tabs funds-tabs">
          <button class="period-tab ${tab === 'weekly' ? 'active' : ''}" data-funds-tab="weekly">Weekly</button>
          <button class="period-tab ${tab === 'transactions' ? 'active' : ''}" data-funds-tab="transactions">Transactions</button>
        </div>
        <div class="funds-header-actions">
          ${isCashier ? `<button class="btn btn-primary btn-sm" id="btn-funds-add">+ Record Payment</button>` : ''}
          ${isSignedIn && !isCashier ? `<button class="btn btn-outline btn-sm" id="btn-funds-submit">Submit Receipt</button>` : ''}
          <button class="btn btn-ghost btn-icon" id="btn-funds-refresh" title="Refresh from GitHub" aria-label="Refresh funds data">${ICONS.refresh}</button>
          ${isCashier ? `<button class="btn btn-ghost btn-icon" id="btn-funds-settings" title="Funds settings" aria-label="Funds settings">${ICONS.pencil}</button>` : ''}
        </div>
      </div>

      ${!isCashier && !isSignedIn ? `
        <div class="info-banner" style="margin-bottom:1rem">
          <a href="#" id="btn-funds-signin-prompt">Sign in</a> to submit a payment receipt for cashier approval.
        </div>` : ''}

      ${cashierSection}

      ${tab === 'weekly' ? this._fundsWeeklyHTML(ledger) : this._fundsTransactionsHTML()}

      ${isCashier ? `<div class="funds-cashier-info">Cashier: ${escHtml(this._fundsData.cashier)} · ${this._fundsFormatAmount(this._fundsRate())} per house per week</div>` : ''}
    `;

    // Keep the most recent weeks in view
    const wrap = container.querySelector('.funds-grid-wrap');
    if (wrap) requestAnimationFrame(() => { wrap.scrollLeft = wrap.scrollWidth; });

    container.querySelectorAll('[data-funds-tab]').forEach(btn => {
      btn.addEventListener('click', () => { this._fundsTab = btn.dataset.fundsTab; this._renderFunds(); });
    });

    // Bind month nav (transactions tab)
    document.getElementById('btn-funds-prev')?.addEventListener('click', () => {
      const [y, m] = this._fundsCurrentMonth().split('-').map(Number);
      this._fundsMonth = m === 1 ? `${y - 1}-12` : `${y}-${String(m - 1).padStart(2, '0')}`;
      this._renderFunds();
    });
    document.getElementById('btn-funds-next')?.addEventListener('click', () => {
      const [y, m] = this._fundsCurrentMonth().split('-').map(Number);
      this._fundsMonth = m === 12 ? `${y + 1}-01` : `${y}-${String(m + 1).padStart(2, '0')}`;
      this._renderFunds();
    });

    // Refresh funds data from GitHub
    document.getElementById('btn-funds-refresh')?.addEventListener('click', () => {
      this._fundsRefresh();
    });

    // Cashier: record payment directly
    document.getElementById('btn-funds-add')?.addEventListener('click', () => {
      this._openFundsPayModal();
    });

    // Member: submit receipt
    document.getElementById('btn-funds-submit')?.addEventListener('click', async () => {
      if (!await this.requireAuth('Sign in to submit a payment receipt')) return;
      this._openFundsSubmitModal();
    });

    // Cashier settings
    document.getElementById('btn-funds-settings')?.addEventListener('click', () => {
      this._openFundsSettingsModal();
    });

    // Sign-in prompt
    document.getElementById('btn-funds-signin-prompt')?.addEventListener('click', async e => {
      e.preventDefault();
      await this.requireAuth('Sign in to submit a payment receipt');
    });
  }

  // House × week grid. Columns run from startWeek to the current week, plus any
  // future weeks already paid in advance.
  _fundsWeeklyHTML(ledger) {
    if (!ledger.length) {
      return `<div class="empty-state"><p>No houses yet.${this._isFundsCashier() ? ' Add houses in Funds settings (✎).' : ''}</p></div>`;
    }
    const rate     = this._fundsRate();
    const thisWeek = this._fundsThisWeek();
    const start    = ledger.reduce((min, l) => (l.due[0] && l.due[0] < min ? l.due[0] : min),
                                   this._fundsWeekKey(this._fundsData.startWeek || todayISO()));
    let end = thisWeek;
    for (const l of ledger) for (const w of l.coverage.keys()) if (w > end) end = w;
    // Weeks without a session aren't charged, so they get no column
    const sessionWeeks = this._fundsSessionWeeks();
    const weeks = this._fundsWeekRange(start, end).filter(w => w >= thisWeek || sessionWeeks.has(w));
    const curHeld = sessionWeeks.has(thisWeek);
    const isActive = (hh, w) => w >= this._fundsWeekKey(hh.since || this._fundsData.startWeek || todayISO())
                             && (!hh.until || w <= this._fundsWeekKey(hh.until));

    const curPaid   = ledger.filter(l => l.coverage.has(thisWeek)).length;
    const curActive = ledger.filter(l => isActive(l.hh, thisWeek)).length;
    const clear     = ledger.filter(l => !l.unpaid.length).length;

    const head = weeks.map(w => {
      const d = new Date(w + 'T00:00:00');
      const pending = w === thisWeek && !curHeld;
      return `<th class="fg-week ${w === thisWeek ? 'fg-cur' : ''} ${w > thisWeek || pending ? 'fg-future' : ''}" title="${this._fundsWeekRangeLabel(w)}${pending ? ' · session not held yet' : ''}">
        <span class="fg-day">${d.getDate()}</span><span class="fg-mon">${d.toLocaleDateString('en-IN', { month: 'short' })}</span>
      </th>`;
    }).join('');

    const rows = ledger.map(l => {
      const status = l.owes
        ? `<span class="fg-owes">Owes ${this._fundsFormatAmount(l.owes)}</span>`
        : `<span class="fg-clear">Paid up${l.advance ? ` · +${l.advance} wk` : ''}</span>`;
      const credit = l.credit ? `<span class="fg-credit" title="Paid but not assigned to a week">${this._fundsFormatAmount(l.credit)} unassigned</span>` : '';
      const cells = weeks.map(w => {
        const p = l.coverage.get(w);
        let cls, mark, label;
        if (p)                     { cls = w > thisWeek ? 'fg-adv' : 'fg-paid'; mark = '✓'; label = 'Paid'; }
        else if (l.due.includes(w)) { cls = w === thisWeek ? 'fg-due-cur' : 'fg-due'; mark = ''; label = 'Unpaid'; }
        else if (w === thisWeek && isActive(l.hh, w)) { cls = 'fg-pending'; mark = ''; label = 'Session not held yet'; }
        else                       { cls = 'fg-na'; mark = ''; label = 'Not due'; }
        return `<td class="${w === thisWeek ? 'fg-cur' : ''}"><button class="fg-cell ${cls}" data-hh="${escHtml(l.hh.id)}" data-week="${w}" ${p ? `data-pay="${escHtml(p.id)}"` : ''} aria-label="${escHtml(l.hh.name)}, week of ${this._fundsWeekLabel(w)}: ${label}">${mark}</button></td>`;
      }).join('');
      return `<tr><th class="fg-name" scope="row"><div class="fg-hh">${escHtml(l.hh.name)}</div><div class="fg-status">${status}${credit}</div></th>${cells}</tr>`;
    }).join('');

    const foot = weeks.map(w => {
      const active = ledger.filter(l => l.due.includes(w) || (w === thisWeek && isActive(l.hh, w))).length;
      const paid   = ledger.filter(l => l.coverage.has(w)).length;
      return `<td class="${w === thisWeek ? 'fg-cur' : ''}">${w > thisWeek ? (paid || '') : `${paid}/${active}`}</td>`;
    }).join('');

    return `
      <div class="funds-month-stats">
        <div class="funds-month-stat">
          <div class="funds-ms-num">${curPaid}/${curActive}</div>
          <div class="funds-ms-label">Paid this week</div>
        </div>
        <div class="funds-ms-divider"></div>
        <div class="funds-month-stat">
          <div class="funds-ms-num">${clear}/${ledger.length}</div>
          <div class="funds-ms-label">Houses paid up</div>
        </div>
        <div class="funds-ms-divider"></div>
        <div class="funds-month-stat">
          <div class="funds-ms-num">${this._fundsFormatAmount(rate)}</div>
          <div class="funds-ms-label">Per week</div>
        </div>
      </div>
      <div class="funds-grid-wrap">
        <table class="funds-grid">
          <thead><tr><th class="fg-name fg-corner">House</th>${head}</tr></thead>
          <tbody>${rows}</tbody>
          <tfoot><tr><th class="fg-name">Paid</th>${foot}</tr></tfoot>
        </table>
      </div>
      <div class="fg-legend">
        <span><i class="fg-cell fg-paid">✓</i> Paid</span>
        <span><i class="fg-cell fg-due"></i> Unpaid</span>
        <span><i class="fg-cell fg-adv">✓</i> Paid in advance</span>
        <span><i class="fg-cell fg-pending"></i> Session not held yet</span>
      </div>
      <p class="fg-hint">Only weeks with a session are charged. Weeks run Mon–Sun and are labelled by their Saturday. Tap a cell for details${this._isFundsCashier() ? ' or to record a payment' : ''}.</p>`;
  }

  _fundsTransactionsHTML() {
    const month     = this._fundsCurrentMonth();
    const payments  = (this._fundsData.payments || []).filter(p => (p.date?.slice(0, 7) || p.month) === month);
    const totalAmt  = payments.reduce((s, p) => s + Number(p.amount || 0), 0);
    const now       = new Date();
    const isCurrentMonth = month === `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
    const historyHTML = payments.length
      ? payments.sort((a, b) => (b.date || '').localeCompare(a.date || '') || (b.approvedAt || '').localeCompare(a.approvedAt || ''))
          .map(p => this._fundsPaymentRowHTML(p)).join('')
      : `<div class="empty-state">
          <p>No payments recorded for ${this._fundsMonthLabel(month)}</p>
        </div>`;
    return `
      <div class="funds-month-nav funds-month-nav-row">
        <button class="btn btn-ghost btn-icon" id="btn-funds-prev" aria-label="Previous month">${ICONS.chevronLeft}</button>
        <span class="funds-month-label">${this._fundsMonthLabel(month)}</span>
        <button class="btn btn-ghost btn-icon" id="btn-funds-next" aria-label="Next month" ${isCurrentMonth ? 'disabled' : ''}>${ICONS.chevronRight}</button>
      </div>
      <div class="funds-month-stats">
        <div class="funds-month-stat">
          <div class="funds-ms-num funds-stat-amount">${this._fundsFormatAmount(totalAmt)}</div>
          <div class="funds-ms-label">Received this month</div>
        </div>
        <div class="funds-ms-divider"></div>
        <div class="funds-month-stat">
          <div class="funds-ms-num">${payments.length}</div>
          <div class="funds-ms-label">Payments</div>
        </div>
      </div>
      <div class="funds-history-list">${historyHTML}</div>`;
  }

  _fundsWeeksSummary(weeks) {
    if (!weeks?.length) return 'no weeks assigned';
    const sorted = [...weeks].sort();
    return sorted.map(w => this._fundsWeekLabel(w)).join(', ');
  }

  _fundsPendingCardHTML(p) {
    const user   = this.auth?.currentUser;
    const canAct = user?.email === this._fundsData?.cashier;
    const hh     = this._fundsHousehold(p.household) || this._fundsFindHousehold(p.member, p.memberEmail);
    const dateLabel = p.date
      ? new Date(p.date + 'T00:00:00').toLocaleDateString('en-IN', { day:'numeric', month:'short', year:'numeric' })
      : (p.month ? this._fundsMonthLabel(p.month) : '');
    return `
      <div class="funds-pending-card">
        <div class="funds-pc-row">
          <span class="funds-pc-member">${escHtml(hh?.name || p.member || p.memberEmail || 'Unknown')}</span>
          <span class="funds-pc-amount">${this._fundsFormatAmount(p.amount)}</span>
        </div>
        <div class="funds-pc-meta">
          ${hh && p.member && p.member !== hh.name ? `Paid by ${escHtml(p.member)} · ` : ''}
          ${dateLabel ? escHtml(dateLabel) : ''}
          ${p.transactionId ? ` · Ref: ${escHtml(p.transactionId)}` : ''}
          ${p.note ? ` · "${escHtml(p.note)}"` : ''}
          · submitted ${p.submittedAt ? new Date(p.submittedAt).toLocaleDateString('en-IN', { day:'numeric', month:'short' }) : ''}
          ${p.memberEmail ? `<span class="funds-pc-email">${escHtml(p.memberEmail)}</span>` : ''}
        </div>
        <div class="funds-weeks-line">For weeks: ${escHtml(Array.isArray(p.weeks) ? this._fundsWeeksSummary(p.weeks) : 'oldest unpaid (auto)')}</div>
        ${!hh ? `<div class="funds-weeks-line funds-warn-text">No matching house — one will be created on approval.</div>` : ''}
        ${canAct ? `
          <div class="funds-pc-actions">
            <button class="btn btn-ghost btn-sm btn-funds-reject" data-id="${escHtml(p.id)}">Reject</button>
            <button class="btn btn-primary btn-sm btn-funds-approve" data-id="${escHtml(p.id)}">Approve ✓</button>
          </div>` : ''}
      </div>`;
  }

  _fundsPaymentRowHTML(p) {
    const isCashier = this._isFundsCashier();
    // How the payment came in: entered by the cashier, or a member's receipt the cashier approved
    const byCashier = !p.recordedBy || p.recordedBy === 'cashier' || p.recordedBy === p.approvedBy;
    const byLabel   = byCashier ? 'cashier' : 'member';
    const byTitle   = byCashier ? `Recorded by the cashier` : `Submitted by ${p.recordedBy} and approved by the cashier`;
    const hh        = this._fundsHousehold(p.household);
    const dateLabel = p.date
      ? new Date(p.date + 'T00:00:00').toLocaleDateString('en-IN', { day:'numeric', month:'short', year:'numeric' })
      : (p.approvedAt ? new Date(p.approvedAt).toLocaleDateString('en-IN', { day:'numeric', month:'short', year:'numeric' }) : '');
    const unassigned = Number(p.amount || 0) - (p.weeks || []).length * this._fundsRate();
    return `
      <div class="funds-history-item">
        <div class="funds-hi-body">
          <div class="funds-hi-member">${escHtml(hh?.name || p.member || p.memberEmail || '—')}</div>
          <div class="funds-hi-meta">
            ${hh && p.member && p.member !== hh.name ? `by ${escHtml(p.member)} · ` : ''}${dateLabel}
            ${p.transactionId ? ` · Ref: ${escHtml(p.transactionId)}` : ''}
            ${p.note ? ` · ${escHtml(p.note)}` : ''}
            <span class="funds-by-badge" title="${escHtml(byTitle)}">${byLabel}</span>
          </div>
          <div class="funds-weeks-line">Weeks: ${escHtml(this._fundsWeeksSummary(p.weeks))}${unassigned > 0 ? ` · <span class="funds-warn-text">${this._fundsFormatAmount(unassigned)} unassigned</span>` : ''}</div>
        </div>
        <div class="funds-hi-right">
          <div class="funds-hi-amount">${this._fundsFormatAmount(p.amount)}</div>
          ${isCashier ? `
          <div class="funds-hi-actions">
            <button class="btn btn-ghost btn-icon btn-sm btn-funds-edit" data-id="${escHtml(p.id)}" title="Edit payment" aria-label="Edit payment">${ICONS.editSm}</button>
            <button class="btn btn-ghost btn-icon btn-sm btn-funds-delete" data-id="${escHtml(p.id)}" title="Delete payment" aria-label="Delete payment" style="color:var(--error)">${ICONS.trash}</button>
          </div>` : ''}
        </div>
      </div>`;
  }

  // Grid cell tap: paid → payment details (cashier: edit); unpaid → record/submit for that week.
  _fundsCellClick(btn) {
    const hhId = btn.dataset.hh, week = btn.dataset.week, payId = btn.dataset.pay;
    const isCashier = this._isFundsCashier();
    if (payId) {
      const p = (this._fundsData.payments || []).find(x => x.id === payId);
      if (!p) return;
      if (isCashier) { this._openFundsPayModal({ payment: p }); return; }
      const when = p.date ? this._fundsWeekLabel(p.date, true) : '';
      this._toast(`Paid ${this._fundsFormatAmount(p.amount)}${when ? ' on ' + when : ''} — covers ${this._fundsWeeksSummary(p.weeks)}`, '');
      return;
    }
    if (btn.classList.contains('fg-na')) return;
    if (isCashier) { this._openFundsPayModal({ household: hhId, weeks: [week] }); return; }
    const user = this.auth?.currentUser;
    if (!user) { this._toast(`Week of ${this._fundsWeekLabel(week)} is unpaid`, ''); return; }
    this._openFundsSubmitModal({ household: hhId, weeks: [week] });
  }

  // ── Week picker (shared by the cashier "Record Payment" and member "Submit Receipt" modals)

  _fundsPickerInit(prefix, { household = '', weeks = null, amount = null, editId = null } = {}) {
    const sel = document.getElementById(`${prefix}-household`);
    sel.innerHTML = `<option value="">Select house…</option>` +
      this._fundsHouseholds().map(h => `<option value="${escHtml(h.id)}">${escHtml(h.name)}</option>`).join('');
    sel.value = household || '';
    this._fundsPicker = { prefix, editId, selected: new Set(weeks || []) };
    if (!weeks && household && amount) {
      this._fundsPicker.selected = new Set(this._fundsSuggestWeeks(household, Math.floor(amount / this._fundsRate()), editId));
    }
    document.getElementById(`${prefix}-amount`).value =
      amount != null ? amount : (weeks?.length ? weeks.length * this._fundsRate() : '');
    this._fundsPickerRender();
  }

  _fundsPickerRender() {
    const pk = this._fundsPicker;
    if (!pk) return;
    const box  = document.getElementById(`${pk.prefix}-weeks`);
    const hint = document.getElementById(`${pk.prefix}-weeks-hint`);
    const hhId = document.getElementById(`${pk.prefix}-household`).value;
    const hh   = this._fundsHousehold(hhId);
    if (!hh) {
      box.innerHTML = '<div class="form-hint">Select a house to choose weeks.</div>';
      hint.textContent = '';
      return;
    }
    const covered  = this._fundsCoverage(hhId, pk.editId);
    const thisWeek = this._fundsThisWeek();
    const start    = this._fundsWeekKey(hh.since || this._fundsData.startWeek || todayISO());
    let end = this._fundsAddWeeks(thisWeek, 8);
    for (const w of pk.selected) if (w > end) end = w;
    const sessionWeeks = this._fundsSessionWeeks();
    const weeks = this._fundsWeekRange(start, end)
      .filter(w => this._fundsIsPayableWeek(w, sessionWeeks, thisWeek) || pk.selected.has(w))
      .filter(w => !covered.has(w) || pk.selected.has(w))
      .filter(w => !hh.until || w <= this._fundsWeekKey(hh.until) || pk.selected.has(w));
    // Selected weeks outside the house's range (e.g. before `since`) still need to show
    for (const w of pk.selected) if (!weeks.includes(w)) weeks.push(w);
    weeks.sort();

    box.innerHTML = weeks.length ? weeks.map(w => `
      <button type="button" class="funds-week-chip ${pk.selected.has(w) ? 'active' : ''} ${w > thisWeek ? 'future' : ''} ${w === thisWeek ? 'current' : ''}" data-week="${w}">
        ${this._fundsWeekLabel(w)}${w.slice(0, 4) !== thisWeek.slice(0, 4) ? ` <small>${w.slice(0, 4)}</small>` : ''}
      </button>`).join('')
      : '<div class="form-hint">No weeks available.</div>';

    const rate   = this._fundsRate();
    const amount = parseFloat(document.getElementById(`${pk.prefix}-amount`).value) || 0;
    const n      = pk.selected.size;
    const diff   = amount - n * rate;
    const unpaidPast = this._fundsDueWeeks(hh).filter(w => !covered.has(w) && !pk.selected.has(w)).length;
    hint.innerHTML = `${n} week${n === 1 ? '' : 's'} × ${this._fundsFormatAmount(rate)} = ${this._fundsFormatAmount(n * rate)}`
      + (diff > 0 ? ` · <span class="funds-warn-text">${this._fundsFormatAmount(diff)} left unassigned</span>` : '')
      + (diff < 0 ? ` · <span class="funds-warn-text">amount is ${this._fundsFormatAmount(-diff)} short</span>` : '')
      + (unpaidPast ? ` · ${unpaidPast} other unpaid week${unpaidPast === 1 ? '' : 's'}` : '');
  }

  _bindFundsPicker(prefix) {
    document.getElementById(`${prefix}-household`)?.addEventListener('change', () => {
      const pk = this._fundsPicker;
      if (!pk || pk.prefix !== prefix) return;
      const hhId   = document.getElementById(`${prefix}-household`).value;
      const amtEl  = document.getElementById(`${prefix}-amount`);
      const n      = Math.max(1, Math.floor((parseFloat(amtEl.value) || 0) / this._fundsRate()));
      pk.selected  = new Set(hhId ? this._fundsSuggestWeeks(hhId, n, pk.editId) : []);
      if (!amtEl.value && pk.selected.size) amtEl.value = pk.selected.size * this._fundsRate();
      if (prefix === 'mfpay') {
        const memberEl = document.getElementById('mfpay-member');
        const hh = this._fundsHousehold(hhId);
        if (!memberEl.value.trim() && (hh?.members || []).length <= 1) memberEl.value = hh?.members?.[0] || hh?.name || '';
        this._fundsPayerSuggestions(hhId);
      }
      this._fundsPickerRender();
    });
    document.getElementById(`${prefix}-amount`)?.addEventListener('input', () => {
      const pk = this._fundsPicker;
      if (!pk || pk.prefix !== prefix) return;
      const hhId = document.getElementById(`${prefix}-household`).value;
      const amt  = parseFloat(document.getElementById(`${prefix}-amount`).value) || 0;
      const n    = Math.floor(amt / this._fundsRate());
      // Keep a hand-picked selection if it still matches the amount
      if (hhId && n !== pk.selected.size) pk.selected = new Set(this._fundsSuggestWeeks(hhId, n, pk.editId));
      this._fundsPickerRender();
    });
    document.getElementById(`${prefix}-weeks`)?.addEventListener('click', e => {
      const chip = e.target.closest('.funds-week-chip');
      const pk = this._fundsPicker;
      if (!chip || !pk || pk.prefix !== prefix) return;
      const w = chip.dataset.week;
      if (pk.selected.has(w)) pk.selected.delete(w); else pk.selected.add(w);
      document.getElementById(`${prefix}-amount`).value = pk.selected.size * this._fundsRate() || '';
      this._fundsPickerRender();
    });
  }

  _openFundsPayModal({ payment = null, household = '', weeks = null } = {}) {
    const today = todayISO();
    const isEdit = !!payment;
    document.getElementById('mfpay-edit-id').value = payment?.id || '';
    document.getElementById('mfpay-date').value   = payment?.date || today;
    const preHh = this._fundsHousehold(household);
    document.getElementById('mfpay-member').value = payment?.member
      || ((preHh?.members || []).length === 1 ? preHh.members[0] : '');
    document.getElementById('mfpay-txn').value    = payment?.transactionId || '';
    document.getElementById('mfpay-note').value   = payment?.note || '';
    const titleEl = document.getElementById('mfpay-title');
    if (titleEl) titleEl.textContent = isEdit ? 'Edit Payment' : 'Record Payment';
    const submitBtn = document.getElementById('btn-mfpay-submit');
    if (submitBtn) { submitBtn.textContent = isEdit ? 'Save Changes' : 'Record Payment'; submitBtn.disabled = false; }
    this._fundsPayerSuggestions(isEdit ? payment.household : household);
    this._fundsPickerInit('mfpay', isEdit
      ? { household: payment.household, weeks: payment.weeks || [], amount: payment.amount, editId: payment.id }
      : { household, weeks });
    this._openModal('modal-funds-pay');
    setTimeout(() => document.getElementById(isEdit || household ? 'mfpay-amount' : 'mfpay-household')?.focus(), 60);
  }

  // "Paid by" suggestions: the house's payers first, then every known singer.
  _fundsPayerSuggestions(hhId) {
    const list = document.getElementById('mfpay-member-list');
    if (!list) return;
    const members = this._fundsHousehold(hhId)?.members || [];
    const names = [...new Set([...members, ...(this.sessions?.allSingerNames?.() || [])])];
    list.innerHTML = names.map(n => `<option value="${escHtml(n)}">`).join('');
    const input = document.getElementById('mfpay-member');
    if (input) input.placeholder = members.length ? members.join(' / ') : 'Defaults to the house name';
  }

  _openFundsSubmitModal({ household = '', weeks = null } = {}) {
    const user = this.auth?.currentUser;
    const name = this._userProfile?.singerName || user?.displayName || '';
    document.getElementById('mfsub-date').value = todayISO();
    document.getElementById('mfsub-member').value = name;
    document.getElementById('mfsub-email').value = user?.email || '';
    document.getElementById('mfsub-txn').value = '';
    document.getElementById('mfsub-note').value = '';
    const hhId = household || this._fundsFindHousehold(name, user?.email)?.id || '';
    this._fundsPickerInit('mfsub', {
      household: hhId,
      weeks: weeks || (hhId ? this._fundsSuggestWeeks(hhId, 1) : null),
    });
    this._openModal('modal-funds-submit');
    setTimeout(() => document.getElementById('mfsub-amount')?.focus(), 60);
  }

  _openFundsSettingsModal() {
    document.getElementById('mfsettings-cashier').value = this._fundsData?.cashier || '';
    document.getElementById('mfsettings-rate').value    = this._fundsRate();
    document.getElementById('mfsettings-start').value   = this._fundsData?.startWeek || '';
    const box = document.getElementById('mfsettings-houses');
    box.innerHTML = this._fundsHouseholds().map(h => this._fundsHouseRowHTML(h)).join('');
    this._openModal('modal-funds-settings');
  }

  _fundsHouseRowHTML(h = {}) {
    return `
      <div class="funds-house-row" data-id="${escHtml(h.id || '')}">
        <div class="funds-house-top">
          <input type="text" class="form-input fh-name" placeholder="House name" value="${escHtml(h.name || '')}" autocomplete="off">
          <button type="button" class="btn btn-ghost btn-icon btn-sm fh-remove" title="Remove house" aria-label="Remove house" style="color:var(--error)">${ICONS.trash}</button>
        </div>
        <div class="funds-house-dates">
          <label>From <input type="date" class="form-input fh-since" value="${escHtml(h.since || this._fundsData?.startWeek || '')}"></label>
          <label>Until <input type="date" class="form-input fh-until" value="${escHtml(h.until || '')}"></label>
        </div>
        <label class="funds-house-field">Payers
          <input type="text" class="form-input fh-members" placeholder="Names, comma-separated" value="${escHtml((h.members || []).join(', '))}" autocomplete="off">
        </label>
        <label class="funds-house-field">Emails
          <input type="text" class="form-input fh-emails" placeholder="Comma-separated, optional" value="${escHtml((h.emails || []).join(', '))}" autocomplete="off">
        </label>
        ${h.id ? `
        <label class="funds-house-field">Merge into
          <select class="form-input fh-merge">
            <option value="">— keep separate —</option>
            ${this._fundsHouseholds().filter(o => o.id !== h.id).map(o => `<option value="${escHtml(o.id)}">${escHtml(o.name)}</option>`).join('')}
          </select>
        </label>` : ''}
      </div>`;
  }

  async _fundsCashierRecord() {
    const member  = document.getElementById('mfpay-member').value.trim();
    const hhId    = document.getElementById('mfpay-household').value;
    const amount  = parseFloat(document.getElementById('mfpay-amount').value);
    const date    = document.getElementById('mfpay-date').value;
    const txn     = document.getElementById('mfpay-txn').value.trim();
    const note    = document.getElementById('mfpay-note').value.trim();
    const editId  = document.getElementById('mfpay-edit-id')?.value || '';
    const weeks   = [...(this._fundsPicker?.selected || [])].sort();

    if (!hhId) { this._toast('Select a house', 'error'); return; }
    if (!amount || amount <= 0) { this._toast('Enter a valid amount', 'error'); return; }
    if (!date) { this._toast('Receipt date is required', 'error'); return; }
    if (!txn) { this._toast('UTR / Transaction ID is required', 'error'); return; }
    if (weeks.length * this._fundsRate() > amount) { this._toast('Amount does not cover the selected weeks', 'error'); return; }
    const payer = member || this._fundsHousehold(hhId)?.name || '';

    const btn = document.getElementById('btn-mfpay-submit');
    if (btn) { btn.disabled = true; btn.textContent = editId ? 'Saving…' : 'Recording…'; }

    try {
      const user = this.auth?.currentUser;
      if (editId) {
        // Edit existing payment in place
        const payments = this._fundsData.payments || [];
        const idx = payments.findIndex(p => p.id === editId);
        if (idx === -1) throw new Error('Payment not found');
        payments[idx] = {
          ...payments[idx],
          household: hhId,
          member: payer,
          amount,
          date,
          transactionId: txn,
          note: note || null,
          weeks,
        };
        this._fundsData.payments = payments;
        if (this.sessions?.commitFunds) {
          await this.sessions.commitFunds(this._fundsData, `Edit payment: ${payer}`);
          this._toast('Payment updated and saved to GitHub', 'success');
        } else {
          this._toast('Payment updated locally', '');
        }
        this._renderFunds();
      } else {
        const payment = {
          id:            genId(),
          household:     hhId,
          member:        payer,
          memberEmail:   null,
          amount,
          date,
          transactionId: txn,
          note:          note || null,
          weeks,
          recordedAt:    new Date().toISOString(),
          recordedBy:    user?.email || 'cashier',
          approvedAt:    new Date().toISOString(),
          approvedBy:    user?.email || 'cashier',
        };
        await this._fundsCommitPayment(payment, `Record payment: ${payer}`);
      }
      this._closeModal('modal-funds-pay');
    } catch (e) {
      this._toast('Error: ' + (e.message || 'could not save'), 'error');
      if (btn) { btn.disabled = false; btn.textContent = editId ? 'Save Changes' : 'Record Payment'; }
    }
  }

  async _fundsDeletePayment(paymentId) {
    const payment = (this._fundsData?.payments || []).find(p => p.id === paymentId);
    if (!payment) return;
    const ok = await this._confirm(
      'Delete payment',
      `Delete the ₹${payment.amount} payment from ${payment.member || '—'}? This cannot be undone.`,
      'Delete',
      { danger: true }
    );
    if (!ok) return;
    this._fundsData.payments = this._fundsData.payments.filter(p => p.id !== paymentId);
    if (this.sessions?.commitFunds) {
      try {
        await this.sessions.commitFunds(this._fundsData, `Delete payment: ${payment.member}`);
        this._toast('Payment deleted', 'success');
      } catch (e) {
        this._toast('Error deleting: ' + (e.message || ''), 'error');
        return;
      }
    } else {
      this._toast('Payment deleted locally', '');
    }
    this._renderFunds();
  }

  async _fundsSubmitReceipt() {
    const user   = this.auth?.currentUser;
    const member = document.getElementById('mfsub-member').value.trim();
    const email  = document.getElementById('mfsub-email').value.trim() || user?.email || null;
    const hhId   = document.getElementById('mfsub-household').value;
    const amount = parseFloat(document.getElementById('mfsub-amount').value);
    const date   = document.getElementById('mfsub-date').value;
    const txn    = document.getElementById('mfsub-txn').value.trim();
    const note   = document.getElementById('mfsub-note').value.trim();
    const weeks  = [...(this._fundsPicker?.selected || [])].sort();

    if (!member) { this._toast('Your name is required — please sign in', 'error'); return; }
    if (!hhId) { this._toast('Select the house you are paying for', 'error'); return; }
    if (!amount || amount <= 0) { this._toast('Enter a valid amount', 'error'); return; }
    if (!date) { this._toast('Receipt date is required', 'error'); return; }
    if (!txn) { this._toast('UTR / Transaction ID is required', 'error'); return; }
    if (weeks.length * this._fundsRate() > amount) { this._toast('Amount does not cover the selected weeks', 'error'); return; }

    const btn = document.getElementById('btn-mfsub-submit');
    if (btn) { btn.disabled = true; btn.textContent = 'Submitting…'; }

    try {
      if (!this._fundsLive) throw new Error('Firebase not available');
      await this._fundsLive.submitPayment({
        household:     hhId,
        member,
        memberEmail:   email,
        amount,
        date,
        transactionId: txn,
        note:          note || null,
        weeks,
        submittedAt:   new Date().toISOString(),
        submittedBy:   user?.email || 'unknown',
      });
      this._closeModal('modal-funds-submit');
      this._toast('Receipt submitted — awaiting cashier approval', 'success');
    } catch (e) {
      this._toast('Could not submit receipt: ' + (e.message || 'error'), 'error');
    } finally {
      if (btn) { btn.disabled = false; btn.textContent = 'Submit for Approval'; }
    }
  }

  async _fundsApprove(pendingId) {
    const item = this._fundsPending.find(p => p.id === pendingId);
    if (!item) return;

    const btn = document.querySelector(`.btn-funds-approve[data-id="${pendingId}"]`);
    if (btn) { btn.disabled = true; btn.textContent = 'Approving…'; }

    // Resolve the house (older submissions only carry a name/email)
    let hh = this._fundsHousehold(item.household) || this._fundsFindHousehold(item.member, item.memberEmail);
    if (!hh) {
      hh = { id: genId('hh'), name: item.member || item.memberEmail || 'Unknown', members: item.member ? [item.member] : [],
             emails: item.memberEmail ? [item.memberEmail] : [], since: this._fundsData.startWeek, until: null };
      this._fundsData.households.push(hh);
    }
    // Keep the member's chosen weeks unless another payment already covers them,
    // then top up oldest-first to what the amount pays for.
    const covered = this._fundsCoverage(hh.id);
    const weeks   = (item.weeks || []).filter(w => !covered.has(w));
    const n       = Math.floor(Number(item.amount || 0) / this._fundsRate());
    if (!Array.isArray(item.weeks) || weeks.length < (item.weeks || []).length) {
      for (const w of this._fundsSuggestWeeks(hh.id, n)) {
        if (weeks.length >= n) break;
        if (!weeks.includes(w)) weeks.push(w);
      }
    }

    const user = this.auth?.currentUser;
    const payment = {
      id:            genId(),
      household:     hh.id,
      member:        item.member,
      memberEmail:   item.memberEmail || null,
      amount:        item.amount,
      date:          item.date || null,
      transactionId: item.transactionId || null,
      note:          item.note || null,
      weeks:         weeks.sort(),
      recordedAt:    item.submittedAt || new Date().toISOString(),
      recordedBy:    item.submittedBy || 'member',
      approvedAt:    new Date().toISOString(),
      approvedBy:    user?.email || 'cashier',
    };

    try {
      await this._fundsCommitPayment(payment, `Approve payment: ${item.member}`);
      await this._fundsLive?.removePending(pendingId);
      this._toast('Payment approved and recorded', 'success');
    } catch (e) {
      this._toast('Error approving payment: ' + (e.message || ''), 'error');
      if (btn) { btn.disabled = false; btn.textContent = 'Approve ✓'; }
    }
  }

  async _fundsReject(pendingId) {
    const item = this._fundsPending.find(p => p.id === pendingId);
    if (!item) return;
    const ok = await this._confirm(
      'Reject submission',
      `Reject the ₹${item.amount} submission from ${item.member || item.memberEmail}?`,
      'Reject',
      { danger: true }
    );
    if (!ok) return;
    try {
      await this._fundsLive?.removePending(pendingId);
      this._toast('Submission rejected', '');
    } catch (e) {
      this._toast('Error: ' + (e.message || ''), 'error');
    }
  }

  async _fundsCommitPayment(payment, msg) {
    if (!this._fundsData) return;
    this._fundsData.payments = [...(this._fundsData.payments || []), payment];

    if (this.sessions?.commitFunds) {
      await this.sessions.commitFunds(this._fundsData, msg);
      this._toast('Payment recorded and saved to GitHub', 'success');
    } else {
      this._toast('Payment recorded locally (GitHub sync not enabled)', '');
    }
    this._renderFunds();
  }

  async _fundsSaveCashier() {
    const email = document.getElementById('mfsettings-cashier').value.trim().toLowerCase();
    const rate  = parseInt(document.getElementById('mfsettings-rate').value, 10);
    const start = document.getElementById('mfsettings-start').value;
    if (!email || !email.includes('@')) { this._toast('Enter a valid email', 'error'); return; }
    if (!rate || rate <= 0) { this._toast('Enter a valid weekly amount', 'error'); return; }
    if (!start) { this._toast('Collection start date is required', 'error'); return; }
    if (!this._fundsData) return;

    const households = [];
    const merges = new Map();   // merged-away house id → target id
    const names = new Set();
    const splitList = v => v.split(',').map(x => x.trim()).filter(Boolean);
    for (const row of document.querySelectorAll('#mfsettings-houses .funds-house-row')) {
      const name = row.querySelector('.fh-name').value.trim();
      if (!name) continue;
      const mergeInto = row.querySelector('.fh-merge')?.value;
      if (mergeInto) merges.set(row.dataset.id, mergeInto);
      const key = name.toLowerCase();
      if (!mergeInto && names.has(key)) { this._toast(`Duplicate house name: ${name}`, 'error'); return; }
      if (!mergeInto) names.add(key);
      const until = row.querySelector('.fh-until').value || null;
      const since = row.querySelector('.fh-since').value || start;
      if (until && until < since) { this._toast(`${name}: "Until" is before "From"`, 'error'); return; }
      households.push({
        id:     row.dataset.id || genId('hh'),
        name,
        members: splitList(row.querySelector('.fh-members').value),
        emails:  splitList(row.querySelector('.fh-emails').value.toLowerCase()),
        since,
        until,
      });
    }

    // Merge houses: follow chains (A→B→C), refuse cycles, fold payers/emails/dates into the target
    const finalTarget = id => {
      const seen = new Set();
      while (merges.has(id)) { if (seen.has(id)) return null; seen.add(id); id = merges.get(id); }
      return id;
    };
    const byId = new Map(households.map(h => [h.id, h]));
    const reassign = new Map();
    for (const [from] of merges) {
      const to = finalTarget(from);
      if (!to || !byId.has(to)) { this._toast('Houses can\'t be merged into each other in a loop', 'error'); return; }
      const src = byId.get(from), dst = byId.get(to);
      dst.members = [...new Set([...dst.members, ...src.members])];
      dst.emails  = [...new Set([...dst.emails, ...src.emails])];
      if (src.since < dst.since) dst.since = src.since;
      reassign.set(from, to);
    }
    const mergedHouses = households.filter(h => !merges.has(h.id));
    const kept = new Set(mergedHouses.map(h => h.id));
    const orphaned = (this._fundsData.payments || []).filter(p => !kept.has(reassign.get(p.household) || p.household));
    if (orphaned.length) {
      const orphanNames = [...new Set(orphaned.map(p => this._fundsHousehold(p.household)?.name || p.member))].join(', ');
      this._toast(`Can't remove ${orphanNames} — they have payments. Set an "Until" date instead.`, 'error');
      return;
    }

    if (merges.size) {
      const list = [...merges.keys()].map(id => `${byId.get(id).name} → ${byId.get(finalTarget(id)).name}`).join(', ');
      const ok = await this._confirm('Merge houses',
        `Merge ${list}? Their payments move to the combined house; weeks paid twice are shifted to the next unpaid weeks.`, 'Merge');
      if (!ok) return;
    }

    const old = JSON.parse(JSON.stringify({ cashier: this._fundsData.cashier, rate: this._fundsData.rate,
                  startWeek: this._fundsData.startWeek, households: this._fundsData.households, payments: this._fundsData.payments }));
    Object.assign(this._fundsData, { cashier: email, rate, startWeek: this._fundsWeekKey(start), households: mergedHouses });
    for (const p of this._fundsData.payments || []) if (reassign.has(p.household)) p.household = reassign.get(p.household);
    for (const id of new Set(reassign.values())) this._fundsResolveOverlaps(id);

    if (this.sessions?.commitFunds) {
      try {
        await this.sessions.commitFunds(this._fundsData, merges.size ? 'Merge funds houses' : 'Update funds settings');
        this._toast('Funds settings saved', 'success');
      } catch (e) {
        Object.assign(this._fundsData, old);
        this._toast('Error saving: ' + (e.message || ''), 'error');
        return;
      }
    } else {
      this._toast('Settings updated locally (GitHub sync not enabled)', '');
    }
    this._closeModal('modal-funds-settings');
    this._renderFunds();
  }

  _bindFunds() {
    // Payment record modal (cashier)
    document.getElementById('mfpay-close')?.addEventListener('click', () => this._closeModal('modal-funds-pay'));
    document.getElementById('btn-mfpay-cancel')?.addEventListener('click', () => this._closeModal('modal-funds-pay'));
    document.getElementById('modal-funds-pay')?.addEventListener('click', e => {
      if (e.target === document.getElementById('modal-funds-pay')) this._closeModal('modal-funds-pay');
    });
    document.getElementById('btn-mfpay-submit')?.addEventListener('click', () => this._fundsCashierRecord());

    // Submit receipt modal (member)
    document.getElementById('mfsub-close')?.addEventListener('click', () => this._closeModal('modal-funds-submit'));
    document.getElementById('btn-mfsub-cancel')?.addEventListener('click', () => this._closeModal('modal-funds-submit'));
    document.getElementById('modal-funds-submit')?.addEventListener('click', e => {
      if (e.target === document.getElementById('modal-funds-submit')) this._closeModal('modal-funds-submit');
    });
    document.getElementById('btn-mfsub-submit')?.addEventListener('click', () => this._fundsSubmitReceipt());

    // Settings modal
    document.getElementById('mfsettings-close')?.addEventListener('click', () => this._closeModal('modal-funds-settings'));
    document.getElementById('btn-mfsettings-cancel')?.addEventListener('click', () => this._closeModal('modal-funds-settings'));
    document.getElementById('modal-funds-settings')?.addEventListener('click', e => {
      if (e.target === document.getElementById('modal-funds-settings')) this._closeModal('modal-funds-settings');
    });
    document.getElementById('btn-mfsettings-save')?.addEventListener('click', () => this._fundsSaveCashier());
    document.getElementById('btn-mfsettings-add-house')?.addEventListener('click', () => {
      const box = document.getElementById('mfsettings-houses');
      box.insertAdjacentHTML('beforeend', this._fundsHouseRowHTML());
      box.lastElementChild?.querySelector('.fh-name')?.focus();
    });
    document.getElementById('mfsettings-houses')?.addEventListener('click', e => {
      e.target.closest('.fh-remove')?.closest('.funds-house-row')?.remove();
    });

    // Week pickers in the record / submit modals
    this._bindFundsPicker('mfpay');
    this._bindFundsPicker('mfsub');

    // Delegated click handler for all dynamic funds buttons (survives _renderFunds re-renders)
    document.getElementById('funds-content')?.addEventListener('click', e => {
      const approveBtn = e.target.closest('.btn-funds-approve');
      const rejectBtn  = e.target.closest('.btn-funds-reject');
      const editBtn    = e.target.closest('.btn-funds-edit');
      const deleteBtn  = e.target.closest('.btn-funds-delete');
      const cellBtn    = e.target.closest('.fg-cell[data-week]');
      if (cellBtn) this._fundsCellClick(cellBtn);
      if (approveBtn) this._fundsApprove(approveBtn.dataset.id);
      if (rejectBtn)  this._fundsReject(rejectBtn.dataset.id);
      if (editBtn) {
        const payment = (this._fundsData?.payments || []).find(p => p.id === editBtn.dataset.id);
        if (payment) this._openFundsPayModal({ payment });
      }
      if (deleteBtn) this._fundsDeletePayment(deleteBtn.dataset.id);
    });
  }

  // ─── Favourites ───────────────────────────────────────────────────────────

  async _toggleBhajanFavourite(bhajanId) {
    if (!await this.requireAuth('Sign in to save favourites')) return;
    try {
      const added = await this.favourites.toggle(bhajanId);
      this._updateFavButton(bhajanId);
      this._updateFavMark(bhajanId, added);
      this._toast(added ? 'Added to favourites' : 'Removed from favourites', added ? 'success' : '');
    } catch {
      this._toast('Could not update favourites', 'error');
    }
  }

  _updateFavButton(bhajanId) {
    const btn = document.getElementById('mbhajan-fav');
    if (!btn) return;
    const active = !!(this.auth?.currentUser && this.favourites.isFavourite(bhajanId));
    btn.innerHTML = active ? ICONS.heartFilled : ICONS.heart;
    btn.classList.toggle('fav-active', active);
    btn.title = active ? 'Remove from favourites' : 'Add to favourites';
  }

  _updateFavMark(bhajanId, isFav) {
    document.querySelectorAll(`.bhajan-item[data-id="${CSS.escape(bhajanId)}"] .bhajan-item-title`).forEach(titleEl => {
      let mark = titleEl.querySelector('.bhajan-fav-mark');
      if (isFav && !mark) {
        mark = document.createElement('span');
        mark.className = 'bhajan-fav-mark';
        mark.innerHTML = ICONS.heartSm;
        titleEl.appendChild(mark);
      } else if (!isFav && mark) {
        mark.remove();
      }
    });
  }
}

// ─── Boot ─────────────────────────────────────────────────────────────────────

window.addEventListener('DOMContentLoaded', () => { window._app = new App(); });

// ─── Install Prompt (defined outside the class so it can self-contain state) ─
// Methods are attached to the App prototype below for access via `this`.

App.prototype._initInstallPrompt = function () {
  // Never show if already running as installed PWA
  const isStandalone = window.matchMedia('(display-mode: standalone)').matches
    || window.navigator.standalone === true;
  if (isStandalone) return;

  // Don't show if dismissed within the last 14 days
  try {
    const ts = localStorage.getItem('mm-install-dismissed');
    if (ts && Date.now() - parseInt(ts, 10) < 14 * 24 * 60 * 60 * 1000) return;
  } catch { /* ignore */ }

  const isIOS = /iphone|ipad|ipod/i.test(navigator.userAgent);
  const isSafari = /^((?!chrome|android).)*safari/i.test(navigator.userAgent);

  if (isIOS && isSafari) {
    // iOS Safari: no beforeinstallprompt — show manual instructions after a delay
    setTimeout(() => this._showInstallPrompt('ios'), 4000);
    return;
  }

  // Chrome/Edge/Android: capture the browser's deferred install prompt
  window.addEventListener('beforeinstallprompt', e => {
    e.preventDefault();
    this._installDeferredPrompt = e;
    setTimeout(() => this._showInstallPrompt('native'), 3000);
  });

  window.addEventListener('appinstalled', () => this._dismissInstallPrompt());
};

App.prototype._showInstallPrompt = function (mode) {
  const banner = document.getElementById('install-prompt');
  if (!banner) return;

  if (mode === 'ios') {
    document.getElementById('install-prompt-desc')?.classList.add('hidden');
    document.getElementById('install-prompt-ios')?.classList.remove('hidden');
    const btn = document.getElementById('btn-install-app');
    if (btn) btn.classList.add('hidden');
  }

  banner.classList.remove('hidden');

  document.getElementById('btn-install-app')?.addEventListener('click', async () => {
    this._dismissInstallPrompt();
    if (this._installDeferredPrompt) {
      this._installDeferredPrompt.prompt();
      await this._installDeferredPrompt.userChoice;
      this._installDeferredPrompt = null;
    }
  }, { once: true });

  document.getElementById('btn-install-dismiss')?.addEventListener('click', () => {
    this._dismissInstallPrompt();
    try { localStorage.setItem('mm-install-dismissed', String(Date.now())); } catch { /* ignore */ }
  }, { once: true });
};

App.prototype._dismissInstallPrompt = function () {
  document.getElementById('install-prompt')?.classList.add('hidden');
};
