'use strict';
// イラレCAD：正面図・側面図（右側の2枚）。three.js で描く
// 最初は遠近のない三面図：正面図は手前（平面図の下側）から、側面図は右から見る
// Shift＋Space＋ドラッグで回して見られる（回しているあいだは「見るだけ」。ダブルクリックで正面・側面に戻る）
//
// three.js の座標：X ＝ 平面図の x（右）、Y ＝ 高さ z（上）、Z ＝ 平面図の y（下＝手前）

const VIEWS = [
  { id: 'viewFront', name: '正面図', yaw: 0 },     // 手前（+Z）から見る
  { id: 'viewSide', name: '側面図', yaw: 90 },     // 右（+X）から見る
];
const SNAP_DEG = 15;

// 表示の拡大率・ずらし量（px）・向き（度）は図ごと。Ctrl+0 で元に戻る
//   V3.scale：2 枚の図が入る縮尺（拡大していないとき）。V3.scales[図]：その図の拡大率をかけた縮尺（px / mm）
const V3 = {
  kv: { viewFront: 1, viewSide: 1 }, scales: {},
  pan: { viewFront: P(0, 0), viewSide: P(0, 0) },
  rot: { viewFront: { yaw: 0, pitch: 0 }, viewSide: { yaw: 90, pitch: 0 } },
  ok: false, scene: null, views: {}, meshes: new Map(), flatCache: new Map(), flats: null, handleHits: {}, penPlane: {}, board: null, light: null,
};
const vScale = (id) => V3.scales[id] || V3.scale;   // その図の縮尺（px / mm）
function fitViews3d() {
  V3.kv = { viewFront: 1, viewSide: 1 };
  for (const v of VIEWS) { V3.pan[v.id] = P(0, 0); V3.rot[v.id] = { yaw: v.yaw, pitch: 0 }; }
  renderViews();
}
const isRotated = (id) => { const v = VIEWS.find((w) => w.id === id), r = V3.rot[id]; return Math.abs(r.yaw - v.yaw) > 1e-6 || Math.abs(r.pitch) > 1e-6; };
// 元の見え方（向き・拡大・ずらし）から変わっているか
const isViewChanged = (id) => isRotated(id) || Math.abs(V3.kv[id] - 1) > 1e-9 || Math.hypot(V3.pan[id].x, V3.pan[id].y) > 0.5;
// その図だけ、元の見え方に戻す（全体が見える大きさ・元の向き）
function resetView3d(id) {
  const v = VIEWS.find((w) => w.id === id);
  V3.rot[id] = { yaw: v.yaw, pitch: 0 }; V3.kv[id] = 1; V3.pan[id] = P(0, 0);
  renderViews();
}

// ---- three.js の準備 ----
function initViews3d() {
  if (V3.ok || !window.THREE) return V3.ok;
  try {
    const scene = new THREE.Scene();
    scene.add(new THREE.AmbientLight(0xffffff, 0.55));
    const light = new THREE.DirectionalLight(0xffffff, 0.6);
    scene.add(light, light.target);
    for (const v of VIEWS) {
      const box = $(v.id);
      const canvas = box.querySelector('canvas');
      const renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
      renderer.setPixelRatio(window.devicePixelRatio || 1);
      renderer.setClearColor(0x535353);
      const camera = new THREE.OrthographicCamera(-1, 1, 1, -1, -100000, 100000);
      camera.layers.enable(viewImgLayer(v.id));   // この図の写真だけ見る
      V3.views[v.id] = { renderer, camera, box, label: box.querySelector('.vlabel'), hint: box.querySelector('.vhint') };
    }
    Object.assign(V3, { scene, light, ok: true });
  } catch (e) {
    console.warn(e);
    for (const v of VIEWS) { const b = $(v.id).querySelector('.vhint'); if (b) b.textContent = 'この PC では 3D 表示（WebGL）が使えません'; }
  }
  return V3.ok;
}

// 押し出し1つの形（三角形と輪郭線）。形が変わったときだけ作り直す
function solidMesh(it) {
  const fcs = typeof hasFaceCols === 'function' && hasFaceCols(it);
  const key = JSON.stringify(it.subs) + it.rule + JSON.stringify(solidOf(it)) + JSON.stringify(it.plane || null) + JSON.stringify(it.thick || null) + (fcs ? '|' + it.fill + '|' + it.topFill + '|' + it.botFill : '');   // 置き場所（回したとき）も。面ごとの色があれば色も
  let m = V3.meshes.get(it.id);
  if (m && m.key === key) return m;
  if (m) { if (m.group.parent) m.group.parent.remove(m.group); disposeMesh(m); }   // 古いものを scene から外してから捨てる（残すと跡のように見える）
  const ct = fcs ? coloredTris(it) : { tris: solidTriangles(it), cols: null }, tris = ct.tris;
  const pos = new Float32Array(tris.length * 9);
  let o = 0;
  // solidTriangles は [x, 奥行き(上が奥), 高さ] → three.js の [X, Y, Z] = [x, 高さ, 手前]
  for (const t of tris) for (const p of t) { pos[o++] = p[0]; pos[o++] = p[2]; pos[o++] = -p[1]; }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  if (ct.cols) {   // 面ごとの色（頂点の色。色の無い面は全体の塗り）
    const base = new THREE.Color(it.fill || '#d9d9d9'), cc = new Float32Array(tris.length * 9);
    ct.cols.forEach((c, i) => { const k = c ? new THREE.Color(c) : base; for (let j = 0; j < 3; j++) { cc[i * 9 + j * 3] = k.r; cc[i * 9 + j * 3 + 1] = k.g; cc[i * 9 + j * 3 + 2] = k.b; } });
    geo.setAttribute('color', new THREE.BufferAttribute(cc, 3));
  }
  geo.computeVertexNormals();
  const mat = new THREE.MeshLambertMaterial({ color: 0xd9d9d9, vertexColors: !!ct.cols, polygonOffset: true, polygonOffsetFactor: 1, polygonOffsetUnits: 1, side: isWall(it) ? THREE.DoubleSide : THREE.FrontSide });   // 厚みのない面は裏からも見える
  const mesh = new THREE.Mesh(geo, mat);
  mesh.userData.id = it.id;
  const eg = new THREE.EdgesGeometry(geo, 25);
  let ecols = null;
  if (typeof hasEdgeCols === 'function' && hasEdgeCols(it)) {   // 辺ごとの色：折れ目の線の一本一本が、色を付けた辺の上にあればその色（頂点の色）
    const lines = edgeColLines(it), ep = eg.getAttribute('position').array;
    ecols = [];
    for (let k = 0; k + 5 < ep.length; k += 6) ecols.push(edgeColAt(lines, [ep[k], -ep[k + 2], ep[k + 1]], [ep[k + 3], -ep[k + 5], ep[k + 4]]));
    if (ecols.some(Boolean)) eg.setAttribute('color', new THREE.BufferAttribute(new Float32Array(ecols.length * 6), 3)); else ecols = null;
  }
  const edges = new THREE.LineSegments(eg, new THREE.LineBasicMaterial({ color: 0x222222, vertexColors: !!ecols }));
  const group = new THREE.Group();
  group.add(mesh, edges);
  m = { key, group, mesh, edges, ecols };
  V3.meshes.set(it.id, m);
  return m;
}
function disposeMesh(m) {
  m.mesh.geometry.dispose(); m.mesh.material.dispose();
  m.edges.geometry.dispose(); m.edges.material.dispose();
}
// 押し出していないパス：その作業平面の上の線（plane がないものは床の上）
// パスごとに覚えておき、形・置き場所・色が変わったときだけ作り直す
function flatLine(it) {
  const col = it.stroke || it.fill || '#999999';
  const key = JSON.stringify(it.subs) + JSON.stringify(it.plane || null) + col + (FOLD_SHOW.has(it.id) ? '|' + it.fill : '') + (it.img ? JSON.stringify(it.img) + !!imgAsset(it) : '');
  let m = V3.flatCache.get(it.id);
  if (m && m.key === key) return m;
  if (m) { if (m.group.parent) m.group.parent.remove(m.group); disposeGroup(m.group); }
  if (it.img) {   // 写真：板に貼って、その図だけに出す
    const gi = imageGroup(it);
    gi.userData.id = it.id;
    m = { key, group: gi };
    V3.flatCache.set(it.id, m);
    return m;
  }
  const g = new THREE.Group();
  const lift = flatOnFloor(it) ? 0.05 : 0;   // 床の線は、アートボードの板に埋もれないよう少しだけ上に
  for (const sb of it.subs) {
    if (sb.nodes.length < 2) continue;
    const pts = subWorldPts(it, sb).map((w) => toThree({ x: w.x, y: w.y, z: w.z + lift }));
    g.add(new THREE.Line(new THREE.BufferGeometry().setFromPoints(pts), new THREE.LineBasicMaterial({ color: new THREE.Color(col) })));
  }
  // 折りたたみの面は、塗りのある板として見せる（クリックでも選べる）
  if (FOLD_SHOW.has(it.id) && it.fill) {
    const pl = planeOf(it), pos = [];
    for (const sh of profileShapes(it)) {
      const { pts, tris } = triangulateCap(sh.outer, sh.holes);
      const W = pts.map((p) => toThree(toWorld(pl, p)));
      for (const t of tris) for (const i of t) pos.push(W[i].x, W[i].y, W[i].z);
    }
    if (pos.length) {
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
      geo.computeVertexNormals();
      const mesh = new THREE.Mesh(geo, new THREE.MeshLambertMaterial({ color: new THREE.Color(it.fill), side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: 1, polygonOffsetUnits: 1 }));
      mesh.userData.id = it.id;
      g.add(mesh);
    }
  }
  g.userData.id = it.id;
  m = { key, group: g };
  V3.flatCache.set(it.id, m);
  return m;
}
function syncFlatLines(items) {
  if (!V3.flats) { V3.flats = new THREE.Group(); V3.scene.add(V3.flats); }
  const live = new Set(items.map((it) => it.id));
  for (const [id, m] of V3.flatCache) if (!live.has(id)) { if (m.group.parent) m.group.parent.remove(m.group); disposeGroup(m.group); V3.flatCache.delete(id); }
  for (const it of items) { const m = flatLine(it); if (m.group.parent !== V3.flats) V3.flats.add(m.group); }
}
function disposeGroup(g) {
  if (!g) return;
  g.traverse((o) => { if (o.geometry) o.geometry.dispose(); if (o.material) o.material.dispose(); });
}

// 見る向き（度）からカメラの向き
function viewDir(rot) {
  const y = (rot.yaw * Math.PI) / 180, p = (rot.pitch * Math.PI) / 180;
  return new THREE.Vector3(Math.sin(y) * Math.cos(p), Math.sin(p), Math.cos(y) * Math.cos(p));
}

