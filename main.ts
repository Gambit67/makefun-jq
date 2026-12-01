// Rubik's Cube solver for make.fun's "Build the best Rubik's Cube solver" bounty.
//
// Method: Herbert Kociemba's two-phase algorithm (phase 1 to the subgroup <U, D, R2, F2, L2,
// B2>, phase 2 inside it), driven as a continuing search: phase-1 depth ascends and every
// phase-1 solution is completed by an exact phase-2 search, so solutions keep improving
// until a fixed node budget is spent. The search runs on six views of each cube — the three
// phase-1 axes (the cube relabelled by two whole-cube rotations) times the cube and its
// inverse — and keeps the shortest solution found. Phase 1 is pruned by the maximum of
// three pairwise distance tables (slice+twist, slice+flip, twist+flip) and expands each
// node's children best-first, in ascending phase-1 distance, evaluated through a cascade
// of the tables so most children are rejected by the cheapest bound that applies; children
// that cannot reach the subgroup in the remaining depth cost no budget. All budgets are
// node counts, never the clock, so two executions on the same set answer byte for byte
// alike.
//
// The cube constants (facelet order, cubie numbering, the six face turns) are the
// competition's own, from the kit's generator/subject/cube.mjs (Kociemba's facelet order;
// the cubie model make.fun ported from cubejs, MIT). The coordinate and pruning-table
// scheme is Kociemba's published formulation. This implementation was written for this
// entry. Tables are generated at startup; the repository ships no lookup data.
//
// Reads /input/<id>/cube.txt (MAKEFUN_INPUT_DIR overrides), writes
// /output/<id>/solution.txt (MAKEFUN_OUTPUT_DIR overrides).

import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

// ------------------------------------------------------------------ cube model (spec constants)
const FACES = 'URFDLB';
const [URF, UFL, ULB, UBR, DFR, DLF, DBL, DRB] = [0, 1, 2, 3, 4, 5, 6, 7];
const [UR, UF, UL, UB, DR, DF, DL, DB, FR, FL, BL, BR] = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11];
const f9 = (face, n) => 9 * FACES.indexOf(face) + n - 1;
const CORNER_FACELET = [
  [f9('U', 9), f9('R', 1), f9('F', 3)], [f9('U', 7), f9('F', 1), f9('L', 3)],
  [f9('U', 1), f9('L', 1), f9('B', 3)], [f9('U', 3), f9('B', 1), f9('R', 3)],
  [f9('D', 3), f9('F', 9), f9('R', 7)], [f9('D', 1), f9('L', 9), f9('F', 7)],
  [f9('D', 7), f9('B', 9), f9('L', 7)], [f9('D', 9), f9('R', 9), f9('B', 7)],
];
const EDGE_FACELET = [
  [f9('U', 6), f9('R', 2)], [f9('U', 8), f9('F', 2)], [f9('U', 4), f9('L', 2)], [f9('U', 2), f9('B', 2)],
  [f9('D', 6), f9('R', 8)], [f9('D', 2), f9('F', 8)], [f9('D', 4), f9('L', 8)], [f9('D', 8), f9('B', 8)],
  [f9('F', 6), f9('R', 4)], [f9('F', 4), f9('L', 6)], [f9('B', 6), f9('L', 4)], [f9('B', 4), f9('R', 6)],
];
const CORNER_COLOR = ['URF', 'UFL', 'ULB', 'UBR', 'DFR', 'DLF', 'DBL', 'DRB'];
const EDGE_COLOR = ['UR', 'UF', 'UL', 'UB', 'DR', 'DF', 'DL', 'DB', 'FR', 'FL', 'BL', 'BR'];
const BASIC = [
  { cp: [UBR, URF, UFL, ULB, DFR, DLF, DBL, DRB], co: [0, 0, 0, 0, 0, 0, 0, 0], ep: [UB, UR, UF, UL, DR, DF, DL, DB, FR, FL, BL, BR], eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] },
  { cp: [DFR, UFL, ULB, URF, DRB, DLF, DBL, UBR], co: [2, 0, 0, 1, 1, 0, 0, 2], ep: [FR, UF, UL, UB, BR, DF, DL, DB, DR, FL, BL, UR], eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] },
  { cp: [UFL, DLF, ULB, UBR, URF, DFR, DBL, DRB], co: [1, 2, 0, 0, 2, 1, 0, 0], ep: [UR, FL, UL, UB, DR, FR, DL, DB, UF, DF, BL, BR], eo: [0, 1, 0, 0, 0, 1, 0, 0, 1, 1, 0, 0] },
  { cp: [URF, UFL, ULB, UBR, DLF, DBL, DRB, DFR], co: [0, 0, 0, 0, 0, 0, 0, 0], ep: [UR, UF, UL, UB, DF, DL, DB, DR, FR, FL, BL, BR], eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] },
  { cp: [URF, ULB, DBL, UBR, DFR, UFL, DLF, DRB], co: [0, 1, 2, 0, 0, 2, 1, 0], ep: [UR, UF, BL, UB, DR, DF, FL, DB, FR, UL, DL, BR], eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] },
  { cp: [URF, UFL, UBR, DRB, DFR, DLF, ULB, DBL], co: [0, 0, 1, 2, 0, 0, 2, 1], ep: [UR, UF, UL, BR, DR, DF, DL, BL, FR, FL, UB, DB], eo: [0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 1, 1] },
];

