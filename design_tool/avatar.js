// The avatar viewer: two figures to choose between, then one to look at.
//
// Lifted out of the old single-purpose session page so the flow can drive it.
// It renders into a container rather than the window, because on the preview
// screen it shares the page with a column of text.

import * as THREE from 'three';
import { GLTFLoader }    from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';

/** The demo build's meshes are meshopt-compressed, so every loader
 *  needs the decoder. Uncompressed files still load through it. */
const gltfLoader = () => new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';

// Keys match the `gender` values written into <ID>_choices.json.
// The same body meshes the piece library was built on — one source for the
// chooser, the design screen and the preview, so a piece worn by the figure
// aligns by construction. The files are in millimetres; loading scales them
// to metres.
const ASSETS = 'design_tool/preview_renders/glb_for_render/in_git/body/';
const AVATARS = {
  female: ASSETS + 'f_body_3D.glb',
  male:   ASSETS + 'm_body_3D.glb',
};
// Bump only when a body .glb is re-exported; see the loader below for why this
// is a fixed stamp rather than a timestamp.
const BODY_V = '1';
const MM = 0.001;
const ORDER = ['female', 'male'];   // left to right on the choose screen

const GAP        = 0.45;   // metres of clear space between the two figures
const VIEW_DIR   = new THREE.Vector3(0, 0.10, 1).normalize();   // ~6 degrees above eye level
const FIT        = 1.15;   // camera distance as a multiple of the fit distance
const ANIM_MS    = 1350;

// ------------------------------------------------------------------ palette
// Every colour the figure and its pieces are made of, in one place. They only
// mean anything against each other — the piece has to read on the skin, and the
// skin has to stay a mannequin rather than become the subject — so they are set
// here rather than at the four places that use them. Both figures take the same
// values; there is no such thing as a female grey and a male grey.
//
// The same greys are used outside the browser: backend/scripts/render_scanning.py
// lights the scanning still with them, so the machine's mannequin and this one
// are the same object. Change one and change the other.
const SKIN_COLOR  = 0xc9c6c2;   // the mannequin: light grey, a shade warm
const SHELL_COLOR = 0x5c5c5c;   // an outline with no pattern yet: a grey shell
const PIECE_SOLID = 0xffffff;   // a pattern lying on the skin: pure white
// White is the ceiling for a base colour, so past it the only way up is to stop
// depending on the light: a little self-lit white raises the thread above
// whatever the key is doing to the body it lies on, and keeps it bright on the
// shaded side of the figure, where it used to disappear.
const PIECE_GLOW  = 0.30;
const RIM_COLOR   = 0xffffff;   // the outline drawn along a shell's free edges

const REFLECT      = 0.13; // strength of the mirrored copy at the floor line
const FADE_DEPTH   = 1.15; // metres below the floor at which it reaches zero
const REFLECT_ROOM = 0.55; // metres kept clear below the feet so it is not cropped

let container, renderer, scene, camera, controls;
let viewHalfHeight = 1;
let mode = 'idle';          // idle | choosing | animating | detail
let anim = null;
let intro = null;           // the figures' entrance fade
let off = { x: 0, y: 0 };   // view offset, in pixels — how panels nudge the figure
let offAnim = null;
let swaying = false;        // display mode: the camera arcs, the mouse rests
let onPick = null;
const avatars = {};         // gender -> { root, refl, size, home, height }

const W = () => container.clientWidth;
const H = () => container.clientHeight;

// ------------------------------------------------------------ camera fit ---
// Where the camera has to sit to fit something `size` across, looking at
// `target`. Used by both screens, so the framing rule is stated once.
function frameFor(size, target) {
  const half = Math.max(size.y / 2, (size.x / 2) / (W() / H()));
  return {
    halfHeight: half * FIT,
    position: VIEW_DIR.clone().multiplyScalar(20).add(target),
    target: target.clone(),
  };
}

function setFrustum(half) {
  viewHalfHeight = half;
  const halfW = half * (W() / H());
  camera.left = -halfW; camera.right = halfW;
  camera.top = half;    camera.bottom = -half;
  if (off.x || off.y) camera.setViewOffset(W(), H(), off.x, off.y, W(), H());
  camera.updateProjectionMatrix();
}

function applyView(v) {
  camera.position.copy(v.position);
  setFrustum(v.halfHeight);
  controls.target.copy(v.target);
  controls.update();
}

