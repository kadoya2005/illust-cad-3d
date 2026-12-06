'use strict';
// イラレCAD：パネル・メニュー・レイヤー

// ================= パネル・メニュー =================
let toastTimer = null;
function toast(msg) {
  const t = $('toast');
  t.textContent = msg; t.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.classList.remove('show'), 3200);
}
function setSwatch(el, color) { el.style.background = color || '#ffffff'; el.classList.toggle('none', !color); }
const r2 = (n) => Math.round(n * 1000) / 1000;   // 表示は小数3けた（mm。Illustrator と同じ）
const ICON_EYE = '<svg viewBox="0 0 16 16"><path d="M1 8s2.5-5 7-5 7 5 7 5-2.5 5-7 5-7-5-7-5z" fill="none" stroke="currentColor" stroke-width="1.3"/><circle cx="8" cy="8" r="2.2" fill="currentColor"/></svg>';
const ICON_LOCK = '<svg viewBox="0 0 16 16"><rect x="3" y="7" width="10" height="7" rx="1" fill="currentColor"/><path d="M5 7V5a3 3 0 0 1 6 0v2" fill="none" stroke="currentColor" stroke-width="1.4"/></svg>';

const MENUS = {
  object: [
    ['移動…', 'Enter', () => openXfDialog('move')], ['変形の繰り返し', 'Ctrl+D', transformAgain], '-',
    ['グループ', 'Ctrl+G', groupSelection], ['グループ解除', 'Ctrl+Shift+G', ungroupSelection], '-',
    ['連結', 'Ctrl+J', joinPaths], ['平均…', 'Ctrl+Alt+J', averageAnchors], ['アンカーポイントの追加', '', addAnchorsToSelection], ['選んだ面を上に向ける（立体を回す）', 'Space 2 回', () => faceUp()], ['回した向きを元に戻す', '', () => faceUpBack()], ['面ごと・辺ごとの色を消す', '', () => clearFaceFills()], ['パスのオフセット…', '', openOffsetDialog], ['複合パスを作成', 'Ctrl+8', makeCompound], ['複合パスを解除', 'Ctrl+Alt+Shift+8', releaseCompound], '-',
    ['最前面へ', 'Ctrl+Shift+]', () => arrange('front')], ['前面へ', 'Ctrl+]', () => arrange('forward')],
    ['背面へ', 'Ctrl+[', () => arrange('backward')], ['最背面へ', 'Ctrl+Shift+[', () => arrange('back')], '-',
    ['ロック', 'Ctrl+2', lockSelection], ['すべてをロック解除', 'Ctrl+Alt+2', unlockAll],
    ['隠す', 'Ctrl+3', hideSelection], ['すべてを表示', 'Ctrl+Alt+3', showAll],
  ],
  view: [
    ['アウトライン', 'Ctrl+Y', toggleOutline, () => S.outline], ['アートボード全体', 'Ctrl+0', fitView], ['100%', 'Ctrl+1', () => zoomAt(stageCenter(), 1)], ['回転ビューをリセット', 'Ctrl+Shift+1', resetViewRotation], ['選んだ面をこちらに向ける（見る向きだけ）', '', () => lookAtFace()], '-',
    ['境界線を隠す', 'Ctrl+H', () => { S.hideEdges = !S.hideEdges; drawOverlay(); }, () => S.hideEdges],
    ['正面図・側面図', '', toggle3dViews, () => S.show3d], ['平面図を組み立てた形で見る', '', togglePlanFolded, () => S.planFolded],
    ['定規', 'Ctrl+R', toggleRulers, () => S.rulers], ['スマートガイド', 'Ctrl+U', toggleSmart, () => S.smart], '-',
    ['ガイドを表示', 'Ctrl+:', toggleGuides, () => S.showGuides], ['ガイドをロック', 'Ctrl+Alt+:', toggleGuideLock, () => S.guidesLocked], ['ガイドを消去', '', clearGuides], '-',
    ['グリッドを表示', 'Ctrl+¥', toggleGrid, () => S.grid], ['グリッドにスナップ', 'Ctrl+Shift+¥', toggleSnapGrid, () => S.snapGrid], '-',
    ['パネルのタブをばらす（元の並びに）', '', () => { if (typeof resetTabs === 'function') resetTabs(); }],
  ],
};
function buildMenu(name) {
  const box = $('menu-' + name);
  box.innerHTML = '';
  for (const m of MENUS[name]) {
    if (m === '-') { box.appendChild(document.createElement('hr')); continue; }
    const [label, sc, fn, check] = m;
    const b = document.createElement('button');
    b.innerHTML = `<span class="ck">${check && check() ? '✓' : ''}</span><span class="lb"></span><span class="sc"></span>`;
    b.querySelector('.lb').textContent = label;
    b.querySelector('.sc').textContent = sc;
    b.addEventListener('click', () => { closeMenus(); fn(); });
    box.appendChild(b);
  }
}
function closeMenus() { document.querySelectorAll('.dropdown').forEach((d) => { d.hidden = true; }); }
document.querySelectorAll('[data-menu]').forEach((btn) => btn.addEventListener('click', (e) => {
  e.stopPropagation();
  const box = $('menu-' + btn.dataset.menu);
  const open = box.hidden;
  closeMenus();
  if (open) {
    buildMenu(btn.dataset.menu);
    const r = btn.getBoundingClientRect();
    box.style.top = r.bottom + 4 + 'px';
    box.style.left = Math.max(4, Math.min(r.left, innerWidth - 254)) + 'px';
    box.hidden = false;
  }
}));
document.addEventListener('click', (e) => { if (!e.target.closest('.dropdown') && !e.target.closest('[data-menu]')) closeMenus(); });

