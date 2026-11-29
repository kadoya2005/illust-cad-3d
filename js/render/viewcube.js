'use strict';
// イラレCAD：ビューキューブ（正面図・側面図の右上の「前・右・上」のサイコロ）
//   面をクリック → その向きから見る。角・辺をクリック → 斜めから見る
//   サイコロをドラッグ → 立体を回して見る（Shift で 15° ずつ）
//   下の家のボタン → その図の元の向き（正面図は前、側面図は右）に戻す
//   向きは V3.rot[図]（yaw・pitch）を変えるだけ。ほかの回し方（Shift+Space・回転ビューツール）と同じ
// 座標は three.js の向き：X＝右、Y＝上、Z＝手前（正面図のカメラは +Z の側にある）

const VC = { size: 22, box: 84, hover: {}, drag: null };
// 面：外向きの向き n、面の上の 2 つの向き a（右）・b（上）、名前
const VC_FACES = [
  { n: [0, 0, 1], a: [1, 0, 0], b: [0, 1, 0], name: '前' },
  { n: [0, 0, -1], a: [-1, 0, 0], b: [0, 1, 0], name: '後' },
  { n: [1, 0, 0], a: [0, 0, -1], b: [0, 1, 0], name: '右' },
  { n: [-1, 0, 0], a: [0, 0, 1], b: [0, 1, 0], name: '左' },
  { n: [0, 1, 0], a: [1, 0, 0], b: [0, 0, -1], name: '上' },
  { n: [0, -1, 0], a: [1, 0, 0], b: [0, 0, 1], name: '下' },
];
const vcAdd = (p, q, k = 1) => [p[0] + q[0] * k, p[1] + q[1] * k, p[2] + q[2] * k];
const vcDot = (p, q) => p[0] * q[0] + p[1] * q[1] + p[2] * q[2];
const vcNorm = (p) => { const l = Math.hypot(p[0], p[1], p[2]) || 1; return [p[0] / l, p[1] / l, p[2] / l]; };
const vcCross = (p, q) => [p[1] * q[2] - p[2] * q[1], p[2] * q[0] - p[0] * q[2], p[0] * q[1] - p[1] * q[0]];

// いまの向きのカメラの軸（renderViews の lookAt と同じ決め方）：{ d（カメラへの向き）, x（画面の右）, y（画面の上） }
function vcAxes(rot) {
  const y = (rot.yaw * Math.PI) / 180, p = (rot.pitch * Math.PI) / 180;
  const d = [Math.sin(y) * Math.cos(p), Math.sin(p), Math.cos(y) * Math.cos(p)];
  let up = [0, 1, 0];
  if (Math.abs(rot.pitch) > 89.9) up = [-Math.sin(y) * Math.sign(rot.pitch), 0, -Math.cos(y) * Math.sign(rot.pitch)];
  const x = vcNorm(vcCross(up, d));
  return { d, x, y: vcCross(d, x) };
}
// 見る向き（カメラへの向き）→ yaw・pitch。真上・真下は、いまの yaw を残す
function vcRotOf(dir, cur) {
  const d = vcNorm(dir), pitch = (Math.asin(Math.max(-1, Math.min(1, d[1]))) * 180) / Math.PI;
  if (Math.abs(Math.abs(pitch) - 90) < 1e-6) return { yaw: cur.yaw, pitch: Math.sign(pitch) * 90 };
  const yaw = (((Math.atan2(d[0], d[2]) * 180) / Math.PI) % 360 + 360) % 360;
  return { yaw: Math.round(yaw * 1e6) / 1e6, pitch: Math.round(pitch * 1e6) / 1e6 };
}
// 面を 3×3 に分けたマス（真ん中＝面、角＝角、ほか＝辺）。マスの見る向きは n + i·a + j·b
const VC_CUTS = [-1, -0.42, 0.42, 1];