// ------------------------------------------------------------- reflection ---
// A plain transparent copy reads as a sticker: the reflection has to fade as it
// goes down, or it is as solid at the head as at the feet. Three lines injected
// into the standard shader multiply alpha by depth below the floor.
function reflectionMaterial() {
  const m = new THREE.MeshStandardMaterial({
    color: SKIN_COLOR, roughness: 0.75, metalness: 0.0,
    side: THREE.DoubleSide, transparent: true, opacity: REFLECT,
    depthWrite: false,
  });
  m.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying float vWorldY;')
      .replace('#include <begin_vertex>',
               '#include <begin_vertex>\nvWorldY = (modelMatrix * vec4(transformed, 1.0)).y;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying float vWorldY;')
      .replace('#include <dithering_fragment>',
               '#include <dithering_fragment>\ngl_FragColor.a *= smoothstep(-' +
               FADE_DEPTH.toFixed(2) + ', 0.0, vWorldY);');
  };
  return m;
}

// ----------------------------------------------------------------- set up ---
export async function init(el) {
  container = el;

  scene = new THREE.Scene();
  scene.background = new THREE.Color(0x0b0a0a);

  // Orthographic, not perspective. Under perspective anything away from the
  // centre of the frame is seen slightly from the side, which on the choose
  // screen turned each avatar towards the middle. Parallel projection has no
  // vantage point, so both read as square-on wherever they stand, and sizes
  // stay honest once a design is placed on a body.
  camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0.01, 1000);

  renderer = new THREE.WebGLRenderer({ antialias: true });
  renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
  renderer.setSize(W(), H());
  container.appendChild(renderer.domElement);

  scene.add(new THREE.AmbientLight(0xffffff, 0.55));
  const key = new THREE.DirectionalLight(0xffffff, 2.6);
  key.position.set(1.2, 9, 2.2);      // high and slightly to the side, for form
  scene.add(key);

  controls = new OrbitControls(camera, renderer.domElement);
  controls.enableDamping = true;
  controls.enablePan = false;
  controls.enabled = false;
  // Under parallel projection zooming scales the frame, so minZoom / maxZoom
  // are the limits that apply; minDistance / maxDistance do nothing.
  controls.minZoom = 1;
  controls.maxZoom = 6;

  renderer.domElement.addEventListener('pointermove', (e) => {
    renderer.domElement.style.cursor = under(e) ? 'pointer' : 'default';
  });
  renderer.domElement.addEventListener('click', (e) => {
    const g = under(e);
    if (g) pick(g);
  });

  new ResizeObserver(() => {
    if (!W() || !H()) return;
    renderer.setSize(W(), H());
    if (mode === 'choosing') layoutChoosing();
    else setFrustum(viewHalfHeight);
  }).observe(container);

  let lastT = 0;
  renderer.setAnimationLoop((now) => {
    // Frame delta, capped: a background tab pauses rAF but not the clock, and
    // an uncapped delta would land every animation on its final frame.
    const dt = lastT ? Math.min(now - lastT, 50) : 16;
    lastT = now;
    if (intro) stepIntro(dt);
    if (fades.length) stepFades(dt);
    if (anim) stepAnim(now);
    if (offAnim) stepOffset(now);
    if (zoomAnim) stepZoom(now);
    if (swaying && mode === 'detail') stepSway(now, dt);
    else controls.update();
    renderer.render(scene, camera);
  });

  const loader = gltfLoader();
  const load = (url) => new Promise((res, rej) =>
    // A fixed stamp rather than Date.now(): the models are settled, and a fresh
    // URL on every load meant the lab machine re-downloaded both bodies on each
    // reload instead of reading its own cache. Bump BODY_V when a body .glb is
    // re-exported — that is the one moment a new copy is wanted.
    loader.load(url + '?v=' + BODY_V, (g) => res(g.scene), undefined, rej));

  const scenes = await Promise.all(ORDER.map((g) => load(AVATARS[g])));
  scenes.forEach((inner, i) => {
    // wrap rather than scale the root: the reflection flips the root's y
    // scale, which must stay independent of the unit conversion
    inner.scale.setScalar(MM);
    const root = new THREE.Group();
    root.add(inner);
    root.traverse((o) => {
      if (o.isMesh) {
        o.material = new THREE.MeshStandardMaterial({
          color: SKIN_COLOR, roughness: 0.75, metalness: 0.0,
          side: THREE.DoubleSide, transparent: true, opacity: 1,
        });
      }
    });

    // Each avatar's geometry sits some way off its own origin, by a different
    // amount per file, so `home` is the offset that brings it to x = z = 0 with
    // its feet on y = 0. Standing them on the floor rather than centring them
    // means the taller one grows upward instead of sticking out top and bottom.
    // Everything downstream places an avatar as home.x + <where I want it>;
    // writing position.x directly throws the centring away.
    const box = new THREE.Box3().setFromObject(root);
    const size = box.getSize(new THREE.Vector3());
    const centre = box.getCenter(new THREE.Vector3());
    const home = new THREE.Vector3(-centre.x, -box.min.y, -centre.z);
    const bboxMin = box.min.clone();   // the piece alignment measures from here
    root.position.copy(home);
    scene.add(root);

    // The reflection is a second copy mirrored through the floor: negate the y
    // position and the y scale. Cheaper and far easier to art-direct than a
    // real planar reflection, and the fade with depth is what sells it.
    const refl = root.clone(true);
    refl.position.set(home.x, -home.y, home.z);
    refl.scale.y = -1;
    refl.traverse((o) => { if (o.isMesh) o.material = reflectionMaterial(); });
    scene.add(refl);

    avatars[ORDER[i]] = { root, refl, size, home, bboxMin, height: size.y };
  });
}