function updateDrawingPanel() {
  const sh = doc.sheet;
  $('btnSheet').textContent = sh ? '三面図の紙を消す' : '三面図の紙を作る';
  $('sheetOpts').style.display = sh ? '' : 'none';
  if (sh) { $('sheetSize').value = sh.size; $('sheetScale').value = String(sh.scale); }
}
$('btnSheet').addEventListener('click', () => toggleSheet());
$('sheetSize').addEventListener('change', (e) => { if (doc.sheet) { doc.sheet.size = e.target.value; render(); commit(); } e.target.blur(); });
$('sheetScale').addEventListener('change', (e) => { if (doc.sheet) { const v = e.target.value; doc.sheet.scale = v === 'auto' ? 'auto' : +v; render(); commit(); } e.target.blur(); });
function updateUI() {
  cleanSel(); ensureActiveLayer();
  updateDrawingPanel();
  if (typeof updateImgPanel === 'function') updateImgPanel();
  const items = selectedItems();
  if (items.length) { const it = items[items.length - 1]; S.fill = it.fill; S.stroke = it.stroke; S.sw = it.sw; }
  { const fs = typeof selectedFaces === 'function' ? selectedFaces() : []; if (fs.length) S.fill = faceColOf(fs[0].it, fs[0].f) || fs[0].it.fill; }   // 面を選んでいれば、その面の色
  { const es = typeof selectedEdges === 'function' ? selectedEdges() : []; if (es.length) S.stroke = edgeColOf(es[0].it, es[0].e) || es[0].it.stroke; }   // 辺を選んでいれば、その辺の色
  document.querySelectorAll('[data-group]').forEach((b) => setGroupSlot(b, S.tool));   // M キーなどでグループの中のツールにしたら、ボタンの絵も替える
  // グループの中のツールをキーで選んだときも、そのボタンに出す（Shift+H の回転ビューなど）
  document.querySelectorAll('[data-group]').forEach((b) => { if (TOOL_GROUPS[b.dataset.group].some(([id]) => id === S.tool)) setGroupSlot(b, S.tool); });
  document.querySelectorAll('[data-tool]').forEach((b) => b.classList.toggle('on', b.dataset.tool === S.tool));
  setSwatch($('swFill'), S.fill); setSwatch($('swStroke'), S.stroke);
  $('colorWell').classList.toggle('strokeActive', S.activeColor === 'stroke');
  $('inFill').value = S.fill || '#ffffff'; $('inFill').classList.toggle('none', !S.fill); $('fillNone').classList.toggle('on', !S.fill);
  $('inStroke').value = S.stroke || '#000000'; $('inStroke').classList.toggle('none', !S.stroke); $('strokeNone').classList.toggle('on', !S.stroke);
  if (!hasFocus($('inSw'))) $('inSw').value = r2(S.sw);
  $('swUnit').textContent = `mm（${r2(S.sw * PT_PER_MM)}pt）`;   // Illustrator の pt でいくつか
  // 何も選んでいなくて、ロックしたものをクリックしていたら、その大きさを見るだけで出す
  const pk = !items.length && S.peek ? findItem(S.peek) : null;
  if (!items.length && S.peek && !pk) S.peek = null;
  const shown = items.length ? items : pk ? leaves([pk.item]) : [], ro = !items.length && !!pk;
  $('xfLock').hidden = !ro;
  const bb = shown.length ? Geo.bbox(shown) : null;
  for (const [id, v] of [['inX', bb && bb.x], ['inY', bb && bb.y], ['inW', bb && bb.w], ['inH', bb && bb.h]]) {
    const el = $(id);
    el.disabled = !bb; el.readOnly = ro;
    if (!hasFocus(el)) el.value = bb ? r2(v) : '';
  }
  { // Z：底の高さ、高さ：上から下まで（世界の高さ。傾けたものも）
    const wr = shown.length ? worldRange(shown) : null;
    const ez = $('inZ'); ez.disabled = !wr; ez.readOnly = ro;
    if (!hasFocus(ez)) ez.value = wr ? r2(wr.z0) : '';
    const ed = $('inD'); ed.disabled = !wr || wr.z1 - wr.z0 < 1e-9; ed.readOnly = ro;
    if (!hasFocus(ed)) ed.value = wr ? r2(wr.z1 - wr.z0) : '';
  }
  if (typeof renderInfo === 'function') renderInfo();
  if (!hasFocus($('inBW'))) $('inBW').value = r2(doc.width);
  if (!hasFocus($('inBH'))) $('inBH').value = r2(doc.height);
  const tops = selectedTops();
  qsaAll('[data-pf]').forEach((b) => { b.disabled = tops.length < (b.dataset.pf === 'divide' || b.dataset.pf === 'trim' ? 1 : 2); });
  renderLayers();
  $('fileName').textContent = S.fileName;
  document.title = S.fileName + ' - イラレCAD';
  $('btnUndo').disabled = !canUndo();
  $('btnRedo').disabled = !canRedo();
  $('btnOutline').classList.toggle('on', S.outline);
  showToolStatus();
  $('alignTo').value = S.alignTo;
  $('btnOffset').disabled = !items.length;
  // 3D 押し出し：選んだものの値（ばらばらなら空欄）
  const prof = selectedProfileLeaves();
  const exs = prof.map((it) => it.x3d || (plateThick(it) ? extrudeOf(it) : null));
  const same = (f) => (exs.length && exs.every((e) => e && f(e) === f(exs[0])) ? r2(f(exs[0])) : '');
  for (const [id, f] of [['inExH', (e) => e.h], ['inExZ', (e) => e.z0]]) {
    const el = $(id);
    el.disabled = !prof.length;
    if (!hasFocus(el)) el.value = same(f);
  }
  $('btnExtrude').disabled = !prof.length;
  $('btnUnextrude').disabled = !exs.some(Boolean) && !prof.some((it) => it.rev);
  // 面の厚み：選んだ面の値（ばらばらなら空欄）
  const sfs = selectedSurfaces(), sts = sfs.map((it) => (it.thick ? it.thick.t : 0)), st = $('inSurfT');
  st.disabled = !sfs.length;
  if (!hasFocus(st)) st.value = sts.length && sts.every((v) => v === sts[0]) && sts[0] > 0 ? r2(sts[0]) : '';
  // 回転体：選んだものの角度（ばらばらなら空欄）
  const rvs = prof.filter((it) => it.rev).map((it) => it.rev.ang || REV_DEFAULT_ANG), ra = $('inRevAng');
  ra.disabled = !prof.length; $('btnRevolve').disabled = !prof.length;
  if (!hasFocus(ra)) ra.value = rvs.length && rvs.length === prof.length && rvs.every((v) => v === rvs[0]) ? r2(rvs[0]) : '';
  // 折りたたみ：選んだ面の角度（ばらばらなら空欄）
  const fs = selectedFoldFaces(), oh = S.foldHinge && findHinge(S.foldHinge);
  const degs = oh ? [hingeDeg(oh.A, oh.B)] : fs.movable.map((it) => { const fi = FOLD_INFO.get(it.id); return fi ? hingeDeg(it, fi.parent) : 0; });
  const fd = $('inFoldDeg'), can = !!oh || fs.movable.length > 0;
  fd.disabled = !can;
  if (!hasFocus(fd)) fd.value = degs.length && degs.every((d) => d === degs[0]) ? r2(degs[0]) : '';
  $('btnFold90').disabled = $('btnFold0').disabled = !can;
  // 板の厚み：選んだ面につながった面全部の値（ばらばらなら空欄）
  const selLeaves = leaves(selectedTops().map((x) => x.node));
  const pfs = selLeaves.some(isPlateFace) ? plateFacesOf(selLeaves) : [];
  const ts = pfs.map((f) => plateThick(f));
  const ft = $('inFoldT');
  ft.disabled = !pfs.length;
  if (!hasFocus(ft)) ft.value = ts.length && ts.every((t) => t === ts[0]) && ts[0] > 0 ? r2(ts[0]) : '';
  $('btnToPlate').disabled = !plateCandidates().length;
  $('btnPlanFolded').textContent = S.planFolded ? '平面図：組み立て' : '平面図：展開図';
  $('btnPlanFolded').classList.toggle('on', !!S.planFolded);
  $('foldNote').textContent = oh ? '折り線（オレンジ）の両側のつまみか、ほかの線をつかむと、その側が折れます' : fs.movable.length ? '' : fs.roots.length ? '土台の面です（動きません）' : fs.alone.length ? 'ほかの面と辺がつながっていません' : '面を 1 枚選ぶか、折り線をクリックするとオレンジになります';
  const flags = [];
  if (S.smart) flags.push('スマートガイド');
  if (S.snapGrid) flags.push('グリッドにスナップ');
  $('stFlags').textContent = flags.join('・');
}

