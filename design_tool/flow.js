// The session, start to finish.
//
// One screen is visible at a time. Which one is decided by what is on disk for
// this participant, never by a variable remembered in the page: fabrication
// takes the better part of an hour, and in that time the browser will be
// closed, the machine will sleep, or the tab will be reloaded. Reading the
// folder is also what Grasshopper does, so the two never disagree.
//
//   nothing on disk            -> design
//   <ID>_choices.json          -> the piece is being made
//   + <ID>_survey.json         -> finished
//
// The scan file is not a gate here. It appears while the participant is lying
// down and has nothing for them to do.

import * as store from './storage.js?v=53';
import * as avatar from './avatar.js?v=67';
import { OUTLINES, PATTERNS, BODY_INPUTS, ESTIMATES,
         SURVEY_SECTIONS, SURVEY_WORDS, SCALE_MAX, SCALE_LOW, SCALE_HIGH } from './content.js?v=52';

const $ = (sel) => document.querySelector(sel);
const el = (tag, cls, text) => {
  const n = document.createElement(tag);
  if (cls) n.className = cls;
  if (text !== undefined) n.textContent = text;
  return n;
};

const state = {
  pid: '',
  gender: '',
  outline: '',
  pattern: '',
  body_input: '',
};

let avatarReady = null;   // promise, so the models load while the intro is read

// ----------------------------------------------------------------- screens ---
// The canvas is a fixed layer behind all of this (see #stage-fixed): screens
// only toggle, and the camera does all the moving, so nothing ever jumps.
function show(name) {
  for (const s of document.querySelectorAll('.screen')) {
    s.hidden = s.dataset.screen !== name;
  }
  document.body.dataset.screen = name;
  const back = document.getElementById('back-btn');
  if (back) back.hidden = !(name in BACK);
  // Consent is affirmed on arrival, every arrival. Stepping back into this
  // screen must not inherit the tick that was left on it — the box standing
  // ticked in front of someone who has not read the page is exactly the thing
  // a consent affirmation cannot do.
  if (name === 'consent') resetConsent();
}

// Leaving one screen for another. show() swaps instantly, which is right when
// the canvas behind carries the movement; where it does not — the survey has no
// figure in it — the cut is visible. This is the fade the design screen already
// uses on its way out, .32s, matched to .screen.leaving in the stylesheet.
const LEAVE_MS = 320;
async function leaveTo(name) {
  const cur = document.querySelector(
    `.screen[data-screen="${document.body.dataset.screen}"]`);
  if (!cur || cur.hidden) { show(name); return; }
  cur.classList.add('leaving');
  await new Promise((r) => setTimeout(r, LEAVE_MS));
  cur.classList.remove('leaving');
  show(name);
}

// ---------------------------------------------------------------------- id ---
function initId() {
  const input = $('#id-input');
  const error = $('#id-error');

  const submit = async () => {
    let pid = input.value.trim().toUpperCase();
    error.textContent = '';
    // Only a real participant ID goes through: P followed by digits. Anything
    // else would create a stray folder the collective file then reports.
    // P5 and P05 are the same participant; folders are zero-padded, so the
    // ID is normalised before anything touches the disk.
    const m2 = pid.match(/^P(\d{1,3})$/);
    if (m2) {
      pid = 'P' + String(parseInt(m2[1], 10)).padStart(2, '0');
      input.value = pid;
    }
    if (!m2) {
      error.textContent = 'IDs look like P07 — the letter P and a number, as printed on your consent form.';
      return;
    }
    state.pid = pid;

    // Pick up where this participant left off. A returning ID is the normal
    // case after fabrication, not an error.
    const st = await store.stateOf(pid);
    if (st.survey) { show('done'); return; }
    if (st.choices) {
      const c = await store.readJSON(pid, 'choices');
      Object.assign(state, c || {});
      await toWaiting();
      return;
    }
    show('consent');
  };

  input.addEventListener('keydown', (e) => { if (e.key === 'Enter') submit(); });
  $('#id-next').addEventListener('click', submit);
}

// ----------------------------------------------------------------- consent ---
// The consent form is signed on paper before anyone reaches this screen. This
// is a confirmation that it happened, not the consent itself, and it is worded
// so it cannot be mistaken for one.
function resetConsent() {
  const box = $('#consent-box'), next = $('#consent-next');
  if (!box || !next) return;
  box.checked = false;
  next.disabled = true;
}

