'use strict';
// イラレCAD：上の面のアンカーを独立させた押し出し（ロフトの一歩め。ベジェで立体を描く構想の土台）
//   it.x3d.top：サブパスごとの、上の面のアンカーの列。下の面（it.subs）とアンカーの数・順番が同じ（番号で対応）
//   点は板の座標系：x・y はパスと同じ座標、z は下の面（z0）からの距離（法線の向き）。方向線 hin・hout も同じ 3D
//   top が無いものは今までどおり（上の面＝下の面を h 持ち上げたもの）
//   z を z0 からの距離で持つので、立体を上下に動かしても（z0 が変わっても）上の面はそのまま付いてくる
//   押し出しの高さ h を変えたときは、上の面の全部の点を同じだけ上下させる（斜めにした屋根の形は残る）
//   2D の変形（移動・回転・拡大縮小・リフレクト）は mapItem が上の面の x・y も一緒に変える
//   下の面のアンカーも、板から浮かせられる：アンカーの z（板からの距離、無ければ 0）。上の面があるときだけ使う
//   （どの図からでも 8 つの角を全部動かせるように。2D の道具は z を知らなくてよい）
const nodeZ = (n) => n.z || 0;
function flattenBottom(it) { for (const sb of it.subs) for (const n of sb.nodes) delete n.z; }

const LOFT_STEPS = 16;   // 曲線の辺を、側面で何本の帯に分けるか
const hasTop = (it) => !!(it && !isGroup(it) && it.x3d && it.x3d.top);
// 上の面を独立させられるもの：押し出した形（写真・回転体・折りたたみの面・面の厚みは除く）
const canTop = (it) => !!(it && !isGroup(it) && !it.img && !it.rev && !it.fold && !(typeof surfThick === 'function' && surfThick(it)) && it.x3d && it.x3d.h > 0 && it.subs.some((sb) => sb.nodes.length >= 2));
// 下の面から、上の面を作る（見た目は変わらない）
function makeTop(it) {
  const h = it.x3d.h, c = (p) => (p ? { x: p.x, y: p.y, z: h } : null);
  return it.subs.map((sb) => sb.nodes.map((n) => ({ x: n.x, y: n.y, z: h, hin: c(n.hin), hout: c(n.hout) })));
}
// 上の面（無ければ、下の面を持ち上げたもの）
const topRings = (it) => (hasTop(it) ? it.x3d.top : makeTop(it));
function ensureTop(it) { if (!hasTop(it)) it.x3d = { ...it.x3d, top: makeTop(it) }; return it.x3d.top; }
// 上の面の点 → 3D（世界）の点
function topWorld(it, p) { return solidPoint(it, P(p.x, p.y), it.x3d.z0 + p.z); }
// 世界の動き → 板の座標系の動き（x・y・z）
function localDelta(it, d) {
  const pl = planeOf(it), n = planeNormal(pl);
  return { x: v3dot(d, pl.u), y: v3dot(d, pl.v), z: v3dot(d, n) };
}
// 上の面の点を、関数 f（2D の点 → 2D の点）で写す。z はそのまま
const mapTopPt = (p, f) => { if (!p) return null; const q = f(P(p.x, p.y)); return { x: q.x, y: q.y, z: p.z }; };
function mapTop(it, f) {
  if (!hasTop(it)) return;
  it.x3d = { ...it.x3d, top: it.x3d.top.map((r) => r.map((n) => ({ ...n, ...mapTopPt(n, f), hin: mapTopPt(n.hin, f), hout: mapTopPt(n.hout, f) }))) };
}
// 上の面の高さを k 倍（z0 からの距離）
function scaleTopZ(it, k) {
  if (!hasTop(it) || k === 1) return;
  const s = (p) => (p ? { ...p, z: p.z * k } : null);
  it.x3d = { ...it.x3d, top: it.x3d.top.map((r) => r.map((n) => ({ ...s(n), hin: s(n.hin), hout: s(n.hout) }))) };
}
// 上の面を dz だけ上下させる（押し出しの高さを変えたとき）
function shiftTopZ(it, dz) {
  if (!hasTop(it) || !dz) return;
  const s = (p) => (p ? { ...p, z: p.z + dz } : null);
  it.x3d = { ...it.x3d, top: it.x3d.top.map((r) => r.map((n) => ({ ...s(n), hin: s(n.hin), hout: s(n.hout) }))) };
}
// 押し出しの高さ・底を変える（上の面があれば、高さの差だけ上下させる）
function setX3d(it, z0, h) {
  const old = it.x3d;
  it.x3d = { ...(old || {}), z0, h };
  if (old && old.top) shiftTopZ(it, h - old.h);
}
// 上の面が下の面とアンカーの数で合っているか
function topMatches(it) {
  const t = it.x3d.top;
  return Array.isArray(t) && t.length === it.subs.length && it.subs.every((sb, s) => Array.isArray(t[s]) && t[s].length === sb.nodes.length);
}
// 上の面を動かした立体には使えない操作：知らせて断る（黙って上の面を消さない）
function refuseTop(items, what) {
  if (!items.some(hasTop)) return false;
  toast(`上の面を動かした立体は、まだ${what}に使えません（パネルの「上の面を元に戻す」で戻すと使えます）`);
  return true;
}
// 確定のたびに確かめる：合わなくなった上の面は、黙って消さずに知らせて元に戻す
function loftFix() {
  let lost = 0, other = 0;
  walkNodes((n) => {
    if (!hasTop(n)) return;
    const bad = !topMatches(n);
    if (bad || !canTop(n)) { const x = { ...n.x3d }; delete x.top; n.x3d = x; flattenBottom(n); if (bad) lost++; else other++; }
  });
  if (lost && typeof toast === 'function') toast('上の面のアンカーの数が下の面と合わなくなったので、上の面を元（下の面を持ち上げた形）に戻しました');
  else if (other && typeof toast === 'function') toast('この操作は上の面を動かした立体に使えないので、上の面を元（下の面を持ち上げた形）に戻しました');
}

