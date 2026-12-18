// The screens around the game: title, puzzles, how to play, settings. Also the themes, and
// where the burr sits on each screen. This file runs last and gets everything going.

let scene = 'title';        // 'title', 'levels', 'howto' or 'game'
let stashed = null;         // your own puzzle, put aside while you're in How to play
let showpiece = [];         // the burr on the title screen
let darkness = null;        // 0 is light, 1 is dark, in between while it changes

// What's different on the screens for the burrs with 6 and 12 pieces.
//   practice: the burr you practice on in How to play. It's an easy one: only one
//             piece can move, and then the one it was holding slides straight out. Both are at the front.
//             It takes two moves, so that sliding and freeing a piece get ticked off one at a time
//   demo:     the burr on the title screen. Neither is one of the puzzles
//   laid:     how big the laid apart pieces are on the title screen and with the result, compared to the whole
//             burr, and how high they are on the title screen in a tall window. Twelve take up more space.
const KINDS = {
  6: {
    name: 'six', practice: { code: '0303442233.233554122335.35551313', first: 2, total: 6 },
    demo: '0.03.022.35555554424135555551121',
    laid: { title: 0.84, result: 0.92, up: 0.44 },
  },
  12: {
    name: 'twelve', practice: { code: '064657010088440188460150a117aa118888a57a9966bbbb29339423994653bbbbbbbb3b46462.27', first: 2, total: 13 },
    demo: '46465751801840016641515501170a1a8886a57a9469bbbb22999223992657bbbbbbbbbb23465753',
    laid: { title: 0.65, result: 0.84, up: 0.54 },
  },
};

// The burr on the title screen turns for a moment, takes itself apart, and then stays laid apart
const DEMO = {
  delay: 5,            // seconds before it starts taking itself apart
  turnSpeed: 0.35,     // how fast it turns, in radians per second
  slideSpeed: 5,       // how fast the pieces slide, in cells per second
  pause: 0.35,         // seconds between moves
};
let demo = null;
const kept = {};           // the puzzle you're in with the other burr

// ---- Themes ----

const prefersDark = matchMedia('(prefers-color-scheme: dark)');
const isDark = () => saved.theme === 'dark' || (saved.theme !== 'light' && prefersDark.matches);

function applyTheme() {
  document.documentElement.dataset.theme = isDark() ? 'dark' : 'light';
  $('theme').setAttribute('aria-checked', isDark());
  $('theme').title = isDark() ? 'Dark mode is on' : 'Dark mode is off';
}

// ---- Going from screen to screen ----

function show(next) {
  if (drag) endDrag();
  if (scene === 'howto' && next !== 'howto') restoreGame();
  scene = next;
  hovered = null;
  for (const s of document.querySelectorAll('[data-scene]')) s.hidden = !s.dataset.scene.split(' ').includes(next);
  document.body.dataset.now = next;
  canvas.hidden = next === 'levels';
  viewGoal = null;
  if (next === 'game' || next === 'howto') resetView();
  if (next === 'title') showTitle();
  if (next === 'levels') showLevels();
  showDone();
}

const inProgress = () => moves > 0 && left().length > 0;
const nextUnsolved = () => list.findIndex(l => !saved.best[l.code]);

function showTitle() {
  startDemo();
  const next = nextUnsolved();
  $('play').textContent = inProgress() || list.some(l => saved.best[l.code]) && next >= 0
    ? `Continue puzzle ${(inProgress() ? level : next) + 1}` : 'Play';
}

function play() {
  if (!inProgress()) {
    const next = nextUnsolved();
    if (next < 0) return show('levels');
    start(next);
  }
  show('game');
}

function showLevels() {
  const solved = list.filter(l => saved.best[l.code]).length;
  $('progress').textContent = solved === list.length ? `All ${list.length} solved` : `${solved} of ${list.length} solved`;
  $('tray').replaceChildren(...list.map((l, i) => {
    const best = saved.best[l.code], busy = i === level && inProgress();
    const b = document.createElement('button');
    b.className = best ? 'block solved' : 'block';
    b.style.setProperty('--wood', woods()[i % woods().length]);
    if (light(woods()[i % woods().length])) b.classList.add('pale');
    const number = document.createElement('strong'), about = document.createElement('span');
    number.textContent = i + 1;
    about.textContent = busy ? 'In progress' : best ? `Best: ${plural(best, 'move')}` : 'Not solved yet';
    b.append(number, about);
    if (best && !busy && saved.clean[l.code]) {
      const clean = document.createElement('span');
      clean.textContent = 'No hints';
      b.append(clean);
    }
    b.setAttribute('aria-label', `Puzzle ${i + 1}. ${[...b.querySelectorAll('span')].map(s => s.textContent).join('. ')}`);
    b.onclick = () => { if (!busy) start(i); show('game'); };
    return b;
  }));
}

