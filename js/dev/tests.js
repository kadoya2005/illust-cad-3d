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
