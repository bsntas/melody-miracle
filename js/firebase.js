// The Firebase project, and the one app every module shares.
//
// ─── One-time Firebase setup ─────────────────────────────────────────────────
// 1. Create a project at https://console.firebase.google.com
// 2. Build → Realtime Database → Create Database (any region, start in locked mode)
// 3. Go to the Rules tab and replace what's there with firebase-access-rules.json.
// 4. Project Settings → General → Your apps → Add web app → copy values below.
//    The API key is intentionally public; security is enforced by the DB rules above.
//    Note: databaseURL uses a regional subdomain for non-US databases, e.g.
//    https://<projectId>-default-rtdb.asia-southeast1.firebasedatabase.app
// ─────────────────────────────────────────────────────────────────────────────
const FIREBASE_CONFIG = {
  apiKey:            'AIzaSyB5ljPjYYHikxCZMFMa41oYHOHO41EeKso',
  authDomain:        'melody-miracle.firebaseapp.com',
  databaseURL:       'https://melody-miracle-default-rtdb.asia-southeast1.firebasedatabase.app',
  projectId:         'melody-miracle',
  storageBucket:     'melody-miracle.firebasestorage.app',
  messagingSenderId: '26737059113',
  appId:             '1:26737059113:web:dd9019a0ca7f9968be0338',
};

import { initializeApp, getApps } from 'https://www.gstatic.com/firebasejs/10.12.0/firebase-app.js';
import { getDatabase } from 'https://www.gstatic.com/firebasejs/10.12.0/firebase-database.js';

export const getApp = () => getApps()[0] || initializeApp(FIREBASE_CONFIG);
export const getDb  = () => getDatabase(getApp());
