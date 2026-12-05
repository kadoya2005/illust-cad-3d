'use strict';
// イラレCAD：面の厚み（線を引き上げた面・線の回転体に、厚みを付けて立体にする）
//   it.thick = { t, side }   t：厚み（mm）、side：1＝表の側（線の進む向きの左）、-1＝裏の側、0＝両側に半分ずつ
//   線を厚みの分だけずらして閉じた輪にし、それを押し出す・回す（元の線はそのまま。直すと形も直る）
//   操作：正面図・側面図の元の向き（回していないとき）で面をダブルクリック → 緑の矢印 → 引くと厚み（Alt で両側）
//         パネルの「面の厚み」でも入れられる

// 厚みのない面（線を引き上げた・線を回した）か（厚みを付けたものも含む）
const isSurface = (it) => !!(it && !isGroup(it) && (extrudeOf(it) || (typeof isRevolve === 'function' && isRevolve(it)))
  && !it.subs.some((sb) => sb.closed && sb.nodes.length >= 3) && it.subs.some((sb) => !sb.closed && sb.nodes.length >= 2));
const surfThick = (it) => (it && it.thick && it.thick.t > 0 && isSurface(it) ? it.thick : null);

// 開いたサブパスを、厚みの分ずらして閉じた輪にする（角は少しとがらせて合わせる）
function thickRingSubs(it) {
  const th = it.thick, out = [];
  const offA = th.side === 0 ? th.t / 2 : th.side > 0 ? th.t : 0, offB = th.side === 0 ? -th.t / 2 : th.side > 0 ? 0 : -th.t;
  for (const sb of it.subs) {
    if (sb.closed || sb.nodes.length < 2) continue;
    const pts = [];
    for (const p of polyFromSub(sb)) if (!pts.length || vdist(p, pts[pts.length - 1]) > 1e-6) pts.push(p);
    if (pts.length < 2) continue;
    const ns = [];
    for (let i = 0; i + 1 < pts.length; i++) { const v = vsub(pts[i + 1], pts[i]), l = vlen(v) || 1; ns.push(P(-v.y / l, v.x / l)); }
    const vn = pts.map((_, i) => {
      if (i === 0) return ns[0];
      if (i === pts.length - 1) return ns[ns.length - 1];
      const a = ns[i - 1], b = ns[i], m = P(a.x + b.x, a.y + b.y), l = vlen(m);
      if (l < 1e-9) return b;
      const u = P(m.x / l, m.y / l), k = 1 / Math.max(0.25, u.x * b.x + u.y * b.y);   // 角のずれ（とがりすぎないように 4 倍まで）
      return P(u.x * k, u.y * k);
    });
    const A = pts.map((p, i) => vadd(p, vmul(vn[i], offA))), B = pts.map((p, i) => vadd(p, vmul(vn[i], offB)));
    out.push({ closed: true, nodes: [...A, ...B.reverse()].map((p) => ({ x: p.x, y: p.y, hin: null, hout: null, smooth: false })) });
  }
  return out;
}
// 厚みを付けた形の三角形（solidTriangles から呼ぶ）
function thickTriangles(it) {
  const tmp = { ...it, id: it.id + '#thick', subs: thickRingSubs(it), thick: null };   // 回転体の覚えておく形は、元の線と分ける
  if (it.rev) { const ax = revAxis(it); tmp.rev = { ...it.rev, mode: 'abs', a: ax.a, b: ax.b }; }   // 軸は元の線のまま
  return solidTriangles(tmp);
}

// ---- パネル：面の厚み ----
const selectedSurfaces = () => leaves(selectedTops().map((t) => t.node)).filter(isSurface);
function setSurfaceThickness(t) {
  const ls = selectedSurfaces();
  if (!ls.length) { toast('線を引き上げた面か、線の回転体を選んでください'); return; }
  if (t > 0 && refuseTop(ls, '面の厚み')) return;
  for (const it of ls) { if (t > 0) it.thick = { t, side: it.thick ? it.thick.side : 1 }; else delete it.thick; }
  render(); commit(); updateUI();
}

