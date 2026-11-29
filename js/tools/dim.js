'use strict';
// イラレCAD：寸法ツールと、選択ツールでの寸法の選択・移動
//   1 回目のクリック＝1 点目、2 回目＝2 点目、3 回目＝寸法線の位置（左右に出せば垂直、上下に出せば水平。Shift で斜め）
//   点はアンカーや三面図の角に吸着し、そこにくっつく（形を直すと数値も直る）

// 吸着先：平面図のアンカー（くっつけられる）と、三面図の点
function dimCands() {
  const out = [];
  for (const it of visibleLeaves()) {
    if (!onTop(it)) continue;
    it.subs.forEach((sb, s) => {
      sb.nodes.forEach((n, i) => out.push({ x: n.x, y: n.y, kind: 'アンカー', ref: { k: 'node', id: it.id, s, i } }));
      // 曲線のいちばん外側（左右・上下に出っぱったところ）。形を直すとその出っぱりを追いかける
      for (let i = 0; i < CurveLen.segCount(sb); i++) for (const e of CurveLen.extrema(CurveLen.seg(sb, i)))
        out.push({ x: e.p.x, y: e.p.y, kind: 'いちばん外側', ref: { k: 'ext', id: it.id, s, i, ax: e.ax, sd: e.sd } });
    });
  }
  return out.concat(sheetCands());
}
function dimSnap(p, shift) {
  const cands = dimCands();
  if (shift) return { p, ref: null, viz: null };
  const sn = snapPoint(p, cands);
  const c = cands.find((k) => Math.abs(k.x - sn.p.x) < 1e-9 && Math.abs(k.y - sn.p.y) < 1e-9);
  return { p: sn.p, ref: c ? c.ref : null, viz: sn.viz };
}
// 図面レイヤーに書けるか（ロック中・非表示なら知らせる）
function dimLayerOk() {
  const L = drawingLayer(false);
  if (L && !layerWritable(L)) { toast('図面レイヤーがロック中か非表示です'); return false; }
  return true;
}
function addDim(d) {
  drawingLayer(true).dims.push(d);
  S.dimDraft = null;
  S.selDims = new Set([d.id]);
  render(); commit(); updateUI();
}
Tools.dim = {
  down(e, p) {
    if (!dimLayerOk()) return;
    const dr = S.dimDraft;
    if (dr && dr.b) {
      const pl = dimFromPlace(dr.a, dr.b, p, e.shiftKey);
      addDim({ id: uid(), ...pl, a: dr.a, b: dr.b, ra: stampRef(dr.ra), rb: stampRef(dr.rb) });
      return;
    }
    const q = dimSnap(p, false);
    if (!dr) { S.dimDraft = { a: q.p, ra: q.ref }; return; }
    if (vdist(q.p, dr.a) < 1e-6) return;
    dr.b = q.p; dr.rb = q.ref;
  },
  move() {},
  up() {},
};
// 文書の座標の SVG を、画面（overlay）に重ねるための変形
const docToScrTransform = () => `translate(${view.x} ${view.y}) rotate(${(view.r * 180) / Math.PI}) scale(${view.z})`;
// overlay：作っている途中の寸法と、選んでいる寸法
function dimOverlaySvg(t) {
  let h = '';
  for (const id of S.selDims || []) {
    const f = findDim(id);
    if (f && f.L.visible) h += dimSvg(f.d, f.L.color);
  }
  h += curveDraftSvg(t);
  const dr = t === 'dim' && S.dimDraft;
  if (dr && S.mouse) {
    if (!dr.b) {
      const q = dimSnap(S.mouse, S.keys.shift).p;
      h += `<line x1="${dr.a.x}" y1="${dr.a.y}" x2="${q.x}" y2="${q.y}" stroke="#2f7bff" stroke-width="${1 / view.z}" stroke-dasharray="${4 / view.z} ${3 / view.z}"/>`;
    } else {
      const pl = dimFromPlace(dr.a, dr.b, S.mouse, S.keys.shift);
      h += dimSvg({ id: 'draft', ...pl, a: dr.a, b: dr.b, ra: dr.ra, rb: dr.rb }, '#2f7bff');
    }
    h += `<circle cx="${dr.a.x}" cy="${dr.a.y}" r="${3 / view.z}" fill="#2f7bff"/>`;
    if (dr.b) h += `<circle cx="${dr.b.x}" cy="${dr.b.y}" r="${3 / view.z}" fill="#2f7bff"/>`;
  }
  return h ? `<g transform="${docToScrTransform()}" pointer-events="none">${h}</g>` : '';
}

