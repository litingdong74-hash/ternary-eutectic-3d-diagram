const assert = require('node:assert/strict');
const M = require('../src/model.js');

let checks = 0;
function ok(cond, msg) { assert.ok(cond, msg); checks++; }
function near(a, b, eps = 1e-7, msg = '') { assert.ok(Math.abs(a - b) <= eps, `${msg} expected ${b}, got ${a} (eps ${eps})`); checks++; return true; }
const sum = (a) => a.reduce((x, y) => x + y, 0);

// ---------------------------------------------------------------- geometry
for (const b of [[1, 0, 0], [0, 1, 0], [0, 0, 1], [0.2, 0.3, 0.5], [1 / 3, 1 / 3, 1 / 3]]) {
  const back = M.xyToBary(...M.baryToXY(b));
  for (let i = 0; i < 3; i++) near(back[i], b[i], 1e-12, 'bary round-trip');
  const n = M.normalizeBary(b);
  for (let i = 0; i < 3; i++) near(n[i], b[i], 1e-12, 'normalize');
}
ok(M.TM[0] > M.TM[1] && M.TM[2] > M.TM[0], 'reference hierarchy of melting points');
ok(M.VALLEYS.AB.Te > M.TE && M.VALLEYS.BC.Te > M.TE && M.VALLEYS.AC.Te > M.TE, 'ternary eutectic lowest');
ok(M.VALLEYS.AC.Te > M.VALLEYS.BC.Te && M.VALLEYS.BC.Te > M.VALLEYS.AB.Te, 'binary eutectic hierarchy');

// ------------------------------------------------------------ pure / binary
for (const comp of [0, 1, 2]) {
  const z = [0, 0, 0]; z[comp] = 1;
  const p = M.createCoolingPath(z);
  ok(p.type === 'pure', 'pure vertex is detected');
  near(p.TM, M.TM[comp]);
  const hot = M.equilibriumAtTemperature(p, M.TM[comp] + 20);
  ok(hot.kind === 'liquid' && near(hot.liquidFrac, 1), 'pure liquid above melting point');
  const cold = M.equilibriumAtTemperature(p, 25);
  ok(cold.kind === 'solid' && near(cold.liquidFrac, 0), 'pure solid at room temperature');
  for (let i = 0; i < 3; i++) near(cold.solidFracs[i], z[i], 1e-12, 'pure final composition');
}

for (const [i, j, Te] of [[0, 1, 700], [1, 2, 780], [0, 2, 850]]) {
  const z = [0, 0, 0];
  z[i] = 0.63; z[j] = 0.37;
  const p = M.createCoolingPath(z);
  ok(p.type === 'binary', 'binary edge is detected');
  near(p.Te, Te);
  near(p.T_liq, p.T_liq, 0, 'binary liquidus defined');
  const hot = M.equilibriumAtTemperature(p, 1240);
  ok(hot.kind === 'liquid' && near(hot.liquidFrac, 1), 'binary fully liquid at 1240');
  const cold = M.equilibriumAtTemperature(p, 26);
  ok(cold.kind === 'solid' && near(cold.liquidFrac, 0), 'binary fully solid at 26');
  for (let k = 0; k < 3; k++) near(cold.solidFracs[k], z[k], 1e-12, 'binary final composition');
  const liq = M.equilibriumAtTemperature(p, 600);
  ok(liq.kind === 'solid', 'binary edge is solid below its own eutectic even above ternary T_E');
}