// Your results with both burrs as text, for play testers to paste into the feedback form
function resultsText() {
  const lines = Object.keys(LEVELS).map(n => {
    const solved = LEVELS[n].filter(l => saved.best[l.code]).length;
    const each = LEVELS[n].map((l, i) => `#${i + 1}: ${saved.best[l.code] || '-'}${saved.clean[l.code] ? '*' : ''}`);
    return `${n} pieces, ${solved} of ${LEVELS[n].length} solved. Best moves: ${each.join(', ')}`;
  });
  return [...lines, '(* = solved without hints, - = not solved)'].join('\n');
}

async function copyResults() {
  const text = resultsText(), b = $('copyResults');
  let done = true;
  try {
    await navigator.clipboard.writeText(text);
  } catch {
    // The old way, for browsers that don't allow it for a page opened from a folder
    const box = Object.assign(document.createElement('textarea'), { value: text });
    document.body.append(box);
    box.select();
    done = document.execCommand('copy');
    box.remove();
    b.focus();
  }
  b.textContent = done ? 'Copied!' : 'Couldn’t copy';
  setTimeout(() => { b.textContent = 'Copy my results'; }, 2000);
}

// ---- Swapping between the burrs with 6 and 12 pieces ----

// Your puzzle is kept as you left it, for when you swap back
function swapBurr(n) {
  const practicing = scene === 'howto';
  if (drag) endDrag();
  if (practicing) restoreGame();
  kept[burr] = putAside();
  useBurr(n);
  pieces = [];
  if (kept[n]) takeBack(kept[n]); else resume();
  if (!left().length) start(Math.max(0, nextUnsolved())); // new here, or that one was finished
  showBurr();
  if (practicing) practice(); else show(scene);
}

// The burr on the title screen, and the texts that say how many pieces there are
function showBurr() {
  const { name, demo: code } = KINDS[burr];
  $('tagline').textContent = `${name[0].toUpperCase()}${name.slice(1)} sticks, one knot. Take it apart.`;
  $('goal').textContent = `Free all ${name} pieces, in as few moves as you can. Try it on this burr:`;
  showpiece.forEach(p => Draw.freeMesh(p.mesh));
  showpiece = makePieces(code);
  DEMO.steps = KINDS[burr].steps = KINDS[burr].steps || Burr.solve(code).steps;
  $('burrSwitch').setAttribute('aria-checked', burr === '12');
  $('burrSwitch').title = `${burr} pieces`;
}

// ---- The burr on the title screen ----

function startDemo() {
  for (const p of showpiece) Object.assign(p, { off: [0, 0, 0], pos: [0, 0, 0], alpha: 1, leaving: null, apart: null });
  demo = { steps: DEMO.steps.slice(), move: null, wait: DEMO.delay, laid: false };
}

function playDemo(ease, dt) {
  for (const p of showpiece) if (p.apart || p.leaving) drift(p, ease, dt);
  if (demo.laid || calm) return;

  if (demo.move) {
    const { p, from, to, axis, dir, out } = demo.move;
    const far = Math.abs(to[axis] - from[axis]);
    const t = demo.move.time = Math.min(1, demo.move.time + dt * DEMO.slideSpeed / (far + 1.5));
    p.pos = step(from, axis, dir * far * t * t * (3 - 2 * t)); // slow at the start and the end
    if (t < 1) return;
    p.off = out ? null : to;
    if (out) p.leaving = { axis, dir, time: 0 };
    demo.move = null;
    demo.wait = DEMO.pause;
  } else if ((demo.wait -= dt) > 0) {
    return;
  } else if (demo.steps.length) {
    const { piece, axis, dir, cells, out } = demo.steps.shift(), p = showpiece[piece];
    // A piece on its way out is pulled just as far as you'd have to pull it
    let far = out ? FEEL.pullOut : cells;
    const others = showpiece.filter(q => q.off && q !== p);
    while (out && !isClear(p, step(p.off, axis, dir * far), others)) far++;
    demo.move = { p, from: p.off, to: step(p.off, axis, dir * far), axis, dir, out, time: 0 };
  } else {
    const last = showpiece.find(p => p.off);
    if (last) {
      last.off = null;
      last.leaving = { axis: last.axis, dir: 1, time: 0 };
    } else if (showpiece.every(p => p.alpha === 0)) {
      spread(showpiece);
      demo.laid = true;
    }
  }
}