function renderViews() {
  if (document.body.classList.contains('no3d')) return;
  if (!initViews3d()) return;
  const solids = visibleSolids();
  const flats = modelLeaves().filter((it) => !solidOf(it) && (!it.img || imgView(it) === 'viewFront' || imgView(it) === 'viewSide'));   // 図面レイヤーのものは出さない。床の写真は平面図だけ
  const scene = V3.scene;
  // 立体：いま見えているものだけ置く（消えたものは片付ける）
  const live = new Set(solids.map((it) => it.id));
  for (const [id, m] of V3.meshes) if (!live.has(id)) { scene.remove(m.group); disposeMesh(m); V3.meshes.delete(id); }
  const selIds = new Set(selectedItems().map((it) => it.id));
  for (const it of solids) {
    const m = solidMesh(it);
    if (m.group.parent !== scene) scene.add(m.group);
    const sel = selIds.has(it.id);
    m.mesh.visible = !S.outline;
    if (m.mesh.material.vertexColors) m.mesh.material.color.set(0xffffff); else m.mesh.material.color.set(isSurface(it) ? it.fill || '#d9d9d9' : it.fill || it.stroke || '#d9d9d9');   // 塗りがなければ線の色（線を引き上げた面は、塗りがなければ灰色。線の黒だと形が見えない）
    m.mesh.material.emissive.set(0x000000);   // 選んでいても色は変えない（選択は輪郭の青で分かる）
    const ecol = sel ? 0x4f80ff : S.outline ? 0x111111 : 0x222222;
    if (m.ecols) {   // 辺ごとの色：色の無い辺だけ、いつもの色（選んでいれば青）
      m.edges.material.color.set(0xffffff);
      const ca = m.edges.geometry.getAttribute('color'), d = new THREE.Color(ecol);
      m.ecols.forEach((c, k) => { const cc = c ? new THREE.Color(c) : d; for (let j = 0; j < 2; j++) ca.setXYZ(k * 2 + j, cc.r, cc.g, cc.b); });
      ca.needsUpdate = true;
    } else m.edges.material.color.set(ecol);
  }
  // 床の線とアートボード
  syncFlatLines(flats);
  if (!V3.board || V3.board.userData.w !== doc.width || V3.board.userData.h !== doc.height) {
    if (V3.board) { scene.remove(V3.board); disposeGroup(V3.board); }
    const b = new THREE.Group();
    const plane = new THREE.Mesh(new THREE.PlaneGeometry(doc.width, doc.height), new THREE.MeshBasicMaterial({ color: 0xffffff, side: THREE.DoubleSide, transparent: true, opacity: 0.85, polygonOffset: true, polygonOffsetFactor: 2, polygonOffsetUnits: 2 }));
    plane.rotation.x = -Math.PI / 2;
    plane.position.set(doc.width / 2, 0, doc.height / 2);
    const edge = new THREE.LineSegments(new THREE.EdgesGeometry(plane.geometry), new THREE.LineBasicMaterial({ color: 0x777777 }));
    edge.rotation.copy(plane.rotation); edge.position.copy(plane.position);
    b.add(plane, edge);
    b.userData = { w: doc.width, h: doc.height };
    V3.board = b;
    scene.add(b);
  }

  // 大きさ：アートボードと形が入るように（2枚とも同じ縮尺）
  const wr = worldRange(modelLeaves());   // 3D の範囲（正面・側面に置いたパスも入れる）
  const zMax = Math.max(X3D_DEFAULT_H, wr ? wr.z1 : 0), zMin = Math.min(0, wr ? wr.z0 : 0);
  const xr = [Math.min(0, wr ? wr.x0 : 0), Math.max(doc.width, wr ? wr.x1 : 0)];
  const yr = [Math.min(0, wr ? wr.y0 : 0), Math.max(doc.height, wr ? wr.y1 : 0)];
  let center = new THREE.Vector3((xr[0] + xr[1]) / 2, (zMin + zMax) / 2, (yr[0] + yr[1]) / 2);
  let scale = Infinity;
  for (const v of VIEWS) {
    const r = V3.views[v.id].box.getBoundingClientRect();
    const span = v.id === 'viewFront' ? xr[1] - xr[0] : yr[1] - yr[0];
    scale = Math.min(scale, (r.width - 48) / Math.max(1, span), (r.height - 56) / Math.max(1, zMax - zMin));
  }
  // ドラッグ中・ペンで描いている途中は、縮尺と中心を始めたときのままにする（描いた点が画面の上でずれないように）
  if (V3.hold && V3.hold.pen && !S.drawing && !S.input) V3.hold = null;
  if (V3.hold) { scale = V3.hold.scale; center = V3.hold.center.clone(); }
  else V3.fit = { scale, center: center.clone() };
  if (!(scale > 0) || !isFinite(scale)) return;
  V3.scale = scale;
  for (const v of VIEWS) V3.scales[v.id] = scale * V3.kv[v.id];

  for (const v of VIEWS) {
    const vw = V3.views[v.id];
    const r = vw.box.getBoundingClientRect();
    if (!r.width || !r.height) continue;
    vw.renderer.setSize(r.width, r.height, false);
    const cam = vw.camera, sc = V3.scales[v.id];
    const w = r.width / sc, h = r.height / sc;
    cam.left = -w / 2; cam.right = w / 2; cam.top = h / 2; cam.bottom = -h / 2;
    cam.updateProjectionMatrix();
    // 向き：真上・真下を向いたときに上下が決まるよう、up は少しだけ倒す
    const rot = V3.rot[v.id];
    const dir = viewDir(rot);
    cam.up.set(0, 1, 0);
    if (Math.abs(rot.pitch) > 89.9) cam.up.set(-Math.sin((rot.yaw * Math.PI) / 180), 0, -Math.cos((rot.yaw * Math.PI) / 180)).multiplyScalar(Math.sign(rot.pitch));
    // ずらし（px）は、画面の右・上の向きに動かす
    cam.position.copy(center).addScaledVector(dir, 5000);
    cam.lookAt(center);
    const right = new THREE.Vector3().setFromMatrixColumn(cam.matrixWorld, 0);
    const up = new THREE.Vector3().setFromMatrixColumn(cam.matrixWorld, 1);
    const pan = V3.pan[v.id];
    // 上に名前の分だけ下げる（以前の見え方に合わせる）
    const off = right.clone().multiplyScalar(-pan.x / sc).add(up.clone().multiplyScalar((pan.y + 8) / sc));
    cam.position.add(off);
    cam.updateMatrixWorld();
    // 光：カメラの少し左上から（面の向きで明るさが変わるように）
    V3.light.position.copy(cam.position).addScaledVector(up, 3000).addScaledVector(right, -2000);
    V3.light.target.position.copy(center).add(off);
    V3.light.target.updateMatrixWorld();
    vw.renderer.render(scene, cam);
    drawViewBox(v.id);   // 選んでいるものの枠
    if (typeof drawViewCube === 'function') drawViewCube(v.id);   // 右上のビューキューブ
    vw.label.textContent = v.name + (isRotated(v.id) ? '（回転中・ダブルクリックで戻る）' : '');
    // 説明（小さく常に出す。正面図：立体の出し方、側面図：見る向きの変え方）
    vw.hint.textContent = v.id === 'viewFront' ? 'パスを選んで「3D 押し出し」等で高さ・厚みを入れると、立体が表示されます。'
      : 'シフト+スペース：立体を見る向きの変更。画面ダブルクリックでもとに戻ります。';
  }
}

// クリックした位置の立体と、その点（三角形の空間 [x, -y, 高さ]）
function hitViewPoint(id, x, y) {
  const vw = V3.views[id];
  if (!vw) return null;
  const r = vw.box.getBoundingClientRect();
  const rc = new THREE.Raycaster();
  rc.setFromCamera(new THREE.Vector2((x / r.width) * 2 - 1, -(y / r.height) * 2 + 1), vw.camera);
  rc.layers.set(0);
  const hit = rc.intersectObjects([...V3.meshes.values()].map((m) => m.mesh), false)[0];
  return hit ? { id: hit.object.userData.id, p: [hit.point.x, -hit.point.z, hit.point.y] } : null;
}
// ダイレクト選択ツール：面をクリック → その面のアンカーを選ぶ。返り値：ドラッグ（面を動かす）・true（選んだだけ）・null（面でない）
function viewFaceDown(id, q, e) {
  const hv = hitViewPoint(id, q.x, q.y), f = hv && findItem(hv.id);
  if (!f || f.item.locked || f.layer.locked || !canTop(f.item)) return null;
  const it = f.item;
  // 辺の近く（5px）をクリック → その辺の両端のアンカーを選ぶ（線の色はその辺だけ・ドラッグで辺ごと動く）
  const { D } = viewAxesApp(id);
  const dep = (w) => w.x * D[0] + w.y * D[1] + w.z * D[2];
  const ed = pickEdge(it, (w) => localToViewW(id, w), dep, q, 5, dep({ x: hv.p[0], y: -hv.p[1], z: hv.p[2] }) - 1);
  const fa = ed ? { keys: new Set(edgeKeys(it, ed)), face: null } : faceAnchorKeys(it, hv.p);
  if (!fa) return null;
  if (!e.shiftKey) { S.sel.clear(); S.topSel.clear(); }
  if (!S.sel.has(it.id)) S.sel.set(it.id, new Set());
  const cur = S.topSel.get(it.id) || new Set();
  if (e.shiftKey) {
    const all = [...fa.keys].every((k) => cur.has(k));
    for (const k of fa.keys) { if (all) cur.delete(k); else cur.add(k); }
    S.topSel.set(it.id, cur);
    afterSelect(); render(); updateUI();
    return true;
  }
  S.topSel.set(it.id, new Set(fa.keys));
  if (fa.face) S.lastFace = { id: it.id, face: fa.face, view: id };   // スペース 2 回で、この面に向ける
  afterSelect(); render(); updateUI();
  const td = startTopDrag();
  if (!td) return true;
  if (V3.fit) V3.hold = V3.fit;
  return { type: 'top', view: id, s: q, td, moved: false };
}
// 選んだ面に向ける（スペースを 2 回）：その面がこちらを向くように、図の向きを変える（形は変えない）
//   マウスがある正面図・側面図。平面図にあるときは、面を選んだ図
function lookAtFace() {
  const lf = S.lastFace, f = lf && findItem(lf.id);
  if (!f || !canTop(f.item)) { toast('ダイレクト選択ツールで、正面図・側面図の立体の面をクリックしてから、スペースを 2 回押してください'); return false; }
  const it = f.item, tmp = hasTop(it) ? it : { ...it, x3d: { ...it.x3d, top: makeTop(it) } };
  const tris = loftTriangles(tmp), same = (g) => g.kind === lf.face.kind && (g.kind === 'side' ? g.s === lf.face.s && g.seg === lf.face.seg : g.subs.join() === lf.face.subs.join());
  const n = [0, 0, 0];
  tris.forEach((t, i) => {
    if (!same(tris.faces[i])) return;
    const [a, b, c] = t, u = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], v = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
    n[0] += u[1] * v[2] - u[2] * v[1]; n[1] += u[2] * v[0] - u[0] * v[2]; n[2] += u[0] * v[1] - u[1] * v[0];   // 面積の重み付き
  });
  if (Math.hypot(...n) < 1e-9) { toast('この面の向きが決められませんでした'); return false; }
  const hov = VIEWS.map((v) => v.id).find((id) => $(id).matches(':hover'));
  const id = hov || lf.view;
  V3.rot[id] = vcRotOf([n[0], n[2], -n[1]], V3.rot[id]);   // 三角形の空間 [x, -y, 高さ] → three.js [x, 高さ, y]
  renderViews(); updateCursor();
  toast('選んだ面を、こちらに向けました（図のダブルクリックで元の向き）');
  return true;
}
// ---- 選んだ面を上に向ける（立体そのものを回す。平面図でその面を直すため） ----
// 選んだ面（S.lastFace）の向き（三角形の空間 [x, -y, 高さ]、面積の重み付き）と、その立体
function lastFaceNormal() {
  const lf = S.lastFace, f = lf && findItem(lf.id);
  if (!f || !canTop(f.item)) return null;
  const it = f.item, tmp = hasTop(it) ? it : { ...it, x3d: { ...it.x3d, top: makeTop(it) } };
  const tris = loftTriangles(tmp), same = (g) => g.kind === lf.face.kind && (g.kind === 'side' ? g.s === lf.face.s && g.seg === lf.face.seg : g.subs.join() === lf.face.subs.join());
  const n = [0, 0, 0];
  tris.forEach((t, i) => {
    if (!same(tris.faces[i])) return;
    const [a, b, c] = t, u = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], v = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
    n[0] += u[1] * v[2] - u[2] * v[1]; n[1] += u[2] * v[0] - u[0] * v[2]; n[2] += u[0] * v[1] - u[1] * v[0];
  });
  const L = Math.hypot(...n);
  return L < 1e-9 ? { it, n: null } : { it, n: n.map((x) => x / L) };
}
// 立体を、その中心のまわりに回す（回したあと、いちばん下の高さは回す前と同じにする：床にめり込まないように）
function rotateKeepFloor(it, axis, ang) {
  const r0 = worldRange([it]), c = [(r0.x0 + r0.x1) / 2, (r0.y0 + r0.y1) / 2, (r0.z0 + r0.z1) / 2];
  rotateItemsAxis([it], c, axis, ang);
  const r1 = worldRange([it]), dz = r0.z0 - r1.z0;
  if (Math.abs(dz) > 1e-9) translateWorld([it], [0, 0, dz]);
}
// 選んだ面を上（平面図のこちら）に向ける。もう上を向いていて、前に回したものなら元の向きに戻す
function faceUp() {
  const r = lastFaceNormal();
  if (!r) { toast('ダイレクト選択ツールで、正面図・側面図の立体の面をクリックしてから、スペースを 2 回押してください'); return false; }
  if (!r.n) { toast('この面の向きが決められませんでした'); return false; }
  const it = r.it, w = [r.n[0], -r.n[1], r.n[2]];   // 世界の向き [x, y（下が手前）, 高さ]
  if (w[2] > 1 - 1e-6) {
    if (it.faceUp && it.faceUp.length) return faceUpBack();
    toast('この面は、もう上を向いています'); return false;
  }
  let axis = [w[1], -w[0], 0];   // w × 上 [0,0,1]
  const L = Math.hypot(...axis);
  axis = L < 1e-9 ? [1, 0, 0] : axis.map((x) => x / L);   // 真下を向いた面は横の軸で半回転
  const ang = Math.acos(Math.max(-1, Math.min(1, w[2])));
  rotateKeepFloor(it, axis, ang);
  it.faceUp = [...(it.faceUp || []), { axis: axis.map((x) => Math.round(x * 1e9) / 1e9), ang: Math.round(ang * 1e9) / 1e9 }];
  render(); commit();
  toast('選んだ面が上を向くように、立体を回しました。平面図で直せます（もう一度スペース 2 回か、オブジェクト →「回した向きを元に戻す」で元の向き）');
  return true;
}
// faceUp で回した立体を、元の向きに戻す（あとで動かしていても、向きだけ戻す）
function faceUpBack() {
  const ls = selectedItems().filter((it) => it.faceUp && it.faceUp.length);
  const lf = S.lastFace && findItem(S.lastFace.id);
  if (!ls.length && lf && lf.item.faceUp && lf.item.faceUp.length) ls.push(lf.item);
  if (!ls.length) { toast('面を上に向けて回した立体を選んでください'); return false; }
  for (const it of ls) {
    for (const st of [...it.faceUp].reverse()) rotateKeepFloor(it, st.axis, -st.ang);
    delete it.faceUp;
  }
  render(); commit();
  toast('元の向きに戻しました');
  return true;
}
// クリックした位置の立体（いちばん手前）
function hitView(id, x, y) {
  const vw = V3.views[id];
  if (!vw) return null;
  const r = vw.box.getBoundingClientRect();
  const rc = new THREE.Raycaster();
  rc.setFromCamera(new THREE.Vector2((x / r.width) * 2 - 1, -(y / r.height) * 2 + 1), vw.camera);
  rc.layers.set(0); rc.layers.enable(viewImgLayer(id));   // この図に出ている写真も拾う
  const meshes = [...V3.meshes.values()].map((m) => m.mesh);
  for (const m of V3.flatCache.values()) for (const o of m.group.children) if (o.isMesh) meshes.push(o);   // 折りたたみの面
  const hit = rc.intersectObjects(meshes, false)[0];
  return hit ? hit.object.userData.id : null;
}
// 虫眼鏡で囲んだ枠（図の中の座標）。null で消す
const zoomBoxBig = (d) => Math.abs(d.b.x - d.s.x) > 4 && Math.abs(d.b.y - d.s.y) > 4;
function drawZoomBox3d(id, d) {
  const svg = V3.views[id] && V3.views[id].box.querySelector('.vover');
  if (!svg) return;
  const old = svg.querySelector('.zoombox'); if (old) old.remove();
  if (!d || !zoomBoxBig(d)) return;
  const r = document.createElementNS('http://www.w3.org/2000/svg', 'rect');
  r.setAttribute('class', 'zoombox');
  r.setAttribute('x', Math.min(d.s.x, d.b.x)); r.setAttribute('y', Math.min(d.s.y, d.b.y));
  r.setAttribute('width', Math.abs(d.b.x - d.s.x)); r.setAttribute('height', Math.abs(d.b.y - d.s.y));
  r.setAttribute('fill', 'rgba(79,128,255,0.08)'); r.setAttribute('stroke', '#4f80ff'); r.setAttribute('stroke-dasharray', '3 3');
  svg.appendChild(r);
}
function endZoomBox3d(id, d) {
  drawZoomBox3d(id, null);
  if (!zoomBoxBig(d)) { zoomView3d(id, d.s.x, d.s.y, V3.kv[id] * (d.alt ? 0.5 : 2)); return; }
  zoomBox3d(id, Math.min(d.s.x, d.b.x), Math.min(d.s.y, d.b.y), Math.abs(d.b.x - d.s.x), Math.abs(d.b.y - d.s.y));
}
// 図の中の枠（x, y, w, h）が、その図いっぱいになるように拡大する
function zoomBox3d(id, x, y, w, h) {
  const r = $(id).getBoundingClientRect(), pan = V3.pan[id];
  V3.pan[id] = P(pan.x + r.width / 2 - (x + w / 2), pan.y + r.height / 2 - (y + h / 2));   // 枠の真ん中を図の真ん中へ
  zoomView3d(id, r.width / 2, r.height / 2, V3.kv[id] * Math.min(r.width / w, r.height / h));
}
// Ctrl＋＋・Ctrl＋－：マウスがある図だけ、真ん中を中心に拡大・縮小
function zoomStep3d(id, dir) {
  const r = $(id).getBoundingClientRect();
  zoomView3d(id, r.width / 2, r.height / 2, V3.kv[id] * (dir > 0 ? 1.5 : 1 / 1.5));
}
// その図だけ拡大・縮小（x, y：中心にする図の中の点。そこが動かないように、ずらし量を直す）
function zoomView3d(id, x, y, nk) {
  nk = Math.max(0.1, Math.min(64, nk));
  const f = nk / V3.kv[id];
  const r = $(id).getBoundingClientRect(), pan = V3.pan[id];
  const mx = x - r.width / 2 - pan.x, my = y - r.height / 2 - pan.y;
  V3.pan[id] = P(pan.x - mx * (f - 1), pan.y - my * (f - 1));
  V3.kv[id] = nk;
  renderViews();
}