function initConsent() {
  const box = $('#consent-box');
  const next = $('#consent-next');
  box.addEventListener('change', () => { next.disabled = !box.checked; });
  next.addEventListener('click', () => goChooser());

  // The chooser announces the pick the moment it happens; the heading leaves
  // while the figure is still rising into its space.
  window.addEventListener('fd:pick', () => {
    document.querySelector('[data-screen="avatar"] .overlay.top')
      .classList.add('gone');
  });
}

// ----------------------------------------------------------------- chooser ---
// Entered from consent, and again from the design screen's Back: choosing the
// figure afresh, with any dressing removed.
async function goChooser() {
  show('avatar');
  document.querySelector('[data-screen="avatar"] .overlay.top')
    .classList.remove('gone');
  await avatarReady;
  avatar.showChooser((gender) => {
    state.gender = gender;
    buildDesign();
    show('design');
    avatar.setPiece(state.gender, state.outline, state.body_input, state.pattern);
  });
}

// -------------------------------------------------------------------- back ---
// Where Back leads from each screen. Absent screens have no way back — most
// deliberately: a submitted design is final, and the survey follows a
// fabrication that cannot be un-happened.
const BACK = { id: 'intro', consent: 'id', avatar: 'consent', design: 'chooser' };

function initBack() {
  let leaving = false;            // a second click during the fade would fade twice
  $('#back-btn').addEventListener('click', async () => {
    const from = document.body.dataset.screen;
    const to = BACK[from];
    if (to === 'chooser') {
      if (leaving) return;
      leaving = true;
      // The chrome melts and the figure dissolves on the same clock — the same
      // pairing the submit path uses — and only then does the chooser rise. Its
      // reframe is instant by necessity, so it has to land unseen.
      const d = document.querySelector('[data-screen="design"]');
      d.classList.add('leaving');
      await avatar.fadeOutFigures(320);
      d.classList.remove('leaving');
      goChooser();
      leaving = false;
    } else if (to) show(to);
  });
}

// ------------------------------------------------------------------ design ---
// One page, everything visible, changeable as often as they like. There is
// nothing to undo later, so the freedom belongs here.

function optionGroup(host, items, field, delay0 = 0) {
  host.textContent = '';
  items.forEach((item, i) => {
    const b = el('button', 'option');
    b.type = 'button';
    // The disc shows a snapshot of the choice once one exists (item.thumb);
    // until then, its initial. The name and explanation live beside the disc
    // and slide out on hover — towards the figure, whichever side they are on.
    // A thumb path may carry {g}, standing for the figure's own gender, so an
    // outline is previewed on the body the participant is designing for.
    const src = item.thumb
      && item.thumb.replace('{g}', (state.gender || 'female')[0]);
    const thumb = el('span', 'thumb', src ? undefined : item.label[0]);
    if (src) thumb.style.backgroundImage = 'url(' + src + ')';
    const info = el('span', 'info');
    info.append(el('span', 'option-label', item.label),
                el('span', 'option-blurb', item.blurb));
    b.append(thumb, info);
    b.addEventListener('click', () => {
      // clicking the selected disc again unselects it
      const again = state[field] === item.key;
      state[field] = again ? '' : item.key;
      for (const other of host.children) other.classList.remove('on');
      if (!again) b.classList.add('on');
      refreshReady();
      // dress the figure to match, live
      avatar.setPiece(state.gender, state.outline, state.body_input, state.pattern);
    });
    if (state[field] === item.key) b.classList.add('on');
    // Inline, not nth-child in CSS: the delay must survive any markup change,
    // and each group pops in its own order.
    b.style.animationDelay = (delay0 + i * 0.06).toFixed(2) + 's';
    host.appendChild(b);
  });
}

function refreshReady() {
  $('#design-ready').disabled =
    !(state.outline && state.pattern && state.body_input);
}

function buildDesign() {
  // All three groups start together; each pops through its own order.
  optionGroup($('#opt-pattern'), PATTERNS, 'pattern', 0.05);
  optionGroup($('#opt-body'), BODY_INPUTS, 'body_input', 0.05);
  optionGroup($('#opt-outline'), OUTLINES, 'outline', 0.05);
  refreshReady();
}