// ----------------------------------------------------------------- pieces ---
// The live preview: prebaked combo meshes worn by the figure. They were
// modelled in the render library's millimetre frame; the figure .glb is the
// same body in metres with its own origin, so one constant transform maps
// between them — scale 1/1000, plus the offset between the two bounding-box
// corners. The piece rides as a child of the figure's root, so every move the
// figure makes (entrance, glide, sway) carries it for free.
const PIECES = 'design_tool/preview_renders/glb_for_render/';

// Loaded pieces, kept by url. Switching between two patterns used to re-fetch
// and re-parse tens of megabytes each time; parsing is what the main thread was
// stuck on. Clones share their geometry with the cached original, so a second
// showing costs nothing on the GPU either. Bounded, and what falls out is
// disposed — five patterns held forever is a hundred megabytes of buffers that
// no one is looking at.
const PIECE_CACHE_MAX = 4;
const pieceCache = new Map();

/** The first candidate whose every part loads, as [scene, colored, solid][].
 *  The deployed library contains every selectable combination; stepping over a
 *  missing asset remains as graceful degradation for an incomplete local copy.
 *  Other failures — a corrupt file or unavailable server — remain visible in
 *  the console. */
async function loadPiece(url) {
  const hit = pieceCache.get(url);
  if (hit) return hit;
  const scene = await new Promise((res, rej) =>
    gltfLoader().load(url, (x) => res(x.scene), undefined, rej));
  cachePiece(url, scene);
  return scene;
}

async function firstThatLoads(candidates) {
  for (const parts of candidates) {
    try {
      const loaded = [];
      for (const [url, colored, solid] of parts) {
        loaded.push([await loadPiece(url), colored, solid]);
      }
      return loaded;
    } catch (err) {
      const missing = err && (err.target instanceof XMLHttpRequest || err instanceof ProgressEvent);
      if (!missing) console.warn('piece failed to load:', err);
    }
  }
  return null;
}

function cachePiece(url, scene) {
  pieceCache.set(url, scene);
  while (pieceCache.size > PIECE_CACHE_MAX) {
    const [oldest, old] = pieceCache.entries().next().value;
    pieceCache.delete(oldest);
    old.traverse((o) => { if (o.isMesh) o.geometry.dispose(); });
  }
}
const GPREFIX = { female: 'f', male: 'm' };
const bodyBoundsCache = {};   // gender -> Promise<THREE.Box3> of the mm body

function bodyBounds(gender) {
  if (!bodyBoundsCache[gender]) {
    bodyBoundsCache[gender] = new Promise((res, rej) => {
      // The same url the figure itself is loaded from — AVATARS, stamp and
      // all — not a second one built out of PIECES. Two spellings of one
      // address is one too many: when the library moved into in_git/ this one
      // was left behind, it 404ed, the promise rejected, and every piece
      // silently failed to appear because its frame could not be worked out.
      // Sharing the url also means the browser hands back the body it already
      // has rather than fetching three megabytes again.
      gltfLoader().load(
        AVATARS[gender] + '?v=' + BODY_V,
        (g) => res(new THREE.Box3().setFromObject(g.scene)),
        undefined, rej);
    });
  }
  return bodyBoundsCache[gender];
}

