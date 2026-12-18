// The game itself: dragging pieces, counting moves, hints and sound.
// The screens around it (title, puzzles, how to play, settings) are in screens.js.

const HINTS = 3;         // how many you get each time you start a puzzle

const FEEL = {
  pullOut: 3,          // the least you pull a piece before it's out, in cells. Most need more to get clear
  startDrag: 6,        // pixels the mouse moves before a piece starts to slide
  lockAxis: 0.15,      // a piece this close to where it started can still change direction
  tug: 0.4,            // how far the whole burr gives when you pull on a stuck piece, in cells
  hintTug: 0.3,        // how far a hinted piece nudges the way it should go, in cells
  snapSpeed: 22,       // how fast a piece settles into place when you let go
  leaveSpeed: 5,       // how fast a piece drifts on once it's out, in cells per second
  leaveTime: 0.45,     // and how many seconds it takes to fade away
  layApart: { 6: 3.4, 12: 4.4 }, // how far apart the pieces are shown once you've freed them all, in cells
  turnSpeed: 0.008,    // how far the view turns per pixel
  soundVolume: 0.4,    // how loud the knocks are
  soundBrightness: 700, // lower sounds more muffled, higher sounds sharper
};

const $ = id => document.getElementById(id);
const RADIANS = Math.PI / 180;
const { canvas, camera } = Draw || {};

let pieces = [], hits, level = 0, puzzle;
let moves = 0, lastMove = null, drag = null, hovered = null;
let hintsLeft = HINTS;
let hinted = null;          // the hint that's showing now: { piece, axis, dir, path, at }
let nudge = [0, 0, 0];      // the burr giving way a little when you pull on a stuck piece
let viewGoal = null;        // set while the view is turning back to the start
let won = false;            // all pieces are out, and the result shows once they've faded
let laid = false;           // the result is showing, with the freed pieces laid apart
let floor = -6;             // how high the table is that the burr's shadow falls on

// ---- Saved between visits ----

// `clean` has the puzzles you've solved without hints, `burr` is how many pieces you want to play with,
// and `going` has the puzzle you're halfway through, for each burr
let saved = { burr: '6', best: {}, clean: {}, going: {}, sound: true, volume: 'normal', theme: 'auto', woods: 'mixed' };
try { saved = { ...saved, ...JSON.parse(localStorage.getItem('burr-puzzle')) }; } catch { /* start fresh */ }
function save() {
  try { localStorage.setItem('burr-puzzle', JSON.stringify(saved)); } catch { /* play without saving */ }
}

// tools/finder.html opens the game with ?puzzle=... to try out a new one
const trial = new URLSearchParams(location.search).get('puzzle');
const trialBurr = Object.keys(BURRS).find(n => BURRS[n].isCode(trial));
const isTrial = !!trialBurr;

// Which burr you're playing with now, '6' or '12', and its puzzles. To swap it, use swapBurr in screens.js
let burr, list;
function useBurr(n) {
  burr = n;
  Burr = BURRS[n];
  list = isTrial ? [{ code: trial, ...(({ first, steps }) => ({ first, total: steps.length }))(Burr.solve(trial)) }]
    : LEVELS[n].filter(l => Burr.isCode(l.code) || console.warn('Skipped a puzzle with an impossible piece:', l.code));
}
useBurr(trialBurr || (BURRS[saved.burr] ? saved.burr : '6'));

const woods = () => LOOK.woods[saved.woods][burr];

const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;

// ---- Starting a puzzle ----

const makePieces = code => Burr.decode(code).map((cells, id) => ({
  id, cells,
  mesh: Draw.makeMesh(cells),
  wood: woods()[id],
  mark: Burr.STICKS.length > 8 ? id >> 1 : id, // see drawGhosts in draw.js
  axis: Burr.STICKS[id].axis,
  off: [0, 0, 0],      // where it is on the grid, or null once it's out
  pos: [0, 0, 0],      // where it's drawn, which can be in between
  alpha: 1, glow: 0, hint: 0, leaving: null,
  ghost: 0,            // how see-through it is, from 0 to 1, while another piece is hinted
  apart: null,         // where it's shown with the result
}));

const puzzleName = () => isTrial ? 'Trial puzzle' : `Puzzle ${level + 1}`;

