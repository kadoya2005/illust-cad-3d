'use strict';
// イラレCAD：AI とのやりとり（AI モード B：受け渡し）
//   「AI に渡す」… いまの図面を、AI が読み書きしやすい文字（説明＋JSON）にしてコピーする
//   「AI から受け取る」… AI が返した JSON を読んで、図面を入れ替える（Ctrl+Z で戻せる）
//   形はパス（SVG の d）と、押し出し・回転体・厚み・折りたたみの値だけで持つ。メッシュにはしないので、
//   AI が作ったものも、人が作ったものと同じように直せる
//
// 形式 icad-ai 1：
//   全体：{ format: 'icad-ai', v: 1, units: 'mm', artboard: [幅, 高さ],
//           layers: [{ id, name, items: [パス または グループ] }] }
//   差分：{ format: 'icad-ai', v: 1, mode: 'patch', ops: [{ op: 'add' | 'update' | 'delete', ... }] }
//   パス  ：{ id, d, fill, stroke, sw, evenodd?, hidden?, locked?, x3d?, plane?, rev?, thick?, fold? }
//   グループ：{ id, type: 'group', name?, children: [...] }
//   図面レイヤー（三面図の紙・寸法）は渡さない。受け取るときもそのまま残す
//   受け取るときは、全体も差分も同じ確かめ（aiLeafIn・aiCheckIds・aiCheckFolds）を通す。
//   将来の AI モード A（アプリの中で AI に頼む）も、ここの add・update・delete を使う

const AI_FORMAT = 'icad-ai';
const AI_VER = 1;
const AI_LEAF_KEYS = ['subs', 'fill', 'stroke', 'sw', 'rule', 'hidden', 'locked', 'x3d', 'plane', 'rev', 'thick', 'fold'];

// AI に渡すレイヤー：図面レイヤー（寸法・三面図）と写真の下絵レイヤーは渡さない（受け取るときもそのまま残す）
const aiLayerOk = (L) => !L.drawing && !L.template;
// AI に渡すもの：写真（it.img）は渡さない
const aiItems = (arr) => arr.filter((n) => !n.img);
const aiNum = (v) => (typeof v === 'number' ? fmt(v) : v);
const aiRound = (o) => JSON.parse(JSON.stringify(o, (k, v) => aiNum(v)));

function aiNodeOut(n) {
  if (isGroup(n)) {
    const g = { id: n.id, type: 'group' };
    if (n.name) g.name = n.name;
    if (n.hidden) g.hidden = true;
    if (n.locked) g.locked = true;
    g.children = aiItems(n.children).map(aiNodeOut);
    return g;
  }
  const o = { id: n.id, d: Geo.itemD(n), fill: n.fill || null, stroke: n.stroke || null, sw: fmt(n.sw) };
  if (n.rule === 'evenodd') o.evenodd = true;
  if (n.hidden) o.hidden = true;
  if (n.locked) o.locked = true;
  if (n.x3d) o.x3d = aiRound(n.x3d);
  // 折りたたみの面の plane は、折り線の角度から毎回計算するので渡さない
  if (n.plane && !n.fold) o.plane = aiRound(n.plane);
  if (n.rev) o.rev = aiRound(n.rev);
  if (n.thick) o.thick = aiRound(n.thick);
  if (n.fold && Object.keys(n.fold).length) o.fold = aiRound(n.fold);
  return o;
}
function aiExportDoc() {
  return {
    format: AI_FORMAT, v: AI_VER, units: 'mm', artboard: [fmt(doc.width), fmt(doc.height)],
    layers: doc.layers.filter(aiLayerOk).map((L) => ({ id: L.id, name: L.name, items: aiItems(L.items).map(aiNodeOut) })),
  };
}

