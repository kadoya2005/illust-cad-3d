'use strict';
// イラレCAD：情報パネル（Illustrator の「情報」パネルと同じ役目）
//   マウスの位置（平面図＝X・Y、正面図＝X・Z、側面図＝Y・Z。単位 mm）
//   選んでいるもの（ロックしたものをクリックしたときも）の数・種類・幅・奥行き・高さ・底
//   ドラッグ中の動き（平面図の移動は距離と角度、正面図・側面図はドラッグ中の数字と同じ）

S.infoPos = null;
let INFO_RAF = 0;
// マウスの位置を覚えて、次の描画のときに情報パネルを書き直す（動かすたびに全部は書かない）
function infoMouse(view, w) {
  S.infoPos = w ? { view, ...w } : { view };
  if (!INFO_RAF) INFO_RAF = requestAnimationFrame(() => { INFO_RAF = 0; renderInfo(); });
}

function infoKind(items) {
  if (!items.length) return '';
  if (items.length > 1) return `${items.length} 個`;
  const it = items[0];
  if (it.img) return '写真';
  if (typeof isRevolve === 'function' && isRevolve(it)) return '回転体';
  if (it.fold) return '折りたたみの面';
  const x = typeof extrudeOf === 'function' ? extrudeOf(it) : null;
  const closed = it.subs.every((s) => s.closed);
  if (x && closed) return (typeof hasTop === 'function' && hasTop(it) ? '立体（上の面を独立）' : '立体（押し出し）');
  if (x) return '面（線を引き上げた）';
  return closed ? '閉じたパス' : '開いたパス';
}

function renderInfo() {
  const box = $('infoBody');
  if (!box) return;
  const f = (v) => (v == null || !isFinite(v) ? '－' : r2(v));
  const row = (k, v, u = 'mm') => `<span class="ik">${k}</span><span class="iv">${v}</span><span class="iu">${u}</span>`;
  let h = '';
  // マウスの位置
  const m = S.infoPos;
  if (m && m.view === 'plan') h += row('X', f(m.x)) + row('Y', f(m.y));
  else if (m && m.x != null) h += m.view === 'viewSide' ? row('Y', f(m.y)) + row('Z', f(m.z)) : row('X', f(m.x)) + row('Z', f(m.z));
  else h += `<span class="ik">位置</span><span class="iv dim" style="grid-column:span 2">${m && m.view ? '回して見ている図では出ません' : '－'}</span>`;
  // 選んでいるもの（ロックしたものをクリックしたときは、それ）
  const items = selectedItems();
  const pk = !items.length && S.peek ? findItem(S.peek) : null;
  const shown = items.length ? items : pk ? leaves([pk.item]) : [];
  const wr = shown.length ? worldRange(shown) : null;
  h += `<span class="isep"></span>`;
  if (wr) {
    h += `<span class="ik">選択</span><span class="iv" style="grid-column:span 2">${infoKind(shown)}${pk ? '　🔒 ロック中' : ''}</span>`;
    h += row('幅', f(wr.x1 - wr.x0)) + row('奥行き', f(wr.y1 - wr.y0)) + row('高さ', f(wr.z1 - wr.z0)) + row('底', f(wr.z0));
  } else h += `<span class="ik">選択</span><span class="iv dim" style="grid-column:span 2">なし</span>`;
  // ドラッグ中の動き
  const d = S.drag || V3.vxf;
  let mv = '';
  if (d && d.type === 'move' && d.moved) {
    const dist = Math.hypot(d.dx, d.dy), ang = (Math.atan2(-d.dy, d.dx) * 180) / Math.PI;   // 画面は y が下向き。反時計回りを + に（Illustrator と同じ）
    mv = row('距離', f(dist)) + row('角度', f(Math.abs(ang) < 1e-9 ? 0 : ang), '°') + row('横', f(d.dx)) + row('縦', f(d.dy));
  } else if (d && d.tip && d.moved !== false) mv = `<span class="ik">動き</span><span class="iv" style="grid-column:span 2">${svgEsc(d.tip)}</span>`;
  if (mv) h += `<span class="isep"></span>` + mv;
  if (box.innerHTML !== h) box.innerHTML = h;
}