function start(n) {
  level = n;
  startPuzzle(list[n]);
  $('title').textContent = puzzleName();
}

function startPuzzle(which) {
  puzzle = which;
  won = laid = false;
  pieces.forEach(p => Draw.freeMesh(p.mesh));
  pieces = makePieces(puzzle.code);
  hits = Burr.makeHits(pieces.map(p => p.cells));
  moves = 0; lastMove = null; drag = null; hovered = null;
  hintsLeft = HINTS; hinted = null;
  camera.target = middle();
  canvas.classList.remove('dragging', 'over-piece');
  showCounts();
  showDone();
}

// Saves the puzzle you're in after every move and hint, so you can close the page halfway
function saveProgress() {
  if (stashed || isTrial) return; // just practicing, or trying out a new puzzle
  if (inProgress()) {
    saved.going[burr] = {
      code: puzzle.code, places: offsets(), moves, hintsLeft,
      last: lastMove && { ...lastMove, piece: lastMove.piece.id },
      hinted: hinted && { ...hinted, piece: hinted.piece.id },
    };
  } else if (saved.going[burr]) delete saved.going[burr];
  else return;
  save();
}

// Back to where you were, if you were halfway through a puzzle with this burr
function resume() {
  const game = saved.going[burr], n = game ? list.findIndex(l => l.code === game.code) : -1;
  if (n < 0 || isTrial || game.places.length !== Burr.STICKS.length) return;
  start(n);
  const withPiece = what => what && { ...what, piece: pieces[what.piece] };
  pieces.forEach((p, i) => {
    p.off = game.places[i];
    if (p.off) p.pos = p.off.slice();
    else { p.alpha = 0; p.leaving = { axis: p.axis, dir: 1, time: FEEL.leaveTime }; }
  });
  ({ moves, hintsLeft } = game);
  lastMove = withPiece(game.last);
  hinted = withPiece(game.hinted);
  camera.target = middle();
  showCounts();
}

// Everything about the puzzle you're in, to put it aside and take it back later
const putAside = () => ({ pieces, hits, level, puzzle, moves, lastMove, hintsLeft, hinted, laid, won });
function takeBack(game) {
  ({ pieces, hits, level, puzzle, moves, lastMove, hintsLeft, hinted, laid, won } = game);
  for (const p of pieces) p.wood = woods()[p.id]; // you may have picked another wood since
  $('title').textContent = puzzleName();
  camera.target = middle();
  showCounts();
}

// From the start again: your puzzle, or the one to practice on
const restart = () => stashed ? restartPractice() : start(level);

const offsets = () => pieces.map(p => p.off);
const left = () => pieces.filter(p => p.off);

function showCounts() {
  const best = stashed ? 0 : saved.best[puzzle.code];
  $('sticks').replaceChildren(...pieces.map(p => {
    const i = document.createElement('i');
    if (p.off) i.style.background = p.wood; else i.className = 'out';
    return i;
  }));
  $('sticks').setAttribute('aria-label', `${plural(left().length, 'piece')} left`);
  $('counts').textContent = plural(moves, 'move') + (best ? ` · best: ${best}` : '');
  checkHint();
  showHints();
  saveProgress();
}

// ---- Hints ----

const bulb = on => `<svg viewBox="0 0 20 24" class="${on ? 'on' : 'off'}" aria-hidden="true">
  <path class="glass" d="M10 2a7 7 0 0 0-4 12.7c.8.6 1 1.3 1 2.3h6c0-1 .2-1.7 1-2.3A7 7 0 0 0 10 2z"/>
  <path d="M7.5 19.5h5M8.5 22h3"/>
</svg>`;

// Used bulbs stay where they are, switched off from left to right
function showHints() {
  const b = $('useHint');
  b.innerHTML = Array.from({ length: HINTS }, (_, i) => bulb(i >= HINTS - hintsLeft)).join('');
  b.disabled = !hintsLeft || !left().length;
  b.setAttribute('aria-label', `Hint, ${hintsLeft} left`);
  b.title = hintsLeft ? 'Show which piece to move next' : '';
}