// AI に読ませる説明。AI_SPEC（形式）と AI_CHANGES（直し方）は、AI モード A（aichat.js）でも使う
const AI_SPEC = `## 座標
- 平面図（床を真上から見た図）の上に描く。x は右、y は下（＝手前）。z は上（高さ）。
- artboard は平面図の紙の大きさ [幅, 高さ]。

## パス（items の 1 つ）
- d：SVG のパスデータ。M・L・C・Z を絶対座標で使う（A・Q なども読めるが、ベジェに直される）。
- fill・stroke：色（"#rrggbb"）か null。sw：線の太さ（mm）。evenodd：true なら穴あきの塗り。
- x3d：押し出し { z0: 底の高さ, h: 高さ }。閉じたパスは中の詰まった立体、線（開いたパス）は厚みのない壁になる。
- plane：パスを置く板 { o, u, v }（[x, y, z] の 3 つ。u と v は長さ 1 で直交）。パスの点 (px, py) は 3D の o + px·u + py·v。省くと床（z=0）。
  例：正面図の板 u=[1,0,0], v=[0,0,-1], o=[0,奥行き,0]（py を負にすると上へ）。側面図の板 u=[0,-1,0], v=[0,0,-1], o=[左右の位置,0,0]。
- rev：回転体 { mode, ang, a?, b? }。断面のパスを軸のまわりに ang 度（360 で一周）回す。
  mode "left"＝パスの左端を通る縦の線が軸、"right"＝右端、"abs"＝点 a {x,y} から点 b {x,y} の線が軸（パスの座標）。
  床に描いた断面は、図の上の向きを上にして立て、いちばん下を高さ 0 に置く。
  このとき、床の上での軸（回転の中心）は x＝軸の x、y＝断面の上下のまん中。
  例：d "M110 35 L120 35 L120 65 L110 65 Z" を mode "left" で回す → 中心 (110, 50)・半径 10・高さ 30 の円柱。
- thick：線を押し出した壁や、線の回転体の面に付ける厚み { t: 厚み, side: 1 | -1 | 0 }（1＝線の進む向きの左、-1＝右、0＝両側に半分）。
- fold：展開図の折りたたみ { h: { 隣の面の id: 折る角度 }, base?, t? }。隣どうしの面は、両端が同じまっすぐな辺を共有する。
  角度は両方の面に同じ値を入れる（+ は上へ谷折り）。t は板の厚み。base は土台の面の置き方（なければ省く）。
- hidden・locked：true なら隠す・ロック。
- グループ：{ id, type: "group", name, children: [...] }。
- 同時に使わない組み合わせ：x3d と rev。rev と fold。

`;
const AI_CHANGES = `A. 少しの直し（ふつうはこちら）：変えるところだけ
  { "format": "icad-ai", "v": 1, "mode": "patch", "ops": [
    { "op": "add", "item": { 新しいパスかグループ }, "layer": "レイヤーの id（省くといちばん上のレイヤー）", "parent": "入れるグループの id（省いてよい）" },
    { "op": "update", "id": "直すパスの id", "set": { "x3d": { "z0": 0, "h": 40 } } },
    { "op": "delete", "id": "消すパスの id" } ] }
  update の set は、書いた項目だけ変わる（null でその項目を消す）。ops は上から順に行う。
B. 作り直し：図面全体を、下の図面と同じ形で（"mode" は書かない）。省いたパスは消えるので、変えないパスも全部書く。
- id のきまり：残すパスの id は変えない。新しいパスには、ほかと重ならない新しい id（例 "ai1"）。消したパスの id を別の形に使い回さない。

`;
const AI_GUIDE = `これは「イラレCAD」（Illustrator のような操作で 3D の形を作るアプリ）の図面です。
形式 icad-ai 1。単位は mm。この図面を、下の依頼のとおりに直してください。

` + AI_SPEC + `## 返し方（どちらか 1 つ。JSON は \`\`\`json で囲む。説明は JSON の外に短く）
` + AI_CHANGES + `## 依頼
（ここに、してほしいことを書いてください）

## 図面
`;

function aiExportText() { return AI_GUIDE + '```json\n' + JSON.stringify(aiExportDoc(), null, 1) + '\n```\n'; }