// ---- 正面図・側面図での選択と変形（イラレの選択ツールと同じ考え方） ----
// 選んだものには、どの図にもバウンディングボックスが出る
//   枠の中をドラッグ：その図の平面で移動（正面図＝左右 x と高さ、側面図＝左右 奥行きと高さ）。Shift で真横・真上に
//   取っ手をドラッグ：伸び縮み（横＝幅・奥行き、縦＝高さ）。Alt で中心から、Shift で縦横比をそのまま（角の取っ手）
//   平らなパスの上の取っ手を引き上げると、押し出しになる
// 回して見ている図では、選ぶだけ
const SNAP_PX = 8;      // ほかの立体・面・線の端に吸着する距離（画面の px）
const SNAP_FLOOR_PX = 16;   // 床（地平・高さ 0）は強めに吸着する
const editable = (id) => !isRotated(id);
// 画面の右へ 1px 動いたときの、平面図での動き（正面図＝x の +、側面図＝y の −。手前が左）
const hAxis = (id) => (id === 'viewFront' ? 'x' : 'y');
const hSign = (id) => (id === 'viewFront' ? 1 : -1);

// 押し出していないパス（床の上の線）をクリックで拾う
function hitFlat(id, q) {
  const vw = V3.views[id], r = vw.box.getBoundingClientRect();
  let best = null, bd = 5;
  for (const it of modelLeaves()) {
    if (solidOf(it) || (it.img && imgView(it) !== id)) continue;   // ほかの図の写真は拾わない
    for (const sb of it.subs) {
      if (sb.nodes.length < 2) continue;
      const pts = subWorldPts(it, sb).map((w) => {
        const pr = toThree(w).project(vw.camera);
        return P(((pr.x + 1) / 2) * r.width, ((1 - pr.y) / 2) * r.height);
      });
      for (let i = 0; i < pts.length - 1; i++) {
        const a = pts[i], b = pts[i + 1], ab = vsub(b, a), L2 = ab.x * ab.x + ab.y * ab.y;
        const t = L2 > 1e-9 ? Math.max(0, Math.min(1, ((q.x - a.x) * ab.x + (q.y - a.y) * ab.y) / L2)) : 0;
        const d = vdist(q, vadd(a, vmul(ab, t)));
        if (d < bd) { bd = d; best = it.id; }
      }
    }
  }
  return best;
}
// 選んでいるものの範囲（平面図の bbox と高さ）
// 折りたたみの面を選んでいたら、つながっている面ぜんぶ（箱ごと）を対象にする
function expandFoldComps(items) {
  if (typeof FOLD_SHOW === 'undefined' || !items.some((it) => FOLD_SHOW.has(it.id))) return items;
  const out = new Set(items);
  for (const t of foldTrees()) if (t.comp.length > 1 && t.comp.some((f) => out.has(f))) t.comp.forEach((f) => out.add(f));
  return [...out];
}
function selRange() {
  const items = expandFoldComps(selectedItems());
  if (!items.length) return null;
  const wr = worldRange(items);
  if (!wr) return null;
  const bb = { x: wr.x0, y: wr.y0, w: wr.x1 - wr.x0, h: wr.y1 - wr.y0 };
  // planar：全部が床に平行なパス（いまの押し出しの編集ができるのはこのときだけ）
  return { items, bb, zMin: wr.z0, zMax: wr.z1, planar: items.every(flatOnFloor) };
}
// その図の画面での、選んでいるものの枠（px）
function viewBox(id) {
  const sr = selRange();
  if (!sr) return null;
  if (sr.items.every((it) => it.img && imgView(it) !== id)) return null;   // この図に出ていない写真だけなら、枠も出さない
  const vw = V3.views[id], r = vw.box.getBoundingClientRect();
  const { bb, zMin, zMax } = sr;
  let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
  for (const x of [bb.x, bb.x + bb.w]) for (const y of [bb.y, bb.y + bb.h]) for (const z of [zMin, zMax]) {
    const pr = new THREE.Vector3(x, z, y).project(vw.camera);
    const sx = ((pr.x + 1) / 2) * r.width, sy = ((1 - pr.y) / 2) * r.height;
    x0 = Math.min(x0, sx); x1 = Math.max(x1, sx); y0 = Math.min(y0, sy); y1 = Math.max(y1, sy);
  }
  // ハンドル（伸び縮み・押し出し）：真横から見ているとき。傾いた立体も伸び縮みできる（折りたたみの面・回転体はまだ）
  const handles = editable(id) && (sr.planar || canRotate(sr.items));
  // 押し出せる面（閉じたパスで、まだ押し出していない平らなもの）を選んでいるか
  const arrow = handles && sr.planar && (V3.arrowActive === id || y1 - y0 < 1) && sr.items.some((it) => !solidOf(it) && !it.img && it.subs.some((sb) => sb.nodes.length >= (sb.closed ? 3 : 2)));   // 線も引き上げられる（面になる）
  return { x0, x1, y0, y1, ...sr, handles, arrow };
}
const EX_ARROW = 30;   // 押し出しの矢印の長さ（px）
const VB_HANDLES = (b) => {
  const mx = (b.x0 + b.x1) / 2, my = (b.y0 + b.y1) / 2;
  // 平らなもの（高さ 0）は上の取っ手だけ（引き上げると押し出し）
  const flat = b.y1 - b.y0 < 1;
  // 押し出せる平らな面：上の取っ手は、上向きの矢印（→）の先。矢印を引くと押し出し
  const hs = { n: [mx, b.arrow ? b.y0 - EX_ARROW : b.y0], e: [b.x1, my], w: [b.x0, my] };
  if (!flat) Object.assign(hs, { nw: [b.x0, b.y0], ne: [b.x1, b.y0], sw: [b.x0, b.y1], se: [b.x1, b.y1], s: [mx, b.y1] });
  return hs;
};
// 枠と取っ手を描く（canvas の上の SVG）
// 回転ハンドル（つまみ）の絵：折り線からつまみへの細い線と丸。マウスが乗ると緑、ドラッグ中は青
function foldHandlesSvg(oh, sc, hover, active) {
  const m = sc(toWorld(planeOf(oh.A), vlerp(oh.e.a, oh.e.b, 0.5)));
  let h = '';
  for (const hd of hingeHandles(oh)) {
    const s = sc(hd.w), on = hover === hd.face.id || active === hd.face.id, col = on ? COL_ROT_HOT : COL_ROT;   // 回す＝オレンジ（乗せる・引いている間は濃く大きく）
    h += `<line x1="${m.x}" y1="${m.y}" x2="${s.x}" y2="${s.y}" stroke="${col}" stroke-width="1.5" stroke-dasharray="3 2"/>`;
    h += `<circle cx="${s.x}" cy="${s.y}" r="${on ? 8 : 6}" fill="${col}" stroke="#fff" stroke-width="2"/>`;
  }
  return h;
}
// 折り線（オレンジ）と、つかむ線（緑。ドラッグ中は青）
function viewFoldSvg(id) {
  let h = '';
  const sc = (w) => localToViewW(id, w);
  if (S.foldAxis && findItem(S.foldAxis.id)) {   // 回す軸にした辺（オレンジ・両端に丸）
    const [a, b] = [S.foldAxis.a, S.foldAxis.b].map((w) => sc({ x: w[0], y: w[1], z: w[2] }));
    h += `<line x1="${a.x}" y1="${a.y}" x2="${b.x}" y2="${b.y}" stroke="#ff8c1a" stroke-width="3" stroke-linecap="round"/>`
      + `<circle cx="${a.x}" cy="${a.y}" r="3.5" fill="#ff8c1a"/><circle cx="${b.x}" cy="${b.y}" r="3.5" fill="#ff8c1a"/>`;
  }
  const oh = S.foldHinge && findHinge(S.foldHinge);
  if (oh) {
    const [a, b] = hingeWorld(oh).map(sc);
    h += `<line x1="${a.x}" y1="${a.y}" x2="${b.x}" y2="${b.y}" stroke="#ff8c1a" stroke-width="3" stroke-linecap="round"/>`;
    h += foldHandlesSvg(oh, sc, V3.handleHover, V3.handleActive);
  }
  const g = V3.grabLine, f = g && findItem(g.face);
  // 動く側の面を薄く色づけ（ドラッグ前に、どこが動くか分かるように）
  if (oh && f) {
    const side = foldSide(oh, f.item);
    if (side) for (const id of side) {
      const ff = findItem(id); if (!ff) continue;
      const it2 = ff.item, pl2 = planeOf(it2);
      const pts2 = polyFromSub(it2.subs[0]).map((p) => sc(toWorld(pl2, p)));
      h += `<polygon points="${pts2.map((p) => p.x + ',' + p.y).join(' ')}" fill="${COL_MOVE}" fill-opacity="${g.active ? 0.3 : 0.18}" stroke="none"/>`;
    }
  }
  if (oh && f) {
    const it = f.item, n = it.subs[0].nodes, a = n[g.seg], b = n[(g.seg + 1) % n.length], pl = planeOf(it);
    if (a && b) {
      const pts = [];
      for (let k = 0; k <= 12; k++) pts.push(sc(toWorld(pl, cubicAt(a, a.hout || a, b.hin || b, b, k / 12))));
      h += `<polyline points="${pts.map((p) => p.x + ',' + p.y).join(' ')}" fill="none" stroke="${COL_MOVE}" stroke-width="${g.active ? 5 : 3}" stroke-linecap="round"/>`;
    }
  }
  return h;
}
function drawViewBox(id) {
  const svg = V3.views[id].box.querySelector('.vover');
  const nodes = snapGuideSvg(id) + viewNodesSvg(id) + viewFoldSvg(id) + (typeof thickArrowSvg === 'function' ? thickArrowSvg(id) : '')   // 面の厚みの緑の矢印
    + (displayTool() === 'direct' && !S.hideEdges ? topNodesSvgFrom(viewTopHits(id)) : '');   // 上の面のアンカー（丸）
  const b = !NODE_TOOLS.has(displayTool()) && !S.drawing ? viewBox(id) : null;   // ペンなどでは枠を出さない（イラレと同じ）
  if (!b || S.hideEdges) { svg.innerHTML = nodes; return; }
  const col = findItem(b.items[0].id).layer.color;
  let h = nodes + `<rect x="${b.x0}" y="${b.y0}" width="${Math.max(0, b.x1 - b.x0)}" height="${Math.max(0, b.y1 - b.y0)}" fill="none" stroke="${col}" stroke-width="1"/>`;
  if (b.handles) for (const [k, [x, y]] of Object.entries(VB_HANDLES(b))) {
    if (k === 'n' && b.arrow) {
      // 押し出しの向きの矢印：面から上へ。先の三角をつかんで引き上げる
      const hot = V3.arrowHover === id || V3.arrowActive === id;
      const c = COL_MOVE, y0 = b.y0, wdt = V3.arrowActive === id ? 3 : hot ? 2.5 : 2;   // 押し出し＝動かす＝緑（引いている間も緑のまま、太く）
      h += `<line x1="${x}" y1="${y0}" x2="${x}" y2="${y + 6}" stroke="${c}" stroke-width="${wdt}"/>`
        + `<path d="M${x} ${y - (hot ? 5 : 3)}L${x - (hot ? 9 : 7)} ${y + 8}L${x + (hot ? 9 : 7)} ${y + 8}Z" fill="${c}" stroke="#fff" stroke-width="1" stroke-linejoin="round"/>`;
      continue;
    }
    h += `<rect x="${x - 3.5}" y="${y - 3.5}" width="7" height="7" fill="#fff" stroke="${col}" stroke-width="1"/>`;
  }
  svg.innerHTML = h;
}
// この図の向きの平面か（正面図なら正面の板、側面図なら側面の板。奥行きはどこでもよい）
function planeFitsView(id, pl) {
  if (!pl || id === 'viewPlan') return false;
  const base = planeForView(id, 0);
  return v3len(v3sub(pl.u, base.u)) < 1e-9 && v3len(v3sub(pl.v, base.v)) < 1e-9;
}
// 図の画面の点 → 作業平面の 2D の点
function viewToLocal(id, q, pl) {
  const vw = V3.views[id], r = vw.box.getBoundingClientRect();
  const rc = new THREE.Raycaster();
  rc.setFromCamera(new THREE.Vector2((q.x / r.width) * 2 - 1, -(q.y / r.height) * 2 + 1), vw.camera);
  return rayToLocal(pl, rc.ray) || P(0, 0);
}
// アプリの 3D の点 → 図の画面の点
function localToViewW(id, w) {
  const vw = V3.views[id], r = vw.box.getBoundingClientRect();
  const pr = toThree(w).project(vw.camera);
  return P(((pr.x + 1) / 2) * r.width, ((1 - pr.y) / 2) * r.height);
}
// 作業平面の 2D の点 → 図の画面の点
function localToView(id, pl, p) {
  const vw = V3.views[id], r = vw.box.getBoundingClientRect();
  const pr = toThree(toWorld(pl, p)).project(vw.camera);
  return P(((pr.x + 1) / 2) * r.width, ((1 - pr.y) / 2) * r.height);
}
// 選んでいるパスのアンカーと方向線（その図の向きの平面にあるものだけ）。平面図の drawOverlay と同じ見え方
function viewNodesSvg(id) {
  const hits = (V3.handleHits[id] = []);
  if (!editable(id) || S.hideEdges) return '';
  const nodeTool = NODE_TOOLS.has(displayTool());
  let h = '';
  for (const it of selectedItems()) {
    const pl = planeOf(it);
    if (!planeFitsView(id, pl)) continue;
    const col = findItem(it.id).layer.color, set = S.sel.get(it.id);
    const sp = (p) => localToView(id, pl, p);
    if (nodeTool) {
      it.subs.forEach((sb, s) => {
        const n = sb.nodes, L = n.length, show = new Set();
        for (let i = 0; i < L; i++) {
          if (!set.has(key(s, i))) continue;
          show.add(i + '|hin'); show.add(i + '|hout');
          if (i > 0 || sb.closed) show.add((i - 1 + L) % L + '|hout');
          if (i < L - 1 || sb.closed) show.add((i + 1) % L + '|hin');
        }
        for (const k of show) {
          const [is, w] = k.split('|');
          const nd = n[+is], hp = nd && nd[w];
          if (!hp) continue;
          const a = sp(nd), b = sp(hp);
          h += `<line x1="${a.x}" y1="${a.y}" x2="${b.x}" y2="${b.y}" stroke="${col}" stroke-width="1"/>`;
          h += `<circle cx="${b.x}" cy="${b.y}" r="3.5" fill="${col}" stroke="#fff" stroke-width="1"/>`;
          hits.push({ id: it.id, s, i: +is, which: w, x: b.x, y: b.y });
        }
      });
    }
    it.subs.forEach((sb, s) => sb.nodes.forEach((nd, i) => {
      const a = sp(nd), on = !nodeTool || set.has(key(s, i));
      h += `<rect x="${a.x - 3}" y="${a.y - 3}" width="6" height="6" fill="${on ? col : '#fff'}" stroke="${col}" stroke-width="1"/>`;
    }));
  }
  return h;
}

