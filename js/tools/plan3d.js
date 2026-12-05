'use strict';
// イラレCAD：立てた（傾けた）立体を平面図で扱う、と 3D の変形の共通の関数
//   平面図のツールは「平面図の座標＝パスの座標」で動くので、床に平行でないもの（正面図・側面図に描いた・回したもの）は
//   ここで別に扱う：上から見た形で選ぶ・水平に動かす（Alt でコピー）・枠の角の外で縦の軸のまわりに回す・枠の取っ手で伸び縮み
//   3D の変形（平行移動・回転・拡大縮小）は、正面図・側面図と同じ関数を使う（どの図で動かしても同じ結果になるように）
//   伸び縮みは「板の向き u・v と押し出しの向き n が直交のままのときだけ」その比率で、だめなら同じ比率に（ゆがまないように）

// ---- 3D の変形（共通） ----
// 軸 axis（長さ 1）のまわりに ang（ラジアン）回す（ロドリゲスの式）
function v3rotAxis(w, axis, ang) {
  const c = Math.cos(ang), s = Math.sin(ang), k = axis;
  const cr = v3cross(k, w), d = v3dot(k, w);
  return [0, 1, 2].map((i) => w[i] * c + cr[i] * s + k[i] * d * (1 - c));
}
// items を、点 c を通る軸 axis のまわりに ang 回す。2D の形と押し出しはそのまま、置き方（plane）だけ回す
function rotateItemsAxis(items, c, axis, ang) {
  for (const it of items) {
    toPlaneForm(it);
    const pl = it.plane;
    const o = v3add(c, v3rotAxis(v3sub(pl.o, c), axis, ang));
    let u = v3rotAxis(pl.u, axis, ang), v = v3rotAxis(pl.v, axis, ang);
    u = v3mul(u, 1 / v3len(u));
    v = v3sub(v, v3mul(u, v3dot(v, u))); v = v3mul(v, 1 / v3len(v));
    it.plane = { o: tidy(o.map((x) => Math.round(x * 1e9) / 1e9)), u: tidy(u), v: tidy(v) };
    fromPlaneForm(it);
  }
}
// 世界の軸ごとの比率 L（[x, y, z]）で伸ばしても、板の u・v・n が直交のままか
function scaleKeepsShape(items, L) {
  return items.every((it) => {
    const pl = planeOf(it), n = planeNormal(pl);
    const [a, b, c] = [pl.u, pl.v, n].map((w) => [w[0] * L[0], w[1] * L[1], w[2] * L[2]]);
    const eps = 1e-6 * Math.max(...L) ** 2;
    return Math.abs(v3dot(a, b)) < eps && Math.abs(v3dot(a, c)) < eps && Math.abs(v3dot(b, c)) < eps;
  });
}
// 伸ばし方を決める：want（世界の軸ごとの比率）でゆがむなら、それぞれの軸を同じ比率 k に（足りなければ 3 軸とも）
//   free：同じ比率にするとき、比率を合わせる軸（[1,1,0] など。1 の軸だけ k、0 の軸は 1 のまま）。それでもゆがむなら [k,k,k]
function chooseScale(items, want, k, free) {
  if (scaleKeepsShape(items, want)) return { L: want, same: false };
  const L2 = free.map((f) => (f ? k : 1));
  if (scaleKeepsShape(items, L2)) return { L: L2, same: true };
  return { L: [k, k, k], same: true };
}
// items を、点 c を中心に、世界の軸ごとの比率 L で伸ばす（scaleKeepsShape が true のときに呼ぶ）
function scaleItems3d(items, c, L) {
  const M = (w) => w.map((x, i) => c[i] + (x - c[i]) * L[i]);
  const Lv = (w) => w.map((x, i) => x * L[i]);
  for (const it of items) {
    toPlaneForm(it);
    const pl = it.plane, n = planeNormal(pl);
    const lu = Lv(pl.u), lv = Lv(pl.v), su = v3len(lu), sv = v3len(lv), sn = v3len(Lv(n));
    mapItem(it, (p) => P(p.x * su, p.y * sv));
    if (it.x3d) { it.x3d = { ...it.x3d, z0: it.x3d.z0 * sn, h: Math.max(0.1, it.x3d.h * sn) }; scaleTopZ(it, sn); }
    it.plane = { o: tidy(M(pl.o).map((x) => Math.round(x * 1e9) / 1e9)), u: tidy(v3mul(lu, 1 / su)), v: tidy(v3mul(lv, 1 / sv)) };
    fromPlaneForm(it);
  }
}
// 動かす前の形を覚える／戻す（ドラッグのあいだ、始めたときの形から毎回計算する）
const snap3d = (items) => new Map(items.map((it) => [it.id, clone({ subs: it.subs, plane: it.plane || null, fold: it.fold || null, x3d: it.x3d || null })]));
function restore3d(snap) {
  for (const [id, o] of snap) {
    const f = findItem(id); if (!f) continue;
    const it = f.item; it.subs = clone(o.subs);
    for (const k of ['plane', 'fold', 'x3d']) { if (o[k]) it[k] = clone(o[k]); else delete it[k]; }
  }
}