// ---- 辺の上の点（下は 2D、上は 3D のベジェ） ----
const cubic3 = (a, b, c, d, t) => { const m = 1 - t, A = m * m * m, B = 3 * m * m * t, C = 3 * m * t * t, D = t * t * t; return { x: A * a.x + B * b.x + C * c.x + D * d.x, y: A * a.y + B * b.y + C * c.y + D * d.y, z: A * a.z + B * b.z + C * c.z + D * d.z }; };
const lerp3 = (a, b, t) => ({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t, z: a.z + (b.z - a.z) * t });
// サブパス s の、下と上の対応する点の列（同じ数）。閉じたものは最初の点を繰り返さない
function loftRing(sb, tr) {
  const n = sb.nodes, L = n.length, cnt = sb.closed ? L : L - 1, bot = [], top = [], seg = [];   // seg：その点が乗っている辺の番号
  for (let i = 0; i < cnt; i++) {
    const a = n[i], b = n[(i + 1) % L], ta = tr[i], tb = tr[(i + 1) % L];
    const curved = a.hout || b.hin || ta.hout || tb.hin;
    const steps = curved ? LOFT_STEPS : 1;
    const za = nodeZ(a), zb = nodeZ(b);
    for (let k = 0; k < steps; k++) {
      const t = k / steps, m = 1 - t;
      bot.push({ ...cubicAt(a, a.hout || a, b.hin || b, b, t), z: za * (m * m * m + 3 * m * m * t) + zb * (3 * m * t * t + t * t * t) });
      top.push(cubic3(ta, ta.hout || ta, tb.hin || tb, tb, t));
      seg.push(i);
    }
  }
  if (!sb.closed) { bot.push({ x: n[L - 1].x, y: n[L - 1].y, z: nodeZ(n[L - 1]) }); top.push(tr[L - 1]); seg.push(L - 1); }
  return { bot, top, seg };
}
const pointInRing = (p, r) => { let c = false; for (let i = 0, j = r.length - 1; i < r.length; j = i++) { const a = r[i], b = r[j]; if ((a.y > p.y) !== (b.y > p.y) && p.x < ((b.x - a.x) * (p.y - a.y)) / (b.y - a.y) + a.x) c = !c; } return c; };

