'use strict';
// イラレCAD：回転体（断面の線を、軸のまわりにぐるっと回した形。Illustrator の「3D → 回転体」と同じ考え方）
//   it.rev = { mode: 'left' | 'right' | 'abs', a, b, ang }
//     mode 'left' / 'right'：パスの左端（右端）を通る縦の線が軸（形を直しても、いつも端）
//     mode 'abs'：a → b の線が軸（パスの座標。回転体ツールのクリック・ドラッグで決めたもの）
//     ang：回す角度（度、360 で一周。少なければ切り欠きのある形）
//   断面は、パスそのもの（直すと形も直る）。閉じたパスは中の詰まった立体、線（開いたパス）は厚みのない面
//   平面図に描いた断面は、図の上の向きを「上」にして立てる（Illustrator の回転体と同じ）。いちばん下を床（高さ 0）に

const REV_DEFAULT_ANG = 360;
const isRevolve = (it) => !!(it && !isGroup(it) && it.rev && it.subs && it.subs.some((sb) => sb.nodes.length >= 2) && revAxis(it));
// 軸（パスの座標）：{ a, b }
function revAxis(it) {
  const rv = it.rev;
  if (!rv) return null;
  if (rv.mode === 'abs') return rv.a && rv.b && vdist(rv.a, rv.b) > 1e-9 ? { a: rv.a, b: rv.b } : null;
  const bb = Geo.bbox([it]);
  if (!bb) return null;
  const x = rv.mode === 'right' ? bb.x + bb.w : bb.x;
  return { a: P(x, bb.y), b: P(x, bb.y + Math.max(bb.h, 1)) };
}