// -------------------------------------------------------- random interior paths
function rng(seed) {
  let s = seed >>> 0;
  return () => {
    s = (1664525 * s + 1013904223) >>> 0;
    return s / 4294967296;
  };
}
const rand = rng(20260317);
const samples = [];
for (let k = 0; k < 120; k++) {
  const z = M.randomComposition(rand);
  const p = M.createCoolingPath(z);
  ok(p.type === 'interior', 'random interior sample');
  ok(p.T_liq >= p.T_hit - 1e-8 && p.T_hit >= M.TE - 1e-8 && p.T_liq <= M.TM[p.vertex] + 1e-8,
    'liquidus ordering for random composition');
  ok(p.stages.length >= 3, 'timeline has liquid, invariant, solid stages');
  ok(p.totalDuration > 2 && p.stages.every((s) => s.end >= s.start), 'timeline is valid');
  samples.push({ z, p });

  for (const T of [1245, 1000, 800, 700, 640, 610, M.TE + 0.25, M.TE, 599, 300, 25]) {
    const s = M.equilibriumAtTemperature(p, T);
    near(s.liquidFrac + s.solidTotal, 1, 2e-6, `lever sum at T=${T}`);
    ok(s.liquidFrac >= -1e-9 && s.solidFracs.every((v) => v >= -1e-9), 'non-negative fractions');
    if (s.kind === 'liquid') near(s.liquidFrac, 1, 1e-9, 'liquid-only state');
    if (s.kind === 'solid') {
      near(s.liquidFrac, 0, 1e-9, 'solid-only liquid fraction');
      for (let i = 0; i < 3; i++) near(s.solidFracs[i], z[i], 1e-9, 'final solid composition');
    }
    if (s.liquidBary) near(sum(s.liquidBary), 1, 1e-8, 'liquid barycentric sum');
    if (s.solidAvg) near(sum(s.solidAvg), 1, 1e-8, 'solid average sum');
  }

  // timeline samples: all states must remain normalised and end at room T
  for (let k = 0; k <= 12; k++) {
    const ev = M.evaluateTimeline(p, (p.totalDuration * k) / 12);
    near(ev.state.liquidFrac + ev.state.solidTotal, 1, 2e-6, 'timeline lever sum');
    ok(Number.isFinite(ev.T) && ev.T >= 24.999 && ev.T <= M.TMAX + 1e-6, 'timeline T in range');
  }
  const end = M.evaluateTimeline(p, p.totalDuration);
  near(end.T, M.TMIN, 1e-6, 'timeline ends at room temperature');
  ok(end.state.kind === 'solid' && near(end.state.liquidFrac, 0, 1e-9), 'timeline ends fully solid');
}

// ---------------------------------------------------------------- invariants
for (const { z, p } of samples.slice(0, 30)) {
  const pre = M.preInvariantState(p);
  const l0 = pre.liquidFrac;
  // The component absent from the pre-eutectic solids is carried entirely by
  // the liquid, so its overall fraction fixes the residual liquid at E.
  const absent = 3 - p.vertex - p.second;
  near(l0, Math.max(0, z[absent] / M.E_BARY[absent]), 1e-6, 'residual liquid at E');
  const s0 = M.stateInvariant(p, 0);
  near(s0.liquidFrac, l0, 2e-6, 'invariant starts at pre reaction');
  const sm = M.stateInvariant(p, 0.5);
  near(sm.liquidFrac, l0 * 0.5, 2e-6, 'invariant liquid decreases linearly');
  const s1 = M.stateInvariant(p, 1);
  near(s1.liquidFrac, 0, 1e-9, 'invariant consumes all liquid');
  for (let i = 0; i < 3; i++) near(s1.solidFracs[i], z[i], 1e-7, 'invariant final solid');
}

// Eutectic composition itself: no finite primary/secondary temperature range.
const ePath = M.createCoolingPath([1 / 3, 1 / 3, 1 / 3]);
near(ePath.T_liq, M.TE, 1e-9);
near(ePath.T_hit, M.TE, 1e-9);
ok(!ePath.stages.some((s) => s.phase === 'primary' || s.phase === 'secondary'), 'E path has no primary/secondary stage');
const ePre = M.preInvariantState(ePath);
near(ePre.liquidFrac, 1, 1e-9, 'E is entirely liquid just before the invariant hold');