// Move numbering throughout: m = face * 3 + power; faces U R F D L B = 0..5;
// power 0 = clockwise quarter, 1 = half, 2 = counter-clockwise quarter (half-turn metric).
class Cube {
  constructor(o) {
    this.cp = o ? o.cp.slice() : [0, 1, 2, 3, 4, 5, 6, 7];
    this.co = o ? o.co.slice() : [0, 0, 0, 0, 0, 0, 0, 0];
    this.ep = o ? o.ep.slice() : [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11];
    this.eo = o ? o.eo.slice() : [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0];
  }
  cornerMultiply(m) {
    const cp = new Array(8), co = new Array(8);
    for (let to = 0; to < 8; to++) { const from = m.cp[to]; cp[to] = this.cp[from]; co[to] = (this.co[from] + m.co[to]) % 3; }
    this.cp = cp; this.co = co; return this;
  }
  edgeMultiply(m) {
    const ep = new Array(12), eo = new Array(12);
    for (let to = 0; to < 12; to++) { const from = m.ep[to]; ep[to] = this.ep[from]; eo[to] = (this.eo[from] + m.eo[to]) % 2; }
    this.ep = ep; this.eo = eo; return this;
  }
  multiply(m) { return this.cornerMultiply(m).edgeMultiply(m); }
  turn(mv) {
    const face = BASIC[(mv / 3) | 0];
    for (let k = 0; k <= mv % 3; k++) this.multiply(face);
    return this;
  }
  apply(moves) { for (const mv of moves) this.turn(mv); return this; }
  static fromFacelets(s) {
    if (typeof s !== 'string' || s.length !== 54) return null;
    const cube = new Cube();
    const cornerOf = {}, edgeOf = {};
    CORNER_COLOR.forEach((c, i) => { cornerOf[[...c].sort().join('')] = i; });
    EDGE_COLOR.forEach((c, i) => { edgeOf[[...c].sort().join('')] = i; });
    for (let i = 0; i < 8; i++) {
      const fl = CORNER_FACELET[i].map((p) => s[p]);
      let ori = 0;
      while (ori < 3 && fl[ori] !== 'U' && fl[ori] !== 'D') ori++;
      if (ori === 3) return null;
      const cubie = cornerOf[[...fl].sort().join('')];
      if (cubie === undefined) return null;
      cube.cp[i] = cubie; cube.co[i] = ori;
    }
    for (let i = 0; i < 12; i++) {
      const fl = EDGE_FACELET[i].map((p) => s[p]);
      const cubie = edgeOf[[...fl].sort().join('')];
      if (cubie === undefined) return null;
      cube.ep[i] = cubie;
      cube.eo[i] = fl[0] === EDGE_COLOR[cubie][0] ? 0 : 1;
    }
    return cube;
  }
}
const moveName = (m) => FACES[(m / 3) | 0] + (m % 3 === 1 ? '2' : m % 3 === 2 ? "'" : '');