function initDesign() {
  // Start the three choices over; the figure stays, undressed.
  $('#design-reset').addEventListener('click', () => {
    state.outline = state.pattern = state.body_input = '';
    buildDesign();
    avatar.clearPieces();
  });

  $('#design-ready').addEventListener('click', () => {
    // Committing is final, so it is confirmed once, plainly.
    $('#confirm').hidden = false;
  });
  const closeConfirm = (after) => {
    const m = $('#confirm');
    m.classList.add('closing');
    setTimeout(() => {
      m.classList.remove('closing');
      m.hidden = true;
      if (after) after();
    }, 240);
  };
  $('#confirm-back').addEventListener('click', () => closeConfirm());

  $('#confirm-go').addEventListener('click', async () => {
    const btn = $('#confirm-go');
    // Freeze the pill's width before the label changes, or the button resizes
    // under the pointer — the jump. And hold the state long enough to read:
    // the write itself is a few milliseconds.
    btn.style.minWidth = btn.offsetWidth + 'px';
    btn.disabled = true;
    btn.textContent = 'Submitting…';
    const t0 = performance.now();
    const choices = {
      participant_id: state.pid,
      gender: state.gender,
      outline: state.outline,
      pattern: state.pattern,
      body_input: state.body_input,
      committed_at: new Date().toISOString().slice(0, 19),
    };
    try {
      await store.writeJSON(state.pid, 'choices', choices);
    } catch (e) {
      btn.disabled = false;
      btn.textContent = 'Submit';
      $('#confirm-error').textContent = 'Could not write the file: ' + e.message;
      return;
    }
    await new Promise((r) => setTimeout(r, Math.max(0, 700 - (performance.now() - t0))));
    // The modal folds and the design chrome melts at the same time — running
    // them one after the other read as a stutter — and the panel arrives once
    // both are gone.
    const d = document.querySelector('[data-screen="design"]');
    closeConfirm();
    setTimeout(() => d.classList.add('leaving'), 150);
    setTimeout(() => {
      d.classList.remove('leaving');
      toPreview();
    }, 480);
  });
}

// ----------------------------------------------------------------- preview ---
// The committed design and its meaning, side by side, before the physical part
// begins. Labels are looked up so the panel shows names, not keys.
const labelOf = (list, key) => (list.find((o) => o.key === key) || {}).label || key;

function toPreview() {
  $('#preview-id').textContent = state.pid;
  $('#pv-outline').textContent = labelOf(OUTLINES, state.outline);
  $('#pv-pattern').textContent = labelOf(PATTERNS, state.pattern);
  $('#pv-body').textContent = labelOf(BODY_INPUTS, state.body_input);
  const est = ESTIMATES[state.pattern] || {};
  $('#pv-time').textContent = est.time || '\u2014';
  $('#pv-material').textContent = est.material || '\u2014';
  show('preview');
  // The same figure the modal was floating over glides aside as the panel
  // arrives — one continuous view, not a cut — and then stands turning slowly,
  // a display piece rather than something to drag.
  const panel = document.querySelector('[data-screen="preview"] .panel');
  // Aside for the panel, and a little further down than the design screen:
  // a display piece sits low.
  if (panel && innerWidth > 900) avatar.panBy(panel.offsetWidth / 2, 850, -innerHeight * 0.05 + 5);
  avatar.zoomTo(1.1, 850); // grows on the same clock as the glide
  avatar.sway(true);
}

function initPreview() {
  $('#preview-go').addEventListener('click', () => {
    avatar.sway(false);
    avatar.zoomTo(1, 300);
    toWaiting();
  });
}

// ----------------------------------------------------------------- waiting ---
// Reached two ways: straight after submitting, and by typing an ID again after
// the page has been closed. Both land on the same screen with the same figure,
// which is the point of keeping the state on disk.
// Whether Begin scanning waits for <ID>_scan.3dm before letting the session go
// on. Off while the scanner runs on another machine: waiting for a file that
// cannot arrive would strand this screen, so the button simply hands over. Turn
// it on the day the scan is written into the session folder — everything below
// is already written for it, and nothing else has to change.
const WATCH_FOR_SCAN = false;

// The scanner daemon's REST API. Begin scanning now drives the real pipeline through it (create session,
// POST scan, poll status) — this works cross-machine over HTTP, so it no longer depends on WATCH_FOR_SCAN
// (that flag only concerns the on-disk <ID>_scan.3dm signal GH also reads). Defaults to this page's host
// on :5003 (the kiosk case: UI + daemon on the same machine); override with ?scanner=http://host:5003 .
// ?demo=1 — see storage.js. The camera is reported healthy and Begin scanning
// plays through without a scanner attached, so the flow can be recorded.
const DEMO = true;   // demo build: a constant, so no address can turn it off
const SCANNER_API = new URLSearchParams(location.search).get('scanner')
  || `${location.protocol}//${location.hostname}:5003`;