function prepPieceMesh(o, colored, solid = false) {
  // Nothing is written to the geometry here, deliberately. Every piece already
  // sits 7 mm off the body: the lift happens once, at export, against the
  // BODY's normals — see backend/scripts/body_lift.py. Doing it at load meant
  // walking a million vertices on every showing, and, because the cache hands
  // out clones that share their geometry, writing to a copy everyone else was
  // holding: a piece grew a few millimetres each time it was chosen.
  const g = o.geometry;
  if (!g.attributes.normal) g.computeVertexNormals();
  o.material = colored
    ? new THREE.MeshStandardMaterial({
        vertexColors: true, roughness: 0.6, side: THREE.DoubleSide })
    // A shell is a wall standing off the body, and reads as provisional when it
    // is half-transparent. A pattern is a thread lying along it: at 0.55 over a
    // skin it has almost no contrast left, and where the strand's own
    // back faces blend over its front — which is most angles — it disappears
    // altogether. Solid, and dark enough to be read against the skin.
    : solid
    ? new THREE.MeshStandardMaterial({
        color: PIECE_SOLID, roughness: 0.42, side: THREE.DoubleSide,
        emissive: PIECE_SOLID, emissiveIntensity: PIECE_GLOW })
    : new THREE.MeshStandardMaterial({
        color: SHELL_COLOR, roughness: 0.65, side: THREE.DoubleSide,
        transparent: true, opacity: 0.55, depthWrite: false });
  // The rim: every edge owned by exactly one triangle is the outline. It draws
  // the free edge of a shell, which is what makes a shell read as a piece of
  // material rather than a smear on the body.
  //
  // Never for a pattern. A pattern is tubes: its free edges are the tube ends,
  // so the rim adds nothing to look at — and it costs a pass over every
  // triangle building string keys in a Map, which on a 1.4-million-triangle
  // pattern is the entire stall when switching between them.
  if (solid) return;
  const pos = g.attributes.position;
  const idx = g.index.array;
  const seen = new Map();
  for (let i = 0; i < idx.length; i += 3) {
    for (const [a, b] of [[idx[i], idx[i+1]], [idx[i+1], idx[i+2]], [idx[i+2], idx[i]]]) {
      const key = a < b ? a + '_' + b : b + '_' + a;
      seen.set(key, (seen.get(key) || 0) + 1);
    }
  }
  const verts = [];
  for (const [key, count] of seen) {
    if (count !== 1) continue;
    const [a, b] = key.split('_').map(Number);
    verts.push(pos.getX(a), pos.getY(a), pos.getZ(a),
               pos.getX(b), pos.getY(b), pos.getZ(b));
  }
  const rimG = new THREE.BufferGeometry();
  rimG.setAttribute('position', new THREE.Float32BufferAttribute(verts, 3));
  o.add(new THREE.LineSegments(rimG,
    new THREE.LineBasicMaterial({ color: RIM_COLOR, transparent: true, opacity: 0.85 })));
}

// Material fades, stepped by the render loop: a piece arrives and leaves by
// opacity, not by popping in and out of existence.
const fades = [];
function fadeMaterials(rootObj, to, ms, remove) {
  const mats = [];
  rootObj.traverse((o) => {
    if (o.material) {
      o.material.transparent = true;
      mats.push([o.material, o.material.opacity]);
    }
  });
  fades.push({ t: 0, ms, mats, to, rootObj, remove });
}
function stepFades(dt) {
  for (let i = fades.length - 1; i >= 0; i--) {
    const f = fades[i];
    f.t += dt;
    const k = Math.min(f.t / f.ms, 1);
    const e = 1 - Math.pow(1 - k, 3);
    for (const [m, from] of f.mats) m.opacity = from + (f.to - from) * e;
    if (k === 1) {
      if (f.remove) f.remove();
      fades.splice(i, 1);
    }
  }
}

let pieceToken = 0;

/** Dress the figure to match the current choices; any of them may be empty.
 *  outline+input -> the coloured combo; outline only -> its grey shell;
 *  input only -> the default torso colormap; pattern only -> the pattern on the
 *  default field; nothing -> bare figure.
 *
 *  Candidate states are ordered from the most specific combination to its
 *  partial-selection previews. Every complete selectable combination has its
 *  own prebaked mesh; the partial states support the interaction before all
 *  three axes have been selected. */