// ------------------------------------------------------------------ coordinates
const Cnk = (n, k) => { if (n < k) return 0; if (k > n / 2) k = n - k; let s = 1; for (let i = n, j = 1; i !== n - k; i--, j++) { s *= i; s /= j; } return s; };
const factorial = (n) => { let r = 1; for (let i = 2; i <= n; i++) r *= i; return r; };
const rotateLeft = (a, l, r) => { const t = a[l]; for (let i = l; i < r; i++) a[i] = a[i + 1]; a[r] = t; };
const rotateRight = (a, l, r) => { const t = a[r]; for (let i = r; i > l; i--) a[i] = a[i - 1]; a[l] = t; };

/** Permutation index of the cubies start..end (Kociemba's formulation): {get, set} on a Cube. */
function permutationIndex(corners, start, end, fromEnd = false) {
  const maxOur = end - start;
  const maxB = factorial(maxOur + 1);
  const maxAll = corners ? 7 : 11;
  const name = corners ? 'cp' : 'ep';
  const our = new Array(maxOur + 1).fill(0);
  return {
    set(cube, index) {
      for (let i = 0; i <= maxOur; i++) our[i] = i + start;
      let b = index % maxB;
      let a = (index / maxB) | 0;
      const perm = cube[name];
      for (let i = 0; i <= maxAll; i++) perm[i] = -1;
      for (let j = 1; j <= maxOur; j++) {
        let k = b % (j + 1);
        b = (b / (j + 1)) | 0;
        while (k > 0) { rotateRight(our, 0, j); k--; }
      }
      let x = maxOur;
      if (fromEnd) {
        for (let j = 0; j <= maxAll; j++) { const c = Cnk(maxAll - j, x + 1); if (a - c >= 0) { perm[j] = our[maxOur - x]; a -= c; x--; } }
      } else {
        for (let j = maxAll; j >= 0; j--) { const c = Cnk(j, x + 1); if (a - c >= 0) { perm[j] = our[x]; a -= c; x--; } }
      }
      return cube;
    },
    get(cube) {
      const perm = cube[name];
      for (let i = 0; i <= maxOur; i++) our[i] = -1;
      let a = 0, b = 0, x = 0;
      if (fromEnd) {
        for (let j = maxAll; j >= 0; j--) if (start <= perm[j] && perm[j] <= end) { a += Cnk(maxAll - j, x + 1); our[maxOur - x] = perm[j]; x++; }
      } else {
        for (let j = 0; j <= maxAll; j++) if (start <= perm[j] && perm[j] <= end) { a += Cnk(j, x + 1); our[x] = perm[j]; x++; }
      }
      for (let j = maxOur; j >= 0; j--) {
        let k = 0;
        while (our[j] !== start + j) { rotateLeft(our, 0, j); k++; }
        b = (j + 1) * b + k;
      }
      return a * maxB + b;
    },
  };
}

const COORD = {
  twist: {
    set(cube, v) { let p = 0; for (let i = 6; i >= 0; i--) { const o = v % 3; v = (v / 3) | 0; cube.co[i] = o; p += o; } cube.co[7] = (3 - (p % 3)) % 3; return cube; },
    get(cube) { let v = 0; for (let i = 0; i <= 6; i++) v = 3 * v + cube.co[i]; return v; },
  },
  flip: {
    set(cube, v) { let p = 0; for (let i = 10; i >= 0; i--) { const o = v % 2; v = (v / 2) | 0; cube.eo[i] = o; p += o; } cube.eo[11] = (2 - (p % 2)) % 2; return cube; },
    get(cube) { let v = 0; for (let i = 0; i <= 10; i++) v = 2 * v + cube.eo[i]; return v; },
  },
  URFtoDLF: permutationIndex(true, 0, 5),
  URtoUL: permutationIndex(false, 0, 2),
  UBtoDF: permutationIndex(false, 3, 5),
  URtoDF: permutationIndex(false, 0, 5),
  FRtoBR: permutationIndex(false, 8, 11, true),
};
const cornerParity = (cube) => {
  let s = 0;
  for (let i = 7; i >= 1; i--) for (let j = i - 1; j >= 0; j--) if (cube.cp[j] > cube.cp[i]) s++;
  return s % 2;
};