// ステータスバーのツール名。キーを押して一時的に切り替わっているときは、そのツールを出す
function showToolStatus() {
  let t = S.drag ? S.tool : displayTool();
  if (!S.drag && t === 'pen' && S.keys.alt) t = 'convert';
  const meta = TOOLS_META[t] || TOOLS_META[S.tool];
  const temp = t !== S.tool ? `（一時的に。${TOOLS_META[S.tool].name}に戻ります）` : `（${meta.key}）`;
  $('stTool').textContent = meta.name + temp;
  $('stHint').textContent = meta.hint;
}

let LAYERS_SIG = '';
// レイヤーパネル：イラレと同じく、三角（▸）でレイヤー・グループを開くと、中のオブジェクトが階層で並ぶ（上にあるものが上）
//   目のボタン＝表示／非表示、鍵＝ロック、名前をクリック＝選ぶ（Shift で足す・外す）、名前をダブルクリック＝名前を変える
//   開いているかどうか（S.layerOpen）は画面だけの状態で、書類には入れない
const LAYER_ROWS_MAX = 400;   // 1 つのレイヤーで並べる数の上限（多すぎると重い）
const nodeSelState = (n) => { const ls = leaves([n]); const k = ls.filter((it) => S.sel.has(it.id)).length; return !ls.length || !k ? 0 : k === ls.length ? 2 : 1; };
// オブジェクトの名前（名前がなければ種類。イラレの <パス>・<グループ> と同じ）
function nodeLabel(n) {
  if (n.name) return n.name;
  if (isGroup(n)) return '<グループ>';
  if (n.img) return '<配置画像>';
  let t = n.subs.length > 1 ? '<複合パス>' : n.subs[0] && !n.subs[0].closed ? '<パス（線）>' : '<パス>';
  if (n.rev) t += '　回転体';
  else if (n.x3d && n.x3d.h > 0) t += '　押し出し';
  else if (n.fold && typeof FOLD_SHOW !== 'undefined' && FOLD_SHOW.has(n.id)) t += '　折りたたみ';
  if (n.plane && !n.fold) { const k = planeKind(n.plane); if (k === 'front') t += '（正面）'; else if (k === 'side') t += '（側面）'; else if (k === 'other') t += '（傾き）'; }
  return t;
}
function layersSig() {
  const open = S.layerOpen;
  const nsig = (n) => n.id + (n.hidden ? 'h' : '') + (n.locked ? 'l' : '') + nodeSelState(n) + nodeLabel(n) + (isGroup(n) && open.has(n.id) ? '[' + n.children.map(nsig).join(',') + ']' : '');
  return S.activeLayer + '|' + doc.layers.map((L) => [L.id, L.name, L.color, L.visible, L.locked, !!L.drawing, nodeSelState({ type: 'group', children: L.items }),
    open.has(L.id) ? L.items.map(nsig).join(',') : ''].join(',')).join('/');
}
function renderLayers() {
  const ul = $('layerList');
  if (!S.layerOpen) S.layerOpen = new Set();
  if (!S.layerSeen) S.layerSeen = new Set();
  for (const L of doc.layers) if (!S.layerSeen.has(L.id)) { S.layerSeen.add(L.id); S.layerOpen.add(L.id); }   // 新しいレイヤーは、はじめから開いて中のオブジェクトを見せる
  // 変わっていなければ作り直さない（ドラッグ中に毎回作り直すと重くなる）
  if (ul.querySelector('.nmEdit')) return;   // 名前を書き換えている最中は触らない
  const sig = layersSig();
  if (sig === LAYERS_SIG && ul.children.length) return;
  LAYERS_SIG = sig;
  ul.innerHTML = '';
  const tw = (open, has) => `<button class="tw" title="${open ? '閉じる' : '開く'}">${has ? (open ? '▾' : '▸') : ''}</button>`;
  for (let i = doc.layers.length - 1; i >= 0; i--) {
    const L = doc.layers[i];
    const li = document.createElement('li');
    li.dataset.id = L.id;
    if (L.id === S.activeLayer) li.className = 'active';
    const hasSel = nodeSelState({ type: 'group', children: L.items }) > 0, open = S.layerOpen.has(L.id);
    li.innerHTML = tw(open, L.items.length) + `<span class="chip" style="background:${L.color}"></span>` +
      `<button class="ib eye ${L.visible ? '' : 'off'}" title="表示／非表示">${ICON_EYE}</button>` +
      `<button class="ib lock ${L.locked ? '' : 'off'}" title="ロック／解除">${ICON_LOCK}</button>` +
      `<button class="ib draw ${L.drawing ? '' : 'off'}" title="図面レイヤー（寸法・三面図用。中のものは 3D・STL に出ない）">図</button>` +
      `<span class="nm"></span>` +
      `<span class="selmark" style="${hasSel ? 'background:' + L.color : ''}"></span>`;
    li.querySelector('.nm').textContent = L.name;
    ul.appendChild(li);
    if (open) {
      let count = 0;
      const add = (arr, depth) => {
        for (let k = arr.length - 1; k >= 0; k--) {
          if (count >= LAYER_ROWS_MAX) return;
          const n = arr[k], g = isGroup(n), op = g && S.layerOpen.has(n.id), st = nodeSelState(n);
          const r = document.createElement('li');
          r.className = 'obj' + (st === 2 ? ' sel' : '');
          r.dataset.node = n.id; r.dataset.layer = L.id;
          r.style.paddingLeft = 6 + depth * 14 + 'px';
          r.innerHTML = tw(op, g && n.children.length) +
            `<button class="ib eye ${n.hidden ? 'off' : ''}" title="表示／非表示">${ICON_EYE}</button>` +
            `<button class="ib lock ${n.locked ? '' : 'off'}" title="ロック／解除">${ICON_LOCK}</button>` +
            `<span class="nm${n.name ? '' : ' kind'}"></span>` +
            `<span class="selmark" style="${st ? 'background:' + L.color + (st === 1 ? ';opacity:.45' : '') : ''}"></span>`;
          r.querySelector('.nm').textContent = nodeLabel(n);
          ul.appendChild(r);
          count++;
          if (op) add(n.children, depth + 1);
        }
      };
      add(L.items, 1);
      const total = leaves(L.items).length;
      if (count >= LAYER_ROWS_MAX) { const r = document.createElement('li'); r.className = 'obj more'; r.style.paddingLeft = '20px'; r.textContent = `…ほかにもあります（全部で ${total} 個）`; ul.appendChild(r); }
    }
  }
}
// オブジェクトの名前を、その場で変える（空にすると種類の名前に戻る）
function startNodeRename(row, n) {
  const nm = row.querySelector('.nm');
  const inp = document.createElement('input');
  inp.type = 'text'; inp.value = n.name || ''; inp.placeholder = nodeLabel({ ...n, name: '' }); inp.className = 'nmEdit';
  nm.replaceWith(inp);
  inp.focus(); inp.select();
  let done = false;
  const finish = (ok) => {
    if (done) return; done = true;
    const v = inp.value.trim().slice(0, 200);
    if (ok && v !== (n.name || '')) { if (v) n.name = v; else delete n.name; commit(); }
    inp.remove(); LAYERS_SIG = '';
    renderLayers();
  };
  inp.addEventListener('keydown', (e) => { e.stopPropagation(); if (e.key === 'Enter') finish(true); else if (e.key === 'Escape') finish(false); });
  inp.addEventListener('blur', () => finish(true));
}
// 中のオブジェクトの行をクリック
function layerObjClick(e, row) {
  const f = findItem(row.dataset.node);
  if (!f) return;
  const n = f.item;
  if (e.target.closest('.tw')) { if (S.layerOpen.has(n.id)) S.layerOpen.delete(n.id); else S.layerOpen.add(n.id); LAYERS_SIG = ''; renderLayers(); return; }
  if (e.target.closest('.eye')) { n.hidden = !n.hidden; cleanSel(); render(); commit(); return; }
  if (e.target.closest('.lock')) { n.locked = !n.locked; cleanSel(); render(); commit(); return; }
  if (e.detail === 2) { startNodeRename(row, n); return; }
  // 選ぶ：見えていて、ロックしていないものだけ（イラレと同じ）
  if (!isEditable({ ...f, item: n }) && !n.hidden && f.layer.visible && leaves([n]).length) { S.sel.clear(); S.peek = n.id; toast('ロックしているので選べません。変形・情報パネルに大きさだけ出します'); render(); updateUI(); return; }
  if (!isEditable({ ...f, item: n }) || (isGroup(n) && !leaves([n]).length)) { toast(n.hidden || !f.layer.visible ? '隠しているものは選べません（目のボタンで表示してから）' : 'ロックしているものは選べません（鍵のボタンで外してから）'); return; }
  if (e.shiftKey) {
    if (nodeSelState(n) === 2) leaves([n]).forEach((it) => S.sel.delete(it.id));
    else selectNode(n, true);
  } else selectNode(n, false);
  S.activeLayer = f.layer.id;
  if (typeof afterSelect === 'function') afterSelect();
  render(); updateUI();
}
// レイヤー名をダブルクリックで、その場で名前を変える（イラレと同じ）
function startLayerRename(id) {
  const li = $('layerList').querySelector(`li[data-id="${id}"]`), L = doc.layers.find((x) => x.id === id);
  if (!li || !L) return;
  const nm = li.querySelector('.nm');
  const inp = document.createElement('input');
  inp.type = 'text'; inp.value = L.name; inp.className = 'nmEdit';
  nm.replaceWith(inp);
  inp.focus(); inp.select();
  let done = false;
  const finish = (ok) => {
    if (done) return; done = true;
    const v = inp.value.trim();
    if (ok && v && v !== L.name) { L.name = v; commit(); }
    inp.remove(); LAYERS_SIG = '';   // 書き換え欄を消してから、一覧を作り直す
    renderLayers();
  };
  inp.addEventListener('keydown', (e) => { e.stopPropagation(); if (e.key === 'Enter') finish(true); else if (e.key === 'Escape') finish(false); });
  inp.addEventListener('blur', () => finish(true));
}
$('layerList').addEventListener('click', (e) => {
  if (e.target.closest('.nmEdit')) return;
  const li = e.target.closest('li');
  if (!li) return;
  if (li.classList.contains('more')) return;
  if (li.classList.contains('obj')) { layerObjClick(e, li); return; }
  if (e.target.closest('.tw')) { if (S.layerOpen.has(li.dataset.id)) S.layerOpen.delete(li.dataset.id); else S.layerOpen.add(li.dataset.id); LAYERS_SIG = ''; renderLayers(); return; }
  // 1回目のクリックで一覧が作り直されるので、ダブルクリックは「2回目のクリック」で受ける
  if (e.detail === 2 && !e.target.closest('.ib')) { startLayerRename(li.dataset.id); return; }
  const L = doc.layers.find((x) => x.id === li.dataset.id);
  if (!L) return;
  if (e.target.closest('.eye')) { L.visible = !L.visible; cleanSel(); render(); commit(); return; }
  if (e.target.closest('.lock')) { L.locked = !L.locked; cleanSel(); render(); commit(); return; }
  if (e.target.closest('.draw')) {
    L.drawing = !L.drawing;
    if (L.drawing && !L.dims) L.dims = [];
    toast(L.drawing ? `「${L.name}」を図面レイヤーにしました（中のものは 3D・STL に出ません）` : `「${L.name}」をふつうのレイヤーに戻しました`);
    render(); commit(); return;
  }
  S.activeLayer = L.id; updateUI();
});
$('layerAdd').addEventListener('click', () => {
  const n = doc.layers.length;
  let num = n + 1;
  while (doc.layers.some((L) => L.name === 'レイヤー ' + num)) num++;
  const L = { id: uid(), name: 'レイヤー ' + num, color: LAYER_COLORS[n % LAYER_COLORS.length], visible: true, locked: false, items: [] };
  doc.layers.splice(doc.layers.indexOf(activeLayerObj()) + 1, 0, L);
  S.activeLayer = L.id; render(); commit();
});
$('layerDel').addEventListener('click', () => {
  if (doc.layers.length <= 1) { toast('最後のレイヤーは削除できません'); return; }
  const L = activeLayerObj();
  const cnt = leaves(L.items).length;
  if (cnt && !confirm(`「${L.name}」とその中の ${cnt} 個のパスを削除しますか？`)) return;
  const i = doc.layers.indexOf(L);
  doc.layers.splice(i, 1);
  S.activeLayer = doc.layers[Math.max(0, i - 1)].id;
  cleanSel(); render(); commit();
});
function moveLayer(dir) {
  const L = activeLayerObj(), i = doc.layers.indexOf(L), j = i + dir;
  if (j < 0 || j >= doc.layers.length) return;
  [doc.layers[i], doc.layers[j]] = [doc.layers[j], doc.layers[i]];
  render(); commit();
}
$('layerUp').addEventListener('click', () => moveLayer(1));
$('layerDown').addEventListener('click', () => moveLayer(-1));