export async function setPiece(gender, outline, input, pattern) {
  const token = ++pieceToken;
  const av = avatars[gender];
  if (!av) return;

  // The piece on the figure now. It is not touched until its replacement is
  // loaded and standing next to it: fading it at the click left the figure bare
  // for the length of the load plus most of the arrival, which is the flicker
  // between one pattern and the next. The two cross now.
  const shed = (ms) => {
    const old = av.piece;
    if (!old) return;
    av.piece = null;
    // On its way out it stops writing depth. Two pieces both at 7 mm off the
    // body occupy the same shell and interpenetrate everywhere; while both are
    // on screen and both write depth, they fight over every pixel, which is the
    // flicker through the cross-fade. The one that is leaving gives way.
    old.traverse((o) => { if (o.material) o.material.depthWrite = false; });
    fadeMaterials(old, 0, ms, () => av.root.remove(old));
  };

  // What to dress the figure in, richest first. One state, one mesh: choosing
  // a pattern and a body input does not show the input's colourmap with threads
  // laid over it — it shows the bake of the two together, in which the input has
  // already shaped the pattern (m_default_curvature_polygon is polygon cells
  // sized by curvature). Stacking them would say the same thing twice.
  //
  // A candidate is still a list, because a state that does need two meshes can
  // be written as one; the first candidate whose parts all load is used. The
  // lower-priority candidates also keep the interface usable if a deployed asset
  // is temporarily unavailable or a local copy of the library is incomplete.
  //
  // Each part is [url, colored, solid]: colored reads vertex colours off the
  // mesh, solid is the pattern treatment (opaque, self-lit, no rim, no lift —
  // patterns are lifted off the body at export).
  // A piece is named by all three axes, with "default" standing in for one that
  // was not chosen: <g>_<outline>_<input>_<pattern>.glb — four parts, always.
  //
  // The top of the tree is where the file comes from, not what is in it.
  // Anything with a pattern is 15-30 MB and lives in from_drive/, which is
  // copied onto a machine by hand; everything else is in in_git/ and arrives
  // with the code. On a machine that has no from_drive/ the pattern fetches
  // simply fail, and the fallbacks below show the piece without its pattern —
  // which is why they are written as a list rather than a single address.
  //
  // Below that, the folder names the three slots and says which are in play.
  // An outline gets a folder of its own once it is combined with an input —
  // bodice_input_default — because that is how the library is split. Everything
  // else lives in default/, where the outline slot is the word "outline" rather
  // than a name: the grey shells of all five sit together in
  // default/outline_default_default rather than one to a folder. The pattern
  // folders spell the input out instead of saying "input", one folder per
  // combination, because those are the ones being carried between machines.
  //
  // backend/scripts/piece_paths.py builds the same strings. Change one, change
  // both — and check_assets.py will say so if they drift.
  const g = GPREFIX[gender];
  const url = (o, i, p) => {
    const name = `${g}_${o || 'default'}_${i || 'default'}_${p || 'default'}.glb`;
    if (p) {
      const folder = `${o || 'default'}_${i || 'default'}_pattern`;
      return `${PIECES}from_drive/${o ? folder : 'default/' + folder}/${name}`;
    }
    const slots = [o ? 'outline' : 'default', i ? 'input' : 'default'];
    const own = o && i;                 // an outline paired with an input
    const folder = (own ? o : 'default/' + slots[0]) + '_' + slots[1] + '_default';
    return `${PIECES}in_git/${folder}/${name}`;
  };

  const candidates = [];
  // All three is a pattern bake like the others: threads, no vertex colours.
  // Asking for vertexColors on a mesh that has none renders it black.
  if (outline && input && pattern) candidates.push([[url(outline, input, pattern), false, true]]);
  if (outline && input)            candidates.push([[url(outline, input, ''), true, false]]);
  // An outline with a pattern and no input is a state of its own — piece_paths
  // gives it a folder, check_assets expects it, and the exporter writes it. It
  // was the one combination this list never asked for, so a participant who
  // chose a shape and a pattern but no reading of their body was shown the bare
  // shell, and the bake for exactly what they had chosen sat there unopened.
  if (outline && pattern)          candidates.push([[url(outline, '', pattern), false, true]]);
  if (input && pattern)            candidates.push([[url('', input, pattern), false, true]]);
  if (outline)                     candidates.push([[url(outline, '', ''), false, false]]);
  if (input)                       candidates.push([[url('', input, ''), true, false]]);
  if (pattern)                     candidates.push([[url('', '', pattern), false, true]]);
  if (!candidates.length) { shed(260); return; }   // nothing chosen: undress

  const [parts, bounds] = await Promise.all([firstThatLoads(candidates), bodyBounds(gender)]);
  if (token !== pieceToken) return;   // a newer choice already superseded this
  if (!parts) { shed(260); return; }   // no preview asset could be loaded

  const sceneIn = new THREE.Group();
  for (const [scene, colored, solid] of parts) {
    // A clone, never the cached original: prepPieceMesh writes materials onto
    // what it is given, and the fades then run on those materials.
    const part = scene.clone(true);
    part.traverse((o) => {
      if (o.isMesh) prepPieceMesh(o, colored, solid);
    });
    sceneIn.add(part);
  }
  // A piece arriving on a bare figure fades up from nothing. A piece replacing
  // another does not: it is simply there, and the one it replaces dissolves off
  // it. Fading both at once means two half-transparent patterns superimposed
  // for half a second, which reads as a fault rather than a transition.
  const replacing = !!av.piece;
  const targets = [];
  if (!replacing) {
    sceneIn.traverse((o) => {
      if (o.material) {
        targets.push([o.material, o.material.opacity]);
        o.material.transparent = true;
        o.material.opacity = 0;
      }
    });
  }
  const holder = new THREE.Group();
  holder.scale.setScalar(0.001);
  // align the mm frame's corner to the figure's corner: same body, so the
  // corners correspond exactly
  holder.position.set(
    av.bboxMin.x - bounds.min.x / 1000,
    av.bboxMin.y - bounds.min.y / 1000,
    av.bboxMin.z - bounds.min.z / 1000);
  holder.add(sceneIn);
  av.root.add(holder);
  shed(340);                       // the outgoing piece dissolves off the new one
  av.piece = holder;
  for (const [m, resting] of targets) {
    // Opaque again once it has arrived. A material left transparent renders in
    // the transparent pass forever, where a self-crossing tube sorts against
    // itself and comes out patchy — the piece has to be opaque to be solid.
    fades.push({ t: 0, ms: 420, mats: [[m, 0]], to: resting,
                 remove: resting === 1 ? () => { m.transparent = false; } : null });
  }
}