const light = hex => [1, 3, 5].reduce((sum, i, k) => sum + parseInt(hex.slice(i, i + 2), 16) * [0.3, 0.59, 0.11][k], 0) > 130;

// ---- How to play: a burr to practice on, with things to try that get ticked off ----

const LESSONS = [
  ['turn', 'Turn the burr', 'Drag the background to look at it from every side.'],
  ['slide', 'Slide a piece', 'Drag a piece along its length or sideways. Most are stuck at first, so try them all.'],
  ['hint', 'Use a hint', 'Press the light bulbs. The piece to move next lights up and nudges the way it should go. The others turn see-through until you grab one.'],
  ['out', 'Free a piece', 'Keep pulling until it’s completely out of the knot.'],
];
let learned = new Set(), turned = 0;

function openHowTo() {
  learned = new Set(); turned = 0;
  practice();
}

// Everything from the start: the burr, how it's turned, your hints and the checklist
function restartPractice() {
  startPuzzle(puzzle);
  resetView();
  learned = new Set(); turned = 0;
  showLessons();
}

// Swapping the burr comes here too, so what you've already ticked off stays that way
function practice() {
  stashed = putAside();
  pieces = [];
  startPuzzle(KINDS[burr].practice);
  show('howto');
  $('title').textContent = 'How to play';
  showLessons();
}

function restoreGame() {
  pieces.forEach(p => Draw.freeMesh(p.mesh));
  const game = stashed;
  stashed = null;
  takeBack(game);
}

function showLessons() {
  const now = LESSONS.find(([id]) => !learned.has(id));
  $('lessons').replaceChildren(...LESSONS.map(lesson => {
    const li = document.createElement('li'), name = document.createElement('strong'), text = document.createElement('span');
    name.textContent = lesson[1];
    text.textContent = lesson[2];
    li.append(name, text);
    if (learned.has(lesson[0])) { li.className = 'learned'; name.append(Object.assign(document.createElement('i'), { textContent: ' (done)' })); }
    else if (lesson === now) li.className = 'now';
    return li;
  }));
}

// The game calls this whenever you do something
function didThis(what) {
  if (scene !== 'howto' || learned.has(what)) return;
  learned.add(what);
  showLessons();
}

function didTurn(dx, dy) {
  turned += Math.abs(dx) + Math.abs(dy);
  if (turned > 90) didThis('turn');
}

// ---- The result ----

function showDone() {
  const shown = laid && (scene === 'game' || scene === 'howto');
  $('done').hidden = !shown;
  document.body.classList.toggle('finished', shown);
}

function showResult(isBest) {
  const used = HINTS - hintsLeft;
  $('yours').textContent = moves;
  $('computers').textContent = puzzle.total;
  $('best').textContent = stashed ? moves : saved.best[puzzle.code];
  $('remark').textContent = [
    isBest ? 'That’s your new best.' : '',
    moves < puzzle.total ? 'You beat the computer!' : moves === puzzle.total ? 'You matched the computer.' : '',
    used ? `${plural(used, 'hint')} used.` : 'No hints used.',
  ].filter(Boolean).join(' ');
  const last = !stashed && level + 1 >= list.length;
  $('next').textContent = stashed ? 'Start playing' : last ? 'All puzzles' : 'Next puzzle';
  $('levelsButton').hidden = last;
}

// ---- Settings ----

const SETTINGS = [
  ['burr', 'Burr', { 6: '6 pieces', 12: '12 pieces' }],
  ['theme', 'Theme', { auto: 'Same as device', light: 'Light', dark: 'Dark' }],
  ['volume', 'Sound', { off: 'Off', soft: 'Soft', normal: 'Normal' }],
  ['woods', 'Wood', { mixed: 'Mixed', cherry: 'All cherry' }],
];
const VOLUMES = { soft: 0.5, normal: 1 };

