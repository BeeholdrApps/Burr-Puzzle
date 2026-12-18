// The rules of the burr: which cells each piece is made of, when a piece can slide,
// and a solver. Nothing here draws anything. The game and tools/finder.html both use it.
//
// Everything is on a grid of whole cells. A piece is a list of cells plus an offset
// [x, y, z] saying how far it has been moved. y is up.

// There are two burrs, with 6 and 12 sticks. They only differ in where the sticks are.
// The sticks of a pair are side by side along `split`. `apart` is the direction that's left.
const LAYOUTS = {
  // One pair along each axis, right through the middle
  6: { middle: 2, pairs: [-1], lines: [[1, 0, 2], [0, 2, 1], [2, 1, 0]] },
  // Two pairs along each axis, on both sides of the middle
  12: { middle: 3, pairs: [-3, 1], lines: [[1, 2, 0], [0, 1, 2], [2, 0, 1]] },
};

function makeBurr(layout) {
  const REACH = 5;            // sticks run from -REACH to +REACH, so they are 10 cells long
  const SIZE = REACH * 2;
  const FAR = 60;             // sliding this far without a hit means nothing is in the way at all

  // The sticks are 2 x 2 cells thick
  const STICKS = [];
  for (const [axis, split, apart] of layout.lines) {
    for (const pair of layout.pairs) for (const side of [-2, 0]) {
      const min = [0, 0, 0], max = [0, 0, 0];
      min[axis] = -REACH; max[axis] = REACH;
      min[split] = side; max[split] = side + 2;
      min[apart] = pair; max[apart] = pair + 2;
      STICKS.push({ axis, min, max });
    }
  }
  const inside = (s, c) => c.every((v, i) => v >= s.min[i] && v < s.max[i]);

  // Notches can be at most this far from the middle of a stick's length: in the middle 4 cells
  // with 6 sticks, and in the middle 6 with 12.
  const MIDDLE = layout.middle;
  const inMiddle = (s, c) => c[s.axis] >= -MIDDLE && c[s.axis] < MIDDLE;

  // A puzzle is simply a choice of who gets each of these cells, or nobody. First the cells
  // that more than one stick wants (32 or 80), then those that only one stick can have.
  const SPOTS = [];
  const SINGLE = [];
  const OWN = STICKS.map(() => []);   // the ends of the sticks, which are never notched
  for (let x = -REACH; x < REACH; x++)
    for (let y = -REACH; y < REACH; y++)
      for (let z = -REACH; z < REACH; z++) {
        const cell = [x, y, z];
        const owners = STICKS.map((s, i) => i).filter(i => inside(STICKS[i], cell));
        if (owners.length > 1) SPOTS.push({ cell, owners });
        else if (owners.length === 1) {
          if (inMiddle(STICKS[owners[0]], cell)) SINGLE.push({ cell, owners });
          else OWN[owners[0]].push(cell);
        }
      }
  const SHARED = SPOTS.length;
  SPOTS.push(...SINGLE);

  // A puzzle code has one character per spot: the piece (0-9, a or b) that has it, or "." for a notch
  // that nothing fills. Codes can stop after the shared spots, and then the others are all filled.
  const nameOf = piece => piece.toString(36);
  function isCode(code) {
    return typeof code === 'string' && (code.length === SHARED || code.length === SPOTS.length) &&
      [...code].every((c, i) => c === '.' || SPOTS[i].owners.some(o => nameOf(o) === c)) &&
      decode(code).every(isStick);
  }

  function decode(code) {
    const pieces = OWN.map(cells => cells.slice());
    SPOTS.forEach((s, i) => {
      const owner = i < code.length ? code[i] : nameOf(s.owners[0]);
      if (owner !== '.') pieces[parseInt(owner, 36)].push(s.cell);
    });
    return pieces;
  }

  const index = (x, y, z) => (x + REACH) + SIZE * ((y + REACH) + SIZE * (z + REACH));

  // Could this be a real wooden stick? All its voxels have to be joined face to face, so its two
  // ends hold together and there are no loose bits. The least that can join the ends is 4 voxels
  // in a straight column. A zigzag works too, and takes at least 5.
  function isStick(cells) {
    const left = new Set(cells.map(c => c.join()));
    const todo = [cells[0]];
    left.delete(cells[0].join());
    while (todo.length) {
      const c = todo.pop();
      for (let a = 0; a < 3; a++) for (const d of [-1, 1]) {
        const n = c.slice(); n[a] += d;
        if (left.delete(n.join())) todo.push(n);
      }
    }
    return left.size === 0;
  }

  // Returns hits(i, j, dx, dy, dz): do pieces i and j overlap when i is moved by d compared to j?
  // Answers are remembered, since the solver asks the same ones over and over.
  function makeHits(pieces) {
    const grids = pieces.map(cells => {
      const g = new Uint8Array(SIZE ** 3);
      for (const [x, y, z] of cells) g[index(x, y, z)] = 1;
      return g;
    });
    const span = SIZE * 2 - 1;
    const memo = pieces.map(() => pieces.map(() => null));
    return function hits(i, j, dx, dy, dz) {
      if (dx <= -SIZE || dx >= SIZE || dy <= -SIZE || dy >= SIZE || dz <= -SIZE || dz >= SIZE) return false;
      if (i > j) { const t = i; i = j; j = t; dx = -dx; dy = -dy; dz = -dz; }
      const table = memo[i][j] || (memo[i][j] = new Uint8Array(span ** 3));
      const k = (dx + SIZE - 1) + span * ((dy + SIZE - 1) + span * (dz + SIZE - 1));
      if (table[k] === 0) {
        const g = grids[j];
        table[k] = pieces[i].some(([x, y, z]) => {
          x += dx; y += dy; z += dz;
          return x >= -REACH && x < REACH && y >= -REACH && y < REACH && z >= -REACH && z < REACH &&
            g[index(x, y, z)] === 1;
        }) ? 2 : 1;
      }
      return table[k] === 2;
    };
  }

  // How many whole cells piece i can slide. FAR means it can leave the burr that way.
  // offsets[j] is null for pieces that are already out.
  function room(hits, offsets, i, axis, dir) {
    const p = offsets[i].slice();
    for (let n = 1; n <= FAR; n++) {
      p[axis] += dir;
      for (let j = 0; j < offsets.length; j++) {
        const q = offsets[j];
        if (j !== i && q && hits(i, j, p[0] - q[0], p[1] - q[1], p[2] - q[2])) return n - 1;
      }
    }
    return FAR;
  }

  // Positions are the same if all pieces moved together, so measure from the first piece left.
  function keyOf(offsets) {
    const base = offsets.find(o => o);
    let key = '';
    for (const o of offsets) {
      if (o) key += String.fromCharCode(200 + o[0] - base[0], 200 + o[1] - base[1], 200 + o[2] - base[2]);
    }
    return key;
  }

  // The fewest moves that get any piece out. One move is one piece sliding any distance along
  // one axis. Returns { steps, offsets, states }, where steps is null if no piece can get out.
  function nextOut(hits, start, limit = 6000) {
    const seen = new Set([keyOf(start)]);
    const queue = [{ offsets: start, from: null, step: null }];
    for (let q = 0; q < queue.length && queue.length < limit; q++) {
      const node = queue[q];
      const slides = [];
      for (let i = 0; i < start.length; i++) {
        if (!node.offsets[i]) continue;
        for (let axis = 0; axis < 3; axis++) for (const dir of [-1, 1]) {
          const n = room(hits, node.offsets, i, axis, dir);
          if (n === FAR) {
            const steps = [{ piece: i, axis, dir, cells: FAR, out: true }];
            for (let b = node; b.step; b = b.from) steps.unshift(b.step);
            const offsets = node.offsets.slice();
            offsets[i] = null;
            return { steps, offsets, states: seen.size };
          }
          if (n) slides.push([i, axis, dir, n]);
        }
      }
      for (const [piece, axis, dir, most] of slides) {
        for (let cells = 1; cells <= most; cells++) {
          const offsets = node.offsets.slice();
          offsets[piece] = offsets[piece].slice();
          offsets[piece][axis] += dir * cells;
          const key = keyOf(offsets);
          if (seen.has(key)) continue;
          seen.add(key);
          queue.push({ offsets, from: node, step: { piece, axis, dir, cells, out: false } });
        }
      }
    }
    return { steps: null, offsets: start, states: seen.size };
  }

  // Takes the whole burr apart, always going for the nearest way to get a piece out.
  // `first` is the fewest moves to the first piece. `steps` is a full solution, but maybe not the shortest.
  function solve(code, limit) {
    const pieces = decode(code);
    const hits = makeHits(pieces);
    let offsets = pieces.map(() => [0, 0, 0]);
    const result = { solved: false, first: 0, steps: [], out: 0, states: 0 };
    // The last piece has nothing left to be freed from
    while (result.out < pieces.length - 1) {
      const next = nextOut(hits, offsets, limit);
      if (result.out === 0) result.states = next.states;
      if (!next.steps) return result;
      if (result.out === 0) result.first = next.steps.length;
      result.steps.push(...next.steps);
      offsets = next.offsets;
      result.out++;
    }
    result.solved = true;
    return result;
  }

  return { REACH, FAR, nameOf, STICKS, SPOTS, SHARED, isCode, decode, isStick, makeHits, room, keyOf, nextOut, solve };
}

const BURRS = { 6: makeBurr(LAYOUTS[6]), 12: makeBurr(LAYOUTS[12]) };
let Burr = BURRS[6]; // the one you're playing with now