// Makes the piece to move next glow and nudge the way it should go. It doesn't say how far.
// The others turn see-through, so you can see what's holding it.
function useHint() {
  if (drag || hinted || !hintsLeft || !left().length) return; // no second hint for the same position
  const { steps } = Burr.nextOut(hits, offsets(), 60000);
  if (!steps) return;
  hintsLeft--;
  // The hint covers one whole move, so it keeps showing if you stop partway.
  // `path` has the positions you go through, and `at` is how far along you are.
  const { piece, axis, dir, cells } = steps[0];
  const next = offsets(), path = [];
  for (let n = 0; n < Math.min(cells, 20); n++) {
    path.push(Burr.keyOf(next));
    next[piece] = step(next[piece], axis, dir);
  }
  hinted = { piece: pieces[piece], axis, dir, path, at: 0 };
  knock(330, 0.15);
  showCounts();
  didThis('hint');
}

// You only see a hint once. It's over when you've made the move, moved something else or gone back,
// and it doesn't return if you put the pieces back.
function checkHint() {
  if (!hinted) return;
  const at = hinted.path.indexOf(Burr.keyOf(offsets()));
  if (at < hinted.at) hinted = null; else hinted.at = at;
}

// The middle of the pieces that are left, which the view stays centered on
function middle() {
  const rest = left();
  if (laid) return [0, 0, 0];
  if (!rest.length) return camera.target;
  return [0, 1, 2].map(i => rest.reduce((sum, p) => {
    const s = Burr.STICKS[p.id];
    return sum + p.off[i] + (s.min[i] + s.max[i]) / 2;
  }, 0) / rest.length);
}

// ---- Dragging a piece ----

const step = (p, axis, n) => { const q = p.slice(); q[axis] += n; return q; };

// Which of the three directions on screen is the mouse following most closely?
function pickAxis(dx, dy) {
  const a = Draw.toScreen(drag.grab);
  const lines = [0, 1, 2].map(axis => {
    const b = Draw.toScreen(step(drag.grab, axis, 1));
    const v = [b[0] - a[0], b[1] - a[1]], length = Math.hypot(...v);
    return { axis, length, match: Math.abs(dx * v[0] + dy * v[1]) / (length || 1) };
  });
  const longest = Math.max(...lines.map(l => l.length));
  // An axis that points almost straight at you can't be dragged along in a sensible way
  return lines.filter(l => l.length > longest * 0.25).sort((p, q) => q.match - p.match)[0].axis;
}

// How far along the axis the mouse is now, compared to where you grabbed the piece
function pulled(x, y) {
  const { from, dir } = Draw.ray(x, y);
  const w = drag.grab.map((v, i) => v - from[i]);
  const b = dir[drag.axis], f = dir[0] * w[0] + dir[1] * w[1] + dir[2] * w[2];
  return (b * f - w[drag.axis]) / Math.max(1 - b * b, 0.02);
}

function dragPiece(x, y) {
  const dx = x - drag.x, dy = y - drag.y;
  const { piece } = drag;
  if (drag.axis === null && Math.hypot(dx, dy) < FEEL.startDrag) return;

  if (drag.axis === null || Math.abs(drag.slid) < FEEL.lockAxis) {
    const axis = pickAxis(dx, dy);
    if (axis !== drag.axis) {
      drag.axis = axis;
      drag.max = Burr.room(hits, offsets(), piece.id, axis, 1);
      drag.min = -Burr.room(hits, offsets(), piece.id, axis, -1);
      drag.knocked = 0;
    }
  }

  const want = pulled(x, y);
  drag.slid = Math.min(drag.max, Math.max(drag.min, want));
  piece.pos = step(piece.off, drag.axis, drag.slid);

  // Pulling against something: the whole burr gives a little, with a knock
  const extra = want - drag.slid;
  drag.tug = [0, 0, 0];
  drag.tug[drag.axis] = Math.sign(extra) * FEEL.tug * (1 - Math.exp(-Math.abs(extra) / 1.5));
  if (Math.abs(extra) > 0.12 && drag.knocked !== Math.sign(extra)) {
    drag.knocked = Math.sign(extra);
    knock(205, 0.2, true);
  } else if (Math.abs(extra) < 0.02) drag.knocked = 0;

  if (isOut(piece, drag.axis, drag.slid)) takeOut(piece, drag.axis, Math.sign(drag.slid));
}