// ---- 正面図・側面図：ダブルクリックで緑の矢印、引いて厚み ----
// 画面の点 q の面の点と、厚みを付ける向き（表の側）：{ id, view, w（3D の点）, n（3D の向き） }
function thickPick(viewId, q) {
  const vw = V3.views[viewId], r = vw.box.getBoundingClientRect();
  const rc = new THREE.Raycaster();
  rc.setFromCamera(new THREE.Vector2((q.x / r.width) * 2 - 1, -(q.y / r.height) * 2 + 1), vw.camera);
  const hit = rc.intersectObjects([...V3.meshes.values()].map((m) => m.mesh), false)[0];
  let it, W;
  if (hit) {
    const f = findItem(hit.object.userData.id);
    it = f && f.item;
    W = fromThree(hit.point);
  }
  // 当たらない・面でないとき：画面の上で近い面を探す（真横から見た面は線に見えて、当たらないため）
  if (!it || !isSurface(it)) {
    const nb = thickNearSurface(viewId, q);
    if (nb) { it = nb.it; W = nb.w; }
    else if (it) return { err: 'notSurface' };
    else return null;
  }
  let p2, map;
  if (isRevolve(it)) {
    const fr = revolveTriangles(it).frame;
    if (!fr) return null;
    const v = [W.x - fr.A3[0], W.y - fr.A3[1], W.z - fr.lift - fr.A3[2]], dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
    const s = dot(v, fr.D3), rv = [v[0] - fr.D3[0] * s, v[1] - fr.D3[1] * s, v[2] - fr.D3[2] * s];
    const o = Math.hypot(rv[0], rv[1], rv[2]), th = Math.atan2(dot(rv, fr.E2), dot(rv, fr.E1));
    p2 = P(fr.a0.x + fr.d.x * s + fr.pp.x * o, fr.a0.y + fr.d.y * s + fr.pp.y * o);
    const R = [Math.cos(th) * fr.E1[0] + Math.sin(th) * fr.E2[0], Math.cos(th) * fr.E1[1] + Math.sin(th) * fr.E2[1], Math.cos(th) * fr.E1[2] + Math.sin(th) * fr.E2[2]];
    map = (n) => { const ns = n.x * fr.d.x + n.y * fr.d.y, no = n.x * fr.pp.x + n.y * fr.pp.y; return [fr.D3[0] * ns + R[0] * no, fr.D3[1] * ns + R[1] * no, fr.D3[2] * ns + R[2] * no]; };
  } else {
    const pl = planeOf(it), v = [W.x - pl.o[0], W.y - pl.o[1], W.z - pl.o[2]];
    p2 = P(v[0] * pl.u[0] + v[1] * pl.u[1] + v[2] * pl.u[2], v[0] * pl.v[0] + v[1] * pl.v[1] + v[2] * pl.v[2]);
    map = (n) => [pl.u[0] * n.x + pl.v[0] * n.y, pl.u[1] * n.x + pl.v[1] * n.y, pl.u[2] * n.x + pl.v[2] * n.y];
  }
  const nr = Geo.nearest(it, p2);
  if (!nr || nr.seg < 0) return null;
  const tg = CurveLen.d1(Geo.seg(it.subs[nr.s], nr.seg), Math.min(0.999, Math.max(0.001, nr.t))), l = Math.hypot(tg.x, tg.y) || 1;
  const n3 = map(P(-tg.y / l, tg.x / l)), nl = Math.hypot(n3[0], n3[1], n3[2]) || 1;
  return { id: it.id, view: viewId, w: W, n: { x: n3[0] / nl, y: n3[1] / nl, z: n3[2] / nl } };
}
// 画面の点 q から 6px 以内にある面（三角形の辺・中）：{ it, w（3D の点） }
function thickNearSurface(viewId, q) {
  let best = null, bd = 6;
  for (const it of visibleSolids()) {
    if (!isSurface(it)) continue;
    for (const t of solidTriangles(it)) {
      const W3 = t.map((p) => ({ x: p[0], y: -p[1], z: p[2] })), S2 = W3.map((w) => localToViewW(viewId, w));
      for (let k = 0; k < 3; k++) {
        const a = S2[k], b = S2[(k + 1) % 3], ab = vsub(b, a), L2 = ab.x * ab.x + ab.y * ab.y;
        const u = L2 > 1e-9 ? Math.max(0, Math.min(1, ((q.x - a.x) * ab.x + (q.y - a.y) * ab.y) / L2)) : 0;
        const d = vdist(q, vadd(a, vmul(ab, u)));
        if (d < bd) {
          bd = d;
          const A = W3[k], B = W3[(k + 1) % 3];
          best = { it, w: { x: A.x + (B.x - A.x) * u, y: A.y + (B.y - A.y) * u, z: A.z + (B.z - A.z) * u } };
        }
      }
    }
  }
  return best;
}
const THICK_ARROW_PX = 36;
// 矢印の画面の位置：{ b（根元）, t（先） }
function thickArrowScr(a) {
  const k = THICK_ARROW_PX / vScale(a.view);
  return { b: localToViewW(a.view, a.w), t: localToViewW(a.view, { x: a.w.x + a.n.x * k, y: a.w.y + a.n.y * k, z: a.w.z + a.n.z * k }) };
}
// ダブルクリック：面なら選んで矢印を出す
function thickDblClick(viewId, q) {
  const a = thickPick(viewId, q);
  if (!a) return;
  if (a.err) { toast('面の厚みは、線を引き上げた面か、線の回転体をダブルクリックして付けます'); return; }
  const s = thickArrowScr(a);
  if (vdist(s.b, s.t) < 10) { toast(`この図では面が正面を向いているので、${viewId === 'viewFront' ? '側面図' : '正面図'}でダブルクリックしてください`); return; }
  const f = findItem(a.id);
  S.sel.clear(); selectNode(f.item, false);
  V3.thick = a;
  render(); updateUI();
}
// overlay：緑の矢印（引いている間は太く）
function thickArrowSvg(viewId) {
  const a = V3.thick;
  if (!a || a.view !== viewId) return '';
  if (isRotated(viewId) || !S.sel.has(a.id) || !findItem(a.id)) { V3.thick = null; return ''; }
  const { b, t } = thickArrowScr(a), u = vmul(vsub(t, b), 1 / (vdist(b, t) || 1)), nrm = P(-u.y, u.x);
  const w = a.active ? 3 : 2, hd = vadd(t, vmul(u, 10));
  return `<line x1="${b.x}" y1="${b.y}" x2="${t.x}" y2="${t.y}" stroke="${COL_MOVE}" stroke-width="${w}"/>`
    + `<path d="M${hd.x} ${hd.y}L${t.x + nrm.x * 6} ${t.y + nrm.y * 6}L${t.x - nrm.x * 6} ${t.y - nrm.y * 6}Z" fill="${COL_MOVE}" stroke="#fff" stroke-width="1"/>`
    + `<circle cx="${b.x}" cy="${b.y}" r="3" fill="${COL_MOVE}"/>`;
}
// 矢印をつかんだか → ドラッグの情報
function thickHit(viewId, q) {
  const a = V3.thick;
  if (!a || a.view !== viewId) return null;
  const { b, t } = thickArrowScr(a);
  if (segDist(q, b, vadd(t, vmul(vsub(t, b), 10 / (vdist(b, t) || 1)))) > 9) return null;
  const it = findItem(a.id).item, L = vdist(b, t);
  if (typeof refuseTop === 'function' && refuseTop([it], '面の厚み')) return null;
  a.active = true;
  return { type: 'thick', id: a.id, s: q, u: vmul(vsub(t, b), 1 / L), pxPerMm: L / (THICK_ARROW_PX / vScale(viewId)), orig: it.thick ? { ...it.thick } : null, moved: false };
}
function thickMove(d, q, e) {
  if (!d.moved && vdist(q, d.s) < 3) return '';
  d.moved = true;
  const it = findItem(d.id).item;
  let dl = ((q.x - d.s.x) * d.u.x + (q.y - d.s.y) * d.u.y) / d.pxPerMm;   // 矢印の向きに何 mm 引いたか
  const step = e.shiftKey ? 1 : 0.1;
  dl = Math.round(dl / step) * step;
  if (Math.abs(dl) < 1e-9) { delete it.thick; render(); return '厚み 0 mm'; }
  it.thick = e.altKey ? { t: Math.abs(dl) * 2, side: 0 } : { t: Math.abs(dl), side: dl > 0 ? 1 : -1 };
  render();
  return `厚み ${r2(it.thick.t)} mm${e.altKey ? '（両側）' : dl > 0 ? '' : '（反対側）'}`;
}
function thickEnd(d, cancel) {
  if (V3.thick) V3.thick.active = false;
  const it = findItem(d.id) && findItem(d.id).item;
  if (!it) return;
  if (cancel) { if (d.orig) it.thick = d.orig; else delete it.thick; render(); return; }
  if (d.moved) { render(); commit(); updateUI(); }
}