// 選択ツール：寸法をクリックで選ぶ、ドラッグで寸法線の位置を動かす
(function () {
  const sel = Tools.select, down0 = sel.down, move0 = sel.move, up0 = sel.up;
  sel.down = function (e, p, sp) {
    const hd = !(S.sel.size && (hitBBoxHandle(sp) || hitBBoxRotate(sp))) && hitDim(p);
    if (hd) {
      if (!e.shiftKey) S.sel.clear();
      if (!S.selDims) S.selDims = new Set();
      if (e.shiftKey && S.selDims.has(hd.d.id)) S.selDims.delete(hd.d.id);
      else { if (!e.shiftKey) S.selDims.clear(); S.selDims.add(hd.d.id); }
      S.drag = { type: 'dimMove', id: hd.d.id, moved: false, s: sp };
      return;
    }
    if (!e.shiftKey && S.selDims) S.selDims.clear();
    down0.call(this, e, p, sp);
  };
  sel.move = function (e, p, sp) {
    const d = S.drag;
    if (d.type !== 'dimMove') return move0.call(this, e, p, sp);
    if (!d.moved && Math.hypot(sp.x - d.s.x, sp.y - d.s.y) < 3) return;
    d.moved = true;
    const f = findDim(d.id);
    if (!f) return;
    if (f.d.type === 'len' || f.d.type === 'rad') { moveCurveDim(f.d, p); renderArt(); return; }
    const g = dimGeom(f.d), dm = f.d;
    if (dm.dir === 'h') dm.off = p.y - g.a.y;
    else if (dm.dir === 'v') dm.off = p.x - g.a.x;
    else { const u = vsub(g.b, g.a), l = vlen(u) || 1; dm.off = ((p.x - g.a.x) * -u.y + (p.y - g.a.y) * u.x) / l; }
    renderArt();
  };
  sel.up = function (e, p, sp) {
    const d = S.drag;
    if (d.type !== 'dimMove') return up0.call(this, e, p, sp);
    if (d.moved) commit();
  };
})();