// 回転体の三角形（solidTriangles と同じ形：[x, -y, z]）。形・軸・置き場所が変わったときだけ作り直す
const REV_CACHE = new Map();
function revolveTriangles(it) {
  const ax = revAxis(it);
  if (!ax) return [];
  const key = JSON.stringify([it.subs, it.rev, it.plane || null, flatOnFloor(it)]);
  const c = REV_CACHE.get(it.id);
  if (c && c.key === key) return c.tris;
  const tris = buildRevolve(it, ax);
  REV_CACHE.set(it.id, { key, tris });
  return tris;
}
function buildRevolve(it, ax) {
  const pl = planeOf(it);
  const len = vdist(ax.a, ax.b);
  let d = P((ax.b.x - ax.a.x) / len, (ax.b.y - ax.a.y) / len);
  // 軸から断面の側を正の向きにする（切り欠きの面の向きがそろうように）
  let pp = P(-d.y, d.x), om = 0;
  for (const sb of it.subs) for (const n of sb.nodes) om += (n.x - ax.a.x) * pp.x + (n.y - ax.a.y) * pp.y;
  if (om < 0) pp = P(-pp.x, -pp.y);
  const W = (p) => { const w = toWorld(pl, p); return [w.x, w.y, w.z]; };
  const sub3 = (p, q) => [p[0] - q[0], p[1] - q[1], p[2] - q[2]];
  const n3 = (v) => { const l = Math.hypot(v[0], v[1], v[2]) || 1; return [v[0] / l, v[1] / l, v[2] / l]; };
  let A3, D3, E1, a0 = ax.a;
  if (flatOnFloor(it)) {
    // 平面図に描いた断面：Illustrator と同じく、図の上の向きを「上」にして立てる（軸はまっすぐ上を向く）
    //   軸は、断面の真ん中の高さで軸の線の上にある点を通る
    if (d.y > 0 || (Math.abs(d.y) < 1e-9 && d.x < 0)) d = P(-d.x, -d.y);   // pp はそのまま（断面の側を正に保つ）
    const bb = Geo.bbox([it]), c = P(bb.x + bb.w / 2, bb.y + bb.h / 2), k = (c.x - ax.a.x) * d.x + (c.y - ax.a.y) * d.y;
    a0 = P(ax.a.x + d.x * k, ax.a.y + d.y * k);
    A3 = [a0.x, a0.y, 0]; D3 = [0, 0, 1]; E1 = n3([pp.x, pp.y, 0]);
  } else {
    A3 = W(ax.a); D3 = n3(sub3(W(vadd(ax.a, d)), A3)); E1 = n3(sub3(W(vadd(ax.a, pp)), A3));
  }
  const E2 = [D3[1] * E1[2] - D3[2] * E1[1], D3[2] * E1[0] - D3[0] * E1[2], D3[0] * E1[1] - D3[1] * E1[0]];
  const ang = Math.max(1, Math.min(360, it.rev.ang || REV_DEFAULT_ANG)), full = ang >= 359.999;
  const N = Math.max(12, Math.round((72 * ang) / 360));
  const R = (th) => [Math.cos(th) * E1[0] + Math.sin(th) * E2[0], Math.cos(th) * E1[1] + Math.sin(th) * E2[1], Math.cos(th) * E1[2] + Math.sin(th) * E2[2]];
  // 断面の点 (s：軸に沿った位置, o：軸からの距離) を、角度 th の 3D の点に
  const at = (s, o, th) => { const r = R(th); return [A3[0] + D3[0] * s + r[0] * o, A3[1] + D3[1] * s + r[1] * o, A3[2] + D3[2] * s + r[2] * o]; };
  const ths = []; for (let j = 0; j <= N; j++) ths.push(((ang * j) / N) * (Math.PI / 180));
  const raw = [];   // [a, b, c, 外向き（なければ null）]
  for (const sb of it.subs) {
    if (sb.nodes.length < 2) continue;
    let pts = polyFromSub(sb);
    if (sb.closed && pts.length > 2 && vdist(pts[0], pts[pts.length - 1]) < 1e-9) pts = pts.slice(0, -1);
    const so = pts.map((p) => { const v = vsub(p, a0); return [v.x * d.x + v.y * d.y, v.x * pp.x + v.y * pp.y]; });
    const closed = sb.closed && so.length >= 3;
    // 閉じた断面の向き（(s, o) で反時計回りなら、辺の右側が外）
    let area = 0;
    if (closed) for (let i = 0; i < so.length; i++) { const [x1, y1] = so[i], [x2, y2] = so[(i + 1) % so.length]; area += x1 * y2 - x2 * y1; }
    const sg = area >= 0 ? 1 : -1;
    const segs = closed ? so.length : so.length - 1;
    for (let i = 0; i < segs; i++) {
      const [s1, o1] = so[i], [s2, o2] = so[(i + 1) % so.length];
      const ns = (o2 - o1) * sg, no = -(s2 - s1) * sg;   // 2D の外向き
      for (let j = 0; j < N; j++) {
        const t0 = ths[j], t1 = ths[j + 1];
        const p00 = at(s1, o1, t0), p10 = at(s2, o2, t0), p11 = at(s2, o2, t1), p01 = at(s1, o1, t1);
        let out = null;
        if (closed) { const tm = (t0 + t1) / 2, r = R(tm); out = [D3[0] * ns + r[0] * no, D3[1] * ns + r[1] * no, D3[2] * ns + r[2] * no]; }
        raw.push([p00, p10, p11, out], [p00, p11, p01, out]);
      }
    }
    // 切り欠きの断面（閉じた断面で、一周しないとき）
    if (closed && !full) {
      const cap = triangulateCap(so.map(([s, o]) => P(s, o)), []);
      const tang = (th) => [-Math.sin(th) * E1[0] + Math.cos(th) * E2[0], -Math.sin(th) * E1[1] + Math.cos(th) * E2[1], -Math.sin(th) * E1[2] + Math.cos(th) * E2[2]];
      for (const [th, sgn] of [[ths[0], -1], [ths[N], 1]]) {
        const tg = tang(th), out = [tg[0] * sgn, tg[1] * sgn, tg[2] * sgn];
        for (const [i, j, k] of cap.tris) raw.push([at(cap.pts[i].x, cap.pts[i].y, th), at(cap.pts[j].x, cap.pts[j].y, th), at(cap.pts[k].x, cap.pts[k].y, th), out]);
      }
    }
  }
  // 平面図に描いた断面：いちばん下を床（高さ 0）に
  let lift = 0;
  if (flatOnFloor(it) && raw.length) { let m = Infinity; for (const t of raw) for (let k = 0; k < 3; k++) if (t[k][2] < m) m = t[k][2]; lift = -m; }   // 点が多いので Math.min(...) は使わない
  const out = [];
  for (const [a, b, c, o] of raw) {
    // 外向きがあれば三角形の向きをそろえる（STL で表裏が正しくなるように）
    let tri = [a, b, c];
    if (o) {
      const u = sub3(b, a), v = sub3(c, a), nx = u[1] * v[2] - u[2] * v[1], ny = u[2] * v[0] - u[0] * v[2], nz = u[0] * v[1] - u[1] * v[0];
      if (Math.hypot(nx, ny, nz) < 1e-12) continue;   // 軸の上でつぶれた三角形
      // 出力は [x, -y, z]（y を反転すると表裏も反転する）なので、ここでは逆向きにそろえる
      if (nx * o[0] + ny * o[1] + nz * o[2] > 0) tri = [a, c, b];
    }
    out.push(tri.map((p) => [p[0], -p[1], p[2] + lift]));
  }
  out.frame = { A3, D3, E1, E2, a0, d, pp, lift };   // 面の厚みの矢印で、3D の点を断面の点に戻すのに使う
  return out;
}