// ---- 上の面のアンカー（loft.js）：ダイレクト選択ツールで、選んでいる押し出しの上の面の点（丸）を動かす ----
// どの向きから見ていても、画面の右・上の向きに動く（奥行きはそのまま）。正面図で手前と奥の角が重なって見えるときは、両方一緒に
function viewAxesApp(id) {
  const a = vcAxes(V3.rot[id]), app = (v) => [v[0], v[2], v[1]];   // three.js（Y が高さ）→ アプリ（z が高さ）
  return { R: app(a.x), U: app(a.y), D: app(a.d) };
}
function viewTopHits(id) {
  const { D } = viewAxesApp(id);
  return topNodeHits((w) => localToViewW(id, w), (w) => w.x * D[0] + w.y * D[1] + w.z * D[2], true);   // 手前ほど大きい。下の面（四角）も
}
function viewTopDown(id, q, e) {
  if (S.hideEdges) return null;
  const r = pickTopNodes(viewTopHits(id), q, e.shiftKey);
  if (!r) return null;
  if (r === 'toggled') { renderViews(); return true; }
  const td = startTopDrag();
  if (!td) return true;
  if (V3.fit) V3.hold = V3.fit;   // ドラッグが終わるまで画面の縮尺を変えない
  renderViews();
  return { type: 'top', view: id, s: q, td, moved: false };
}
function viewTopMove(d, q, e) {
  let dx = q.x - d.s.x, dy = q.y - d.s.y;
  if (!d.moved && Math.hypot(dx, dy) < 3) return;
  d.moved = true;
  if (e.shiftKey) { if (Math.abs(dx) > Math.abs(dy)) dy = 0; else dx = 0; }
  const sc = vScale(d.view), { R, U } = viewAxesApp(d.view);
  const w = [0, 1, 2].map((k) => R[k] * (dx / sc) - U[k] * (dy / sc));
  applyTopDrag(d.td, w);
  const nz = (v) => (Math.abs(v) < 1e-6 ? 0 : v);
  d.tip = [['横', w[0]], ['奥行き', w[1]], ['高さ', w[2]]].filter(([, v]) => nz(v)).map(([k, v]) => `${k} ${r2(v)}`).join('　') + ' mm';
  render(); updateUI();
}
function endViewTop(d, cancel) {
  V3.hold = null;
  if (cancel) cancelTopDrag(d.td);
  render();
  if (!cancel && d.moved) commit();
  updateUI();
}

// ---- 正面図・側面図のペン（ペンツールそのものは平面図と同じ。作業平面の 2D の座標を渡すだけ） ----
// 描く平面：描いている途中のパス → 選んでいるパス → この図で前に使った平面 → アートボードの真ん中の奥行き
function viewPenPlane(id) {
  const f = S.drawing && findItem(S.drawing.id);
  if (f && planeFitsView(id, f.item.plane)) return f.item.plane;
  const sel = selectedItems().find((it) => planeFitsView(id, it.plane));
  if (sel) return sel.plane;
  if (V3.penPlane[id]) return V3.penPlane[id];
  return planeForView(id, id === 'viewFront' ? doc.height / 2 : doc.width / 2);
}
function viewPenDown(id, e, q) {
  const pl = viewPenPlane(id);
  const f = S.drawing && findItem(S.drawing.id);
  if (f && !sameFrame(planeOf(f.item), pl)) endDrawing();   // 別の平面で描いていたものは、そこで終える
  S.input = { view: id, plane: pl, scale: vScale(id), handleHits: V3.handleHits[id] || [] };
  V3.penPlane[id] = clone(pl);
  if (!V3.hold && V3.fit) V3.hold = { ...V3.fit, pen: true };
  S.keys.ctrl = e.ctrlKey || e.metaKey; S.keys.alt = e.altKey; S.keys.shift = e.shiftKey;
  S.activeTool = 'pen'; S.selGuide = null; S.segSel = null; S.hover = null;
  Tools.pen.down(e, viewToLocal(id, q, pl), q);
  if (!S.drag) endViewPen(e, q);   // クリックだけで終わる操作（アンカーの削除・連結など）
  else { drawOverlay(); updateUI(); }
}
function viewPenMove(e, q) {
  if (!S.drag || !S.input) return;
  S.keys.alt = e.altKey; S.keys.shift = e.shiftKey;
  S.input.scale = vScale(S.input.view);
  Tools.pen.move(e, viewToLocal(S.input.view, q, S.input.plane), q);
  drawOverlay();
}
function endViewPen(e, q) {
  if (S.drag && S.input) Tools.pen.up(e, viewToLocal(S.input.view, q, S.input.plane), q);
  S.drag = null; S.activeTool = null; S.snapViz = null; S.input = null;
  afterSelect(); drawOverlay(); updateUI(); updateCursor();
  renderViews();
}

function hitViewHandle(id, q) {
  const b = viewBox(id);
  if (!b || !b.handles) return null;
  let best = null, bd = 6;
  for (const [k, [x, y]] of Object.entries(VB_HANDLES(b))) {
    const d = Math.hypot(x - q.x, y - q.y) - (k === 'n' && b.arrow ? 4 : 0);   // 矢印の先は少し広くつかめる
    if (d < bd) { bd = d; best = k; }
  }
  return best;
}
const insideViewBox = (id, q) => { const b = viewBox(id); return !!b && q.x >= b.x0 - 3 && q.x <= b.x1 + 3 && q.y >= b.y0 - 3 && q.y <= b.y1 + 3; };

