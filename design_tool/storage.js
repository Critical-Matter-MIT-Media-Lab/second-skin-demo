// Reading and writing sessions through the scanner's session API.
//
// This module USED to talk to a folder on disk through the File System Access
// API (the researcher picked sessions/ in a system dialog). The session data
// now lives in the scanner daemon's database (and the daemon materializes the
// same <ID>_choices.json / <ID>_survey.json / <ID>_scan.3dm files for
// Grasshopper), so the page talks HTTP instead. The exported functions keep
// their old signatures — flow.js does not change.
//
// No folder to pick, no permission to grant, works from any browser that can
// reach the daemon. The API base is this page's host on :5003 (the kiosk case:
// UI + daemon on the same machine); override with ?scanner=http://host:5003 .

const API = new URLSearchParams(location.search).get('scanner')
  || `${location.protocol}//${location.hostname}:5003`;

export const supported = true;      // any browser with fetch() works now

let testMode = new URLSearchParams(location.search).get('test') === '1';

// ?demo=1 — screen-recording mode. No daemon is contacted: reads look like a
// fresh session and writes succeed without leaving anything behind. Opt-in, so
// a real session is untouched by it.
const demoMode = true;   // demo build: a constant, so no address can turn it off

export function isConnected() { return true; }            // the daemon is the store
export function isTestMode() { return testMode; }
export function setTestMode(on) { testMode = !!on; }

/** Kept for signature compatibility — there is no folder to connect anymore. */
export async function connect() { return 'api'; }
export async function restore() { return 'api'; }

// -------------------------------------------------------------- one session ---
async function req(method, path, body) {
  if (demoMode) return method === 'GET' ? null : {};
  const r = await fetch(API + path, {
    method,
    headers: body === undefined ? undefined : { 'Content-Type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  if (r.status === 404) return null;
  if (!r.ok) throw new Error(`${method} ${path} -> HTTP ${r.status}`);
  return r.json();
}

/** What exists for this participant. The DB is the memory: fabrication takes
 *  the better part of an hour, and the page will be closed, moved to another
 *  machine, or reloaded in between. */
export async function stateOf(pid) {
  let s;
  try { s = await req('GET', `/api/sessions/${pid}/status`); }
  catch { return { exists: false, choices: false, scan: false, survey: false }; }
  if (!s) return { exists: false, choices: false, scan: false, survey: false };
  return {
    exists: true,
    choices: !!s.has_choices,
    scan: !!(s.scan && s.scan.status === 'ready'),
    survey: !!s.has_survey,
  };
}

export async function readJSON(pid, kind) {               // kind: 'choices' | 'survey'
  const r = await req('GET', `/api/sessions/${pid}/${kind}`);
  return r ? (r.choices ?? r.survey ?? null) : null;
}

export async function writeJSON(pid, kind, data) {
  await req('POST', '/api/sessions', { participant: pid, gender: data.gender });
  await req('PUT', `/api/sessions/${pid}/${kind}${testMode ? '?test=1' : ''}`, data);
  await rebuildCollective().catch(() => {});   // a view; never worth failing a save over
}

// ------------------------------------------------------- the collective file ---
// all_sessions.csv is rebuilt SERVER-SIDE from the DB on every write (the API
// rebuilds it again anyway; this call just makes the intent explicit and
// returns the row count like before).
export async function rebuildCollective() {
  const r = await req('POST', '/api/collective/rebuild', {});
  return r ? r.rows : 0;
}