// A piece is only out once it's completely clear of the knot: the stick, as if it had no notches,
// no longer crosses any other stick. Until then a free piece feels like any other that slides.
function isOut(piece, axis, slid) {
  if (Math.abs(slid) < 0.5 || (slid > 0 ? drag.max !== Burr.FAR : drag.min !== -Burr.FAR)) return false;
  // Pulling it in several goes counts as one pull
  const from = lastMove && lastMove.piece === piece && lastMove.axis === axis ? lastMove.from : piece.off[axis];
  if (Math.abs(piece.off[axis] + slid - from) < FEEL.pullOut - 0.05) return false;
  return isClear(piece, step(piece.off, axis, slid), left());
}

function isClear(piece, pos, others) {
  const a = Burr.STICKS[piece.id], close = 0.05;
  return others.every(other => {
    const b = Burr.STICKS[other.id];
    return other === piece || [0, 1, 2].some(i =>
      pos[i] + a.min[i] >= other.off[i] + b.max[i] - close ||
      pos[i] + a.max[i] <= other.off[i] + b.min[i] + close);
  });
}

// Sliding the same piece further along the same line is still the same move,
// and putting it back where it was takes the move back.
function countMove(piece, axis, from) {
  if (lastMove && lastMove.piece === piece && lastMove.axis === axis) {
    if (piece.off && piece.off[axis] === lastMove.from) { moves--; lastMove = null; }
  } else {
    moves++;
    lastMove = { piece, axis, from };
  }
}

function dropPiece() {
  const { piece, axis, slid } = drag;
  const n = axis === null ? 0 : Math.round(slid);
  if (n && isOut(piece, axis, n)) return takeOut(piece, axis, Math.sign(n));
  if (n) {
    const from = piece.off[axis];
    piece.off = step(piece.off, axis, n);
    countMove(piece, axis, from);
    knock(210, 0.18);
    showCounts();
    didThis('slide');
  }
  endDrag();
}

function endDrag() {
  drag = null;
  canvas.classList.remove('dragging');
}

function takeOut(piece, axis, dir) {
  const from = piece.off[axis];
  piece.off = null;
  piece.leaving = { axis, dir, time: 0 };
  countMove(piece, axis, from);
  knock(270, 0.28);
  hovered = null;
  endDrag();

  const rest = left();
  if (rest.length === 1) {
    // Nothing holds the last piece anymore, so it goes by itself
    rest[0].off = null;
    rest[0].leaving = { axis: Burr.STICKS[rest[0].id].axis, dir: 1, time: -0.35 };
    finish();
  }
  showCounts();
  didThis('slide');
  didThis('out');
}

function finish() {
  won = true;
  if (stashed) return showResult(false); // it was only for practice
  const before = saved.best[puzzle.code];
  saved.best[puzzle.code] = before ? Math.min(before, moves) : moves;
  if (hintsLeft === HINTS) saved.clean[puzzle.code] = true;
  save();
  showResult(before && moves < before);
}

// Once they've all faded, the pieces come back laid apart, so you can finally see their notches
function layApart() {
  won = false;
  laid = true;
  spread(pieces);
  showDone();
}

function spread(all) {
  for (const p of all) {
    const s = Burr.STICKS[p.id];
    p.leaving = null;
    p.apart = [0, 1, 2].map(i => Math.sign(s.min[i] + s.max[i]) * FEEL.layApart[burr]);
    p.pos = p.apart.map(v => v * 1.7);
  }
}

// The others are only see-through while you look. They turn solid as soon as you grab a piece.
const seeThrough = () => !!hinted && scene !== 'title' && !(drag && drag.piece);

// ---- Mouse and touch ----

function place(e) {
  const box = canvas.getBoundingClientRect();
  return [e.clientX - box.left, e.clientY - box.top];
}

// The pieces you can touch: none on the title screen
const inReach = () => scene === 'title' ? [] : left();

// You can grab the hinted piece right through the ones that cover it
const pickAt = (x, y) => seeThrough() && Draw.pickPiece(x, y, [hinted.piece]) || Draw.pickPiece(x, y, inReach());

