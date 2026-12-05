'use strict';
// イラレCAD：写真（配置した画像）
//   写真は「四角いパス＋it.img」として持つ。パスの 4 つのアンカー（左上・右上・右下・左下の順）が写真の四隅
//   こうしておくと、選ぶ・動かす・拡大縮小・回す・ロック・レイヤーが、ふつうのパスと同じに使える
//   it.img = { a: 写真の id（アセット）, op: 不透明度 0〜1 }
//   どの図に出すか：床の写真は平面図だけ、正面の板の写真は正面図だけ、側面の板の写真は側面図だけ（背景・下絵として）
//   形にはしない：押し出し・回転体・折りたたみ・パスファインダー・STL・AI の受け渡しから外す
//
// 写真そのもの（データ）は doc に入れない（取り消しの履歴が写真の数だけ重くなるため）
//   IMG.assets：id → { src（dataURL）, url（表示用の objectURL）, w, h（ピクセル） }
//   自動保存：写真は IndexedDB（localStorage には入らない大きさ）。.icad に保存するときは assets にまとめて入れる

const IMG = { assets: new Map() };
const IMG_MAX_PX = 2048;   // 取りこむときに、長い辺をこの大きさまで縮める（重くならないように）
const isImage = (it) => !!(it && !isGroup(it) && it.img);
// 写真を出す図：'plan'（平面図）・'viewFront'・'viewSide'・'other'
function imgView(it) {
  if (!it.plane) return 'plan';
  const k = planeKind(it.plane);
  return k === 'top' ? 'plan' : k === 'front' ? 'viewFront' : k === 'side' ? 'viewSide' : 'other';
}
const imgAsset = (it) => (isImage(it) ? IMG.assets.get(it.img.a) || null : null);
// 写真の四隅（パスの 2D の点）：左上・右上・右下・左下
const imgCorners = (it) => it.subs[0].nodes.slice(0, 4);
// 写真の形を「平行四辺形」に保つ（四隅を 1 つずつ動かすと、平面図の SVG と正面図の板で写真の見え方がずれるため）
//   アンカーは左上・右上・左下の 3 つで決め、右下は 右上＋左下−左上。方向線は付けない。アンカーが増えたら 4 つに戻す
function imgFixShape(it) {
  const sb = it.subs[0];
  if (!sb || sb.nodes.length < 4) return;
  const [a, b, , d] = sb.nodes;
  const nd = (x, y) => ({ x, y, hin: null, hout: null, smooth: false });
  sb.nodes = [nd(a.x, a.y), nd(b.x, b.y), nd(b.x + d.x - a.x, b.y + d.y - a.y), nd(d.x, d.y)];
  sb.closed = true;
  it.subs = [sb];
}
function normalizeImage(it) {
  const a = it.img;
  it.img = { a: typeof a.a === 'string' ? a.a : '', op: Number.isFinite(a.op) ? Math.max(0.05, Math.min(1, a.op)) : 0.5 };
  delete it.x3d; delete it.rev; delete it.thick; delete it.fold;
  const sb = it.subs && it.subs[0];
  if (!sb || sb.nodes.length < 4) it.subs = [{ closed: true, nodes: [P(0, 0), P(10, 0), P(10, 10), P(0, 10)].map((p) => ({ x: p.x, y: p.y, hin: null, hout: null, smooth: false })) }];
  it.subs = [it.subs[0]];
  imgFixShape(it);
}

// ---- 写真のデータ ----
// dataURL → アセットに登録（同じ id ならそのまま）
function imgRegister(id, src, w, h) {
  let a = IMG.assets.get(id);
  if (a && a.src === src) return a;
  if (a && a.url !== a.src) URL.revokeObjectURL(a.url);   // 同じ id で中身がちがう（別のファイルを開いた）ときは入れ替える
  a = { src, w, h, url: src };
  try {
    const m = /^data:([^;,]+);base64,(.*)$/.exec(src);
    if (m) {
      const bin = atob(m[2]), u8 = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) u8[i] = bin.charCodeAt(i);
      a.url = URL.createObjectURL(new Blob([u8], { type: m[1] }));
    }
  } catch (_) { /* dataURL のまま表示 */ }
  IMG.assets.set(id, a);
  return a;
}
// 写真のファイル → 縮めて dataURL に。{ src, w, h }
function imgReadFile(file) {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const el = new Image();
    el.onload = () => { try {
      const k = Math.min(1, IMG_MAX_PX / Math.max(el.naturalWidth, el.naturalHeight));
      const w = Math.max(1, Math.round(el.naturalWidth * k)), h = Math.max(1, Math.round(el.naturalHeight * k));
      const cv = document.createElement('canvas');
      cv.width = w; cv.height = h;
      cv.getContext('2d').drawImage(el, 0, 0, w, h);
      URL.revokeObjectURL(url);
      const png = /png|gif|webp/i.test(file.type);   // 透明があるかもしれないものは PNG のまま
      resolve({ src: cv.toDataURL(png ? 'image/png' : 'image/jpeg', 0.88), w, h });
    } catch (err) { URL.revokeObjectURL(url); reject(new Error('写真を縮められませんでした（' + err.message + '）')); } };
    el.onerror = () => { URL.revokeObjectURL(url); reject(new Error('写真を読めませんでした（JPG・PNG にしてください）')); };
    el.src = url;
  });
}
// doc の中で使っている写真の id
function imgUsedIds(d = doc) {
  const ids = new Set();
  const walk = (arr) => arr.forEach((n) => { if (isGroup(n)) walk(n.children); else if (n.img && n.img.a) ids.add(n.img.a); });
  (d.layers || []).forEach((L) => walk(L.items || []));
  return ids;
}
// .icad に入れる assets（使っている写真だけ）
function imgAssetsFor(d = doc) {
  const out = {};
  for (const id of imgUsedIds(d)) { const a = IMG.assets.get(id); if (a) out[id] = { src: a.src, w: a.w, h: a.h }; }
  return out;
}
// .icad の assets を取りこむ（形が正しいものだけ）
function imgLoadAssets(assets) {
  if (!assets || typeof assets !== 'object') return;
  for (const [id, a] of Object.entries(assets)) {
    if (!a || typeof a.src !== 'string' || !/^data:image\/(png|jpeg|gif|webp);base64,/.test(a.src)) continue;
    imgRegister(id, a.src, +a.w || 0, +a.h || 0);
    imgDbPut(id, { src: a.src, w: +a.w || 0, h: +a.h || 0 });
  }
}

