'use strict';
// イラレCAD：画面の要素・ドキュメント・アプリの状態

// パネルを別の窓に出したとき（panelwin.js）は、その窓の中も探す
const PANEL_WINS = new Set();
const $ = (id) => {
  const e = document.getElementById(id);
  if (e || !PANEL_WINS.size) return e;
  for (const w of PANEL_WINS) { try { const x = w.document.getElementById(id); if (x) return x; } catch (_) {} }
  return null;
};
// 要素の入力欄に、いまフォーカスがあるか（別の窓の中でも）
const hasFocus = (el) => !!el && el.ownerDocument.activeElement === el;
// アプリの窓と、パネルの別窓の全部から探す
const qsaAll = (sel) => { const out = [...document.querySelectorAll(sel)]; for (const w of PANEL_WINS) { try { out.push(...w.document.querySelectorAll(sel)); } catch (_) {} } return out; };

// 数値の欄で計算式を使う（例：10+15 → 25、(20-4)/2 → 8、全角の数字・＋・×・÷ も読む）
// 式でなければ NaN。四則と（ ）だけで、eval は使わない
function calcExpr(str) {
  const s = String(str == null ? '' : str)
    .replace(/[０-９．＋－（）]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0xFEE0))
    .replace(/[×＊]/g, '*').replace(/[÷／]/g, '/').replace(/[−ー‐]/g, '-').replace(/[,，\s]/g, '');
  let i = 0;
  const num = () => {
    const m = /^(\d+\.?\d*|\.\d+)(e[+-]?\d+)?/i.exec(s.slice(i));
    if (!m) throw 0;
    i += m[0].length; return parseFloat(m[0]);
  };
  const atom = () => {
    if (s[i] === '+') { i++; return atom(); }
    if (s[i] === '-') { i++; return -atom(); }
    if (s[i] === '(') { i++; const v = sum(); if (s[i] !== ')') throw 0; i++; return v; }
    return num();
  };
  const prod = () => { let v = atom(); while (s[i] === '*' || s[i] === '/') { const o = s[i++], b = atom(); v = o === '*' ? v * b : v / b; } return v; };
  const sum = () => { let v = prod(); while (s[i] === '+' || s[i] === '-') { const o = s[i++], b = prod(); v = o === '+' ? v + b : v - b; } return v; };
  try { const v = sum(); return i === s.length && isFinite(v) ? v : NaN; } catch (_) { return NaN; }
}
// 数字の欄を「式が書ける欄」にする：文字の欄にして、確定（change）のとき式を計算した数字に置き換える
// 置き換えは、ほかの change の処理より先（capture）。↑↓で step ずつ増減（Shift で 10 倍）
function calcInput(el) {
  if (el.dataset.calc) return;
  el.dataset.calc = '1';
  const step = parseFloat(el.step) || 1;
  el.type = 'text'; el.inputMode = 'decimal'; el.autocomplete = 'off'; el.spellcheck = false;
  const fix = () => { const v = calcExpr(el.value); if (isFinite(v) && String(v) !== el.value.trim()) el.value = String(Math.round(v * 1e6) / 1e6); };
  el.addEventListener('change', fix, true);
  el.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') fix();
    if (e.key !== 'ArrowUp' && e.key !== 'ArrowDown') return;
    e.preventDefault();
    const v0 = calcExpr(el.value), d = (e.key === 'ArrowUp' ? 1 : -1) * step * (e.shiftKey ? 10 : 1);
    el.value = String(Math.round(((isFinite(v0) ? v0 : 0) + d) * 1e6) / 1e6);
    el.dispatchEvent(new Event('input', { bubbles: true })); el.dispatchEvent(new Event('change', { bubbles: true }));
  });
}
document.querySelectorAll('input[type=number]').forEach(calcInput);

const stage = $('stage'), world = $('world'), board = $('board'), boardEdge = $('boardEdge');
const gridG = $('grid'), art = $('art'), overlay = $('overlay');
const key = (s, i) => s + ',' + i;

// ドキュメントの形
//   units  … 座標の単位。mm（3D プリント向け）。Illustrator の SVG は pt なので、読み書きのときに換算する
//            （前の版のファイルは units: 'pt'。開くときに mm に直す）
//   layers … 2D の整理用（レイヤー → パスとグループの木）
//   solids … 3D の形を置く場所（例：{ id, type:'loft', sections:[{ pathId, z }] }）。
//            断面はパスの ID で参照するので、レイヤーの並びとは関係なく決められる
function newDoc() {
  return {
    version: DOC_VERSION, units: 'mm', width: 210, height: 297, guides: [], solids: [],
    layers: [{ id: uid(), name: 'レイヤー 1', color: LAYER_COLORS[0], visible: true, locked: false, items: [] }],
  };
}

let doc = newDoc();
const view = { x: 0, y: 0, z: 1, r: 0 };   // r：回転ビューの角度（ラジアン、時計回りが +）
const S = {
  tool: 'select', lastSelTool: 'select', activeTool: null,
  sel: new Map(),            // パスID → 選択中アンカーのキー集合 "サブパス番号,アンカー番号"
  activeLayer: null,
  fill: '#ffffff', stroke: '#000000', sw: 0.35, activeColor: 'fill',
  drawing: null,             // ペンで描いている途中のパス { id, s }
  outline: false,
  rulers: false, grid: false, snapGrid: false, smart: true, showGuides: true, guidesLocked: false, show3d: true, planFolded: false, foldHinge: null, lastExH: 0,
  selGuide: null, snapViz: null, snapCache: null, jis: true,
  xfOrigin: null,            // 回転・リフレクト・拡大縮小の基準点（null なら選択範囲の中心）
  keyStep: 0.1,              // 矢印キーで動く量（mm）。Ctrl+K で変更
  hideEdges: false,          // Ctrl+H：選択の線とアンカーを隠す
  dlgLast: {},
  selDims: new Set(),        // 選んでいる寸法の ID
  dimDraft: null,            // 寸法ツールで作っている途中 { a, ra, b, rb }
  roundR: 4.23,              // 角丸長方形ツールの角丸の半径（mm。イラレの初期値 12pt と同じ）
  segSel: null,              // ダイレクト選択でつかんだ線（セグメント）{ id, s, seg }
  keyId: null,               // 整列のキーオブジェクト（選択中のまとまりの ID）
  alignTo: 'selection',      // 整列の基準：'selection' | 'key' | 'artboard'
  drag: null,
  keys: { ctrl: false, alt: false, shift: false }, spaceDown: false,
  mouse: null, mouseScr: null, hover: null, penHint: '',
  marquee: null, handleHits: [], bboxHits: [],
  clipboard: null, clipText: null, pasteMode: 'center', pasteHandled: true,
  lastTransform: null,
  fileName: '名称未設定.icad', fileHandle: null,
};