function drawViewCube(id) {
  const vw = V3.views[id];
  if (!vw) return;
  let svg = vw.box.querySelector('.vcube');
  if (!svg) svg = vcCreate(id, vw.box);
  const rot = V3.rot[id], ax = vcAxes(rot), s = VC.size, c = VC.box / 2;
  const scr = (p) => [c + vcDot(p, ax.x) * s, c - vcDot(p, ax.y) * s];
  const hv = VC.hover[id];
  let h = '';
  const faces = VC_FACES.map((f) => ({ f, depth: vcDot(f.n, ax.d) })).filter((o) => o.depth > 0.02).sort((a, b) => a.depth - b.depth);
  for (const { f, depth } of faces) {
    for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) {
      const u0 = VC_CUTS[i], u1 = VC_CUTS[i + 1], v0 = VC_CUTS[j], v1 = VC_CUTS[j + 1];
      const pts = [[u0, v0], [u1, v0], [u1, v1], [u0, v1]].map(([u, v]) => scr(vcAdd(vcAdd(f.n, f.a, u), f.b, v)));
      const dir = vcAdd(vcAdd(f.n, f.a, i - 1), f.b, j - 1);
      const key = dir.map((k) => Math.round(k)).join(',');
      const on = hv === key, center = i === 1 && j === 1;
      const shade = Math.round(205 + 40 * depth);
      const fill = on ? COL_ROT : `rgb(${shade},${shade},${shade})`;
      h += `<polygon data-dir="${key}" points="${pts.map((q) => q.join(',')).join(' ')}" fill="${fill}" stroke="${center ? '#777' : '#999'}" stroke-width="0.6"/>`;
    }
    if (depth > 0.35) {
      const [tx, ty] = scr(f.n);
      h += `<text x="${tx}" y="${ty + 4}" font-size="11" font-weight="700" text-anchor="middle" fill="#333" pointer-events="none">${f.name}</text>`;
    }
  }
  // 元の向きに戻す（家のボタン）。元の向きのときは薄く
  const home = isRotated(id);
  h += `<g data-home="1" transform="translate(${VC.box - 18} ${VC.box - 4})" opacity="${home ? 1 : 0.35}"><rect x="-2" y="-2" width="18" height="18" rx="3" fill="${hv === 'home' ? COL_ROT : '#2b2b2b'}" stroke="#888"/><path d="M3 8L7 4L11 8M4 7.5V12H10V7.5" fill="none" stroke="#eee" stroke-width="1.3" stroke-linejoin="round" pointer-events="none"/></g>`;
  svg.innerHTML = h;
}
function vcCreate(id, box) {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('class', 'vcube');
  svg.setAttribute('viewBox', `0 0 ${VC.box} ${VC.box + 16}`);
  svg.innerHTML = '';
  const target = (e) => { const el = e.target.closest('[data-dir],[data-home]'); return el ? (el.dataset.home ? 'home' : el.dataset.dir) : null; };
  svg.addEventListener('pointerdown', (e) => {
    e.stopPropagation(); e.preventDefault();
    if (e.button !== 0) return;
    try { svg.setPointerCapture(e.pointerId); } catch (_) { /* つかめなくても動かす */ }
    VC.drag = { id, x: e.clientX, y: e.clientY, o: { ...V3.rot[id] }, moved: false, hit: target(e) };
  });
  svg.addEventListener('pointermove', (e) => {
    e.stopPropagation();
    const d = VC.drag;
    if (!d) { const t = target(e); if (VC.hover[id] !== t) { VC.hover[id] = t; drawViewCube(id); } return; }
    const dx = e.clientX - d.x, dy = e.clientY - d.y;
    if (!d.moved && Math.hypot(dx, dy) < 3) return;
    d.moved = true;
    // ドラッグ：立体を回して見る（Shift+Space と同じ向き。小さいので 1° / px）
    let yaw = d.o.yaw - dx, pitch = d.o.pitch + dy;
    if (e.shiftKey) { yaw = Math.round(yaw / SNAP_DEG) * SNAP_DEG; pitch = Math.round(pitch / SNAP_DEG) * SNAP_DEG; }
    V3.rot[id] = { yaw: ((yaw % 360) + 360) % 360, pitch: Math.max(-90, Math.min(90, pitch)) };
    renderViews();
  });
  const end = (e) => {
    e.stopPropagation();
    const d = VC.drag;
    VC.drag = null;
    if (!d || d.moved) return;
    if (d.hit === 'home') { const v = VIEWS.find((w) => w.id === id); V3.rot[id] = { yaw: v.yaw, pitch: 0 }; }
    else if (d.hit) V3.rot[id] = vcRotOf(d.hit.split(',').map(Number), V3.rot[id]);
    else return;
    renderViews(); updateCursor();
  };
  svg.addEventListener('pointerup', end);
  svg.addEventListener('pointercancel', (e) => { e.stopPropagation(); VC.drag = null; });
  svg.addEventListener('pointerleave', () => { if (!VC.drag && VC.hover[id]) { VC.hover[id] = null; drawViewCube(id); } });
  svg.addEventListener('dblclick', (e) => e.stopPropagation());
  svg.addEventListener('wheel', (e) => e.stopPropagation());
  svg.addEventListener('contextmenu', (e) => { e.preventDefault(); e.stopPropagation(); });
  box.appendChild(svg);
  return svg;
}