function onDown(e) {
  if (drag) return;
  const [x, y] = place(e);
  const found = e.button === 0 && pickAt(x, y);
  viewGoal = null;
  if (found) {
    found.piece.pos = found.piece.off.slice();
    drag = { pointer: e.pointerId, piece: found.piece, grab: found.point, x, y, axis: null, slid: 0, tug: null, knocked: 0 };
    hovered = found.piece;
  } else {
    drag = { pointer: e.pointerId, piece: null, x, y };
    hovered = null;
  }
  canvas.classList.add('dragging');
}

function turn(dx, dy) {
  camera.yaw -= dx * FEEL.turnSpeed;
  camera.pitch = Math.max(-80 * RADIANS, Math.min(80 * RADIANS, camera.pitch + dy * FEEL.turnSpeed));
  didTurn(dx, dy);
}

function onMove(e) {
  const [x, y] = place(e);
  if (!drag) {
    if (e.pointerType === 'touch') return;
    const found = e.target === canvas && pickAt(x, y);
    hovered = found ? found.piece : null;
    canvas.classList.toggle('over-piece', !!found);
  } else if (e.pointerId === drag.pointer) {
    if (drag.piece) return dragPiece(x, y);
    turn(x - drag.x, y - drag.y);
    drag.x = x; drag.y = y;
  }
}

function onUp(e) {
  if (!drag || e.pointerId !== drag.pointer) return;
  if (drag.piece) dropPiece(); else endDrag();
  if (e.pointerType === 'touch') hovered = null;
}

function resetView() {
  // Go the short way around
  const yaw = LOOK.startYaw * RADIANS, full = Math.PI * 2;
  camera.yaw = yaw + ((camera.yaw - yaw + Math.PI) % full + full) % full - Math.PI;
  viewGoal = { yaw, pitch: LOOK.startPitch * RADIANS, zoom: 1 };
}

// ---- Sound: a soft, muffled wooden knock, made on the spot ----

let audio = null, lastKnock = -1;
// A crisp knock has more of the higher tone in it, so it stands out more
function knock(pitch, volume, crisp = false) {
  if (!saved.sound) return;
  try {
    audio = audio || new AudioContext();
    if (audio.state === 'suspended') audio.resume();
    const now = audio.currentTime;
    if (lastKnock >= 0 && now - lastKnock < 0.09) return; // no rattling when you jiggle a piece
    lastKnock = now;
    const muffle = audio.createBiquadFilter();
    muffle.type = 'lowpass';
    muffle.frequency.value = FEEL.soundBrightness * (crisp ? 2.5 : 1);
    muffle.connect(audio.destination);
    for (const [ratio, part, time] of [[1, 1, 0.12], [2.4, crisp ? 0.5 : 0.2, 0.05]]) {
      const tone = audio.createOscillator(), gain = audio.createGain();
      tone.type = 'sine';
      tone.frequency.setValueAtTime(pitch * ratio * 1.12, now);
      tone.frequency.exponentialRampToValueAtTime(pitch * ratio, now + 0.04);
      // Easing in for a moment takes away the sharp click at the start
      gain.gain.setValueAtTime(0.0001, now);
      gain.gain.linearRampToValueAtTime(volume * part * FEEL.soundVolume * VOLUMES[saved.volume], now + 0.006);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + time);
      tone.connect(gain).connect(muffle);
      tone.start(now);
      tone.stop(now + time);
    }
  } catch { /* no sound available */ }
}

function showSound() {
  document.body.classList.toggle('muted', !saved.sound);
  $('sound').setAttribute('aria-label', saved.sound ? 'Turn sound off' : 'Turn sound on');
  $('sound').title = saved.sound ? 'Sound is on' : 'Sound is off';
}

// ---- Every frame ----

// One gentle tug, then a rest
function hintTug(now) {
  if (calm) return FEEL.hintTug * 0.7;
  const t = now % 1700 / 700;
  return t < 1 ? FEEL.hintTug * Math.sin(t * Math.PI) ** 2 : 0;
}

// Moves a piece that's fading away, or being laid apart at the end
function drift(p, ease, dt) {
  if (p.apart) {
    p.pos = p.pos.map((v, i) => v + (p.apart[i] - v) * ease(5));
    p.alpha += (1 - p.alpha) * ease(6);
  } else {
    p.leaving.time += dt;
    if (p.leaving.time > 0) {
      p.pos = step(p.pos, p.leaving.axis, p.leaving.dir * FEEL.leaveSpeed * dt);
      p.alpha = Math.max(0, 1 - p.leaving.time / FEEL.leaveTime);
    }
  }
}