function showSettings() {
  $('options').replaceChildren(...SETTINGS.filter(([key]) => key !== 'burr' || !isTrial).map(([key, name, choices]) => {
    const set = document.createElement('fieldset'), legend = document.createElement('legend'), row = document.createElement('div');
    legend.textContent = name;
    const now = key === 'volume' && !saved.sound ? 'off' : key === 'burr' ? burr : saved[key];
    for (const [value, text] of Object.entries(choices)) {
      const label = document.createElement('label'), input = document.createElement('input');
      Object.assign(input, { type: 'radio', name: key, value, id: `${key}-${value}`, checked: value === now });
      input.onchange = () => { slideBlock(row); choose(key, value); };
      label.append(input, Object.assign(document.createElement('span'), { textContent: text }));
      row.append(label);
    }
    row.append(document.createElement('i'));
    // It's put in place when Settings opens, and again when the window changes. Only a choice makes it slide
    new ResizeObserver(() => slideBlock(row, true)).observe(row);
    set.append(legend, row);
    return set;
  }));
  $('erase').textContent = 'Erase all my results';
  $('erase').classList.remove('sure');
  $('erase').disabled = !Object.keys(saved.best).length;
}

// Every groove has one wooden block, which goes to the option you choose
function slideBlock(row, atOnce) {
  const block = row.querySelector('i'), to = row.querySelector('input:checked').parentElement;
  block.style.transition = atOnce ? 'none' : '';
  for (const [side, size] of [['left', to.offsetLeft], ['top', to.offsetTop], ['width', to.offsetWidth], ['height', to.offsetHeight]]) block.style[side] = size + 'px';
}

function choose(key, value) {
  if (key === 'volume') {
    saved.sound = value !== 'off';
    if (saved.sound) saved.volume = value;
  } else saved[key] = value;
  save();
  applyTheme();
  showSound();
  if (key === 'volume') knock(210, 0.2);
  if (key === 'burr') swapBurr(value);
  if (key === 'woods') {
    for (const p of [...pieces, ...showpiece]) p.wood = woods()[p.id];
    showCounts();
    if (scene === 'levels') showLevels();
  }
}

function openSettings() {
  if (drag) endDrag();
  showSettings();
  $('settings').showModal();
}

// ---- Where the burr sits ----

// Makes the burr take up at most this part of the screen's height
const fitTo = part => Math.min(1, part / (0.8 * Math.min(1, innerWidth / innerHeight * 1.15)));

function layout() {
  const size = KINDS[burr].laid;
  const wide = innerWidth >= 820 || innerWidth > innerHeight * 1.25;
  if (scene === 'title') {
    const apart = demo && demo.laid, room = apart ? size.title : 1;
    return wide ? { shift: [0.4, 0.02], fit: fitTo(0.78) * room } : { shift: [0, apart ? size.up : 0.44], fit: fitTo(0.46) * room };
  }
  const short = innerHeight <= 560 && innerWidth >= innerHeight * 1.25; // the same as in style.css
  if (laid && short) return { shift: [0.4, 0], fit: fitTo(0.7) };
  if (laid) return { shift: [scene === 'howto' && wide ? 340 / innerWidth : 0, 0.3], fit: fitTo(0.5) * size.result };
  if (scene === 'howto') return wide ? { shift: [340 / innerWidth, 0], fit: fitTo(0.72) } : { shift: [0, 0.34], fit: fitTo(0.44) };
  return { shift: [0, 0], fit: 1 };
}

// Called every frame with how far to ease towards something at a given speed
function moveScene(ease, dt) {
  const dark = isDark() ? 1 : 0;
  darkness = darkness === null ? dark : darkness + (dark - darkness) * ease(7);
  const goal = layout();
  camera.fit += (goal.fit - camera.fit) * ease(6);
  camera.shift = camera.shift.map((v, i) => v + (goal.shift[i] - v) * ease(6));
  // The title's burr and the freed pieces turn slowly by themselves
  if (scene === 'title') playDemo(ease, dt);
  if (!drag && (scene === 'title' || laid)) {
    viewGoal = null;
    if (!calm) camera.yaw += dt * (scene === 'title' ? DEMO.turnSpeed : 0.22);
    camera.pitch += (LOOK.startPitch * RADIANS - camera.pitch) * ease(2);
    camera.zoom += (1 - camera.zoom) * ease(5);
  }
}

// ---- The name on the title screen and the one in Settings, in wooden blocks ----