/** Dissolve whatever figure is on screen, and resolve once it has gone.
 *  Going back from the design screen used to cut: the dressed figure vanished
 *  inside one frame and two fresh ones rose out of nothing. Fading first means
 *  the chooser's reframe — which is instant, and has to be — happens while
 *  there is nothing on screen to see it happen to. */
export function fadeOutFigures(ms = 320) {
  const pending = [];
  for (const g of ORDER) {
    const av = avatars[g];
    if (!av || !av.root.parent) continue;
    pending.push(new Promise((r) => fadeMaterials(av.root, 0, ms, r)));
    pending.push(new Promise((r) => fadeMaterials(av.refl, 0, ms, r)));
  }
  return Promise.all(pending);
}

/** Bare figure again — used by Reset and by a fresh chooser. */
export function clearPieces() {
  pieceToken++;
  for (const g of ORDER) {
    const av = avatars[g];
    if (av && av.piece) { av.root.remove(av.piece); av.piece = null; }
  }
}

// --------------------------------------------------------------- screens ---
function setX(av, x) {
  // Figure and reflection are siblings, not parent and child, so a click can
  // never land on the reflection.
  av.root.position.x = av.home.x + x;
  av.refl.position.x = av.home.x + x;
}

function layoutChoosing() {
  const [a, b] = ORDER.map((g) => avatars[g]);
  const span = (a.size.x + b.size.x) / 2 + GAP;
  setX(a, -span / 2);
  setX(b,  span / 2);

  const width  = a.size.x + b.size.x + GAP;
  const height = Math.max(a.height, b.height);

  // The canvas is the whole window, and the heading sits over its top — so
  // the headroom is framed here, by the camera, not by shrinking the canvas.
  // A quarter of the view is kept clear above the figures for the text, a
  // sliver below for the reflection to breathe.
  const M_TOP = 0.22, M_BOT = 0.03;
  const contentH = height + REFLECT_ROOM;
  const aspect = W() / H();
  // The divide bakes the enlargement into the frame rather than camera.zoom,
  // which would ride into the pick animation and leave the detail view big too.
  const CHOOSER_SCALE = 1.05;
  const half = Math.max(contentH / (1 - M_TOP - M_BOT) / 2,
                        (width / 2) / aspect * FIT) / CHOOSER_SCALE;
  // Place the view so the heads sit exactly under the reserved top margin.
  const targetY = height + M_TOP * (2 * half) - half;
  const target = new THREE.Vector3(0, targetY, 0);
  applyView({
    halfHeight: half,
    position: VIEW_DIR.clone().multiplyScalar(20).add(target),
    target,
  });
  // The drop below the heading is a viewport shift, not a reframing: the
  // figures keep their size and simply stand lower. Negative y = down.
  panTo(0, -CHOOSER_DOWN_PX);
  camera.zoom = 1;
  camera.updateProjectionMatrix();
  mode = 'choosing';
}

/** Both figures, side by side, waiting to be clicked. They surface together:
 *  rising through the floor line while they fade in, their reflections rising
 *  to meet them — the material arriving, not a slide appearing. */
export function showChooser(cb) {
  onPick = cb;
  clearPieces();
  for (const g of ORDER) {
    const av = avatars[g];
    if (!av.root.parent) scene.add(av.root, av.refl);
    av.root.traverse((o) => { if (o.isMesh) o.material.opacity = 0; });
    av.refl.traverse((o) => { if (o.isMesh) o.material.opacity = 0; });
  }
  intro = { t: 0 };
  controls.enabled = false;
  layoutChoosing();
}

const CHOOSER_DOWN_PX = 30;

const INTRO_MS = 1500;