// ---- パネル：回転体にする（軸はふつう左端）・角度を変える ----
function setRevolve(ang) {
  const ls = selectedProfileLeaves();
  if (!ls.length) { toast('断面のパスを選んでください（線でも、閉じたパスでも）'); return; }
  if (refuseTop(ls, '回転体')) return;
  const a = isFinite(ang) && ang > 0 ? Math.min(360, ang) : null;
  for (const it of ls) {
    it.rev = it.rev ? { ...it.rev, ang: a || it.rev.ang || REV_DEFAULT_ANG } : { mode: 'left', ang: a || REV_DEFAULT_ANG };
    delete it.x3d;
  }
  render(); commit(); updateUI();
}

// ---- 回転体ツール（平面図）：クリックでその点を通る縦の軸、ドラッグでその向きの軸。Alt+クリックで角度 ----
const revTargets = () => selectedProfileLeaves().filter((it) => flatOnFloor(it));
function applyRevAxis(a, b, ang) {
  const ls = revTargets();
  for (const it of ls) { it.rev = { mode: 'abs', a: P(a.x, a.y), b: P(b.x, b.y), ang: ang || (it.rev && it.rev.ang) || REV_DEFAULT_ANG }; delete it.x3d; }
  return ls.length;
}
Tools.revolve = {
  down(e, p) {
    if (!revTargets().length) {
      toast(selectedProfileLeaves().length ? '正面図・側面図に描いた断面は、パネルの「回転体」で回してください（軸は左端）' : '断面のパスを選んでから、軸をクリック（縦の軸）かドラッグ（その向きの軸）してください');
      return;
    }
    if (e.altKey) {
      const cur = revTargets()[0].rev;
      openDialog({
        title: '回転体',
        fields: [{ id: 'ang', label: '角度', value: fmt(cur ? cur.ang : REV_DEFAULT_ANG), unit: '°（360 で一周）' }],
        copy: false, preview: false,
        apply: (v) => { if (!(v.ang > 0)) return; applyRevAxis(P(p.x, p.y), P(p.x, p.y + 1), Math.min(360, v.ang)); render(); commit(); updateUI(); },
      });
      return;
    }
    S.drag = { type: 'revolve', s: P(p.x, p.y), p: P(p.x, p.y), moved: false };
  },
  move(e, p) {
    const d = S.drag;
    if (!d.moved && vdist(p, d.s) * inputScale() < 3) return;
    d.moved = true;
    let q = P(p.x, p.y);
    if (e.shiftKey) { const ang = snapAngle(Math.atan2(q.y - d.s.y, q.x - d.s.x), Math.PI / 4), l = vdist(q, d.s); q = P(d.s.x + Math.cos(ang) * l, d.s.y + Math.sin(ang) * l); }
    d.p = q;
    drawOverlay();
  },
  up() {
    const d = S.drag;
    const n = d.moved ? applyRevAxis(d.s, d.p) : applyRevAxis(d.s, P(d.s.x, d.s.y + 1));
    if (n) { render(); commit(); updateUI(); }
  },
};
// overlay（平面図）：回転体の軸をオレンジの一点鎖線で（選んでいるもの、と回転体ツールで引いている途中の軸）
function revAxisSvg() {
  const lines = [];
  for (const it of selectedItems()) {
    if (!isRevolve(it) || !flatOnFloor(it)) continue;
    const ax = revAxis(it), bb = Geo.bbox([it]), L = bb ? Math.hypot(bb.w, bb.h) / 2 + 15 : 30;
    lines.push([ax.a, ax.b, L]);
  }
  const d = S.drag;
  if (d && d.type === 'revolve') lines.push(d.moved ? [d.s, d.p, 0] : [d.s, P(d.s.x, d.s.y + 1), 40]);
  if (!lines.length) return '';
  let h = '';
  for (const [a, b, ext] of lines) {
    const l = vdist(a, b) || 1, u = P((b.x - a.x) / l, (b.y - a.y) / l), m = P((a.x + b.x) / 2, (a.y + b.y) / 2);
    const half = Math.max(l / 2, ext);
    const p1 = vadd(m, vmul(u, -half - (ext ? 0 : 0))), p2 = vadd(m, vmul(u, half));
    h += `<line x1="${p1.x}" y1="${p1.y}" x2="${p2.x}" y2="${p2.y}" stroke="${COL_ROT}" stroke-width="${1.4 / view.z}" stroke-dasharray="${10 / view.z} ${3 / view.z} ${2 / view.z} ${3 / view.z}"/>`;
  }
  return `<g transform="${docToScrTransform()}" pointer-events="none">${h}</g>`;
}