// ---- 受け取る ----
// AI の返事は信用しない入力として扱う：決めた項目だけを、型と範囲を確かめて取り込む
const AI_MAX_TEXT = 5e6, AI_MAX_NODES = 20000, AI_MAX_DEPTH = 32, AI_MAX_COORD = 1e5;   // 文字数・パスとグループの数・グループの深さ・座標（mm）
// 文字の中から JSON を取り出す（icad-ai の ```json の囲みのいちばん後ろ。なければ最初の { から最後の } まで）
function aiExtractJSON(text) {
  text = String(text);
  if (text.length > AI_MAX_TEXT) throw new Error('長すぎます（' + Math.round(text.length / 1e4) / 100 + ' 百万字）');
  const blocks = [...text.matchAll(/```(?:json)?[^\S\n]*\n([\s\S]*?)```/g)].map((m) => m[1]).filter((t) => /"format"\s*:\s*"icad-ai"/.test(t));
  const src = blocks.length ? blocks[blocks.length - 1] : (() => { const a = text.indexOf('{'), b = text.lastIndexOf('}'); return a >= 0 && b > a ? text.slice(a, b + 1) : ''; })();
  if (!src) throw new Error('JSON が見つかりません');
  try { return JSON.parse(src); } catch (err) { throw new Error('JSON を読めません（' + err.message + '）'); }
}
// 数：数（か数の文字）で、有限で、大きすぎないもの。だめなら null
function aiN(v, max = AI_MAX_COORD) {
  if (typeof v === 'string' && /^\s*[+-]?(\d+\.?\d*|\.\d+)(e[+-]?\d+)?\s*$/i.test(v)) v = Number(v);
  return typeof v === 'number' && Number.isFinite(v) && Math.abs(v) <= max ? v : null;
}
const aiObj = (o) => !!o && typeof o === 'object' && !Array.isArray(o);
const aiVec3 = (a) => { if (!Array.isArray(a) || a.length !== 3) return null; const r = a.map((x) => aiN(x)); return r.every((x) => x !== null) ? r : null; };
const aiPt = (p) => { if (!aiObj(p)) return null; const x = aiN(p.x), y = aiN(p.y); return x !== null && y !== null ? P(x, y) : null; };
// 板：u・v は長さ 1 で直交していること（ずれは 0.001 まで）
function aiPlane(pl) {
  if (!aiObj(pl)) return null;
  const o = aiVec3(pl.o), u = aiVec3(pl.u), v = aiVec3(pl.v);
  if (!o || !u || !v) return null;
  return Math.abs(v3len(u) - 1) < 1e-3 && Math.abs(v3len(v) - 1) < 1e-3 && Math.abs(v3dot(u, v)) < 1e-3 ? { o, u, v } : null;
}
const aiColor = (c) => (typeof c === 'string' && c ? cssColor(c) : null);
const aiId = (v) => (typeof v === 'string' && v.trim() ? v.trim().slice(0, 64) : typeof v === 'number' && Number.isFinite(v) ? String(v) : null);

