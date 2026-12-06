'use strict';
// イラレCAD：パネルのドッキング（タブにまとめる。Illustrator と同じ）
//   パネルの見出しをドラッグして、ほかのパネルの見出し（かタブの並び）に落とす → 1 つの枠にタブで並ぶ
//   タブをクリックで切り替え。タブをドラッグして、見出し・タブの並びでない所（パネルの中身など）に落とすと外れる。ほかのパネルの見出しに落とすとそちらへ移る
//   並べ方はブラウザに覚えておく（次に開いたときも同じ）

const TABS_KEY = 'icad.panelTabs';
const panelSecs = () => [...document.querySelectorAll('#panels section')].filter((s) => s.dataset.pk);
const secByKey = (k) => panelSecs().find((s) => s.dataset.pk === k);
let TAB_DRAG = null;   // ドラッグしているパネル

// 見出しの文字を <span class="ttl"> に包む（タブの中では見出しの文字を隠すため）。パネルの名前（key）を付ける
for (const sec of document.querySelectorAll('#panels > section')) {
  const h = sec.querySelector('h2');
  if (!h) continue;
  const t = h.firstChild;
  if (t && t.nodeType === 3) { const sp = document.createElement('span'); sp.className = 'ttl'; sp.textContent = t.textContent.trim(); h.replaceChild(sp, t); h.insertBefore(document.createTextNode(' '), sp.nextSibling); }
  sec.dataset.pk = (h.querySelector('.ttl') || h).textContent.trim();
  h.classList.toggle('bare', !h.querySelector('button:not(.popBtn), input, select'));   // 見出しにボタンなどが無い（タブの中では見出しの行ごと隠す）
  h.classList.add('dragHead');
  h.title = h.title || '見出しをドラッグして、ほかのパネルの見出しに落とすとタブにまとまる';
  h.addEventListener('pointerdown', (e) => { if (!e.target.closest('button, input, select')) startTabDrag(e, sec); });
}

function groupOf(sec) { return sec.parentElement && sec.parentElement.classList.contains('tabGrp') ? sec.parentElement : null; }
// グループのタブの並びを作り直す（中のパネルの順）。1 枚だけになったらグループをやめる
function refreshGroup(g) {
  const secs = [...g.querySelectorAll(':scope > section')];
  if (secs.length < 2) { for (const s of secs) { g.parentNode.insertBefore(s, g); s.classList.remove('tabOff'); } g.remove(); return; }
  if (!secs.some((s) => s.dataset.pk === g.dataset.active)) g.dataset.active = secs[0].dataset.pk;
  const bar = g.querySelector(':scope > .tabBar');
  bar.innerHTML = '';
  for (const s of secs) {
    const on = s.dataset.pk === g.dataset.active;
    s.classList.toggle('tabOff', !on);
    const b = document.createElement('button');
    b.className = 'tab' + (on ? ' on' : ''); b.textContent = s.dataset.pk;
    b.title = 'クリックで切り替え。ドラッグして、見出しでない所（パネルの中身など）に落とすと外れる。ほかのパネルの見出しに落とすとそちらへ移る';
    b.addEventListener('click', () => { if (TAB_JUST) return; g.dataset.active = s.dataset.pk; refreshGroup(g); saveTabs(); });
    b.addEventListener('pointerdown', (e) => startTabDrag(e, s));
    bar.appendChild(b);
  }
  const pop = document.createElement('button');   // 見えているパネルを別の窓に（見出しの ⧉ と同じ）
  pop.className = 'popBtn'; pop.textContent = '⧉'; pop.title = '見えているパネルを別の窓に出す';
  pop.addEventListener('click', () => { const s = secByKey(g.dataset.active); if (s && typeof detachPanel === 'function') detachPanel(s); });
  bar.appendChild(pop);
}
// sec を target（パネルかグループ）にタブとして入れる
function dockPanel(sec, target) {
  if (!sec || !target || sec === target) return;
  let g = target.classList.contains('tabGrp') ? target : groupOf(target);
  if (g && groupOf(sec) === g) return;
  const old = groupOf(sec);
  if (!g) {
    g = document.createElement('div');
    g.className = 'tabGrp';
    g.innerHTML = '<div class="tabBar"></div>';
    target.parentNode.insertBefore(g, target);
    g.appendChild(target);
  }
  g.appendChild(sec);
  g.dataset.active = sec.dataset.pk;
  if (old) refreshGroup(old);
  refreshGroup(g); saveTabs();
}
// グループから外して、グループのすぐ下に 1 枚で置く
function undockPanel(sec) {
  const g = groupOf(sec);
  if (!g) return;
  g.parentNode.insertBefore(sec, g.nextSibling);
  sec.classList.remove('tabOff');
  refreshGroup(g); saveTabs();
}