async function toWaiting() {
  // A text screen: the canvas fades out behind it on its own.
  $('#waiting-id').textContent = state.pid;
  // When the scan is watched for, the disk decides which half of this screen is
  // live, so closing the page mid-session and typing the ID again lands on the
  // true state rather than on a fresh-looking one.
  stopScanWatch(); stopScanPoll();     // nothing to watch until Begin is pressed
  const st = await store.stateOf(state.pid);
  hasSuccessfulScan = !!st.scan;
  setScanState(st.scan ? 'done' : 'idle');
  show('waiting');
  if (!st.scan) startScannerHealthPoll();
}

// The scanning step has three states on one screen: waiting to be started,
// running, and finished. Finished is the only one that reveals the researcher's
// arrow, and it is decided by the scan file being on disk — not by this page
// having watched it happen.
let currentScanState = 'idle';
let hasSuccessfulScan = false;
let activeScanWasRescan = false;
function setScanState(s) {
  currentScanState = s;
  const btn = $('#scan-begin'), note = $('#scan-status'), next = $('#waiting-next');
  if (s === 'done') hasSuccessfulScan = true;
  btn.textContent = hasSuccessfulScan ? 'Rescan' : 'Begin scanning';
  btn.classList.toggle('primary', !hasSuccessfulScan);
  btn.classList.toggle('ghost', hasSuccessfulScan);
  // Faded rather than hidden: `hidden` would take the button out of the layout
  // and everything below it would jump up the moment it was pressed.
  btn.classList.toggle('spent', s === 'running');
  btn.disabled = s === 'running';
  next.hidden = s !== 'done';
  note.hidden = !WATCH_FOR_SCAN || s === 'idle';
  note.className = 'note' + (s === 'done' && WATCH_FOR_SCAN ? ' good' : '');
  // Only claims a scan when one was actually seen on disk. While the scanner
  // lives elsewhere the note stays empty rather than reporting something this
  // page has no way of knowing.
  note.textContent = !WATCH_FOR_SCAN ? ''
  : s === 'running' ? 'Scanning… this screen continues by itself when the scan lands.'
  : s === 'done'    ? 'Scan received.'
  : '';
}

// Polls the session folder for <ID>_scan.3dm. The scanner writes that file, so
// its appearance is the honest signal that the scan finished — true whether the
// scan was launched from this page or run by hand beside it.
let scanWatch = null;
function stopScanWatch() {
  if (scanWatch) { clearInterval(scanWatch); scanWatch = null; }
}
function startScanWatch() {
  stopScanWatch();
  scanWatch = setInterval(async () => {
    const st = await store.stateOf(state.pid).catch(() => null);
    if (st && st.scan) { stopScanWatch(); setScanState('done'); }
  }, 2000);
}

