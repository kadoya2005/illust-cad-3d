'use strict';
// イラレCAD：自動テスト（アドレスの最後に ?test を付けて開くと、ここに書いた試験を全部流して結果を出す）
// あなたの書類は使わない：試験のあいだだけ別の書類に入れ替え、終わったら元に戻す（保存も履歴も触らない）

(function () {
  if (!/[?&]test\b/.test(location.search)) return;

  const sq = (id, x, y, w = 30, h = 30, extra = {}) => ({ id, subs: [{ closed: true, nodes: [[x, y], [x + w, y], [x + w, y + h], [x, y + h]].map(([a, b]) => ({ x: a, y: b, hin: null, hout: null, smooth: false })) }], fill: '#cccccc', stroke: '#000000', sw: 0.35, rule: 'nonzero', hidden: false, locked: false, ...extra });
  const near = (a, b, eps = 1e-3) => Math.abs(a - b) <= eps;
  const W = (id, p) => { const it = findItem(id).item; return toWorld(planeOf(it), p); };
  const F = (id) => findItem(id).item;
  // 試験用の書類に入れ替える
  const useDoc = (items) => {
    doc = { version: DOC_VERSION, units: 'mm', width: 210, height: 297, guides: [], solids: [], layers: [{ id: 'L', name: 'テスト', color: '#4f80ff', visible: true, locked: false, items }] };
    S.sel.clear(); S.foldHinge = null; S.drawing = null; S.activeLayer = 'L';
    render();
  };
  const cube = () => [sq('bottom', 90, 120), sq('back', 90, 90), sq('lid', 90, 60), sq('front', 90, 150), sq('left', 60, 120), sq('right', 120, 120)];
  const foldCube = () => { for (const n of ['back', 'front', 'left', 'right']) setHingeDeg(F('bottom'), F(n), 90); setHingeDeg(F('back'), F('lid'), 90); render(); };
  const positions = (ids) => ids.map((id) => { const it = F(id); return it.subs[0].nodes.map((n) => { const w = toWorld(planeOf(it), n); return [w.x, w.y, w.z]; }); });
  const maxDiff = (a, b) => { let m = 0; a.forEach((f, i) => f.forEach((p, j) => p.forEach((v, k) => { m = Math.max(m, Math.abs(v - b[i][j][k])); }))); return m; };

  const TESTS = [
    ['立方体の展開図：折り線が5本', () => { useDoc(cube()); return FOLD_HINGES.length === 5; }],
    ['立方体：全部 90° でぴったり閉じる（ふたが高さ 30）', () => {
      useDoc(cube()); foldCube();
      const a = W('lid', P(90, 60)), b = W('lid', P(120, 90));
      return near(a.z, 30) && near(b.z, 30) && near(a.y, 150) && near(b.y, 120);
    }],
    ['長い辺にフラップ2枚：折り線2本、1枚だけ折れる', () => {
      useDoc([sq('panel', 300, 100, 60, 30), sq('f1', 300, 70), sq('f2', 330, 70)]);
      const ok1 = FOLD_HINGES.length === 2 && !findHinge(hingeKey(F('f1'), F('f2')));
      setHingeDeg(F('panel'), F('f1'), 90); render();
      return ok1 && near(W('f1', P(300, 70)).z, 30) && near(W('f2', P(360, 70)).z, 0);
    }],
    ['土台の付け替え（37°・90°・180°）で形が動かない', () => {
      for (const deg of [37, 90, 180]) {
        useDoc(cube());
        setHingeDeg(F('bottom'), F('back'), deg); setHingeDeg(F('back'), F('lid'), deg); setHingeDeg(F('bottom'), F('left'), deg); setHingeDeg(F('bottom'), F('front'), -deg / 2); render();
        const ids = ['bottom', 'back', 'lid', 'front', 'left', 'right'], before = positions(ids);
        startHingeDrag(findHinge(hingeKey(F('back'), F('lid'))), F('front')); render();
        if (maxDiff(before, positions(ids)) > 0.001) return false;
      }
      return true;
    }],
    ['折った箱をその場で複製：元もコピーも折れたまま、動かしても', () => {
      useDoc(cube()); foldCube();
      S.sel.clear(); doc.layers[0].items.forEach((it) => selItem(it, true));
      duplicateSelection(); render();
      const copies = selectedItems(), lid = copies.find((c) => c.subs[0].nodes[0].y === 60);
      copies.forEach((it) => it.subs.forEach((sb) => sb.nodes.forEach((n) => moveNode(n, 100, 0)))); render();
      const c = toWorld(planeOf(lid), P(220, 60)), o = W('lid', P(120, 60));
      return FOLD_HINGES.length === 10 && near(c.z, 30) && near(c.x, 220) && near(o.z, 30);
    }],
    ['保存（.icad）して開き直しても同じ形', () => {
      useDoc(cube()); foldCube(); setHingeDeg(F('bottom'), F('front'), 37); render();
      const ids = ['bottom', 'back', 'lid', 'front', 'left', 'right'], before = positions(ids);
      const text = serializeIcad();
      doc = JSON.parse(text).doc; normalizeDoc(); render();
      return maxDiff(before, positions(ids)) < 1e-4;
    }],
    ['SVG に書き出して読み込み直しても同じ形', () => {
      useDoc(cube()); foldCube(); setHingeDeg(F('bottom'), F('front'), 37); render();
      const ids = ['bottom', 'back', 'lid', 'front', 'left', 'right'], before = positions(ids);
      const r = parseSVG(exportDocSVG(doc));
      doc = { units: 'pt', width: r.width, height: r.height, guides: [], solids: [], layers: r.layers.map((L) => ({ ...L, id: 'L' })) };
      normalizeDoc(); render();
      return maxDiff(before, positions(ids)) < 0.01;
    }],
    ['前の版（pt）の書類は mm に直る', () => {
      doc = { version: 2, units: 'pt', width: 595.28, height: 841.89, guides: [{ axis: 'x', v: 72 }], solids: [], layers: [{ id: 'L', name: 'a', visible: true, locked: false, items: [sq('s', 72, 72, 72, 72, { sw: 1, x3d: { z0: 0, h: 72 } })] }] };
      normalizeDoc();
      const s = doc.layers[0].items[0];
      return doc.units === 'mm' && near(doc.width, 210) && near(doc.height, 297) && near(doc.guides[0].v, 25.4) && near(s.subs[0].nodes[0].x, 25.4) && near(s.x3d.h, 25.4) && near(s.sw, 0.3528, 1e-4);
    }],
    ['移動中に Alt：コピー、離すと移動に戻る', () => {
      useDoc([sq('a', 50, 100, 60, 30), sq('b', 150, 40)]);
      S.sel.clear(); selItem(F('b'), false);
      startMove(P(165, 55), { altKey: false }, false);
      dragMove({ altKey: false, shiftKey: false }, P(165 + 10, 55));
      refreshMoveDrag({ altKey: true, shiftKey: false });
      const n1 = doc.layers[0].items.length, back = F('b').subs[0].nodes[0].x;
      refreshMoveDrag({ altKey: false, shiftKey: false });
      const n2 = doc.layers[0].items.length;
      S.drag = null;
      return n1 === 3 && near(back, 150) && n2 === 2;
    }],
    ['移動の吸着：アンカーがほかの辺の上にぴったり乗る（折り線になる）', () => {
      useDoc([sq('panel', 50, 100, 60, 30), sq('flap', 150, 40)]);
      S.smart = true; S.sel.clear(); selItem(F('flap'), false);
      startMove(P(165, 55), { altKey: false }, false);
      dragMove({ altKey: false, shiftKey: false }, P(165 + (62.3 - 150), 55 + (100.4 - 70)));
      const ok = near(F('flap').subs[0].nodes[2].y, 100, 1e-9) && S.drag.contacts.length === 1;
      S.drag = null;
      return ok;
    }],
    ['回転ハンドル：両側の面に1つずつ、つまんだ側が起きる', () => {
      useDoc(cube());
      const h = findHinge(hingeKey(F('bottom'), F('back')));
      const hs = hingeHandles(h);
      const d = startHingeDrag(h, hs.find((x) => x.face.id === 'back').face);
      // 真上から見て、つまみを折り線（y=120）の真上まで引く → 90°
      const deg = hingeAngleToward(d, hs.find((x) => x.face.id === 'back').p2, (w) => P(w.x, w.y), P(105, 120), [0, 180]);
      return hs.length === 2 && near(deg, 90, 1);
    }],
    ['手で並べて少しずれた面（重なり 0.065mm・すき間 0.15mm）も、縦の辺が折り線になる', () => {
      useDoc([sq('a', 50, 100, 41.6), sq('b', 91.535, 100, 41.6), sq('c', 133.285, 100, 41.6)]);
      const vertical = FOLD_HINGES.every((h) => Math.abs(h.e.a.x - h.e.b.x) < 0.2 && Math.abs(h.e.a.y - h.e.b.y) > 20);
      setHingeDeg(F('a'), F('b'), 90); render();
      return FOLD_HINGES.length === 2 && vertical && Math.abs(W('a', P(50, 100)).z) > 40;
    }],
    ['移動で辺が近づいたら、ぴったり重なって折り線になる（角も合う）', () => {
      useDoc([sq('a', 50, 100), sq('b', 120, 100)]);
      S.sel.clear(); selItem(F('b'), false);
      startMove(P(135, 115), { altKey: false }, false);
      // 左の辺を a の右の辺（x=80）から 0.3mm 右、0.4mm 下へ
      dragMove({ altKey: false, shiftKey: false }, P(135 - 39.7, 115.4));
      const n = F('b').subs[0].nodes[0], ok = near(n.x, 80, 1e-9) && near(n.y, 100, 1e-9) && S.drag.contacts.length === 1;
      S.drag = null;
      return ok;
    }],
    ['少し傾いた辺：両端がそろうときだけ吸い付く（1° は吸い付かない・0.2° は折り線になる）', () => {
      // b の左の辺（a の右の辺 x=80 から 0.3mm 右）を、左上の角を中心に少し傾けて置き、辺の吸着が働くか・折り線になるかを見る
      const tilted = (deg) => {
        const r = (deg * Math.PI) / 180, b = sq('b', 80.3, 100, 30, 40);
        b.subs[0].nodes[3].x = 80.3 + Math.sin(r) * 40; b.subs[0].nodes[3].y = 100 + Math.cos(r) * 40;
        useDoc([sq('a', 50, 100, 30, 40), b]);
        const c = foldEdgeSnap(new Set(['b']), 8 / inputScale());
        if (c) { F('b').subs[0].nodes.forEach((n) => moveNode(n, c.x, c.y)); render(); }
        return { edge: !!c, x: F('b').subs[0].nodes[0].x, hinge: FOLD_HINGES.length };
      };
      const big = tilted(1), small = tilted(0.2);
      // 1°：ずらしても両端が合わないので吸い付かない。0.2°：吸い付いて折り線になる
      return !big.edge && big.hinge === 0 && small.edge && near(small.x, 80, 0.1) && small.hinge === 1;
    }],
    ['中断したら元の角度に戻る（控えと戻し）', () => {
      useDoc(cube()); foldCube();
      const snap = snapshotFolds();
      setHingeDeg(F('bottom'), F('back'), 10); unfoldAll();
      restoreFolds(snap); render();
      return near(W('lid', P(90, 60)).z, 30);
    }],
    ['立体を正面図で 90° ずつ 4 回まわすと、ぴったり元に戻る', () => {
      useDoc([sq('box', 90, 120, 30, 30, { x3d: { z0: 5, h: 10 } })]);
      const before = JSON.stringify({ subs: F('box').subs, x3d: F('box').x3d });
      for (let i = 0; i < 4; i++) rotateItems3d([F('box')], 'viewFront', [105, 135, 10], Math.PI / 2);
      return !F('box').plane && JSON.stringify({ subs: F('box').subs, x3d: F('box').x3d }) === before;
    }],
    ['正面図で 90° まわした立体：向き・位置・体積・STL の面の向きが正しい', () => {
      useDoc([sq('box', 90, 120, 30, 30, { x3d: { z0: 5, h: 10 } })]);
      const vol = (tris) => tris.reduce((a, [p, q, r]) => a + v3dot(p, v3cross(q, r)) / 6, 0);
      const v0 = vol(solidTriangles(F('box')));
      rotateItems3d([F('box')], 'viewFront', [105, 135, 10], Math.PI / 2);
      const r = worldRange([F('box')]), tris = solidTriangles(F('box'));
      const xs = tris.flat().map((p) => p[0]), zs = tris.flat().map((p) => p[2]);
      // 幅 30・高さ 10 → 幅 10・高さ 30。中心 (105, 10) のまま
      return near(r.x0, 100) && near(r.x1, 110) && near(r.z0, -5) && near(r.z1, 25) && near(r.y0, 120) && near(r.y1, 150)
        && near(Math.min(...xs), 100) && near(Math.max(...zs), 25) && tris.length === 12 && near(v0, 9000) && near(vol(tris), 9000);
    }],
    ['側面図で 30° まわしても、体積と面の向きはそのまま。もう一度 -30° で元に戻る', () => {
      useDoc([sq('box', 90, 120, 30, 20, { x3d: { z0: 0, h: 10 } })]);
      const vol = (tris) => tris.reduce((a, [p, q, r]) => a + v3dot(p, v3cross(q, r)) / 6, 0);
      const before = JSON.stringify({ subs: F('box').subs, x3d: F('box').x3d });
      rotateItems3d([F('box')], 'viewSide', [105, 130, 5], Math.PI / 6);
      const ok1 = !!F('box').plane && near(vol(solidTriangles(F('box'))), 6000);
      rotateItems3d([F('box')], 'viewSide', [105, 130, 5], -Math.PI / 6);
      const after = JSON.stringify({ subs: F('box').subs, x3d: F('box').x3d });
      return ok1 && !F('box').plane && maxDiff([F('box').subs[0].nodes.map((n) => [n.x, n.y, 0])], [JSON.parse(before).subs[0].nodes.map((n) => [n.x, n.y, 0])]) < 1e-6
        && near(F('box').x3d.z0, 0, 1e-6);
    }],
    ['三面図：箱（30×20×10）の正面図は 4 本、平面図は 4 本、右側面図は 4 本の線。尺度 1:1 で正面図の幅 30', () => {
      useDoc([sq('box', 100, 100, 30, 20, { x3d: { z0: 0, h: 10 } })]);
      doc.layers.push({ id: 'D', name: '図面', color: '#e0559a', visible: true, locked: false, drawing: true, items: [], dims: [] });
      doc.sheet = { x: 300, y: 0, size: 'A4', scale: 1, layer: 'D' };
      SHEET_CACHE = null;
      const me = modelEdges(), uniq = (v) => new Set(me.edges[v].map(([a, b]) => { const p = proj2(v, a), q = proj2(v, b); const k1 = p.map((c) => c.toFixed(3)).join(), k2 = q.map((c) => c.toFixed(3)).join(); return k1 < k2 ? k1 + '|' + k2 : k2 + '|' + k1; })).size;
      const lay = sheetLayout(), w = lay.map('front', [130, 100, 0]).x - lay.map('front', [100, 100, 0]).x;
      return uniq('front') === 4 && uniq('top') === 4 && uniq('side') === 4 && near(w, 30) && lay.s === 1;
    }],
    ['三面図：円柱は正面図に左右の輪郭線が出る（幅 = 直径）', () => {
      useDoc([{ ...sq('cyl', 0, 0), subs: [ellipseSub(50, 50, 10, 10)], x3d: { z0: 0, h: 20 } }]);
      SHEET_CACHE = null;
      const xs = modelEdges().edges.front.flatMap(([a, b]) => (Math.abs(a[2] - b[2]) > 19 ? [a[0], b[0]] : []));
      return xs.length >= 2 && near(Math.min(...xs), 40, 0.05) && near(Math.max(...xs), 60, 0.05);
    }],
    ['図面レイヤーの立体は 3D・STL に出ない。寸法はアンカーに付いてくる', () => {
      useDoc([sq('a', 0, 0, 30, 30, { x3d: { z0: 0, h: 5 } })]);
      doc.layers.push({ id: 'D', name: '図面', color: '#e0559a', visible: true, locked: false, drawing: true, items: [sq('n', 0, 0, 10, 10, { x3d: { z0: 0, h: 5 } })], dims: [] });
      const ok1 = visibleSolids().length === 1 && visibleSolids()[0].id === 'a';
      const d = { id: 'd1', dir: 'h', off: -10, a: P(0, 0), b: P(30, 0), ra: { k: 'node', id: 'a', s: 0, i: 0 }, rb: { k: 'node', id: 'a', s: 0, i: 1 } };
      doc.layers[1].dims.push(d);
      const v1 = dimGeom(d).len;
      F('a').subs[0].nodes[1].x = 45; F('a').subs[0].nodes[2].x = 45;
      const v2 = dimGeom(d).len;
      F('a').subs[0].nodes.splice(1, 3);
      const g3 = dimGeom(d);
      return ok1 && near(v1, 30) && near(v2, 45) && !g3.ok;
    }],
    ['三面図の寸法：箱の角に付けた寸法は、箱を伸ばすと数値も直る（尺度 1:2 でも実寸）', () => {
      useDoc([sq('box', 100, 100, 30, 20, { x3d: { z0: 0, h: 10 } })]);
      doc.layers.push({ id: 'D', name: '図面', color: '#e0559a', visible: true, locked: false, drawing: true, items: [], dims: [] });
      doc.sheet = { x: 300, y: 0, size: 'A4', scale: 0.5, layer: 'D' };
      SHEET_CACHE = null;
      const cs = sheetCands(), lay = sheetLayout();
      const at = (w) => { const p = lay.map('front', w); return cs.find((c) => c.ref.v === 'front' && near(c.x, p.x) && near(c.y, p.y)); };
      const A = at([100, 120, 0]), B = at([130, 120, 0]);
      const d = { id: 'd1', dir: 'h', off: 10, a: P(A.x, A.y), b: P(B.x, B.y), ra: A.ref, rb: B.ref };
      doc.layers[1].dims.push(d);
      const v1 = dimGeom(d).len;
      for (const n of F('box').subs[0].nodes) if (n.x > 120) n.x = 145;
      SHEET_CACHE = null;
      const g = dimGeom(d);
      return !!(A && B && A.ref.an) && near(v1, 30) && g.ok && near(g.len, 45);
    }],
    ['寸法の向き：上下に出すと水平、左右に出すと垂直', () => {
      const a = P(0, 0), b = P(30, 20);
      const h = dimFromPlace(a, b, P(15, -10)), v = dimFromPlace(a, b, P(40, 10)), s = dimFromPlace(a, b, P(0, -5), true);
      return h.dir === 'h' && near(h.off, -10) && v.dir === 'v' && near(v.off, 40) && s.dir === 'a';
    }],
    ['角丸長方形：アンカー8個、角丸は幅・高さの半分まで、半径0なら普通の長方形', () => {
      const a = roundRectFit(10, 20, 40, 30, 5), b = roundRectFit(10, 20, 40, 10, 99), c = roundRectFit(10, 20, 40, 30, 0);
      return a.nodes.length === 8 && a.closed && near(a.nodes[0].x, 15) && near(a.nodes[0].y, 20) && near(a.nodes[2].x, 50) && near(a.nodes[2].y, 25)
        && near(b.nodes[0].x, 15) && near(b.nodes[2].y, 25) && c.nodes.length === 4;
    }],
    ['寸法：アンカーを前に足しても、同じアンカーに付いたまま（目印で探す）', () => {
      useDoc([sq('a', 0, 0, 30, 20)]);
      doc.layers.push({ id: 'D', name: '図面', color: '#e0559a', visible: true, locked: false, drawing: true, items: [], dims: [] });
      const d = { id: 'd1', dir: 'h', off: -10, a: P(30, 0), b: P(30, 20), ra: stampRef({ k: 'node', id: 'a', s: 0, i: 1 }), rb: stampRef({ k: 'node', id: 'a', s: 0, i: 2 }) };
      d.dir = 'v';
      doc.layers[1].dims.push(d);
      const v1 = dimGeom(d).len;
      insertNode(F('a'), 0, 0, 0.5);   // 1 番目より前にアンカーを足す（番号がずれる）
      const g = dimGeom(d);
      return near(v1, 20) && g.ok && near(g.len, 20) && near(g.a.x, 30) && near(g.a.y, 0);
    }],
    ['曲線の長さ：円（半径 10）の周は 62.83、直線は正確', () => {
      const c = CurveLen.subLength(ellipseSub(0, 0, 10, 10)), r = CurveLen.subLength(sq('x', 0, 0, 30, 20).subs[0]);
      return near(c, 2 * Math.PI * 10, 0.03) && near(r, 100, 1e-9);
    }],
    ['曲線の長さの寸法：区間・全体、アンカーを足しても同じ区間、消すと「?」', () => {
      useDoc([sq('a', 0, 0, 30, 20)]);
      doc.layers.push({ id: 'D', name: '図面', color: '#e0559a', visible: true, locked: false, drawing: true, items: [], dims: [] });
      const d = { id: 'L1', type: 'len', ra: stampRef({ k: 'node', id: 'a', s: 0, i: 0 }), rb: stampRef({ k: 'node', id: 'a', s: 0, i: 2 }), off: 3 };
      const w = { id: 'L2', type: 'len', whole: true, ra: stampRef({ k: 'node', id: 'a', s: 0, i: 0 }), off: 0 };
      const back = { ...d, ra: d.rb, rb: d.ra };
      doc.layers[1].dims.push(d, w);
      const v1 = lenGeom(d).len, vw = lenGeom(w).len, vb = lenGeom(back).len;
      insertNode(F('a'), 0, 0, 0.5);
      const v2 = lenGeom(d).len;
      F('a').subs[0].nodes[3].x = 40; F('a').subs[0].nodes[3].hout = null;   // 右下の角（足したので 3 番目）を右へ
      const v3 = lenGeom(d).len;
      removeAnchorKeepShape(F('a'), 0, 3);
      return near(v1, 50) && near(vw, 100) && near(vb, 50) && near(v2, 50) && v3 > 50 && !lenGeom(d).ok;
    }],
    ['曲線のいちばん外側：円の右端に付けた寸法は、円を動かしても右端を追う', () => {
      useDoc([{ ...sq('c', 0, 0), subs: [ellipseSub(50, 50, 10, 10)] }]);
      const sb = F('c').subs[0];
      let ref = null;
      for (let i = 0; i < CurveLen.segCount(sb) && !ref; i++) for (const e of CurveLen.extrema(CurveLen.seg(sb, i))) if (e.ax === 'x' && e.sd === 'max') ref = { k: 'ext', id: 'c', s: 0, i, ax: 'x', sd: 'max' };
      // 楕円のアンカーは上下左右なので、真ん中に出っぱりはない → 回して斜めにすると出る
      const rot = rotateFn(P(50, 50), 0.4);
      mapItem(F('c'), rot);
      for (let i = 0; i < CurveLen.segCount(sb) && !ref; i++) for (const e of CurveLen.extrema(CurveLen.seg(sb, i))) if (e.ax === 'x' && e.sd === 'max') ref = { k: 'ext', id: 'c', s: 0, i, ax: 'x', sd: 'max' };
      stampRef(ref);
      const p1 = refPoint(ref, null);
      mapItem(F('c'), (q) => P(q.x + 5, q.y));
      const p2 = refPoint(ref, p1);
      return !!ref && near(p1.x, 60, 0.02) && near(p2.x, 65, 0.02) && near(p2.y, p1.y, 1e-6);
    }],
    ['R・φ：角丸の角は R5、円は φ20、楕円は円弧ではない', () => {
      const rr = roundRectFit(0, 0, 40, 30, 5), c = ellipseSub(0, 0, 10, 10), e = ellipseSub(0, 0, 10, 6);
      let r5 = null;
      for (let i = 0; i < CurveLen.segCount(rr); i++) { const f = CurveLen.arcFit(CurveLen.seg(rr, i)); if (f) { r5 = f; break; } }
      const ci = CurveLen.circleOf(c);
      return !!r5 && near(r5.r, 5, 0.01) && !!ci && near(ci.r * 2, 20, 0.02) && !CurveLen.circleOf(e) && !CurveLen.arcFit(CurveLen.seg(e, 0));
    }],
    ['板の厚み：箱の面に厚み 2mm を付けても折り線は 5 本のまま。折ると内側に付き、角度を変えても厚みは残る', () => {
      useDoc(cube()); render();
      S.sel.clear(); S.sel.set('front', new Set());
      setPlateThickness(2);
      const all = ['bottom', 'back', 'lid', 'front', 'left', 'right'];
      const ok1 = FOLD_HINGES.length === 5 && all.every((id) => F(id).fold.t === 2 && !F(id).x3d);
      foldCube();
      const ys = solidTriangles(F('front')).flat().map((p) => -p[1]);
      const zs = solidTriangles(F('bottom')).flat().map((p) => p[2]);
      setHingeDeg(F('bottom'), F('front'), 45); render();
      return ok1 && visibleSolids().length === 6 && near(Math.min(...ys), 148) && near(Math.max(...ys), 150) && near(Math.min(...zs), 0) && near(Math.max(...zs), 2)
        && FOLD_HINGES.length === 5 && F('front').fold.t === 2;
    }],
    ['板の厚み：つながった面に「高さ」を入れると押し出しではなく板の厚み。押し出した面は「板にする」で戻る', () => {
      useDoc(cube()); render();
      S.sel.clear(); S.sel.set('lid', new Set());
      setExtrude(3, undefined);
      const ok1 = !F('lid').x3d && F('lid').fold.t === 3 && F('bottom').fold.t === 3 && FOLD_HINGES.length === 5;
      useDoc(cube()); render();
      F('lid').x3d = { z0: 0, h: 4 }; render();
      const broke = FOLD_HINGES.length === 4;
      S.sel.clear(); S.sel.set('lid', new Set());
      convertToPlates();
      return ok1 && broke && !F('lid').x3d && F('lid').fold.t === 4 && FOLD_HINGES.length === 5;
    }],
    ['面を 1 枚選ぶと、その面を折る折り線がオレンジになる', () => {
      useDoc(cube()); render();
      S.sel.clear(); S.sel.set('front', new Set()); render();
      const k = S.foldHinge;
      S.sel.clear(); render();
      return k === hingeKey(F('front'), F('bottom')) && !S.foldHinge;
    }],
    ['ビューキューブ：前・右・上・角の向き。向きから見たときの画面の右と上', () => {
      const cur = { yaw: 0, pitch: 0 };
      const f = vcRotOf([0, 0, 1], cur), r = vcRotOf([1, 0, 0], cur), u = vcRotOf([0, 1, 0], { yaw: 90, pitch: 0 }), c = vcRotOf([1, 1, 1], cur);
      const ax = vcAxes({ yaw: 90, pitch: 0 });   // 右から見る：画面の右は奥（-Z）、上は Y
      return near(f.yaw, 0) && near(f.pitch, 0) && near(r.yaw, 90) && near(u.pitch, 90) && near(u.yaw, 90) && near(c.yaw, 45) && near(c.pitch, 35.264, 1e-3)
        && near(ax.x[2], -1) && near(ax.y[1], 1);
    }],
    ['回転ビューツール：Shift+H で選べて、手のひらツールのボタンに出る', () => {
      setTool('rotView');
      const b = document.querySelector('[data-group="hand"]'), ok = S.tool === 'rotView' && b.dataset.tool === 'rotView';
      setTool('select');
      return ok;
    }],
    ['スポイト（正面図・側面図）：色と厚みを写す。折りたたみの面には板の厚みで写す', () => {
      useDoc([...cube(), sq('src', 200, 100, 20, 20, { fill: '#ff0000', x3d: { z0: 0, h: 7 } }), sq('dst', 200, 140, 20, 20, { x3d: { z0: 3, h: 1 } })]);
      render();
      S.sel.clear(); S.sel.set('dst', new Set()); S.sel.set('front', new Set());
      eyedropFrom(F('src'), true);
      const ok1 = F('dst').x3d.h === 7 && F('dst').x3d.z0 === 3 && F('dst').fill === '#ff0000' && F('front').fold.t === 7 && !F('front').x3d && FOLD_HINGES.length === 5;
      S.sel.clear(); S.sel.set('dst', new Set());
      eyedropFrom(F('front'), false);   // 平面図のスポイト：厚みは写さない
      return ok1 && F('dst').x3d.h === 7 && F('dst').fill === F('front').fill;
    }],
    ['パスファインダー：合体しても厚みが残る（底から上まで）。前面で型抜きは後ろの厚み', () => {
      useDoc([sq('p', 0, 0, 30, 30, { x3d: { z0: 0, h: 5 } }), sq('q', 20, 10, 30, 30, { x3d: { z0: 2, h: 10 } }), sq('m', 100, 0, 30, 30, { x3d: { z0: 0, h: 8 } }), sq('n', 120, 10, 30, 30)]);
      S.sel.clear(); S.sel.set('p', new Set()); S.sel.set('q', new Set()); pathfinder('unite');
      const u = [...S.sel.keys()].map((id) => F(id).x3d);
      S.sel.clear(); S.sel.set('m', new Set()); S.sel.set('n', new Set()); pathfinder('minusFront');
      const m = [...S.sel.keys()].map((id) => F(id).x3d);
      return u.length === 1 && u[0].z0 === 0 && u[0].h === 12 && m.length === 1 && m[0].h === 8;
    }],
    ['線を引き上げると厚みのない面（壁）になる。STL には出さない', () => {
      const ln = { ...sq('w', 0, 0), subs: [{ closed: false, nodes: [{ x: 0, y: 0, hin: null, hout: null, smooth: false }, { x: 30, y: 0, hin: null, hout: null, smooth: false }, { x: 30, y: 20, hin: null, hout: null, smooth: false }] }] };
      useDoc([ln]);
      S.sel.clear(); S.sel.set('w', new Set());
      setExtrude(15, undefined);
      const tris = solidTriangles(F('w')), zs = tris.flat().map((p) => p[2]);
      return isWall(F('w')) && tris.length === 4 && Math.max(...zs) === 15 && Math.min(...zs) === 0 && visibleSolids().length === 1;
    }],
    ['回転体：四角の断面を左端の軸で一周 → 立った円柱（半径 20・高さ 30、体積が正、床の上）。線なら面、移動で軸も動く', () => {
      const vol = (tris) => tris.reduce((v, [a, b, c]) => v + (a[0] * (b[1] * c[2] - b[2] * c[1]) - a[1] * (b[0] * c[2] - b[2] * c[0]) + a[2] * (b[0] * c[1] - b[1] * c[0])) / 6, 0);
      useDoc([sq('r', 50, 50, 20, 30), sq('box', 0, 0, 10, 10, { x3d: { z0: 0, h: 10 } })]);
      S.sel.clear(); S.sel.set('r', new Set());
      setRevolve(360);
      const t = solidTriangles(F('r')), zs = t.flat().map((p) => p[2]), v = vol(t), vb = vol(solidTriangles(F('box')));
      const ok1 = isRevolve(F('r')) && !isWall(F('r')) && near(Math.min(...zs), 0, 1e-6) && near(Math.max(...zs), 30, 1e-6) && v > 0 && vb > 0 && near(v, Math.PI * 20 * 20 * 30, Math.PI * 20 * 20 * 30 * 0.01);
      // 切り欠き（180°）でも閉じた立体（体積は半分）
      setRevolve(180);
      const v2 = vol(solidTriangles(F('r')));
      // 回転体ツールの軸（abs）：動かすと軸も動く
      F('r').rev = { mode: 'abs', a: P(40, 0), b: P(40, 1), ang: 360 };
      nudge(5, 0);
      const ok3 = near(F('r').rev.a.x, 45) && near(F('r').subs[0].nodes[0].x, 55);
      const ln = { ...sq('l', 0, 0), subs: [{ closed: false, nodes: [{ x: 10, y: 0, hin: null, hout: null, smooth: false }, { x: 20, y: 30, hin: null, hout: null, smooth: false }] }] };
      doc.layers[0].items.push(ln); render();
      S.sel.clear(); S.sel.set('l', new Set()); setRevolve(360);
      return ok1 && v2 > 0 && near(v2, v / 2, v * 0.02) && ok3 && isWall(F('l')) && visibleSolids().length === 3;
    }],
    ['面の厚み：線を引き上げた面に厚み 2mm → 閉じた立体（体積 600）。線の回転体に厚み → 筒（体積が合う）', () => {
      const vol = (tris) => tris.reduce((v, [a, b, c]) => v + (a[0] * (b[1] * c[2] - b[2] * c[1]) - a[1] * (b[0] * c[2] - b[2] * c[0]) + a[2] * (b[0] * c[1] - b[1] * c[0])) / 6, 0);
      const nd = (x, y) => ({ x, y, hin: null, hout: null, smooth: false });
      useDoc([{ ...sq('w', 0, 0), subs: [{ closed: false, nodes: [nd(0, 0), nd(30, 0)] }], x3d: { z0: 0, h: 10 } },
        { ...sq('r', 0, 0), subs: [{ closed: false, nodes: [nd(110, 0), nd(110, 30)] }], rev: { mode: 'abs', a: P(100, 0), b: P(100, 1), ang: 360 } }]);
      F('w').thick = { t: 2, side: 1 }; F('r').thick = { t: 2, side: 1 };
      const vw = vol(solidTriangles(F('w'))), vr = vol(solidTriangles(F('r'))), exp = Math.PI * (100 - 64) * 30;
      return !isWall(F('w')) && !isWall(F('r')) && isSurface(F('w')) && near(vw, 600, 1e-6) && vr > 0 && near(vr, exp, exp * 0.01);
    }],
    ['AI とやりとり：渡して、そのまま受け取ると形も 3D も変わらない（図面レイヤーも残る）', () => {
      useDoc([sq('box', 0, 0, 20, 20, { x3d: { z0: 0, h: 10 } }), sq('r', 50, 0, 10, 30, { rev: { mode: 'left', ang: 270 } }), { id: 'g', type: 'group', name: 'まとめ', hidden: false, locked: false, children: [sq('a', 100, 0), sq('b', 130, 0)] }]);
      setHingeDeg(F('a'), F('b'), 90); render();
      doc.layers.push({ id: 'D', name: '図面', color: '#e0559a', visible: true, locked: false, drawing: true, items: [], dims: [], keep: 'yes' });
      const before = JSON.stringify(doc.layers[0].items.map((n) => leaves([n])).flat().map((it) => [it.id, Geo.itemD(it), it.x3d, it.rev, it.fold, it.plane]));
      const text = aiExportText();
      const r = aiImportText(text);
      const after = JSON.stringify(doc.layers[0].items.map((n) => leaves([n])).flat().map((it) => [it.id, Geo.itemD(it), it.x3d, it.rev, it.fold, it.plane]));
      return r.ok && r.counts.added === 0 && r.counts.removed === 0 && before === after && isGroup(F('g')) && F('g').name === 'まとめ' && doc.layers.some((L) => L.drawing && L.keep === 'yes') && text.includes('## 依頼');
    }],
    ['AI とやりとり：AI の返事（説明つき）から、高さの変更・新しいパス・消したパスを読む。壊れた返事は図面を変えない', () => {
      useDoc([sq('box', 0, 0, 20, 20, { x3d: { z0: 0, h: 10 } }), sq('old', 50, 0)]);
      const data = aiExportDoc();
      data.layers[0].items = data.layers[0].items.filter((o) => o.id !== 'old');
      data.layers[0].items[0].x3d.h = 25;
      data.layers[0].items.push({ id: 'ai1', d: 'M100 0 L120 0 L120 20 L100 20 Z', fill: '#ff0000', stroke: null, sw: 0.35, x3d: { z0: 0, h: 5 } });
      const reply = '高さを 25 にして、赤い箱を足しました。\n```json\n' + JSON.stringify(data) + '\n```\nほかに何かあれば言ってください。';
      const r = aiImportText(reply);
      const ok1 = r.ok && r.counts.added === 1 && r.counts.removed === 1 && F('box').x3d.h === 25 && F('ai1').fill === '#ff0000' && F('ai1').subs[0].closed && F('ai1').subs[0].nodes.length === 4 && !findItem('old');
      const snap = JSON.stringify(doc);
      const bad = aiImportText('```json\n{"format":"icad-ai","v":1,"layers":[{"items":[{"id":"x","d":"Q"}]}]}\n```');
      const none = aiImportText('すみません、できませんでした');
      return ok1 && !bad.ok && /d を読めません/.test(bad.error) && !none.ok && JSON.stringify(doc) === snap;
    }],
    ['AI とやりとり：差分（patch）で足す・直す・消す。id の重なり・ない相手は断る。折り線の相手と板を確かめる', () => {
      useDoc([sq('box', 0, 0, 20, 20, { x3d: { z0: 0, h: 10 } }), sq('old', 50, 0), sq('keep', 100, 0)]);
      const P1 = (ops) => '```json\n' + JSON.stringify({ format: 'icad-ai', v: 1, mode: 'patch', ops }) + '\n```';
      const r = aiImportText(P1([
        { op: 'update', id: 'box', set: { x3d: { z0: 0, h: 40 }, fill: '#00ff00' } },
        { op: 'add', item: { id: 'n1', d: 'M0 50 L10 50 L10 60 Z', fill: null, stroke: '#000000', sw: 0.35, plane: { o: [0, 0, 0], u: [2, 0, 0], v: [0, 1, 0] } } },
        { op: 'delete', id: 'old' },
      ]));
      const ok1 = r.ok && r.patch && F('box').x3d.h === 40 && F('box').fill === '#00ff00' && F('box').subs[0].nodes.length === 4 && findItem('n1') && !F('n1').plane
        && r.warnings.some((w) => /plane/.test(w)) && !findItem('old') && findItem('keep') && r.counts.changed === 1 && r.counts.kept === 1 && r.counts.added === 1 && r.counts.removed === 1;
      const snap = JSON.stringify(doc);
      const dupAdd = aiImportText(P1([{ op: 'add', item: { id: 'keep', d: 'M0 0 L1 1' } }]));
      const noId = aiImportText(P1([{ op: 'update', id: 'nothing', set: { fill: null } }]));
      const dupFull = aiImportText(JSON.stringify({ format: 'icad-ai', v: 1, layers: [{ id: 'L', items: [{ id: 'a', d: 'M0 0 L1 1' }, { id: 'a', d: 'M2 2 L3 3' }] }] }));
      const ok2 = !dupAdd.ok && /もうあります/.test(dupAdd.error) && !noId.ok && !dupFull.ok && /2 つあります/.test(dupFull.error) && JSON.stringify(doc) === snap;
      // 折り線：片側だけ書いた角度は両側に、ない相手は外す
      const f = aiImportText(P1([
        { op: 'add', item: { id: 'p', d: 'M200 0 L230 0 L230 30 L200 30 Z', fold: { h: { q: 90, ghost: 45 } } } },
        { op: 'add', item: { id: 'q', d: 'M200 -30 L230 -30 L230 0 L200 0 Z' } },
      ]));
      return ok1 && ok2 && f.ok && F('q').fold && F('q').fold.h.p === 90 && !('ghost' in F('p').fold.h) && f.warnings.some((w) => /ghost/.test(w));
    }],
    ['AI チャット：get_drawing は図面と選んでいるもの、get_selection は選んだものだけ、select_items で選ぶ（ない id は知らせる）。聞いてから直す直しの決まり', () => {
      useDoc([sq('a', 0, 0), sq('b', 50, 0)]);
      const r1 = aicToolSelect({ ids: ['b', 'zz'] });
      const g = aicToolGetDrawing();
      const ok1 = r1.ok && /1 個/.test(r1.text) && /zz/.test(r1.text) && g.format === 'icad-ai' && g.selected.length === 1 && g.selected[0] === 'b' && g.layers[0].items.length === 2;
      const r2 = aicToolSelect({ ids: [] });
      const ok2 = r2.ok && S.sel.size === 0 && AIC_SYSTEM.includes('## 座標') && AIC_SYSTEM.includes('"mode": "patch"') && AI_GUIDE.includes('## 依頼');
      // get_selection は選んだものだけ
      aicToolSelect({ ids: ['a'] });
      const gs = aicToolGetSelection();
      const ok3 = gs.layers.length === 1 && gs.layers[0].items.length === 1 && gs.layers[0].items[0].id === 'a';
      // 聞いてから直すか：足すだけ・少し変えるは聞かない。消す・作り直し・たくさん変える・声で変えるは聞く
      const R = (o) => ({ patch: true, lostDims: 0, ...o, counts: { added: 0, changed: 0, removed: 0, ...o.counts } });
      const ok4 = !aicNeedsAsk(R({ counts: { added: 3 } })) && !aicNeedsAsk(R({ counts: { changed: 1 } })) && aicNeedsAsk(R({ counts: { removed: 1 } }))
        && aicNeedsAsk(R({ patch: false })) && aicNeedsAsk(R({ counts: { changed: 6 } })) && aicNeedsAsk(R({ counts: { changed: 1 } }), true) && !aicNeedsAsk(R({ counts: { added: 1 } }), true);
      return ok1 && ok2 && ok3 && ok4;
    }],
    ['写真：正面図に置くと奥の壁に立つ。形にも折りたたみにも AI にも入らない。保存すると写真のデータが付く', () => {
      useDoc([sq('a', 0, 0)]);
      const cv = document.createElement('canvas'); cv.width = 4; cv.height = 2;
      imgRegister('tpic', cv.toDataURL('image/png'), 4, 2);
      const L = templateLayer('viewFront'), im = makeImageItem('tpic', 'viewFront', 4, 2);
      L.items.push(im); normalizeDoc(); render();
      const c = imgCorners(im).map((n) => toWorld(planeOf(im), n));
      const ok1 = imgView(im) === 'viewFront' && doc.layers[0] === L && near(c[0].z, 105) && near(c[2].z, 0) && near(c[1].x, 210) && near(c[0].y, 0);
      const ok2 = !solidOf(im) && !isFoldFace(im) && !visibleSolids().includes(im);
      const ex = aiExportDoc();
      const ok3 = !JSON.stringify(ex).includes(im.id) && ex.layers.every((x) => x.id !== L.id);
      // AI が全体を作り直しても、写真の下絵レイヤーは残る
      const r = aiImportText(JSON.stringify({ format: 'icad-ai', v: 1, layers: [{ id: 'L', items: [] }] }));
      const ok4 = r.ok && findItem(im.id) && doc.layers[0].template === 'viewFront' && !findItem('a');
      const saved = JSON.parse(serializeIcad());
      const ok5 = saved.assets && saved.assets.tpic && /^data:image\/png/.test(saved.assets.tpic.src);
      // 平面図に置いた写真は SVG の image で出る
      const L2 = templateLayer('plan'), im2 = makeImageItem('tpic', 'plan', 4, 2);
      L2.items.push(im2); render();
      const ok6 = !!art.querySelector('image') && imgView(im2) === 'plan';
      return ok1 && ok2 && ok3 && ok4 && ok5 && ok6;
    }],
    ['写真：2 点で大きさ合わせ（1 点目を中心に縦横そのまま、合わせたらロック）。四隅は平行四辺形のまま', () => {
      useDoc([]);
      imgRegister('tpic2', 'data:image/png;base64,iVBORw0KGgo=', 100, 50);
      const L = templateLayer('plan'), im = makeImageItem('tpic2', 'plan', 100, 50);
      L.items.push(im); render();
      S.sel.clear(); selItem(im, true);
      const [n0] = imgCorners(im), x0 = n0.x, y0 = n0.y, w0 = imgCorners(im)[1].x - x0;
      startImgCalib();
      imgCalibClick(P(x0, y0)); imgCalibClick(P(x0 + 10, y0));
      $('dlg_len').value = '30'; dlgClose('ok');
      const ns = imgCorners(findItem(im.id).item);
      const ok1 = !S.calib && near(ns[0].x, x0) && near(ns[1].x - ns[0].x, w0 * 3) && near(ns[3].y - ns[0].y, w0 * 1.5) && findItem(im.id).layer.locked;
      // 四隅を 1 つだけ動かしても、平行四辺形に戻る（方向線も付かない）
      const it2 = findItem(im.id).item, n2 = it2.subs[0].nodes[2], want = P(n2.x, n2.y);
      n2.x += 20; n2.hout = P(n2.x + 5, n2.y); it2.subs[0].nodes.push({ x: 0, y: 0, hin: null, hout: null, smooth: false });
      commit();
      const m = findItem(im.id).item.subs[0].nodes;
      return ok1 && m.length === 4 && near(m[2].x, want.x) && near(m[2].y, want.y) && !m[2].hout;
    }],
    ['正面図・側面図：Alt＋ドラッグでコピーを動かし、Ctrl+D で同じだけ（高さも）くり返す', () => {
      useDoc([sq('b', 0, 0, 20, 20, { x3d: { z0: 0, h: 10 } })]);
      if (!V3.ok || !(vScale('viewFront') > 0)) return true;   // 3D が使えないときは飛ばす
      S.sel.clear(); selItem(F('b'), true); render();
      const sc = vScale('viewFront'), d = startViewXf('viewFront', 'move', null, P(100, 100));
      moveViewXf(d, P(100 + 30 * sc, 100 - 40 * sc), { altKey: true, shiftKey: false });
      endViewXf(d);
      const ls = allItems(), c1 = ls.find((it) => it.id !== 'b');
      const ok1 = ls.length === 2 && near(F('b').subs[0].nodes[0].x, 0) && F('b').x3d.z0 === 0 && c1 && near(c1.subs[0].nodes[0].x, 30) && near(c1.x3d.z0, 40, 0.6) && S.sel.has(c1.id);
      transformAgain();
      const c2 = allItems().find((it) => it.id !== 'b' && it.id !== c1.id);
      return ok1 && allItems().length === 3 && c2 && near(c2.subs[0].nodes[0].x, 60) && near(c2.x3d.z0, c1.x3d.z0 * 2, 1e-6) && near(c1.subs[0].nodes[0].x, 30);
    }],
    ['正面図：折った箱を Alt＋ドラッグでコピー。元の箱は動かず、コピーは別の箱になる（Ctrl+D でもう 1 つ）', () => {
      useDoc([sq('bottom', 90, 120), sq('back', 90, 90), sq('front', 90, 150)]);
      if (!V3.ok || !(vScale('viewFront') > 0)) return true;
      setHingeDeg(F('bottom'), F('back'), 90); setHingeDeg(F('bottom'), F('front'), 90); render();
      const w0 = W('back', P(90, 90));
      S.sel.clear(); selItem(F('back'), true); render();
      const sc = vScale('viewFront'), d = startViewXf('viewFront', 'move', null, P(100, 100));
      moveViewXf(d, P(100 + 60 * sc, 100), { altKey: true, shiftKey: false });
      endViewXf(d);
      const w1 = W('back', P(90, 90));
      const moved = allItems().filter((it) => !['bottom', 'back', 'front'].includes(it.id)).map((it) => toWorld(planeOf(it), it.subs[0].nodes[0]));
      const ok1 = near(w1.x, w0.x) && near(w1.z, w0.z) && moved.length === 3 && moved.some((m) => near(m.x, w0.x + 60) && near(m.y, w0.y) && near(m.z, w0.z));
      const ok2 = foldTrees().filter((t) => t.comp.length > 1).length === 2;
      transformAgain();
      return ok1 && ok2 && allItems().length === 9 && foldTrees().filter((t) => t.comp.length > 1).length === 3;
    }],
    ['正面図：傾けた立体も伸び縮み。90° なら横だけ、30° なら縦横同じ比率（形がゆがまない）', () => {
      useDoc([sq('b', 50, 50, 40, 20, { x3d: { z0: 0, h: 10 } })]);
      if (!V3.ok || !(vScale('viewFront') > 0)) return true;
      const sel = () => { S.sel.clear(); selItem(F('b'), true); render(); };
      const box = () => { const r = worldRange([F('b')]); return [r.x1 - r.x0, r.y1 - r.y0, r.z1 - r.z0]; };
      sel();
      let sr = selRange(); rotateItems3d([F('b')], 'viewFront', [sr.bb.x + sr.bb.w / 2, sr.bb.y + sr.bb.h / 2, (sr.zMin + sr.zMax) / 2], Math.PI / 2); render(); sel();
      const b0 = box();   // 幅 10（高さだったもの）・奥行き 20・高さ 40
      let sc = vScale('viewFront'), d = startViewXf('viewFront', 'scale', 'e', P(100, 100));
      const ok0 = d && d.kind === 'scale3d' && viewBox('viewFront').handles;
      moveViewXf(d, P(100 + b0[0] * sc, 100), { altKey: false, shiftKey: false }); endViewXf(d);
      const b1 = box();
      const ok1 = near(b1[0], b0[0] * 2, 1e-3) && near(b1[1], b0[1], 1e-3) && near(b1[2], b0[2], 1e-3) && F('b').x3d && near(F('b').x3d.h, 20, 1e-3);
      // 30° 傾けて横だけ引く → 縦横同じ比率
      useDoc([sq('b', 50, 50, 40, 20, { x3d: { z0: 0, h: 10 } })]); sel();
      sr = selRange(); rotateItems3d([F('b')], 'viewFront', [sr.bb.x + sr.bb.w / 2, sr.bb.y + sr.bb.h / 2, (sr.zMin + sr.zMax) / 2], Math.PI / 6); render(); sel();
      const c0 = box(), h0 = F('b').x3d.h, w0 = Geo.bbox([F('b')]).w;
      sc = vScale('viewFront'); d = startViewXf('viewFront', 'scale', 'e', P(100, 100));
      moveViewXf(d, P(100 + c0[0] * 0.5 * sc, 100), { altKey: false, shiftKey: false }); endViewXf(d);
      const k = 1.5, c1 = box();
      const ok2 = near(F('b').x3d.h, h0 * k, 1e-3) && near(Geo.bbox([F('b')]).w, w0 * k, 1e-3) && near(c1[0], c0[0] * k, 1e-3) && near(c1[2], c0[2] * k, 1e-3) && near(c1[1], c0[1], 1e-3);
      return ok0 && ok1 && ok2;
    }],
    ['レイヤーパネル：開くと中のオブジェクトが階層で並ぶ。クリックで選ぶ、目と鍵で隠す・ロック', () => {
      useDoc([sq('a', 0, 0, 10, 10, { x3d: { z0: 0, h: 5 } }), { id: 'g', type: 'group', hidden: false, locked: false, children: [sq('b', 20, 0), sq('c', 40, 0)] }]);
      S.layerOpen = new Set(['L']); LAYERS_SIG = ''; renderLayers();
      const rows = () => [...$('layerList').querySelectorAll('li.obj')];
      const ok1 = rows().length === 2 && rows()[0].dataset.node === 'g' && /グループ/.test(rows()[0].textContent) && /押し出し/.test(rows()[1].textContent);
      S.layerOpen.add('g'); LAYERS_SIG = ''; renderLayers();
      const ok2 = rows().length === 4 && rows()[1].dataset.node === 'c';
      // 名前をクリック → 選ぶ。グループの行 → グループの中が全部選ばれる
      rows().find((r) => r.dataset.node === 'g').querySelector('.nm').click();
      const ok3 = S.sel.has('b') && S.sel.has('c') && !S.sel.has('a');
      rows().find((r) => r.dataset.node === 'a').querySelector('.nm').dispatchEvent(new MouseEvent('click', { bubbles: true, shiftKey: true, detail: 1 }));
      const ok4 = S.sel.has('a') && S.sel.has('b');
      // 目のボタン → 隠す（選べなくなる）、鍵 → ロック
      rows().find((r) => r.dataset.node === 'b').querySelector('.eye').click();
      rows().find((r) => r.dataset.node === 'c').querySelector('.lock').click();
      const ok5 = F('b').hidden && F('c').locked && !S.sel.has('b') && !S.sel.has('c');
      S.layerOpen = new Set(); LAYERS_SIG = '';
      return ok1 && ok2 && ok3 && ok4 && ok5;
    }],
    ['平面図：立てた板を上から見た形で選び、水平に動かす・縦の軸で回す・伸ばす（ゆがむときは同じ比率）・矢印キー', () => {
      useDoc([sq('b', 50, 50, 40, 20, { x3d: { z0: 0, h: 10 } })]);
      const box = () => { const r = worldRange([F('b')]); return [r.x1 - r.x0, r.y1 - r.y0, r.z1 - r.z0, r.x0, r.y0]; };
      const ortho = () => { const pl = planeOf(F('b')); return near(v3len(pl.u), 1) && near(v3len(pl.v), 1) && near(v3dot(pl.u, pl.v), 0); };
      const stand = (ang) => { const r = worldRange([F('b')]); rotateItemsAxis([F('b')], [(r.x0 + r.x1) / 2, (r.y0 + r.y1) / 2, (r.z0 + r.z1) / 2], [0, 1, 0], ang); render(); };
      const ev = { shiftKey: false, altKey: false };
      const drag = (kind, from, to, handle) => { S.sel.clear(); selItem(F('b'), true); render(); startPlan3d(kind, from, ev, handle); Tools.plan3d.move(ev, to); Tools.plan3d.up(); S.drag = null; };
      stand(Math.PI / 2);   // 立てる：幅 10・奥行き 20・高さ 40
      const b0 = box(), mid = P(b0[3] + b0[0] * 0.3, b0[4] + b0[1] * 0.6);   // 外形の中（線の上でないところ）
      S.sel.clear(); render();
      const hit = hitTilted(mid);
      const ok1 = !onTop(F('b')) && hit && hit.it.id === 'b';
      // クリックで選んで、水平に動かす
      plan3dDown(ev, mid, toScr(mid));
      const ok2 = S.sel.has('b') && S.drag && S.drag.type === 'plan3d';
      Tools.plan3d.move(ev, P(mid.x + 30, mid.y + 5)); Tools.plan3d.up(); S.drag = null;
      const b1 = box();
      const ok3 = near(b1[3], b0[3] + 30) && near(b1[4], b0[4] + 5) && near(b1[2], b0[2]);
      // 縦の軸で 90° 回す → 幅と奥行きが入れかわる、高さはそのまま
      const c = P(b1[3] + b1[0] / 2, b1[4] + b1[1] / 2);
      drag('rotate', P(c.x + 50, c.y), P(c.x, c.y + 50), 'ne');
      const b2 = box();
      const ok4 = near(b2[0], b1[1]) && near(b2[1], b1[0]) && near(b2[2], b1[2]) && ortho();
      // 取っ手 e で横に 2 倍（90° ずつなので、横だけ伸びる）
      drag('scale', P(b2[3] + b2[0], c.y), P(b2[3] + 2 * b2[0], c.y), 'e');
      const b3 = box();
      const ok5 = near(b3[0], b2[0] * 2) && near(b3[1], b2[1]) && near(b3[2], b2[2]) && ortho();
      // 矢印キー
      S.sel.clear(); selItem(F('b'), true); nudge(0, 7, false);
      const ok6 = near(box()[4], b3[4] + 7);
      // 30° に傾けたものを横だけ伸ばす → 同じ比率（3 軸とも）で、ゆがまない
      useDoc([sq('b', 50, 50, 40, 20, { x3d: { z0: 0, h: 10 } })]); stand(Math.PI / 6);
      const t0 = box(), h0 = F('b').x3d.h;
      drag('scale', P(t0[3] + t0[0], t0[4]), P(t0[3] + t0[0] * 1.5, t0[4]), 'e');
      const ok7 = ortho() && near(F('b').x3d.h, h0 * 1.5, 1e-6) && near(box()[2], t0[2] * 1.5, 1e-6);
      return ok1 && ok2 && ok3 && ok4 && ok5 && ok6 && ok7;
    }],
    ['正面図で回す：見ている向きの軸のまわり（そのままなら奥行きの軸、上から見ていれば縦の軸）', () => {
      useDoc([sq('b', 50, 50, 40, 20, { x3d: { z0: 0, h: 10 } })]);
      if (!V3.ok || !(vScale('viewFront') > 0)) return true;
      const box = () => { const r = worldRange([F('b')]); return [r.x1 - r.x0, r.y1 - r.y0, r.z1 - r.z0]; };
      const spin = (deg) => {
        S.sel.clear(); selItem(F('b'), true); render();
        const d = startViewRotate('viewFront', 'ne', P(0, 0)); d.s = P(d.sc.x + 100, d.sc.y);
        const a = (deg * Math.PI) / 180;
        moveViewXf(d, P(d.sc.x + 100 * Math.cos(a), d.sc.y - 100 * Math.sin(a)), { shiftKey: false, altKey: false }); endViewXf(d);
      };
      const b0 = box();
      spin(90);   // そのまま（前から）：奥行きの軸 → 幅と高さが入れかわる
      const b1 = box(), u1 = planeOf(F('b')).u;
      const ok1 = near(b1[0], b0[2]) && near(b1[2], b0[0]) && near(b1[1], b0[1]) && near(u1[2], 1);   // 反時計回り：右（x）が上（z）へ
      V3.rot.viewFront = { yaw: 0, pitch: 90 }; render();   // 上から見る
      spin(90);
      const b2 = box();
      const ok2 = near(b2[0], b1[1]) && near(b2[1], b1[0]) && near(b2[2], b1[2]);
      V3.rot.viewFront = { yaw: 0, pitch: 0 }; render();
      return ok1 && ok2;
    }],
    ['平面図：斜めに寝かせた板のアンカーを、上から見た動きのとおりに直す（立った板は直さない）', () => {
      useDoc([sq('b', 50, 50, 40, 20)]);
      rotateItemsAxis([F('b')], [70, 60, 0], [1, 0, 0], Math.PI / 6); render();   // 30° 寝かせる
      const it = F('b'), ok0 = tiltNodesOK(it);
      setTool('direct');
      S.sel.clear(); selItem(it, true); render();
      const n0 = it.subs[0].nodes[0], w0 = tiltProj(it, n0), s0 = toScr(w0);
      const ev = { shiftKey: false, altKey: false, button: 0 };
      const got = plan3dDown(ev, w0, s0);
      const ok1 = got && S.drag && S.drag.kind === 'nodes' && S.sel.get('b').size === 1;
      Tools.plan3d.move(ev, P(w0.x + 10, w0.y + 5)); Tools.plan3d.up(); S.drag = null;
      const it2 = F('b'), w1 = tiltProj(it2, it2.subs[0].nodes[0]), w2 = tiltProj(it2, it2.subs[0].nodes[1]);
      const ok2 = near(w1.x, w0.x + 10) && near(w1.y, w0.y + 5) && !onTop(it2);
      const ok3 = near(w2.x, tiltProj(it, P(90, 50)).x);   // ほかのアンカーは動かない
      // 立てた板（90°）は直さない
      rotateItemsAxis([it2], [70, 60, 0], [1, 0, 0], Math.PI / 3); render();
      const ok4 = !tiltNodesOK(F('b'));
      setTool('select');
      return ok0 && ok1 && ok2 && ok3 && ok4;
    }],
    ['平面図：選んでいない寝かせた板のアンカーも、ダイレクト選択ツールで 1 つだけつかめる・囲んで選べる', () => {
      useDoc([sq('b', 50, 50, 40, 20)]);
      rotateItemsAxis([F('b')], [70, 60, 0], [1, 0, 0], Math.PI / 4); render();   // 45° 寝かせる
      setTool('direct');
      S.sel.clear(); render();
      const it = F('b'), w0 = tiltProj(it, it.subs[0].nodes[2]), s0 = toScr(w0);
      const ev = { shiftKey: false, altKey: false, button: 0 };
      const got = plan3dDown(ev, w0, s0);
      const ok1 = got && S.drag && S.drag.kind === 'nodes' && S.sel.get('b').size === 1 && S.sel.get('b').has(key(0, 2));
      Tools.plan3d.move(ev, P(w0.x + 8, w0.y)); Tools.plan3d.up(); S.drag = null;
      const it2 = F('b'), w1 = tiltProj(it2, it2.subs[0].nodes[2]), w3 = tiltProj(it2, it2.subs[0].nodes[0]);
      const ok2 = near(w1.x, w0.x + 8) && near(w1.y, w0.y) && near(w3.x, tiltProj(it, it.subs[0].nodes[0]).x);
      // 囲んで選ぶ：上から見た位置で、アンカー 0 と 1 だけを囲む
      S.sel.clear();
      const a0 = tiltProj(it2, it2.subs[0].nodes[0]), a1 = tiltProj(it2, it2.subs[0].nodes[1]);
      S.drag = { type: 'marquee', mode: 'nodes' };
      S.marquee = { a: P(Math.min(a0.x, a1.x) - 1, Math.min(a0.y, a1.y) - 1), b: P(Math.max(a0.x, a1.x) + 1, Math.max(a0.y, a1.y) + 1) };
      endMarquee(); S.drag = null; S.marquee = null;
      const set = S.sel.get('b');
      const ok3 = !!set && set.size === 2 && set.has(key(0, 0)) && set.has(key(0, 1));
      setTool('select');
      return ok1 && ok2 && ok3;
    }],
    ['上の面を独立：見た目は同じ → 上の角を寄せると先細り（体積が四角すい台の式どおり）・取り消しで戻る', () => {
      useDoc([sq('box', 0, 0, 100, 100, { x3d: { z0: 0, h: 100 } })]);
      const vol = (tris) => tris.reduce((a, [p, q, r]) => a + v3dot(p, v3cross(q, r)) / 6, 0);
      const it = F('box'), v0 = vol(solidTriangles(it));
      ensureTop(it); render(); commit();
      const ok1 = near(vol(solidTriangles(F('box'))), v0, 1e-3) && near(v0, 1e6, 1e-3);
      // 上の 4 つの角を 25mm ずつ内側へ（上の面 50×50）
      S.sel.clear(); selItem(F('box'), true); S.topSel = new Map([['box', new Set([0, 1, 2, 3].map((i) => key(0, i)))]]);
      const moves = [[25, 25], [-25, 25], [-25, -25], [25, -25]];
      moves.forEach(([dx, dy], i) => { S.topSel = new Map([['box', new Set([key(0, i)])]]); const d = startTopDrag(); applyTopDrag(d, [dx, dy, 0]); });
      commit();
      const exp = (100 / 3) * (10000 + 2500 + Math.sqrt(10000 * 2500));
      const ok2 = near(vol(solidTriangles(F('box'))), exp, 1e-2);
      const r = worldRange([F('box')]);
      const ok3 = near(r.x0, 0) && near(r.x1, 100) && near(r.z1, 100);
      undo();
      const ok4 = near(vol(solidTriangles(F('box'))), 1e6, 1e-3);
      S.topSel.clear();
      return ok1 && ok2 && ok3 && ok4;
    }],
    ['上の面：丸ごと動かす・押し出しの高さを変える・辺に点を足すと、上の面もついてくる。数が合わなくなったら知らせて戻す', () => {
      useDoc([sq('box', 0, 0, 100, 100, { x3d: { z0: 0, h: 100 } })]);
      const it = F('box'); ensureTop(it);
      S.topSel = new Map([['box', new Set([key(0, 2)])]]);
      selItem(it, true); applyTopDrag(startTopDrag(), [0, 0, 30]); commit();   // 角を 1 つ持ち上げる（斜めの屋根）
      // 移動（mapItem）
      mapItem(F('box'), (q) => P(q.x + 50, q.y)); commit();
      const t1 = F('box').x3d.top[0];
      const ok1 = near(t1[0].x, 50) && near(t1[2].x, 150) && near(t1[2].z, 130);
      // 高さ 100 → 120：上の面全部が 20 上がる（持ち上げた角は 150）
      S.sel.clear(); selItem(F('box'), true); setExtrude(120);
      const t2 = F('box').x3d.top[0];
      const ok2 = near(t2[0].z, 120) && near(t2[2].z, 150) && near(worldRange([F('box')]).z1, 150);
      // 上の辺の真ん中に点（下の辺も同じ所で分ける）→ 持ち上げると家の屋根
      insertNode(F('box'), 0, 0, 0.5); commit();
      const b3 = F('box'), ok3 = b3.subs[0].nodes.length === 5 && b3.x3d.top[0].length === 5 && near(b3.x3d.top[0][1].x, 100) && near(b3.x3d.top[0][1].z, 120);
      // 数が合わなくなった（ほかの操作で下の面だけ点が増えた）：上の面は元に戻る
      F('box').subs[0].nodes.push({ x: 40, y: 120, hin: null, hout: null, smooth: false }); commit();
      const ok4 = !F('box').x3d.top && near(F('box').x3d.h, 120);
      S.topSel.clear();
      return ok1 && ok2 && ok3 && ok4;
    }],
    ['上の面：寝かせた板でも、世界の向きの動きで上の面が動く。パスファインダーは断る（上の面は消えない）', () => {
      useDoc([sq('b', 0, 0, 40, 20, { x3d: { z0: 0, h: 10 } }), sq('c', 10, 0, 40, 20)]);
      rotateItemsAxis([F('b')], [20, 10, 0], [1, 0, 0], Math.PI / 2); render();   // 立てる
      const it = F('b'); ensureTop(it);
      S.sel.clear(); selItem(it, true); S.topSel = new Map([['b', new Set([key(0, 0)])]]);
      const n0 = topWorld(it, it.x3d.top[0][0]);
      applyTopDrag(startTopDrag(), [0, 0, 7]); commit();
      const n1 = topWorld(F('b'), F('b').x3d.top[0][0]);
      const ok1 = near(n1.x, n0.x) && near(n1.y, n0.y) && near(n1.z, n0.z + 7);
      S.sel.clear(); selItem(F('b'), true); selItem(F('c'), true);
      pathfinder('unite');
      const ok2 = !!F('b') && !!F('b').x3d.top && !!F('c');
      S.topSel.clear();
      return ok1 && ok2;
    }],
    ['下の面のアンカー（四角）：板に沿った向きだけ動き、上の面はそのまま。図をダブルクリックで元の見え方', () => {
      useDoc([sq('box', 0, 0, 100, 100, { x3d: { z0: 0, h: 50 } })]);
      S.sel.clear(); selItem(F('box'), true); S.topSel = new Map([['box', new Set(['b' + key(0, 1)])]]);
      applyTopDrag(startTopDrag(), [10, 0, 30]); commit();   // 上下の動き（30）は板から離れるので無視
      const it = F('box'), n = it.subs[0].nodes[1], t = it.x3d.top[0][1];
      const ok1 = near(n.x, 110) && near(n.y, 0) && near(t.x, 100) && near(t.z, 50) && near(it.x3d.z0, 0);
      V3.kv.viewFront = 3; V3.pan.viewFront = P(40, 10); V3.rot.viewFront = { yaw: 30, pitch: 20 };
      const ch = isViewChanged('viewFront');
      resetView3d('viewFront');
      const ok2 = ch && !isViewChanged('viewFront') && V3.kv.viewFront === 1;
      S.topSel.clear();
      return ok1 && ok2;
    }],
    ['正面図で立てた立体：平面図で下の面の角（四角）も上から見た動きのとおりに動く（アンカーが板から浮く）・体積が変わる', () => {
      useDoc([sq('box', 0, 0, 100, 50, { x3d: { z0: 0, h: 20 } })]);
      rotateItemsAxis([F('box')], [50, 25, 0], [1, 0, 0], Math.PI / 2); render();   // 立てる
      const vol = (tris) => tris.reduce((a, [p, q, r]) => a + v3dot(p, v3cross(q, r)) / 6, 0);
      const it = F('box'), v0 = vol(solidTriangles(it));
      S.sel.clear(); selItem(it, true);
      // 平面図に出るアンカー：上も下も
      const hits = planTopHits(), ok0 = hits.some((h) => h.b) && hits.some((h) => !h.b);
      const n = it.subs[0].nodes[1], w0 = solidPoint(it, P(n.x, n.y), it.x3d.z0);
      S.topSel = new Map([['box', new Set(['b' + key(0, 1)])]]);
      applyTopDrag(startTopDrag(), [10, 5, 0]); commit();
      const it2 = F('box'), n2 = it2.subs[0].nodes[1], w1 = solidPoint(it2, P(n2.x, n2.y), it2.x3d.z0 + (n2.z || 0));
      const ok1 = near(w1.x, w0.x + 10) && near(w1.y, w0.y + 5) && near(w1.z, w0.z) && !!it2.x3d.top;
      const ok2 = Math.abs(vol(solidTriangles(it2)) - v0) > 1;
      resetTop();
      const ok3 = !F('box').x3d.top && F('box').subs[0].nodes.every((q) => !q.z);
      S.topSel.clear();
      return v0 > 0 && ok0 && ok1 && ok2 && ok3;
    }],
    ['平面図：立てた立体・上の面を動かした立体は、上から見た形を塗りの色で描く（点線はアウトラインのときだけ）', () => {
      useDoc([sq('box', 0, 0, 100, 50, { fill: '#ff0000', x3d: { z0: 0, h: 20 } }), sq('flat', 0, 100, 40, 40, { x3d: { z0: 0, h: 10 } })]);
      rotateItemsAxis([F('box')], [50, 25, 0], [1, 0, 0], Math.PI / 2);
      ensureTop(F('flat')); F('flat').x3d.top[0][1] = { ...F('flat').x3d.top[0][1], x: 20 };
      const h1 = pathEl(F('box')), h2 = pathEl(F('flat'));
      const ok1 = /fill="#ff0000"|fill="#e[0-9a-f]0000"|fill="#[c-f][0-9a-f]0000"/.test(h1) && !/stroke-dasharray/.test(h1) && /data-id="flat"/.test(h2) && !/stroke-dasharray/.test(h2);
      S.outline = true; const h3 = pathEl(F('box')), h4 = pathEl(F('flat')); S.outline = false;
      return ok1 && /stroke-dasharray/.test(h3) && /stroke-dasharray/.test(h4);
    }],
    ['ズームツールで囲む：囲んだ所の真ん中が画面の真ん中に来て、囲んだ大きさが画面いっぱい', () => {
      const v0 = { ...view }, r = stage.getBoundingClientRect();
      const box = { x: 100, y: 80, w: 60, h: 40 }, c = toDoc(P(box.x + box.w / 2, box.y + box.h / 2));
      zoomToScreenRect(box.x, box.y, box.w, box.h);
      const q = toScr(c), cc = stageCenter(), k = view.z / v0.z;
      const ok = near(q.x, cc.x, 0.01) && near(q.y, cc.y, 0.01) && near(k, Math.min(r.width / box.w, r.height / box.h), 1e-6);
      Object.assign(view, v0); renderView();
      return ok;
    }],
    ['オブジェクト → アンカーポイントの追加：辺の真ん中に足す（形は同じ・上の面にも）', () => {
      useDoc([sq('a', 0, 0, 100, 50), sq('b', 0, 100, 40, 40, { x3d: { z0: 0, h: 10 } })]);
      ensureTop(F('b')); commit();
      S.sel.clear(); selItem(F('a'), true); selItem(F('b'), true);
      addAnchorsToSelection();
      const a = F('a'), b = F('b'), n = a.subs[0].nodes;
      return n.length === 8 && near(n[1].x, 50) && near(n[1].y, 0) && near(n[3].x, 100) && near(n[3].y, 25) && b.subs[0].nodes.length === 8 && b.x3d.top[0].length === 8 && near(b.x3d.top[0][1].z, 10);
    }],
    ['ダイレクト選択で面をクリック：その面のアンカーだけ（側面は上下 2 つずつ、上の面は上の 4 つ）。面を動かすと、その面だけ動く', () => {
      useDoc([sq('box', 0, 0, 100, 100, { x3d: { z0: 0, h: 50 } })]);
      const it = F('box');
      const side = faceAnchorKeys(it, [50, 0, 25]), top = faceAnchorKeys(it, [50, -50, 50]), bot = faceAnchorKeys(it, [50, -50, 0]);
      const eq = (set, arr) => set.size === arr.length && arr.every((k) => set.has(k));
      const ok1 = side && eq(side.keys, [key(0, 0), key(0, 1), 'b' + key(0, 0), 'b' + key(0, 1)]) && side.face.kind === 'side' && side.face.seg === 0;
      const ok2 = top && eq(top.keys, [0, 1, 2, 3].map((i) => key(0, i))) && bot && eq(bot.keys, [0, 1, 2, 3].map((i) => 'b' + key(0, i)));
      S.sel.clear(); selItem(it, true); S.topSel = new Map([['box', top.keys]]);
      applyTopDrag(startTopDrag(), [0, 0, 10]); commit();
      const b = F('box'), ok3 = b.x3d.top[0].every((p) => near(p.z, 60)) && b.subs[0].nodes.every((n) => !n.z);
      S.topSel.clear();
      return ok1 && ok2 && ok3;
    }],
    ['選んだ面に向ける：その面の外向きがこちら（カメラの向き）になる', () => {
      useDoc([sq('box', 0, 0, 100, 100, { x3d: { z0: 0, h: 50 } })]);
      const fa = faceAnchorKeys(F('box'), [50, 0, 25]);
      const r0 = { ...V3.rot.viewSide };
      S.lastFace = { id: 'box', face: fa.face, view: 'viewSide' };
      const ok = lookAtFace(), d = vcAxes(V3.rot.viewSide).d;
      const good = ok && near(d[0], 0, 1e-6) && near(d[1], 0, 1e-6) && near(d[2], -1, 1e-6);
      V3.rot.viewSide = r0; S.lastFace = null;
      return good;
    }],
    ['選んだ面を上に向ける：立体を回して、その面のアンカーがいちばん上の高さにそろう。床にめり込まない。元に戻すと元の位置・向き', () => {
      useDoc([sq('box', 0, 0, 100, 60, { x3d: { z0: 0, h: 40 } })]);
      const it = F('box'), fa = faceAnchorKeys(it, [50, 0, 20]);
      S.sel.clear(); selItem(it, true);
      S.lastFace = { id: 'box', face: fa.face, view: 'viewFront' };
      const ok = faceUp(), b = F('box'), r = worldRange([b]);
      const zs = [];
      topRings(b).forEach((rg, s0) => rg.forEach((n, i) => { if (fa.keys.has(key(s0, i))) zs.push(topWorld(b, n).z); }));
      b.subs.forEach((sb, s0) => sb.nodes.forEach((n, i) => { if (fa.keys.has('b' + key(s0, i))) zs.push(solidPoint(b, P(n.x, n.y), b.x3d.z0 + nodeZ(n)).z); }));
      const ok1 = ok && zs.length === 4 && zs.every((z) => near(z, r.z1, 1e-6)) && near(r.z0, 0, 1e-6) && near(r.z1 - r.z0, 60, 1e-6) && b.faceUp.length === 1;
      // 平面図で上に見えている角をクリック → 真下（床の側）の角は選ばない
      S.topSel = new Map();
      const hs = planTopHits(), hTop = hs.find((h) => !h.b && near(h.z, r.z1, 1e-6));
      pickTopNodes(hs, P(hTop.x, hTop.y), false, () => true);
      const ks = [...(S.topSel.get('box') || [])], okPick = ks.length === 1 && ks[0] === hTop.k;
      const ok2 = faceUp();   // もう上を向いている → 元に戻す
      const c = F('box'), r2 = worldRange([c]);
      const ok3 = ok2 && !c.faceUp && near(r2.x0, 0, 1e-6) && near(r2.x1, 100, 1e-6) && near(r2.y0, 0, 1e-6) && near(r2.y1, 60, 1e-6) && near(r2.z0, 0, 1e-6) && near(r2.z1, 40, 1e-6) && onTop(c);
      S.lastFace = null;
      S.topSel = new Map();
      return ok1 && okPick && ok3;
    }],
    ['面ごとの塗り：ダイレクト選択で選んだ面だけ色が変わる（全体の塗り・ほかの面・STL の形はそのまま）。辺を分けても色が両方に', () => {
      useDoc([sq('box', 0, 0, 100, 60, { fill: '#ffffff', x3d: { z0: 0, h: 40 } })]);
      const it = F('box'), stl0 = JSON.stringify(solidTriangles(it));
      const fa = faceAnchorKeys(it, [50, 0, 20]), top = faceAnchorKeys(it, [50, -30, 40]);
      const tool0 = S.tool; S.tool = 'direct';
      S.sel.clear(); selItem(it, true); S.topSel = new Map([['box', new Set(fa.keys)]]);
      const fs = selectedFaces();
      setColor('fill', '#ff0000');
      S.topSel = new Map([['box', new Set(top.keys)]]);
      setColor('fill', '#00ff00');
      const b = F('box'), ct = coloredTris(b);
      const nRed = ct.cols.filter((c) => c === '#ff0000').length, nGreen = ct.cols.filter((c) => c === '#00ff00').length, nBase = ct.cols.filter((c) => !c).length;
      const ok1 = fs.length === 1 && fs[0].f.kind === 'side' && b.fill === '#ffffff' && b.subs[0].nodes[fa.face.seg].fc === '#ff0000' && b.topFill === '#00ff00' && nRed >= 2 && nGreen >= 2 && nBase >= 2;
      const ok2 = JSON.stringify(solidTriangles(b)) === stl0;
      const svg = planSolidSvg(b), ok3 = svg.includes(shadeCol('#00ff00', 1));
      S.topSel = new Map(); S.tool = tool0;
      insertNode(b, 0, fa.face.seg, 0.5);
      const ns = b.subs[0].nodes, ok4 = ns[fa.face.seg].fc === '#ff0000' && ns[fa.face.seg + 1].fc === '#ff0000' && ns.filter((n) => n.fc).length === 2;
      setColor('fill', '#0000ff');   // 選択ツールで全体の塗りを変えても、面ごとの色は残る
      const ok5 = b.fill === '#0000ff' && b.topFill === '#00ff00' && ns[fa.face.seg].fc === '#ff0000';
      return ok1 && ok2 && ok3 && ok4 && ok5;
    }],
    ['辺ごとの線の色：両端のアンカーを選んだ辺だけ色が変わる（全体の線はそのまま）。面を選ぶとその面のふちの 4 本。正面図・側面図・平面図に出る。クリックで手前の辺を拾う', () => {
      useDoc([sq('box', 0, 0, 100, 60, { fill: '#ffffff', stroke: '#000000', x3d: { z0: 0, h: 40 } })]);
      const it = F('box'), tool0 = S.tool; S.tool = 'direct';
      S.sel.clear(); selItem(it, true);
      const fa = faceAnchorKeys(it, [50, 0, 20]);
      S.topSel = new Map([['box', new Set(fa.keys)]]);
      const n4 = selectedEdges().length;
      S.topSel = new Map([['box', new Set([key(0, 0), key(0, 1)])]]);   // 上の辺 0（y=0 の側、上）
      const es = selectedEdges();
      setColor('stroke', '#ff0000');
      const b = F('box'), ok1 = n4 === 4 && es.length === 1 && es[0].e.kind === 't' && b.subs[0].nodes[0].ect === '#ff0000' && b.stroke === '#000000';
      const m = solidMesh(b), ok2 = !!m.ecols && m.ecols.filter((c) => c === '#ff0000').length === 1 && m.ecols.filter((c) => !c).length >= 8;
      const ok3 = planSolidSvg(b).includes('#ff0000');
      // 上から見て（平面図と同じ向き）上の辺 0 の近くをクリック → 真下の下の辺ではなく、上の辺
      const pe = pickEdge(b, (w) => P(w.x, w.y), (w) => w.z, P(50, 1), 3);
      const ok4 = pe && pe.kind === 't' && pe.i === 0;
      insertNode(b, 0, 0, 0.5);
      const ok5 = b.subs[0].nodes[0].ect === '#ff0000' && b.subs[0].nodes[1].ect === '#ff0000';
      S.topSel = new Map(); S.tool = tool0;
      return ok1 && ok2 && ok3 && ok4 && ok5;
    }],
    ['変形パネルの Z：底の高さが出て、数字を入れるとその高さへ上下に動く（立てたものも）。高さは上から下まで', () => {
      useDoc([sq('a', 0, 0, 100, 60, { x3d: { z0: 0, h: 40 } }), sq('b', 200, 0, 50, 50, { x3d: { z0: 0, h: 10 } })]);
      rotateItemsAxis([F('b')], [225, 25, 0], [1, 0, 0], Math.PI / 2); render();
      S.sel.clear(); selItem(F('a'), true); updateUI();
      const ok1 = +$('inZ').value === 0 && +$('inD').value === 40;
      $('inZ').value = '15'; $('inZ').dispatchEvent(new Event('change'));
      const r = worldRange([F('a')]), ok2 = near(r.z0, 15) && near(r.z1, 55) && near(r.x0, 0);
      S.sel.clear(); selItem(F('b'), true); updateUI();
      const z0 = +$('inZ').value;
      $('inZ').value = String(z0 + 7); $('inZ').dispatchEvent(new Event('change'));
      const r2b = worldRange([F('b')]), ok3 = near(r2b.z0, z0 + 7, 0.01);
      return ok1 && ok2 && ok3;
    }],
    ['レイヤーパネル：レイヤーははじめから開いていて、中のオブジェクトが並ぶ', () => {
      useDoc([sq('a', 0, 0, 10, 10), sq('b', 20, 0, 10, 10)]);
      S.layerOpen = new Set(); S.layerSeen = new Set(); LAYERS_SIG = ''; renderLayers();
      const n = $('layerList').querySelectorAll('li.obj').length;
      S.layerOpen = new Set(); LAYERS_SIG = ''; renderLayers();
      return n === 2;
    }],
    ['パネルを別の窓に出す：中の欄がそのまま動き（選んだものの値が出る・入れると効く）、戻すと元の場所', () => {
      useDoc([sq('a', 0, 0, 100, 60, { x3d: { z0: 0, h: 40 } })]);
      S.sel.clear(); selItem(F('a'), true);
      const sec = document.getElementById('inX').closest('section'), next = sec.nextElementSibling;
      const fr = document.createElement('iframe'); fr.style.cssText = 'position:fixed;left:-9999px;width:300px;height:300px'; document.body.appendChild(fr);
      detachPanel(sec, fr.contentWindow);
      const out = !document.getElementById('inX') && $('inX') && $('inX').ownerDocument === fr.contentDocument;
      updateUI();
      const ok1 = out && +$('inW').value === 100 && +$('inZ').value === 0;
      $('inZ').value = '12'; $('inZ').dispatchEvent(new Event('change'));
      const ok2 = near(worldRange([F('a')]).z0, 12);
      attachPanel(sec); fr.remove();
      const ok3 = !!document.getElementById('inX') && sec.nextElementSibling === next && PANEL_WINS.size === 0;
      return ok1 && ok2 && ok3;
    }],
    ['数値の欄で計算式：10+15 → 25、(20-4)/2・全角・× を読む、式でなければ NaN', () => {
      const ok1 = calcExpr('10+15') === 25 && calcExpr('(20-4)/2') === 8 && calcExpr('２×３＋１') === 7
        && calcExpr('-5') === -5 && calcExpr(' 1.5 * 2 ') === 3 && calcExpr('2+3*4') === 14;
      const ok2 = isNaN(calcExpr('10+')) && isNaN(calcExpr('abc')) && isNaN(calcExpr('1/0')) && isNaN(calcExpr(''));
      return ok1 && ok2;
    }],
    ['変形パネルの W に「10+15」→ 幅 25mm', () => {
      useDoc([sq('a', 0, 0, 100, 60)]);
      S.sel.clear(); selItem(F('a'), true); updateUI();
      const el = $('inW');
      el.value = '10+15'; el.dispatchEvent(new Event('change'));
      const b = Geo.bbox([F('a')]);
      return el.dataset.calc === '1' && el.type === 'text' && near(b.w, 25);
    }],
    ['正面図で動かすと、床に強めに吸着（12px 離れていても）・ほかの箱の端に吸着（Ctrl で吸着しない）', () => {
      useDoc([sq('a', 0, 0, 50, 40, { x3d: { z0: 0, h: 20 } }), sq('b', 100, 0, 50, 40, { x3d: { z0: 30, h: 20 } })]);
      S.sel.clear(); selItem(F('b'), true); renderViews();
      const sc = vScale('viewFront'), sg = hSign('viewFront'), E = { shiftKey: false, altKey: false, ctrlKey: false };
      const s0 = P(200, 200);
      // 床まで 30mm 下げたいところを、12px 手前（上）で止める → 床に吸着
      const d = startViewXf('viewFront', 'move', null, s0);
      moveViewXf(d, P(s0.x, s0.y + 30 * sc - 12), E);
      const ok1 = near(F('b').x3d.z0, 0) && d.snapZ === 0;
      // 横：b の左の端（100）を a の右の端（50）の 5px 手前まで → 50 に吸着
      const d2 = startViewXf('viewFront', 'move', null, s0);
      moveViewXf(d2, P(s0.x - (50 * sc - 5) * sg, s0.y), E);
      const ok2 = near(Geo.bbox([F('b')]).x, 50) && near(d2.snapH, 50);
      // Ctrl なら吸着しない
      moveViewXf(d2, P(s0.x - (50 * sc - 5) * sg, s0.y), { ...E, ctrlKey: true });
      const ok3 = !near(Geo.bbox([F('b')]).x, 50, 0.01);
      return ok1 && ok2 && ok3;
    }],
    ['ロックしたものをクリック：選ばないが、変形・情報パネルに大きさが出る（見るだけ）。ほかを選ぶと消える', () => {
      useDoc([sq('a', 0, 0, 100, 60, { locked: true, x3d: { z0: 0, h: 30 } }), sq('b', 200, 0, 20, 20)]);
      S.sel.clear(); S.peek = null;
      const lk = hitLocked(P(50, 30));
      S.peek = lk && lk.id; updateUI();
      const ok1 = lk && lk.id === 'a' && !S.sel.size && +$('inW').value === 100 && $('inW').readOnly && !$('xfLock').hidden && +$('inD').value === 30;
      const ok2 = /ロック中/.test($('infoBody').textContent) && /100/.test($('infoBody').textContent);
      selItem(F('b'), true); updateUI();
      const ok3 = +$('inW').value === 20 && !$('inW').readOnly && $('xfLock').hidden;
      S.peek = null;
      return ok1 && ok2 && ok3 && !hitLocked(P(210, 10));
    }],
    ['パネルのタブ：情報を変形に入れる → タブ 2 つ・情報だけ見える・切り替え・外すと元どおり', () => {
      const saved = localStorage.getItem(TABS_KEY);
      resetTabs();
      const xf = secByKey('変形'), inf = secByKey('情報');
      dockPanel(inf, xf);
      const g = groupOf(xf);
      const tabs = g ? [...g.querySelectorAll('.tabBar .tab')].map((b) => b.textContent) : [];
      const ok1 = g && groupOf(inf) === g && tabs.join(',') === '変形,情報' && xf.classList.contains('tabOff') && !inf.classList.contains('tabOff');
      g.querySelector('.tabBar .tab').click();
      const ok2 = !xf.classList.contains('tabOff') && inf.classList.contains('tabOff');
      const st = JSON.parse(localStorage.getItem(TABS_KEY));
      const ok3 = st.length === 1 && st[0].keys.join(',') === '変形,情報' && st[0].active === '変形';
      undockPanel(inf);
      const ok4 = !groupOf(xf) && !groupOf(inf) && !document.querySelector('#panels .tabGrp') && !xf.classList.contains('tabOff');
      resetTabs(); if (saved == null) localStorage.removeItem(TABS_KEY); else { localStorage.setItem(TABS_KEY, saved); loadTabs(); }
      return ok1 && ok2 && ok3 && ok4;
    }],
    ['回転のダイアログで正面図・側面図の面に平行に回す：その図で見て反時計回り（右のものが上へ）', () => {
      const ok = [];
      for (const view of ['viewFront', 'viewSide']) {
        useDoc([sq('a', 0, 0, 10, 10, { x3d: { z0: 0, h: 10 } }), sq('b', 30, 30, 10, 10, { x3d: { z0: 0, h: 10 } })]);
        S.sel.clear(); selItem(F('a'), true); selItem(F('b'), true);
        const rot0 = V3.rot[view]; V3.rot[view] = { yaw: view === 'viewSide' ? 90 : 0, pitch: 0 }; renderViews();
        const scr = (id) => { const r = worldRange([F(id)]); return localToViewW(view, { x: (r.x0 + r.x1) / 2, y: (r.y0 + r.y1) / 2, z: (r.z0 + r.z1) / 2 }); };
        const pa = scr('a'), pb = scr('b');
        const right = pb.x > pa.x ? 'b' : 'a';   // その図で右に見えるほう
        rotate3dXf(view, Math.PI / 2, false, null);
        renderViews();
        const qa = scr('a'), qb = scr('b');
        // 反時計回りに 90°：右にあったものが上（画面の y が小さい）へ
        ok.push(right === 'b' ? qb.y < qa.y - 1 : qa.y < qb.y - 1);
        ok.push(near(worldRange([F('a'), F('b')]).z1 - worldRange([F('a'), F('b')]).z0, 40) && near(worldRange([F('a'), F('b')]).z0, 0));   // 底は床のまま
        V3.rot[view] = rot0;
      }
      return ok.every(Boolean);
    }],
    ['折りたたみツール：折り線をクリックでオレンジ（選択はそのまま）→ 面を押すと、その面の側を折るドラッグになる', () => {
      useDoc(cube());
      const rot0 = V3.rot.viewFront; V3.rot.viewFront = { yaw: 20, pitch: 50 }; renderViews();   // 見下ろして、床の展開図が見えるように
      const scr = (w) => localToViewW('viewFront', w);
      const h = FOLD_HINGES.find((x) => [x.A.id, x.B.id].sort().join() === 'bottom,front');
      const [a, b] = hingeWorld(h).map(scr);
      const d0 = foldToolDown('viewFront', P((a.x + b.x) / 2, (a.y + b.y) / 2));
      const ok1 = !d0 && S.foldHinge === hingeKey(h.A, h.B) && S.sel.size === 0;
      // front の面の真ん中（90..120, 150..180）を押す
      const c = scr(toWorld(planeOf(F('front')), P(105, 170)));
      const d = foldToolDown('viewFront', c);
      const ok2 = d && d.type === 'fold' && d.d.moving.id === 'front' && d.d.g.id === 'front' && S.sel.size === 0;
      if (d) restoreFolds(d.undo);
      // もう一度、折り線をクリック → オレンジが外れる
      foldToolDown('viewFront', P((a.x + b.x) / 2, (a.y + b.y) / 2));
      const ok3 = S.foldHinge === null;
      V3.rot.viewFront = rot0; V3.hold = null; renderViews();
      return ok1 && ok2 && ok3;
    }],
    ['折りたたみツール：1 枚の面のふちを軸にして、その面を 90° 起こす（辺は床のまま）・立体も辺のまわりに回せる', () => {
      useDoc([sq('p', 0, 0, 40, 30), sq('bx', 100, 0, 40, 20, { x3d: { z0: 0, h: 10 } })]);
      const rot0 = V3.rot.viewFront; V3.rot.viewFront = { yaw: 20, pitch: 50 }; renderViews();
      const scr = (w) => localToViewW('viewFront', { x: w[0], y: w[1], z: w[2] });
      // 手前のふち（y=30）をクリック → 軸
      const a = scr([0, 30, 0]), b = scr([40, 30, 0]);
      foldToolDown('viewFront', P((a.x + b.x) / 2, (a.y + b.y) / 2));
      const ok1 = S.foldAxis && S.foldAxis.id === 'p' && !S.foldHinge && S.sel.size === 0;
      // 面の奥のほう（y=5）を押す → 回すドラッグ。90° 回すと、奥のふちが真上（z=30）へ
      const d = foldToolDown('viewFront', scr([20, 12, 0]));
      const ok2 = d && d.type === 'axisRot';
      if (d) { restore3d(d.snap); rotateAboutAxis(d.items, d.c, d.k, Math.PI / 2 * (v3dot(d.k, [1, 0, 0]) > 0 ? -1 : 1)); }   // +x 軸のまわりの +90° は奥が下がるので、逆に
      let r = worldRange([F('p')]);
      const ok3 = near(r.z0, 0) && near(r.z1, 30) && near(r.y0, 30) && near(r.y1, 30) && near(r.x1 - r.x0, 40);
      // 立体：底の右の縦の辺（x=140, y=0）を軸に 90° → 平面図で見て回る（高さは同じ）
      S.foldAxis = { id: 'bx', a: [140, 0, 0], b: [140, 0, 10] };
      rotateAboutAxis(axisRotItems(), [140, 0, 0], [0, 0, 1], Math.PI / 2);
      r = worldRange([F('bx')]);
      const ok4 = near(r.z1 - r.z0, 10) && near(r.x1 - r.x0, 20) && near(r.y1 - r.y0, 40);
      S.foldAxis = null; V3.rot.viewFront = rot0; V3.hold = null; renderViews();
      return ok1 && ok2 && ok3 && ok4;
    }],
    ['情報パネル：平面図のマウスの位置・移動の距離と角度', () => {
      useDoc([sq('a', 0, 0, 30, 30)]);
      S.sel.clear(); selItem(F('a'), true);
      infoMouse('plan', { x: 12.5, y: 40, z: 0 }); renderInfo();
      const t1 = $('infoBody').textContent;
      S.drag = { type: 'move', moved: true, dx: 30, dy: -40 }; renderInfo();
      const t2 = $('infoBody').textContent; S.drag = null; renderInfo();
      return /12\.5/.test(t1) && /40/.test(t1) && /距離50/.test(t2.replace(/\s/g, '')) && /53\.13/.test(t2);
    }],
    ['変形パネルの高さ：底 5・高さ 40 の箱に「80」→ 底はそのままで高さ 80（幅・奥行きはそのまま）', () => {
      useDoc([sq('a', 0, 0, 100, 60, { x3d: { z0: 5, h: 40 } })]);
      S.sel.clear(); selItem(F('a'), true); updateUI();
      const ok0 = !$('inD').disabled && +$('inD').value === 40;
      $('inD').value = '80'; $('inD').dispatchEvent(new Event('change'));
      const wr = worldRange([F('a')]);
      return ok0 && near(wr.z0, 5) && near(wr.z1, 85) && near(wr.x1 - wr.x0, 100) && near(wr.y1 - wr.y0, 60) && flatOnFloor(F('a'));
    }],
  ];

  function run() {
    const saved = { doc, sheetCache: SHEET_CACHE, sel: S.sel, hinge: S.foldHinge, active: S.activeLayer, smart: S.smart, tool: S.tool };
    // 試験の中で commit() を呼ぶと、自動保存と取り消しの履歴に試験の書類が入る → 終わったら元に戻す
    const ls = {};
    for (const k of [AUTOSAVE_DOC, AUTOSAVE_NAME]) { try { ls[k] = localStorage.getItem(k); } catch (_) { ls[k] = undefined; } }
    const hist = { stack: H.stack.slice(), idx: H.idx };
    const results = [];
    for (const [name, fn] of TESTS) {
      let ok = false, err = '';
      try { ok = !!fn(); } catch (e) { err = String(e && e.message || e); }
      results.push({ name, ok, err });
    }
    doc = saved.doc; SHEET_CACHE = null; S.sel = saved.sel; S.foldHinge = saved.hinge; S.activeLayer = saved.active; S.smart = saved.smart; S.drag = null;
    H.stack = hist.stack; H.idx = hist.idx;
    for (const [k, v] of Object.entries(ls)) { try { if (v == null) localStorage.removeItem(k); else localStorage.setItem(k, v); } catch (_) { /* 保存できなくても続ける */ } }
    if (S.tool !== saved.tool) setTool(saved.tool);
    render(); updateUI();
    const pass = results.filter((r) => r.ok).length;
    const box = document.createElement('div');
    box.id = 'testResults';
    box.style.cssText = 'position:fixed;right:12px;bottom:12px;z-index:9999;max-width:520px;max-height:70vh;overflow:auto;background:#1e1e1e;color:#eee;border:2px solid ' + (pass === results.length ? '#3fbf3f' : '#ff4f4f') + ';border-radius:6px;padding:10px 12px;font:12px/1.6 system-ui,sans-serif';
    box.innerHTML = `<b>自動テスト：${pass} / ${results.length} 通った</b><br>` + results.map((r) => `${r.ok ? '<span style="color:#3fbf3f">✓</span>' : '<span style="color:#ff4f4f">✗</span>'} ${r.name}${r.err ? '　<span style="color:#ff9f9f">' + r.err.replace(/</g, '&lt;') + '</span>' : ''}`).join('<br>') + '<br><button id="testClose" style="margin-top:6px">閉じる</button>';
    document.body.appendChild(box);
    $('testClose').onclick = () => box.remove();
    window.__testResults = results;
  }
  setTimeout(run, 300);
})();