// 上の面を独立させた立体の三角形（solidTriangles と同じ形：[x, 奥行き(上が奥), 高さ]）
//   ふた：下の面（平ら）を三角に分け、同じ分け方を上の面にも使う（上下の点は同じ数・同じ順なので、いつも同じ形に決まる）
//   側面：辺ごとの帯を、決まった対角線で三角 2 つに
function loftTriangles(it) {
  const ex = it.x3d, z0 = ex.z0, flat = flatOnFloor(it), out = [], faces = [];   // faces：三角形ごとの面の印 { kind: 'top'|'bot'|'side', s（側面）, seg（側面の辺）, subs（ふた） }
  out.faces = faces;
  const T = (p, z) => { if (flat) return [p.x, -p.y, z]; const w = solidPoint(it, P(p.x, p.y), z); return [w.x, -w.y, w.z]; };
  const B = (p) => T(p, z0 + (p.z || 0)), U = (p) => T(p, z0 + p.z);
  const rings = [];
  it.subs.forEach((sb, s) => {
    if (sb.nodes.length < 2) return;
    const tr = ex.top[s] && ex.top[s].length === sb.nodes.length ? ex.top[s] : makeTop(it)[s];   // 合わないとき（確定の前）は持ち上げた形で
    const r = loftRing(sb, tr);
    if (!sb.closed) {   // 開いたパス：厚みのない面（壁）
      for (let i = 0; i + 1 < r.bot.length; i++) { out.push([B(r.bot[i]), B(r.bot[i + 1]), U(r.top[i + 1])], [B(r.bot[i]), U(r.top[i + 1]), U(r.top[i])]); const f = { kind: 'side', s, seg: r.seg[i] }; faces.push(f, f); }
      return;
    }
    r.s = s;
    if (r.bot.length >= 3) rings.push(r);
  });
  // 外形と穴：ほかの輪にいくつ入っているか（偶数＝外形、奇数＝穴）
  const up = (r) => r.bot.map((p) => P(p.x, -p.y));   // 数学の向き（y 上）
  const U2 = rings.map(up);
  const depth = rings.map((_, i) => U2.reduce((k, o, j) => k + (j !== i && pointInRing(U2[i][0], o) ? 1 : 0), 0));
  const orient = (i, ccw) => {   // 向きをそろえる（上下とも同じように並べ替える）
    const r = rings[i], a = ringArea(U2[i]);
    return (a > 0) === ccw ? { u: U2[i], bot: r.bot, top: r.top, seg: r.seg, s: r.s, rev: false } : { u: U2[i].slice().reverse(), bot: r.bot.slice().reverse(), top: r.top.slice().reverse(), seg: r.seg.slice().reverse(), s: r.s, rev: true };
  };
  rings.forEach((_, i) => {
    if (depth[i] % 2) return;
    const outer = orient(i, true);
    const holes = rings.map((__, j) => j).filter((j) => depth[j] === depth[i] + 1 && pointInRing(U2[j][0], U2[i])).map((j) => orient(j, false));
    const { tris } = triangulateCap(outer.u, holes.map((h) => h.u));
    const allB = [...outer.bot, ...holes.flatMap((h) => h.bot)], allT = [...outer.top, ...holes.flatMap((h) => h.top)];
    const subs = [outer, ...holes].map((r) => r.s), ft = { kind: 'top', subs }, fb = { kind: 'bot', subs };
    for (const [a, b, c] of tris) {
      if (!allB[a] || !allB[b] || !allB[c]) continue;
      out.push([U(allT[a]), U(allT[b]), U(allT[c])]);   // 上の面（上向き）
      out.push([B(allB[a]), B(allB[c]), B(allB[b])]);   // 下の面（下向き）
      faces.push(ft, fb);
    }
    for (const r of [outer, ...holes]) {
      for (let k = 0; k < r.bot.length; k++) {
        const k2 = (k + 1) % r.bot.length;
        const a0 = B(r.bot[k]), b0 = B(r.bot[k2]), a1 = U(r.top[k]), b1 = U(r.top[k2]);
        out.push([a0, b0, b1], [a0, b1, a1]);
        const f = { kind: 'side', s: r.s, seg: r.rev ? r.seg[k2] : r.seg[k] };   // 向きを逆にした輪は、辺の番号を次の点で
        faces.push(f, f);
      }
    }
  });
  return out;
}

// ---- アンカーの追加・削除を上の面にも ----
// 下の面の辺 seg を t で分けたとき、上の面の同じ辺も t で分ける（insertNode から呼ぶ。下を分ける前に）
function topInsert(it, s, seg, t) {
  if (!hasTop(it) || !it.x3d.top[s]) return;
  const top = it.x3d.top.map((r) => r.map((n) => ({ ...n })));
  const r = top[s], L = r.length, a = r[seg], b = r[(seg + 1) % L];
  let nn;
  if (!a.hout && !b.hin) nn = { ...lerp3(a, b, t), hin: null, hout: null };
  else {
    const p0 = a, p1 = a.hout || a, p2 = b.hin || b, p3 = b;
    const q1 = lerp3(p0, p1, t), q2 = lerp3(p1, p2, t), q3 = lerp3(p2, p3, t), r1 = lerp3(q1, q2, t), r2 = lerp3(q2, q3, t), m = lerp3(r1, r2, t);
    a.hout = a.hout ? q1 : null; b.hin = b.hin ? q3 : null;
    nn = { ...m, hin: r1, hout: r2, smooth: true };
  }
  r.splice(seg + 1, 0, nn);
  it.x3d = { ...it.x3d, top };
}
function topRemove(it, s, i) {
  if (!hasTop(it) || !it.x3d.top[s]) return;
  const top = it.x3d.top.map((r) => r.slice());
  top[s].splice(i, 1);
  if (top[s].length < 2) top.splice(s, 1);
  it.x3d = { ...it.x3d, top };
}