// ------------------------------------------------------------------ tables
const N_TWIST = 2187, N_FLIP = 2048, N_SLICE = 495, N_FRtoBR = 11880, N_SLICE2 = 24;
const N_URFtoDLF = 20160, N_URtoDF = 20160, N_URtoUL = 1320, N_UBtoDF = 1320;
const PARITY_MOVE = [
  [1, 0, 1, 1, 0, 1, 1, 0, 1, 1, 0, 1, 1, 0, 1, 1, 0, 1],
  [0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0],
];
const MOVES2 = [0, 1, 2, 4, 7, 9, 10, 11, 13, 16];
const IN_MOVES2 = new Uint8Array(18);
for (const m of MOVES2) IN_MOVES2[m] = 1;
const NEXT1 = Array.from({ length: 7 }, (_, last) => {
  const out = [];
  for (let face = 0; face < 6; face++) if (last === 6 || (face !== last && face !== last - 3)) for (let p = 0; p < 3; p++) out.push(face * 3 + p);
  return Int8Array.from(out);
});
const NEXT2 = Array.from({ length: 7 }, (_, last) => Int8Array.from(MOVES2.filter((m) => last === 6 || (((m / 3) | 0) !== last && ((m / 3) | 0) !== last - 3))));

const T = {};
function moveTable(corners, coord, size) {
  const table = new Int32Array(size * 18);
  const cube = new Cube();
  const apply = corners ? 'cornerMultiply' : 'edgeMultiply';
  for (let i = 0; i < size; i++) {
    COORD[coord].set(cube, i);
    for (let j = 0; j < 6; j++) {
      for (let k = 0; k < 3; k++) { cube[apply](BASIC[j]); table[i * 18 + j * 3 + k] = COORD[coord].get(cube); }
      cube[apply](BASIC[j]);
    }
  }
  return table;
}
function bfsTable(size, moves, next) {
  const table = new Uint8Array(size).fill(255);
  table[0] = 0;
  const queue = new Int32Array(size);
  let qh = 0, qt = 0;
  queue[qt++] = 0;
  while (qh < qt) {
    const i = queue[qh++];
    const d = table[i] + 1;
    for (const m of moves) {
      const j = next(i, m);
      if (table[j] === 255) { table[j] = d; queue[qt++] = j; }
    }
  }
  return table;
}
const ALL = Array.from({ length: 18 }, (_, m) => m);
const sliceOf = (frtobr) => (frtobr / 24) | 0;

function initTables() {
  if (T.ready) return;
  T.twist = moveTable(true, 'twist', N_TWIST);
  T.flip = moveTable(false, 'flip', N_FLIP);
  T.FRtoBR = moveTable(false, 'FRtoBR', N_FRtoBR);
  T.URFtoDLF = moveTable(true, 'URFtoDLF', N_URFtoDLF);
  T.URtoDF = moveTable(false, 'URtoDF', N_URtoDF);
  T.URtoUL = moveTable(false, 'URtoUL', N_URtoUL);
  T.UBtoDF = moveTable(false, 'UBtoDF', N_UBtoDF);
  T.merge = new Int32Array(336 * 336);
  {
    const a = new Cube(), b = new Cube();
    for (let x = 0; x < 336; x++) for (let y = 0; y < 336; y++) {
      COORD.URtoUL.set(a, x);
      COORD.UBtoDF.set(b, y);
      let bad = false;
      for (let i = 0; i < 8; i++) {
        if (a.ep[i] !== -1) { if (b.ep[i] !== -1) { bad = true; break; } b.ep[i] = a.ep[i]; }
      }
      T.merge[x * 336 + y] = bad ? -1 : COORD.URtoDF.get(b);
    }
  }
  T.sliceTwist = bfsTable(N_SLICE * N_TWIST, ALL, (i, m) => {
    const slice = i % N_SLICE, twist = (i / N_SLICE) | 0;
    return T.twist[twist * 18 + m] * N_SLICE + sliceOf(T.FRtoBR[slice * 24 * 18 + m]);
  });
  T.sliceFlip = bfsTable(N_SLICE * N_FLIP, ALL, (i, m) => {
    const slice = i % N_SLICE, flip = (i / N_SLICE) | 0;
    return T.flip[flip * 18 + m] * N_SLICE + sliceOf(T.FRtoBR[slice * 24 * 18 + m]);
  });
  T.twistFlip = bfsTable(N_TWIST * N_FLIP, ALL, (i, m) => {
    const twist = (i / N_FLIP) | 0, flip = i % N_FLIP;
    return T.twist[twist * 18 + m] * N_FLIP + T.flip[flip * 18 + m];
  });
  T.sliceURFtoDLFParity = bfsTable(N_SLICE2 * N_URFtoDLF * 2, MOVES2, (i, m) => {
    const parity = i % 2, slice = ((i / 2) | 0) % N_SLICE2, c = (i / 2 / N_SLICE2) | 0;
    return (T.URFtoDLF[c * 18 + m] * N_SLICE2 + T.FRtoBR[slice * 18 + m]) * 2 + PARITY_MOVE[parity][m];
  });
  T.sliceURtoDFParity = bfsTable(N_SLICE2 * N_URtoDF * 2, MOVES2, (i, m) => {
    const parity = i % 2, slice = ((i / 2) | 0) % N_SLICE2, c = (i / 2 / N_SLICE2) | 0;
    return (T.URtoDF[c * 18 + m] * N_SLICE2 + T.FRtoBR[slice * 18 + m]) * 2 + PARITY_MOVE[parity][m];
  });
  T.sliceMove = new Int32Array(N_SLICE * 18);
  for (let sl = 0; sl < N_SLICE; sl++) for (let m = 0; m < 18; m++) T.sliceMove[sl * 18 + m] = sliceOf(T.FRtoBR[sl * 24 * 18 + m]);
  T.ready = true;
}

