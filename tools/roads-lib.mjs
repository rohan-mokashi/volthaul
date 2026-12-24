// Highway network building shared by build-data.mjs (India) and build-region.mjs (other regions).
//
// Input: Overpass tiles t_<lat>_<lng>.json, each "out skel geom" of motorways, an "out count" marker, then trunks.
// Output lines: [[cls, lat0, lng0, dlat1, dlng1, ...], ...] in 1e-4 degree integers, simplified but keeping every junction.
// cls: 1 motorway, 2 trunk, 3 gap connector (added where a dead end stops near another road it cannot reach directly).
import fs from 'node:fs';
import path from 'node:path';
import { latLngToCell, isValidCell } from 'h3-js';

export const hav = (a, b) => { const r = Math.PI / 180, x = Math.sin((b[0] - a[0]) * r / 2) ** 2 + Math.cos(a[0] * r) * Math.cos(b[0] * r) * Math.sin((b[1] - a[1]) * r / 2) ** 2; return 12742 * Math.asin(Math.sqrt(x)); };

// polygon test against Natural Earth country rings, with a buffer in degrees
export function countryTest(features, buffer = .3) {
  const rings = features.flatMap(f => (f.geometry.type === 'Polygon' ? [f.geometry.coordinates] : f.geometry.coordinates).map(p => p[0]));
  const boxes = rings.map(r => { let a = 180, b = 90, c = -180, d = -90; for (const [x, y] of r) { a = Math.min(a, x); b = Math.min(b, y); c = Math.max(c, x); d = Math.max(d, y); } return [a, b, c, d]; });
  const inside = (la, ln) => rings.some((r, k) => { const bx = boxes[k]; if (ln < bx[0] || ln > bx[2] || la < bx[1] || la > bx[3]) return false; let c = false; for (let i = 0, j = r.length - 1; i < r.length; j = i++) { const [xi, yi] = r[i], [xj, yj] = r[j]; if ((yi > la) !== (yj > la) && ln < (xj - xi) * (la - yi) / (yj - yi) + xi) c = !c; } return c; });
  const offs = [[0, 0], [buffer, 0], [-buffer, 0], [0, buffer], [0, -buffer]];
  return ([la, ln]) => offs.some(([a, b]) => inside(la + a, ln + b));
}