// ================= 曲線の長さ・R/φ のツール =================
// マウスの近くのアンカー（平面図の上のパスだけ）
function anchorAt(p) {
  const T = tol() * 1.6;
  let best = null;
  for (const it of visibleLeaves()) {
    if (!onTop(it)) continue;
    it.subs.forEach((sb, s) => sb.nodes.forEach((n, i) => { const d = vdist(n, p); if (d <= T && (!best || d < best.d)) best = { it, s, i, d }; }));
  }
  return best;
}
// マウスの近くのパスの線：{ it, s, seg, t, d, pt }
function pathAt(p) {
  const T = tol() * 1.6;
  let best = null;
  for (const it of visibleLeaves()) {
    if (!onTop(it)) continue;
    const n = Geo.nearest(it, p);
    if (n && n.seg >= 0 && n.d <= T && (!best || n.d < best.d)) best = { it, ...n };
  }
  return best;
}
const nodeRefOf = (it, s, i) => ({ k: 'node', id: it.id, s, i });
// 区間の線とマウスの距離
function lenSectionDist(d, m) {
  const g = lenGeom(d);
  if (!g.ok) return Infinity;
  const pts = CurveLen.polyline(g.sb, g.segs, 12);
  let best = Infinity;
  for (let k = 0; k + 1 < pts.length; k++) best = Math.min(best, segDist(m, pts[k], pts[k + 1]));
  return best;
}
// 作っている途中の長さの寸法（閉じたパスでは、マウスに近いほうの回りを測る）
function lenDraftDim(dr, m) {
  let d = { id: 'draft', type: 'len', ra: dr.ra, rb: dr.whole ? null : dr.rb, whole: !!dr.whole, off: 0 };
  if (!d.whole && dr.ra.i !== dr.rb.i) {
    const A = findNodeRef(d.ra);
    if (A && A.it.subs[A.s].closed) { const d2 = { ...d, ra: dr.rb, rb: dr.ra }; if (lenSectionDist(d2, m) < lenSectionDist(d, m)) d = d2; }
  }
  const g = lenGeom(d);
  if (g.ok) { const w = vsub(m, g.mid); d.off = w.x * g.nrm.x + w.y * g.nrm.y; }
  return d;
}
function radDraftDim(dr, m) {
  const d = { id: 'draft', type: 'rad', ra: dr.ra, dia: dr.dia, ang: 0, ext: 0 };
  const g = radGeom(d);
  if (g.ok) { const v = vsub(m, g.c), l = vlen(v); if (l > 1e-6) { d.ang = Math.atan2(v.y, v.x); d.ext = l - g.r; } }
  return d;
}
// 置く：参照に目印を付けて、切れたときのための位置と数値も覚える
function placeCurveDim(d) {
  const g = d.type === 'len' ? lenGeom(d) : radGeom(d);
  if (!g.ok) return;
  const out = { ...d, id: uid(), ra: stampRef({ ...d.ra }), at: g.lab, val: g.len };
  if (d.rb) out.rb = stampRef({ ...d.rb });
  addDim(out);
}
Tools.dimLen = {
  down(e, p) {
    if (!dimLayerOk()) return;
    const dr = S.dimDraft;
    if (dr && dr.ready) { placeCurveDim(lenDraftDim(dr, p)); return; }
    const an = anchorAt(p);
    if (!dr) {
      if (an) { S.dimDraft = { kind: 'len', ra: nodeRefOf(an.it, an.s, an.i) }; drawOverlay(); return; }
      const pa = pathAt(p);
      if (pa) { S.dimDraft = { kind: 'len', ra: nodeRefOf(pa.it, pa.s, 0), whole: true, ready: true }; drawOverlay(); return; }
      toast('パスの線（全体の長さ）か、アンカー（区間の長さ）をクリックしてください');
      return;
    }
    if (!an || an.it.id !== dr.ra.id || an.s !== dr.ra.s) { toast('同じパスのアンカーをクリックしてください'); return; }
    if (an.i === dr.ra.i && !an.it.subs[an.s].closed) return;
    dr.rb = nodeRefOf(an.it, an.s, an.i); dr.ready = true;
    drawOverlay();
  },
  move() {},
  up() {},
};
Tools.dimRad = {
  down(e, p) {
    if (!dimLayerOk()) return;
    const dr = S.dimDraft;
    if (dr && dr.kind === 'rad') { placeCurveDim(radDraftDim(dr, p)); return; }
    const pa = pathAt(p);
    if (!pa) { toast('円や円弧の線をクリックしてください'); return; }
    const sb = pa.it.subs[pa.s];
    const circle = !e.shiftKey && CurveLen.circleOf(sb), arc = CurveLen.arcFit(CurveLen.seg(sb, pa.seg));
    if (!circle && !arc) { toast('ここは円弧ではありません（円・角丸の角・円弧をクリック）'); return; }
    S.dimDraft = { kind: 'rad', ra: nodeRefOf(pa.it, pa.s, pa.seg), dia: !!circle };
    drawOverlay();
  },
  move() {},
  up() {},
};
// overlay：作っている途中の曲線の寸法（青）
function curveDraftSvg(t) {
  const dr = S.dimDraft, m = S.mouse, B = '#2f7bff';
  if (!dr || !m) return '';
  if (t === 'dimLen') {
    if (dr.ready) return lenSvg(lenDraftDim(dr, m), B);
    const A = findNodeRef(dr.ra);
    return A ? `<circle cx="${A.n.x}" cy="${A.n.y}" r="${3 / view.z}" fill="${B}"/>` : '';
  }
  if (t === 'dimRad' && dr.kind === 'rad') return radSvg(radDraftDim(dr, m), B);
  return '';
}