// ------------------------------------------------------------------ rotations (3D coordinates)
// Facelet (face, row, col) -> position + outward normal, from the net in the spec and
// cross-checked against its corner table. A rotation R maps positions and normals; the
// rotated cube's string also renames each colour by R, because a state is read relative
// to its centres and the centres move with the rotation.
const FACE_NORMALS = [[0, 1, 0], [1, 0, 0], [0, 0, 1], [0, -1, 0], [-1, 0, 0], [0, 0, -1]]; // U R F D L B
function faceletPos(face, r, c) {
  switch (face) {
    case 0: return [c - 1, 1, r - 1];
    case 1: return [1, 1 - r, 1 - c];
    case 2: return [c - 1, 1 - r, 1];
    case 3: return [c - 1, -1, 1 - r];
    case 4: return [-1, 1 - r, c - 1];
    default: return [1 - c, 1 - r, -1];
  }
}
function faceletIndex(pos, normal) {
  const face = FACE_NORMALS.findIndex((n) => n[0] === normal[0] && n[1] === normal[1] && n[2] === normal[2]);
  const [x, y, z] = pos;
  let r, c;
  switch (face) {
    case 0: r = z + 1; c = x + 1; break;
    case 1: r = 1 - y; c = 1 - z; break;
    case 2: r = 1 - y; c = x + 1; break;
    case 3: r = 1 - z; c = x + 1; break;
    case 4: r = 1 - y; c = z + 1; break;
    default: r = 1 - y; c = 1 - x; break;
  }
  return face * 9 + r * 3 + c;
}
function buildRotation(R) {
  const perm = new Int8Array(54);
  for (let face = 0; face < 6; face++) for (let r = 0; r < 3; r++) for (let c = 0; c < 3; c++) {
    perm[faceletIndex(R(faceletPos(face, r, c)), R(FACE_NORMALS[face]))] = face * 9 + r * 3 + c;
  }
  const faceMap = FACE_NORMALS.map((n) => {
    const rn = R(n);
    return FACE_NORMALS.findIndex((m) => m[0] === rn[0] && m[1] === rn[1] && m[2] === rn[2]);
  });
  return { perm, faceMap };
}
const ROTATIONS = [
  null, // identity: phase 1 privileges the U/D axis
  buildRotation(([x, y, z]) => [y, -x, z]), // phase 1 privileges the R/L axis
  buildRotation(([x, y, z]) => [x, -z, y]), // phase 1 privileges the F/B axis
];
function rotateFacelets(s, rot) {
  if (!rot) return s;
  const out = new Array(54);
  for (let i = 0; i < 54; i++) out[i] = FACES[rot.faceMap[FACES.indexOf(s[rot.perm[i]])]];
  return out.join('');
}
function unrotateMoves(moves, rot) {
  if (!rot) return moves;
  const inv = new Array(6);
  rot.faceMap.forEach((to, from) => { inv[to] = from; });
  return moves.map((m) => inv[(m / 3) | 0] * 3 + (m % 3));
}