// AI のパス 1 つ → アプリのパス。orig：同じ id の元のパス（あれば、AI に渡していない値はそのまま残す）
function aiLeafIn(o, orig, where, warn) {
  const it = orig && !isGroup(orig) ? clone(orig) : {};
  for (const k of AI_LEAF_KEYS) delete it[k];
  it.id = aiId(o.id) || uid();
  // 形が同じなら元のアンカーをそのまま使う（寸法の目印やスムーズの印を残すため）
  if (orig && !isGroup(orig) && Geo.itemD(orig) === o.d) it.subs = clone(orig.subs);
  else {
    if (typeof o.d !== 'string' || !o.d.trim()) throw new Error(`${where}：d（パスの形）がありません`);
    if (o.d.length > 200000) throw new Error(`${where}：d が長すぎます`);
    try { it.subs = parsePathD(o.d); } catch (err) { throw new Error(`${where}：d を読めません（${err.message}）`); }
    if (!it.subs.length) throw new Error(`${where}：d に点が足りません`);
    const ok = (q) => !q || (Math.abs(q.x) <= AI_MAX_COORD && Math.abs(q.y) <= AI_MAX_COORD);
    if (it.subs.some((sb) => sb.nodes.some((nd) => !ok(nd) || !ok(nd.hin) || !ok(nd.hout)))) throw new Error(`${where}：d の座標が大きすぎます`);
    for (const sb of it.subs) for (const nd of sb.nodes) nd.smooth = isSmoothNode(nd);
  }
  it.fill = aiColor(o.fill); it.stroke = aiColor(o.stroke);
  const sw = aiN(o.sw, 1000);
  it.sw = sw !== null && sw >= 0 ? sw : 0.35;
  it.rule = o.evenodd === true ? 'evenodd' : 'nonzero';
  it.hidden = o.hidden === true; it.locked = o.locked === true;
  if (o.x3d != null) {
    const h = aiObj(o.x3d) ? aiN(o.x3d.h) : null, z0 = aiObj(o.x3d) ? aiN(o.x3d.z0) : null;
    if (h !== null && h > 0) it.x3d = { z0: z0 === null ? 0 : z0, h };
    else warn(`${where}：x3d の高さが正しくないので押し出しをやめました`);
  }
  if (o.plane != null) {
    const pl = aiPlane(o.plane);
    if (pl) it.plane = pl; else warn(`${where}：plane が正しくない（u・v は長さ 1 で直交）ので床に置きました`);
  }
  if (o.rev != null) {
    const rv = aiObj(o.rev) ? o.rev : {}, mode = ['left', 'right', 'abs'].includes(rv.mode) ? rv.mode : 'left';
    const ang0 = aiN(rv.ang), ang = ang0 !== null && ang0 > 0 ? Math.min(360, ang0) : REV_DEFAULT_ANG;
    const r = { mode, ang };
    if (mode === 'abs') { r.a = aiPt(rv.a); r.b = aiPt(rv.b); }
    if (mode === 'abs' && !(r.a && r.b && vdist(r.a, r.b) > 1e-9)) warn(`${where}：rev の軸 a・b が正しくないので回転体をやめました`);
    else if (it.x3d) warn(`${where}：x3d と rev の両方があるので、rev をやめました`);
    else it.rev = r;
  }
  if (o.thick != null) {
    const t = aiObj(o.thick) ? aiN(o.thick.t, 1000) : null;
    if (t !== null && t > 0) it.thick = { t, side: [1, -1, 0].includes(o.thick.side) ? o.thick.side : 1 };
    else warn(`${where}：thick の厚みが正しくないので、厚みをやめました`);
  }
  if (aiObj(o.fold)) {
    if (it.rev) warn(`${where}：rev と fold の両方があるので、fold をやめました`);
    else {
      const f = {};
      if (aiObj(o.fold.h)) {
        f.h = {};
        for (const [k, v] of Object.entries(o.fold.h)) { const d = aiN(v, 360), key = aiId(k); if (d !== null && key && key !== '__proto__') f.h[key] = d; }
      }
      const base = aiPlane(o.fold.base);
      if (base) f.base = base; else if (o.fold.base != null) warn(`${where}：fold.base が正しくないので省きました`);
      const t = aiN(o.fold.t, 1000);
      if (t !== null && t > 0) f.t = t;
      if (Object.keys(f).length) it.fold = f;
    }
  }
  return it;
}
// 方向線が一直線に並んでいればスムーズポイント
function isSmoothNode(nd) {
  if (!nd.hin || !nd.hout) return false;
  const a = vsub(nd.hin, nd), b = vsub(nd.hout, nd), la = Math.hypot(a.x, a.y), lb = Math.hypot(b.x, b.y);
  return la > 1e-9 && lb > 1e-9 && (a.x * b.x + a.y * b.y) / (la * lb) < -0.999;
}
// AI のパスかグループ → アプリのもの。ctx：{ byId（いまの図面の id → もの）, warn, count }
function aiNodeIn(o, ctx, where, depth = 0) {
  if (!aiObj(o)) throw new Error(`${where}：パスの書き方が正しくありません`);
  if (++ctx.count > AI_MAX_NODES) throw new Error('パスとグループが多すぎます（' + AI_MAX_NODES + ' まで）');
  if (depth > AI_MAX_DEPTH) throw new Error(`${where}：グループが深すぎます`);
  const id = aiId(o.id), orig = id ? ctx.byId.get(id) : null;
  if (o.type === 'group' || Array.isArray(o.children)) {
    const g = orig && isGroup(orig) ? { ...clone(orig), children: [] } : { id: id || uid(), type: 'group', children: [] };
    g.type = 'group';
    if (typeof o.name === 'string' && o.name) g.name = o.name.slice(0, 200); else delete g.name;
    g.hidden = o.hidden === true; g.locked = o.locked === true;
    g.children = (Array.isArray(o.children) ? o.children : []).map((c, i) => aiNodeIn(c, ctx, `${where} の ${i + 1} 番目`, depth + 1));
    return g;
  }
  return aiLeafIn(o, orig, `${where}（${id || 'id なし'}）`, ctx.warn);
}
// 図面の中の id → { node, arr（入っている配列） }
function aiIndex(d) {
  const m = new Map();
  for (const L of d.layers.filter(aiLayerOk)) { const w = (arr) => aiItems(arr).forEach((n) => { m.set(n.id, { node: n, arr }); if (isGroup(n)) w(n.children); }); w(L.items); }   // 写真は AI から直せない
  return m;
}
// id が重なっていないか（重なると、折り線や寸法の相手を取り違える）
function aiCheckIds(layers) {
  const seen = new Set();
  const w = (arr) => arr.forEach((n) => {
    if (seen.has(n.id)) throw new Error(`id「${n.id}」が 2 つあります。id は重ならないようにしてください`);
    seen.add(n.id);
    if (isGroup(n)) w(n.children);
  });
  layers.forEach((L) => w(L.items));
}
// 折り線の相手を確かめる：相手がない・自分自身なら外す。片側にしかなければ両側に。角度が両側で違えば、先に出てきたほうにそろえる
function aiCheckFolds(layers, warn) {
  const ls = layers.flatMap((L) => leaves(L.items)), byId = new Map(ls.map((it) => [it.id, it]));
  for (const it of ls) {
    const h = it.fold && it.fold.h;
    if (!h) continue;
    for (const k of Object.keys(h)) {
      const B = byId.get(k);
      if (!B || B === it) { delete h[k]; warn(`${it.id}：fold.h の相手「${k}」がないので外しました`); continue; }
      const hb = (B.fold && B.fold.h) || {};
      if (hb[it.id] === undefined) B.fold = { ...(B.fold || {}), h: { ...hb, [it.id]: h[k] } };
      else if (Math.abs(hb[it.id] - h[k]) > 1e-9) { B.fold.h[it.id] = h[k]; warn(`${it.id} と ${k}：折る角度が両側で違うので ${h[k]}° にそろえました`); }
    }
  }
}
// 寸法の相手（パスの id）がなくなるものの数
function aiLostDims(d) {
  const ids = new Set(d.layers.flatMap((L) => leaves(L.items)).map((it) => it.id));
  let n = 0;
  for (const L of d.layers) for (const dm of L.dims || []) if ([dm.ra, dm.rb].some((r) => r && r.id && !ids.has(r.id))) n++;
  return n;
}
// 全体の図面から
function aiBuildFull(data, nd, ctx) {
  if (!Array.isArray(data.layers)) throw new Error('layers がありません');
  if (Array.isArray(data.artboard) && data.artboard.length === 2) {
    const w = aiN(data.artboard[0]), h = aiN(data.artboard[1]);
    if (w > 0 && h > 0) { nd.width = w; nd.height = h; }
  }
  const layers = data.layers.map((AL, li) => {
    if (!aiObj(AL)) throw new Error(`${li + 1} 番目のレイヤーの書き方が正しくありません`);
    const old = doc.layers.find((L) => L.id === aiId(AL.id) && aiLayerOk(L));
    const L = old ? clone(old) : { id: uid(), name: '', color: LAYER_COLORS[(doc.layers.length + li) % LAYER_COLORS.length], visible: true, locked: false };
    L.name = String(typeof AL.name === 'string' && AL.name ? AL.name : L.name || `レイヤー ${li + 1}`).slice(0, 200);
    L.items = (Array.isArray(AL.items) ? AL.items : []).map((o, i) => aiNodeIn(o, ctx, `レイヤー「${L.name}」の ${i + 1} 番目`));
    if (old) L.items = old.items.filter((n) => n.img).map(clone).concat(L.items);   // AI に渡していない写真は残す
    return L;
  });
  if (!layers.length) throw new Error('レイヤーが 1 つもありません');
  // 図面レイヤー（寸法・三面図）は AI に渡していないので、そのまま残す（いちばん上に置く）
  nd.layers = nd.layers.filter((L) => L.template && !L.drawing).concat(layers, nd.layers.filter((L) => L.drawing));   // 写真の下絵レイヤーはいちばん下に残す
}
// 変えるところだけ（patch）から。ops は上から順に
function aiBuildPatch(data, nd, ctx) {
  if (!Array.isArray(data.ops)) throw new Error('ops がありません');
  if (data.ops.length > AI_MAX_NODES) throw new Error('ops が多すぎます');
  data.ops.forEach((op, i) => {
    const where = `ops の ${i + 1} 番目`;
    if (!aiObj(op)) throw new Error(`${where}：書き方が正しくありません`);
    const idx = aiIndex(nd);
    if (op.op === 'add') {
      if (!aiObj(op.item)) throw new Error(`${where}：add に item がありません`);
      const id = aiId(op.item.id);
      if (id && idx.has(id)) throw new Error(`${where}：id「${id}」はもうあります。新しい id にしてください`);
      const node = aiNodeIn(op.item, { ...ctx, byId: new Map() }, where);
      let arr;
      if (op.parent != null) {
        const g = idx.get(aiId(op.parent));
        if (!g || !isGroup(g.node)) throw new Error(`${where}：parent のグループ「${op.parent}」がありません`);
        arr = g.node.children;
      } else {
        const lid = aiId(op.layer), L = lid ? nd.layers.find((x) => aiLayerOk(x) && (x.id === lid || x.name === lid)) : null;
        if (lid && !L) throw new Error(`${where}：レイヤー「${op.layer}」がありません`);
        const top = nd.layers.filter(aiLayerOk).pop();
        if (!L && !top) throw new Error(`${where}：入れるレイヤーがありません`);
        arr = (L || top).items;
      }
      arr.push(node);
    } else if (op.op === 'update') {
      const id = aiId(op.id), f = id && idx.get(id);
      if (!f) throw new Error(`${where}：直すパス「${op.id}」がありません`);
      if (!aiObj(op.set)) throw new Error(`${where}：update に set がありません`);
      let node;
      if (isGroup(f.node)) {
        node = { ...f.node };
        if ('name' in op.set) { if (typeof op.set.name === 'string' && op.set.name) node.name = op.set.name.slice(0, 200); else delete node.name; }
        if ('hidden' in op.set) node.hidden = op.set.hidden === true;
        if ('locked' in op.set) node.locked = op.set.locked === true;
      } else {
        const cur = aiNodeOut(f.node);
        for (const [k, v] of Object.entries(op.set)) {
          if (k === 'id' || k === 'children' || k === 'type') continue;
          if (v === null && k !== 'fill' && k !== 'stroke') delete cur[k]; else cur[k] = v;
        }
        node = aiLeafIn(cur, f.node, `${where}（${id}）`, ctx.warn);
      }
      f.arr[f.arr.indexOf(f.node)] = node;
    } else if (op.op === 'delete') {
      const id = aiId(op.id), f = id && idx.get(id);
      if (!f) throw new Error(`${where}：消すパス「${op.id}」がありません`);
      f.arr.splice(f.arr.indexOf(f.node), 1);
    } else throw new Error(`${where}：op は add・update・delete のどれかにしてください`);
  });
}
// AI の返事（JSON）→ 新しい doc（いまの doc は変えない）。{ doc, warnings, counts, lostDims, patch }
function aiBuildDoc(data) {
  if (!aiObj(data) || data.format !== AI_FORMAT) throw new Error('イラレCAD の AI 用の形式（format: "icad-ai"）ではありません');
  if (aiN(data.v) > AI_VER) throw new Error('新しい版の形式です（v ' + data.v + '）');
  const warnings = [], warn = (t) => { if (warnings.length < 200) warnings.push(t); };
  const byId = new Map();
  walkNodes((n) => byId.set(n.id, n));
  const ctx = { byId, warn, count: 0 };
  const nd = clone(doc), patch = data.mode === 'patch';
  if (patch) aiBuildPatch(data, nd, ctx); else aiBuildFull(data, nd, ctx);
  aiCheckIds(nd.layers);
  aiCheckFolds(nd.layers.filter(aiLayerOk), warn);
  // 数える（パスだけ）：新しく・変えた・そのまま・消える
  const oldMap = new Map(allItems().map((it) => [it.id, JSON.stringify(aiNodeOut(it))]));
  const newLs = nd.layers.flatMap((L) => leaves(L.items)), newIds = new Set(newLs.map((it) => it.id));
  const counts = { added: 0, changed: 0, kept: 0, removed: [...oldMap.keys()].filter((id) => !newIds.has(id)).length };
  for (const it of newLs) { const o = oldMap.get(it.id); if (o === undefined) counts.added++; else if (o === JSON.stringify(aiNodeOut(it))) counts.kept++; else counts.changed++; }
  return { doc: nd, warnings, counts, lostDims: aiLostDims(nd), patch };
}
// 読むだけ（図面はまだ変えない）。{ ok: true, ...aiBuildDoc の結果 } か { ok: false, error }
function aiPreview(text) {
  try { return { ok: true, ...aiBuildDoc(aiExtractJSON(text)) }; } catch (err) { return { ok: false, error: err.message }; }
}
// 図面を入れ替える（Ctrl+Z で戻せる）。途中で失敗したら元の図面に戻す
function aiApply(r) {
  const prev = doc, prevSel = S.sel;
  try {
    doc = r.doc;
    normalizeDoc();
    S.sel = new Map(); S.drawing = null; S.selGuide = null;
    ensureActiveLayer();
    render();
  } catch (err) {
    doc = prev; S.sel = prevSel; ensureActiveLayer(); render();
    return { ok: false, error: '図面を入れ替えられませんでした（' + err.message + '）。元のままです' };
  }
  commit();
  return { ok: true };
}
// 読んで、すぐ入れ替える（自動テスト用。画面では中身を確かめてから aiApply）
function aiImportText(text) {
  const r = aiPreview(text);
  if (!r.ok) return r;
  const a = aiApply(r);
  return a.ok ? r : a;
}
const aiSummary = (r) => `新しく ${r.counts.added}・変えた ${r.counts.changed}・そのまま ${r.counts.kept}・消える ${r.counts.removed}` + (r.lostDims ? `（寸法 ${r.lostDims} 個の相手がなくなる）` : '');