function stepIntro(dt) {
  intro.t += dt;
  const k = Math.min(intro.t / INTRO_MS, 1);
  // Ease in and out: starting at full speed is what read as abrupt. The rise
  // gathers, carries, and settles.
  const e = k < 0.5 ? 4 * k * k * k : 1 - Math.pow(-2 * k + 2, 3) / 2;
  for (const g of ORDER) {
    const av = avatars[g];
    // Sink below the floor by a third of the height and rise to home. The
    // reflection mirrors the same offset, so figure and reflection meet at
    // the floor line exactly as the fade completes.
    const drop = (1 - e) * av.height * 0.33;
    av.root.position.y = av.home.y - drop;
    av.refl.position.y = -av.home.y + drop;
    av.root.traverse((o) => { if (o.isMesh) o.material.opacity = e; });
    av.refl.traverse((o) => { if (o.isMesh) o.material.opacity = e * REFLECT; });
  }
  if (k === 1) intro = null;
}

/** One figure, centred, free to rotate. Used when returning to a session that
 *  already has a gender on disk, so there is nothing to animate from. */
export function show(gender) {
  const chosen = avatars[gender];
  const other = avatars[ORDER.find((g) => g !== gender)];
  scene.remove(other.root, other.refl);
  if (!chosen.root.parent) scene.add(chosen.root, chosen.refl);
  setX(chosen, 0);
  const v = frameDetail(chosen);
  panTo(0, v.offY);
  applyView(v);
  camera.zoom = 1;
  camera.updateProjectionMatrix();
  controls.enabled = true;
  mode = 'detail';
}

/** The one-figure framing. The orbit target sits at the waist, so rotating
 *  and zooming both pivot around the middle of the body; the composition —
 *  air above the head, figure seated low in the frame — is done with the view
 *  offset instead, which moves the picture without moving the pivot. */
function frameDetail(av) {
  const M_TOP = 0.12, M_BOT = 0.0;
  const contentH = av.height + REFLECT_ROOM;
  const aspect = W() / H();
  const half = Math.max(contentH / (1 - M_TOP - M_BOT) / 2,
                        (av.size.x / 2) / aspect * FIT);
  const span = 2 * half;
  // Where the view centre would sit if the composition were done by aiming.
  const composedY = av.height + M_TOP * span - half;
  const pivotY = av.height * 0.71;   // upper torso: zoom and orbit both anchor here
  const target = new THREE.Vector3(0, pivotY, 0);
  return {
    halfHeight: half,
    position: VIEW_DIR.clone().multiplyScalar(20).add(target),
    target,
    // Aiming at the waist put the view centre too high; the first term puts
    // the picture back where the composition wants it. The subtraction seats
    // the figure lower still — a POSITIVE y view offset moves the picture UP,
    // so lower means minus. (Three rounds of 'it got higher' were this sign.)
    offY: (pivotY - composedY) / span * H() - (H() * 0.05 - 40),
  };
}

/** Nudge the rendered view by screen pixels — the way a side panel asks the
 *  figure to move over. This is a viewport offset, not a camera move: the
 *  orbit target stays on the figure, so rotating still pivots around the body
 *  rather than around a point in empty space. */
export function panTo(x, y = 0, ms = 0) {
  if (ms <= 0) {
    off = { x, y };
    applyOffset();
    return;
  }
  offAnim = { t0: performance.now(), ms, fx: off.x, fy: off.y, tx: x, ty: y };
}

function applyOffset() {
  camera.setViewOffset(W(), H(), off.x, off.y, W(), H());
  camera.updateProjectionMatrix();
}

function stepOffset(now) {
  const k = Math.min((now - offAnim.t0) / offAnim.ms, 1);
  const e = k < 0.5 ? 4 * k * k * k : 1 - Math.pow(-2 * k + 2, 3) / 2;
  off.x = offAnim.fx + (offAnim.tx - offAnim.fx) * e;
  off.y = offAnim.fy + (offAnim.ty - offAnim.fy) * e;
  applyOffset();
  if (k === 1) offAnim = null;
}

/** Whether a chosen figure is already on screen — the flow uses this to keep
 *  the current view instead of re-centring it. */
export function inDetail() { return mode === 'detail'; }

/** Zoom the whole view; 1 is the framed size. Ortho, so this scales the
 *  frustum — the figure grows in place. Give it a duration and it eases
 *  there instead of snapping. */
let zoomAnim = null;
export function zoomTo(z, ms = 0) {
  if (ms <= 0) {
    zoomAnim = null;
    camera.zoom = z;
    camera.updateProjectionMatrix();
    return;
  }
  zoomAnim = { t0: performance.now(), ms, from: camera.zoom, to: z };
}

function stepZoom(now) {
  const k = Math.min((now - zoomAnim.t0) / zoomAnim.ms, 1);
  const e = k < 0.5 ? 4 * k * k * k : 1 - Math.pow(-2 * k + 2, 3) / 2;
  camera.zoom = zoomAnim.from + (zoomAnim.to - zoomAnim.from) * e;
  camera.updateProjectionMatrix();
  if (k === 1) zoomAnim = null;
}