// ---- 正面図・側面図で回す（イラレのバウンディングボックスと同じ：角の少し外をドラッグ） ----
// 正面図は奥行きの軸、側面図は左右の軸のまわりに回る。中心は枠の真ん中。Shift で 45° ずつ
// 回すのは、パスを置く平面（plane の o・u・v）だけ。2D の形と押し出しの高さはそのまま
// 折りたたみの面（折った箱）は、まだ回さない
const viewRight = (id) => (id === 'viewFront' ? [1, 0, 0] : [0, -1, 0]);   // 画面の右が 3D のどの向きか（上は z）
const canRotate = (items) => items.length && !items.some((it) => it.rev || it.fold || (typeof FOLD_SHOW !== 'undefined' && FOLD_SHOW.has(it.id)));
function hitViewRotate(id, q) {
  const b = viewBox(id);
  if (!b || !canRotate(b.items)) return null;   // 回して見ている図でも回せる（軸は見ている向き）
  if (q.x > b.x0 && q.x < b.x1 && q.y > b.y0 && q.y < b.y1) return null;
  const cs = { nw: [b.x0, b.y0], ne: [b.x1, b.y0], se: [b.x1, b.y1], sw: [b.x0, b.y1] };
  for (const [k, [x, y]] of Object.entries(cs)) if (Math.hypot(x - q.x, y - q.y) <= 18) return k;
  return null;
}
// 3D の向き w を、画面の右 H と上 z の面の中で φ（反時計回り、ラジアン）回す
function rotInView(w, H, ph) {
  const h = v3dot(w, H), z = w[2];
  const rest = v3sub(w, v3add(v3mul(H, h), [0, 0, z]));
  const c = Math.cos(ph), sn = Math.sin(ph);
  return v3add(rest, v3add(v3mul(H, h * c - z * sn), [0, 0, h * sn + z * c]));
}
// 0・±1 にごく近い値はそろえる（90° ずつ回して元に戻したとき、ぴったり床に戻るように）
const tidy = (a) => a.map((x) => (Math.abs(x) < 1e-12 ? 0 : Math.abs(x - 1) < 1e-12 ? 1 : Math.abs(x + 1) < 1e-12 ? -1 : x));
// パス1つを、平面の形（plane と、法線の向きの z0）にする。床の押し出しは z0 が床からの高さなので、それを平面の高さに移す
function toPlaneForm(it) {
  if (!flatOnFloor(it)) return;
  const pl = planeOf(it);
  const o = [pl.o[0], pl.o[1], pl.o[2]];
  if (it.x3d) { o[2] = it.x3d.z0; it.x3d = { ...it.x3d, z0: 0 }; }
  it.plane = { o, u: [...pl.u], v: [...pl.v] };
}
// 回したあと、床に平行な向きにぴったり戻っていたら、いつもの床のパスの形に戻す
function fromPlaneForm(it) {
  const pl = it.plane;
  if (!pl) return;
  const top = v3len(v3sub(pl.u, [1, 0, 0])) < 1e-9 && v3len(v3sub(pl.v, [0, 1, 0])) < 1e-9;
  if (!top) return;
  const [ox, oy, oz] = pl.o;
  if (ox || oy) mapItem(it, (p) => P(p.x + ox, p.y + oy));
  if (it.x3d) { it.x3d = { ...it.x3d, z0: oz + it.x3d.z0 }; delete it.plane; }
  else if (Math.abs(oz) > 1e-9) it.plane = planeTop(oz);
  else delete it.plane;
}
// 選んだもの（items）を、中心 c のまわりに、その図の画面で φ 回す
function rotateItems3d(items, id, c, ph) {
  const H = viewRight(id);
  for (const it of items) {
    toPlaneForm(it);
    const pl = it.plane;
    const o = v3add(c, rotInView(v3sub(pl.o, c), H, ph));
    let u = rotInView(pl.u, H, ph), v = rotInView(pl.v, H, ph);
    // u・v を長さ 1 で直角にそろえ直す
    u = v3mul(u, 1 / v3len(u));
    v = v3sub(v, v3mul(u, v3dot(v, u))); v = v3mul(v, 1 / v3len(v));
    it.plane = { o: tidy(o.map((x) => Math.round(x * 1e9) / 1e9)), u: tidy(u), v: tidy(v) };
    fromPlaneForm(it);
  }
}
// ---- 傾いた立体の伸び縮み（正面図・側面図の取っ手） ----
// 画面の横（正面図＝x、側面図＝y）と高さ（z）の向きに、別々の比率で伸ばす（奥行きはそのまま）
// 立体は「板（plane の o・u・v）に描いた形を、板に直角に押し出したもの」なので、
//   板の向き u・v と押し出しの向き n が、伸ばしたあとも直角のままのときだけ形を保てる（90° ずつ傾けたもの、床・正面・側面の板）
//   中途半端な角度（30° など）で横だけ・縦だけ伸ばすと、ひし形の柱にゆがんで表せないので、縦横同じ比率にする
function scaleViewXf3d(d, q, e) {
  moveViewXf3dReset(d);   // 始めたときの形から毎回計算する
  const dx = q.x - d.s.x, dy = q.y - d.s.y;
  const sc = vScale(d.view), ax = hAxis(d.view), sg = hSign(d.view);
  const { bb, zMin, zMax, items } = d.sr, h = d.handle;
  const hasE = h.includes('e'), hasW = h.includes('w'), hasN = h.includes('n'), hasS = h.includes('s');
  const lo = ax === 'x' ? bb.x : bb.y, hi = ax === 'x' ? bb.x + bb.w : bb.y + bb.h, span = hi - lo;
  const rightV = sg > 0 ? hi : lo, leftV = sg > 0 ? lo : hi;
  let kx = 1, aU = null, kz = 1, aZ = null;
  if ((hasE || hasW) && span > 1e-9) {
    const move = (dx / sc) * sg;
    if (hasE) { aU = e.altKey ? (lo + hi) / 2 : leftV; kx = (rightV + move - aU) / (rightV - aU); }
    else { aU = e.altKey ? (lo + hi) / 2 : rightV; kx = (leftV + move - aU) / (leftV - aU); }
  }
  if ((hasN || hasS) && zMax - zMin > 1e-9) {
    const dz = -dy / sc;
    if (hasN) { aZ = e.altKey ? (zMin + zMax) / 2 : zMin; kz = (zMax + dz - aZ) / (zMax - aZ); }
    else { aZ = e.altKey ? (zMin + zMax) / 2 : zMax; kz = (zMin + dz - aZ) / (zMin - aZ); }
  }
  if (e.shiftKey && aU != null && aZ != null) { const k = Math.max(Math.abs(kx), Math.abs(kz)); kx = k; kz = k; }
  kx = Math.max(0.01, kx); kz = Math.max(0.01, kz);
  // 伸ばし方（世界の軸ごとの比率）。板の向きが直角のまま保てないときは同じ比率に（その図の 2 軸、だめなら 3 軸とも）
  const Ls = (kh, kv) => (ax === 'x' ? [kh, 1, kv] : [1, kh, kv]);
  const k = aU != null && aZ != null ? Math.max(kx, kz) : aU != null ? kx : kz;
  const ch = chooseScale(items, Ls(kx, kz), k, ax === 'x' ? [1, 0, 1] : [0, 1, 1]);
  const same = ch.same;
  if (same) { if (aU == null) aU = (lo + hi) / 2; if (aZ == null) aZ = (zMin + zMax) / 2; }
  const dMid = ax === 'x' ? bb.y + bb.h / 2 : bb.x + bb.w / 2;   // 奥行きの真ん中（3 軸とも伸ばすとき）
  const c = ax === 'x' ? [aU ?? 0, dMid, aZ ?? 0] : [dMid, aU ?? 0, aZ ?? 0];
  scaleItems3d(items, c, ch.L);
  const nr = selRange();
  d.tip = `${ax === 'x' ? '幅' : '奥行き'} ${r2(ax === 'x' ? nr.bb.w : nr.bb.h)} mm　高さ ${r2(nr.zMax - nr.zMin)} mm` + (same ? '　（傾いているので縦横同じ比率）' : '');
  render(); updateUI();
}
function startViewRotate(id, corner, q) {
  const sr = selRange();
  if (!sr || !canRotate(sr.items)) return null;
  if (V3.fit) V3.hold = V3.fit;
  const c = [sr.bb.x + sr.bb.w / 2, sr.bb.y + sr.bb.h / 2, (sr.zMin + sr.zMax) / 2];
  const b = viewBox(id);
  // 回す軸：画面に向かう向き（回し始めたときの見る向きで決める）。正面図なら奥行き、真上から見ていれば縦の軸
  //   three.js の向き d（こちら向き）→ アプリの座標（x＝X、y＝Z、z＝Y）。座標の向きが入れかわるので、反時計回りが + になるよう逆向きに
  const dd = vcAxes(V3.rot[id]).d, axis = [-dd[0], -dd[2], -dd[1]];
  return { type: 'vxf', kind: 'rotate', view: id, corner, s: q, sr, moved: false, c, axis, sc: P((b.x0 + b.x1) / 2, (b.y0 + b.y1) / 2),
    snap: new Map(sr.items.map((it) => [it.id, clone({ subs: it.subs, plane: it.plane || null, fold: it.fold || null, x3d: it.x3d || null })])) };
}
function rotateViewXf(d, q, e) {
  moveViewXf3dReset(d);   // ドラッグを始めたときの形から毎回計算する（回すたびに誤差がたまらない）
  // 画面は y が下向きなので、上向きにして角度をとる（反時計回りが +）
  const a0 = Math.atan2(-(d.s.y - d.sc.y), d.s.x - d.sc.x), a1 = Math.atan2(-(q.y - d.sc.y), q.x - d.sc.x);
  let deg = ((a1 - a0) * 180) / Math.PI;
  deg = ((deg + 540) % 360) - 180;
  if (e.shiftKey) deg = Math.round(deg / 45) * 45;
  rotateItemsAxis(d.sr.items, d.c, d.axis, (deg * Math.PI) / 180);
  d.tip = `回転 ${r2(deg)}°`;
  render(); updateUI();
}

