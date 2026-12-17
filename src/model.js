/*
 * PhaseModel — ternary simple-eutectic phase diagram model.
 *
 * The geometry is intentionally a clear, self-consistent *schematic* rather
 * than a CALPHAD assessment of a named system.  Each primary field is ruled
 * from its pure component to a curved univariant valley, with the valley
 * temperature falling monotonically from the binary eutectic to the ternary
 * eutectic.  This preserves all topological and mass-balance rules needed for
 * an instructional "cut / project / cool" diagram.
 *
 * Works in browsers (window.PhaseModel) and Node (module.exports).
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.PhaseModel = factory();
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  const SQRT3_2 = Math.sqrt(3) / 2;
  const COMPONENTS = ['A', 'B', 'C'];
  const TMIN = 25;          // room temperature, °C
  const TMAX = 1250;        // display ceiling, °C
  const TM = [1050, 950, 1200]; // illustrative melting points of A, B, C
  const TE = 600;           // ternary eutectic temperature
  const EDGE_EPS = 1e-5;

  const VERTICES = [
    [1, 0, 0],
    [0, 1, 0],
    [0, 0, 1],
  ];
  const E_BARY = [1 / 3, 1 / 3, 1 / 3];

  const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
  const lerp = (a, b, t) => a + (b - a) * t;
  const mix3 = (a, b, t) => [lerp(a[0], b[0], t), lerp(a[1], b[1], t), lerp(a[2], b[2], t)];
  const cross = (a, b) => a[0] * b[1] - a[1] * b[0];
  const sub = (a, b) => [a[0] - b[0], a[1] - b[1]];
  const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);

  function baryToXY(b) {
    return [b[1] + 0.5 * b[2], SQRT3_2 * b[2]];
  }
  function xyToBary(x, y) {
    const c = y / SQRT3_2;
    const b = x - 0.5 * c;
    return [1 - b - c, b, c];
  }
  function normalizeBary(b) {
    const q = [Math.max(0, b[0]), Math.max(0, b[1]), Math.max(0, b[2])];
    const s = q[0] + q[1] + q[2] || 1;
    return [q[0] / s, q[1] / s, q[2] / s];
  }
  function clampToTriangle(b) {
    return normalizeBary(b);
  }
  function baryLabel(b, digits = 1) {
    return b.map((v) => (v * 100).toFixed(digits) + '%').join(' / ');
  }

  // ---------------------------------------------------------------- geometry
  // A small tangential offset gives the three valleys a gentle pin-wheel bow.
  // The three curves are exact 120° rotations of one another, so the A/B/C
  // primary fields are congruent.
  const AB_CTRL = [0.456, 0.354, 0.190];
  const rot = (b) => [b[2], b[0], b[1]];
  const AB_E = [0.55, 0.45, 0];

  const VALLEYS = {
    AB: { key: 'AB', i: 0, j: 1, e: AB_E, ctrl: AB_CTRL, Te: 700 },
    BC: { key: 'BC', i: 1, j: 2, e: rot(AB_E), ctrl: rot(AB_CTRL), Te: 780 },
    AC: { key: 'AC', i: 0, j: 2, e: rot(rot(AB_E)), ctrl: rot(rot(AB_CTRL)), Te: 850 },
  };
  const VALLEY_KEYS = ['AB', 'BC', 'AC'];
  const EDGE_KEYS = { '0,1': 'AB', '1,2': 'BC', '0,2': 'AC' };

  function bezier2(p0, p1, p2, s) {
    const u = 1 - s;
    return [
      u * u * p0[0] + 2 * u * s * p1[0] + s * s * p2[0],
      u * u * p0[1] + 2 * u * s * p1[1] + s * s * p2[1],
      u * u * p0[2] + 2 * u * s * p1[2] + s * s * p2[2],
    ];
  }
  function valleyTemp(v, s) {
    const g = 0.5 * (1 - Math.cos(Math.PI * clamp(s, 0, 1)));
    return v.Te + (TE - v.Te) * g;
  }
  function invertValleyTemp(v, T) {
    const g = clamp((v.Te - T) / (v.Te - TE), 0, 1);
    return Math.acos(clamp(1 - 2 * g, -1, 1)) / Math.PI;
  }
  function valleyBary(key, s) {
    const v = VALLEYS[key];
    return bezier2(v.e, v.ctrl, E_BARY, clamp(s, 0, 1));
  }

  // sampled curves for rendering, polygons and fast ray intersection
  const CURVE_SAMPLES = 112;
  const RAY_SAMPLES = 64;
  for (const key of VALLEY_KEYS) {
    const v = VALLEYS[key];
    v.samples = [];
    for (let k = 0; k <= CURVE_SAMPLES; k++) {
      const s = k / CURVE_SAMPLES;
      const bary = valleyBary(key, s);
      const xy = baryToXY(bary);
      v.samples.push({
        s, bary, xy, temp: valleyTemp(v, s),
        p: key === 'AB' ? 0 : key === 'BC' ? 0 : 0, // p is assigned per field
      });
    }
    v.raySamples = [];
    for (let k = 0; k <= RAY_SAMPLES; k++) {
      const s = k / RAY_SAMPLES;
      const bary = valleyBary(key, s);
      v.raySamples.push({ s, bary, xy: baryToXY(bary), temp: valleyTemp(v, s) });
    }
  }

  const FIELD_DEFS = [
    { key: 'A', vertex: 0, v1: 'AB', v2: 'AC' },
    { key: 'B', vertex: 1, v1: 'AB', v2: 'BC' },
    { key: 'C', vertex: 2, v1: 'AC', v2: 'BC' },
  ];

  function arcInfo(fieldIndex, p) {
    const f = FIELD_DEFS[fieldIndex];
    p = clamp(p, 0, 1);
    if (p <= 0.5) {
      const v = VALLEYS[f.v1];
      const s = 2 * p;
      return { bary: valleyBary(f.v1, s), temp: valleyTemp(v, s), valleyKey: f.v1, s, second: v.j };
    }
    const v = VALLEYS[f.v2];
    const s = 2 * (1 - p);
    return { bary: valleyBary(f.v2, s), temp: valleyTemp(v, s), valleyKey: f.v2, s, second: v.i };
  }

  // polygon of each primary field, used for point-in-field tests
  for (const f of FIELD_DEFS) {
    const poly = [baryToXY(VERTICES[f.vertex])];
    const N = 160;
    for (let k = 0; k <= N; k++) poly.push(baryToXY(arcInfo(FIELD_DEFS.indexOf(f), k / N).bary));
    f.poly = poly;
    // primary field label anchor: a point comfortably inside the field
    const anchor = arcInfo(FIELD_DEFS.indexOf(f), 0.5); // E
    // 58 % of the way from the vertex to E, shifted slightly toward the
    // corresponding binary midpoint, so labels sit in the middle of the field.
    const side = f.v1 === 'AB' ? 0 : f.v2 === 'AB' ? 0 : f.v2 === 'BC' ? 1 : 1;
    const shift = side === 0 ? 0.09 : 0.09;
    const pa = mix3(VERTICES[f.vertex], anchor.bary, 0.56);
    f.anchor = normalizeBary([pa[0] + (fieldIndex(f) === 0 ? 0.04 : 0), pa[1] + (fieldIndex(f) === 1 ? 0.04 : 0), pa[2] + (fieldIndex(f) === 2 ? 0.04 : 0)]);
  }
  function fieldIndex(f) { return FIELD_DEFS.indexOf(f); }

  function pointInPoly(x, y, poly) {
    let inside = false;
    for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
      const xi = poly[i][0], yi = poly[i][1];
      const xj = poly[j][0], yj = poly[j][1];
      const hit = (yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi;
      if (hit) inside = !inside;
    }
    return inside;
  }

  function detectField(bary) {
    const [x, y] = baryToXY(bary);
    for (let i = 0; i < FIELD_DEFS.length; i++) {
      if (pointInPoly(x, y, FIELD_DEFS[i].poly)) return i;
    }
    // Numerically on a seam: pick the nearest vertex's field.
    let best = 0;
    for (let i = 1; i < 3; i++) if (bary[i] > bary[best]) best = i;
    return best;
  }

  function rayValleyHit(fieldIndex, zxy) {
    const f = FIELD_DEFS[fieldIndex];
    const origin = baryToXY(VERTICES[f.vertex]);
    const dir = sub(zxy, origin);
    let best = null;
    for (const key of [f.v1, f.v2]) {
      const pts = VALLEYS[key].raySamples;
      for (let k = 0; k < pts.length - 1; k++) {
        const p0 = pts[k].xy, p1 = pts[k + 1].xy;
        const seg = sub(p1, p0);
        const den = cross(dir, seg);
        if (Math.abs(den) < 1e-13) continue;
        const q = sub(p0, origin);
        const t = cross(q, seg) / den;
        const u = cross(q, dir) / den;
        if (t >= 1 - 1e-6 && u >= -1e-6 && u <= 1 + 1e-6) {
          if (!best || t < best.t) {
            const s = (k + clamp(u, 0, 1)) / (pts.length - 1);
            const v = VALLEYS[key];
            best = {
              t, s, valleyKey: key,
              point: [origin[0] + t * dir[0], origin[1] + t * dir[1]],
              bary: valleyBary(key, s),
              temp: valleyTemp(v, s),
              second: VALLEYS[key].i === f.vertex ? VALLEYS[key].j : VALLEYS[key].i,
            };
          }
        }
      }
    }
    if (!best) {
      // Extra-safe fallback for a point exactly on a corner/vertex.
      const arc = arcInfo(fieldIndex, 0.5);
      best = {
        t: 1, s: 1, valleyKey: f.v2, point: baryToXY(E_BARY), bary: E_BARY.slice(),
        temp: TE, second: VALLEYS[f.v2].i === f.vertex ? VALLEYS[f.v2].j : VALLEYS[f.v2].i,
      };
    }
    if (best.t < 1) best.t = 1;
    return best;
  }

  function fieldInfo(bary) {
    const b = normalizeBary(bary);
    const f = detectField(b);
    const v = FIELD_DEFS[f].vertex;
    const zxy = baryToXY(b);
    const hit = rayValleyHit(f, zxy);
    const r_z = clamp(1 / hit.t, 0, 1);
    const T_liq = TM[v] * (1 - r_z) + hit.temp * r_z;
    return {
      field: f, fieldName: FIELD_DEFS[f].key, vertex: v, primary: v, second: hit.second,
      hit, r_z, T_liq, T_hit: hit.temp, primaryTM: TM[v],
    };
  }

  // ---------------------------------------------------------- eutectic data
  const BINARIES = [
    { key: 'AB', i: 0, j: 1, e: [0.55, 0.45, 0], Te: 700 },
    { key: 'BC', i: 1, j: 2, e: [0, 0.55, 0.45], Te: 780 },
    { key: 'AC', i: 0, j: 2, e: [0.45, 0, 0.55], Te: 850 },
  ];
  for (const b of BINARIES) {
    b.e_u = b.e[b.j]; // binary eutectic position along i -> j
  }
  const BIN_BY_KEY = Object.fromEntries(BINARIES.map((b) => [b.key, b]));

  function binaryInfo(bary) {
    const pos = [];
    for (let k = 0; k < 3; k++) if (bary[k] > EDGE_EPS) pos.push(k);
    const i = pos[0], j = pos[1];
    const key = EDGE_KEYS[i + ',' + j];
    const bin = BIN_BY_KEY[key];
    const u = bary[j] / (bary[i] + bary[j]);
    const e_u = bin.e_u;
    let primary, second, r_z;
    if (Math.abs(u - e_u) < 1e-10) {
      primary = i; second = j; r_z = 1;
    } else if (u < e_u) {
      primary = i; second = j; r_z = u / e_u;
    } else {
      primary = j; second = i; r_z = (1 - u) / (1 - e_u);
    }
    r_z = clamp(r_z, 0, 1);
    const T_liq = TM[primary] * (1 - r_z) + bin.Te * r_z;
    return {
      type: 'binary', edge: key, edgeKey: key, i, j, primary, second,
      primaryVertex: VERTICES[primary], secondVertex: VERTICES[second],
      e: bin.e.slice(), Te: bin.Te, T_liq, T_hit: bin.Te, r_z, primaryTM: TM[primary],
      z: bary, u,
    };
  }

  function pathInfo(bary) {
    const z = normalizeBary(bary);
    const pos = [];
    for (let k = 0; k < 3; k++) if (z[k] > EDGE_EPS) pos.push(k);
    if (pos.length === 1) {
      const comp = pos[0];
      return { type: 'pure', comp, key: COMPONENTS[comp], z, TM: TM[comp], T_liq: TM[comp], T_hit: TM[comp], primaryTM: TM[comp], r_z: 1 };
    }
    if (pos.length === 2) return binaryInfo(z);
    const fi = fieldInfo(z);
    return Object.assign({ type: 'interior', z }, fi);
  }

  // ------------------------------------------------------- mass-balance tools
  function solve3(cols, target) {
    // solve a*cols[0] + b*cols[1] + c*cols[2] = target in barycentric space
    const M = [
      [cols[0][0], cols[1][0], cols[2][0], target[0]],
      [cols[0][1], cols[1][1], cols[2][1], target[1]],
      [cols[0][2], cols[1][2], cols[2][2], target[2]],
    ];
    for (let i = 0; i < 3; i++) {
      let p = i;
      for (let r = i + 1; r < 3; r++) if (Math.abs(M[r][i]) > Math.abs(M[p][i])) p = r;
      if (Math.abs(M[p][i]) < 1e-14) return null;
      [M[i], M[p]] = [M[p], M[i]];
      for (let r = i + 1; r < 3; r++) {
        const fct = M[r][i] / M[i][i];
        for (let c = i; c < 4; c++) M[r][c] -= fct * M[i][c];
      }
    }
    const out = [0, 0, 0];
    for (let i = 2; i >= 0; i--) {
      out[i] = (M[i][3] - M[i][2] * out[2] - M[i][1] * out[1]) / M[i][i];
    }
    return out;
  }

  function solidString(fracs, eps = 1e-4) {
    let names = '';
    for (let i = 0; i < 3; i++) if (fracs[i] > eps) names += COMPONENTS[i];
    return names || '';
  }

  function normalizeSolidFracs(fracs) {
    const a = fracs.map((v) => (Math.abs(v) < 1e-10 ? 0 : Math.max(0, v)));
    const s = a[0] + a[1] + a[2];
    if (s > 0) for (let i = 0; i < 3; i++) a[i] /= s;
    return a;
  }

  function makeState(path, T, kind, liquidFrac, liquidBary, solidFracs, solidAvg, extra) {
    liquidFrac = clamp(liquidFrac, 0, 1);
    // Component amounts of the solid phases, NOT normalised to one: they must
    // add up to (1 - liquidFrac) so that every amount readout is a lever-rule
    // fraction of the whole system.
    const sf = solidFracs.map((v) => (Math.abs(v) < 1e-10 ? 0 : Math.max(0, v)));
    let solidTotal = sf[0] + sf[1] + sf[2];
    const target = 1 - liquidFrac;
    if (solidTotal > 1e-9 && Math.abs(solidTotal - target) > 1e-6) {
      // clean up small numerical drift without changing the solid's average
      // composition
      const factor = target / solidTotal;
      for (let i = 0; i < 3; i++) sf[i] *= factor;
      solidTotal = target;
    }
    const sNames = solidString(sf, 1e-4);
    let label;
    if (liquidFrac > 1e-5 && sNames) label = sNames + ' + L';
    else if (liquidFrac > 1e-5) label = 'L';
    else label = sNames || 'L';
    return Object.assign({
      T, kind, phaseLabel: label, liquidFrac,
      liquidBary: liquidFrac > 1e-8 ? (liquidBary ? liquidBary.slice() : null) : null,
      solidFracs: sf, solidTotal,
      solidAvg: solidAvg && solidTotal > 1e-8 ? solidAvg.slice() : null,
      overall: path.z.slice(),
    }, extra || {});
  }

  function stateLiquid(path, T) {
    return makeState(path, T, 'liquid', 1, path.z, [0, 0, 0], null);
  }

  function interpolateVertexTo(path, target, rL) {
    const v = path.type === 'binary' ? path.primaryVertex : VERTICES[path.vertex];
    return mix3(v, target, rL);
  }

  function statePrimary(path, T) {
    if (path.type === 'pure') return T >= path.TM ? stateLiquid(path, T) : stateSolid(path, T);
    const target = path.type === 'binary' ? path.e : path.hit.bary;
    const v = path.type === 'binary' ? path.primaryVertex : VERTICES[path.vertex];
    // Along the tie line vertex -> liquid, liquidus temperature falls
    // linearly with radial parameter r_L.  Inverting it gives:
    //   r_L = (T_M - T) / (T_M - T_hit)
    // At T_liq, r_L = r_z (all liquid); at T_hit, r_L = 1.
    const rL = clamp(
      (path.primaryTM - T) / Math.max(1e-9, path.primaryTM - path.T_hit),
      path.r_z, 1
    );
    const L = mix3(v, target, rL);
    const l = clamp(path.r_z / Math.max(rL, 1e-9), 0, 1);
    const sf = [0, 0, 0];
    sf[path.primary] = 1 - l;
    return makeState(path, T, 'primary', l, L, sf, v, { primaryFrac: 1 - l });
  }

  function preInvariantState(path) {
    if (path.type === 'pure') {
      return makeState(path, path.TM, 'pure', 1, path.z, [0, 0, 0], null);
    }
    if (path.type === 'binary') {
      const l = clamp(path.r_z, 0, 1);
      const sf = [0, 0, 0];
      sf[path.primary] = 1 - l;
      return makeState(path, path.Te, 'invariant', l, path.e, sf, path.primaryVertex, { preInvariant: true });
    }
    // interior
    if (path.T_hit > TE + 1e-8) {
      const cols = [VERTICES[path.vertex], VERTICES[path.second], E_BARY];
      let w = solve3(cols, path.z);
      if (!w) w = [0, 0, 0];
      w = w.map((v) => (Math.abs(v) < 1e-10 ? 0 : Math.max(0, v)));
      const sum = w[0] + w[1] + w[2] || 1;
      w = w.map((v) => v / sum);
      const l = clamp(w[2], 0, 1);
      const sf = [0, 0, 0];
      sf[path.vertex] = w[0]; sf[path.second] = w[1];
      const solidTotal = w[0] + w[1];
      const avg = solidTotal > 1e-10
        ? mix3(VERTICES[path.vertex], VERTICES[path.second], w[1] / solidTotal)
        : null;
      return makeState(path, TE, 'invariant', l, E_BARY, sf, avg, { preInvariant: true });
    }
    // reached E along a vertex-E section: only the primary solid precedes E
    const l = clamp(path.r_z, 0, 1);
    const sf = [0, 0, 0];
    sf[path.vertex] = 1 - l;
    return makeState(path, TE, 'invariant', l, E_BARY, sf, 1 - l > 1e-10 ? VERTICES[path.vertex] : null, { preInvariant: true });
  }

  function stateSecondary(path, T) {
    // only valid for interior compositions, T in [TE, T_hit]
    const v = VALLEYS[path.hit.valleyKey];
    const s = invertValleyTemp(v, T);
    const L = valleyBary(v.key, s);
    const cols = [VERTICES[path.vertex], VERTICES[path.second], L];
    let w = solve3(cols, path.z);
    if (!w) w = [0, 0, 0];
    w = w.map((x) => (Math.abs(x) < 1e-10 ? 0 : Math.max(0, x)));
    const sum = w[0] + w[1] + w[2] || 1;
    w = w.map((x) => x / sum);
    const l = clamp(w[2], 0, 1);
    const sf = [0, 0, 0];
    sf[path.vertex] = w[0]; sf[path.second] = w[1];
    const solidTotal = w[0] + w[1];
    const avg = solidTotal > 1e-10
      ? mix3(VERTICES[path.vertex], VERTICES[path.second], w[1] / solidTotal)
      : null;
    return makeState(path, T, 'secondary', l, L, sf, avg, { valleyKey: v.key, valleyS: s });
  }

  function stateSolid(path, T) {
    if (path.type === 'pure') {
      const sf = [0, 0, 0]; sf[path.comp] = 1;
      return makeState(path, T, 'solid', 0, null, sf, path.z);
    }
    return makeState(path, T, 'solid', 0, null, path.z, path.z);
  }

  function stateInvariant(path, progress) {
    progress = clamp(progress, 0, 1);
    if (path.type === 'pure') {
      const sf = [0, 0, 0];
      sf[path.comp] = progress;
      const liquid = 1 - progress;
      const st = makeState(path, path.TM, 'invariant', liquid, progress < 1 - 1e-12 ? path.z : null, sf, progress > 1e-12 ? path.z : null, { invariantProgress: progress });
      if (progress <= 1e-12) return stateLiquid(path, path.TM);
      return st;
    }
    const pre = preInvariantState(path);
    const l0 = pre.liquidFrac;
    const l = clamp(l0 * (1 - progress), 0, 1);
    const e = path.type === 'binary' ? path.e : E_BARY;
    const sf = [0, 0, 0];
    for (let k = 0; k < 3; k++) sf[k] = Math.max(0, path.z[k] - l * e[k]);
    const ssum = sf[0] + sf[1] + sf[2];
    if (ssum > 1e-10) {
      for (let k = 0; k < 3; k++) sf[k] /= ssum;
    }
    const solidTotal = Math.min(1, ssum);
    let avg = null;
    if (solidTotal > 1e-9) {
      if (l > 1 - 1e-9) avg = null;
      else {
        avg = [0, 0, 0];
        for (let k = 0; k < 3; k++) avg[k] = Math.max(0, path.z[k] - l * e[k]) / solidTotal;
      }
    }
    return makeState(path, path.type === 'binary' ? path.Te : TE, 'invariant', l, l > 1e-8 ? e : null, sf, avg, { invariantProgress: progress });
  }

  // ------------------------------------------------------------- cooling path
  function makeTimelineStages(path) {
    const stages = [];
    const addT = (phase, label, T0, T1, dur, extra) => {
      // A temperature stage only earns screen time when it spans a readable
      // range.  This avoids a long "hold" at T_E for compositions sitting a
      // few micro-degrees off the eutectic point.
      if (T0 - T1 > 0.35) stages.push(Object.assign({ kind: 'T', phase, label, T0, T1, dur }, extra || {}));
    };
    const addInv = (label, T, dur) => stages.push({ kind: 'invariant', phase: 'invariant', label, T, dur });

    if (path.type === 'pure') {
      addT('liquid', `液相 ${path.key} 冷却`, TMAX, path.TM, 1.1);
      addInv(`纯 ${path.key} 凝固平台`, path.TM, 1.5);
      addT('solid', `${path.key} 固相冷却`, path.TM, TMIN, 0.8);
    } else if (path.type === 'binary') {
      addT('liquid', `液相冷却`, TMAX, path.T_liq, 0.8);
      addT('primary', `初晶 ${COMPONENTS[path.primary]} 析出`, path.T_liq, path.Te, 2.8);
      addInv(`二元共晶 L → ${COMPONENTS[path.i]}+${COMPONENTS[path.j]}`, path.Te, 1.5);
      addT('solid', '固相冷却', path.Te, TMIN, 0.8);
    } else {
      addT('liquid', '液相冷却', TMAX, path.T_liq, 0.8);
      addT('primary', `初晶 ${COMPONENTS[path.vertex]} 析出`, path.T_liq, path.T_hit, 2.8);
      addT('secondary', `二元共晶 ${COMPONENTS[path.vertex]}+${COMPONENTS[path.second]} 析出`, path.T_hit, TE, 2.4);
      addInv(`三元共晶 L → A+B+C`, TE, 1.5);
      addT('solid', '固相冷却', TE, TMIN, 0.8);
    }
    // Compute start/end times and a small epsilon for zero-range stages.
    let t = 0;
    for (const s of stages) {
      s.start = t; s.dur = Math.max(0, s.dur); t += s.dur; s.end = t;
    }
    return stages;
  }

  function evaluateTimeline(path, time) {
    const total = path.totalDuration || 0;
    const t = clamp(time, 0, total);
    let stage = path.stages[path.stages.length - 1];
    for (const s of path.stages) {
      if (t <= s.end + 1e-9) { stage = s; break; }
    }
    const u = stage.dur > 1e-9 ? clamp((t - stage.start) / stage.dur, 0, 1) : 1;
    let T, state;
    if (stage.kind === 'invariant') {
      T = stage.T;
      state = stateInvariant(path, u);
    } else {
      T = lerp(stage.T0, stage.T1, u);
      if (stage.phase === 'liquid') state = stateLiquid(path, T);
      else if (stage.phase === 'primary') state = statePrimary(path, T);
      else if (stage.phase === 'secondary') state = stateSecondary(path, T);
      else state = stateSolid(path, T);
    }
    return { T, stage, u, state, time: t, total };
  }

  function equilibriumAtTemperature(path, T) {
    T = clamp(T, TMIN, TMAX);
    if (path.type === 'pure') {
      return T > path.TM + 1e-9 ? stateLiquid(path, T) : stateSolid(path, T);
    }
    if (path.type === 'binary') {
      if (T <= path.Te + 1e-9) return stateSolid(path, T);
      if (T >= path.T_liq - 1e-9) return stateLiquid(path, T);
      return statePrimary(path, T);
    }
    // At and below the ternary eutectic temperature the manual section view
    // shows the fully solid state; the invariant reaction itself is shown by
    // the cooling animation's hold at T_E.
    if (T <= TE + 1e-9) return stateSolid(path, T);
    if (T >= path.T_liq - 1e-9) return stateLiquid(path, T);
    if (T > path.T_hit + 1e-9) return statePrimary(path, T);
    return stateSecondary(path, T);
  }

  // ----------------------------------------------------------- service helpers
  function primarySolidAt(path, T) {
    if (path.type === 'interior') return makeState(path, T, 'primary', 0, null, (() => { const s = [0, 0, 0]; s[path.vertex] = 1; return s; })(), VERTICES[path.vertex]);
    if (path.type === 'binary') return makeState(path, T, 'primary', 0, null, (() => { const s = [0, 0, 0]; s[path.primary] = 1; return s; })(), path.primaryVertex);
    return stateSolid(path, T);
  }

  function sampleByTemp(path, T0, T1, n, fn, baryKey) {
    const out = [];
    const steps = Math.max(1, n);
    for (let i = 0; i <= steps; i++) {
      const T = lerp(T0, T1, i / steps);
      const st = fn(path, T);
      const b = baryKey === 'avg' ? st.solidAvg : baryKey === 'liq' ? st.liquidBary : null;
      if (b) out.push({ T, bary: b.slice() });
    }
    return out;
  }
  function dedupeTrail(points, eps = 1e-7) {
    const out = [];
    for (const p of points) {
      if (!p || !p.bary) continue;
      const last = out[out.length - 1];
      if (!last) { out.push({ T: p.T, bary: p.bary.slice() }); continue; }
      if (Math.abs(last.T - p.T) < eps && dist(baryToXY(last.bary), baryToXY(p.bary)) < 1e-6) continue;
      out.push({ T: p.T, bary: p.bary.slice() });
    }
    return out;
  }

  function buildFullTrails(path) {
    const liquid = [], solid = [];
    if (path.type === 'pure') {
      liquid.push({ T: TMAX, bary: path.z }, { T: path.TM, bary: path.z });
      solid.push({ T: path.TM, bary: path.z }, { T: TMIN, bary: path.z });
      return { liquid: dedupeTrail(liquid), solid: dedupeTrail(solid) };
    }
    if (path.type === 'binary') {
      liquid.push({ T: TMAX, bary: path.z }, { T: path.T_liq, bary: path.z });
      const nP = Math.max(6, Math.ceil(26 * (path.T_liq - path.Te) / 250));
      liquid.push(...sampleByTemp(path, path.T_liq, path.Te, nP, statePrimary, 'liq'));
      const pre = preInvariantState(path);
      const sfTotal = pre.solidFracs[0] + pre.solidFracs[1] + pre.solidFracs[2];
      if (sfTotal > 1e-7) solid.push({ T: path.T_liq, bary: path.primaryVertex }, { T: path.Te, bary: path.primaryVertex });
      solid.push({ T: path.Te, bary: path.z }, { T: TMIN, bary: path.z });
      return { liquid: dedupeTrail(liquid), solid: dedupeTrail(solid) };
    }
    // interior
    liquid.push({ T: TMAX, bary: path.z }, { T: path.T_liq, bary: path.z });
    const nP = Math.max(6, Math.ceil(26 * (path.T_liq - path.T_hit) / 250));
    liquid.push(...sampleByTemp(path, path.T_liq, path.T_hit, nP, statePrimary, 'liq'));
    if (path.T_hit - TE > 1e-6) {
      const nS = Math.max(8, Math.ceil(34 * (path.T_hit - TE) / 350));
      liquid.push(...sampleByTemp(path, path.T_hit, TE, nS, stateSecondary, 'liq'));
    } else {
      liquid.push({ T: TE, bary: E_BARY });
    }
    const pre = preInvariantState(path);
    const preSolid = pre.solidFracs[0] + pre.solidFracs[1] + pre.solidFracs[2];
    if (preSolid > 1e-8) {
      solid.push({ T: path.T_liq, bary: VERTICES[path.vertex] }, { T: path.T_hit, bary: VERTICES[path.vertex] });
      if (path.T_hit - TE > 1e-6) {
        const nSS = Math.max(8, Math.ceil(34 * (path.T_hit - TE) / 350));
        const pts = sampleByTemp(path, path.T_hit, TE, nSS, stateSecondary, 'avg');
        const trimmed = pts.filter((p, i) => i === 0 || dist(baryToXY(p.bary), baryToXY(pts[i - 1].bary)) > 1e-7);
        solid.push(...trimmed);
      }
      solid.push({ T: TE, bary: path.z });
    } else {
      // z = E: no solid before the invariant reaction
      solid.push({ T: TE, bary: path.z });
    }
    solid.push({ T: TMIN, bary: path.z });
    return { liquid: dedupeTrail(liquid), solid: dedupeTrail(solid) };
  }

  function createCoolingPath(bary) {
    const z = normalizeBary(bary);
    const info = pathInfo(z);
    const path = Object.assign({}, info, { z });
    if (path.type === 'interior') {
      path.preInvariant = preInvariantState(path);
      path.preInvariant.phaseLabel = path.preInvariant.phaseLabel;
    }
    path.stages = makeTimelineStages(path);
    path.totalDuration = path.stages.reduce((s, x) => s + x.dur, 0);
    path.trails = buildFullTrails(path);
    return path;
  }

  // --------------------------------------------------------------- 2D section
  const SECTION = { W: 420, H: 364 };
  const CLASS_META = [
    { id: 'L', label: '液相 L', name: 'L', color: '#2b7fa5' },
    { id: 'A+L', label: 'A + L', name: 'A+L', color: '#b96951' },
    { id: 'B+L', label: 'B + L', name: 'B+L', color: '#b69945' },
    { id: 'C+L', label: 'C + L', name: 'C+L', color: '#5c9b8a' },
    { id: 'A+B+L', label: 'A + B + L', name: 'A+B+L', color: '#a25d77' },
    { id: 'A+C+L', label: 'A + C + L', name: 'A+C+L', color: '#7b6ca9' },
    { id: 'B+C+L', label: 'B + C + L', name: 'B+C+L', color: '#5f80a8' },
    { id: 'A+B+C', label: 'A + B + C（全固）', name: 'A+B+C', color: '#5b6474' },
  ];
  const PAIR_TO_CODE = { '0,1': 4, '0,2': 5, '1,2': 6 };
  function pairCode(a, b) {
    return PAIR_TO_CODE[Math.min(a, b) + ',' + Math.max(a, b)];
  }

  function createSectionGrid(W = SECTION.W, H = SECTION.H) {
    const n = W * H;
    const inside = new Uint8Array(n);
    const field = new Int8Array(n).fill(-1);
    const second = new Int8Array(n).fill(-1);
    const tLiq = new Float32Array(n);
    const tHit = new Float32Array(n);
    let count = 0;
    for (let j = 0; j < H; j++) {
      const y = (1 - (j + 0.5) / H) * SQRT3_2;
      for (let i = 0; i < W; i++) {
        const x = (i + 0.5) / W;
        const b = xyToBary(x, y);
        if (b[0] < 0 || b[1] < 0 || b[2] < 0) continue;
        // Near-edge samples are left transparent; the vector frame draws the
        // crisp triangle edge.  This avoids a false "solid" rim at high T.
        if (Math.min(b[0], b[1], b[2]) < EDGE_EPS) continue;
        const idx = j * W + i;
        inside[idx] = 1;
        count++;
        const fi = fieldInfo(b);
        field[idx] = fi.field; second[idx] = fi.second;
        tLiq[idx] = fi.T_liq; tHit[idx] = fi.T_hit;
      }
    }
    return { W, H, n, inside, field, second, tLiq, tHit, insideCount: count };
  }

  function sectionData(grid, T, includeLabels = true) {
    const { W, H, n, inside, field, second, tLiq, tHit } = grid;
    const codes = new Uint8Array(n);
    codes.fill(255);
    const counts = new Array(8).fill(0);
    const sumX = new Array(8).fill(0);
    const sumY = new Array(8).fill(0);
    const labels = [];
    for (let j = 0; j < H; j++) {
      for (let i = 0; i < W; i++) {
        const idx = j * W + i;
        if (!inside[idx]) continue;
        let code;
        if (T <= TE + 1e-9) code = 7;
        else if (field[idx] < 0) code = 7; // edge pixels only appear on the triangle border
        else if (T >= tLiq[idx]) code = 0;
        else if (T > tHit[idx]) code = 1 + field[idx];
        else code = pairCode(field[idx], second[idx]);
        codes[idx] = code;
        counts[code]++;
        sumX[code] += (i + 0.5) / W;
        sumY[code] += (j + 0.5) / H;
      }
    }
    if (includeLabels) {
      for (let c = 0; c < 8; c++) {
        // Tiny slivers remain visible in the legend but do not get an
        // in-plot label; this keeps the apex clean near the melting points.
        if (counts[c] < Math.max(260, grid.insideCount * 0.018)) continue;
        labels.push({ code: c, x: sumX[c] / counts[c], y: sumY[c] / counts[c], count: counts[c] });
      }
    }
    return { codes, counts, labels, T };
  }

  // phase-symbolic helper for UI text
  function phaseText(path, state) {
    if (!state) return '';
    return state.phaseLabel;
  }

  // class meta lookup
  function classMeta(code) { return CLASS_META[code]; }

  // ---------------------------------------------------------- random utilities
  function randomComposition(rng = Math.random) {
    let u = rng(), v = rng();
    if (u + v > 1) { u = 1 - u; v = 1 - v; }
    return [1 - u - v, u, v];
  }

  return {
    SQRT3_2, COMPONENTS, TMIN, TMAX, TM, TE, VERTICES, E_BARY, EDGE_EPS,
    VALLEYS, BINARIES, FIELD_DEFS, SECTION, CLASS_META,
    baryToXY, xyToBary, normalizeBary, clampToTriangle, baryLabel, mix3, clamp,
    valleyBary, valleyTemp, invertValleyTemp, arcInfo, fieldInfo, binaryInfo, pathInfo,
    stateLiquid, statePrimary, stateSecondary, stateInvariant, stateSolid, stateAtTemperature: equilibriumAtTemperature,
    preInvariantState, equilibriumAtTemperature, createCoolingPath, evaluateTimeline,
    buildFullTrails, makeState, solidString, solve3, detectField, randomComposition,
    createSectionGrid, sectionData, classMeta, CLASS_META, fieldIndex,
    buildActiveTrails: function (path, state) { return activeTrailsImpl(path, state); },
  };

  // ----------------------------------------------------- active trail builder
  // Kept as a function declaration below the public object to make the
  // geometry helpers above easier to read.  Function declarations are hoisted.
  function activeTrailsImpl(path, state) {
    const liquid = [], solid = [];
    const add = (arr, T, bary) => { if (bary) arr.push({ T, bary: bary.slice() }); };
    const kind = state.kind;
    if (path.type === 'pure') {
      if (kind === 'liquid') { add(liquid, TMAX, path.z); add(liquid, state.T, path.z); }
      else if (kind === 'invariant') {
        add(liquid, TMAX, path.z); add(liquid, path.TM, path.z);
        if (state.solidTotal > 1e-9) add(solid, path.TM, path.z);
      } else {
        add(liquid, TMAX, path.z); add(liquid, path.TM, path.z);
        add(solid, path.TM, path.z); add(solid, state.T, path.z);
      }
      return { liquid: dedupeTrail(liquid), solid: dedupeTrail(solid) };
    }
    if (path.type === 'binary') {
      if (kind === 'liquid') {
        add(liquid, TMAX, path.z); add(liquid, state.T, path.z);
        return { liquid: dedupeTrail(liquid), solid: [] };
      }
      add(liquid, TMAX, path.z); add(liquid, path.T_liq, path.z);
      if (kind === 'primary') {
        const n = Math.max(2, Math.ceil(24 * (path.T_liq - state.T) / 260));
        liquid.push(...sampleByTemp(path, path.T_liq, state.T, n, statePrimary, 'liq'));
        add(solid, path.T_liq, path.primaryVertex); add(solid, state.T, path.primaryVertex);
        return { liquid: dedupeTrail(liquid), solid: dedupeTrail(solid) };
      }
      const n = Math.max(8, Math.ceil(26 * (path.T_liq - path.Te) / 250));
      liquid.push(...sampleByTemp(path, path.T_liq, path.Te, n, statePrimary, 'liq'));
      if (kind === 'invariant') {
        const pre = preInvariantState(path);
        if (pre.solidTotal > 1e-8) {
          add(solid, path.T_liq, path.primaryVertex); add(solid, path.Te, path.primaryVertex);
        }
        if (state.solidAvg) add(solid, path.Te, state.solidAvg);
      } else {
        add(solid, path.T_liq, path.primaryVertex); add(solid, path.Te, path.primaryVertex);
        add(solid, path.Te, path.z); add(solid, state.T, path.z);
      }
      return { liquid: dedupeTrail(liquid), solid: dedupeTrail(solid) };
    }
    // interior
    if (kind === 'liquid') {
      add(liquid, TMAX, path.z); add(liquid, state.T, path.z);
      return { liquid: dedupeTrail(liquid), solid: [] };
    }
    add(liquid, TMAX, path.z); add(liquid, path.T_liq, path.z);
    if (kind === 'primary') {
      const n = Math.max(2, Math.ceil(24 * (path.T_liq - state.T) / 260));
      liquid.push(...sampleByTemp(path, path.T_liq, state.T, n, statePrimary, 'liq'));
      add(solid, path.T_liq, VERTICES[path.vertex]); add(solid, state.T, VERTICES[path.vertex]);
      return { liquid: dedupeTrail(liquid), solid: dedupeTrail(solid) };
    }
    // full primary liquid path
    const nP = Math.max(6, Math.ceil(24 * (path.T_liq - path.T_hit) / 260));
    liquid.push(...sampleByTemp(path, path.T_liq, path.T_hit, nP, statePrimary, 'liq'));
    if (kind === 'secondary') {
      if (path.T_hit - TE > 1e-6) {
        const n = Math.max(3, Math.ceil(24 * (path.T_hit - state.T) / 350));
        liquid.push(...sampleByTemp(path, path.T_hit, state.T, n, stateSecondary, 'liq'));
        const ns = Math.max(3, Math.ceil(24 * (path.T_hit - state.T) / 350));
        const spts = sampleByTemp(path, path.T_hit, state.T, ns, stateSecondary, 'avg');
        solid.push({ T: path.T_liq, bary: VERTICES[path.vertex] }, { T: path.T_hit, bary: VERTICES[path.vertex] });
        solid.push(...spts);
      } else {
        add(liquid, TE, E_BARY);
        add(solid, path.T_liq, VERTICES[path.vertex]); add(solid, TE, VERTICES[path.vertex]);
      }
      return { liquid: dedupeTrail(liquid), solid: dedupeTrail(solid) };
    }
    const pre = preInvariantState(path);
    // finish the liquid path to E
    if (path.T_hit - TE > 1e-6) {
      const n = Math.max(8, Math.ceil(34 * (path.T_hit - TE) / 350));
      liquid.push(...sampleByTemp(path, path.T_hit, TE, n, stateSecondary, 'liq'));
    } else {
      add(liquid, TE, E_BARY);
    }
    // solid pre-history
    if (pre.solidTotal > 1e-8) {
      add(solid, path.T_liq, VERTICES[path.vertex]); add(solid, path.T_hit, VERTICES[path.vertex]);
      if (path.T_hit - TE > 1e-6) {
        const n = Math.max(8, Math.ceil(34 * (path.T_hit - TE) / 350));
        solid.push(...sampleByTemp(path, path.T_hit, TE, n, stateSecondary, 'avg'));
      }
    }
    if (kind === 'invariant') {
      if (state.solidAvg) add(solid, TE, state.solidAvg);
    } else {
      // solid cooling: the invariant reaction is complete
      add(solid, TE, path.z); add(solid, state.T, path.z);
    }
    return { liquid: dedupeTrail(liquid), solid: dedupeTrail(solid) };
  }
});