// ---- 上の面のアンカーを直す（正面図・側面図・平面図で共通） ----
// S.topSel：Map(id → Set(key))。選んでいる立体の、上の面のアンカー
if (!S.topSel) S.topSel = new Map();
// 上の面のアンカーを動かせる、選んでいる立体
const topEditables = () => selectedItems().filter(canTop);
// 画面の点の一覧：toScreen（世界の点 → 画面の点）、depth（世界の点 → 手前ほど大きい数）
//   which(it)：{ top, bot }（その立体の上の面・下の面のアンカーを出すか）。無ければ上だけ（withBottom で下も）
function topNodeHits(toScreen, depth, withBottom, which) {
  const out = [];
  for (const it of topEditables()) {
    const wh = which ? which(it) : { top: true, bot: !!withBottom };
    if (wh.top) topRings(it).forEach((r, s) => r.forEach((n, i) => {
      const w = topWorld(it, n), q = toScreen(w);
      out.push({ id: it.id, s, i, k: key(s, i), x: q.x, y: q.y, z: depth ? depth(w) : w.z });
    }));
    // 下の面のアンカー（四角）：下の面は板の上の形のままなので、板に沿った向きにだけ動く
    if (wh.bot) it.subs.forEach((sb, s) => sb.nodes.forEach((n, i) => {
      const w = solidPoint(it, P(n.x, n.y), it.x3d.z0 + nodeZ(n)), q = toScreen(w);
      out.push({ id: it.id, s, i, k: 'b' + key(s, i), b: true, x: q.x, y: q.y, z: depth ? depth(w) : w.z });
    }));
  }
  return out;
}
function topNodesSvgFrom(hits) {
  let h = '';
  for (const t of hits) {
    const f = findItem(t.id);
    if (!f) continue;
    const col = f.layer.color, set = S.topSel.get(t.id), on = !!set && set.has(t.k);
    h += t.b ? `<rect x="${t.x - 3}" y="${t.y - 3}" width="6" height="6" fill="${on ? col : '#fff'}" stroke="${col}" stroke-width="1.2"/>`
      : `<circle cx="${t.x}" cy="${t.y}" r="3.5" fill="${on ? col : '#fff'}" stroke="${col}" stroke-width="1.2"/>`;
  }
  return h;
}
// 立体の面（三角形の空間 [x, -y, 高さ] の点 hp の上）→ その面のアンカーの印（上 key・下 'b'+key）
//   上の面を独立させていないものも、同じ形の上の面を仮に作って調べる（見た目の形は同じ）
function faceAnchorKeys(it, hp) {
  if (!canTop(it)) return null;
  const tmp = hasTop(it) ? it : { ...it, x3d: { ...it.x3d, top: makeTop(it) } };
  const tris = loftTriangles(tmp), faces = tris.faces;
  let best = -1, bd = Infinity;
  tris.forEach((t, i) => { const d = triDist(hp, t); if (d < bd) { bd = d; best = i; } });
  if (best < 0 || bd > 2) return null;
  const f = faces[best], ks = new Set();
  if (f.kind === 'side') {
    const L = it.subs[f.s].nodes.length;
    for (const i of [f.seg, (f.seg + 1) % L]) { ks.add(key(f.s, i)); ks.add('b' + key(f.s, i)); }
  } else for (const s of f.subs) it.subs[s].nodes.forEach((_, i) => ks.add((f.kind === 'bot' ? 'b' : '') + key(s, i)));
  return { face: f, keys: ks };
}
// 点と三角形の距離（三角形の中なら平面まで、外ならいちばん近い辺まで）
function triDist(p, [a, b, c]) {
  const sub = (x, y) => [x[0] - y[0], x[1] - y[1], x[2] - y[2]], dot = (x, y) => x[0] * y[0] + x[1] * y[1] + x[2] * y[2];
  const ab = sub(b, a), ac = sub(c, a), ap = sub(p, a);
  const d00 = dot(ab, ab), d01 = dot(ab, ac), d11 = dot(ac, ac), d20 = dot(ap, ab), d21 = dot(ap, ac), den = d00 * d11 - d01 * d01;
  if (Math.abs(den) < 1e-12) return Infinity;
  const v = (d11 * d20 - d01 * d21) / den, w = (d00 * d21 - d01 * d20) / den, u = 1 - v - w;
  if (u >= -1e-6 && v >= -1e-6 && w >= -1e-6) { const q = [a[0] + ab[0] * v + ac[0] * w, a[1] + ab[1] * v + ac[1] * w, a[2] + ab[2] * v + ac[2] * w]; return Math.hypot(...sub(p, q)); }
  const seg = (x, y) => { const xy = sub(y, x), t = Math.max(0, Math.min(1, dot(sub(p, x), xy) / (dot(xy, xy) || 1))); return Math.hypot(...sub(p, [x[0] + xy[0] * t, x[1] + xy[1] * t, x[2] + xy[2] * t])); };
  return Math.min(seg(a, b), seg(b, c), seg(c, a));
}
// クリックした点のアンカー（重なっているものは全部。正面図で手前と奥の角が重なって見えるときは両方）
//   nearOnly(h)：true の立体は、重なった角のうち手前（平面図ではいちばん高い）ものだけ（面を上に向けて回した立体）
function pickTopNodes(hits, q, add, nearOnly) {
  let best = null, bd = 6;
  for (const h of hits) { const d = Math.hypot(h.x - q.x, h.y - q.y); if (d < bd - 1e-9 || (best && Math.abs(d - bd) < 1e-9 && h.z > best.z)) { bd = d; best = h; } }
  if (!best) return false;
  let same = hits.filter((h) => !!h.b === !!best.b && Math.hypot(h.x - best.x, h.y - best.y) < 1.5);   // 上の面と下の面は分ける
  if (nearOnly) {
    const all = hits.filter((h) => Math.hypot(h.x - best.x, h.y - best.y) < 1.5);
    same = same.filter((h) => !nearOnly(h) || all.every((o) => o.id !== h.id || o.z <= h.z + 1e-6));
    if (!same.length) same = [best];
  }
  const allOn = same.every((h) => { const s = S.topSel.get(h.id); return s && s.has(h.k); });
  if (add) {
    for (const h of same) {
      let s = S.topSel.get(h.id); if (!s) S.topSel.set(h.id, (s = new Set()));
      if (allOn) s.delete(h.k); else s.add(h.k);
    }
    return 'toggled';
  }
  if (!allOn) { S.topSel.clear(); for (const h of same) { let s = S.topSel.get(h.id); if (!s) S.topSel.set(h.id, (s = new Set())); s.add(h.k); } }
  return true;
}
// ドラッグを始める：選んでいる上の面（丸）・下の面（四角）のアンカーを、世界の動き w で動かす準備
function startTopDrag() {
  const items = topEditables().filter((it) => S.topSel.has(it.id) && S.topSel.get(it.id).size);
  if (!items.length) return null;
  return { items, snap: new Map(items.map((it) => [it.id, clone({ x3d: it.x3d, subs: it.subs })])), moved: false };
}
// 世界の動き w（[x, y, z]）だけ、選んでいるアンカー（と方向線）を動かす（上の面も下の面も 3D でそのまま）
function applyTopDrag(d, w) {
  for (const it of d.items) {
    const sn = d.snap.get(it.id);
    it.x3d = clone(sn.x3d); it.subs = clone(sn.subs);
    const top = ensureTop(it).map((r) => r.map((n) => ({ ...n })));   // 下の面を動かす前に、上の面を独立させる（上はそのまま残る）
    const set = S.topSel.get(it.id), q = localDelta(it, w);
    const mv = (p) => (p ? { ...p, x: p.x + q.x, y: p.y + q.y, z: p.z + q.z } : null);
    top.forEach((r, s) => r.forEach((n, i) => { if (set.has(key(s, i))) r[i] = { ...mv(n), hin: mv(n.hin), hout: mv(n.hout) }; }));
    it.x3d = { ...it.x3d, top };
    it.subs.forEach((sb, s) => sb.nodes.forEach((n, i) => {
      if (!set.has('b' + key(s, i))) return;
      moveNode(n, q.x, q.y);
      const z = nodeZ(n) + q.z;
      if (Math.abs(z) > 1e-9) n.z = z; else delete n.z;   // 板から浮かせる（上の面があるときだけ形に効く）
    }));
  }
}
function cancelTopDrag(d) { for (const it of d.items) { const sn = d.snap.get(it.id); it.x3d = clone(sn.x3d); it.subs = clone(sn.subs); } }
// 上の面を元に戻す（下の面を持ち上げた形）
function resetTop() {
  const ls = selectedItems().filter(hasTop);
  if (!ls.length) { toast('上の面を動かした立体を選んでください'); return; }
  for (const it of ls) { const x = { ...it.x3d }; delete x.top; it.x3d = x; flattenBottom(it); }
  S.topSel.clear();
  render(); commit();
  toast('上の面を元に戻しました');
}