// 吸着する先：ほかのもの（立体・面・線。立てた・傾けたものも）の上下・左右・前後の端と、床（高さ 0）
function snapTargets(exclude) {
  const xs = [], ys = [], zs = [0];
  for (const it of modelLeaves()) {
    if (exclude.has(it.id) || it.img) continue;
    const r = worldRange([it]); if (!r) continue;
    xs.push(r.x0, r.x1); ys.push(r.y0, r.y1); zs.push(r.z0, r.z1);
  }
  return { xs, ys, zs };
}
// 正面図・側面図で動かすときの吸着の先を、ドラッグの d に入れる
function setSnaps(d, items, id) {
  const t = snapTargets(new Set(items.map((it) => it.id)));
  d.snaps = t.zs; d.snapsH = hAxis(id) === 'x' ? t.xs : t.ys;
  return d;
}
function snapZ(d, edges, dz, e) {
  d.snapZ = null;
  if (e.ctrlKey || !d.snaps) return dz;   // Ctrl で吸着しない
  const sc = vScale(d.view);
  let best = null, bd = Infinity;
  // 床は遠くからでも吸着し、ほかの端と同じくらい近ければ床を選ぶ
  for (const base of edges) for (const z of d.snaps) {
    const diff = z - (base + dz), floor = z === 0, tol = (floor ? SNAP_FLOOR_PX : SNAP_PX) / sc, score = Math.abs(diff) * (floor ? 0.5 : 1);
    if (Math.abs(diff) < tol && score < bd) { bd = score; best = { diff, z }; }
  }
  if (best) { d.snapZ = best.z; return dz + best.diff; }
  return dz;
}
// 横（正面図＝x、側面図＝y）：選んだものの左右の端を、ほかのものの左右の端に
function snapH(d, edges, du, e) {
  d.snapH = null;
  if (e.ctrlKey || !d.snapsH) return du;
  let best = null, bd = SNAP_PX / vScale(d.view);
  for (const base of edges) for (const u of d.snapsH) { const diff = u - (base + du); if (Math.abs(diff) < bd) { bd = Math.abs(diff); best = { diff, u }; } }
  if (best) { d.snapH = best.u; return du + best.diff; }
  return du;
}
// 吸着の目印：吸着した高さ・横の位置に、図いっぱいの線（床は太め）
const snapTipText = (d) => (d.snapZ === 0 ? '　（床に吸着）' : d.snapZ != null || d.snapH != null ? '　（吸着）' : '');
function snapGuideSvg(id) {
  const d = V3.vxf;
  if (!d || d.type !== 'vxf' || d.view !== id || !d.moved) return '';
  const r = V3.views[id].box.getBoundingClientRect(), ax = hAxis(id);
  let h = '';
  if (d.snapZ != null) {
    const y = localToViewW(id, { x: 0, y: 0, z: d.snapZ }).y, fl = d.snapZ === 0;
    h += `<line x1="0" y1="${y}" x2="${r.width}" y2="${y}" stroke="#ff3cc8" stroke-width="${fl ? 2 : 1}"/>`;
  }
  if (d.snapH != null) {
    const x = localToViewW(id, ax === 'x' ? { x: d.snapH, y: 0, z: 0 } : { x: 0, y: d.snapH, z: 0 }).x;
    h += `<line x1="${x}" y1="0" x2="${x}" y2="${r.height}" stroke="#ff3cc8" stroke-width="1"/>`;
  }
  return h;
}
function startViewXf(id, kind, handle, q) {
  const sr = selRange();
  if (!sr) return null;
  if (V3.fit) V3.hold = V3.fit;   // ドラッグが終わるまで画面の縮尺を変えない
  // 折った箱・正面や側面に描いたパスを含むとき、または回して見ているときは、3D でそのまま平行移動
  if (kind === 'move' && (!sr.planar || !editable(id))) {
    const items = sr.items;
    const d = { type: 'vxf', kind: 'move3d', view: id, s: q, sr, moved: false, rot: !editable(id), zRef: sr.zMin,
      snap: new Map(items.map((it) => [it.id, clone({ subs: it.subs, plane: it.plane || null, fold: it.fold || null, x3d: it.x3d || null })])) };
    return d.rot ? d : setSnaps(d, items, id);
  }
  if (!editable(id)) return null;
  // 傾いた立体（正面・側面に描いたパスも）の伸び縮み：3D で、置き方（plane）と形・高さを変える
  if (!sr.planar) {
    if (kind !== 'scale' || !canRotate(sr.items)) return null;
    return { type: 'vxf', kind: 'scale3d', handle, view: id, s: q, sr, moved: false,
      snap: new Map(sr.items.map((it) => [it.id, clone({ subs: it.subs, plane: it.plane || null, fold: it.fold || null, x3d: it.x3d || null })])) };
  }
  const vb = viewBox(id);
  V3.arrowActive = handle === 'n' && vb && vb.arrow ? id : null;   // 矢印を引いている間は、立体の上に矢印を出したまま
  const d = {
    type: 'vxf', kind, handle, view: id, s: q, sr, moved: false,
    subs: Object.assign(new Map(sr.items.map((it) => [it.id, clone(it.subs)])), { revs: new Map(sr.items.filter((it) => it.rev).map((it) => [it.id, clone(it.rev)])) }),   // 箱ごと動かすこともあるので、選んだものだけでなく対象全部（回転体の軸も）
    x3d: new Map(sr.items.map((it) => [it.id, it.x3d ? { ...it.x3d } : null])),
    ft: new Map(sr.items.map((it) => [it.id, it.fold && it.fold.t > 0 ? it.fold.t : 0])),   // 板の厚み
  };
  return setSnaps(d, sr.items, id);
}
// 図の画面の点 → 高さ z の水平面の上の 3D の点（回して見ている図で、床と平行に動かすため）
function viewToFloor(id, q, z) {
  const vw = V3.views[id], r = vw.box.getBoundingClientRect();
  const rc = new THREE.Raycaster();
  rc.setFromCamera(new THREE.Vector2((q.x / r.width) * 2 - 1, -(q.y / r.height) * 2 + 1), vw.camera);
  const o = rc.ray.origin, dir = rc.ray.direction;   // three.js：Y が高さ
  if (Math.abs(dir.y) < 1e-6) return null;
  const t = (z - o.y) / dir.y;
  return { x: o.x + dir.x * t, y: o.z + dir.z * t, z };
}
// 3D でそのまま平行移動（d = [dx, dy, dz]、アプリの座標）
//   折った箱：土台の置き方をずらす（展開図はそのまま）／正面・側面に描いたパス：作業平面をずらす
//   床のパス・押し出し：形を横にずらし、押し出しは高さもずらす
function translateWorld(items, d) {
  const done = new Set();
  for (const t of foldTrees()) {
    if (t.comp.length < 2 || !t.comp.some((f) => items.includes(f))) continue;
    const r = t.root, b = (r.fold && r.fold.base) || PLANE_TOP;
    r.fold = { ...(r.fold || {}), base: { o: [b.o[0] + d[0], b.o[1] + d[1], b.o[2] + d[2]], u: [...b.u], v: [...b.v] } };
    t.comp.forEach((f) => done.add(f));
  }
  for (const it of items) {
    if (done.has(it)) continue;
    if (it.plane && !it.fold) it.plane = { ...it.plane, o: it.plane.o.map((v, i) => v + d[i]) };
    else {
      mapItem(it, (p) => P(p.x + d[0], p.y + d[1]));
      if (it.x3d) it.x3d = { ...it.x3d, z0: it.x3d.z0 + d[2] };
    }
  }
}
function moveViewXf3dReset(d) {
  for (const [id, o] of d.snap) {
    const f = findItem(id); if (!f) continue;
    const it = f.item; it.subs = clone(o.subs);
    for (const k of ['plane', 'fold', 'x3d']) { if (o[k]) it[k] = clone(o[k]); else delete it[k]; }
  }
}
function moveViewXf3d(d, q, e) {
  // 元に戻してから動かす
  for (const [id, o] of d.snap) {
    const f = findItem(id); if (!f) continue;
    const it = f.item; it.subs = clone(o.subs);
    for (const k of ['plane', 'fold', 'x3d']) { if (o[k]) it[k] = clone(o[k]); else delete it[k]; }
  }
  let w;
  if (d.rot) {
    // 回して見ている図：選んだものの底の高さの水平面の上で動かす（上下は真横から見た図で）
    const a = viewToFloor(d.view, d.s, d.zRef), b = viewToFloor(d.view, q, d.zRef);
    if (!a || !b) return;
    w = [b.x - a.x, b.y - a.y, 0];
    if (e.shiftKey) { if (Math.abs(w[0]) > Math.abs(w[1])) w[1] = 0; else w[0] = 0; }
  } else {
    let dx = q.x - d.s.x, dy = q.y - d.s.y;
    if (e.shiftKey) { if (Math.abs(dx) > Math.abs(dy)) dy = 0; else dx = 0; }
    const sc = vScale(d.view), { bb, zMin, zMax } = d.sr, ax = hAxis(d.view);
    let h = (dx / sc) * hSign(d.view), dz = -dy / sc;
    if (dx) h = snapH(d, ax === 'x' ? [bb.x, bb.x + bb.w] : [bb.y, bb.y + bb.h], h, e); else d.snapH = null;
    if (dy) dz = snapZ(d, [zMin, zMax], dz, e); else d.snapZ = null;
    w = ax === 'x' ? [h, 0, dz] : [0, h, dz];
  }
  translateWorld(d.sr.items, w);
  d.w = w;
  d.tip = (d.dup ? 'コピー　' : '') + `横 ${r2(w[0])}　奥行き ${r2(w[1])}　高さ ${r2(w[2])} mm` + snapTipText(d);
  render(); updateUI();
}
function moveViewXf(d, q, e) {
  V3.vxf = d;   // いま動かしているもの（吸着の線・情報パネル）
  let dx = q.x - d.s.x, dy = q.y - d.s.y;
  if (!d.moved && Math.hypot(dx, dy) < 3) return;
  d.moved = true;
  // Alt を押して動かし始めたら、コピーを動かす（イラレと同じ。元はそのまま）
  if (e.altKey && !d.dup && (d.kind === 'move' || d.kind === 'move3d')) startViewDup(d);
  if (d.kind === 'move3d') { moveViewXf3d(d, q, e); return; }
  if (d.kind === 'rotate') { rotateViewXf(d, q, e); return; }
  if (d.kind === 'scale3d') { scaleViewXf3d(d, q, e); return; }
  const sc = vScale(d.view), ax = hAxis(d.view), sg = hSign(d.view);
  const { bb, zMin, zMax, items } = d.sr;
  restoreFrom(d.subs);
  for (const it of items) { const o = d.x3d.get(it.id); if (o) it.x3d = { ...o }; else delete it.x3d; }
  restorePlateT(d);
  let tip = '';
  if (d.kind === 'move') {
    if (e.shiftKey) { if (Math.abs(dx) > Math.abs(dy)) dy = 0; else dx = 0; }
    let du = (dx / sc) * sg;                 // 平面図での動き（その図の横の向き）
    du = dx ? snapH(d, ax === 'x' ? [bb.x, bb.x + bb.w] : [bb.y, bb.y + bb.h], du, e) : (d.snapH = null, du);
    let dz = -dy / sc;
    const solids = items.filter((it) => d.x3d.get(it.id));
    if (solids.length && dz) dz = snapZ(d, [zMin, zMax], dz, e);
    else { d.snapZ = null; dz = solids.length ? dz : 0; }
    const f = ax === 'x' ? (p) => P(p.x + du, p.y) : (p) => P(p.x, p.y + du);
    items.forEach((it) => mapItem(it, f));
    for (const it of solids) it.x3d.z0 += dz;
    d.w = ax === 'x' ? [du, 0, dz] : [0, du, dz];
    tip = (d.dup ? 'コピー　' : '') + `${ax === 'x' ? '横' : '奥行き'} ${r2(du)} mm　高さ ${r2(dz)} mm`;
  } else {
    const h = d.handle;
    const hasE = h.includes('e'), hasW = h.includes('w'), hasN = h.includes('n'), hasS = h.includes('s');
    // 横：画面の左右の端を、平面図の座標にする
    const lo = ax === 'x' ? bb.x : bb.y, hi = ax === 'x' ? bb.x + bb.w : bb.y + bb.h, span = hi - lo;
    // 画面の右の端が平面図のどちらか（側面図は手前＝ y の大きい方が左）
    const rightV = sg > 0 ? hi : lo, leftV = sg > 0 ? lo : hi;
    let kx = 1, aU = null;
    if ((hasE || hasW) && span > 1e-9) {
      const move = (dx / sc) * sg;   // 動かす端の、平面図での動き
      if (hasE) { aU = e.altKey ? (lo + hi) / 2 : leftV; const edge = rightV + move; kx = (edge - aU) / (rightV - aU); }
      else { aU = e.altKey ? (lo + hi) / 2 : rightV; const edge = leftV + move; kx = (edge - aU) / (leftV - aU); }
    }
    // 縦：高さ
    let kz = 1, aZ = null, create = false, dzc = 0;
    const zs = zMax - zMin;
    if (hasN || hasS) {
      let dz = -dy / sc;
      if (zs < 1e-6) {
        // 平らなもの：上の取っ手を引き上げると押し出し
        if (hasN) { dz = snapZ(d, [zMax], dz, e); create = true; dzc = Math.max(0.1, dz); }
      } else if (hasN) {
        aZ = e.altKey ? (zMin + zMax) / 2 : zMin;
        dz = snapZ(d, [zMax], dz, e);
        kz = (zMax + dz - aZ) / (zMax - aZ);
      } else {
        aZ = e.altKey ? (zMin + zMax) / 2 : zMax;
        dz = snapZ(d, [zMin], dz, e);
        kz = (zMin + dz - aZ) / (zMin - aZ);
      }
    }
    // Shift：角の取っ手は縦横の比をそのまま
    if (e.shiftKey && aU != null && aZ != null) { const k = Math.max(Math.abs(kx), Math.abs(kz)); kx = k; kz = k; }
    kx = Math.max(0.01, kx); kz = Math.max(0.001, kz);
    if (aU != null) {
      const f = ax === 'x' ? (p) => P(aU + (p.x - aU) * kx, p.y) : (p) => P(p.x, aU + (p.y - aU) * kx);
      items.forEach((it) => mapItem(it, f));
    }
    if (aZ != null) {
      for (const it of items) {
        const t = d.ft.get(it.id);
        if (t && !it.x3d) { const z0 = aZ + (0 - aZ) * kz, z1 = aZ + (t - aZ) * kz; it.fold = { ...it.fold, t: Math.max(0.1, Math.abs(z1 - z0)) }; continue; }   // 板の厚み（板は面から動かない）
        if (!it.x3d) continue;
        const z0 = aZ + (it.x3d.z0 - aZ) * kz, z1 = aZ + (it.x3d.z0 + it.x3d.h - aZ) * kz, oh = it.x3d.h;
        it.x3d = { ...it.x3d, z0: Math.min(z0, z1), h: Math.max(0.1, Math.abs(z1 - z0)) };
        scaleTopZ(it, it.x3d.h / oh);   // 上の面の高さも同じ比率で
      }
    }
    if (create) {
      // 折り線でつながった面は、押し出さずに板の厚みにする（つながった面全部）
      const plates = items.filter(isPlateFace);
      if (plates.length) setPlateThickness(dzc, plates, true);
      for (const it of items) if (!isPlateFace(it) && it.subs.some((sb) => sb.nodes.length >= 2)) it.x3d = { ...(it.x3d || {}), z0: zMin, h: dzc };   // 線は厚みのない面（壁）になる
    }
    const nr = selRange();
    const w = ax === 'x' ? nr.bb.w : nr.bb.h;
    tip = `${ax === 'x' ? '幅' : '奥行き'} ${r2(w)} mm　高さ ${r2(nr.zMax - nr.zMin)} mm`;
  }
  d.tip = tip + snapTipText(d);
  render(); updateUI();
}
// 板の厚みを、ドラッグを始めたときの値に戻す（つながった面全部。押し出しの矢印で厚みを付けたときも）
function restorePlateT(d) {
  if (!d.ft) return;
  for (const f of plateFacesOf(d.sr.items)) {
    if (!d.ft.has(f.id)) continue;
    const t = d.ft.get(f.id);
    if (t > 0) f.fold = { ...f.fold, t }; else if (f.fold && 't' in f.fold) { const { t: _, ...r } = f.fold; f.fold = r; }
  }
}
// 3D で動かすためのコピー：items をコピーして、コピーを選ぶ（3D の位置は同じ）
//   折った箱のコピーは、展開図が元と重なると 1 つの箱としてつながってしまうので、平面図では右へずらし、
//   その分だけ土台の置き方を戻す（3D では元と同じ位置）
function duplicateInPlace3d(items) {
  S.sel.clear();
  items.forEach((it) => selItem(it, true));
  duplicateSelection();
  const copies = selectedItems();
  if (!copies.some((it) => it.fold)) return;
  const bb = Geo.bbox(copies), dx = bb.w + 20;
  copies.forEach((it) => mapItem(it, (p) => P(p.x + dx, p.y)));
  for (const t of foldTrees()) {
    if (!t.comp.some((f) => copies.includes(f))) continue;
    const r = t.root, b = (r.fold && r.fold.base) || PLANE_TOP;
    r.fold = { ...(r.fold || {}), base: { o: b.o.map((v, i) => v - dx * b.u[i]), u: [...b.u], v: [...b.v] } };
  }
}
// Alt＋ドラッグ：選んでいるもの（折った箱は箱ごと）をコピーして、コピーのほうを動かす
function startViewDup(d) {
  duplicateInPlace3d(d.sr.items);
  render();
  const nd = startViewXf(d.view, 'move', null, d.s);
  if (nd) Object.assign(d, nd, { moved: true, dup: true });
}
function endViewXf(d) {
  V3.hold = null; V3.vxf = null;
  if (!d.moved) { renderViews(); return; }
  // Ctrl+D（変形の繰り返し）で、同じだけ 3D で動かせるように覚えておく（Alt でコピーしたなら、コピーも）
  if ((d.kind === 'move' || d.kind === 'move3d') && d.w) S.lastTransform = { kind: 'move3d', prm: { w: [...d.w] }, copy: !!d.dup, origin: null };
  const x = selectedItems().find((it) => it.x3d);
  if (x) S.lastExH = x.x3d.h;
  render(); commit();
}