// ---- 自動保存（IndexedDB） ----
let IMG_DB = null;
function imgDb() {
  if (IMG_DB) return IMG_DB;
  IMG_DB = new Promise((resolve) => {
    try {
      const rq = indexedDB.open('illustcad-images', 1);
      rq.onupgradeneeded = () => rq.result.createObjectStore('assets');
      rq.onsuccess = () => resolve(rq.result);
      rq.onerror = () => resolve(null);
    } catch (_) { resolve(null); }
  });
  return IMG_DB;
}
// 写真を自動保存に入れる。終わるまで待ち、失敗したら知らせる（入れた日時 t も持つ：使わなくなった写真を後で片付けるため）
async function imgDbPut(id, rec) {
  const db = await imgDb();
  const fail = () => toast('写真を自動保存に入れられませんでした（容量が足りないかもしれません）。消えないように、.icad に保存してください');
  if (!db) { fail(); return false; }
  return new Promise((res) => {
    try {
      const tx = db.transaction('assets', 'readwrite');
      tx.objectStore('assets').put({ ...rec, t: Date.now() }, id);
      tx.oncomplete = () => res(true);
      tx.onerror = tx.onabort = () => { fail(); res(false); };
    } catch (_) { fail(); res(false); }
  });
}
// 起動したとき：自動保存の図面が使っている写真を読む
//   使っていない写真はすぐには消さない（ほかのタブで開いている図面が使っているかもしれない）。30 日使われなかったものだけ片付ける
const IMG_KEEP_MS = 30 * 24 * 3600 * 1000;
async function imgRestore() {
  const db = await imgDb();
  if (!db) return;
  const used = imgUsedIds();
  try {
    const st = db.transaction('assets', 'readwrite').objectStore('assets');
    const keys = await new Promise((res) => { const r = st.getAllKeys(); r.onsuccess = () => res(r.result); r.onerror = () => res([]); });
    let got = 0;
    await Promise.all(keys.map((k) => new Promise((res) => {
      const r = st.get(k);
      r.onsuccess = () => {
        const a = r.result;
        if (!a || !a.src) { res(); return; }
        if (used.has(k)) { imgRegister(k, a.src, a.w, a.h); got++; st.put({ ...a, t: Date.now() }, k); }   // 使った日を新しく
        else if (!(a.t > Date.now() - IMG_KEEP_MS)) st.delete(k);
        res();
      };
      r.onerror = () => res();
    })));
    if (got) render();
  } catch (_) { /* 読めなくても続ける */ }
}

// ---- 平面図（SVG） ----
function imageEl(it) {
  if (imgView(it) !== 'plan') return '';   // 正面・側面の写真は平面図には出さない
  const [a, b, , d] = imgCorners(it), as = imgAsset(it), dd = Geo.itemD(it);
  const m = `matrix(${b.x - a.x} ${b.y - a.y} ${d.x - a.x} ${d.y - a.y} ${a.x} ${a.y})`;
  const pic = as
    ? `<image href="${as.url}" x="0" y="0" width="1" height="1" preserveAspectRatio="none" transform="${m}" opacity="${it.img.op}" pointer-events="none"/>`
    : `<path d="${dd}" fill="#bbb" opacity="0.5" pointer-events="none"/>`;
  // 枠：選ぶための形（塗りは見えないが、中をクリックすると選べる）。アウトライン表示では細い線
  return pic + `<path data-id="${it.id}" d="${dd}" fill="none" stroke="${S.outline ? '#000' : 'none'}" stroke-width="1" vector-effect="non-scaling-stroke"/>`;
}