export function readTiles(dir) {
  const ways = new Map();
  for (const f of fs.readdirSync(dir).filter(f => /^t_.*\.json$/.test(f))) {
    let j; try { j = JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8')); } catch { console.warn('bad tile', f); continue; }
    let cls = 1;
    for (const e of j.elements) {
      if (e.type === 'count') { cls = 2; continue; }
      if (e.type !== 'way' || !e.geometry) continue;
      const prev = ways.get(e.id);
      if (!prev || prev.cls > cls) ways.set(e.id, { cls, pts: e.geometry.filter(Boolean).map(p => [p.lat, p.lon]) });
    }
  }
  return ways;
}

function Heap() { this.a = []; }
Heap.prototype.push = function (p, v) { const a = this.a; a.push([p, v]); let i = a.length - 1; while (i) { const j = (i - 1) >> 1; if (a[j][0] <= a[i][0]) break; [a[i], a[j]] = [a[j], a[i]]; i = j; } };
Heap.prototype.pop = function () { const a = this.a, top = a[0], last = a.pop(); if (a.length) { a[0] = last; let i = 0; for (;;) { const l = 2 * i + 1, r = l + 1; let m = i; if (l < a.length && a[l][0] < a[m][0]) m = l; if (r < a.length && a[r][0] < a[m][0]) m = r; if (m === i) break; [a[i], a[m]] = [a[m], a[i]]; i = m; } } return top; };

// ways: Map id -> {cls, pts:[[lat,lng]...]}; keepWay(pts) decides which ways belong to the region
// opts.tol: simplification tolerance in metres; opts.merge: join ways that meet end to end with nothing else at the joint
export function buildLines(ways, keepWay, {tol = 120, merge = false} = {}) {
  // junctions: any coordinate used by two or more ways, plus every end point
  const key = p => p[0].toFixed(7) + ',' + p[1].toFixed(7);
  const uses = new Map();
  for (const w of ways.values()) new Set(w.pts.map(key)).forEach(k => uses.set(k, (uses.get(k) || 0) + 1));
  const keep = (w, i) => i === 0 || i === w.pts.length - 1 || uses.get(key(w.pts[i])) > 1;
  // Douglas-Peucker in flat-earth metres
  const TOL = tol;
  const dp = pts => {
    if (pts.length < 3) return pts;
    const k = Math.cos(pts[0][0] * Math.PI / 180) * 111320, m = 110540;
    const keepIdx = new Uint8Array(pts.length); keepIdx[0] = keepIdx[pts.length - 1] = 1;
    const stack = [[0, pts.length - 1]];
    while (stack.length) {
      const [a, b] = stack.pop(); let best = -1, bd = 0;
      const ax = pts[a][1] * k, ay = pts[a][0] * m, bx = pts[b][1] * k, by = pts[b][0] * m, dx = bx - ax, dy = by - ay, L = Math.hypot(dx, dy) || 1;
      for (let i = a + 1; i < b; i++) { const d = Math.abs(dy * (pts[i][1] * k - ax) - dx * (pts[i][0] * m - ay)) / L; if (d > bd) { bd = d; best = i; } }
      if (bd > TOL) { keepIdx[best] = 1; stack.push([a, best], [best, b]); }
    }
    return pts.filter((_, i) => keepIdx[i]);
  };
  for (const [id, w] of ways) if (!keepWay(w.pts)) ways.delete(id);   // after counting junctions, as the India build always did
  const lines = [];
  for (const w of ways.values()) {
    if (w.pts.length < 2) continue;
    let out = [], seg = [w.pts[0]];
    for (let i = 1; i < w.pts.length; i++) { seg.push(w.pts[i]); if (keep(w, i)) { const s = dp(seg); out.push(...(out.length ? s.slice(1) : s)); seg = [w.pts[i]]; } }
    lines.push({ cls: w.cls, pts: out });
  }
  uses.clear();
  const q = p => [Math.round(p[0] * 1e4), Math.round(p[1] * 1e4)];
  if (merge) {   // fewer, longer lines: same network, smaller file
    const ek = p => q(p).join(), ends = new Map(), cnt = new Map();
    lines.forEach(l => l.pts.forEach((p, i) => { const k = ek(p); cnt.set(k, (cnt.get(k) || 0) + (i === 0 || i === l.pts.length - 1 ? 1 : 2)); }));
    lines.forEach((l, i) => [0, 1].forEach(e => { const k = ek(e ? l.pts[l.pts.length - 1] : l.pts[0]); (ends.get(k) || ends.set(k, []).get(k)).push(i); }));
    const used = new Uint8Array(lines.length), out = [];
    // the line that continues from joint k, if the joint is just two line ends of the same class
    const other = (k, from) => { if (cnt.get(k) !== 2) return -1; const a = ends.get(k); if (!a || a.length !== 2) return -1; const j = a[0] === from ? a[1] : a[0]; return j === from || used[j] || lines[j].cls !== lines[from].cls ? -1 : j; };
    for (let i = 0; i < lines.length; i++) {
      if (used[i]) continue; used[i] = 1; let pts = lines[i].pts.slice();
      for (const fwd of [true, false]) {
        let from = i;
        for (;;) {
          const k = ek(fwd ? pts[pts.length - 1] : pts[0]), j = other(k, from); if (j < 0) break;
          used[j] = 1; from = j;
          let nx = lines[j].pts; if (ek(nx[0]) !== k) nx = nx.slice().reverse();   // nx now starts at the joint
          pts = fwd ? pts.concat(nx.slice(1)) : nx.slice(1).reverse().concat(pts);
          if (ek(pts[0]) === ek(pts[pts.length - 1])) break;   // closed loop
        }
      }
      out.push({cls: lines[i].cls, pts});
    }
    lines.length = 0; lines.push(...out);
  }
  // gap connectors between dangling ends and nearby roads (motorway slip roads were not downloaded)
  const grid = new Map(), gk = (la, ln) => Math.floor(la * 100) + ':' + Math.floor(ln * 100);
  lines.forEach((l, li) => l.pts.forEach(p => { const k = gk(p[0], p[1]); (grid.get(k) || grid.set(k, []).get(k)).push([p, li]); }));
  const deg = new Map(); lines.forEach(l => l.pts.forEach((p, i) => { const k = q(p).join(); deg.set(k, (deg.get(k) || 0) + (i === 0 || i === l.pts.length - 1 ? 1 : 2)); }));
  let bridges = 0, links = 0;
  // bridging pass: a dead end within 8 km of road it can only reach by a long detour gets a bridge
  // (a highway often changes to an ordinary road for a few km in OpenStreetMap, which we did not download)
  {
    const id = new Map(), V = [], adj = [];
    const vx = p => { const k = q(p).join(); let i = id.get(k); if (i === undefined) { i = V.length; id.set(k, i); V.push(p); adj.push([]); } return i; };
    for (const l of lines) for (let i = 1; i < l.pts.length; i++) { const a = vx(l.pts[i - 1]), b = vx(l.pts[i]); if (a !== b) { const d = hav(l.pts[i - 1], l.pts[i]); adj[a].push(b, d); adj[b].push(a, d); } }
    const vg = new Map(), vk = (la, ln) => Math.floor(la * 20) + ':' + Math.floor(ln * 20);
    V.forEach((p, i) => { const k = vk(p[0], p[1]); (vg.get(k) || vg.set(k, []).get(k)).push(i); });
    const dist = new Map();
    const bounded = (s, lim) => { dist.clear(); dist.set(s, 0); const h = new Heap(); h.push(0, s); while (h.a.length) { const [d, u] = h.pop(); if (d > dist.get(u)) continue; for (let k = 0; k < adj[u].length; k += 2) { const w = adj[u][k], nd = d + adj[u][k + 1]; if (nd < lim && nd < (dist.get(w) ?? Infinity)) { dist.set(w, nd); h.push(nd, w); } } } };
    for (let s = 0; s < V.length; s++) {
      if (adj[s].length !== 2) continue;           // only true dead ends
      bounded(s, 40);
      const [la, ln] = V[s], by = Math.floor(la * 20), bx = Math.floor(ln * 20); let best = -1, bd = 8;
      for (let y = by - 2; y <= by + 2; y++) for (let x = bx - 2; x <= bx + 2; x++) for (const t of vg.get(y + ':' + x) || []) {
        if (t === s) continue; const d = hav(V[s], V[t]); if (d >= bd || d < 0.05) continue;
        const g = dist.get(t); if (g === undefined || g > 3 * d + 3) { bd = d; best = t; }
      }
      if (best >= 0) { lines.push({ cls: 3, pts: [V[s], V[best]] }); adj[s].push(best, bd); adj[best].push(s, bd); bridges++; }
    }
  }
  // short links (under 3 km) from remaining dead ends, e.g. where slip roads are missing
  lines.slice().forEach((l, li) => [l.pts[0], l.pts[l.pts.length - 1]].forEach(end => {
    if (deg.get(q(end).join()) > 1) return;
    let best = null, bd = 3;
    const by = Math.floor(end[0] * 100), bx = Math.floor(end[1] * 100);
    for (let y = by - 3; y <= by + 3; y++) for (let x = bx - 3; x <= bx + 3; x++) for (const [p, lj] of grid.get(y + ':' + x) || []) { if (lj === li) continue; const d = hav(end, p); if (d > 0.001 && d < bd) { bd = d; best = p; } }
    if (best) { lines.push({ cls: 3, pts: [end, best] }); links++; }
  }));
  const enc = lines.map(l => { const a = [l.cls]; let pl = 0, pg = 0; l.pts.forEach(p => { const [la, ln] = q(p); a.push(la - pl, ln - pg); pl = la; pg = ln; }); return a; });
  return { enc, ways: ways.size, bridges, links, points: lines.reduce((a, l) => a + l.pts.length, 0) };
}

// Pre-counted highway km per hexagon, sampled every 1.5 km exactly as the app does (motorway 1, trunk 0.8, connectors 0).
// {res, tail, cells:[delta, km×10, ...]}: each id is its hex string minus `tail` trailing "f"s, read as base 16, sorted, as differences.
export function binLines(enc, RES = 5, per = 10) {   // per: units to the km (10 = steps of 100 m)
  const sums = new Map();
  for (const l of enc) {
    const w = l[0] === 1 ? 1 : l[0] === 2 ? .8 : 0; if (!w) continue;
    const c = []; let la = 0, ln = 0; for (let i = 1; i < l.length; i += 2) { la += l[i]; ln += l[i + 1]; c.push([la / 1e4, ln / 1e4]); }
    for (let i = 1; i < c.length; i++) { const [y0, x0] = c[i - 1], [y1, x1] = c[i]; const L = hav([y0, x0], [y1, x1]), n = Math.max(1, Math.ceil(L / 1.5));
      for (let j = 0; j < n; j++) { const t = (j + .5) / n, h = latLngToCell(y0 + (y1 - y0) * t, x0 + (x1 - x0) * t, RES); sums.set(h, (sums.get(h) || 0) + L / n * w); } }
  }
  const tail = Math.floor(3 * (15 - RES) / 4), suffix = 'f'.repeat(tail), len = 15 - tail;
  const ids = [...sums.keys()].map(h => { if (!h.endsWith(suffix) || h.length !== 15) throw new Error('unexpected cell id ' + h); return [parseInt(h.slice(0, len), 16), h]; }).sort((a, b) => a[0] - b[0]);
  const cells = []; let prev = 0;
  for (const [v, h] of ids) { cells.push(v - prev, Math.round(sums.get(h) * per)); prev = v; }
  let v = 0; for (let i = 0; i < cells.length; i += 2) { v += cells[i]; const h = v.toString(16).padStart(len, '0') + suffix; if (!isValidCell(h) || !sums.has(h)) throw new Error('round trip failed at ' + h); }
  return per === 10 ? { res: RES, tail, cells } : { res: RES, tail, per, cells };
}

// connected pieces of the network, as a sanity report
export function pieces(enc) {
  const par = new Map(), find = k => { let r = k; while (par.get(r) !== r) r = par.get(r); let c = k; while (par.get(c) !== r) { const n = par.get(c); par.set(c, r); c = n; } return r; };
  const add = k => { if (!par.has(k)) par.set(k, k); return k; };
  for (const l of enc) { let la = 0, ln = 0, prev = null; for (let i = 1; i < l.length; i += 2) { la += l[i]; ln += l[i + 1]; const k = add(la + ',' + ln); if (prev) { const a = find(prev), b = find(k); if (a !== b) par.set(a, b); } prev = k; } }
  const size = new Map(); for (const k of par.keys()) { const r = find(k); size.set(r, (size.get(r) || 0) + 1); }
  const s = [...size.values()].sort((a, b) => b - a);
  return { pieces: s.length, largestShare: s[0] / par.size };
}
