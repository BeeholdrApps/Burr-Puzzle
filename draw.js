// Draws the burr with WebGL, and answers "where on the screen is this?" and "what's under the mouse?".
// It knows nothing about the rules of the game.

const LOOK = {
  fieldOfView: 24,       // degrees. Lower looks flatter, like a technical drawing
  fitRadius: 9.4,        // how much space around the burr always fits on the screen, in cells
  startYaw: 34,          // the view you start with, in degrees
  startPitch: 27,
  // The woods to choose from in the settings. One color for each piece, for the burrs with 6
  // and 12 pieces. It goes by place in the burr, so it says nothing about the notches.
  woods: {
    // Different browns, so you can tell the pieces apart in the tangle in the middle.
    // They mostly differ in lightness, and the two sticks of a pair are far apart.
    mixed: {
      6: ['#efd7b4', '#84492f', '#ab583a', '#dcae7e', '#6a4030', '#c78956'],
      12: ['#efd7b4', '#84492f', '#9c5a3a', '#e6c394', '#ab583a', '#dcae7e',
        '#d09a66', '#7a4030', '#6a4030', '#c78956', '#e2b98a', '#8f4f35'],
    },
    // All the same wood, like many real burrs
    cherry: {
      6: ['#b54a33', '#a8402c', '#bb5138', '#ad4530', '#a53e2b', '#b84d35'],
      12: ['#b54a33', '#a8402c', '#bb5138', '#ad4530', '#a53e2b', '#b84d35',
        '#b1472f', '#a43c2a', '#b94f39', '#aa422e', '#a7402a', '#b64b36'],
    },
  },
  light: [-0.27, 0.84, 0.47], // where the light comes from
  seeThrough: 0.5,       // how solid the other pieces look during a hint. 1 is completely solid
  grain: 0.22,           // how strong the wood grain is. 0 turns it off
};