// ---- 平面図：上の面のアンカー（「平面図で直す面」を「上の面」にしたとき） ----
// 床に平らな立体：「上の面を直す」のときだけ上の面（下の面はいつものパスの道具で）
// 立てた・傾けた立体：上の面（丸）も下の面（四角）も、いつでも。上から見て重なった角は一緒に動く
const planTopWhich = (it) => (flatOnFloor(it) ? { top: !!S.editTop, bot: false } : { top: true, bot: true });
const planTopHits = () => topNodeHits((w) => toScr(P(w.x, w.y)), (w) => w.z, false, planTopWhich);
function planTopSvg() {
  let h = '';
  for (const it of topEditables()) if (hasTop(it) || (flatOnFloor(it) && S.editTop)) h += `<path d="${loftPlanD(it, (p) => toScr(p))}" fill="none" stroke="${findItem(it.id).layer.color}" stroke-width="1"/>`;
  return h + topNodesSvgFrom(planTopHits());
}
function planTopDown(e, p, sp) {
  const r = pickTopNodes(planTopHits(), sp, e.shiftKey, (h) => { const f = findItem(h.id); return !!(f && f.item.faceUp && f.item.faceUp.length); });   // 面を上に向けた立体は、上に見えている角だけ
  if (!r) return false;
  if (r === 'toggled') { drawOverlay(); return true; }
  const d = startTopDrag();
  if (!d) return true;
  S.drag = { type: 'plan3d', kind: 'top', start: p, td: d, moved: false };
  S.activeTool = 'plan3d';
  return true;
}
function planTopMove(d, e, p) {
  let dx = p.x - d.start.x, dy = p.y - d.start.y;
  if (e.shiftKey) { if (Math.abs(dx) > Math.abs(dy)) dy = 0; else dx = 0; }
  applyTopDrag(d.td, [dx, dy, 0]);
  d.tip = `横 ${r2(dx)}　奥行き ${r2(dy)} mm（上から見た動き）`;
}
// 平面図に出す、上の面の輪郭と、上下のアンカーを結ぶ線（真上から見たところ）
function loftPlanD(it, sp) {
  const to = (w) => (sp ? sp(P(w.x, w.y)) : P(w.x, w.y));
  const line = (pts, closed) => pts.map((p, i) => `${i ? 'L' : 'M'}${fmt(p.x)} ${fmt(p.y)}`).join('') + (closed ? 'Z' : '');
  let d = '';
  const top = topRings(it);
  it.subs.forEach((sb, s) => {
    if (sb.nodes.length < 2 || !top[s] || top[s].length !== sb.nodes.length) return;
    const r = loftRing(sb, top[s]);
    d += line(r.top.map((p) => to(topWorld(it, p))), sb.closed);
    sb.nodes.forEach((n, i) => { const a = solidPoint(it, P(n.x, n.y), it.x3d.z0 + nodeZ(n)), b = topWorld(it, top[s][i]); if (Math.hypot(a.x - b.x, a.y - b.y) > 1e-6) d += line([to(a), to(b)], false); });
  });
  return d;
}