// --- scanner-API path: Begin scanning triggers OUR pipeline and polls its status ------------------
// #scan-status carries the message directly (the setScanState() note is gated on WATCH_FOR_SCAN; this
// path reports regardless). On error the button returns to 'idle' so the researcher can retry.
function scanNote(text, cls) {
  const n = $('#scan-status');
  n.hidden = !text;
  n.className = 'note' + (cls ? ' ' + cls : '');
  n.textContent = text || '';
}
let scanPoll = null;
function stopScanPoll() { if (scanPoll) { clearInterval(scanPoll); scanPoll = null; } }
let scannerHealthPoll = null;
function stopScannerHealthPoll() {
  if (scannerHealthPoll) { clearInterval(scannerHealthPoll); scannerHealthPoll = null; }
}
async function refreshScannerHealth() {
  if (currentScanState !== 'idle') return;
  const btn = $('#scan-begin');
  if (DEMO) { btn.disabled = false; scanNote('', ''); return; }
  try {
    const r = await fetch(`${SCANNER_API}/status`, { cache: 'no-store' });
    const status = await r.json().catch(() => ({}));
    if (!r.ok || !status.live) {
      btn.disabled = true;
      scanNote(status.error || 'Camera unavailable. Check Gemini 336 USB/power.', 'bad');
      return;
    }
    btn.disabled = false;
    scanNote('', '');
  } catch (e) {
    btn.disabled = true;
    scanNote('Scanner service unavailable: ' + e.message, 'bad');
  }
}
function startScannerHealthPoll() {
  stopScannerHealthPoll();
  refreshScannerHealth();
  scannerHealthPoll = setInterval(refreshScannerHealth, 2000);
}
function pollScanStatus() {
  stopScanPoll();
  scanPoll = setInterval(async () => {
    let s;
    try { s = await (await fetch(`${SCANNER_API}/api/sessions/${state.pid}/status`)).json(); }
    catch { return; }                              // transient network — keep polling
    const scan = s.scan || {};
    if (s.status === 'ready' || scan.status === 'ready') {
      stopScanPoll(); setScanState('done');
      scanNote(activeScanWasRescan ? 'Rescan received. It replaced the previous scan.' : 'Scan received.', 'good');
    } else if (s.status === 'error' || scan.status === 'error') {
      stopScanPoll(); setScanState(hasSuccessfulScan ? 'done' : 'idle');
      const prefix = activeScanWasRescan ? 'Rescan failed; the previous scan was not replaced: ' : 'Scan failed: ';
      scanNote(prefix + (scan.error || 'see the scanner'), 'bad');
      if (!hasSuccessfulScan) startScannerHealthPoll();
    } else {
      scanNote('Scanning… this screen continues by itself when the scan lands.', '');
    }
  }, 2000);
}
async function beginScan() {
  const replacing = hasSuccessfulScan;
  if (replacing && !window.confirm(
    'Start a replacement scan? The current scan stays in place unless the new scan succeeds.')) return;
  activeScanWasRescan = replacing;
  stopScannerHealthPoll();
  scanNote(replacing ? 'Checking the camera for a rescan…' : 'Checking the camera…', '');
  if (DEMO) {
    setScanState('running');
    scanNote(replacing ? 'Starting the rescan…' : 'Starting the scan…', '');
    setTimeout(() => { setScanState('done'); scanNote('Scan received.', 'good'); }, 4000);
    return;
  }
  try {
    const j = (r) => r.json().catch(() => ({}));
    const healthResponse = await fetch(`${SCANNER_API}/status`, { cache: 'no-store' });
    const health = await j(healthResponse);
    if (!healthResponse.ok || !health.live) {
      throw new Error(health.error || 'Gemini 336 is not live. Check USB/power.');
    }
    setScanState('running'); scanNote(replacing ? 'Starting the rescan…' : 'Starting the scan…', '');
    // idempotent: create the session + save the choices, then trigger the (async) scan
    await fetch(`${SCANNER_API}/api/sessions`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ participant: state.pid, gender: state.gender }) });
    await fetch(`${SCANNER_API}/api/sessions/${state.pid}/choices`, {
      method: 'PUT', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ gender: state.gender, outline: state.outline,
                             pattern: state.pattern, body_input: state.body_input }) }).catch(() => {});
    const openInRhino = !!document.getElementById('scan-open-rhino')?.checked;   // dev checkbox
    const r = await fetch(`${SCANNER_API}/api/sessions/${state.pid}/scan`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ open: openInRhino }) });
    const res = await j(r);
    if (r.status !== 202 && !res.ok) throw new Error(res.error || `HTTP ${r.status}`);
    pollScanStatus();                              // -> 'done' (reveals the researcher's arrow) or 'idle' on error
  } catch (e) {
    setScanState(hasSuccessfulScan ? 'done' : 'idle');
    scanNote((replacing ? 'Rescan unavailable; the previous scan was not replaced: ' : 'Scan unavailable: ') + e.message, 'bad');
    if (!hasSuccessfulScan) startScannerHealthPoll();
  }
}


// Shown from the moment the choices are saved until fabrication is over: the
// same screen the participant returns to if the page is reloaded. The arrow in
// the corner is the researcher's, not theirs — only the researcher can tell
// that the scan and the print both went well.
function initWaiting() {
  // Where the scanner gets started. The call belongs on this line; until it is
  // wired, pressing this begins watching for the file the scanner writes, so a
  // scan run by hand beside the page advances the screen exactly the same way.
  // WIRED: Begin scanning triggers our scanner pipeline (create session -> POST scan -> poll status).
  // The arm is already at scan_pos, so nothing has to move first. Falls back gracefully (button returns
  // to idle) if the daemon is unreachable, so the researcher can retry or run a scan by hand.
  $('#scan-begin').addEventListener('click', beginScan);

  $('#waiting-next').addEventListener('click', () => {
    stopScanWatch(); stopScanPoll(); stopScannerHealthPoll();
    buildSurvey();               // built before the fade, so it is ready to rise
    leaveTo('survey');
  });
}

