/* global PhaseModel */
(function () {
  'use strict';

  const M = window.PhaseModel;
  const SQRT3_2 = M.SQRT3_2;
  const C = M.COMPONENTS;
  const $ = (id) => document.getElementById(id);
  const clamp = M.clamp;
  const lerp = (a, b, t) => a + (b - a) * t;

  const Z_MAX = 0.86;
  const tempToZ = (T) => (clamp(T, 0, M.TMAX) / M.TMAX) * Z_MAX;
  const BASE_CENTER = [0.5, SQRT3_2 / 3];
  const TARGET = { x: 0.5, y: SQRT3_2 / 3, z: 0.34 };
  const DEFAULT_CAMERA = { yaw: -0.85, elev: 0.5, zoom: 1.0 };

  const L_COLOR = '#61dbea';
  const S_COLOR = '#ffc06a';
  const C0_COLOR = '#fff8ea';
  const PLANE_COLOR = '#7fe8f6';
  const SECTION_PALETTE = [
    [156, 194, 214], // L
    [224, 163, 137], // A+L
    [228, 205, 150], // B+L
    [166, 205, 190], // C+L
    [212, 157, 179], // A+B+L
    [188, 173, 218], // A+C+L
    [155, 181, 214], // B+C+L
    [180, 176, 166], // solid
  ];
  const SECTION_NAMES = ['液相 L', 'A + L', 'B + L', 'C + L', 'A + B + L', 'A + C + L', 'B + C + L', 'A + B + C'];
  const COMPONENT_COLORS = ['#ff8b6b', '#e8c15c', '#6fe0c6'];
  const FONT_UI = '"Segoe UI","Microsoft YaHei UI","PingFang SC",sans-serif';
  const FONT_TITLE = '"Noto Serif SC","Songti SC","STSong","SimSun",serif';
  const FONT_NUM = '"Bahnschrift","DIN Alternate","Segoe UI",sans-serif';

  const THERMAL_STOPS = [
    [600, [74, 58, 140]],
    [700, [138, 59, 152]],
    [800, [194, 75, 132]],
    [900, [238, 101, 112]],
    [1000, [248, 143, 82]],
    [1100, [251, 183, 76]],
    [1200, [255, 224, 154]],
  ];

  // ------------------------------------------------------------- color utils
  function lerpRgb(a, b, t) {
    return [
      Math.round(lerp(a[0], b[0], t)),
      Math.round(lerp(a[1], b[1], t)),
      Math.round(lerp(a[2], b[2], t)),
    ];
  }
  function thermalRgb(T) {
    if (T <= THERMAL_STOPS[0][0]) return THERMAL_STOPS[0][1];
    const last = THERMAL_STOPS[THERMAL_STOPS.length - 1];
    if (T >= last[0]) return last[1];
    for (let i = 0; i < THERMAL_STOPS.length - 1; i++) {
      const a = THERMAL_STOPS[i], b = THERMAL_STOPS[i + 1];
      if (T <= b[0]) return lerpRgb(a[1], b[1], (T - a[0]) / (b[0] - a[0]));
    }
    return last[1];
  }
  function cssRgb(rgb, a) {
    return a === undefined ? `rgb(${rgb[0]},${rgb[1]},${rgb[2]})` : `rgba(${rgb[0]},${rgb[1]},${rgb[2]},${a})`;
  }
  function shadeRgb(rgb, factor) {
    return [
      Math.round(clamp(rgb[0] * factor, 0, 255)),
      Math.round(clamp(rgb[1] * factor, 0, 255)),
      Math.round(clamp(rgb[2] * factor, 0, 255)),
    ];
  }
  function hexToRgb(hex) {
    const h = hex.replace('#', '');
    const v = h.length === 3 ? h.split('').map((x) => x + x).join('') : h;
    return [parseInt(v.slice(0, 2), 16), parseInt(v.slice(2, 4), 16), parseInt(v.slice(4, 6), 16)];
  }

  // ------------------------------------------------------------------ DOM
  const scene = $('scene');
  const ctx = scene.getContext('2d');
  const stageEl = $('stage');
  const sectionCanvas = $('sectionCanvas');
  const sctx = sectionCanvas.getContext('2d');
  const tempSlider = $('tempSlider');
  const tempValue = $('tempValue');
  const insetTemp = $('insetTemp');
  const playBtn = $('playBtn');
  const playIcon = $('playIcon');
  const playLabel = $('playLabel');
  const stageTitle = $('stageTitle');
  const phaseChips = Array.from(document.querySelectorAll('.phase-chip'));
  const liquidPointText = $('liquidPointText');
  const solidPointText = $('solidPointText');
  const liquidPct = $('liquidPct');
  const solidPct = $('solidPct');
  const liquidFill = $('liquidFill');
  const thresholds = $('thresholds');
  const insetPanel = $('insetPanel');
  const insetLegend = $('insetLegend');
  const insetHint = $('insetHint');
  const insetHintText = $('insetHintText');
  const toggleInsetBtn = $('toggleInsetBtn');
  const tempClassChip = $('tempClassChip');
  const tempPresetButtons = Array.from(document.querySelectorAll('#tempPresets button'));
  const compSliders = [0, 1, 2].map((i) => $('comp' + C[i]));
  const compValues = [0, 1, 2].map((i) => $('comp' + C[i] + 'Val'));
  const compPresetButtons = Array.from(document.querySelectorAll('#compPresets button'));
  const layerButtons = Array.from(document.querySelectorAll('.layer-chip'));

  // ------------------------------------------------------------------ state
  const ui = {
    T: 760,
    comp: M.normalizeBary([0.55, 0.15, 0.30]),
    path: null,
    state: null,
    anim: { active: false, playing: false, time: 0 },
    timelineEval: null,
    cam: Object.assign({}, DEFAULT_CAMERA),
    cameraAnim: null,
    layers: { surface: true, plane: true, projection: true, valleys: true, trails: true, cut: false },
    insetOpen: window.innerWidth > 760,
    needsRender: true,
    legendSig: '',
    thresholdsHTML: '',
    lastSectionPaint: 0,
    draggingCanvas: false,
    dragPointer: null,
    dragMoved: 0,
    dragStart: null,
    pointers: new Map(),
    pinch: null,
    sectionDrag: null,
  };

  const view = {
    w: 1, h: 1, dpr: 1, cx: 0, cy: 0, baseScale: 1, scale: 1,
  };

  let sectionGrid = null;
  const secView = { w: 0, h: 0, dpr: 1 };
  let secLayout = null;
  const secBg = document.createElement('canvas');
  const secBgCtx = secBg.getContext('2d');
  let secImgData = null;
  let secBgState = { key: null, labels: [], counts: null, T: null, data: null };

  // ---------------------------------------------------------- surface mesh
  let surfaceTriangles = null;
  let cutCache = { key: null, main: [], ghost: [] };

  function pointAt(fi, r, p) {
    const V = M.VERTICES[fi];
    const ai = M.arcInfo(fi, p);
    const bary = M.mix3(V, ai.bary, r);
    const T = M.TM[fi] * (1 - r) + ai.temp * r;
    return { bary, T, x: M.baryToXY(bary)[0], y: M.baryToXY(bary)[1], z: tempToZ(T) };
  }

  function buildSurface() {
    const tris = [];
    const NR = 10, NP = 56;
    for (let fi = 0; fi < 3; fi++) {
      for (let k = 1; k <= NR; k++) {
        const r0 = (k - 1) / NR, r1 = k / NR;
        for (let i = 0; i < NP; i++) {
          const p0 = i / NP, p1 = (i + 1) / NP;
          const a = pointAt(fi, r0, p0);
          const b = pointAt(fi, r0, p1);
          const c = pointAt(fi, r1, p1);
          const d = pointAt(fi, r1, p0);
          // (a,b,c) collapses to a point at the very first ring; keep (a,c,d).
          if (k > 1) tris.push(makeSurfaceTriangle(a, b, c, fi, k, i));
          tris.push(makeSurfaceTriangle(a, c, d, fi, k, i));
        }
      }
    }
    surfaceTriangles = tris;
  }

  function makeSurfaceTriangle(a, b, c, fi, k, i) {
    const T = (a.T + b.T + c.T) / 3;
    // light 3-D shading from the local up-facing normal
    const ux = b.x - a.x, uy = b.y - a.y, uz = b.z - a.z;
    const vx = c.x - a.x, vy = c.y - a.y, vz = c.z - a.z;
    const nx = uy * vz - uz * vy;
    const ny = uz * vx - ux * vz;
    const nz = ux * vy - uy * vx;
    const nl = Math.hypot(nx, ny, nz) || 1;
    const upFace = Math.abs(nz / nl);
    const shade = 0.84 + 0.16 * upFace;
    const base = shadeRgb(thermalRgb(T), shade);
    return { a, b, c, fi, k, i, T, color: cssRgb(base), colorRgb: base };
  }

  function clipTriByTemp(tri, Tcut, keepAbove) {
    const pts = [tri.a, tri.b, tri.c];
    const out = [];
    const inside = (p) => keepAbove ? p.T >= Tcut - 1e-9 : p.T <= Tcut + 1e-9;
    for (let i = 0; i < 3; i++) {
      const p = pts[i], q = pts[(i + 1) % 3];
      const pin = inside(p), qin = inside(q);
      if (pin) out.push(p);
      if (pin !== qin) {
        const t = (Tcut - p.T) / (q.T - p.T);
        const T = Tcut;
        const bary = M.mix3(p.bary, q.bary, t);
        out.push({
          T, bary,
          x: p.x + (q.x - p.x) * t,
          y: p.y + (q.y - p.y) * t,
          z: tempToZ(T),
        });
      }
    }
    return out;
  }

  function clippedTriangles(tris, keepAbove, Tcut, shade) {
    const out = [];
    for (const tri of tris) {
      const poly = clipTriByTemp(tri, Tcut, keepAbove);
      if (poly.length < 3) continue;
      for (let i = 1; i < poly.length - 1; i++) {
        const a = poly[0], b = poly[i], c = poly[i + 1];
        const Tavg = (a.T + b.T + c.T) / 3;
        out.push({ a, b, c, T: Tavg, color: cssRgb(shadeRgb(thermalRgb(Tavg), shade)) });
      }
    }
    return out;
  }

  function getSurfaceData() {
    if (!ui.layers.cut) return { main: surfaceTriangles, ghost: [] };
    const key = Math.round(ui.T * 20) / 20;
    if (cutCache.key === key) return cutCache;
    const main = clippedTriangles(surfaceTriangles, true, ui.T, 0.94);
    const ghost = clippedTriangles(surfaceTriangles, false, ui.T, 0.9);
    cutCache = { key, main, ghost };
    return cutCache;
  }

  // -------------------------------------------------------------- projection
  function projectRaw(x, y, z) {
    const cam = ui.cam;
    const cy = Math.cos(cam.yaw), sy = Math.sin(cam.yaw);
    const ce = Math.cos(cam.elev), se = Math.sin(cam.elev);
    const dx = x - TARGET.x, dy = y - TARGET.y, dz = z - TARGET.z;
    const xr = dx * cy - dy * sy;
    const depthH = dx * sy + dy * cy;
    const up = -depthH * se + dz * ce;
    return {
      x: view.cx + xr * view.scale,
      y: view.cy - up * view.scale,
      depth: depthH * ce + dz * se,
    };
  }
  function projectBary(bary, T) {
    const xy = M.baryToXY(bary);
    return projectRaw(xy[0], xy[1], tempToZ(T));
  }
  function projectBase(bary) {
    const xy = M.baryToXY(bary);
    return projectRaw(xy[0], xy[1], 0);
  }
  function invertBasePick(sx, sy) {
    const cam = ui.cam;
    const cy = Math.cos(cam.yaw), syaw = Math.sin(cam.yaw);
    const ce = Math.cos(cam.elev), se = Math.sin(cam.elev);
    if (se < 0.08) return null;
    const xr = (sx - view.cx) / view.scale;
    const up = -(sy - view.cy) / view.scale;
    const dz = -TARGET.z;
    const depthH = (dz * ce - up) / se;
    const dx = xr * cy + depthH * syaw;
    const dy = -xr * syaw + depthH * cy;
    const x = dx + TARGET.x, y = dy + TARGET.y;
    const bary = M.xyToBary(x, y);
    if (bary[0] < -0.015 || bary[1] < -0.015 || bary[2] < -0.015) return null;
    return M.clampToTriangle(bary);
  }

  // --------------------------------------------------------------- contours
  function computeContours(T) {
    if (T < M.TE - 1e-9) return [];
    const out = [];
    for (let fi = 0; fi < 3; fi++) {
      const tm = M.TM[fi];
      if (T > tm + 1e-9) continue;
      const N = 180;
      let seg = [];
      for (let k = 0; k <= N; k++) {
        const p = k / N;
        const ai = M.arcInfo(fi, p);
        if (ai.temp <= T + 1e-9) {
          const den = tm - ai.temp;
          const r = den > 1e-9 ? (tm - T) / den : 1;
          if (r >= -1e-9 && r <= 1 + 1e-9) {
            const rr = clamp(r, 0, 1);
            seg.push({ bary: M.mix3(M.VERTICES[fi], ai.bary, rr), T, r: rr, p });
          }
        } else if (seg.length) {
          if (seg.length > 1) out.push({ fi, pts: seg });
          seg = [];
        }
      }
      if (seg.length > 1) out.push({ fi, pts: seg });
    }
    return out;
  }

  // --------------------------------------------------------- canvas helpers
  function roundRectPath(c, x, y, w, h, r) {
    const rr = Math.min(r, w / 2, h / 2);
    c.beginPath();
    c.moveTo(x + rr, y);
    c.lineTo(x + w - rr, y);
    c.quadraticCurveTo(x + w, y, x + w, y + rr);
    c.lineTo(x + w, y + h - rr);
    c.quadraticCurveTo(x + w, y + h, x + w - rr, y + h);
    c.lineTo(x + rr, y + h);
    c.quadraticCurveTo(x, y + h, x, y + h - rr);
    c.lineTo(x, y + rr);
    c.quadraticCurveTo(x, y, x + rr, y);
    c.closePath();
  }

  function drawChip(c, text, x, y, opts) {
    opts = opts || {};
    const h = opts.h || 20;
    const fs = opts.fontSize || 11;
    const weight = opts.weight || 600;
    const padX = opts.padX === undefined ? 7 : opts.padX;
    c.font = `${weight} ${fs}px ${opts.font || FONT_UI}`;
    const tw = c.measureText(text).width;
    const dotW = opts.dot ? 9 : 0;
    const w = opts.w || tw + padX * 2 + dotW;
    let bx = x;
    if (opts.align === 'center') bx -= w / 2;
    else if (opts.align === 'right') bx -= w;
    let by = y;
    if (opts.bounds) {
      bx = clamp(bx, 3, opts.bounds.w - w - 3);
      by = clamp(by, 3, opts.bounds.h - h - 3);
    }
    c.save();
    roundRectPath(c, bx, by, w, h, opts.r === undefined ? 6 : opts.r);
    c.fillStyle = opts.bg || 'rgba(5,14,24,.82)';
    c.fill();
    if (opts.border) {
      c.strokeStyle = opts.border;
      c.lineWidth = opts.borderW || 1;
      c.stroke();
    }
    if (opts.dot) {
      c.beginPath();
      c.arc(bx + padX + 3, by + h / 2, opts.dotSize || 2.8, 0, Math.PI * 2);
      c.fillStyle = opts.dot;
      c.fill();
    }
    c.globalAlpha = opts.alpha === undefined ? 1 : opts.alpha;
    c.fillStyle = opts.color || '#eaf2f8';
    c.textAlign = 'left';
    c.textBaseline = 'middle';
    c.fillText(text, bx + padX + dotW, by + h / 2 + 0.5);
    c.restore();
    return { x: bx, y: by, w, h };
  }

  function drawHaloText(c, text, x, y, opts) {
    opts = opts || {};
    c.save();
    c.font = opts.font || `600 11px ${FONT_UI}`;
    c.textAlign = opts.align || 'center';
    c.textBaseline = opts.baseline || 'middle';
    c.lineJoin = 'round';
    c.strokeStyle = opts.halo || 'rgba(4,12,20,.8)';
    c.lineWidth = opts.haloWidth || 3;
    c.strokeText(text, x, y);
    c.fillStyle = opts.fill || '#e9f1f8';
    c.fillText(text, x, y);
    c.restore();
  }

  function isect(a, b) {
    return { x: a.x + (b.x - a.x) * 0.5, y: a.y + (b.y - a.y) * 0.5 };
  }

  function drawPolyline(c, pts, opts) {
    if (!pts || pts.length < 2) return;
    c.save();
    c.lineJoin = 'round';
    c.lineCap = 'round';
    if (opts.dash) c.setLineDash(opts.dash);
    if (opts.glow) {
      c.strokeStyle = opts.glow;
      c.lineWidth = (opts.width || 1.5) + (opts.glowWidth || 6);
      c.globalAlpha = 1;
      c.beginPath();
      c.moveTo(pts[0].x, pts[0].y);
      for (let i = 1; i < pts.length; i++) c.lineTo(pts[i].x, pts[i].y);
      c.stroke();
    }
    c.globalAlpha = opts.alpha === undefined ? 1 : opts.alpha;
    c.strokeStyle = opts.color;
    c.lineWidth = opts.width || 1.5;
    c.beginPath();
    c.moveTo(pts[0].x, pts[0].y);
    for (let i = 1; i < pts.length; i++) c.lineTo(pts[i].x, pts[i].y);
    c.stroke();
    c.restore();
  }

  function pathLength(pts) {
    let d = 0;
    for (let i = 1; i < pts.length; i++) d += Math.hypot(pts[i].x - pts[i - 1].x, pts[i].y - pts[i - 1].y);
    return d;
  }

  function pointAlong(pts, target) {
    let acc = 0;
    for (let i = 1; i < pts.length; i++) {
      const a = pts[i - 1], b = pts[i];
      const seg = Math.hypot(b.x - a.x, b.y - a.y);
      if (acc + seg >= target && seg > 1e-6) {
        const t = (target - acc) / seg;
        return { x: lerp(a.x, b.x, t), y: lerp(a.y, b.y, t), angle: Math.atan2(b.y - a.y, b.x - a.x) };
      }
      acc += seg;
    }
    return null;
  }

  function drawChevron(c, p, color, size) {
    c.save();
    c.strokeStyle = color;
    c.lineWidth = 1.8;
    c.lineCap = 'round';
    c.lineJoin = 'round';
    c.globalAlpha = 0.92;
    const a1 = p.angle + Math.PI - 0.55, a2 = p.angle + Math.PI + 0.55;
    c.beginPath();
    c.moveTo(p.x + Math.cos(a1) * size, p.y + Math.sin(a1) * size);
    c.lineTo(p.x, p.y);
    c.lineTo(p.x + Math.cos(a2) * size, p.y + Math.sin(a2) * size);
    c.stroke();
    c.restore();
  }

  function drawTrail(c, points, color, opts) {
    if (!points || points.length < 2) return;
    const pts = points.map((p) => projectBary(p.bary, p.T));
    drawPolyline(c, pts, {
      width: opts.width,
      color,
      alpha: opts.alpha,
      dash: opts.dash,
      glow: opts.glow,
      glowWidth: opts.glowWidth,
    });
    if (opts.arrows) {
      const len = pathLength(pts);
      if (len > 46) {
        for (const frac of [0.32, 0.68]) {
          const p = pointAlong(pts, len * frac);
          if (p) drawChevron(c, p, opts.arrowColor || color, opts.arrowSize || 5.2);
        }
      }
    }
  }

  function vertexLabelPosition(bary, T, distance) {
    const p = projectBary(bary, T);
    const center = projectBary(M.E_BARY, T);
    let dx = p.x - center.x, dy = p.y - center.y;
    const l = Math.hypot(dx, dy) || 1;
    return { x: p.x + (dx / l) * distance, y: p.y + (dy / l) * distance, p };
  }

  // ------------------------------------------------------------- scene draw
  function drawBase(c, contours) {
    const base = M.VERTICES.map((b) => projectBase(b));
    // ground plane
    c.save();
    c.beginPath();
    c.moveTo(base[0].x, base[0].y);
    c.lineTo(base[1].x, base[1].y);
    c.lineTo(base[2].x, base[2].y);
    c.closePath();
    const g = c.createLinearGradient(base[0].x, base[0].y, base[2].x, base[2].y);
    g.addColorStop(0, 'rgba(16,36,56,.68)');
    g.addColorStop(1, 'rgba(5,16,28,.58)');
    c.fillStyle = g;
    c.fill();
    c.strokeStyle = 'rgba(174,209,234,.23)';
    c.lineWidth = 1.2;
    c.stroke();
    c.restore();

    // barycentric grid
    c.save();
    c.strokeStyle = 'rgba(176,211,235,.075)';
    c.lineWidth = 1;
    for (let i = 0; i < 3; i++) {
      for (let q = 0.2; q <= 0.8001; q += 0.2) {
        const j = (i + 1) % 3, k = (i + 2) % 3;
        const p1 = [0, 0, 0], p2 = [0, 0, 0];
        p1[i] = q; p1[j] = 1 - q;
        p2[i] = q; p2[k] = 1 - q;
        const A = projectBase(p1), B = projectBase(p2);
        c.beginPath(); c.moveTo(A.x, A.y); c.lineTo(B.x, B.y); c.stroke();
      }
    }
    c.restore();

    // contour projections onto the base
    if (ui.layers.projection) {
      for (const contour of contours) {
        const pts = contour.pts.map((p) => projectBase(p.bary));
        drawPolyline(c, pts, { color: 'rgba(112,230,245,.74)', width: 1.35, glow: 'rgba(77,205,227,.15)', glowWidth: 3.5 });
      }
      // E and binary-e markers on the floor
      const e = projectBase(M.E_BARY);
      c.save();
      c.fillStyle = 'rgba(255,246,225,.9)';
      c.beginPath(); c.arc(e.x, e.y, 2.2, 0, Math.PI * 2); c.fill();
      c.restore();
    }

    if (ui.layers.projection) {
      for (const key of ['AB', 'BC', 'AC']) {
        const val = M.VALLEYS[key];
        // binary-eutectic marker: it lies on the base edge
        const v = val.samples[0];
        const p = projectBase(v.bary);
        c.save();
        c.fillStyle = 'rgba(248,243,232,.8)';
        c.beginPath(); c.arc(p.x, p.y, 2, 0, Math.PI * 2); c.fill();
        c.restore();
      }
    }
  }

  function drawSurface(c) {
    if (!ui.layers.surface) return;
    const data = getSurfaceData();
    const items = [];
    const pushSet = (tris, alpha) => {
      for (let i = 0; i < tris.length; i++) {
        const tri = tris[i];
        const pa = projectRaw(tri.a.x, tri.a.y, tri.a.z);
        const pb = projectRaw(tri.b.x, tri.b.y, tri.b.z);
        const pc = projectRaw(tri.c.x, tri.c.y, tri.c.z);
        items.push({
          pa, pb, pc, alpha,
          depth: (pa.depth + pb.depth + pc.depth) / 3,
          color: tri.color,
        });
      }
    };
    // In cut mode, the ghost of the removed lower surface is kept faint so
    // the full liquidus dome still reads while the cut itself stays clear.
    pushSet(data.ghost, 0.17);
    pushSet(data.main, 1);
    items.sort((a, b) => a.depth - b.depth);
    c.save();
    c.lineJoin = 'round';
    let lastAlpha = -1;
    for (let i = 0; i < items.length; i++) {
      const t = items[i];
      if (lastAlpha !== t.alpha) { c.globalAlpha = t.alpha; lastAlpha = t.alpha; }
      c.beginPath();
      c.moveTo(t.pa.x, t.pa.y);
      c.lineTo(t.pb.x, t.pb.y);
      c.lineTo(t.pc.x, t.pc.y);
      c.closePath();
      c.fillStyle = t.color;
      c.fill();
    }
    c.restore();
  }

  function drawPlane(c) {
    if (!ui.layers.plane) return;
    const center = M.E_BARY;
    const sc = 1.014;
    const corners = M.VERTICES.map((v) => projectBary(M.mix3(center, v, sc), ui.T));
    c.save();
    c.beginPath();
    c.moveTo(corners[0].x, corners[0].y);
    c.lineTo(corners[1].x, corners[1].y);
    c.lineTo(corners[2].x, corners[2].y);
    c.closePath();
    c.fillStyle = 'rgba(84,211,231,.052)';
    c.fill();
    c.strokeStyle = 'rgba(111,232,247,.44)';
    c.lineWidth = 1.05;
    c.stroke();
    // a faint double border makes the cut plane read as a glass plate
    c.strokeStyle = 'rgba(111,232,247,.12)';
    c.lineWidth = 3.5;
    c.stroke();
    c.restore();
  }

  function drawContours3D(c, contours) {
    if (!contours.length) return;
    for (const contour of contours) {
      const pts3 = contour.pts.map((p) => projectBary(p.bary, p.T));
      // soft dark underlay, cyan line, bright core
      c.save();
      c.lineJoin = 'round';
      c.lineCap = 'round';
      c.strokeStyle = 'rgba(3,12,20,.5)';
      c.lineWidth = 4.6;
      c.beginPath(); c.moveTo(pts3[0].x, pts3[0].y);
      for (let i = 1; i < pts3.length; i++) c.lineTo(pts3[i].x, pts3[i].y);
      c.stroke();
      c.strokeStyle = 'rgba(82,214,234,.75)';
      c.lineWidth = 2.15;
      c.beginPath(); c.moveTo(pts3[0].x, pts3[0].y);
      for (let i = 1; i < pts3.length; i++) c.lineTo(pts3[i].x, pts3[i].y);
      c.stroke();
      c.strokeStyle = 'rgba(218,251,255,.8)';
      c.lineWidth = 0.75;
      c.beginPath(); c.moveTo(pts3[0].x, pts3[0].y);
      for (let i = 1; i < pts3.length; i++) c.lineTo(pts3[i].x, pts3[i].y);
      c.stroke();
      c.restore();
    }
  }

  function drawDropLines(c, contours) {
    if (!ui.layers.projection || !(ui.layers.plane || ui.layers.cut)) return;
    c.save();
    c.setLineDash([2, 5]);
    c.lineWidth = 1;
    for (const contour of contours) {
      const n = contour.pts.length;
      const picks = [Math.floor(n * 0.2), Math.floor(n * 0.5), Math.floor(n * 0.8)];
      for (const k of picks) {
        const p = contour.pts[Math.min(n - 1, Math.max(0, k))];
        if (!p) continue;
        const top = projectBary(p.bary, p.T);
        const bot = projectBase(p.bary);
        c.strokeStyle = 'rgba(109,232,247,.2)';
        c.beginPath(); c.moveTo(top.x, top.y); c.lineTo(bot.x, bot.y); c.stroke();
        c.fillStyle = 'rgba(109,232,247,.48)';
        c.beginPath(); c.arc(bot.x, bot.y, 1.5, 0, Math.PI * 2); c.fill();
      }
    }
    c.restore();
  }

  function drawValleys(c) {
    if (!ui.layers.valleys) return;
    c.save();
    c.lineJoin = 'round';
    c.lineCap = 'round';
    for (const key of ['AB', 'BC', 'AC']) {
      const v = M.VALLEYS[key];
      const pts = v.samples.filter((_, i) => i % 2 === 0).map((p) => projectBary(p.bary, p.temp));
      // dark underlay + warm light line
      c.strokeStyle = 'rgba(4,12,20,.55)';
      c.lineWidth = 4.2;
      c.beginPath(); c.moveTo(pts[0].x, pts[0].y);
      for (let i = 1; i < pts.length; i++) c.lineTo(pts[i].x, pts[i].y);
      c.stroke();
      c.strokeStyle = 'rgba(255,244,221,.8)';
      c.lineWidth = 1.65;
      c.beginPath(); c.moveTo(pts[0].x, pts[0].y);
      for (let i = 1; i < pts.length; i++) c.lineTo(pts[i].x, pts[i].y);
      c.stroke();
    }
    c.restore();
  }

  function drawPoles(c) {
    c.save();
    c.setLineDash([3, 6]);
    for (let i = 0; i < 3; i++) {
      const p0 = projectBary(M.VERTICES[i], 0);
      const p1 = projectBary(M.VERTICES[i], M.TM[i]);
      c.strokeStyle = 'rgba(205,228,244,.16)';
      c.lineWidth = 1;
      c.beginPath(); c.moveTo(p0.x, p0.y); c.lineTo(p1.x, p1.y); c.stroke();
      // top node
      c.setLineDash([]);
      c.fillStyle = 'rgba(255,248,234,.8)';
      c.beginPath(); c.arc(p1.x, p1.y, 2.2, 0, Math.PI * 2); c.fill();
      c.setLineDash([3, 6]);
    }
    c.restore();
  }

  // -------------------------------------------------------- trajectories
  function drawCurrentDrop(c, bary, T, color) {
    if (!bary) return;
    const top = projectBary(bary, T);
    const bot = projectBase(bary);
    c.save();
    c.setLineDash([2, 5]);
    c.strokeStyle = color;
    c.globalAlpha = 0.26;
    c.lineWidth = 1;
    c.beginPath(); c.moveTo(top.x, top.y); c.lineTo(bot.x, bot.y); c.stroke();
    c.setLineDash([]);
    c.globalAlpha = 0.56;
    c.fillStyle = color;
    c.beginPath(); c.arc(bot.x, bot.y, 1.7, 0, Math.PI * 2); c.fill();
    c.restore();
  }

  function drawTrails(c, state, path) {
    if (!ui.layers.trails) return;
    // total-composition vertical line, drawn behind the active paths
    const baseC0 = projectBase(path.z);
    const topC0 = projectBary(path.z, state.T);
    c.save();
    c.setLineDash([2, 5]);
    c.strokeStyle = 'rgba(255,248,234,.24)';
    c.lineWidth = 1;
    c.beginPath(); c.moveTo(baseC0.x, baseC0.y); c.lineTo(topC0.x, topC0.y); c.stroke();
    c.restore();

    // faint complete trajectories (cyan = liquid, amber = average solid)
    drawTrail(c, path.trails.liquid, 'rgba(97,219,235,.5)', { width: 1.05, alpha: 0.85, dash: [2, 5] });
    drawTrail(c, path.trails.solid, 'rgba(255,192,106,.48)', { width: 1.05, alpha: 0.85, dash: [2, 5] });

    // active history up to the current temperature / invariant progress
    const active = M.buildActiveTrails(path, state);
    if (active.liquid.length > 1) {
      drawTrail(c, active.liquid, L_COLOR, {
        width: 2.35, alpha: 1, glow: 'rgba(70,205,231,.22)', glowWidth: 7, arrows: true, arrowColor: '#b9f7ff',
      });
    }
    if (active.solid.length > 1) {
      drawTrail(c, active.solid, S_COLOR, {
        width: 2.35, alpha: 1, glow: 'rgba(255,170,74,.2)', glowWidth: 7, arrows: true, arrowColor: '#ffe0ad',
      });
    }

    // lever-rule line between L and S
    if (state.liquidBary && state.solidAvg && state.liquidFrac > 1e-4 && state.solidTotal > 1e-4) {
      const a = projectBary(state.liquidBary, state.T);
      const b = projectBary(state.solidAvg, state.T);
      c.save();
      c.setLineDash([4, 4]);
      c.strokeStyle = 'rgba(255,247,234,.54)';
      c.lineWidth = 1;
      c.beginPath(); c.moveTo(a.x, a.y); c.lineTo(b.x, b.y); c.stroke();
      c.restore();
    }

    // base marker for the chosen overall composition
    c.save();
    const b = projectBase(path.z);
    c.translate(b.x, b.y);
    c.rotate(Math.PI / 4);
    c.strokeStyle = 'rgba(255,250,239,.82)';
    c.lineWidth = 1.3;
    c.strokeRect(-3.2, -3.2, 6.4, 6.4);
    c.restore();

    // vertical drops from the current phase points
    if (state.liquidBary) drawCurrentDrop(c, state.liquidBary, state.T, L_COLOR);
    if (state.solidAvg) drawCurrentDrop(c, state.solidAvg, state.T, S_COLOR);
  }

  // --------------------------------------------------------------- markers
  function drawLiquidMarker(c, l) {
    const x = l.x, y = l.y;
    c.save();
    const g = c.createRadialGradient(x, y, 0, x, y, 24);
    g.addColorStop(0, 'rgba(97,219,235,.32)');
    g.addColorStop(.5, 'rgba(97,219,235,.11)');
    g.addColorStop(1, 'rgba(97,219,235,0)');
    c.fillStyle = g;
    c.beginPath(); c.arc(x, y, 24, 0, Math.PI * 2); c.fill();
    c.beginPath(); c.arc(x, y, 6.2, 0, Math.PI * 2);
    c.fillStyle = L_COLOR;
    c.fill();
    c.strokeStyle = 'rgba(255,253,244,.95)';
    c.lineWidth = 1.5;
    c.stroke();
    c.beginPath(); c.arc(x - 1.5, y - 1.8, 1.5, 0, Math.PI * 2);
    c.fillStyle = 'rgba(255,255,255,.6)';
    c.fill();
    c.restore();
  }
  function drawSolidMarker(c, l) {
    const x = l.x, y = l.y;
    c.save();
    const g = c.createRadialGradient(x, y, 0, x, y, 24);
    g.addColorStop(0, 'rgba(255,192,106,.3)');
    g.addColorStop(.5, 'rgba(255,192,106,.1)');
    g.addColorStop(1, 'rgba(255,192,106,0)');
    c.fillStyle = g;
    c.beginPath(); c.arc(x, y, 24, 0, Math.PI * 2); c.fill();
    c.translate(x, y);
    c.rotate(Math.PI / 4);
    roundRectPath(c, -5.1, -5.1, 10.2, 10.2, 1.4);
    c.fillStyle = S_COLOR;
    c.fill();
    c.strokeStyle = 'rgba(255,253,244,.96)';
    c.lineWidth = 1.4;
    c.stroke();
    c.restore();
  }
  function drawTotalMarker(c, l) {
    c.save();
    c.beginPath(); c.arc(l.x, l.y, 5.3, 0, Math.PI * 2);
    c.fillStyle = 'rgba(6,16,28,.75)';
    c.fill();
    c.strokeStyle = C0_COLOR;
    c.lineWidth = 1.45;
    c.stroke();
    c.beginPath(); c.arc(l.x, l.y, 1.5, 0, Math.PI * 2);
    c.fillStyle = C0_COLOR;
    c.fill();
    c.restore();
  }

  function drawMarkers(c, state) {
    const pL = state.liquidBary && state.liquidFrac > 1e-5 ? projectBary(state.liquidBary, state.T) : null;
    const pS = state.solidAvg && state.solidTotal > 1e-5 ? projectBary(state.solidAvg, state.T) : null;
    const pC = state.liquidBary && state.solidAvg && state.liquidFrac > 1e-5 && state.solidTotal > 1e-5
      ? projectBary(state.overall, state.T) : null;

    if (pC) drawTotalMarker(c, pC);
    const sep = pL && pS ? Math.hypot(pL.x - pS.x, pL.y - pS.y) : Infinity;
    if (pL && pS && sep < 2) {
      // The two phase compositions coincide (at pure melting or at E during
      // the invariant reaction): draw the amber diamond beneath the cyan
      // droplet so the composite marker still shows both phases.
      drawSolidMarker(c, pS);
      drawLiquidMarker(c, pL);
    } else {
      if (pL) drawLiquidMarker(c, pL);
      if (pS) drawSolidMarker(c, pS);
    }

    const bounds = { w: view.w, h: view.h };
    if (pL && pS && sep < 26) {
      drawChip(c, 'L', pL.x, pL.y - 43, {
        align: 'center', h: 20, fontSize: 10.5, dot: L_COLOR, padX: 6, color: '#dffbff',
        bg: 'rgba(4,14,23,.85)', border: 'rgba(97,219,235,.32)', bounds,
      });
      drawChip(c, 'S', pS.x, pS.y + 23, {
        align: 'center', h: 20, fontSize: 10.5, dot: S_COLOR, padX: 6, color: '#fff1d5',
        bg: 'rgba(14,12,8,.85)', border: 'rgba(255,192,106,.32)', bounds,
      });
    } else if (pL && pS) {
      // Put the L and S tags on opposite sides of the tie line.
      const dx = pL.x - pS.x, dy = pL.y - pS.y;
      const len = Math.hypot(dx, dy) || 1;
      let nx = -dy / len, ny = dx / len;
      if (ny > 0) { nx = -nx; ny = -ny; }
      drawChip(c, 'L', pL.x + nx * 27, pL.y + ny * 27 - 10, {
        align: 'center', h: 20, fontSize: 10.5, dot: L_COLOR, padX: 6, color: '#dffbff',
        bg: 'rgba(4,14,23,.82)', border: 'rgba(97,219,235,.32)', bounds,
      });
      drawChip(c, 'S', pS.x - nx * 27, pS.y - ny * 27 - 10, {
        align: 'center', h: 20, fontSize: 10.5, dot: S_COLOR, padX: 6, color: '#fff1d5',
        bg: 'rgba(14,12,8,.82)', border: 'rgba(255,192,106,.32)', bounds,
      });
    } else if (pL) {
      drawChip(c, 'L', pL.x + 14, pL.y - 27, {
        h: 20, fontSize: 10.5, dot: L_COLOR, padX: 6, color: '#dffbff',
        bg: 'rgba(4,14,23,.82)', border: 'rgba(97,219,235,.32)', bounds,
      });
    } else if (pS) {
      drawChip(c, 'S', pS.x + 14, pS.y - 27, {
        h: 20, fontSize: 10.5, dot: S_COLOR, padX: 6, color: '#fff1d5',
        bg: 'rgba(14,12,8,.82)', border: 'rgba(255,192,106,.32)', bounds,
      });
    }
  }

  function drawBaseLabels(c) {
    const bounds = { w: view.w, h: view.h };
    for (let i = 0; i < 3; i++) {
      const pos = vertexLabelPosition(M.VERTICES[i], 0, 24);
      drawChip(c, C[i], pos.x, pos.y - 11, {
        align: 'center', h: 22, fontSize: 12.5, weight: 700, padX: 8, dot: COMPONENT_COLORS[i],
        color: '#fbf7ee', bg: 'rgba(5,15,25,.8)', border: 'rgba(255,255,255,.13)', bounds,
      });
    }
    for (let i = 0; i < 3; i++) {
      const pos = vertexLabelPosition(M.VERTICES[i], M.TM[i], 14);
      drawHaloText(c, `${Math.round(M.TM[i])}°C`, pos.x, pos.y, {
        font: `600 10px ${FONT_NUM}`, fill: 'rgba(227,239,248,.7)',
      });
    }
  }

  function drawEutecticLabels(c) {
    if (!ui.layers.valleys) return;
    const E = projectBary(M.E_BARY, M.TE);
    c.save();
    const g = c.createRadialGradient(E.x, E.y, 0, E.x, E.y, 20);
    g.addColorStop(0, 'rgba(255,238,196,.3)');
    g.addColorStop(1, 'rgba(255,238,196,0)');
    c.fillStyle = g;
    c.beginPath(); c.arc(E.x, E.y, 20, 0, Math.PI * 2); c.fill();
    c.fillStyle = '#ffe4a9';
    c.beginPath(); c.arc(E.x, E.y, 3.6, 0, Math.PI * 2); c.fill();
    c.strokeStyle = 'rgba(6,14,22,.85)';
    c.lineWidth = 1.2;
    c.stroke();
    c.restore();
    drawChip(c, 'E · 600°C', E.x + 11, E.y - 6, {
      h: 20, fontSize: 10.5, dot: '#ffe4a9', padX: 6, color: '#fff3db', bg: 'rgba(7,16,26,.82)', border: 'rgba(255,228,169,.24)',
      bounds: { w: view.w, h: view.h },
    });
    for (const key of ['AB', 'BC', 'AC']) {
      const v = M.VALLEYS[key];
      const p = projectBary(v.samples[0].bary, v.Te);
      c.save();
      c.fillStyle = 'rgba(247,241,229,.9)';
      c.beginPath(); c.arc(p.x, p.y, 2.5, 0, Math.PI * 2); c.fill();
      c.strokeStyle = 'rgba(5,14,24,.7)';
      c.lineWidth = 1;
      c.stroke();
      c.restore();
    }
  }

  function drawPlaneTag(c) {
    if (!ui.layers.plane) return;
    // A fixed HUD caption (rather than a tag attached to the glass plate) is
    // always readable, including near room temperature where the plate would
    // otherwise slip underneath the paper section inset.
    drawChip(c, `等温切面 · ${Math.round(ui.T)}°C`, 25, 96, {
      h: 21, fontSize: 10.5, dot: PLANE_COLOR, color: '#dffaff',
      bg: 'rgba(5,18,29,.78)', border: 'rgba(111,232,247,.25)', padX: 7,
      bounds: { w: view.w, h: view.h },
    });
  }

  function drawScene(c) {
    c.clearRect(0, 0, view.w, view.h);
    const contours = (ui.layers.plane || ui.layers.projection || ui.layers.cut) ? computeContours(ui.T) : [];
    drawBase(c, contours);
    drawSurface(c);
    drawPlane(c);
    drawValleys(c);
    if (ui.layers.plane) drawContours3D(c, contours);
    drawDropLines(c, contours);
    drawPoles(c);
    drawTrails(c, ui.state, ui.path);
    drawMarkers(c, ui.state);
    drawPlaneTag(c);
    drawBaseLabels(c);
    drawEutecticLabels(c);
  }

  // ------------------------------------------------------------- section 2D
  function resizeSectionCanvas() {
    if (!ui.insetOpen) return;
    const rect = sectionCanvas.getBoundingClientRect();
    if (rect.width < 20 || rect.height < 20) return;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const pw = Math.round(rect.width * dpr), ph = Math.round(rect.height * dpr);
    if (sectionCanvas.width !== pw || sectionCanvas.height !== ph) {
      sectionCanvas.width = pw;
      sectionCanvas.height = ph;
    }
    secView.w = rect.width;
    secView.h = rect.height;
    secView.dpr = dpr;
    sctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    const padX = 19, padTop = 18, padBottom = 22;
    const triW = Math.max(60, Math.min(secView.w - padX * 2, (secView.h - padTop - padBottom) / SQRT3_2));
    const triH = triW * SQRT3_2;
    const x0 = (secView.w - triW) / 2;
    const yBase = secView.h - padBottom;
    secLayout = { x0, yBase, triW, triH, top: yBase - triH, padTop, padBottom };
    drawSection();
  }

  function sectionPoint(bary) {
    const lay = secLayout;
    const xy = M.baryToXY(bary);
    return { x: lay.x0 + xy[0] * lay.triW, y: lay.yBase - xy[1] * lay.triW };
  }

  function ensureSectionBg(T) {
    if (!sectionGrid) return;
    const Tuse = Math.round(T * 4) / 4;
    if (secBgState.key === Tuse) return;
    const data = M.sectionData(sectionGrid, Tuse, true);
    if (secBg.width !== sectionGrid.W || secBg.height !== sectionGrid.H) {
      secBg.width = sectionGrid.W; secBg.height = sectionGrid.H;
    }
    if (!secImgData || secImgData.width !== sectionGrid.W) {
      secImgData = secBgCtx.createImageData(sectionGrid.W, sectionGrid.H);
    }
    const px = secImgData.data;
    const { codes, counts, labels, T: TT } = data;
    for (let i = 0; i < codes.length; i++) {
      const code = codes[i];
      const j = i * 4;
      if (code === 255) {
        px[j + 3] = 0;
      } else {
        const c = SECTION_PALETTE[code];
        px[j] = c[0]; px[j + 1] = c[1]; px[j + 2] = c[2]; px[j + 3] = 255;
      }
    }
    secBgCtx.putImageData(secImgData, 0, 0);
    secBgState = { key: Tuse, labels, counts, T: TT, data };
    updateInsetLegend(counts);
  }

  function updateInsetLegend(counts) {
    if (!counts) return;
    const threshold = Math.max(40, sectionGrid.insideCount * 0.0007);
    const present = [];
    for (let code = 0; code < 8; code++) if (counts[code] > threshold) present.push(code);
    const sig = present.join(',');
    if (sig === ui.legendSig) return;
    ui.legendSig = sig;
    insetLegend.innerHTML = '';
    for (const code of present) {
      const item = document.createElement('span');
      item.className = 'legend-item';
      const dot = document.createElement('i');
      dot.style.background = `rgb(${SECTION_PALETTE[code].join(',')})`;
      item.appendChild(dot);
      item.appendChild(document.createTextNode(SECTION_NAMES[code]));
      insetLegend.appendChild(item);
    }
  }

  function drawSection() {
    if (!secLayout || !ui.insetOpen) return;
    ensureSectionBg(ui.T);
    const c = sctx;
    const lay = secLayout;
    c.clearRect(0, 0, secView.w, secView.h);

    // subtle paper shadow inside the chart field
    c.save();
    c.beginPath();
    c.moveTo(lay.x0, lay.yBase);
    c.lineTo(lay.x0 + lay.triW, lay.yBase);
    c.lineTo(lay.x0 + lay.triW / 2, lay.top);
    c.closePath();
    c.clip();
    // The paper is already the inset background; lighten the chart field very
    // slightly so the colours read as printed areas.
    c.fillStyle = 'rgba(255,255,255,.1)';
    c.fillRect(0, 0, secView.w, secView.h);
    c.drawImage(secBg, lay.x0, lay.top, lay.triW, lay.triH);
    c.restore();

    // univariant curves
    c.save();
    c.setLineDash([3, 4]);
    c.lineWidth = 0.95;
    c.strokeStyle = 'rgba(27,42,53,.45)';
    for (const key of ['AB', 'BC', 'AC']) {
      const v = M.VALLEYS[key];
      const pts = v.samples.map((p) => sectionPoint(p.bary));
      c.beginPath(); c.moveTo(pts[0].x, pts[0].y);
      for (let i = 1; i < pts.length; i++) c.lineTo(pts[i].x, pts[i].y);
      c.stroke();
    }
    c.restore();

    // Phase-region labels from the raster centroids.  A tiny greedy collision
    // pass keeps the printed labels legible where several small phase fields
    // meet near the ternary eutectic.
    const st = ui.state;
    const pL = st.liquidBary && st.liquidFrac > 1e-5 ? sectionPoint(st.liquidBary) : null;
    const pS = st.solidAvg && st.solidTotal > 1e-5 ? sectionPoint(st.solidAvg) : null;
    const pC = st.liquidBary && st.solidAvg && st.liquidFrac > 1e-5 && st.solidTotal > 1e-5 ? sectionPoint(st.overall) : null;
    const labels = (secBgState.labels || []).slice().sort((a, b) => b.count - a.count);
    const occupied = [];
    const E0 = sectionPoint(M.E_BARY);
    occupied.push({ x: E0.x - 4, y: E0.y - 24, w: 28, h: 32 }); // reserve the E label
    // reserve the A/B/C corner letters
    occupied.push({ x: lay.x0 - 25, y: lay.yBase - 4, w: 27, h: 28 });
    occupied.push({ x: lay.x0 + lay.triW - 2, y: lay.yBase - 4, w: 27, h: 28 });
    occupied.push({ x: lay.x0 + lay.triW / 2 - 12, y: lay.top - 18, w: 24, h: 26 });
    if (pL) occupied.push({ x: pL.x - 11, y: pL.y - 11, w: 22, h: 22 });
    if (pS) occupied.push({ x: pS.x - 11, y: pS.y - 11, w: 22, h: 22 });
    if (pC) occupied.push({ x: pC.x - 9, y: pC.y - 9, w: 18, h: 18 });
    for (const label of labels) {
      const text = SECTION_NAMES[label.code];
      c.save();
      c.font = `700 10.5px ${FONT_UI}`;
      const tw = c.measureText(text).width;
      c.restore();
      const w = tw + 9, h = 15;
      const x = lay.x0 + label.x * lay.triW;
      const y0 = lay.top + label.y * lay.triH;
      const offsets = [0, -17, 17, -34, 34];
      let chosen = null;
      for (const dy of offsets) {
        const box = { x: x - w / 2, y: y0 + dy - h / 2, w, h };
        const within = box.x >= lay.x0 - 2 && box.x + w <= lay.x0 + lay.triW + 2 && box.y >= lay.top + 2 && box.y + h <= lay.yBase - 2;
        if (!within) continue;
        let hit = false;
        for (const o of occupied) {
          if (box.x < o.x + o.w + 2 && box.x + w + 2 > o.x && box.y < o.y + o.h + 2 && box.y + h + 2 > o.y) { hit = true; break; }
        }
        if (!hit) { chosen = { box, y: y0 + dy }; break; }
      }
      if (chosen) {
        drawHaloText(c, text, x, chosen.y, {
          font: `700 10.5px ${FONT_UI}`, fill: '#1a2832', halo: 'rgba(249,245,237,.9)', haloWidth: 3.2,
        });
        occupied.push(chosen.box);
      }
    }

    // triangle border
    c.save();
    c.strokeStyle = 'rgba(27,42,53,.72)';
    c.lineWidth = 1.15;
    c.beginPath();
    c.moveTo(lay.x0, lay.yBase);
    c.lineTo(lay.x0 + lay.triW, lay.yBase);
    c.lineTo(lay.x0 + lay.triW / 2, lay.top);
    c.closePath();
    c.stroke();
    c.restore();

    // corner labels
    const A = sectionPoint([1, 0, 0]), B = sectionPoint([0, 1, 0]), Cc = sectionPoint([0, 0, 1]);
    c.save();
    c.font = `700 15px ${FONT_TITLE}`;
    c.fillStyle = '#1b2a35';
    c.textAlign = 'center';
    c.textBaseline = 'middle';
    c.fillText('A', A.x - 12, A.y + 15);
    c.fillText('B', B.x + 12, B.y + 15);
    c.fillText('C', Cc.x, Cc.y - 13);
    c.restore();

    // binary eutectic points, with small edge-side labels outside the triangle
    for (const key of ['AB', 'BC', 'AC']) {
      const v = M.VALLEYS[key];
      const p = sectionPoint(v.samples[0].bary);
      c.save();
      c.fillStyle = '#26343f';
      c.beginPath(); c.arc(p.x, p.y, 2.1, 0, Math.PI * 2); c.fill();
      c.restore();
      const lx = key === 'AB' ? p.x : key === 'BC' ? p.x + 5 : p.x - 5;
      const ly = key === 'AB' ? p.y + 15 : key === 'BC' ? p.y + 10 : p.y - 9;
      drawHaloText(c, 'e' + key, lx, ly, {
        font: `600 8.5px ${FONT_UI}`, fill: 'rgba(73,63,50,.84)', halo: 'rgba(245,239,228,.96)',
        haloWidth: 2.4, align: key === 'AC' ? 'right' : key === 'BC' ? 'left' : 'center',
      });
    }
    // ternary eutectic point
    const E = sectionPoint(M.E_BARY);
    c.save();
    if (ui.state.kind === 'invariant' || Math.abs(ui.T - M.TE) < 0.4) {
      c.strokeStyle = 'rgba(27,42,53,.28)';
      c.lineWidth = 1.2;
      c.beginPath(); c.arc(E.x, E.y, 10, 0, Math.PI * 2); c.stroke();
    }
    c.fillStyle = '#1b2a35';
    c.beginPath(); c.arc(E.x, E.y, 2.3, 0, Math.PI * 2); c.fill();
    c.restore();
    drawHaloText(c, 'E', E.x + 6, E.y - 10, {
      font: `700 10.5px ${FONT_TITLE}`, fill: '#1b2a35', halo: 'rgba(245,239,228,.95)', haloWidth: 2.5,
    });

    // selected state on the section: L, S, C0 and their tie line
    if (pL && pS) {
      c.save();
      c.setLineDash([3, 3]);
      c.strokeStyle = 'rgba(27,42,53,.55)';
      c.lineWidth = 0.95;
      c.beginPath(); c.moveTo(pL.x, pL.y); c.lineTo(pS.x, pS.y); c.stroke();
      c.restore();
    }
    if (pC) {
      c.save();
      c.beginPath(); c.arc(pC.x, pC.y, 4.2, 0, Math.PI * 2);
      c.fillStyle = 'rgba(247,242,232,.7)';
      c.fill();
      c.strokeStyle = '#1b2a35';
      c.lineWidth = 1.15;
      c.stroke();
      c.beginPath(); c.arc(pC.x, pC.y, 1.3, 0, Math.PI * 2);
      c.fillStyle = '#1b2a35';
      c.fill();
      c.restore();
    }
    if (pL) {
      c.save();
      c.beginPath(); c.arc(pL.x, pL.y, 4.7, 0, Math.PI * 2);
      c.fillStyle = '#36cfe2';
      c.fill();
      c.strokeStyle = '#13232e';
      c.lineWidth = 1.2;
      c.stroke();
      c.restore();
    }
    if (pS) {
      c.save();
      c.translate(pS.x, pS.y);
      c.rotate(Math.PI / 4);
      roundRectPath(c, -4.2, -4.2, 8.4, 8.4, 1.1);
      c.fillStyle = '#e6a144';
      c.fill();
      c.strokeStyle = '#1f2a31';
      c.lineWidth = 1.15;
      c.stroke();
      c.restore();
    }
  }

  function sectionPick(clientX, clientY) {
    if (!secLayout || !ui.insetOpen) return null;
    const rect = sectionCanvas.getBoundingClientRect();
    const x = ((clientX - rect.left) / rect.width) * secView.w;
    const y = ((clientY - rect.top) / rect.height) * secView.h;
    const u = (x - secLayout.x0) / secLayout.triW;
    const v = (secLayout.yBase - y) / secLayout.triW;
    if (v < -0.015 || u < -0.015 || u > 1.015) return null;
    const b = M.xyToBary(u, v);
    if (b[0] < -0.02 || b[1] < -0.02 || b[2] < -0.02) return null;
    return M.clampToTriangle(b);
  }

  // ------------------------------------------------------------------- UI
  function setText(el, text) {
    if (el && el.textContent !== text) el.textContent = text;
  }
  function fmt3(b) {
    return b.map((v, i) => `${C[i]} ${(v * 100).toFixed(1)}`).join(' · ');
  }
  function solidNames(fracs) {
    let s = '';
    for (let i = 0; i < 3; i++) if (fracs[i] > 1e-4) s += C[i];
    if (s.length > 1) return s.split('').join('+');
    return s;
  }
  function compDistance(a, b) {
    return Math.abs(a[0] - b[0]) + Math.abs(a[1] - b[1]) + Math.abs(a[2] - b[2]);
  }

  function updateTemperatureUI() {
    const Tr = Math.round(ui.state.T);
    setText(tempValue, String(Tr));
    setText(insetTemp, String(Tr));
    if (tempSlider.value !== String(Math.round(ui.T))) tempSlider.value = String(Math.round(ui.T));
    if (Math.abs(ui.T - M.TE) < 0.45) {
      if (tempClassChip.innerHTML !== 'T = T<sub>E</sub>') tempClassChip.innerHTML = 'T = T<sub>E</sub>';
      tempClassChip.classList.add('is-e');
    } else if (ui.T > M.TE) {
      if (tempClassChip.innerHTML !== '高于 T<sub>E</sub>') tempClassChip.innerHTML = '高于 T<sub>E</sub>';
      tempClassChip.classList.remove('is-e');
    } else {
      if (tempClassChip.innerHTML !== '低于 T<sub>E</sub>') tempClassChip.innerHTML = '低于 T<sub>E</sub>';
      tempClassChip.classList.remove('is-e');
    }
    for (const btn of tempPresetButtons) {
      const v = parseFloat(btn.dataset.temp);
      btn.classList.toggle('is-active', !ui.anim.active && Math.abs(v - Math.round(ui.T)) < 0.6);
    }
  }

  function updateCompositionUI() {
    for (let i = 0; i < 3; i++) {
      const pct = ui.comp[i] * 100;
      setText(compValues[i], pct.toFixed(1) + '%');
      compSliders[i].value = String(Math.round(pct));
      compSliders[i].style.setProperty('--fill', pct.toFixed(2) + '%');
      compSliders[i].setAttribute('aria-valuetext', pct.toFixed(1) + '%');
    }
    for (const btn of compPresetButtons) {
      const target = btn.dataset.comp.split(',').map(Number);
      btn.classList.toggle('is-active', compDistance(target, ui.comp) < 0.003);
    }
  }

  function manualStageTitle() {
    const p = ui.path, st = ui.state;
    if (!p) return '';
    if (p.type === 'pure') {
      if (st.kind === 'liquid') return '全液相';
      if (Math.abs(ui.T - p.TM) < 0.45) return `纯 ${p.key} 熔点 · 全固`;
      return `纯 ${p.key} 固相`;
    }
    if (st.kind === 'liquid') return '全液相';
    if (st.kind === 'primary') return `初晶 ${C[p.primary]} 析出`;
    if (st.kind === 'secondary') return `二元共晶 ${C[p.primary]}+${C[p.second]} 析出`;
    if (p.type === 'interior' && Math.abs(ui.T - M.TE) < 0.45) return '三元共晶温度 · 全固';
    if (p.type === 'binary' && Math.abs(ui.T - p.Te) < 0.45) return '二元共晶温度 · 全固';
    if (ui.T <= M.TMIN + 0.6) return '室温 · 全固';
    return '固相冷却';
  }

  function updateStateUI() {
    const st = ui.state, p = ui.path;
    if (!st || !p) return;
    let title;
    if (ui.anim.active) {
      if (ui.anim.time >= p.totalDuration - 1e-4) title = '室温 · 全固';
      else title = ui.timelineEval ? ui.timelineEval.stage.label : manualStageTitle();
    } else {
      title = manualStageTitle();
    }
    setText(stageTitle, title);

    // phase chips: L, A(s), B(s), C(s)
    const amounts = [st.liquidFrac, st.solidFracs[0], st.solidFracs[1], st.solidFracs[2]];
    phaseChips.forEach((chip, i) => {
      const amt = amounts[i];
      chip.classList.toggle('is-active', amt > 0.0008);
      const span = chip.querySelector('span');
      if (span) setText(span, Math.round(amt * 100) + '%');
    });

    // liquid and solid point compositions
    if (st.liquidBary && st.liquidFrac > 1e-5) {
      setText(liquidPointText, fmt3(st.liquidBary));
      liquidPointText.classList.remove('is-empty');
    } else {
      setText(liquidPointText, '液相已消失');
      liquidPointText.classList.add('is-empty');
    }
    if (st.solidAvg && st.solidTotal > 1e-5) {
      const names = solidNames(st.solidFracs);
      setText(solidPointText, names.length === 1 && st.solidFracs.some((v) => v > 1e-4) ? `纯 ${names}` : fmt3(st.solidAvg));
      solidPointText.classList.remove('is-empty');
    } else {
      setText(solidPointText, '尚未析出固相');
      solidPointText.classList.add('is-empty');
    }

    setText(liquidPct, Math.round(st.liquidFrac * 100) + '%');
    setText(solidPct, Math.round(st.solidTotal * 100) + '%');
    liquidFill.style.width = (st.liquidFrac * 100).toFixed(2) + '%';

    // Contextual wording inside the paper section plate on the invariant hold.
    if (st.kind === 'invariant') {
      const tip = p.type === 'pure'
        ? '纯组分凝固平台：液、固两相组成相同'
        : p.type === 'binary'
          ? '二元共晶平台：L → ' + C[p.i] + ' + ' + C[p.j] + ' 正在进行'
          : '四相平台：L(E) 正在消耗，固相点 S 移向 C₀';
      setText(insetHintText, tip);
      insetHint.classList.add('is-invariant');
    } else if (!ui.anim.active && p.type === 'interior' && st.kind === 'solid' && Math.abs(ui.T - M.TE) < 0.45) {
      setText(insetHintText, 'T = T_E：四相平衡 L(E) ⇌ A+B+C，截面已按全固显示');
      insetHint.classList.add('is-invariant');
    } else {
      setText(insetHintText, '点击或拖动三角形，选定总组成 C₀');
      insetHint.classList.remove('is-invariant');
    }

    // thresholds (constant for a cooling path; avoid re-parsing HTML per frame)
    let th;
    if (p.type === 'pure') {
      th = `T<sub>M</sub> ${Math.round(p.TM)}°C · 纯组分凝固`;
    } else if (p.type === 'binary') {
      th = `T<sub>liq</sub> ${Math.round(p.T_liq)}°C · T<sub>e</sub> ${Math.round(p.Te)}°C · ${p.edge} 二元系`;
    } else {
      th = `T<sub>liq</sub> ${Math.round(p.T_liq)}°C · T<sub>bin</sub> ${Math.round(p.T_hit)}°C · T<sub>E</sub> ${M.TE}°C`;
    }
    if (th !== ui.thresholdsHTML) {
      ui.thresholdsHTML = th;
      thresholds.innerHTML = th;
    }

    updatePlayButton();
  }

  function updatePlayButton() {
    let icon, label, aria;
    if (ui.anim.playing) { icon = '❚❚'; label = '暂停'; aria = '暂停冷却动画'; }
    else if (ui.anim.active && ui.path && ui.anim.time < ui.path.totalDuration - 1e-3) { icon = '▶'; label = '继续'; aria = '继续冷却动画'; }
    else if (ui.anim.active) { icon = '↻'; label = '重播'; aria = '重新播放冷却动画'; }
    else { icon = '▶'; label = '冷却动画'; aria = '播放冷却动画'; }
    setText(playIcon, icon);
    setText(playLabel, label);
    playBtn.setAttribute('aria-label', aria);
    playBtn.classList.toggle('is-playing', ui.anim.playing);
  }

  function updateAllUI() {
    updateTemperatureUI();
    updateCompositionUI();
    updateStateUI();
  }

  function updateSectionUI() {
    if (!ui.insetOpen) return;
    ensureSectionBg(ui.T);
    drawSection();
  }

  // --------------------------------------------------------------- actions
  function resetAnim() {
    ui.anim.active = false;
    ui.anim.playing = false;
    ui.anim.time = 0;
    ui.timelineEval = null;
  }

  function setTemperature(T, opts) {
    const t = clamp(T, M.TMIN, M.TMAX);
    resetAnim();
    ui.T = t;
    ui.state = M.equilibriumAtTemperature(ui.path, t);
    updateAllUI();
    updateSectionUI();
    requestRender();
  }

  function setComposition(bary, opts) {
    ui.comp = M.normalizeBary(bary);
    resetAnim();
    ui.path = M.createCoolingPath(ui.comp);
    ui.state = M.equilibriumAtTemperature(ui.path, ui.T);
    updateAllUI();
    updateSectionUI();
    requestRender();
  }

  function adjustComponent(index, percent) {
    const next = clamp(percent / 100, 0, 1);
    const others = [0, 1, 2].filter((i) => i !== index);
    const rest = 1 - next;
    const cur = ui.comp;
    const sumOther = cur[others[0]] + cur[others[1]];
    const b = [0, 0, 0];
    b[index] = next;
    if (sumOther < 1e-7) {
      b[others[0]] = rest / 2;
      b[others[1]] = rest / 2;
    } else {
      b[others[0]] = (cur[others[0]] / sumOther) * rest;
      b[others[1]] = (cur[others[1]] / sumOther) * rest;
    }
    setComposition(b);
  }

  function togglePlay() {
    const p = ui.path;
    if (!p) return;
    if (ui.anim.playing) {
      ui.anim.playing = false;
      updateStateUI();
      return;
    }
    if (!ui.anim.active || ui.anim.time >= p.totalDuration - 1e-3) {
      ui.anim.active = true;
      ui.anim.time = 0;
    }
    ui.anim.playing = true;
    // Resume from the paused time, or start from T_MAX after a fresh start.
    applyTimelineAt(ui.anim.time);
    updateAllUI();
    updateSectionUI();
    requestRender();
  }

  function applyTimelineAt(time) {
    const p = ui.path;
    if (!p) return;
    ui.anim.time = clamp(time, 0, p.totalDuration);
    const ev = M.evaluateTimeline(p, ui.anim.time);
    ui.timelineEval = ev;
    ui.T = ev.T;
    ui.state = ev.state;
  }

  function setLayer(key, on) {
    if (!(key in ui.layers)) return;
    ui.layers[key] = !!on;
    for (const btn of layerButtons) {
      if (btn.dataset.layer === key) {
        btn.classList.toggle('is-on', !!on);
        btn.setAttribute('aria-pressed', on ? 'true' : 'false');
      }
    }
    if (key === 'cut') cutCache.key = null;
    requestRender();
  }

  function setInsetOpen(open, focus) {
    ui.insetOpen = !!open;
    insetPanel.classList.toggle('is-hidden', !ui.insetOpen);
    toggleInsetBtn.classList.toggle('is-on', ui.insetOpen);
    toggleInsetBtn.setAttribute('aria-pressed', ui.insetOpen ? 'true' : 'false');
    frameSceneToView();
    requestRender();
    if (ui.insetOpen) {
      requestAnimationFrame(() => {
        resizeSectionCanvas();
        updateSectionUI();
      });
    }
  }

  // ---------------------------------------------------------- camera actions
  function requestRender() {
    ui.needsRender = true;
  }
  function clampCamera() {
    ui.cam.elev = clamp(ui.cam.elev, 0.1, 1.35);
    ui.cam.zoom = clamp(ui.cam.zoom, 0.62, 1.9);
  }
  function cameraTo(target, duration) {
    const from = { yaw: ui.cam.yaw, elev: ui.cam.elev, zoom: ui.cam.zoom };
    let delta = target.yaw - from.yaw;
    while (delta > Math.PI) delta -= 2 * Math.PI;
    while (delta < -Math.PI) delta += 2 * Math.PI;
    ui.cameraAnim = {
      start: performance.now(), duration: duration || 600, from, delta,
      to: { yaw: from.yaw + delta, elev: target.elev, zoom: target.zoom },
    };
    requestRender();
  }
  function setCameraNow(yaw, elev, zoom) {
    ui.cam.yaw = yaw; ui.cam.elev = elev; ui.cam.zoom = zoom;
    clampCamera();
    requestRender();
  }

  // --------------------------------------------------------------- resize
  function frameSceneToView() {
    // With the paper section plate open, keep the 3-D prism in the open
    // upper-right area; when the inset is hidden, re-centre for a larger view.
    const inset = ui.insetOpen;
    if (inset && view.w < 900) {
      // Narrow desktop / tablet stage: the plate occupies almost half the
      // width, so pull the model further right and scale it down a little.
      view.cx = view.w * 0.73;
      view.cy = view.h * 0.42;
      view.baseScale = Math.min(view.w * 0.44, view.h * 0.58);
    } else if (inset) {
      view.cx = view.w * 0.64;
      view.cy = view.h * 0.42;
      view.baseScale = Math.min(view.w * 0.52, view.h * 0.60);
    } else {
      view.cx = view.w * 0.545;
      view.cy = view.h * 0.475;
      view.baseScale = Math.min(view.w * 0.60, view.h * 0.68);
    }
    view.scale = view.baseScale * ui.cam.zoom;
  }

  function resizeScene() {
    const rect = stageEl.getBoundingClientRect();
    if (rect.width < 20 || rect.height < 20) return;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const w = Math.round(rect.width), h = Math.round(rect.height);
    if (scene.width !== Math.round(w * dpr) || scene.height !== Math.round(h * dpr)) {
      scene.width = Math.round(w * dpr);
      scene.height = Math.round(h * dpr);
    }
    view.w = w; view.h = h; view.dpr = dpr;
    frameSceneToView();
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    requestRender();
  }

  // ------------------------------------------------------------ frame loop
  let lastFrame = performance.now();
  function advanceAnimation(dt) {
    const p = ui.path;
    if (!p || !ui.anim.playing) return false;
    const next = ui.anim.time + dt;
    if (next >= p.totalDuration) {
      ui.anim.time = p.totalDuration;
      ui.anim.playing = false;
    } else {
      ui.anim.time = next;
    }
    applyTimelineAt(ui.anim.time);
    return true;
  }

  function frame(now) {
    const dt = Math.min(0.06, Math.max(0, (now - lastFrame) / 1000));
    lastFrame = now;
    let changed = false;
    if (ui.anim.playing) {
      changed = advanceAnimation(dt) || changed;
      if (changed) {
        updateTemperatureUI();
        updateStateUI();
        const nowMs = performance.now();
        // The paper plate is a secondary readout: repaint it at ~20 fps while
        // the 3-D scene animates, and force a final paint as soon as the
        // timeline ends so the two views can never drift apart.
        if (!ui.anim.playing || nowMs - ui.lastSectionPaint > 48) {
          updateSectionUI();
          ui.lastSectionPaint = nowMs;
        }
        requestRender();
      }
    }
    if (ui.cameraAnim) {
      const a = ui.cameraAnim;
      const u = clamp((now - a.start) / a.duration, 0, 1);
      const e = u < 0.5 ? 4 * u * u * u : 1 - Math.pow(-2 * u + 2, 3) / 2;
      ui.cam.yaw = a.from.yaw + a.delta * e;
      ui.cam.elev = lerp(a.from.elev, a.to.elev, e);
      ui.cam.zoom = lerp(a.from.zoom, a.to.zoom, e);
      if (u >= 1) {
        ui.cam.yaw = a.to.yaw; ui.cam.elev = a.to.elev; ui.cam.zoom = a.to.zoom;
        ui.cameraAnim = null;
      }
      requestRender();
    }
    if (ui.needsRender && view.w > 1 && view.h > 1) {
      ui.needsRender = false;
      view.scale = view.baseScale * ui.cam.zoom;
      drawScene(ctx);
    }
    requestAnimationFrame(frame);
  }

  // ------------------------------------------------------------- interactions
  function beginCanvasPointer(e) {
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    if (ui.pointers.size >= 2) return; // two-finger pinch only
    ui.pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    ui.cameraAnim = null;
    try { scene.setPointerCapture(e.pointerId); } catch (err) { /* noop */ }
    if (ui.pointers.size === 1) {
      ui.dragPointer = e.pointerId;
      ui.dragStart = { x: e.clientX, y: e.clientY, yaw: ui.cam.yaw, elev: ui.cam.elev, zoom: ui.cam.zoom };
      ui.dragMoved = 0;
      ui.draggingCanvas = true;
      scene.classList.add('is-dragging');
    } else if (ui.pointers.size === 2) {
      // second finger down: switch from orbit to pinch zoom
      const ids = Array.from(ui.pointers.keys());
      const a = ui.pointers.get(ids[0]), b = ui.pointers.get(ids[1]);
      ui.pinch = {
        idA: ids[0], idB: ids[1],
        dist: Math.max(20, Math.hypot(a.x - b.x, a.y - b.y)),
        zoom: ui.cam.zoom,
      };
      ui.draggingCanvas = false;
      ui.dragPointer = null;
      ui.dragMoved = 999;
      scene.classList.remove('is-dragging');
    }
  }
  function moveCanvasPointer(e) {
    const pt = ui.pointers.get(e.pointerId);
    if (pt) { pt.x = e.clientX; pt.y = e.clientY; }
    if (ui.pinch) {
      const a = ui.pointers.get(ui.pinch.idA), b = ui.pointers.get(ui.pinch.idB);
      if (!a || !b) return;
      const d = Math.max(20, Math.hypot(a.x - b.x, a.y - b.y));
      ui.cam.zoom = clamp(ui.pinch.zoom * (d / ui.pinch.dist), 0.62, 1.9);
      requestRender();
      return;
    }
    if (!ui.draggingCanvas || e.pointerId !== ui.dragPointer) return;
    const dx = e.clientX - ui.dragStart.x, dy = e.clientY - ui.dragStart.y;
    ui.dragMoved = Math.max(ui.dragMoved, Math.hypot(dx, dy));
    ui.cam.yaw = ui.dragStart.yaw - dx * 0.0062;
    ui.cam.elev = clamp(ui.dragStart.elev + dy * 0.0048, 0.1, 1.35);
    clampCamera();
    requestRender();
  }
  function endCanvasPointer(e, canceled) {
    if (!ui.pointers.has(e.pointerId)) return;
    ui.pointers.delete(e.pointerId);
    try { scene.releasePointerCapture(e.pointerId); } catch (err) { /* noop */ }
    if (ui.pinch) {
      if (ui.pointers.size < 2) {
        ui.pinch = null;
        if (ui.pointers.size === 1) {
          // one finger lifted: continue orbiting with the remaining finger
          const entry = Array.from(ui.pointers.entries())[0];
          ui.dragPointer = entry[0];
          ui.dragStart = { x: entry[1].x, y: entry[1].y, yaw: ui.cam.yaw, elev: ui.cam.elev, zoom: ui.cam.zoom };
          ui.dragMoved = 999;
          ui.draggingCanvas = true;
          scene.classList.add('is-dragging');
        }
      }
      return;
    }
    if (e.pointerId !== ui.dragPointer) return;
    const wasClick = !canceled && ui.dragMoved < 5;
    ui.draggingCanvas = false;
    ui.dragPointer = null;
    scene.classList.remove('is-dragging');
    if (wasClick) {
      const rect = scene.getBoundingClientRect();
      const bary = invertBasePick(e.clientX - rect.left, e.clientY - rect.top);
      if (bary) setComposition(bary);
    }
  }

  function bindEvents() {
    window.addEventListener('resize', () => {
      resizeScene();
      if (ui.insetOpen) resizeSectionCanvas();
    });

    if ('ResizeObserver' in window) {
      const roStage = new ResizeObserver(() => { resizeScene(); });
      roStage.observe(stageEl);
      const roSec = new ResizeObserver(() => { if (ui.insetOpen) resizeSectionCanvas(); });
      roSec.observe(sectionCanvas);
    }

    scene.addEventListener('pointerdown', beginCanvasPointer);
    scene.addEventListener('pointermove', moveCanvasPointer);
    scene.addEventListener('pointerup', (e) => endCanvasPointer(e, false));
    scene.addEventListener('pointercancel', (e) => endCanvasPointer(e, true));
    scene.addEventListener('wheel', (e) => {
      e.preventDefault();
      ui.cameraAnim = null;
      ui.cam.zoom = clamp(ui.cam.zoom * Math.exp(-e.deltaY * 0.00105), 0.62, 1.9);
      requestRender();
    }, { passive: false });

    sectionCanvas.addEventListener('pointerdown', (e) => {
      if (e.button !== undefined && e.button !== 0) return;
      const bary = sectionPick(e.clientX, e.clientY);
      if (!bary) return;
      ui.sectionDrag = e.pointerId;
      try { sectionCanvas.setPointerCapture(e.pointerId); } catch (err) { /* noop */ }
      ui.cameraAnim = null;
      setComposition(bary);
    });
    sectionCanvas.addEventListener('pointermove', (e) => {
      if (ui.sectionDrag !== e.pointerId) return;
      const bary = sectionPick(e.clientX, e.clientY);
      if (bary) setComposition(bary);
    });
    const endSectionDrag = (e) => {
      if (ui.sectionDrag !== e.pointerId) return;
      ui.sectionDrag = null;
      try { sectionCanvas.releasePointerCapture(e.pointerId); } catch (err) { /* noop */ }
    };
    sectionCanvas.addEventListener('pointerup', endSectionDrag);
    sectionCanvas.addEventListener('pointercancel', endSectionDrag);

    tempSlider.addEventListener('input', () => {
      setTemperature(parseFloat(tempSlider.value));
    });
    for (const btn of tempPresetButtons) {
      btn.addEventListener('click', () => setTemperature(parseFloat(btn.dataset.temp)));
    }
    compSliders.forEach((slider, i) => {
      slider.addEventListener('input', () => adjustComponent(i, parseFloat(slider.value)));
    });
    for (const btn of compPresetButtons) {
      btn.addEventListener('click', () => {
        setComposition(btn.dataset.comp.split(',').map(Number));
      });
    }
    playBtn.addEventListener('click', togglePlay);

    layerButtons.forEach((btn) => {
      btn.addEventListener('click', () => {
        const key = btn.dataset.layer;
        setLayer(key, !ui.layers[key]);
      });
    });

    toggleInsetBtn.addEventListener('click', () => setInsetOpen(!ui.insetOpen));
    resetViewBtn.addEventListener('click', () => cameraTo(DEFAULT_CAMERA, 550));

    const dialog = $('modelDialog');
    $('openModelBtn').addEventListener('click', () => {
      if (typeof dialog.showModal === 'function') dialog.showModal();
      else dialog.setAttribute('open', '');
    });
    $('closeModelBtn').addEventListener('click', () => dialog.close());
    dialog.addEventListener('click', (e) => {
      if (e.target === dialog) dialog.close();
    });
  }

  // -------------------------------------------------------------------- init
  function init() {
    buildSurface();
    ui.path = M.createCoolingPath(ui.comp);
    ui.state = M.equilibriumAtTemperature(ui.path, ui.T);
    sectionGrid = M.createSectionGrid();
    bindEvents();
    resizeScene();
    if (!ui.insetOpen) {
      insetPanel.classList.add('is-hidden');
      toggleInsetBtn.classList.remove('is-on');
      toggleInsetBtn.setAttribute('aria-pressed', 'false');
    } else {
      resizeSectionCanvas();
    }
    updateAllUI();
    if (ui.insetOpen) updateSectionUI();
    // warm the cut cache for the initial plane
    requestRender();
    requestAnimationFrame(frame);
  }

  // public hook for tests / the curious
  window.__phaseApp = {
    getSnapshot() {
      return {
        T: ui.T,
        comp: ui.comp.slice(),
        state: JSON.parse(JSON.stringify(ui.state)),
        path: {
          type: ui.path.type, field: ui.path.field, primary: ui.path.primary, second: ui.path.second,
          T_liq: ui.path.T_liq, T_hit: ui.path.T_hit, Te: ui.path.Te, totalDuration: ui.path.totalDuration,
          stages: ui.path.stages.map((s) => ({ label: s.label, kind: s.kind, phase: s.phase, start: s.start, end: s.end })),
        },
        anim: Object.assign({}, ui.anim),
        camera: Object.assign({}, ui.cam),
        layers: Object.assign({}, ui.layers),
        insetOpen: ui.insetOpen,
      };
    },
    setTemperature, setComposition, adjustComponent,
    play: togglePlay,
    pause() {
      if (!ui.anim.playing) return;
      ui.anim.playing = false;
      updateStateUI();
    },
    setLayer, setInsetOpen,
    resetCamera() { ui.cam = Object.assign({}, DEFAULT_CAMERA); ui.cameraAnim = null; requestRender(); },
    projectBase(bary) { return projectBase(bary); },
    projectPoint(bary, T) { return projectBary(bary, T); },
    jumpToAnimTime(t) {
      if (!ui.anim.active) { ui.anim.active = true; }
      ui.anim.playing = false;
      applyTimelineAt(t);
      updateAllUI();
      updateSectionUI();
      requestRender();
    },
  };

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();