// ---- 面ごとの塗りの色 ----
// 側面の色：その辺が始まる下の面のアンカーに n.fc（辺を分けると両方に写る・アンカーを消すと前の辺の色になる）
// 上のふた：it.topFill、下のふた：it.botFill。無い面は it.fill（全体の塗り）。全体の塗りを変えても面ごとの色は残る
const hasFaceCols = (it) => !!(it && it.subs && (it.topFill || it.botFill || it.subs.some((sb) => sb.nodes.some((n) => n.fc))));
function faceColOf(it, f) {
  if (!f) return null;
  if (f.kind === 'side') { const sb = it.subs[f.s], n = sb && sb.nodes[f.seg]; return (n && n.fc) || null; }
  return (f.kind === 'top' ? it.topFill : it.botFill) || null;
}
// 色の付いた三角形：{ tris, cols }（cols[i] は三角形 i の色。面ごとの色が無いものは cols が null で、全体の塗り）
//   形は solidTriangles と同じ（上の面を独立させていないものは、同じ形の上の面を仮に作って面の印を付ける）
function coloredTris(it) {
  if (!canTop(it) || !hasFaceCols(it)) return { tris: solidTriangles(it), cols: null };
  const tmp = hasTop(it) ? it : { ...it, x3d: { ...it.x3d, top: makeTop(it) } };
  const tris = loftTriangles(tmp);
  return { tris, cols: tris.faces.map((f) => faceColOf(it, f)) };
}
// ダイレクト選択ツールで選んでいる面（その面のアンカーが全部選ばれている面）：[{ it, f }]
function selectedFaces() {
  if (S.tool !== 'direct' || !S.topSel || !S.topSel.size) return [];
  const out = [];
  for (const it of selectedItems().filter(canTop)) {
    const set = S.topSel.get(it.id);
    if (!set || !set.size) continue;
    const closed = it.subs.map((sb, s) => s).filter((s) => it.subs[s].closed);
    it.subs.forEach((sb, s) => {
      const L = sb.nodes.length, n = sb.closed ? L : L - 1;
      for (let i = 0; i < n; i++) {
        const j = (i + 1) % L;
        if ([key(s, i), key(s, j), 'b' + key(s, i), 'b' + key(s, j)].every((k) => set.has(k))) out.push({ it, f: { kind: 'side', s, seg: i } });
      }
    });
    if (closed.length) {
      if (closed.every((s) => it.subs[s].nodes.every((_, i) => set.has(key(s, i))))) out.push({ it, f: { kind: 'top', subs: closed } });
      if (closed.every((s) => it.subs[s].nodes.every((_, i) => set.has('b' + key(s, i))))) out.push({ it, f: { kind: 'bot', subs: closed } });
    }
  }
  return out;
}
// 選んでいる面だけに塗りの色を付ける（val が null なら、その面の色を消して全体の塗りに）
function setFaceFill(faces, val) {
  for (const { it, f } of faces) {
    if (f.kind === 'side') { const n = it.subs[f.s].nodes[f.seg]; if (val) n.fc = val; else delete n.fc; }
    else { const k = f.kind === 'top' ? 'topFill' : 'botFill'; if (val) it[k] = val; else delete it[k]; }
  }
}
// 面ごとの色を消して、全部を全体の塗りにする
function clearFaceFills() {
  const ls = selectedItems().filter((it) => hasFaceCols(it) || hasEdgeCols(it));
  if (!ls.length) { toast('面ごと・辺ごとに色を付けた立体を選んでください'); return; }
  for (const it of ls) { delete it.topFill; delete it.botFill; for (const sb of it.subs) for (const n of sb.nodes) { delete n.fc; delete n.ecb; delete n.ect; delete n.ecv; } }
  renderArt(); commit();
  toast('面ごと・辺ごとの色を消して、全体の塗りと線にそろえました');
}