const Draw = (() => {
  const canvas = document.getElementById('view');
  const gl = canvas.getContext('webgl2', { antialias: true, alpha: true, stencil: true });
  if (!gl) return null;

  // `zoom` is the player's. `fit` and `shift` are set by each screen, to make room for what's on it.
  const camera = { yaw: 0, pitch: 0, zoom: 1, fit: 1, shift: [0, 0], target: [0, 0, 0] };
  let matrix, eye, width = 1, height = 1;

  // ---- Shaders ----

  function compile(type, source) {
    const s = gl.createShader(type);
    gl.shaderSource(s, source);
    gl.compileShader(s);
    if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s));
    return s;
  }
  function link(vertex, fragment, names) {
    const p = gl.createProgram();
    gl.attachShader(p, compile(gl.VERTEX_SHADER, '#version 300 es\n' + vertex));
    gl.attachShader(p, compile(gl.FRAGMENT_SHADER, '#version 300 es\nprecision highp float;\nprecision highp sampler2DShadow;\nprecision highp sampler3D;\n' + fragment));
    gl.linkProgram(p);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p));
    return { program: p, at: Object.fromEntries(names.split(' ').map(n => [n, gl.getUniformLocation(p, n)])) };
  }

  const PIECES = 12; // at most
  const GRID = 10; // pieces are at most this many cells long, around the middle

  const NOISE = `
    float random(vec3 p) { p = fract(p * 0.1031); p += dot(p, p.zyx + 31.32); return fract((p.x + p.y) * p.z); }`;
  // How much light reaches a place: 0 in the shadow, 1 in the light, and in between at soft edges
  const SHADOW = `
    uniform sampler2DShadow shadowMap;
    uniform mat4 lightMatrix;
    // The samples are shifted a little differently at every pixel, so a soft edge has no stripes
    float lit(vec3 place, float blur, int n) {
      vec3 s = (lightMatrix * vec4(place, 1.0)).xyz * 0.5 + 0.5;
      if (s.x < 0.0 || s.x > 1.0 || s.y < 0.0 || s.y > 1.0 || s.z > 1.0) return 1.0;
      float sum = 0.0;
      vec2 jitter = vec2(random(vec3(gl_FragCoord.xy, 3.0)), random(vec3(gl_FragCoord.yx, 8.0))) - 0.5;
      for (int i = 0; i < n; i++) for (int j = 0; j < n; j++)
        sum += texture(shadowMap, vec3(s.xy + ((vec2(i, j) + 0.5 + jitter) / float(n) - 0.5) * blur, s.z));
      return sum / float(n * n);
    }`;

  // The wood
  const wood = link(`
    layout(location=0) in vec3 position;
    layout(location=1) in vec3 normal;
    layout(location=2) in vec2 spot;     // place within the cell's face, 0 to 1
    layout(location=3) in vec4 edges;    // which sides of the face are an edge of the piece
    layout(location=4) in vec4 corners;  // where two edges meet just outside the face
    uniform mat4 matrix;
    uniform vec3 offset;
    out vec3 vNormal, vPlace; centroid out vec3 vWorld; out vec2 vSpot; flat out vec4 vEdges, vCorners;
    void main() {
      vNormal = normal; vPlace = position; vWorld = position + offset; vSpot = spot; vEdges = edges; vCorners = corners;
      gl_Position = matrix * vec4(vWorld, 1.0);
    }`, `
    in vec3 vNormal, vPlace; in vec2 vSpot; flat in vec4 vEdges, vCorners;
    centroid in vec3 vWorld; // never just outside the face, where another piece would seem to cover it
    uniform vec3 color, along, light, eye;   // along: the direction the stick and its grain run in
    uniform float glow, hint, alpha, seed, grain, dark;
    uniform sampler3D cells;     // which cells each piece is made of, one piece after the other
    uniform vec3 places[${PIECES}];      // where each piece is
    uniform int count, self;     // how many pieces there are, and which one this is
    uniform float touch;         // how strong the lines between pieces are
    out vec4 result;
    ${NOISE}${SHADOW}
    bool filled(int piece, ivec3 c) {
      c += ${GRID / 2};
      return all(greaterThanEqual(c, ivec3(0))) && all(lessThan(c, ivec3(${GRID}))) &&
        texelFetch(cells, ivec3(c.xy, c.z + piece * ${GRID}), 0).r > 0.5;
    }
    // How far it is to the nearest piece that stands on this face, if that's less than far
    float toOther(vec3 n, float far) {
      float nearest = 9.0;
      for (int i = 0; i < count; i++) {
        if (i == self) continue;
        vec3 p = vWorld + n * 0.02 - places[i];
        if (any(greaterThan(abs(p), vec3(${GRID / 2}.0 + far)))) continue;
        ivec3 c = ivec3(floor(p));
        vec3 f = fract(p);
        float found = 9.0, corner = 0.0;
        ivec3 across = ivec3(0);
        for (int a = 0; a < 3; a++) {
          if (abs(n[a]) > 0.5) continue;
          float away = min(f[a], 1.0 - f[a]);
          ivec3 next = ivec3(0);
          next[a] = f[a] < 0.5 ? -1 : 1;
          // Only look at the next cell when it's close enough to matter
          if (away < far && filled(i, c + next)) found = min(found, away);
          across += next;
          corner = max(corner, away);
        }
        // The cell diagonally across, so the lines also meet around a corner
        if (corner < min(far, found) && filled(i, c + across)) found = corner;
        if (found < nearest && !filled(i, c)) nearest = found;
      }
      return nearest;
    }
    float noise(vec3 p) {
      vec3 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
      vec2 o = vec2(0.0, 1.0);
      return mix(
        mix(mix(random(i), random(i + o.yxx), f.x), mix(random(i + o.xyx), random(i + o.yyx), f.x), f.y),
        mix(mix(random(i + o.xxy), random(i + o.yxy), f.x), mix(random(i + o.xyy), random(i + o.yyy), f.x), f.y), f.z);
    }
    void main() {
      vec3 n = vNormal;
      vec3 g = (vPlace + 20.0) * mix(vec3(5.0), vec3(0.35), along) + seed * 17.0;
      float streak = noise(g) * 0.6 + noise(g * 2.1) * 0.4;
      vec3 c = color * (1.0 + grain * (streak - 0.5) * 1.6);

      // Light from all around, a little from the side, and the lamp, which can be blocked.
      // In the dark theme there's less light around, and the lamp is warmer.
      float facing = max(dot(n, light), 0.0);
      float lamp = facing > 0.0 ? lit(vWorld + n * 0.06, 0.009, 4) : 0.0;
      float around = 0.44 + 0.07 * n.y + 0.14 * max(dot(n, vec3(0.9, 0.0, -0.4)), 0.0);
      vec3 bright = mix(vec3(1.0, 0.99, 0.97) * around, vec3(0.86, 0.95, 1.06) * around * 0.8, dark)
        + mix(vec3(1.0, 0.98, 0.94) * 0.68, vec3(1.06, 0.93, 0.77) * 0.78, dark) * facing * lamp;
      float shine = pow(max(dot(n, normalize(light + normalize(eye - vWorld))), 0.0), 40.0) * lamp;
      c = c * bright + shine * 0.12;

      // A thin dark line along every edge of the piece, and wherever another piece touches it. Beside
      // it is a lighter rim, where the wood is worn. Both kinds look the same, so you can't tell
      // from the lines whether there's a notch under the other piece.
      vec4 d = vec4(vSpot.x, 1.0 - vSpot.x, vSpot.y, 1.0 - vSpot.y) + (1.0 - vEdges) * 9.0;
      vec4 k = max(vec4(vSpot.x, 1.0 - vSpot.x, vSpot.x, 1.0 - vSpot.x), vec4(vSpot.yy, 1.0 - vSpot.yy)) + (1.0 - vCorners) * 9.0;
      d = min(d, k); // the corners, so two lines that meet there leave no gap
      float soft = fwidth(vSpot.x) + fwidth(vSpot.y);
      vec2 nearest = vec2(min(min(d.x, d.y), min(d.z, d.w)), touch > 0.0 ? toOther(n, 0.07 + soft) : 9.0);
      vec2 lines = (1.0 - smoothstep(0.022, 0.022 + soft, nearest)) * vec2(1.0, touch);
      vec2 rims = (1.0 - smoothstep(0.07, 0.07 + soft, nearest)) * vec2(1.0, touch);
      float edge = max(lines.x, lines.y);
      float rim = max(rims.x, rims.y) * (1.0 - edge);
      c *= 1.0 + rim * 0.13;
      c = mix(c, c * 0.6, edge);

      float flatLight = 0.75 + 0.25 * n.y + 0.1 * n.z;
      c = mix(c, vec3(1.0, 0.9, 0.74) * flatLight, glow * 0.22);
      // A hint lights the piece up from inside, brighter than any of the woods
      c = mix(c, vec3(1.0, 0.84, 0.3) * (flatLight * 0.3 + 0.75) * (1.0 - edge * 0.3), hint);
      result = vec4(c * alpha, alpha);
    }`, 'matrix offset color along light eye seed grain glow hint alpha dark shadowMap lightMatrix cells places count self touch');

  // The burr as the lamp sees it, to find out where its light doesn't reach
  const depth = link(`
    layout(location=0) in vec3 position;
    uniform mat4 lightMatrix;
    uniform vec3 offset;
    void main() { gl_Position = lightMatrix * vec4(position + offset, 1.0); }`,
    'void main() {}', 'lightMatrix offset');

  // The burr's shadow on the table. The table itself is the page's background
  const table = link(`
    uniform mat4 matrix;
    uniform vec3 middle;
    out vec3 vWorld; out vec2 vOut;
    void main() {
      vOut = vec2(gl_VertexID & 1, gl_VertexID >> 1) * 2.0 - 1.0;
      vWorld = middle + vec3(vOut.x, 0.0, vOut.y) * 16.0;
      gl_Position = matrix * vec4(vWorld, 1.0);
    }`, `
    in vec3 vWorld; in vec2 vOut;
    uniform float strength;
    out vec4 result;
    ${NOISE}${SHADOW}
    void main() {
      float shade = (1.0 - lit(vWorld, 0.06, 7)) * smoothstep(1.0, 0.45, length(vOut));
      result = vec4(0.0, 0.0, 0.0, shade * strength + (random(vec3(gl_FragCoord.xy, 1.0)) - 0.5) / 255.0 * step(0.001, shade));
    }`, 'matrix middle strength shadowMap lightMatrix');

  const MAP = 1536, REACH = 15; // the shadow map covers this many cells to each side
  const shadowTexture = gl.createTexture();
  gl.bindTexture(gl.TEXTURE_2D, shadowTexture);
  gl.texStorage2D(gl.TEXTURE_2D, 1, gl.DEPTH_COMPONENT24, MAP, MAP);
  for (const [k, v] of [['COMPARE_MODE', 'COMPARE_REF_TO_TEXTURE'], ['COMPARE_FUNC', 'LEQUAL'], ['MIN_FILTER', 'LINEAR'],
    ['MAG_FILTER', 'LINEAR'], ['WRAP_S', 'CLAMP_TO_EDGE'], ['WRAP_T', 'CLAMP_TO_EDGE']]) {
    gl.texParameteri(gl.TEXTURE_2D, gl['TEXTURE_' + k], gl[v]);
  }
  const shadowBuffer = gl.createFramebuffer();
  gl.bindFramebuffer(gl.FRAMEBUFFER, shadowBuffer);
  gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.TEXTURE_2D, shadowTexture, 0);
  gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  const noShape = gl.createVertexArray();

  // The cells of all pieces, so the wood shader can find out where they touch
  const cellTexture = gl.createTexture();
  gl.bindTexture(gl.TEXTURE_3D, cellTexture);
  gl.texStorage3D(gl.TEXTURE_3D, 1, gl.R8, GRID, GRID, GRID * PIECES);
  gl.texParameteri(gl.TEXTURE_3D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
  gl.texParameteri(gl.TEXTURE_3D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
  let inTexture = [];
  function fillCells(pieces) {
    if (pieces.length === inTexture.length && pieces.every((p, i) => p.mesh === inTexture[i])) return;
    inTexture = pieces.map(p => p.mesh);
    const data = new Uint8Array(GRID ** 3 * PIECES);
    pieces.forEach((p, i) => {
      for (const c of p.cells) {
        const [x, y, z] = c.map(v => v + GRID / 2);
        data[x + GRID * (y + GRID * (z + GRID * i))] = 255;
      }
    });
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
    gl.texSubImage3D(gl.TEXTURE_3D, 0, 0, 0, 0, GRID, GRID, GRID * PIECES, gl.RED, gl.UNSIGNED_BYTE, data);
  }

  const unit = v => { const n = Math.hypot(...v); return v.map(x => x / n); };
  const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
  const toLight = unit(LOOK.light), lightX = unit(cross([0, 1, 0], toLight)), lightY = cross(toLight, lightX);

  // ---- Turning a piece's cells into a shape ----

  function makeMesh(cells) {
    const filled = new Set(cells.map(c => c.join()));
    const has = c => filled.has(c.join());
    const add = (c, axis, d) => { const n = c.slice(); n[axis] += d; return n; };
    const data = [], parts = []; // parts: where each cell is, and which points of the shape are its
    for (const cell of cells) {
      const first = data.length / 16;
      for (let axis = 0; axis < 3; axis++) for (const dir of [-1, 1]) {
        const front = add(cell, axis, dir);
        if (has(front)) continue;
        const u = (axis + 1) % 3, v = (axis + 2) % 3;
        // Draw a line along each side where the face doesn't simply continue on the next cell
        const side = (a, d) => {
          const next = add(cell, a, d);
          return has(add(front, a, d)) || !has(next) ? 1 : 0;
        };
        const sides = [side(u, -1), side(u, 1), side(v, -1), side(v, 1)];
        // The same for the cell diagonally across. If there's a line along a side, it already covers the corner
        const across = (a, b) => has(add(add(front, u, a), v, b)) || !has(add(add(cell, u, a), v, b)) ? 1 : 0;
        const corners = [across(-1, -1), across(1, -1), across(-1, 1), across(1, 1)];
        const corner = (a, b) => {
          const p = [0, 0, 0], n = [0, 0, 0];
          p[axis] = cell[axis] + (dir > 0 ? 1 : 0);
          p[u] = cell[u] + a;
          p[v] = cell[v] + b;
          n[axis] = dir;
          return [...p, ...n, a, b, ...sides, ...corners];
        };
        const quad = [corner(0, 0), corner(1, 0), corner(1, 1), corner(0, 1)];
        for (const i of dir > 0 ? [0, 1, 2, 0, 2, 3] : [0, 2, 1, 0, 3, 2]) data.push(...quad[i]);
      }
      parts.push({ cell, first, count: data.length / 16 - first });
    }
    const vao = gl.createVertexArray();
    const buffer = gl.createBuffer();
    gl.bindVertexArray(vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(data), gl.STATIC_DRAW);
    let start = 0;
    [3, 3, 2, 4, 4].forEach((size, i) => {
      gl.enableVertexAttribArray(i);
      gl.vertexAttribPointer(i, size, gl.FLOAT, false, 64, start * 4);
      start += size;
    });
    return { vao, buffer, count: data.length / 16, parts };
  }

  function freeMesh(mesh) {
    gl.deleteVertexArray(mesh.vao);
    gl.deleteBuffer(mesh.buffer);
  }

  // ---- Camera ----

  const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
  let right, up, back, focal;

  function updateCamera() {
    const w = canvas.clientWidth, h = canvas.clientHeight, sharp = Math.min(devicePixelRatio || 1, 2);
    width = w || 1; height = h || 1;
    const pw = Math.round(width * sharp), ph = Math.round(height * sharp);
    if (canvas.width !== pw || canvas.height !== ph) { canvas.width = pw; canvas.height = ph; }

    const cy = Math.cos(camera.yaw), sy = Math.sin(camera.yaw);
    const cp = Math.cos(camera.pitch), sp = Math.sin(camera.pitch);
    back = [sy * cp, sp, cy * cp];
    right = [cy, 0, -sy];
    up = [-sy * sp, cp, -cy * sp];

    const aspect = width / height;
    const half = Math.tan(LOOK.fieldOfView * Math.PI / 360);
    const distance = LOOK.fitRadius / half / Math.min(1, aspect * 1.15) / camera.zoom / camera.fit;
    eye = camera.target.map((t, i) => t + back[i] * distance);
    focal = 1 / half;
    const near = 1, far = distance + 80;
    const a = (far + near) / (near - far), b = 2 * far * near / (near - far);
    const fx = focal / aspect, r = dot(right, eye), u = dot(up, eye), k = dot(back, eye);
    matrix = new Float32Array([
      fx * right[0], focal * up[0], a * back[0], -back[0],
      fx * right[1], focal * up[1], a * back[1], -back[1],
      fx * right[2], focal * up[2], a * back[2], -back[2],
      -fx * r, -focal * u, -a * k + b, k,
    ]);
    // Move the picture aside: by 1 is half the screen
    for (let i = 0; i < 16; i += 4) {
      matrix[i] += camera.shift[0] * matrix[i + 3];
      matrix[i + 1] += camera.shift[1] * matrix[i + 3];
    }
  }

  // A point in the puzzle to a point on the page
  function toScreen(p) {
    const d = p.map((v, i) => v - eye[i]);
    const depth = -dot(d, back);
    return [
      (dot(d, right) * focal / depth * height / width + camera.shift[0] + 1) * width / 2,
      (1 - camera.shift[1] - dot(d, up) * focal / depth) * height / 2,
    ];
  }

  // A point on the page to a line into the puzzle
  function ray(x, y) {
    const a = (x / width * 2 - 1 - camera.shift[0]) * width / height / focal;
    const b = (1 - y / height * 2 - camera.shift[1]) / focal;
    const d = [0, 1, 2].map(i => right[i] * a + up[i] * b - back[i]);
    const len = Math.hypot(...d);
    return { from: eye.slice(), dir: d.map(v => v / len) };
  }

  // The nearest piece under a point on the page. `pieces` have cells and pos.
  function pickPiece(x, y, pieces) {
    const { from, dir } = ray(x, y);
    let best = null, nearest = Infinity;
    for (const piece of pieces) {
      for (const cell of piece.cells) {
        let enter = -Infinity, exit = Infinity;
        for (let i = 0; i < 3; i++) {
          const lo = (cell[i] + piece.pos[i] - from[i]) / dir[i];
          const hi = (cell[i] + 1 + piece.pos[i] - from[i]) / dir[i];
          enter = Math.max(enter, Math.min(lo, hi));
          exit = Math.min(exit, Math.max(lo, hi));
        }
        if (enter < exit && enter > 0 && enter < nearest) { nearest = enter; best = piece; }
      }
    }
    return best && { piece: best, point: from.map((v, i) => v + dir[i] * nearest) };
  }

  // ---- Drawing ----

  const rgb = hex => [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16) / 255);

  // `dark` goes from 0 (light theme) to 1 (dark theme). `floor` is how high the table is.
  function frame(pieces, nudge, dark, floor) {
    const shown = pieces.filter(p => p.alpha > 0);
    const places = new Map(shown.map(p => [p, p.pos.map((v, i) => v + nudge[i])]));
    const c = camera.target, far = 40;
    const lightMatrix = new Float32Array([
      lightX[0] / REACH, lightY[0] / REACH, -toLight[0] / far, 0,
      lightX[1] / REACH, lightY[1] / REACH, -toLight[1] / far, 0,
      lightX[2] / REACH, lightY[2] / REACH, -toLight[2] / far, 0,
      -dot(lightX, c) / REACH, -dot(lightY, c) / REACH, dot(toLight, c) / far, 1,
    ]);

    // First from the lamp
    gl.bindFramebuffer(gl.FRAMEBUFFER, shadowBuffer);
    gl.viewport(0, 0, MAP, MAP);
    gl.enable(gl.DEPTH_TEST);
    gl.depthMask(true);
    gl.disable(gl.CULL_FACE);
    gl.disable(gl.BLEND);
    gl.enable(gl.POLYGON_OFFSET_FILL);
    gl.polygonOffset(1.5, 2);
    gl.clear(gl.DEPTH_BUFFER_BIT);
    gl.useProgram(depth.program);
    gl.uniformMatrix4fv(depth.at.lightMatrix, false, lightMatrix);
    for (const p of shown) {
      if (p.alpha < 0.5) continue;
      gl.uniform3fv(depth.at.offset, places.get(p));
      gl.bindVertexArray(p.mesh.vao);
      gl.drawArrays(gl.TRIANGLES, 0, p.mesh.count);
    }
    gl.disable(gl.POLYGON_OFFSET_FILL);

    // Then what you see
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, canvas.width, canvas.height);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT | gl.STENCIL_BUFFER_BIT);
    gl.enable(gl.BLEND);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, shadowTexture);

    gl.enable(gl.CULL_FACE);
    gl.useProgram(wood.program);
    const { at } = wood;
    gl.uniformMatrix4fv(at.matrix, false, matrix);
    gl.uniformMatrix4fv(at.lightMatrix, false, lightMatrix);
    gl.uniform3fv(at.light, toLight);
    gl.uniform3fv(at.eye, eye);
    gl.uniform1f(at.dark, dark);
    gl.uniform1f(at.grain, LOOK.grain);
    // Lines between pieces, for all that are in the burr. They fade out during a hint, when you see
    // through the pieces, because then they'd only be in the way.
    const inBurr = shown.filter(p => !p.leaving);
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_3D, cellTexture);
    fillCells(inBurr);
    gl.activeTexture(gl.TEXTURE0);
    gl.uniform1i(at.cells, 1);
    gl.uniform1i(at.count, inBurr.length);
    if (inBurr.length) gl.uniform3fv(at.places, inBurr.flatMap(p => places.get(p)));
    gl.uniform1f(at.touch, 1 - Math.max(0, ...inBurr.map(p => p.ghost)));

    const prepare = (p, alpha) => {
      gl.uniform1i(at.self, inBurr.indexOf(p));
      gl.uniform3fv(at.offset, places.get(p));
      gl.uniform3fv(at.color, rgb(p.wood));
      gl.uniform3fv(at.along, [0, 1, 2].map(i => i === p.axis ? 1 : 0));
      gl.uniform1f(at.seed, p.id + 1);
      gl.uniform1f(at.glow, p.glow);
      gl.uniform1f(at.hint, p.hint);
      gl.uniform1f(at.alpha, alpha);
      gl.bindVertexArray(p.mesh.vao);
    };
    const draw = (p, alpha) => {
      prepare(p, alpha);
      gl.drawArrays(gl.TRIANGLES, 0, p.mesh.count);
    };
    const leaving = shown.filter(p => p.leaving), here = shown.filter(p => !p.leaving);
    const ghosts = here.filter(p => p.ghost > 0.002), plain = here.filter(p => !ghosts.includes(p));
    const onlyDepth = list => {
      gl.colorMask(false, false, false, false);
      for (const p of list) draw(p, 1);
      gl.colorMask(true, true, true, true);
    };

    // Finding out what's in front first saves coloring in what you can't see
    onlyDepth(plain);

    // Everything is colored in from front to back: each thing goes behind what's already there
    gl.blendFunc(gl.ONE_MINUS_DST_ALPHA, gl.ONE);
    if (ghosts.length) drawGhosts(ghosts, places, prepare);
    gl.depthFunc(gl.LEQUAL);
    for (const p of plain) draw(p, p.alpha);
    gl.depthFunc(gl.LESS);

    // No table when you look from below
    const above = Math.min(1, Math.max(0, camera.pitch / 0.25));
    if (above > 0) {
      gl.useProgram(table.program);
      gl.disable(gl.DEPTH_TEST);
      gl.disable(gl.CULL_FACE);
      gl.uniformMatrix4fv(table.at.matrix, false, matrix);
      gl.uniformMatrix4fv(table.at.lightMatrix, false, lightMatrix);
      gl.uniform3fv(table.at.middle, [c[0], floor, c[2]]);
      gl.uniform1f(table.at.strength, (0.26 + 0.24 * dark) * above);
      gl.bindVertexArray(noShape);
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
      gl.enable(gl.DEPTH_TEST);
      gl.enable(gl.CULL_FACE);
      gl.useProgram(wood.program);
    }

    // Pieces on their way out last, on top, so you see the others through them
    if (leaving.length) {
      onlyDepth(ghosts);
      gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
      for (const p of leaving) draw(p, p.alpha);
    }
  }

  // During a hint all the others are see-through, for the hinted piece and for each other. The pieces
  // hook around each other, so no whole piece is in front of another. Their cells do have an order
  // that's right from every side, so nothing jumps when you turn the burr.
  function drawGhosts(ghosts, places, prepare) {
    const cells = ghosts.flatMap((p, i) => p.mesh.parts.map(part => {
      // How far the eye is from the cell along each direction, added up. A line of sight only ever
      // passes through cells in this order.
      const far = places.get(p).reduce((sum, v, a) => sum + Math.max(0, Math.abs(v + part.cell[a] + 0.5 - eye[a]) - 0.5), 0);
      return { p, i, part, far: Math.round(far * 1000) };
    }));
    cells.sort((a, b) => a.far - b.far || a.i - b.i);

    // Every piece leaves its own mark where it's been drawn. So you only see the front of it, not its
    // insides. There are only 8 marks to go round, so with 12 pieces the two sticks of a pair share one.
    gl.enable(gl.STENCIL_TEST);
    gl.stencilOp(gl.KEEP, gl.KEEP, gl.REPLACE);
    gl.depthMask(false);
    let last = null;
    for (const { p, part } of cells) {
      if (p !== last) {
        prepare(p, p.alpha * (1 - p.ghost * (1 - LOOK.seeThrough)));
        const mark = 1 << p.mark;
        gl.stencilFunc(gl.NOTEQUAL, mark, mark);
        gl.stencilMask(mark);
        last = p;
      }
      gl.drawArrays(gl.TRIANGLES, part.first, part.count);
    }
    gl.stencilMask(255);
    gl.depthMask(true);
    gl.disable(gl.STENCIL_TEST);
  }
  return { canvas, camera, makeMesh, freeMesh, updateCamera, toScreen, ray, pickPiece, frame };
})();