// ---- 正面図・側面図のマウス ----
// Space＋ドラッグ（中ボタンでも）：手のひら
// Shift＋Space＋ドラッグ：3D 手のひら（回す）。ドラッグ中に Shift を押していると 15° ずつ
// ダブルクリック：回したのを元に戻す／Alt＋ホイール：拡大・縮小／ホイール：上下（Ctrl・Shift で左右）
// クリック：立体・線を選ぶ（Shift で追加・外す）。何もないところをクリックで選択解除
for (const v of VIEWS) {
  const el = $(v.id);
  const local = (e) => { const r = el.getBoundingClientRect(); return P(e.clientX - r.left, e.clientY - r.top); };
  let drag = null;
  el.addEventListener('pointerdown', (e) => {
    if (e.target.closest('.vtools')) return;   // 図の中のツールのボタン
    if (document.activeElement && document.activeElement !== document.body) document.activeElement.blur();
    closeMenus();
    const q = local(e);
    const grab = () => { try { el.setPointerCapture(e.pointerId); } catch (_) { /* つかめなくても動かす */ } };
    // 虫眼鏡：Ctrl+Space（Alt も押すと縮小）、またはズームツール（Z）。クリックした所を中心に
    const zoomTool = e.button === 0 && ((S.spaceDown && (e.ctrlKey || e.metaKey)) || (!S.spaceDown && S.tool === 'zoom'));
    if (zoomTool) {
      // クリック：2 倍（Alt で半分）。ドラッグ：囲んだ所がその図いっぱいになる（イラレと同じ）
      e.preventDefault(); grab();
      drag = { type: 'zoombox', s: q, b: q, alt: e.altKey };
      return;
    }
    if (e.button === 0 && ((S.spaceDown && e.shiftKey) || (!S.spaceDown && S.tool === 'rotView'))) {   // Shift+Space か回転ビューツール
      e.preventDefault(); grab();
      drag = { type: 'orbit', s: q, o: { ...V3.rot[v.id] } };
      updateCursor();
      return;
    }
    if (e.button === 1 || (e.button === 0 && (S.spaceDown || S.tool === 'hand'))) {
      e.preventDefault(); grab();
      drag = { type: 'pan', s: q, o: P(V3.pan[v.id].x, V3.pan[v.id].y) };
      updateCursor();
      return;
    }
    if (e.button !== 0) return;
    // 写真の大きさ合わせ：その写真の図でクリックした点
    if (S.calib) {
      const f = findItem(S.calib.id);
      if (S.calib.view !== v.id || !f) { toast(`${PLACE_VIEWS[S.calib.view] || 'その写真の図'}でクリックしてください（Esc でやめる）`); return; }
      if (!editable(v.id)) { toast('回して見ている図ではクリックできません（ダブルクリックで戻す）'); return; }
      imgCalibClick(viewToLocal(v.id, q, planeOf(f.item)));
      return;
    }
    // 面の厚みの緑の矢印をつかむ（ほかをクリックしたら矢印は消す）
    const th = typeof thickHit === 'function' && thickHit(v.id, q);
    if (th) { grab(); drag = th; renderViews(); return; }
    if (V3.thick && V3.thick.view === v.id) V3.thick = null;
    // ダイレクト選択ツール：上の面のアンカー（丸）をつかむ（どの向きから見ていても）
    if (effectiveTool(e) === 'direct') { const td = viewTopDown(v.id, q, e); if (td) { if (td !== true) { grab(); drag = td; } return; } }
    // ダイレクト選択ツールで立体の面をクリック：その面のアンカーだけを選ぶ（ドラッグでその面を動かす）。Shift で足す・外す
    if (effectiveTool(e) === 'direct' && !S.hideEdges) { const fd = viewFaceDown(v.id, q, e); if (fd) { if (fd !== true) { grab(); drag = fd; } return; } }
    // ペン：その図の向きの板の上に描く（回して見ているときは描けない）
    if (effectiveTool(e) === 'pen') {
      if (!editable(v.id)) { toast('回して見ている図では描けません（ダブルクリックで戻す）'); return; }
      grab(); drag = { type: 'pen' };
      viewPenDown(v.id, e, q);
      if (!S.drag) drag = null;
      return;
    }
    // スポイト：クリックしたものの色と厚みを、選んでいるものに写す
    if (effectiveTool(e) === 'eyedropper') {
      const id = hitView(v.id, q.x, q.y) || hitFlat(v.id, q), f = id && findItem(id);
      if (f) eyedropFrom(f.item, true);
      return;
    }
    // 折りたたみツール：折り線をクリックでオレンジ、オレンジがあれば面（どこでも）をドラッグで折る。選んだり動かしたりはしない
    if (effectiveTool(e) === 'fold') { const fd = foldToolDown(v.id, q); if (fd) { grab(); drag = fd; } return; }
    if (S.drawing) endDrawing();
    // 取っ手：伸び縮み
    const hd = !e.shiftKey && hitViewHandle(v.id, q);
    if (hd) { grab(); drag = startViewXf(v.id, 'scale', hd, q); return; }
    // 枠の角の少し外：回す
    const rz = !e.shiftKey && !NODE_TOOLS.has(effectiveTool(e)) && hitViewRotate(v.id, q);   // 枠が出ているツールなら、どれでも角の外で回せる
    if (rz) { grab(); drag = startViewRotate(v.id, rz, q); return; }
    // 回転ツール（R）：どこをドラッグしても、選んだものを枠の真ん中で回す（Shift で 45° ずつ）
    if (effectiveTool(e) === 'rotate') {
      const sr = selRange();
      if (!sr) { toast('先に回すものを選んでください'); return; }
      if (!canRotate(sr.items)) { toast('折りたたみの面・回転体は、正面図・側面図ではまだ回せません'); return; }
      grab(); drag = startViewRotate(v.id, null, q);
      return;
    }
    // 折りたたみ：オレンジの折り線があるときは、ほかの線（緑）をつかんで折る
    const toScr3 = (w) => localToViewW(v.id, w);
    const oh = S.foldHinge && findHinge(S.foldHinge);
    // 回転ハンドル（つまみ）：つかんだ側の面が起きる
    const fh = oh && !e.shiftKey && hitFoldHandle(oh, toScr3, q);
    if (fh) {
      const undo = snapshotFolds();
      const d = startHingeDrag(oh, fh.face);
      if (!d) { toast('面のつながりが輪になっているので、ここでは折れません'); return; }
      applyFolds();
      grab();
      if (V3.fit) V3.hold = V3.fit;
      drag = { type: 'fold', d, grab2: fh.p2, s: q, moved: false, undo };
      V3.handleActive = fh.face.id;
      renderViews();
      return;
    }
    if (oh && !e.shiftKey) {
      const gl = hitGrabLine(oh, toScr3, q);
      if (gl) {
        const undo = snapshotFolds();
        const d = startHingeDrag(oh, gl.face);
        if (!d) { toast('面のつながりが輪になっているので、この線では折れません'); return; }
        applyFolds();
        grab();
        if (V3.fit) V3.hold = V3.fit;
        drag = { type: 'fold', d, grab2: gl.mid, gl, s: q, moved: false, undo };
        V3.grabLine = { face: gl.face.id, seg: gl.seg, active: true };
        renderViews();
        return;
      }
    }
    // 折り線をクリック → オレンジ（もう一度クリックで外す）
    // 折った箱は辺のほとんどが折り線なので、折り線の上でも「ドラッグなら移動」にする（クリックだけならオレンジ）
    const hh = !e.shiftKey && hitHinge(toScr3, q);
    // 立体・線をクリック
    const id = hitView(v.id, q.x, q.y) || hitFlat(v.id, q);
    const f = id && findItem(id);
    const pickFace = () => {
      const target = topOf(f.item);
      const ls = leaves([target]);
      const wasSel = ls.every((it) => S.sel.has(it.id) && isFullySel(it));
      if (e.shiftKey && wasSel) { ls.forEach((it) => S.sel.delete(it.id)); afterSelect(); render(); updateUI(); return false; }
      if (e.shiftKey || !wasSel) selectNode(target, e.shiftKey);
      afterSelect(); render(); updateUI();
      return true;
    };
    if (hh) { grab(); drag = { type: 'hingeOrMove', hh, pickFace: f ? pickFace : null, s: q }; return; }
    if (f) {
      if (pickFace()) { grab(); drag = startViewXf(v.id, 'move', null, q); }   // 回して見ている図でも、床と平行に動かせる
      return;
    }
    // 枠の中（何もないところでも）：移動
    if (!e.shiftKey && insideViewBox(v.id, q)) { grab(); drag = startViewXf(v.id, 'move', null, q); return; }
    if (!e.shiftKey) { S.sel.clear(); S.foldHinge = null; }
    afterSelect(); render(); updateUI();
  });
  el.addEventListener('pointermove', (e) => {
    const q = local(e);
    S.mouseView = v.id;   // Ctrl＋＋・Ctrl＋－ は、マウスがある図を拡大・縮小する
    if (typeof infoMouse === 'function') { if (editable(v.id)) { const pl = planeForView(v.id, 0); infoMouse(v.id, toWorld(pl, viewToLocal(v.id, q, pl))); } else infoMouse(v.id, null); }
    // キーを離したのが伝わらなかったとき（Ctrl+G のあとなど）も、マウスを動かせば正しい状態に戻す
    if (!drag && ((e.ctrlKey || e.metaKey) !== !!S.keys.ctrl || e.altKey !== !!S.keys.alt || e.shiftKey !== !!S.keys.shift)) refreshMods(e);
    if (!drag) { hoverView(v.id, q); return; }
    if (drag.type === 'zoombox') { drag.b = q; drawZoomBox3d(v.id, drag); return; }
    if (drag.type === 'pen') { viewPenMove(e, q); return; }
    if (drag.type === 'thick') { showTip(v.id, q, thickMove(drag, q, e)); return; }
    if (drag.type === 'top') { viewTopMove(drag, q, e); showTip(v.id, q, drag.moved ? drag.tip : ''); return; }
    // 折り線の上から動かし始めた：面を選んで、移動に切り替える
    if (drag.type === 'hingeOrMove') {
      if (Math.hypot(q.x - drag.s.x, q.y - drag.s.y) < 3) return;
      const s0 = drag.s;
      drag = drag.pickFace && drag.pickFace() ? startViewXf(v.id, 'move', null, s0) : (insideViewBox(v.id, s0) ? startViewXf(v.id, 'move', null, s0) : null);
      if (drag) { moveViewXf(drag, q, e); showTip(v.id, q, drag.moved ? drag.tip : ''); }
      return;
    }
    if (drag.type === 'axisRot') { axisRotMove(drag, q, e); showTip(v.id, q, drag.moved ? drag.tip : ''); return; }
    if (drag.type === 'fold') {
      if (!drag.moved && Math.hypot(q.x - drag.s.x, q.y - drag.s.y) < 3) return;
      drag.moved = true;
      const raw = hingeAngleToward(drag.d, drag.grab2, (w) => localToViewW(v.id, w), q);
      const deg = snapFoldDeg(raw, e.shiftKey);
      setHingeDeg(drag.d.h.A, drag.d.h.B, deg);
      render(); updateUI();
      showTip(v.id, q, `角度 ${r2(deg)}°`);
      return;
    }
    if (drag.type === 'vxf') { moveViewXf(drag, q, e); showTip(v.id, q, drag.moved ? drag.tip : ''); return; }
    if (drag.type === 'pan') V3.pan[v.id] = P(drag.o.x + q.x - drag.s.x, drag.o.y + q.y - drag.s.y);
    else {
      // 横に動かすと横に回る、縦に動かすと見下ろす・見上げる（0.5° / px）
      let yaw = drag.o.yaw - (q.x - drag.s.x) * 0.5;
      let pitch = drag.o.pitch + (q.y - drag.s.y) * 0.5;
      if (e.shiftKey) { yaw = Math.round(yaw / SNAP_DEG) * SNAP_DEG; pitch = Math.round(pitch / SNAP_DEG) * SNAP_DEG; }
      pitch = Math.max(-90, Math.min(90, pitch));
      V3.rot[v.id] = { yaw: ((yaw % 360) + 360) % 360, pitch };
    }
    renderViews();
  });
  const end = (e) => {
    if (!drag) return;
    const cancel = e && e.type === 'pointercancel';
    V3.arrowActive = null;
    if (cancel) {
      // 途中で中断された（ほかの窓に切り替わった、など）：元に戻して終わる
      if (drag.type === 'fold' && drag.undo) restoreFolds(drag.undo);
      if (drag.type === 'axisRot') { restore3d(drag.snap); restoreFolds(drag.undo); applyFolds(); }
      if (drag.type === 'vxf' && drag.moved) { if (drag.kind === 'move3d' || drag.kind === 'rotate' || drag.kind === 'scale3d') moveViewXf3dReset(drag); else { restoreFrom(drag.subs); for (const it of drag.sr.items) { const o = drag.x3d.get(it.id); if (o) it.x3d = { ...o }; else delete it.x3d; } restorePlateT(drag); } }
      if (drag.type === 'pen') endViewPen(e, local(e));
      if (drag.type === 'thick') thickEnd(drag, true);
      if (drag.type === 'top') endViewTop(drag, true);
      if (drag.type === 'zoombox') drawZoomBox3d(v.id, null);
      V3.hold = null; V3.grabLine = null; V3.handleActive = null; V3.vxf = null; showTip(v.id, null, '');
      drag = null; render(); updateUI(); updateCursor();
      return;
    }
    if (drag.type === 'zoombox') { drag.b = local(e); endZoomBox3d(v.id, drag); }
    if (drag.type === 'pen') endViewPen(e, local(e));
    if (drag.type === 'thick') { thickEnd(drag, false); showTip(v.id, null, ''); }
    if (drag.type === 'top') { endViewTop(drag, false); showTip(v.id, null, ''); }
    if (drag.type === 'hingeOrMove') {   // 動かさずに離した：折り線をオレンジに（もう一度で外す）
      const k = hingeKey(drag.hh.A, drag.hh.B);
      S.foldHinge = S.foldHinge === k ? null : k;
      S.foldHingeAuto = false;
      V3.grabLine = null;
      render(); updateUI();
    }
    if (drag.type === 'fold') { V3.hold = null; V3.grabLine = null; V3.handleActive = null; showTip(v.id, null, ''); render(); commit(); }
    if (drag.type === 'axisRot') {
      V3.hold = null; showTip(v.id, null, '');
      if (drag.moved) { render(); commit(); }
      else if (drag.pendingEdge) { S.foldAxis = drag.pendingEdge; render(); updateUI(); }   // クリックだけ：その辺を軸に
      else render();
    }
    if (drag.type === 'vxf') { endViewXf(drag); showTip(v.id, null, ''); }
    drag = null; updateCursor();
  };
  el.addEventListener('pointerup', end);
  el.addEventListener('pointercancel', end);
  el.addEventListener('pointerleave', () => { if (!drag) el.dataset.hover = ''; updateViewsCursor(); });
  // ダブルクリック：回して見ているときは元の向きに戻す。元の向きのときは、面に厚みを付ける緑の矢印を出す
  // ダブルクリック：線を引き上げた面なら緑の矢印（面の厚み）、それ以外はその図を元の見え方に戻す（全体が見える大きさ・元の向き）
  el.addEventListener('dblclick', (e) => {
    const q = local(e);
    if (!isRotated(v.id) && SEL_TOOLS.has(S.tool) && typeof thickPick === 'function') { const a = thickPick(v.id, q); if (a && !a.err) { thickDblClick(v.id, q); return; } }
    resetView3d(v.id);
  });
  el.addEventListener('contextmenu', (e) => e.preventDefault());
  el.addEventListener('wheel', (e) => {
    e.preventDefault();
    const q = local(e);
    const pinch = e.ctrlKey && !Number.isInteger(e.deltaY);
    if (e.altKey || pinch) zoomView3d(v.id, q.x, q.y, V3.kv[v.id] * Math.exp(-e.deltaY * (pinch ? 0.01 : 0.0015)));
    else {
      const p0 = V3.pan[v.id];
      V3.pan[v.id] = e.ctrlKey || e.shiftKey ? P(p0.x - (e.deltaY || e.deltaX), p0.y) : P(p0.x - e.deltaX, p0.y - e.deltaY);
      renderViews();
    }
  }, { passive: false });
}
// カーソル：Space で手のひら、Shift＋Space で回す、取っ手の上で伸び縮みの矢印、ふだんは黒い矢印
const HANDLE_CURSORS = { n: 'ns-resize', s: 'ns-resize', e: 'ew-resize', w: 'ew-resize', nw: 'nwse-resize', se: 'nwse-resize', ne: 'nesw-resize', sw: 'nesw-resize' };
// 折りたたみツールで押したとき。折るドラッグを始めるなら、その drag を返す
function foldToolDown(id, q) {
  const toScr3 = (w) => localToViewW(id, w);
  const oh = S.foldHinge && findHinge(S.foldHinge);
  const begin = (face, grab2, extra) => {
    const undo = snapshotFolds();
    const d = startHingeDrag(oh, face);
    if (!d) { toast('面のつながりが輪になっているので、ここでは折れません'); return null; }
    applyFolds();
    if (V3.fit) V3.hold = V3.fit;
    renderViews();
    return { type: 'fold', d, grab2, s: q, moved: false, undo, ...extra };
  };
  // オレンジの折り線があるとき：つまみ・緑の線
  if (oh) {
    const fh = hitFoldHandle(oh, toScr3, q);
    if (fh) { V3.handleActive = fh.face.id; return begin(fh.face, fh.p2); }
    const gl = hitGrabLine(oh, toScr3, q);
    if (gl) { V3.grabLine = { face: gl.face.id, seg: gl.seg, active: true }; return begin(gl.face, gl.mid, { gl }); }
  }
  // 折り線をクリック：オレンジにする（もう一度で外す）
  const hh = hitHinge(toScr3, q, 7);
  if (hh) {
    const k = hingeKey(hh.A, hh.B);
    S.foldHinge = S.foldHinge === k ? null : k;
    S.foldHingeAuto = false; V3.grabLine = null; S.foldAxis = null;
    render(); updateUI();
    return null;
  }
  // ほかの辺（1 枚の面のふち・立体の辺）をクリック：その辺を回す軸にする（オレンジ。もう一度で外す）
  const ed = hitAxisEdge(id, q, 6);
  if (ed) {
    const same = S.foldAxis && S.foldAxis.id === ed.id && v3len(v3sub(S.foldAxis.a, ed.a)) < 1e-6 && v3len(v3sub(S.foldAxis.b, ed.b)) < 1e-6;
    // 軸があって、回すものの別の辺の上で押した：ドラッグなら回す、動かさずに離したらその辺を新しい軸に
    if (S.foldAxis && !same && axisRotItems().some((it) => it.id === ed.id)) { const d = startAxisRot(id, q); if (d) { d.pendingEdge = ed; return d; } }
    S.foldAxis = same ? null : ed;
    S.foldHinge = null; S.foldHingeAuto = false; V3.grabLine = null;
    render(); updateUI();
    return null;
  }
  // オレンジの折り線があって、そのつながりの面をつかんだ：つかんだ側を折る（つかんだ点がマウスについてくる）
  if (oh) {
    const id2 = hitView(id, q.x, q.y), f = id2 && findItem(id2), face = f && f.item;
    const side = face ? foldSide(oh, face) : null;
    if (side && (side.has(oh.A.id) || side.has(oh.B.id))) return begin(face, viewToLocal(id, q, planeOf(face)));
  }
  // 軸（オレンジの辺）があるとき：その辺のもの（つながった面は全部）を、軸のまわりに回す
  if (S.foldAxis) { const d = startAxisRot(id, q); if (d) return d; }
  toast(S.foldAxis ? '回すもの（オレンジの辺のもの）をドラッグしてください。ほかの辺をクリックすると軸が替わる' : oh ? '折る側の面をドラッグしてください（オレンジの折り線のつながりの面）。ほかの折り線をクリックすると、そちらに替わる' : '折り線（面と面の境目）をクリックしてオレンジにしてから、折る側の面をドラッグします');
  return null;
}
// ---- 好きな辺を軸に回す（折りたたみツール） ----
// 辺の候補：パスのアンカーとアンカーを結ぶ直線（曲線の辺は両端を結ぶ線）。押し出した立体は底と上の辺も
function axisEdgesOf(it) {
  if (it.img || (typeof isRevolve === 'function' && isRevolve(it)) || (typeof hasTop === 'function' && hasTop(it))) return [];
  const pl = planeOf(it), n = planeNormal(pl), x = extrudeOf(it), out = [];
  const lifts = x ? [x.z0, x.z0 + x.h] : [0];
  for (const sb of it.subs) {
    const ns = sb.nodes, L = ns.length;
    for (let i = 0; i < (sb.closed ? L : L - 1); i++) {
      const A = toWorld(pl, ns[i]), B = toWorld(pl, ns[(i + 1) % L]);
      for (const z of lifts) out.push({ a: [A.x + n[0] * z, A.y + n[1] * z, A.z + n[2] * z], b: [B.x + n[0] * z, B.y + n[1] * z, B.z + n[2] * z] });
    }
    if (x) for (let i = 0; i < L; i++) { const A = toWorld(pl, ns[i]); out.push({ a: [A.x + n[0] * x.z0, A.y + n[1] * x.z0, A.z + n[2] * x.z0], b: [A.x + n[0] * (x.z0 + x.h), A.y + n[1] * (x.z0 + x.h), A.z + n[2] * (x.z0 + x.h)] }); }   // 縦の辺
  }
  return out.filter((e) => v3len(v3sub(e.b, e.a)) > 1e-6);
}
function hitAxisEdge(id, q, tolPx) {
  const sc = (w) => localToViewW(id, { x: w[0], y: w[1], z: w[2] });
  let best = null, bd = tolPx;
  for (const it of modelLeaves()) {
    const f = findItem(it.id);
    if (!f || !isEditable(f)) continue;
    for (const e of axisEdgesOf(it)) { const d = segDist(q, sc(e.a), sc(e.b)); if (d < bd) { bd = d; best = { id: it.id, a: e.a, b: e.b }; } }
  }
  return best;
}
// 軸のまわりに回すもの：その辺のもの（グループならグループごと）と、折り線でつながった面全部
function axisRotItems() {
  const f = S.foldAxis && findItem(S.foldAxis.id);
  return f ? expandFoldComps(leaves([topOf(f.item)])) : [];
}
// 回す：折りたたみの面（つながった面・1 枚の面とも）は土台の置き方（fold.base）を、ほかは置き方（plane）を回す
function rotateAboutAxis(items, c, k, ang) {
  const done = new Set();
  const rf = (b) => ({ o: tidy(v3add(c, v3rotAxis(v3sub(b.o, c), k, ang)).map((x) => Math.round(x * 1e9) / 1e9)), u: tidy(v3rotAxis(b.u, k, ang)), v: tidy(v3rotAxis(b.v, k, ang)) });
  for (const t of foldTrees()) {
    if (!t.comp.some((f) => items.includes(f))) continue;
    const r = t.root, b = (r.fold && r.fold.base) || PLANE_TOP;
    r.fold = { ...(r.fold || {}), base: rf(b) };
    t.comp.forEach((f) => done.add(f));
  }
  const rest = items.filter((it) => !done.has(it));
  if (rest.length) rotateItemsAxis(rest, c, k, ang);
  applyFolds();
}
function startAxisRot(id, q) {
  const items = axisRotItems();
  if (!items.length) { S.foldAxis = null; return null; }
  if (items.some((it) => typeof isRevolve === 'function' && isRevolve(it))) { toast('回転体は、まだ辺を軸に回せません'); return null; }
  // つかんだ点：マウスの下の、オレンジの辺のものの板の上の点（板が真横を向いていれば、軸の真ん中から少し離れた点）
  const f = findItem(S.foldAxis.id), pl = planeOf(f.item), a = S.foldAxis.a, b = S.foldAxis.b;
  let w = toWorld(pl, viewToLocal(id, q, pl)), wp = [w.x, w.y, w.z];
  const k = v3mul(v3sub(b, a), 1 / v3len(v3sub(b, a)));
  const rel = v3sub(wp, a), radial = v3sub(rel, v3mul(k, v3dot(rel, k)));
  if (v3len(radial) < 1e-3) return null;
  if (V3.fit) V3.hold = V3.fit;
  return { type: 'axisRot', view: id, s: q, moved: false, items, c: a, k, grab: wp, prev: 0, snap: snap3d(items), undo: snapshotFolds() };
}
// マウスに、つかんだ点がいちばん近づく角度（その前の角度に近い方を選ぶ）
function axisRotMove(d, q, e) {
  if (!d.moved && Math.hypot(q.x - d.s.x, q.y - d.s.y) < 3) return;
  d.moved = true;
  const sc = (w) => localToViewW(d.view, { x: w[0], y: w[1], z: w[2] });
  const rot = (deg) => v3add(d.c, v3rotAxis(v3sub(d.grab, d.c), d.k, (deg * Math.PI) / 180));
  const cost = (deg) => { const s = sc(rot(deg)); return Math.hypot(s.x - q.x, s.y - q.y) + Math.abs(deg - d.prev) * 0.02; };
  let best = d.prev, bc = cost(best);
  for (let x = -180; x <= 180; x += 2) { const c = cost(x); if (c < bc) { bc = c; best = x; } }
  for (let x = best - 2; x <= best + 2; x += 0.1) { const c = cost(x); if (c < bc) { bc = c; best = x; } }
  const deg = snapFoldDeg(best, e.shiftKey);
  d.prev = deg;
  restore3d(d.snap); restoreFolds(d.undo);
  rotateAboutAxis(d.items, d.c, d.k, (deg * Math.PI) / 180);
  d.tip = `回転 ${r2(deg)}°（オレンジの辺のまわり）`;
  render(); updateUI();
}
function updateViewsCursor() {
  for (const v of VIEWS) {
    const el = $(v.id), hv = el.dataset.hover;
    const zoom = (S.spaceDown && S.keys.ctrl) || (!S.spaceDown && S.tool === 'zoom');
    el.style.cursor = zoom ? (S.keys.alt ? 'zoom-out' : 'zoom-in')
      : S.spaceDown ? (S.keys.shift ? ROTATE_CURSORS.ne : 'grab')
      : S.tool === 'hand' ? 'grab'
      : S.tool === 'rotView' ? ROTATE_CURSORS.ne
      : S.tool === 'fold' ? (hv === 'grab' ? 'grab' : 'crosshair')
      : hv === 'grab' ? 'grab' : hv && hv.startsWith('rot-') ? ROTATE3D_CURSORS[hv.slice(4)] : HANDLE_CURSORS[hv]
      || ((S.tool === 'pen' || S.tool === 'eyedropper' || S.tool === 'rotate') && !S.keys.ctrl ? 'crosshair' : displayTool() === 'direct' ? DIRECT_CURSOR : SELECT_CURSOR);   // ダイレクト選択ツールは白い矢印
  }
}
function hoverView(id, q) {
  if (!V3.ok) return;
  const busy = S.spaceDown || S.tool === 'zoom' || S.tool === 'hand' || S.tool === 'rotView';
  const rz = busy || NODE_TOOLS.has(displayTool()) ? null : !hitViewHandle(id, q) && hitViewRotate(id, q);
  $(id).dataset.hover = busy ? '' : hitViewHandle(id, q) || (rz ? 'rot-' + rz : '');
  const ah = !busy && hitViewHandle(id, q) === 'n' && (viewBox(id) || {}).arrow ? id : null;   // 押し出しの矢印にマウスが乗ったら青
  if (ah !== (V3.arrowHover || null)) { V3.arrowHover = ah; drawViewBox(id); }
  // オレンジの折り線があるとき、つかめる線にマウスが乗ったら緑
  const oh = S.foldHinge && !S.spaceDown && SEL_TOOLS.has(S.tool) && findHinge(S.foldHinge);
  const hd = oh ? hitFoldHandle(oh, (w) => localToViewW(id, w), q) : null;
  if ((hd ? hd.face.id : null) !== (V3.handleHover || null)) { V3.handleHover = hd ? hd.face.id : null; for (const v of VIEWS) drawViewBox(v.id); drawOverlay(); }
  const gl = oh && !hd ? hitGrabLine(oh, (w) => localToViewW(id, w), q) : null;
  const next = gl ? { face: gl.face.id, seg: gl.seg, view: id } : null;
  if (JSON.stringify(V3.grabLine || null) !== JSON.stringify(next)) { V3.grabLine = next; for (const v of VIEWS) drawViewBox(v.id); }
  if (gl || hd) $(id).dataset.hover = 'grab';
  updateViewsCursor();
}
// ドラッグ中の数値
function showTip(id, q, text) {
  const tip = V3.views[id] && V3.views[id].box.querySelector('.vtip');
  if (!tip) return;
  tip.hidden = !text || !q;
  if (tip.hidden) return;
  tip.textContent = text;
  tip.style.left = q.x + 14 + 'px'; tip.style.top = q.y + 10 + 'px';
}