// ------------------------------------------------------------------ survey ---
function buildSurvey() {
  const host = $('#survey-questions');
  host.textContent = '';
  // Clear the footage request too. It is static markup, so without this the
  // next participant's survey opens with the last one's answer already ticked,
  // and receive_footage records a request nobody made.
  $('#survey-footage').checked = false;

  const scaleRow = (block) => {
    const row = el('div', 'scale');
    row.appendChild(el('span', 'scale-end', SCALE_LOW));
    for (let i = 1; i <= SCALE_MAX; i++) {
      const b = el('button', 'dot', String(i));
      b.type = 'button';
      b.addEventListener('click', () => {
        for (const o of row.querySelectorAll('.dot')) o.classList.remove('on');
        b.classList.add('on');
        block.dataset.answer = i;
      });
      row.appendChild(b);
    }
    row.appendChild(el('span', 'scale-end', SCALE_HIGH));
    return row;
  };

  for (const section of SURVEY_SECTIONS) {
    host.appendChild(el('h3', 'survey-section', section.title));
    for (const q of section.items) {
      const block = el('div', 'question');
      block.appendChild(el('p', 'question-label', q.label));
      block.appendChild(scaleRow(block));
      block.dataset.key = q.key;
      host.appendChild(block);
    }
  }

  host.appendChild(el('h3', 'survey-section', 'In your own words'));
  for (const q of SURVEY_WORDS) {
    const block = el('div', 'question');
    block.appendChild(el('p', 'question-label', q.label));
    if (q.type === 'choice') {
      const row = el('div', 'choices');
      for (const opt of q.options) {
        const b = el('button', 'pill', opt);
        b.type = 'button';
        b.addEventListener('click', () => {
          for (const o of row.querySelectorAll('.pill')) o.classList.remove('on');
          b.classList.add('on');
          block.dataset.answer = opt;
        });
        row.appendChild(b);
      }
      block.appendChild(row);
    } else {
      const t = el('textarea');
      t.rows = 3;
      t.addEventListener('input', () => { block.dataset.answer = t.value; });
      block.appendChild(t);
    }
    block.dataset.key = q.key;
    host.appendChild(block);
  }
}

function initSurvey() {
  $('#survey-send').addEventListener('click', async () => {
    const answers = {};
    for (const block of document.querySelectorAll('#survey-questions .question')) {
      const a = block.dataset.answer;
      if (a !== undefined && a !== '') answers[block.dataset.key] = a;
    }
    const btn = $('#survey-send');
    btn.disabled = true;
    btn.textContent = 'Submitting\u2026';
    try {
      await store.writeJSON(state.pid, 'survey', {
        participant_id: state.pid,
        answers,
        // On file as its own field, not an answer: this is the flag the team
        // reads when sending footage out, with the email looked up in the
        // register — no address ever enters this repo.
        receive_footage: $('#survey-footage').checked ? 'yes' : 'no',
        completed_at: new Date().toISOString().slice(0, 19),
      });
    } catch (e) {
      btn.disabled = false;
      btn.textContent = 'Finish';
      $('#survey-error').textContent = 'Could not write the file: ' + e.message;
      return;
    }
    show('done');
  });
}

// -------------------------------------------------------------------- done ---
function initDone() {
  $('#done-restart').addEventListener('click', () => {
    for (const k of Object.keys(state)) state[k] = '';
    $('#id-input').value = '';
    // Back to the intro rather than straight to the ID box: it is the start of
    // a session, it carries nothing of the participant who just left, and it is
    // a screen the researcher can leave standing between the two of them.
    show('intro');
  });
}

// -------------------------------------------------------------------- start ---
// There is no folder to connect any more (sessions live in the scanner's session
// DB via the API), so the tool boots straight into the intro.
avatarReady = avatar.init(document.getElementById('stage-fixed')).catch((err) => {
  console.error(err);
  $('#avatar-error').hidden = false;
  $('#avatar-error').textContent =
    'The figures did not load. Check both body .glb files are in ' +
    'design_tool/preview_renders/glb_for_render/in_git/body/ and that this ' +
    'page is served by a local server rather than opened from the file '+
    'system. ' + err;
});
initId();
initBack();
initConsent();
initDesign();
initPreview();
initWaiting();
initSurvey();
initDone();

$('#intro-start').addEventListener('click', () => show('id'));

show('intro');