// ドラッグ（マウスの押す・動かす・離す）。5px 動いたらドラッグを始め、パネルの名前の札がマウスについてくる
let TAB_JUST = false;   // ドラッグのすぐあとの click（タブの切り替え）を無視する
function startTabDrag(e, sec) {
  if (e.button !== 0) return;
  const x0 = e.clientX, y0 = e.clientY;
  let ghost = null;
  const mv = (ev) => {
    if (!TAB_DRAG) {
      if (Math.hypot(ev.clientX - x0, ev.clientY - y0) < 5) return;
      TAB_DRAG = sec;
      ghost = document.createElement('div'); ghost.className = 'tabGhost'; ghost.textContent = sec.dataset.pk; document.body.appendChild(ghost);
    }
    ghost.style.left = ev.clientX + 10 + 'px'; ghost.style.top = ev.clientY + 6 + 'px';
    document.querySelectorAll('.dropHere').forEach((el) => el.classList.remove('dropHere'));
    const at = document.elementFromPoint(ev.clientX, ev.clientY), t = at && dropTarget(at);
    if (t && t !== sec && t !== groupOf(sec)) (t.classList.contains('tabGrp') ? t.querySelector('.tabBar') : t.querySelector('h2')).classList.add('dropHere');
    else if (at && at.closest('#panels') && !at.closest('.tabBar') && groupOf(sec)) $('panels').classList.add('dropHere');
  };
  const up = (ev) => {
    removeEventListener('pointermove', mv); removeEventListener('pointerup', up);
    if (!TAB_DRAG) return;
    const at = document.elementFromPoint(ev.clientX, ev.clientY);
    endTabDrag(); if (ghost) ghost.remove();
    TAB_JUST = true; setTimeout(() => { TAB_JUST = false; }, 0);
    if (!at || !at.closest('#panels')) return;
    const t = dropTarget(at);
    if (t) { if (t !== sec && t !== groupOf(sec)) dockPanel(sec, t); }
    else if (!at.closest('.tabBar')) undockPanel(sec);   // タブの並び・見出しの外に落とした：外して 1 枚に
    LAYERS_SIG = ''; updateUI();
  };
  addEventListener('pointermove', mv); addEventListener('pointerup', up);
}
function endTabDrag() { TAB_DRAG = null; document.querySelectorAll('.dropHere').forEach((el) => el.classList.remove('dropHere')); }
// 落とす先：パネルの見出し・タブの並び → そこへドッキング
function dropTarget(el) {
  const bar = el.closest('#panels .tabBar');
  if (bar) return bar.parentElement;
  const h = el.closest('#panels section > h2');
  if (h) return h.parentElement;
  return null;
}

// 覚える：[{ keys: [パネルの名前...], active }]
function saveTabs() {
  const gs = [...document.querySelectorAll('#panels .tabGrp')].map((g) => ({ keys: [...g.querySelectorAll(':scope > section')].map((s) => s.dataset.pk), active: g.dataset.active }));
  try { localStorage.setItem(TABS_KEY, JSON.stringify(gs)); } catch (_) { /* 覚えられなくても動く */ }
}
function loadTabs() {
  let gs = [];
  try { gs = JSON.parse(localStorage.getItem(TABS_KEY) || '[]'); } catch (_) { gs = []; }
  for (const g of Array.isArray(gs) ? gs : []) {
    const secs = (g.keys || []).map(secByKey).filter(Boolean);
    for (let i = 1; i < secs.length; i++) dockPanel(secs[i], secs[0]);
    const s0 = secs[0], grp = s0 && groupOf(s0);
    if (grp && secByKey(g.active)) { grp.dataset.active = g.active; refreshGroup(grp); }
  }
}
// 並べ方を元に戻す（全部 1 枚ずつ）
function resetTabs() {
  for (const g of [...document.querySelectorAll('#panels .tabGrp')]) for (const s of [...g.querySelectorAll(':scope > section')]) undockPanel(s);
  saveTabs();
}
loadTabs();