// ---- 辺ごとの線の色 ----
// 辺：{ kind: 'b'（下の辺）| 't'（上の辺）| 'v'（縦の辺）, s, i }。色は下の面のアンカー i に持つ：n.ecb・n.ect（その辺が始まるアンカー）・n.ecv（そのアンカーの縦の辺）
const EDGE_FIELD = { b: 'ecb', t: 'ect', v: 'ecv' };
const hasEdgeCols = (it) => !!(it && it.subs && it.subs.some((sb) => sb.nodes.some((n) => n.ecb || n.ect || n.ecv)));
const edgeColOf = (it, e) => { const n = it.subs[e.s] && it.subs[e.s].nodes[e.i]; return (n && n[EDGE_FIELD[e.kind]]) || null; };
// 立体の辺をすべて
function allEdges(it) {
  const out = [];
  it.subs.forEach((sb, s) => {
    const L = sb.nodes.length, n = sb.closed ? L : L - 1;
    for (let i = 0; i < n; i++) out.push({ kind: 'b', s, i }, { kind: 't', s, i });
    for (let i = 0; i < L; i++) out.push({ kind: 'v', s, i });
  });
  return out;
}
// 辺の両端のアンカーの印（上 key・下 'b'+key）
function edgeKeys(it, e) {
  const L = it.subs[e.s].nodes.length, j = (e.i + 1) % L;
  if (e.kind === 'b') return ['b' + key(e.s, e.i), 'b' + key(e.s, j)];
  if (e.kind === 't') return [key(e.s, e.i), key(e.s, j)];
  return [key(e.s, e.i), 'b' + key(e.s, e.i)];
}
// 辺の上の点（世界の点 {x,y,z}）。曲線は細かく分ける
function edgeWorldPts(it, e) {
  const sb = it.subs[e.s], L = sb.nodes.length, j = (e.i + 1) % L, z0 = it.x3d.z0;
  if (e.kind === 'v') { const n = sb.nodes[e.i]; return [solidPoint(it, P(n.x, n.y), z0 + nodeZ(n)), topWorld(it, topRings(it)[e.s][e.i])]; }
  const N = 24, out = [];
  if (e.kind === 'b') {
    const a = sb.nodes[e.i], b = sb.nodes[j], line = Geo.isLine(sb, e.i), sg = Geo.seg(sb, e.i);
    for (let k = 0; k <= (line ? 1 : N); k++) {
      const t = line ? k : k / N, p = line ? P(a.x + (b.x - a.x) * t, a.y + (b.y - a.y) * t) : cubicAt(...sg, t);
      out.push(solidPoint(it, P(p.x, p.y), z0 + nodeZ(a) + (nodeZ(b) - nodeZ(a)) * t));
    }
    return out;
  }
  const r = topRings(it)[e.s], a = r[e.i], b = r[j], c1 = a.hout || a, c2 = b.hin || b, line = !a.hout && !b.hin;
  const cu = (t, k) => { const u = 1 - t; return u * u * u * a[k] + 3 * u * u * t * c1[k] + 3 * u * t * t * c2[k] + t * t * t * b[k]; };
  for (let k = 0; k <= (line ? 1 : N); k++) { const t = line ? k : k / N; out.push(topWorld(it, { x: cu(t, 'x'), y: cu(t, 'y'), z: cu(t, 'z') })); }
  return out;
}
// 色を付けた辺の線（三角形の空間 [x, -y, 高さ]）：[{ col, pts }]
function edgeColLines(it) {
  if (!canTop(it) || !hasEdgeCols(it)) return [];
  return allEdges(it).map((e) => ({ col: edgeColOf(it, e), e })).filter((x) => x.col)
    .map(({ col, e }) => ({ col, pts: edgeWorldPts(it, e).map((w) => [w.x, -w.y, w.z]) }));
}
// 線分 a-b（三角形の空間）が、色を付けた辺の上にあればその色（真ん中の点の近さで決める）
function edgeColAt(lines, a, b) {
  if (!lines.length) return null;
  const m = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2];
  const ln = Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]), tol = Math.max(0.05, Math.min(0.5, ln * 0.2));
  let best = null, bd = tol;
  for (const l of lines) for (let k = 0; k + 1 < l.pts.length; k++) {
    const p = l.pts[k], q = l.pts[k + 1], pq = [q[0] - p[0], q[1] - p[1], q[2] - p[2]], L2 = pq[0] ** 2 + pq[1] ** 2 + pq[2] ** 2 || 1;
    const t = Math.max(0, Math.min(1, ((m[0] - p[0]) * pq[0] + (m[1] - p[1]) * pq[1] + (m[2] - p[2]) * pq[2]) / L2));
    const d = Math.hypot(m[0] - p[0] - pq[0] * t, m[1] - p[1] - pq[1] * t, m[2] - p[2] - pq[2] * t);
    if (d < bd) { bd = d; best = l.col; }
  }
  return best;
}
// ダイレクト選択ツールで選んでいる辺（両端のアンカーが選ばれている辺）：[{ it, e }]
function selectedEdges() {
  if (S.tool !== 'direct' || !S.topSel || !S.topSel.size) return [];
  const out = [];
  for (const it of selectedItems().filter(canTop)) {
    const set = S.topSel.get(it.id);
    if (!set || !set.size) continue;
    for (const e of allEdges(it)) if (edgeKeys(it, e).every((k) => set.has(k))) out.push({ it, e });
  }
  return out;
}
function setEdgeStroke(edges, val) {
  for (const { it, e } of edges) { const n = it.subs[e.s].nodes[e.i], f = EDGE_FIELD[e.kind]; if (val) n[f] = val; else delete n[f]; }
}
// 画面の点 q の近く（tol px）の辺：toScreen（世界の点 → 画面）、depth（手前ほど大きい）。重なっていれば手前
//   minZ：これより奥の辺は拾わない（面の裏に隠れた辺）
function pickEdge(it, toScreen, depth, q, tol, minZ = -Infinity) {
  let best = null;
  for (const e of allEdges(it)) {
    const ws = edgeWorldPts(it, e), ss = ws.map(toScreen);
    for (let k = 0; k + 1 < ss.length; k++) {
      const p = ss[k], r = ss[k + 1], dx = r.x - p.x, dy = r.y - p.y, L2 = dx * dx + dy * dy;
      const t = L2 < 1e-9 ? 0 : Math.max(0, Math.min(1, ((q.x - p.x) * dx + (q.y - p.y) * dy) / L2));
      const d = Math.hypot(q.x - p.x - dx * t, q.y - p.y - dy * t);
      if (d > tol) continue;
      const w = { x: ws[k].x + (ws[k + 1].x - ws[k].x) * t, y: ws[k].y + (ws[k + 1].y - ws[k].y) * t, z: ws[k].z + (ws[k + 1].z - ws[k].z) * t }, z = depth(w);
      if (z < minZ) continue;
      if (!best || z > best.z + 1e-6 || (Math.abs(z - best.z) <= 1e-6 && d < best.d)) best = { e, d, z };
    }
  }
  return best && best.e;
}
