'use strict';
// イラレCAD：パネルを別の窓に出す（ブラウザの窓の外・もう 1 台の画面にも置ける）
//   パネルの見出しの ⧉ で、そのパネルだけを小さな別窓へ移す（中の入力欄・ボタンはそのまま動く）。
//   別窓を閉じるか、別窓の ⧉ を押すと、右の列の元の場所に戻る。アプリの窓を閉じると別窓も閉じる
//   別窓でキーを押したとき（入力欄の中でなければ）は、アプリのショートカットとして効く

// 別窓の見出しの文字（見出しのはじめの文字だけ）
function panelTitle(sec) {
  const h = sec.querySelector('h2');
  return ((h && h.firstChild && h.firstChild.textContent) || 'パネル').trim();
}
const isTypingEl = (t) => !!t && (t.isContentEditable || t.tagName === 'TEXTAREA' || (t.tagName === 'INPUT' && !['color', 'button', 'checkbox', 'file'].includes(t.type)));
// 別窓のキーを、アプリの窓に送る
function forwardPanelKey(e) {
  if (isTypingEl(e.target)) return;
  const ne = new KeyboardEvent(e.type, { key: e.key, code: e.code, ctrlKey: e.ctrlKey, shiftKey: e.shiftKey, altKey: e.altKey, metaKey: e.metaKey, repeat: e.repeat, bubbles: true, cancelable: true });
  document.dispatchEvent(ne);
  if (ne.defaultPrevented) e.preventDefault();
}
//   win：出す先の窓（自動テストで iframe を渡す。ふつうは無しで新しく開く）
function detachPanel(sec, win) {
  if (sec._win && !sec._win.closed) { sec._win.focus(); return; }
  if (typeof undockPanel === 'function') undockPanel(sec);   // タブにまとめていたら、外してから出す
  const r = sec.getBoundingClientRect();
  const W = Math.max(260, Math.round(r.width) + 24), H = Math.min(screen.availHeight - 80, Math.max(160, Math.round(sec.scrollHeight) + 60));
  const L = Math.round(window.screenX + window.outerWidth - W - 30), T = Math.round(window.screenY + 80 + PANEL_WINS.size * 30);
  const w = win || window.open('', '', `popup,width=${W},height=${H},left=${L},top=${T}`);
  if (!w) { toast('別の窓を開けませんでした（ブラウザでこのページのポップアップを許可してください）'); return; }
  const d = w.document;
  d.open();
  d.write('<!doctype html><html lang="ja"><head><meta charset="utf-8"><title></title></head><body class="panelWin"><aside id="panels"></aside></body></html>');
  d.close();
  d.title = panelTitle(sec) + ' - イラレCAD';
  for (const el of document.querySelectorAll('link[rel=stylesheet], style')) {
    const c = d.importNode(el, true);
    if (c.tagName === 'LINK') c.href = el.href;   // 別窓は about:blank なので、フルの場所に
    d.head.appendChild(c);
  }
  const ph = document.createComment('panel');
  sec.parentNode.insertBefore(ph, sec);
  sec._ph = ph; sec._win = w;
  d.getElementById('panels').appendChild(d.adoptNode(sec));
  PANEL_WINS.add(w);
  d.addEventListener('keydown', forwardPanelKey);
  d.addEventListener('keyup', forwardPanelKey);
  w.addEventListener('pagehide', () => attachPanel(sec));   // 別窓を閉じたら元の場所へ
  LAYERS_SIG = ''; updateUI();
}
function attachPanel(sec) {
  const ph = sec._ph;
  if (!ph) return;
  const w = sec._win;
  sec._ph = null; sec._win = null;
  if (w) PANEL_WINS.delete(w);
  if (ph.parentNode) { ph.parentNode.insertBefore(document.adoptNode(sec), ph); ph.remove(); }
  if (w && !w.closed && w !== window && !w.frameElement) w.close();
  LAYERS_SIG = ''; updateUI();
}
// 見出しに ⧉ を付ける
for (const sec of document.querySelectorAll('#panels > section')) {
  const h = sec.querySelector('h2');
  if (!h) continue;
  const b = document.createElement('button');
  b.className = 'popBtn';
  b.textContent = '⧉';
  b.title = 'このパネルを別の窓に出す（ブラウザの外・別の画面にも置ける）。別の窓で押すか、窓を閉じると戻る';
  b.addEventListener('click', (e) => { e.stopPropagation(); if (sec._ph) attachPanel(sec); else detachPanel(sec); });
  h.appendChild(b);
}
window.addEventListener('pagehide', () => { for (const w of PANEL_WINS) try { w.close(); } catch (_) {} });