// ---- 画面（AI ダイアログ） ----
let AI_PENDING = null;   // 消えるものがあるとき、中身を見せてからもう一度押してもらう
function aiResetLoad() { AI_PENDING = null; $('aiLoad').textContent = '読み込む'; $('aiMsg').textContent = ''; }
function openAiDialog() {
  $('aiOut').value = aiExportText();
  $('aiIn').value = '';
  aiResetLoad();
  $('aiDlg').hidden = false;
}
function closeAiDialog() { $('aiDlg').hidden = true; }
$('aiClose').addEventListener('click', closeAiDialog);
$('aiCopy').addEventListener('click', async () => {
  const t = $('aiOut').value;
  try { await navigator.clipboard.writeText(t); toast('コピーしました。AI のチャットに貼って、「依頼」のところに頼みたいことを書いてください'); }
  catch (_) { $('aiOut').select(); document.execCommand('copy'); toast('コピーしました'); }
});
$('aiIn').addEventListener('input', aiResetLoad);
$('aiLoad').addEventListener('click', () => {
  const t = $('aiIn').value, msg = $('aiMsg');
  if (!t.trim()) { msg.textContent = 'AI の返事を貼ってください'; return; }
  let r = AI_PENDING && AI_PENDING.text === t ? AI_PENDING.r : null;
  if (!r) {
    r = aiPreview(t);
    if (!r.ok) { msg.textContent = '読み込めませんでした：' + r.error; return; }
    if (r.counts.removed || r.lostDims) {
      AI_PENDING = { text: t, r };
      msg.textContent = aiSummary(r) + '。よければもう一度押してください';
      $('aiLoad').textContent = 'これで読み込む';
      return;
    }
  }
  const a = aiApply(r);
  aiResetLoad();
  if (!a.ok) { msg.textContent = a.error; return; }
  closeAiDialog();
  toast(`AI の図面を読み込みました（${aiSummary(r)}）。Ctrl+Z で戻せます`);
  if (r.warnings.length) setTimeout(() => toast('注意：' + r.warnings.slice(0, 3).join(' ／ ') + (r.warnings.length > 3 ? ` ほか ${r.warnings.length - 3} 件` : '')), 3400);
});