/** Pan sideways to a given x while leaving the composition's own y offset
 *  alone — the callers that make room for a panel do not know about it. */
export function panBy(x, ms = 0, dy = 0) { panTo(x, off.y + dy, ms); }

/** Display mode: the camera swings slowly through ±45° around the figure,
 *  like a piece on a stand. Orbit input rests while it is on — the two would
 *  fight over the same camera. */
let swayT0 = 0;
// The arc's amplitude is ramped rather than switched. Turning it off used to
// stop the camera dead, mid-swing; now the swing narrows to nothing and the
// figure comes to rest facing front, which is also where the mouse gets it back.
let swayAmp = 0, swayAmpTo = 0;
const SWAY_RAMP_MS = 700;

export function sway(on) {
  swayAmpTo = on ? 1 : 0;
  if (on) {
    if (!swaying) swayT0 = performance.now();   // phase from zero: no jump at the handover
    swaying = true;
  }
  // While easing out the camera is still being driven, so orbit waits for the
  // arc to come to rest rather than fighting it half way through.
  controls.enabled = !on && !swaying && mode === 'detail';
}

const SWAY_DEG = 45, SWAY_PERIOD_S = 12;

function stepSway(now, dt) {
  const gap = swayAmpTo - swayAmp;
  swayAmp += Math.sign(gap) * Math.min(Math.abs(gap), dt / SWAY_RAMP_MS);
  const th = Math.sin(((now - swayT0) / 1000) * (2 * Math.PI / SWAY_PERIOD_S))
           * (SWAY_DEG * Math.PI / 180) * swayAmp;
  const d = VIEW_DIR.clone().multiplyScalar(20);
  const t = controls.target;
  camera.position.set(
    t.x + d.z * Math.sin(th),
    t.y + d.y,
    t.z + d.z * Math.cos(th),
  );
  camera.lookAt(t);
  // Come to rest facing front, and only then hand the camera back.
  if (swayAmp === 0 && swayAmpTo === 0) {
    swaying = false;
    controls.enabled = mode === 'detail';
  }
}

// --------------------------------------------------------------- picking ---
const ray = new THREE.Raycaster();
const pointer = new THREE.Vector2();

function under(event) {
  if (mode !== 'choosing') return null;
  const r = renderer.domElement.getBoundingClientRect();
  pointer.x =  ((event.clientX - r.left) / r.width)  * 2 - 1;
  pointer.y = -((event.clientY - r.top)  / r.height) * 2 + 1;
  ray.setFromCamera(pointer, camera);
  for (const gender of ORDER) {
    if (ray.intersectObject(avatars[gender].root, true).length) return gender;
  }
  return null;
}

function pick(gender) {
  // Tell the page the choice is made, so the heading can leave before the
  // figure rises into the space it was occupying.
  window.dispatchEvent(new CustomEvent('fd:pick'));
  intro = null;
  const chosen = avatars[gender];
  const other  = avatars[ORDER.find((g) => g !== gender)];

  const to = frameDetail(chosen);
  anim = {
    t0: performance.now(),
    fromX: chosen.root.position.x - chosen.home.x,
    toX: 0,
    camFrom: camera.position.clone(),
    tgtFrom: controls.target.clone(),
    halfFrom: viewHalfHeight,
    to, chosen, other, gender,
  };
  panTo(0, to.offY, ANIM_MS);   // the composition offset rides the same clock
  mode = 'animating';
  renderer.domElement.style.cursor = 'default';
}

const ease = (t) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);

function stepAnim(now) {
  const k = ease(Math.min((now - anim.t0) / ANIM_MS, 1));

  setX(anim.chosen, anim.fromX + (anim.toX - anim.fromX) * k);
  camera.position.lerpVectors(anim.camFrom, anim.to.position, k);
  controls.target.lerpVectors(anim.tgtFrom, anim.to.target, k);
  // Under parallel projection the zoom-in is the frame narrowing, not the
  // camera moving closer.
  setFrustum(anim.halfFrom + (anim.to.halfHeight - anim.halfFrom) * k);

  const drop = k * anim.other.height * 0.33;
  anim.other.root.position.y = anim.other.home.y - drop;
  anim.other.refl.position.y = -anim.other.home.y + drop;
  anim.other.root.traverse((o) => { if (o.isMesh) o.material.opacity = 1 - k; });
  anim.other.refl.traverse((o) => { if (o.isMesh) o.material.opacity = REFLECT * (1 - k); });

  if (k === 1) {
    scene.remove(anim.other.root, anim.other.refl);
    controls.enabled = true;
    mode = 'detail';
    const g = anim.gender;
    anim = null;
    if (onPick) onPick(g);
  }
}
