'use strict';
// イラレCAD：写真の配置（イラレの「ファイル → 配置」）
//   上の「配置」（Ctrl+Shift+P）か、写真のファイルを画面にドロップ
//   置く図はパネルの「写真」で選ぶ：平面図（床）・正面図（奥の壁）・側面図（左の壁）
//   写真は図ごとの「下絵」レイヤー（いちばん下）に入る。描くレイヤーは元のまま（写真の上をすぐなぞれる）
//   置いた直後は、アートボードの幅に合わせた大きさ。「2 点で大きさ合わせ」で実物の寸法に合わせる

const PLACE_VIEWS = { plan: '平面図', viewFront: '正面図', viewSide: '側面図' };
// 図ごとの下絵レイヤー（なければ、いちばん下に作る）
function templateLayer(view) {
  const name = `下絵（${PLACE_VIEWS[view]}）`;
  let L = doc.layers.find((x) => x.template === view);
  if (!L) {
    L = { id: uid(), name, color: '#9a9a9a', visible: true, locked: false, template: view, items: [] };
    doc.layers.unshift(L);
  }
  if (!L.visible) L.visible = true;
  if (L.locked) L.locked = false;
  return L;
}
// 写真のアイテムを作る（四隅：左上・右上・右下・左下）
function makeImageItem(assetId, view, pw, ph) {
  const ar = ph / Math.max(1, pw);
  let w, x0, y0, plane = null;
  if (view === 'viewFront') { w = doc.width; x0 = 0; y0 = -w * ar; plane = planeFront(0); }          // 奥（y=0）の壁。下の辺が床
  else if (view === 'viewSide') { w = doc.height; x0 = -doc.height; y0 = -w * ar; plane = planeSide(0); }   // 左（x=0）の壁
  else { w = Math.min(doc.width, doc.height / ar); x0 = (doc.width - w) / 2; y0 = (doc.height - w * ar) / 2; }   // 床：アートボードに入る大きさで真ん中
  const h = w * ar;
  const nd = (x, y) => ({ x, y, hin: null, hout: null, smooth: false });
  const it = { id: uid(), subs: [{ closed: true, nodes: [nd(x0, y0), nd(x0 + w, y0), nd(x0 + w, y0 + h), nd(x0, y0 + h)] }], fill: null, stroke: null, sw: 0.35, rule: 'nonzero', hidden: false, locked: false, img: { a: assetId, op: 0.5 } };
  if (plane) it.plane = plane;
  return it;
}
// 写真のファイルか（種類が空のときは拡張子で）
const IMG_TYPES = /^image\/(png|jpeg|gif|webp)$/, IMG_EXT = /\.(png|jpe?g|jfif|gif|webp)$/i;
const isPhotoFile = (f) => !!f && (IMG_TYPES.test(f.type) || (!f.type && IMG_EXT.test(f.name)));
async function placeImageFile(file, view = $('imgView').value) {
  if (!isPhotoFile(file)) {
    toast(file && /heic|heif|avif/i.test(file.type + file.name) ? 'iPhone などの HEIC・AVIF の写真は読めません。JPG にしてから置いてください' : 'JPG か PNG の写真を選んでください');
    return;
  }
  try {
    await placeImageFile2(file, view);
  } catch (err) {
    toast('写真を置けませんでした：' + err.message);
    console.error(err);
  }
}
async function placeImageFile2(file, view) {
  const r = await imgReadFile(file);
  const id = uid();
  imgRegister(id, r.src, r.w, r.h);
  imgDbPut(id, r);
  if (S.drawing) endDrawing();
  const L = templateLayer(view), it = makeImageItem(id, view, r.w, r.h);
  L.items.push(it);
  if (S.activeLayer === L.id) { const top = doc.layers.filter((x) => !x.template && !x.drawing).pop(); if (top) S.activeLayer = top.id; }
  S.sel.clear(); selItem(it, true);
  // 正面図・側面図に置いたときは、その図を元の向き・大きさに戻して、写真が見えるようにする
  if (V3.views[view]) { const v = VIEWS.find((w) => w.id === view); V3.kv[view] = 1; V3.pan[view] = P(0, 0); V3.rot[view] = { yaw: v.yaw, pitch: 0 }; }
  render(); commit(); updateUI();
  toast(`写真を${PLACE_VIEWS[view]}に置きました（${r.w}×${r.h}px）。パネルの「2 点で大きさ合わせ」で実物の寸法に合わせられます`);
}
function placeImage() {
  const inp = $('imgInput');
  inp.value = '';
  inp.click();
}
$('imgInput').addEventListener('change', (e) => { const f = e.target.files[0]; if (f) placeImageFile(f); e.target.value = ''; });
$('btnPlace').addEventListener('click', placeImage);
$('btnImgCalib').addEventListener('click', startImgCalib);
$('inImgOp').addEventListener('change', (e) => {
  const v = parseFloat(e.target.value), ims = selectedItems().filter(isImage);
  if (!ims.length || !Number.isFinite(v)) { updateImgPanel(); return; }
  ims.forEach((it) => { it.img.op = Math.max(5, Math.min(100, v)) / 100; });
  render(); commit(); e.target.blur();
});
// パネルの「写真」：選んでいる写真の不透明度
function updateImgPanel() {
  const ims = selectedItems().filter(isImage);
  $('inImgOp').disabled = !ims.length;
  $('btnImgCalib').disabled = ims.length !== 1;
  $('inImgOp').value = ims.length ? Math.round(ims[ims.length - 1].img.op * 100) : '';
}
// 写真のファイルを画面にドロップ：パネルで選んでいる図に置く（SVG は今までどおり）
for (const id of ['stageWrap', 'viewFront', 'viewSide']) {
  const el = $(id);
  if (!el) continue;
  el.addEventListener('dragover', (e) => e.preventDefault());
  el.addEventListener('drop', (e) => {
    const f = [...e.dataTransfer.files].find((x) => isPhotoFile(x) || /heic|heif|avif/i.test(x.type + x.name));
    if (!f) return;
    e.preventDefault(); e.stopImmediatePropagation();
    placeImageFile(f, id === 'stageWrap' ? 'plan' : id);
  }, true);
}