let before = 0;
const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
function loop(now) {
  const dt = Math.min((now - before) / 1000, 0.1);
  before = now;
  const ease = speed => 1 - Math.exp(-speed * dt);

  for (const p of pieces) {
    if (p.apart || p.leaving) drift(p, ease, dt);
    else if (!drag || drag.piece !== p) {
      // A hinted piece always has at least one cell of room that way, so the nudge can't hit anything
      const nudging = hinted && hinted.piece === p && !(drag && drag.piece);
      const goal = nudging ? step(p.off, hinted.axis, hinted.dir * hintTug(now)) : p.off;
      p.pos = p.pos.map((v, i) => v + (goal[i] - v) * ease(FEEL.snapSpeed));
    }
    const pulse = calm ? 0.85 : 0.8 + 0.18 * Math.sin(now / 260);
    p.hint += ((hinted && p === hinted.piece ? pulse : 0) - p.hint) * ease(14);
    p.ghost += ((seeThrough() && p !== hinted.piece ? 1 : 0) - p.ghost) * ease(10);
    p.glow += ((p === hovered ? 1 : 0) - p.glow) * ease(18);
  }

  if (won && pieces.every(p => p.alpha === 0)) layApart();

  const tug = (drag && drag.tug) || [0, 0, 0];
  nudge = nudge.map((v, i) => v + (tug[i] - v) * ease(20));

  // The view holds still while you drag a piece, so the piece stays under the mouse
  if (!drag || !drag.piece) {
    const goal = scene === 'title' ? [0, 0, 0] : middle();
    camera.target = camera.target.map((v, i) => v + (goal[i] - v) * ease(5));
  }
  if (viewGoal) {
    for (const k of ['yaw', 'pitch', 'zoom']) camera[k] += (viewGoal[k] - camera[k]) * ease(9);
    if (Math.abs(viewGoal.yaw - camera.yaw) + Math.abs(viewGoal.pitch - camera.pitch) + Math.abs(viewGoal.zoom - camera.zoom) < 0.001) viewGoal = null;
  }

  moveScene(ease, dt);

  if (scene !== 'levels') {
    const onShow = scene === 'title' ? showpiece : pieces;
    // The table makes room for pieces that stick out at the bottom
    const lowest = Math.min(-5, ...onShow.filter(p => !p.leaving).map(p => p.pos[1] + Burr.STICKS[p.id].min[1]));
    floor += (lowest - 0.9 - floor) * ease(8);
    Draw.updateCamera();
    Draw.frame(onShow, nudge, darkness, floor);
  }
  requestAnimationFrame(loop);
}

// ---- What you can press ----

function listen() {
  canvas.addEventListener('pointerdown', onDown);
  addEventListener('pointermove', onMove);
  addEventListener('pointerup', onUp);
  addEventListener('pointercancel', onUp);
  addEventListener('blur', () => { if (drag) { if (drag.piece) dropPiece(); else endDrag(); } });
  canvas.addEventListener('contextmenu', e => e.preventDefault());
  canvas.addEventListener('wheel', e => {
    e.preventDefault();
    if (drag && drag.piece || laid || scene === 'title') return;
    viewGoal = null;
    camera.zoom = Math.max(0.6, Math.min(2.2, camera.zoom * Math.exp(-e.deltaY * 0.001)));
  }, { passive: false });
  addEventListener('keydown', e => {
    if (e.ctrlKey || e.metaKey || e.altKey || $('settings').open || (scene !== 'game' && scene !== 'howto')) return;
    const arrow = { ArrowLeft: [-30, 0], ArrowRight: [30, 0], ArrowUp: [0, -30], ArrowDown: [0, 30] }[e.key];
    if (arrow && !(drag && drag.piece)) { viewGoal = null; turn(...arrow); e.preventDefault(); }
    if (e.key === 'h' || e.key === 'H') useHint();
    if (e.key === 'r' || e.key === 'R') restart();
  });
  $('restart').onclick = $('again').onclick = restart;
  $('useHint').onclick = useHint;
  $('resetView').onclick = resetView;
  $('sound').onclick = () => { saved.sound = !saved.sound; save(); showSound(); knock(210, 0.2); };
}