// ------------------------------------------------------------------ two-phase search
const dist1 = (flip, twist, slice) => Math.max(T.sliceFlip[N_SLICE * flip + slice], T.sliceTwist[N_SLICE * twist + slice], T.twistFlip[twist * N_FLIP + flip]);
const dist2 = (urtodf, urftodlf, sliceperm, parity) => Math.max(
  T.sliceURtoDFParity[(urtodf * N_SLICE2 + sliceperm) * 2 + parity],
  T.sliceURFtoDLFParity[(urftodlf * N_SLICE2 + sliceperm) * 2 + parity]);

/**
 * Continuing two-phase search on one view of a cube: phase-1 depth ascends from the exact
 * phase-1 distance; each phase-1 solution is completed by an exact phase-2 search while it
 * improves on the best so far. Anytime under the shared node budget {n, cap}: returns the
 * best solution found with length <= maxLength, or null.
 */
function twoPhase(cube, maxLength, budget) {
  const flip0 = COORD.flip.get(cube), twist0 = COORD.twist.get(cube);
  const frtobr0 = COORD.FRtoBR.get(cube), slice0 = sliceOf(frtobr0);
  const parity0 = cornerParity(cube);
  const urftodlf0 = COORD.URFtoDLF.get(cube), urtoul0 = COORD.URtoUL.get(cube), ubtodf0 = COORD.UBtoDF.get(cube);
  const path = new Int8Array(64);
  let best = null, bestLen = maxLength + 1;

  function phase2(depth, togo, urtodf, urftodlf, sliceperm, parity, last) {
    if (++budget.n > budget.cap) return false;
    if (togo === 0) return dist2(urtodf, urftodlf, sliceperm, parity) === 0;
    if (dist2(urtodf, urftodlf, sliceperm, parity) > togo) return false;
    const next = NEXT2[last];
    for (let k = 0; k < next.length; k++) {
      const m = next[k];
      path[depth] = m;
      if (phase2(depth + 1, togo - 1, T.URtoDF[urtodf * 18 + m], T.URFtoDLF[urftodlf * 18 + m], T.FRtoBR[sliceperm * 18 + m], PARITY_MOVE[parity][m], (m / 3) | 0)) return true;
      if (budget.n > budget.cap) return false;
    }
    return false;
  }
  function startPhase2(d1) {
    let urftodlf = urftodlf0, frtobr = frtobr0, parity = parity0, urtoul = urtoul0, ubtodf = ubtodf0;
    for (let i = 0; i < d1; i++) {
      const m = path[i];
      urftodlf = T.URFtoDLF[urftodlf * 18 + m];
      frtobr = T.FRtoBR[frtobr * 18 + m];
      parity = PARITY_MOVE[parity][m];
      urtoul = T.URtoUL[urtoul * 18 + m];
      ubtodf = T.UBtoDF[ubtodf * 18 + m];
    }
    const urtodf = T.merge[urtoul * 336 + ubtodf];
    if (urtodf < 0) return;
    const sliceperm = frtobr % 24;
    const last = d1 === 0 ? 6 : (path[d1 - 1] / 3) | 0;
    const d2min = dist2(urtodf, urftodlf, sliceperm, parity);
    for (let d2 = d2min; d1 + d2 < bestLen; d2++) {
      if (phase2(d1, d2, urtodf, urftodlf, sliceperm, parity, last)) {
        best = Array.from(path.subarray(0, d1 + d2));
        bestLen = d1 + d2;
        return;
      }
      if (budget.n > budget.cap) return;
    }
  }
  const CHM = [], CHF = [], CHT = [], CHS = [], CHD = [], CHO = [], CHC = new Int8Array(24);
  for (let i = 0; i < 64; i++) { CHM.push(new Int8Array(18)); CHF.push(new Int32Array(18)); CHT.push(new Int32Array(18)); CHS.push(new Int32Array(18)); CHD.push(new Int8Array(18)); CHO.push(new Int8Array(18)); }
  function phase1(depth, togo, flip, twist, slice, last, d0) {
    if (++budget.n > budget.cap) return;
    if (togo === 0) {
      if (d0 === 0 && (depth === 0 || !IN_MOVES2[path[depth - 1]])) startPhase2(depth);
      return;
    }
    const next = NEXT1[last];
    const ms = CHM[depth], fs = CHF[depth], ts = CHT[depth], ss = CHS[depth], ds = CHD[depth], ord = CHO[depth];
    let cnt = 0;
    CHC.fill(0);
    for (let k = 0; k < next.length; k++) {
      const m = next[k];
      const t2 = T.twist[twist * 18 + m], s2 = T.sliceMove[slice * 18 + m];
      const b1 = T.sliceTwist[N_SLICE * t2 + s2];
      if (b1 > togo - 1) continue;
      const f2 = T.flip[flip * 18 + m];
      const b2 = T.sliceFlip[N_SLICE * f2 + s2];
      if (b2 > togo - 1) continue;
      const dd = Math.max(b1, b2, T.twistFlip[t2 * N_FLIP + f2]);
      if (dd > togo - 1) continue;
      ms[cnt] = m; fs[cnt] = f2; ts[cnt] = t2; ss[cnt] = s2; ds[cnt] = dd; CHC[dd]++; cnt++;
    }
    let sum = 0;
    for (let d = 0; d < CHC.length; d++) { const c = CHC[d]; CHC[d] = sum; sum += c; }
    for (let i = 0; i < cnt; i++) ord[CHC[ds[i]]++] = i;
    for (let i = 0; i < cnt; i++) {
      const j = ord[i];
      const m = ms[j];
      path[depth] = m;
      phase1(depth + 1, togo - 1, fs[j], ts[j], ss[j], (m / 3) | 0, ds[j]);
      if (budget.n > budget.cap) return;
    }
  }
  const d1min = dist1(flip0, twist0, slice0);
  for (let d1 = d1min; d1 < bestLen; d1++) {
    phase1(0, d1, flip0, twist0, slice0, 6, d1min);
    if (budget.n > budget.cap) break;
  }
  return best;
}