// ---- 平面図で、立てたものを含む選択 ----
const isTilted = (it) => !onTop(it);
const selHasTilted = () => selectedItems().some(isTilted);
// 上から見た範囲（世界の x・y）と高さ
function planRange3d(items) {
  const wr = worldRange(items);
  return wr ? { x: wr.x0, y: wr.y0, w: wr.x1 - wr.x0, h: wr.y1 - wr.y0, z0: wr.z0, z1: wr.z1 } : null;
}
// 上から見た外形（底と天井のすべての点を囲む凸包）。立った板は面が線になるので、面ではなく全体を囲む形で当てる
function tiltFootprint(it) {
  const x = extrudeOf(it), n = planeNormal(planeOf(it)), zs = x ? [x.z0, x.z0 + x.h] : [0];
  const pts = [];
  for (const sb of it.subs) for (const w of subWorldPts(it, sb)) for (const z of zs) pts.push([w.x + n[0] * z, w.y + n[1] * z]);
  if (!pts.length) return null;
  pts.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const cr = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
  const lo = [], up = [];
  for (const q of pts) { while (lo.length >= 2 && cr(lo[lo.length - 2], lo[lo.length - 1], q) <= 1e-9) lo.pop(); lo.push(q); }
  for (let i = pts.length - 1; i >= 0; i--) { const q = pts[i]; while (up.length >= 2 && cr(up[up.length - 2], up[up.length - 1], q) <= 1e-9) up.pop(); up.push(q); }
  const hull = lo.slice(0, -1).concat(up.slice(0, -1));
  const path = new Path2D();
  (hull.length ? hull : pts).forEach((q, i) => (i ? path.lineTo(q[0], q[1]) : path.moveTo(q[0], q[1])));
  path.closePath();
  return path;
}
// 立てたものを、上から見た形でクリックで拾う（見えていて、ロックしていないもの）
let PLAN3D_CTX = null;
function hitTilted(p) {
  if (!PLAN3D_CTX) PLAN3D_CTX = document.createElement('canvas').getContext('2d');
  const ctx = PLAN3D_CTX;
  ctx.lineWidth = tol() * 2;
  let best = null;
  for (const L of doc.layers) {
    if (!layerWritable(L)) continue;
    const walk = (arr) => { for (const n of arr) {
      if (n.hidden || n.locked) continue;
      if (isGroup(n)) { walk(n.children); continue; }
      if (!isTilted(n) || n.img || (n.fold && typeof FOLD_SHOW !== 'undefined' && FOLD_SHOW.has(n.id))) continue;   // 折った箱はいまどおり（展開図で扱う）
      const path = tiltFootprint(n);
      if (!path || (!ctx.isPointInPath(path, p.x, p.y) && !ctx.isPointInStroke(path, p.x, p.y))) continue;
      const z = worldRange([n]).z1;
      if (!best || z > best.z) best = { it: n, z };
    } };
    walk(L.items);
  }
  return best;
}
// 平面図で、選択ツールのクリック：立てたものを選ぶ・動かす・回す・伸ばすなら true（ほかは今までどおり）
function plan3dDown(e, p, sp) {
  // 「上の面を直す」のとき：ダイレクト選択ツールで、上の面のアンカー（丸）をつかむ（loft.js）
  //   立てた・傾けた立体は、いつでも上の面（丸）・下の面（四角）のアンカーをつかめる
  if (effectiveTool(e) === 'direct' && typeof planTopDown === 'function' && planTopDown(e, p, sp)) return true;
  // ダイレクト選択ツール：斜めに寝かせた板の、上から見たアンカー・方向線
  if (effectiveTool(e) === 'direct' && tiltNodeDown(e, p, sp)) return true;
  // 枠（立てたものを含むとき）の取っ手・角の外
  if (S.bbox3d) {
    const hb = hitBBoxHandle(sp);
    if (hb) { startPlan3d('scale', p, e, hb); return true; }
    const rc = hitBBoxRotate(sp);
    if (rc && !hitItem(p) && !hitTilted(p)) { startPlan3d('rotate', p, e, rc); return true; }
  }
  const tl = hitTilted(p), fl = hitItem(p);
  const flZ = fl ? (worldRange([topOf(fl.it)].flatMap((n) => leaves([n]))) || { z1: 0 }).z1 : -Infinity;
  const useT = tl && (!fl || tl.z >= flZ);   // 重なっていたら高いほう（上から見て手前）
  if (useT) {
    if (effectiveTool(e) === 'direct' && !tiltNodesOK(tl.it) && !canTop(tl.it) && !S.tiltHinted) { S.tiltHinted = true; toast('立った板のアンカーは、上から見ると重なって選べないので、正面図・側面図で直してください（平面図では丸ごと動かせます）'); }
    const target = topOf(tl.it), ls = leaves([target]);
    const wasSel = ls.every((it) => S.sel.has(it.id));
    if (e.shiftKey && wasSel) { ls.forEach((it) => S.sel.delete(it.id)); updateUI(); return true; }
    selectNode(target, e.shiftKey || wasSel);
    startPlan3d('move', p, e);
    return true;
  }
  // 立てたものを含む選択で、選んでいる床のものをつかんだ：まとめて 3D で動かす（床のものだけ 2D で動くと、ずれるので）
  if (fl && selHasTilted() && S.sel.has(fl.it.id) && !e.shiftKey) { startPlan3d('move', p, e); return true; }
  return false;
}
function startPlan3d(kind, p, e, handle) {
  const items = expandFoldComps(selectedItems());
  const bb = planRange3d(items);
  if (!bb) return;
  if (kind !== 'move' && !canRotate(items)) { toast('折りたたみの面・回転体は、まだ回したり伸ばしたりできません'); return; }
  S.drag = { type: 'plan3d', kind, start: p, handle, items, bb, snap: snap3d(items), moved: false, dup: false,
    c: [bb.x + bb.w / 2, bb.y + bb.h / 2, (bb.z0 + bb.z1) / 2] };
  S.activeTool = 'plan3d';
}
Tools.plan3d = {
  down() {},
  move(e, p) {
    const d = S.drag;
    let dx = p.x - d.start.x, dy = p.y - d.start.y;
    if (!d.moved && Math.hypot(dx, dy) * view.z < 3) return;
    d.moved = true;
    // Alt を押して動かし始めたら、コピーを動かす（元はそのまま）
    if (d.kind === 'move' && e.altKey && !d.dup && !d.nodes) {
      duplicateInPlace3d(d.items);
      d.items = expandFoldComps(selectedItems()); d.snap = snap3d(d.items); d.dup = true;
    }
    if (d.kind === 'nodes' || d.kind === 'handle') { tiltNodeMove(d, e, p); render(); updateUI(); return; }
    if (d.kind === 'top') { planTopMove(d, e, p); render(); updateUI(); return; }
    restore3d(d.snap);
    if (d.kind === 'move') {
      if (e.shiftKey) { if (Math.abs(dx) > Math.abs(dy)) dy = 0; else dx = 0; }
      translateWorld(d.items, [dx, dy, 0]);
      d.w = [dx, dy, 0];
      d.tip = (d.dup ? 'コピー　' : '') + `横 ${r2(dx)}　奥行き ${r2(dy)} mm`;
    } else if (d.kind === 'rotate') {
      const a0 = Math.atan2(d.start.y - d.c[1], d.start.x - d.c[0]), a1 = Math.atan2(p.y - d.c[1], p.x - d.c[0]);
      let deg = (((a1 - a0) * 180) / Math.PI + 540) % 360 - 180;
      if (e.shiftKey) deg = Math.round(deg / 45) * 45;
      rotateItemsAxis(d.items, d.c, [0, 0, 1], (deg * Math.PI) / 180);
      d.tip = `回転 ${r2(-deg)}°`;   // 平面図は y が下向きなので、画面で反時計回りを + に
    } else {
      // 取っ手：反対側（Alt で真ん中）を中心に、横 x・奥行き y の比率。角の取っ手は Shift で縦横そのまま
      const { bb } = d, h = d.handle;
      let kx = 1, ky = 1, cx = bb.x + bb.w / 2, cy = bb.y + bb.h / 2;
      if (h.includes('e') || h.includes('w')) {
        const right = h.includes('e'), edge = right ? bb.x + bb.w : bb.x;
        if (!e.altKey) cx = right ? bb.x : bb.x + bb.w;
        if (Math.abs(edge - cx) > 1e-9) kx = (edge + dx - cx) / (edge - cx);
      }
      if (h.includes('n') || h.includes('s')) {
        const down = h.includes('s'), edge = down ? bb.y + bb.h : bb.y;
        if (!e.altKey) cy = down ? bb.y : bb.y + bb.h;
        if (Math.abs(edge - cy) > 1e-9) ky = (edge + dy - cy) / (edge - cy);
      }
      if (e.shiftKey && h.length === 2) { const k = Math.max(Math.abs(kx), Math.abs(ky)); kx = k; ky = k; }
      kx = Math.max(0.01, kx); ky = Math.max(0.01, ky);
      const k = h.length === 2 ? Math.max(kx, ky) : h === 'e' || h === 'w' ? kx : ky;
      const ch = chooseScale(d.items, [kx, ky, 1], k, [1, 1, 0]);
      scaleItems3d(d.items, [cx, cy, ch.L[2] !== 1 ? d.c[2] : 0], ch.L);
      const nb = planRange3d(d.items);
      d.tip = `幅 ${r2(nb.w)}　奥行き ${r2(nb.h)} mm` + (ch.same ? '　（傾いているので同じ比率）' : '');
    }
    render(); updateUI();
  },
  up() {
    const d = S.drag;
    if (!d.moved) return;
    if (d.kind === 'move' && d.w) S.lastTransform = { kind: 'move3d', prm: { w: [...d.w] }, copy: d.dup, origin: null };
    render(); commit();
  },
};
// 矢印キー：立てたものを含む選択は、3D で水平に動かす
function nudge3d(dx, dy, dup) {
  let items = expandFoldComps(selectedItems());
  if (dup) { duplicateInPlace3d(items); items = expandFoldComps(selectedItems()); }
  translateWorld(items, [dx, dy, 0]);
  S.lastTransform = { kind: 'move3d', prm: { w: [dx, dy, 0] }, copy: !!dup, origin: null };
  render(); commit();
}