// ---- 正面図・側面図（three.js） ----
// 写真ごとに three.js の層を分ける：正面図の写真は 1、側面図の写真は 2（そのカメラだけが見る）
const imgLayer = (it) => (imgView(it) === 'viewFront' ? 1 : imgView(it) === 'viewSide' ? 2 : 3);
const viewImgLayer = (id) => (id === 'viewFront' ? 1 : 2);
function imgTexture(as) {
  if (as.tex) return as.tex;
  const el = new Image();
  const tex = new THREE.Texture(el);
  el.onload = () => { tex.needsUpdate = true; as.ready = true; renderViews(); };
  el.src = as.url;
  if ('colorSpace' in tex && THREE.SRGBColorSpace) tex.colorSpace = THREE.SRGBColorSpace;
  else if (THREE.sRGBEncoding) tex.encoding = THREE.sRGBEncoding;
  as.tex = tex;
  return tex;
}
// 写真の板（四隅に写真を貼る）と枠の線
function imageGroup(it) {
  const g = new THREE.Group();
  const pl = planeOf(it), W = imgCorners(it).map((n) => toThree(toWorld(pl, n)));
  const as = imgAsset(it);
  if (W.length === 4) {
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(W.flatMap((w) => [w.x, w.y, w.z]), 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute([0, 1, 1, 1, 1, 0, 0, 0], 2));
    geo.setIndex([0, 1, 2, 0, 2, 3]);
    const mat = new THREE.MeshBasicMaterial({
      color: as ? 0xffffff : 0xbbbbbb, map: as ? imgTexture(as) : null, transparent: true, opacity: it.img.op,
      side: THREE.DoubleSide, depthWrite: false, polygonOffset: true, polygonOffsetFactor: 4, polygonOffsetUnits: 4,
    });
    const mesh = new THREE.Mesh(geo, mat);
    mesh.renderOrder = -1;   // 背景なので先に描く（形が手前に出る）
    mesh.userData.id = it.id;
    g.add(mesh);
  }
  const line = new THREE.LineLoop(new THREE.BufferGeometry().setFromPoints(W), new THREE.LineBasicMaterial({ color: 0x888888 }));
  g.add(line);
  const L = imgLayer(it);
  g.traverse((o) => o.layers.set(L));
  return g;
}

// ---- 2 点で大きさを合わせる ----
// S.calib = { id, view, pts }。図をクリックした 2 点の間を、入れた長さ（mm）にする（1 点目を中心に縦横そのまま拡大縮小）
function startImgCalib() {
  let ims = selectedItems().filter(isImage);
  if (!ims.length) { const all = allItems().filter((it) => isImage(it) && !it.hidden); if (all.length === 1) ims = all; }   // 写真が 1 つだけなら、選んでいなくてもよい（下絵レイヤーはロックされている）
  if (ims.length !== 1) { toast('大きさを合わせる写真を 1 つ選んでください（ロックしていたら、レイヤーパネルで外してから）'); return; }
  const it = ims[0], view = imgView(it);
  if (view === 'other') { toast('傾いた板の写真は、まだ大きさを合わせられません'); return; }
  S.calib = { id: it.id, view, pts: [] };
  toast(`${view === 'plan' ? '平面図' : view === 'viewFront' ? '正面図' : '側面図'}で、写真の中の長さが分かる 2 点をクリックしてください（Esc でやめる）`);
  updateCursor();
}
function cancelImgCalib() { if (S.calib) { S.calib = null; toast('大きさ合わせをやめました'); updateCursor(); render(); } }
// p：写真のパスの 2D の点
function imgCalibClick(p) {
  const c = S.calib;
  const f = c && findItem(c.id);
  if (!f) { S.calib = null; return; }
  c.pts.push(p);
  if (c.pts.length < 2) { toast('もう 1 点クリックしてください'); renderViews(); drawOverlay(); return; }
  const [a, b] = c.pts, cur = vdist(a, b);
  S.calib = null; updateCursor();
  if (cur < 1e-6) { toast('同じ点です。もう一度やり直してください'); return; }
  openDialog({
    title: '写真の大きさを合わせる',
    fields: [{ id: 'len', label: 'クリックした 2 点の間の長さ', value: fmt(cur), unit: 'mm（実物の長さを入れる）' }],
    copy: false,
    preview: false,
    apply: (v) => {
      const k = v.len / cur;
      if (!(k > 0) || !Number.isFinite(k)) return;
      const it = findItem(c.id) && findItem(c.id).item;
      if (!it) return;
      for (const n of it.subs[0].nodes) { n.x = a.x + (n.x - a.x) * k; n.y = a.y + (n.y - a.y) * k; }
      const L = findItem(c.id).layer;
      if (L.template) { L.locked = true; S.sel.delete(c.id); }   // 合わせたら、なぞりやすいようにロック
      render(); commit(); updateUI();
      toast(`写真を ${fmt(k * 100)}% にしました。写真のレイヤーをロックしたので、上からなぞれます（動かすときはレイヤーパネルでロックを外す）`);
    },
  });
}