$('inFill').addEventListener('input', (e) => setColor('fill', e.target.value, false));
$('inFill').addEventListener('change', () => commit());
$('inStroke').addEventListener('input', (e) => setColor('stroke', e.target.value, false));
$('inStroke').addEventListener('change', () => commit());
$('fillNone').addEventListener('click', () => setColor('fill', null));
$('strokeNone').addEventListener('click', () => setColor('stroke', null));
// 打っているあいだも pt の換算を出す
$('inSw').addEventListener('input', (e) => { const v = parseFloat(e.target.value); if (v >= 0) $('swUnit').textContent = `mm（${r2(v * PT_PER_MM)}pt）`; });
$('inSw').addEventListener('change', (e) => {
  const v = parseFloat(e.target.value);
  if (!(v >= 0)) { updateUI(); return; }
  S.sw = v;
  for (const it of selectedItems()) it.sw = v;
  renderArt(); commit();
});
for (const id of ['inX', 'inY', 'inW', 'inH']) {
  $(id).addEventListener('change', () => {
    const items = selectedItems();
    const v = parseFloat($(id).value);
    if (!items.length || !isFinite(v)) { updateUI(); return; }
    const bb = Geo.bbox(items);
    let f;
    if (id === 'inX') f = (q) => P(q.x + v - bb.x, q.y);
    else if (id === 'inY') f = (q) => P(q.x, q.y + v - bb.y);
    else if (id === 'inW') { if (bb.w < 1e-9 || v <= 0) { updateUI(); return; } f = (q) => P(bb.x + (q.x - bb.x) * (v / bb.w), q.y); }
    else { if (bb.h < 1e-9 || v <= 0) { updateUI(); return; } f = (q) => P(q.x, bb.y + (q.y - bb.y) * (v / bb.h)); }
    items.forEach((it) => mapItem(it, f));
    render(); commit();
  });
}
// Z：選んだものを、底がその高さになるよう上下に動く（折った箱は箱ごと）
$('inZ').addEventListener('change', () => {
  const items = selectedItems(), v = parseFloat($('inZ').value);
  if (!items.length || !isFinite(v)) { updateUI(); return; }
  const wr = worldRange(items);
  if (!wr || Math.abs(v - wr.z0) < 1e-9) { updateUI(); return; }
  translateWorld(items, [0, 0, v - wr.z0]);
  render(); commit();
});
// 高さ：上から下までの大きさを、その数字になるよう縦に伸び縮み（底の高さはそのまま。正面図の取っ手と同じ計算）
//   傾けた立体で縦だけ伸ばすと形がゆがむときは、縦横同じ比率（底の真ん中を中心に）
$('inD').addEventListener('change', () => {
  const items = expandFoldComps(selectedItems()), v = parseFloat($('inD').value);
  const wr = items.length ? worldRange(items) : null;
  if (!wr || !(v > 0) || wr.z1 - wr.z0 < 1e-9) { updateUI(); return; }
  const k = v / (wr.z1 - wr.z0);
  if (Math.abs(k - 1) < 1e-9) { updateUI(); return; }
  if (!canRotate(items)) { toast('折りたたみの面・回転体は、高さの数字ではまだ変えられません（正面図・側面図の取っ手か、3D 押し出し・回転体の欄で）'); updateUI(); return; }
  const ch = chooseScale(items, [1, 1, k], k, [0, 0, 1]);
  scaleItems3d(items, [(wr.x0 + wr.x1) / 2, (wr.y0 + wr.y1) / 2, wr.z0], ch.L);
  if (ch.same) toast('傾いているので、縦横同じ比率で伸び縮みしました');
  render(); commit();
});
$('inExH').addEventListener('change', () => { const v = parseFloat($('inExH').value); if (v > 0) setExtrude(v, undefined); else updateUI(); });
$('inExZ').addEventListener('change', () => { const v = parseFloat($('inExZ').value); if (isFinite(v)) setExtrude(undefined, v); else updateUI(); });
$('btnExtrude').addEventListener('click', () => setExtrude(parseFloat($('inExH').value), undefined));
$('inFoldDeg').addEventListener('change', () => { const v = parseFloat($('inFoldDeg').value); if (isFinite(v)) setFold(v); else updateUI(); });
$('btnFold90').addEventListener('click', () => setFold(90));
$('btnFold0').addEventListener('click', () => setFold(0));
$('inFoldT').addEventListener('change', () => { const v = parseFloat($('inFoldT').value); setPlateThickness(v > 0 ? v : 0); updateUI(); });
$('btnToPlate').addEventListener('click', convertToPlates);
$('btnUnfoldAll').addEventListener('click', unfoldAll);
$('btnPlanFolded').addEventListener('click', togglePlanFolded);
$('btnUnextrude').addEventListener('click', removeExtrude);
$('inSurfT').addEventListener('change', () => { const v = parseFloat($('inSurfT').value); setSurfaceThickness(v > 0 ? v : 0); });
$('btnRevolve').addEventListener('click', () => setRevolve(parseFloat($('inRevAng').value)));
// 上の面（loft.js）：平面図で直す面を、上の面に切り替える／上の面を元に戻す
$('btnEditTop').addEventListener('click', () => {
  S.editTop = !S.editTop;
  $('btnEditTop').classList.toggle('on', S.editTop);
  if (S.editTop && !NODE_TOOLS.has(S.tool)) setTool('direct');
  toast(S.editTop ? '平面図で、上の面のアンカー（丸）を直します。もう一度押すと下の面に戻ります' : '平面図で直すのは、下の面（いつものパス）に戻りました');
  drawOverlay();
});
$('btnResetTop').addEventListener('click', resetTop);
$('inRevAng').addEventListener('change', () => { const v = parseFloat($('inRevAng').value); if (v > 0) setRevolve(v); else updateUI(); });
for (const [id, prop] of [['inBW', 'width'], ['inBH', 'height']]) {
  $(id).addEventListener('change', () => {
    const v = parseFloat($(id).value);
    if (v > 0) { doc[prop] = v; render(); commit(); } else updateUI();
  });
}
$('swFill').addEventListener('click', () => { if (S.activeColor === 'fill') $('inFill').click(); else { S.activeColor = 'fill'; updateUI(); } });
$('swStroke').addEventListener('click', () => { if (S.activeColor === 'stroke') $('inStroke').click(); else { S.activeColor = 'stroke'; updateUI(); } });
$('btnDefault').addEventListener('click', defaultColors);
$('btnSwap').addEventListener('click', swapColors);
$('btnNone').addEventListener('click', () => setColor(S.activeColor, null));
// ツールのグループ（イラレと同じく、ボタンを長押し・右クリックで中のツールを選ぶ。選んだツールがボタンに出る）
const TOOL_GROUPS = {
  rect: [
    ['rect', '<svg viewBox="0 0 20 20"><rect x="3.5" y="5" width="13" height="10" fill="none" stroke="currentColor" stroke-width="1.5"/></svg>'],
    ['roundRect', '<svg viewBox="0 0 20 20"><rect x="3.5" y="5" width="13" height="10" rx="3" fill="none" stroke="currentColor" stroke-width="1.5"/></svg>'],
  ],
  rotate: [
    ['rotate', '<svg viewBox="0 0 20 20"><path d="M15.6 7.5A6 6 0 1 0 16 12" fill="none" stroke="currentColor" stroke-width="1.5"/><path d="M16.4 3.4v4.4H12" fill="none" stroke="currentColor" stroke-width="1.5"/></svg>'],
    ['revolve', '<svg viewBox="0 0 20 20"><path d="M10 2v16" stroke="currentColor" stroke-width="1" stroke-dasharray="3 1.5 1 1.5"/><path d="M10 4.5c3.5 0 5 1.5 4 4s-1 4 1 6.5" fill="none" stroke="currentColor" stroke-width="1.5"/><ellipse cx="10" cy="15" rx="5" ry="1.8" fill="none" stroke="currentColor" stroke-width="1.1"/></svg>'],
  ],
  hand: [
    ['hand', '<svg viewBox="0 0 20 20"><path d="M6.5 11V6.2a1.2 1.2 0 0 1 2.4 0V10V4.4a1.2 1.2 0 0 1 2.4 0V10V5.4a1.2 1.2 0 0 1 2.4 0V11V7.6a1.2 1.2 0 0 1 2.4 0V13c0 3-2 5-5 5-2.3 0-3.6-1-4.6-2.6L4 12.6a1.2 1.2 0 0 1 2-1.3z" fill="none" stroke="currentColor" stroke-width="1.2" stroke-linejoin="round"/></svg>'],
    ['rotView', '<svg viewBox="0 0 20 20"><path d="M15.5 9.5A5.5 5.5 0 1 1 13 4.9" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round"/><path d="M11.6 2.6l3.2 1.9-2 3z" fill="currentColor"/><rect x="7.2" y="7.7" width="5.2" height="5.2" transform="rotate(20 9.8 10.3)" fill="none" stroke="currentColor" stroke-width="1.1"/></svg>'],
  ],
  dim: [
    ['dim', '<svg viewBox="0 0 20 20"><path d="M3 5v10M17 5v10" stroke="currentColor" stroke-width="1.2"/><path d="M3 12h14" stroke="currentColor" stroke-width="1.2"/><path d="M3 12l3-1.6v3.2zM17 12l-3-1.6v3.2z" fill="currentColor"/><path d="M8 8.5h4" stroke="currentColor" stroke-width="1.4"/></svg>'],
    ['dimLen', '<svg viewBox="0 0 20 20"><path d="M3 15C5 6 15 6 17 15" fill="none" stroke="currentColor" stroke-width="1.5"/><path d="M6.5 6.2q3.5-2.6 7 0" fill="none" stroke="currentColor" stroke-width="1.2"/></svg>'],
    ['dimRad', '<svg viewBox="0 0 20 20"><circle cx="10" cy="10" r="6.5" fill="none" stroke="currentColor" stroke-width="1.4"/><path d="M10 10L15 5.5" stroke="currentColor" stroke-width="1.2"/><path d="M15.4 5.1l-3.4.9 2.2 2.3z" fill="currentColor"/><circle cx="10" cy="10" r="1" fill="currentColor"/></svg>'],
  ],
};
function setGroupSlot(b, t) {
  const g = TOOL_GROUPS[b.dataset.group], ent = g && g.find(([id]) => id === t);
  if (!ent || b.dataset.tool === t) return;
  const m = TOOLS_META[t];
  b.dataset.tool = t; b.innerHTML = ent[1];
  b.title = `${m.name}${m.key ? ` (${m.key})` : ''}　長押しでほかのツール`;
}
function closeFlyout() { const f = document.querySelector('.flyout'); if (f) f.remove(); }
function openFlyout(b) {
  closeFlyout();
  const f = document.createElement('div');
  f.className = 'flyout';
  for (const [id, icon] of TOOL_GROUPS[b.dataset.group]) {
    const m = TOOLS_META[id], x = document.createElement('button');
    x.innerHTML = `${icon}<span>${m.name}</span>${m.key ? `<span class="unit">${m.key}</span>` : ''}`;
    x.dataset.flyTool = id;
    x.classList.toggle('on', id === b.dataset.tool);
    x.addEventListener('pointerup', () => { setGroupSlot(b, id); closeFlyout(); setTool(id); });
    f.appendChild(x);
  }
  const r = b.getBoundingClientRect();
  f.style.left = r.right + 2 + 'px'; f.style.top = r.top - 3 + 'px';
  document.body.appendChild(f);
}
document.addEventListener('pointerdown', (e) => { if (!e.target.closest('.flyout') && !e.target.closest('.grp')) closeFlyout(); });
document.querySelectorAll('[data-group]').forEach((b) => {
  let timer = null;
  b.addEventListener('pointerdown', (e) => {
    if (e.button !== 0) return;
    delete b.dataset.held;
    closeFlyout();
    timer = setTimeout(() => { timer = null; b.dataset.held = '1'; openFlyout(b); }, 400);
  });
  const stop = () => { if (timer) { clearTimeout(timer); timer = null; } };
  b.addEventListener('pointerup', stop); b.addEventListener('pointerleave', stop);
  b.addEventListener('contextmenu', (e) => { e.preventDefault(); stop(); openFlyout(b); });
});
document.querySelectorAll('[data-tool]').forEach((b) => {
  b.addEventListener('click', () => {
    if (b.dataset.held) { delete b.dataset.held; return; }   // 長押しのあとのクリックは無視（メニューを開いたまま）
    setTool(b.dataset.tool);
  });
  // ツールのダブルクリックで数値入力（イラレと同じ）
  b.addEventListener('dblclick', () => {
    const t = b.dataset.tool;
    if (t === 'select' || t === 'direct') openXfDialog('move');
    else if (XF_TOOLS.has(t)) { S.xfOrigin = null; openXfDialog(t); }
    else if (t === 'hand') fitView();
    else if (t === 'zoom') zoomAt(stageCenter(), 1);
  });
});
document.querySelectorAll('[data-pf]').forEach((b) => b.addEventListener('click', () => pathfinder(b.dataset.pf)));
document.querySelectorAll('[data-align]').forEach((b) => b.addEventListener('click', () => alignObjects(b.dataset.align)));
document.querySelectorAll('[data-dist]').forEach((b) => b.addEventListener('click', () => distributeObjects(b.dataset.dist)));
document.querySelectorAll('[data-space]').forEach((b) => b.addEventListener('click', () => distributeSpacing(b.dataset.space, parseFloat($('inGap').value) || 0)));
$('alignTo').addEventListener('change', (e) => {
  S.alignTo = e.target.value;
  if (S.alignTo === 'key' && !S.keyId) toast('選択中のオブジェクトの1つをクリックすると、キーオブジェクトになります');
  e.target.blur();
});
$('btnOffset').addEventListener('click', openOffsetDialog);

const COMMANDS = {
  new: newDocument, open: openFile, save: () => save(false), saveAs: () => save(true), exportSvg: exportSvgFile, exportStl: exportStlFile, ai: openAiDialog, aiChat: openAiChat, place: placeImage,
  undo, redo, outline: toggleOutline, fit: fitView, help: () => toggleHelp(true), prefs: openPrefs,
};
document.querySelectorAll('[data-cmd]').forEach((b) => b.addEventListener('click', () => COMMANDS[b.dataset.cmd]()));

// 表示倍率の横の「↻30°」をクリックすると、回転ビューをリセット
$('zoomLabel').addEventListener('click', () => { if (viewDeg()) resetViewRotation(); });