// ------------------------------------------------------------------ views and driver
function invertCube(cube) {
  const inv = new Cube();
  for (let i = 0; i < 8; i++) inv.cp[cube.cp[i]] = i;
  for (let i = 0; i < 8; i++) inv.co[i] = (3 - cube.co[inv.cp[i]]) % 3;
  for (let i = 0; i < 12; i++) inv.ep[cube.ep[i]] = i;
  for (let i = 0; i < 12; i++) inv.eo[i] = cube.eo[inv.ep[i]];
  return inv;
}
function invertSolution(moves) {
  return moves.slice().reverse().map((m) => ((m / 3) | 0) * 3 + (m % 3 === 1 ? 1 : m % 3 === 2 ? 0 : 2));
}

const NODE_CAP_PER_VIEW = 1050000;

function solveCube(facelets) {
  let best = null, bestLen = 23;
  for (const rot of ROTATIONS) {
    const cube = Cube.fromFacelets(rotateFacelets(facelets, rot));
    if (cube === null) return null;
    for (const inv of [false, true]) {
      const budget = { n: 0, cap: NODE_CAP_PER_VIEW };
      const sol = twoPhase(inv ? invertCube(cube) : cube, Math.min(22, bestLen - 1), budget);
      if (sol && sol.length < bestLen) {
        best = unrotateMoves(inv ? invertSolution(sol) : sol, rot);
        bestLen = sol.length;
      }
    }
  }
  return best;
}

const I = process.env.MAKEFUN_INPUT_DIR ?? '/input';
const O = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';
initTables();
for (const id of readdirSync(I).sort()) {
  let text = '';
  try {
    const facelets = readFileSync(join(I, id, 'cube.txt'), 'utf8').trim();
    const sol = solveCube(facelets);
    if (sol !== null) text = sol.map(moveName).join(' ');
  } catch {
    text = '';
  }
  mkdirSync(join(O, id), { recursive: true });
  writeFileSync(join(O, id, 'solution.txt'), text + '\n');
}