// ------------------------------------------------------------ field geometry
// Each primary field must be star-shaped from its own vertex: every ray from
// the vertex through an interior point must meet the field boundary at t>=1.
for (let k = 0; k < 400; k++) {
  const z = M.randomComposition(rand);
  if (z.some((v) => v < 0.02)) continue;
  const p = M.createCoolingPath(z);
  ok(p.T_liq >= p.T_hit - 1e-7, 'ray boundary ordering');
  ok(p.r_z > 0 && p.r_z <= 1 + 1e-9, 'radial coordinate');
  if (p.hit) {
    ok(p.hit.t >= 1 - 1e-6, 'boundary hit beyond the point');
    ok(p.hit.temp >= M.TE - 1e-8 && p.hit.temp <= M.VALLEYS[p.hit.valleyKey].Te + 1e-8, 'valley temperature range');
  }
}
// The vertex -> E rays pick the right primary field.
for (let fi = 0; fi < 3; fi++) {
  const v = [0, 0, 0]; v[fi] = 1;
  for (const t of [0.2, 0.5, 0.8, 0.95]) {
    const z = M.mix3(v, M.E_BARY, t);
    const p = M.createCoolingPath(z);
    ok(p.field === fi, 'vertex-E ray stays in its primary field');
    near(p.T_hit, M.TE, 1e-9, 'vertex-E ray reaches E');
    near(p.T_liq, M.TM[fi] * (1 - t) + M.TE * t, 1e-7, 'linear liquidus along vertex-E ray');
  }
}

// --------------------------------------------------------------- 2D section
const grid = M.createSectionGrid(280, 243);
ok(grid.insideCount > 20000, 'section grid populated');
for (const T of [1250, 25, M.TE - 0.1, M.TE + 0.1, 650, 700, 760, 900, 1100]) {
  const d = M.sectionData(grid, T);
  near(sum(d.counts), grid.insideCount, 0, 'section counts cover the triangle interior');
  ok(d.codes.every((c) => c === 255 || (c >= 0 && c < 8)), 'section codes valid');
  if (T >= 1250) ok(d.counts[0] === grid.insideCount, 'all liquid above all melting points');
  if (T <= 25) ok(d.counts[7] === grid.insideCount, 'all solid at room temperature');
  if (T <= M.TE) ok(d.counts[7] === grid.insideCount, 'all solid at and below T_E');
}
const at650 = M.sectionData(grid, 650);
ok(at650.counts[4] > 0 && at650.counts[5] > 0 && at650.counts[6] > 0, 'three 3-phase fields exist below all binary eutectics');
const at760 = M.sectionData(grid, 760);
ok(at760.counts[4] === 0, 'A+B+L triangle closes above T_AB');
ok(at760.counts[5] > 0 && at760.counts[6] > 0, 'A+C+L and B+C+L remain between T_BC and T_AC');
const at900 = M.sectionData(grid, 900);
ok(at900.counts[4] === 0 && at900.counts[5] === 0 && at900.counts[6] === 0, 'all 3-phase fields close above T_AC');

// ----------------------------------------------------------- path edge cases
for (const comp of [0, 1, 2]) {
  const z = [0, 0, 0]; z[comp] = 1;
  const p = M.createCoolingPath(z);
  const st = M.evaluateTimeline(p, p.totalDuration);
  ok(st.state.kind === 'solid', 'pure timeline ends solid');
  near(st.T, M.TMIN, 1e-6, 'pure timeline ends at room T');
}
for (const comp of [[0.3, 0.3, 0.4], [0.2, 0.5, 0.3], [0.6, 0.2, 0.2], [0.1, 0.45, 0.45]]) {
  const z = M.normalizeBary(comp);
  const p = M.createCoolingPath(z);
  const ev = M.evaluateTimeline(p, p.totalDuration);
  ok(ev.state.kind === 'solid', 'timeline ends solid');
  for (let i = 0; i < 3; i++) near(ev.state.solidFracs[i], z[i], 1e-7, 'final solid fractions equal overall composition');
}

console.log(`model tests passed — ${checks} assertions`);