// ---- 斜めに寝かせた板のアンカーを、平面図で直す（ダイレクト選択ツール） ----
//   上から見た動き (dx, dy) を、板の上の動きに戻す：u・v の x・y 成分の 2×2 の逆（行列式＝法線の z 成分）
//   真っすぐ立った板（法線がほぼ水平）は、上から見ると高さのちがうアンカーが重なってどれか決まらないので、直さない（正面図・側面図で）
const TILT_EDIT_MIN = 0.3;   // 法線の z 成分がこれより小さい（約 73° より立っている）板は、平面図でアンカーを直さない
const tiltNodesOK = (it) => isTilted(it) && !it.img && !it.fold && !it.rev && !canTop(it) && Math.abs(planeNormal(planeOf(it))[2]) >= TILT_EDIT_MIN;   // 押し出した立体は loft.js（上下の面のアンカー）で
// 板の上の点（パスの座標）→ 上から見た位置（押し出しの底の面）
function tiltProj(it, p) {
  const w = solidPoint(it, p, it.x3d ? it.x3d.z0 : 0);
  return P(w.x, w.y);
}
// 上から見た動き → 板の上の動き
function tiltLocalDelta(it, dx, dy) {
  const { u, v } = planeOf(it), det = u[0] * v[1] - v[0] * u[1];
  return P((dx * v[1] - v[0] * dy) / det, (u[0] * dy - dx * u[1]) / det);
}
// 上から見たアンカー・方向線の先（選んでいる、直せる板だけ）。{ id, s, i, which（null＝アンカー）, x, y（画面） }
// 平面図で直せる、寝かせた板（見えていて、鍵のかかっていないもの）
function tiltEditables() {
  const out = [];
  for (const L of doc.layers) {
    if (!layerWritable(L)) continue;
    const walk = (arr) => { for (const n of arr) { if (n.hidden || n.locked) continue; if (isGroup(n)) walk(n.children); else if (tiltNodesOK(n)) out.push(n); } };
    walk(L.items);
  }
  return out;
}
//   all：選んでいない板のアンカーも（ダイレクト選択ツールで、イラレのようにアンカーを直接つかむとき）
function tiltNodeHits(all) {
  const out = [];
  for (const it of all ? tiltEditables() : selectedItems()) {
    if (!tiltNodesOK(it)) continue;
    const set = S.sel.get(it.id) || new Set();
    it.subs.forEach((sb, s) => sb.nodes.forEach((n, i) => {
      const a = toScr(tiltProj(it, n));
      out.push({ id: it.id, s, i, which: null, x: a.x, y: a.y, on: set.has(key(s, i)) });
      if (set.has(key(s, i)) && set.size < it.subs.reduce((k, b) => k + b.nodes.length, 0)) {
        for (const w of ['hin', 'hout']) if (n[w]) { const b = toScr(tiltProj(it, n[w])); out.push({ id: it.id, s, i, which: w, x: b.x, y: b.y, ax: a.x, ay: a.y }); }
      }
    }));
  }
  return out;
}
function hitTiltNode(sp) {
  let best = null, bd = 6;
  // 選んでいる板のアンカー・方向線を先に（重なっていたら選んでいるほう）
  for (const h of tiltNodeHits()) { const d = Math.hypot(h.x - sp.x, h.y - sp.y) - (h.which ? 1 : 0); if (d < bd) { bd = d; best = h; } }
  if (best) return best;
  for (const h of tiltNodeHits(true)) { if (h.which) continue; const d = Math.hypot(h.x - sp.x, h.y - sp.y); if (d < bd) { bd = d; best = h; } }
  return best;
}
// 平面図の重ね描き：直せる板の、上から見たアンカーと方向線
function tiltNodesSvg() {
  let h = '';
  for (const t of tiltNodeHits()) {
    const col = findItem(t.id).layer.color;
    if (t.which) h += `<line x1="${t.ax}" y1="${t.ay}" x2="${t.x}" y2="${t.y}" stroke="${col}" stroke-width="1"/><circle cx="${t.x}" cy="${t.y}" r="3.5" fill="${col}" stroke="#fff" stroke-width="1"/>`;
    else h += `<rect x="${t.x - 3}" y="${t.y - 3}" width="6" height="6" fill="${t.on ? col : '#fff'}" stroke="${col}" stroke-width="1"/>`;
  }
  return h;
}
// ダイレクト選択ツールで、上から見たアンカー・方向線をつかむ
function tiltNodeDown(e, p, sp) {
  const h = hitTiltNode(sp);
  if (!h) return false;
  const k = key(h.s, h.i);
  if (!h.which) {
    let set = S.sel.get(h.id);
    if (!set) {   // 選んでいない板のアンカー：そのアンカーだけを選ぶ（Shift で足す）
      if (!e.shiftKey) S.sel.clear();
      S.sel.set(h.id, set = new Set([k]));
      if (e.shiftKey) { updateUI(); return true; }
    } else if (e.shiftKey) { if (set.has(k)) set.delete(k); else set.add(k); if (!set.size) S.sel.delete(h.id); updateUI(); return true; }
    if (!set.has(k) || set.size === findItem(h.id).item.subs.reduce((n, b) => n + b.nodes.length, 0)) { for (const id of [...S.sel.keys()]) if (id !== h.id) S.sel.delete(id); S.sel.set(h.id, new Set([k])); }
  }
  const items = selectedItems().filter(tiltNodesOK);
  S.drag = { type: 'plan3d', kind: h.which ? 'handle' : 'nodes', start: p, hit: h, items, snap: snap3d(items), moved: false };
  S.activeTool = 'plan3d';
  return true;
}
function tiltNodeMove(d, e, p) {
  let dx = p.x - d.start.x, dy = p.y - d.start.y;
  if (e.shiftKey) { if (Math.abs(dx) > Math.abs(dy)) dy = 0; else dx = 0; }
  restore3d(d.snap);
  if (d.kind === 'nodes') {
    for (const it of d.items) {
      const set = S.sel.get(it.id), q = tiltLocalDelta(it, dx, dy);
      it.subs.forEach((sb, s) => sb.nodes.forEach((n, i) => { if (set && set.has(key(s, i))) moveNode(n, q.x, q.y); }));
    }
  } else {
    const it = findItem(d.hit.id).item, n = it.subs[d.hit.s].nodes[d.hit.i], w = d.hit.which, o = w === 'hin' ? 'hout' : 'hin';
    const q = tiltLocalDelta(it, dx, dy);
    n[w] = P(n[w].x + q.x, n[w].y + q.y);
    if (n.smooth && n[o]) {   // なめらかな点：反対側の方向線を、長さはそのままで向きだけ合わせる
      const L = vdist(n, n[o]), dv = vsub(n, n[w]), l = vlen(dv);
      if (l > 1e-9) n[o] = vadd(n, vmul(dv, L / l));
    }
  }
  d.tip = `横 ${r2(dx)}　奥行き ${r2(dy)} mm（上から見た動き）`;
}