function drawNames() {
  const LETTERS = {
    B: ['1110', '1001', '1110', '1001', '1110'], U: ['1001', '1001', '1001', '1001', '1111'],
    R: ['1110', '1001', '1110', '1010', '1001'], P: ['111', '101', '111', '100', '100'], u: ['101', '101', '101', '101', '111'],
    Z: ['111', '001', '010', '100', '111'], L: ['100', '100', '100', '100', '111'], E: ['111', '100', '110', '100', '111'],
    S: ['111', '100', '111', '001', '111'], T: ['111', '010', '010', '010', '010'], I: ['111', '010', '010', '010', '111'],
    N: ['1001', '1101', '1011', '1001', '1001'], G: ['111', '100', '101', '101', '111'],
  };
  const word = (text, top, size, shades) => [...text].map((letter, i, all) => {
    const start = all.slice(0, i).reduce((sum, l) => sum + LETTERS[l][0].length + 1, 0);
    const color = shades[i % shades.length];
    const rows = LETTERS[letter];
    const cells = rows.flatMap((row, y) => [...row].flatMap((on, x) => on === '1' ? [[x, y]] : []));
    const at = (grow, dx) => cells.map(([x, y]) =>
      `M${(start + x + dx) * size} ${top + (y + dx) * size}h${size + grow}v${size + grow}h${-size - grow}z`).join('');
    // The side of the blocks is the same shape again, a little lower and in a darker shade
    const side = [0.07, 0.14, 0.21, 0.28].map(dx => at(0.02, dx)).join('');
    return `<path d="${side}" fill="${color}" style="filter:brightness(.55)"/><path d="${at(0.02, 0)}" fill="${color}"/>`;
  }).join('');
  const small = 19 / 23;
  $('name').innerHTML = `<svg viewBox="-0.1 -0.1 19.5 10.1" aria-hidden="true">
    ${word('BURR', 0, 1, ['#dcae7e', '#ab583a', '#c78956', '#84492f'])}
    ${word('PuZZLE', 5.65, small, ['#c78956', '#dcae7e', '#84492f', '#ab583a'])}</svg>`;
  $('settingsName').innerHTML = `<svg viewBox="-0.1 -0.1 32.5 5.5" aria-hidden="true">
    ${word('SETTINGS', 0, 1, ['#c98a55', '#ab583a', '#96563a'])}</svg>`;
}

// ---- Getting going ----

function boot() {
  drawNames();
  $('burrSwitch').hidden = isTrial;
  applyTheme();
  prefersDark.addEventListener('change', applyTheme);
  if (!Draw) {
    $('play').hidden = $('toLevels').hidden = $('toHowTo').hidden = $('toSettings').hidden = $('corner').hidden = true;
    $('broken').hidden = false;
    return;
  }
  showSound();
  listen();

  $('play').onclick = play;
  $('toLevels').onclick = $('levelsButton').onclick = () => show('levels');
  $('toHowTo').onclick = openHowTo;
  $('copyResults').onclick = copyResults;
  $('toSettings').onclick = $('settingsButton').onclick = openSettings;
  $('menuButton').onclick = $('levelsBack').onclick = $('howToBack').onclick = () => show('title');
  $('howToPlay').onclick = () => { show('title'); play(); };
  $('burrSwitch').onclick = () => choose('burr', burr === '6' ? '12' : '6');
  $('theme').onclick = () => choose('theme', isDark() ? 'light' : 'dark');
  $('closeSettings').onclick = () => $('settings').close();
  $('settings').addEventListener('click', e => { if (e.target === $('settings')) $('settings').close(); });
  $('erase').onclick = () => {
    const b = $('erase');
    if (!b.classList.contains('sure')) { b.classList.add('sure'); b.textContent = 'Really erase them? Press again'; return; }
    saved.best = {}; saved.clean = {};
    save();
    showSettings();
    if (scene === 'title') showTitle();
    if (scene === 'levels') showLevels();
    showCounts();
  };
  $('next').onclick = () => {
    if (stashed) { show('title'); play(); } else if (level + 1 < list.length) start(level + 1); else show('levels');
  };
  addEventListener('keydown', e => {
    if (e.key !== 'Escape' || $('settings').open || scene === 'title') return;
    show('title');
  });

  showBurr();
  camera.yaw = LOOK.startYaw * RADIANS;
  camera.pitch = LOOK.startPitch * RADIANS;
  resume();
  if (!left().length) start(Math.max(0, nextUnsolved()));
  show(isTrial ? 'game' : 'title');
  Object.assign(camera, layout());
  Draw.updateCamera();
  requestAnimationFrame(loop);
}

boot();
