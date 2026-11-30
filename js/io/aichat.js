'use strict';
// イラレCAD：AI チャット（AI モード A：アプリの中で AI に頼む）
//   上の「AI チャット」で右下に窓を出す。文字かマイク（🎤）で頼むと、AI が図面を読んで直す
//   AI は Claude（Anthropic の API）。ブラウザから直接聞きに行く（サーバーなし）。API キーはこのパソコンの中（localStorage）だけ
//   AI に渡す道具（ツール）：
//     get_drawing  … いまの図面（icad-ai 1 の全体の形）と、選んでいるパスの id
//     edit_drawing … 図面を直す（aiio.js の差分・全体と同じ。確かめも同じ）。1 回の直しが Ctrl+Z の 1 回
//     select_items … パスを選んで人に見せる（「これのこと？」）
//   消えるものがあるときは、窓の中で人に聞いてから直す
//   声：聞く＝ブラウザの音声入力（Chrome・Edge）、話す＝読み上げ（speechSynthesis）。マイクで頼んだときは声で答える

const AIC_MODELS = [
  ['claude-opus-5-5', 'Claude Opus 5.5（かしこい・ふつう）'],
  ['claude-sonnet-5-5', 'Claude Sonnet 5.5（速い・安い）'],
  ['claude-haiku-5-5', 'Claude Haiku 5.5（いちばん速い・安い）'],
];
const AIC_KEY = 'icad.aichat.key', AIC_PREF = 'icad.aichat.pref';
const AIC_MAX_STEPS = 16;   // 1 回の依頼で AI が道具を使う回数の上限
const AIC = {
  msgs: [],          // API に送る会話（AI の返事は content をそのまま足していく）
  busy: false,
  stop: false,
  abort: null,
  pending: null,     // 消してよいか人に聞いている間の { resolve }
  voiceReply: false, // マイクで頼んだ（→ 声で答える）
  rec: null,         // 音声入力
  fetch: (...a) => fetch(...a),   // 自動テストで差しかえる
  keyMem: '',        // 覚えておかないときの API キー（ページを閉じると消える）
};
const aicKeyNow = () => AIC.keyMem || aicLoad(AIC_KEY, '');

const aicLoad = (k, d) => { try { const v = localStorage.getItem(k); return v === null ? d : v; } catch (_) { return d; } };
const aicSave = (k, v) => { try { if (v === null) localStorage.removeItem(k); else localStorage.setItem(k, v); } catch (_) { /* 保存できなくても動かす */ } };
function aicPref() {
  let p = {};
  try { p = JSON.parse(aicLoad(AIC_PREF, '{}')) || {}; } catch (_) { /* 壊れていたら初めの値 */ }
  return { model: AIC_MODELS.some((m) => m[0] === p.model) ? p.model : AIC_MODELS[0][0], speak: p.speak === true };
}

// ---- AI への説明（会話の最初に 1 回。毎回同じ文なので、キャッシュが効く） ----
const AIC_SYSTEM = `あなたは「イラレCAD」の中で働くアシスタントです。イラレCAD は、Illustrator のような操作で 3D の形を作り、3D プリンター用の STL にするアプリです。
使う人は Illustrator には慣れていますが、3D CAD やプログラムには詳しくありません。日本語で、短く、具体的に（寸法は mm で）答えてください。

## 進め方
- 図面を直す前に、必ず get_drawing（選んだものだけを直すときは get_selection でもよい）でいまの図面を読む。人がその間に手で直していることがある。前の依頼で読んだ図面は古いと思うこと。
- 直すときは edit_drawing。ふつうは差分（mode "patch"）で、変えるところだけ送る。
- 頼まれていないパスは変えない・消さない。消すときは、何を消すか説明する。
- edit_drawing の note には、人が確かめられるように、何をどう変えるかを数で書く（例「棚の高さ 900 → 1200mm」）。
- 「これ」「選んだもの」は、get_drawing の selected（いま選んでいるパスの id）のこと。
- どれのことか分からないときは、select_items で選んで見せて「これですか？」と聞く。
- 直したら、何をどう変えたかを 1〜3 文で言う。図面の JSON や id の並びは見せない（人には分からない）。
- 声で話しているときもあるので、返事は読み上げて分かる短い文にする。記号や表は使わない。

## 図面の形式（icad-ai 1、単位 mm）
` + AI_SPEC + `## edit_drawing の change（どちらか 1 つ）
` + AI_CHANGES + `（B の「下の図面」は get_drawing で読んだ図面のこと）
`;

const AIC_TOOLS = [
  {
    name: 'get_drawing',
    description: 'いまの図面を読む。icad-ai 1 の全体の形（layers の中にパスとグループ）と、selected（人がいま選んでいるパスの id の並び）を返す。図面を直す前に毎回使う。',
    input_schema: { type: 'object', properties: {}, additionalProperties: false },
  },
  {
    name: 'edit_drawing',
    description: '図面を直す。change に差分（mode "patch" と ops）か、図面全体を入れる。format "icad-ai" と v 1 は省いてよい。直した結果（新しく・変えた・消えた数）か、直せなかった理由を返す。消えるものがあるときは、人に聞いてから直す。',
    input_schema: {
      type: 'object',
      properties: {
        change: { type: 'object', description: '差分 { mode: "patch", ops: [...] } か、図面全体 { artboard?, layers: [...] }' },
        note: { type: 'string', description: '人に見せる、この直しの短い説明（例「棚の高さを 900 にする」）' },
      },
      required: ['change'],
    },
  },
  {
    name: 'get_selection',
    description: '人がいま選んでいるパスだけを読む（get_drawing と同じ形。layers の中は選んでいるものだけ）。大きい図面で、選んだものだけを直すときに使う。',
    input_schema: { type: 'object', properties: {}, additionalProperties: false },
  },
  {
    name: 'select_items',
    description: 'パスやグループを選んで、人に見せる（画面で青くなる）。ids が空なら選ぶのをやめる。',
    input_schema: { type: 'object', properties: { ids: { type: 'array', items: { type: 'string' } } }, required: ['ids'] },
  },
];

// ---- 道具の中身 ----
function aicToolGetDrawing() {
  return { ...aiExportDoc(), selected: selectedItems().filter((it) => !it.img).map((it) => it.id) };
}
// 聞いてから直す直しか：消える・寸法の相手がなくなる・全体の作り直し・たくさん変える。声で頼んだときは、いまあるパスを変えるだけでも聞く（90 と 900 の聞き間違いなど）
function aicNeedsAsk(r, voice) {
  return !!(r.counts.removed || r.lostDims || !r.patch || r.counts.changed > 5 || (voice && r.counts.changed));
}
// edit_drawing：{ ok, text }。confirm(r, note) は aicNeedsAsk のときだけ呼ぶ（true で直す）
// 聞いている間に人が図面を直したり、止めたりしたら、直さない（古い図面から作った直しで上書きしない）
async function aicToolEdit(input, confirm, voice = false) {
  if (!aiObj(input) || !aiObj(input.change)) return { ok: false, text: 'change がありません。差分 { mode: "patch", ops: [...] } か図面全体を入れてください' };
  const data = { format: AI_FORMAT, v: AI_VER, ...input.change };
  let r;
  try { r = aiBuildDoc(data); } catch (err) { return { ok: false, text: '直せませんでした（図面は元のまま）：' + err.message }; }
  if (aicNeedsAsk(r, voice)) {
    const rev = H.stack[H.idx];
    const yes = await confirm(r, typeof input.note === 'string' ? input.note.slice(0, 200) : '');
    if (!yes) return { ok: false, text: '使う人が「やめる」を選んだので、直していません（図面は元のまま）' };
    if (H.stack[H.idx] !== rev || S.drag) return { ok: false, text: '聞いている間に図面が変わったので、直していません。get_drawing で読み直してから、もう一度直してください' };
  }
  if (AIC.stop) return { ok: false, text: '使う人が止めました（直していません）' };
  const a = aiApply(r);
  if (!a.ok) return { ok: false, text: a.error };
  let text = '直しました：' + aiSummary(r) + '。使う人は Ctrl+Z で戻せます。';
  if (r.warnings.length) text += '\n注意：' + r.warnings.slice(0, 20).join(' ／ ');
  return { ok: true, text };
}
function aicToolGetSelection() {
  const sel = new Set(selectedItems().map((it) => it.id));
  const pick = (arr) => arr.flatMap((n) => (isGroup(n) ? pick(aiItems(n.children)) : sel.has(n.id) ? [aiNodeOut(n)] : []));
  return {
    format: AI_FORMAT, v: AI_VER, units: 'mm', artboard: [fmt(doc.width), fmt(doc.height)],
    layers: doc.layers.filter(aiLayerOk).map((L) => ({ id: L.id, name: L.name, items: pick(aiItems(L.items)) })).filter((L) => L.items.length),
    selected: [...sel],
  };
}
function aicToolSelect(input) {
  const ids = Array.isArray(input && input.ids) ? input.ids.filter((v) => typeof v === 'string') : [];
  S.sel.clear();
  const miss = [];
  for (const id of ids) { const f = findItem(id); if (f && !f.layer.drawing) leaves([f.item]).forEach((it) => selItem(it, true)); else miss.push(id); }
  render();
  return { ok: true, text: `${ids.length - miss.length} 個を選びました` + (miss.length ? `（見つからない id：${miss.join(', ')}）` : '') };
}
async function aicRunTool(name, input) {
  try {
    if (name === 'get_drawing') return { ok: true, text: JSON.stringify(aicToolGetDrawing()) };
    if (name === 'edit_drawing') {
      if (input && typeof input.note === 'string' && input.note.trim()) aicAdd('tool', '✎ ' + input.note.trim().slice(0, 200));
      return await aicToolEdit(input, aicAskEdit, AIC.voiceReply);
    }
    if (name === 'get_selection') return { ok: true, text: JSON.stringify(aicToolGetSelection()) };
    if (name === 'select_items') return aicToolSelect(input);
    return { ok: false, text: 'その道具はありません：' + name };
  } catch (err) {
    return { ok: false, text: '道具の途中で失敗しました：' + err.message };
  }
}

// ---- API（Claude） ----
async function aicCall() {
  const key = aicKeyNow();
  if (!key) throw new Error('API キーが入っていません。⚙ から入れてください');
  const model = aicPref().model;
  const body = {
    model,
    max_tokens: 16000,
    system: AIC_SYSTEM,
    tools: AIC_TOOLS,
    messages: AIC.msgs,
    thinking: { type: 'adaptive' },
    output_config: { effort: 'medium' },
    cache_control: { type: 'ephemeral' },
  };
  // 断られたとき別の AI で続ける（Haiku にはない）
  const fallback = model !== 'claude-haiku-5-5';
  if (fallback) body.fallbacks = 'default';
  AIC.abort = new AbortController();
  let res;
  try {
    res = await AIC.fetch('https://api.anthropic.com/v1/messages', {
      method: 'POST',
      signal: AIC.abort.signal,
      headers: {
        'content-type': 'application/json',
        'x-api-key': key,
        'anthropic-version': '2026-10-21',
        ...(fallback ? { 'anthropic-beta': 'server-side-fallback-2026-07-01' } : {}),
        'anthropic-dangerous-direct-browser-access': 'true',
      },
      body: JSON.stringify(body),
    });
  } catch (err) {
    if (err.name === 'AbortError') throw err;
    throw new Error('AI につながりませんでした（インターネットを確かめてください）');
  }
  let j = null;
  try { j = await res.json(); } catch (_) { /* 中身なし */ }
  if (!res.ok) {
    const m = j && j.error && j.error.message ? j.error.message : '';
    if (res.status === 401) throw new Error('API キーが違うようです。⚙ から入れ直してください');
    if (res.status === 429) throw new Error('AI が混んでいるか、使える量を超えました。少し待ってからもう一度');
    if (res.status === 529 || res.status >= 500) throw new Error('AI の側が混んでいます。少し待ってからもう一度');
    throw new Error(`AI からエラーが返りました（${res.status}）${m ? '：' + m : ''}`);
  }
  return j;
}

// 1 回の依頼：AI が道具を使い終わるまで繰り返す
async function aicSend(text) {
  if (AIC.busy) return;
  text = text.trim();
  if (!text) return;
  AIC.busy = true; AIC.stop = false; aicBusyUI(true);
  aicAdd('user', text);
  const start = AIC.msgs.length;
  AIC.msgs.push({ role: 'user', content: [{ type: 'text', text }] });
  try {
    for (let step = 0; step < AIC_MAX_STEPS; step++) {
      const j = await aicCall();
      if (!j || !Array.isArray(j.content)) throw new Error('AI の返事が読めませんでした');
      AIC.msgs.push({ role: 'assistant', content: j.content });
      const said = j.content.filter((b) => b.type === 'text').map((b) => b.text).join('\n').trim();
      if (said) aicAdd('ai', said);
      if (j.stop_reason === 'refusal') { aicAdd('err', 'AI がこの依頼を断りました。言い方を変えてみてください'); break; }
      if (j.stop_reason === 'max_tokens') { aicAdd('err', '返事が長すぎて途中で切れました。小さく分けて頼んでください'); break; }
      const uses = j.content.filter((b) => b.type === 'tool_use');
      if (j.stop_reason !== 'tool_use' || !uses.length) { if (said) aicSpeak(said); break; }
      const results = [];
      for (const u of uses) {
        const r = AIC.stop ? { ok: false, text: '使う人が止めました' } : await aicRunTool(u.name, u.input);
        results.push({ type: 'tool_result', tool_use_id: u.id, content: r.text, ...(r.ok ? {} : { is_error: true }) });
      }
      AIC.msgs.push({ role: 'user', content: results });   // 道具の結果は 1 つのメッセージにまとめる
      if (AIC.stop) { aicAdd('err', '止めました'); break; }
      if (step === AIC_MAX_STEPS - 1) aicAdd('err', '手順が多すぎるので、ここで止めました。続きを頼んでください');
    }
  } catch (err) {
    if (err.name === 'AbortError') aicAdd('err', '止めました');
    else aicAdd('err', err.message);
  } finally {
    // 会話が「道具を使う」などで終わっていると次に送れないので、この依頼の分を取り消す（図面の直しはそのまま）
    aicTrimBroken(start);
    AIC.busy = false; AIC.abort = null; AIC.voiceReply = false; aicBusyUI(false);
  }
}
// 送れない形（最後が tool_use だけ・tool_result だけ）になった会話を、この依頼の前まで戻す
function aicTrimBroken(start) {
  const last = AIC.msgs[AIC.msgs.length - 1];
  const okEnd = last && last.role === 'assistant' && !last.content.some((b) => b.type === 'tool_use');
  if (!okEnd) AIC.msgs.length = start;
}

// ---- 聞いてから直すとき、窓の中で聞く ----
function aicAskEdit(r, note) {
  return new Promise((resolve) => {
    const what = (r.patch ? '' : '図面を作り直します。') + aiSummary(r);
    const box = aicAdd('ask', `${note ? note + '\n' : ''}${what}。直してよいですか？`);
    const row = document.createElement('div');
    row.className = 'aicAskRow';
    const b1 = document.createElement('button'), b2 = document.createElement('button');
    b1.textContent = '直してよい'; b1.className = 'primary'; b2.textContent = 'やめる';
    row.append(b1, b2);
    box.appendChild(row);
    const done = (v) => { AIC.pending = null; row.remove(); box.appendChild(document.createTextNode(v ? ' → 直す' : ' → やめた')); resolve(v); };
    b1.onclick = () => done(true);
    b2.onclick = () => done(false);
    AIC.pending = { resolve: done };
    aicSpeak((note ? note + '。' : '') + (r.counts.removed ? `${r.counts.removed} 個のパスが消えます。` : '') + '直してよいですか');
  });
}

// ---- 声 ----
const AIC_SR = window.SpeechRecognition || window.webkitSpeechRecognition;
function aicMic() {
  if (!AIC_SR) { toast('このブラウザは音声入力が使えません（Chrome か Edge で開いてください）'); return; }
  if (AIC.rec) { AIC.rec.stop(); return; }
  if (window.speechSynthesis) speechSynthesis.cancel();
  const rec = new AIC_SR();
  rec.lang = 'ja-JP'; rec.interimResults = true; rec.continuous = false;
  const inp = $('aicIn'), before = inp.value ? inp.value.replace(/\s*$/, ' ') : '';
  let final = '';
  rec.onresult = (e) => {
    let interim = '';
    for (let i = e.resultIndex; i < e.results.length; i++) {
      if (e.results[i].isFinal) final += e.results[i][0].transcript; else interim += e.results[i][0].transcript;
    }
    inp.value = before + final + interim;
  };
  rec.onerror = (e) => { if (e.error === 'not-allowed') toast('マイクが使えません（ブラウザでマイクを許可してください）'); else if (e.error !== 'no-speech' && e.error !== 'aborted') toast('音声入力のエラー：' + e.error); };
  rec.onend = () => {
    AIC.rec = null; $('aicMic').classList.remove('on');
    const t = (before + final).trim();
    inp.value = t;
    if (final.trim() && !AIC.busy) { AIC.voiceReply = true; inp.value = ''; aicSend(t); }
  };
  AIC.rec = rec;
  $('aicMic').classList.add('on');
  try { rec.start(); } catch (_) { AIC.rec = null; $('aicMic').classList.remove('on'); }
}
function aicSpeak(text) {
  if (!window.speechSynthesis || !(AIC.voiceReply || aicPref().speak)) return;
  const t = text.replace(/```[\s\S]*?```/g, '').replace(/[#*`>|]/g, '').trim().slice(0, 600);
  if (!t) return;
  speechSynthesis.cancel();
  const u = new SpeechSynthesisUtterance(t);
  u.lang = 'ja-JP';
  const v = speechSynthesis.getVoices().find((x) => /^ja/i.test(x.lang));
  if (v) u.voice = v;
  speechSynthesis.speak(u);
}

// ---- 画面 ----
// 会話の 1 行を足す。who：user・ai・tool・err・ask
function aicAdd(who, text) {
  const log = $('aicLog');
  const d = document.createElement('div');
  d.className = 'aicMsg ' + who;
  d.textContent = text;
  log.appendChild(d);
  log.scrollTop = log.scrollHeight;
  return d;
}
function aicBusyUI(on) {
  $('aicSend').hidden = on; $('aicStop').hidden = !on;
  $('aicThink').hidden = !on;
}
function aicShowSettings(show) {
  const p = aicPref();
  $('aicSet').hidden = !show;
  if (!show) return;
  $('aicKey').value = aicKeyNow();
  $('aicRemember').checked = !!aicLoad(AIC_KEY, '');
  $('aicModel').innerHTML = AIC_MODELS.map(([v, t]) => `<option value="${v}"${v === p.model ? ' selected' : ''}>${t}</option>`).join('');
  $('aicSpeakAll').checked = !!p.speak;
}
function openAiChat() {
  const w = $('aicWin');
  w.hidden = !w.hidden;
  if (w.hidden) return;
  if (!aicKeyNow()) aicShowSettings(true);
  if (!$('aicLog').childElementCount) aicAdd('ai', 'してほしいことを書くか、🎤 を押して話してください。例「幅 600・奥行き 300・高さ 900 の棚を作って」「選んだ箱を 10mm 高くして」');
  setTimeout(() => $('aicIn').focus(), 0);
}
function aicNew() {
  if (AIC.busy) return;
  AIC.msgs = [];
  $('aicLog').innerHTML = '';
  aicAdd('ai', '新しい会話にしました。');
}

$('aicClose').addEventListener('click', () => { $('aicWin').hidden = true; });
$('aicGear').addEventListener('click', () => aicShowSettings($('aicSet').hidden));
$('aicNew').addEventListener('click', aicNew);
$('aicSaveSet').addEventListener('click', () => {
  const k = $('aicKey').value.trim(), keep = $('aicRemember').checked;
  AIC.keyMem = k;
  aicSave(AIC_KEY, k && keep ? k : null);
  aicSave(AIC_PREF, JSON.stringify({ model: $('aicModel').value, speak: $('aicSpeakAll').checked }));
  aicShowSettings(false);
  toast(!k ? 'API キーを消しました' : keep ? '設定を保存しました（API キーはこのパソコンのブラウザの中に覚えておく）' : '設定を保存しました（API キーはこのページを閉じると消える）');
});
$('aicForget').addEventListener('click', () => {
  AIC.keyMem = ''; aicSave(AIC_KEY, null); $('aicKey').value = ''; $('aicRemember').checked = false;
  toast('API キーを消しました（このパソコンにも残っていません）');
});
$('aicSend').addEventListener('click', () => { const t = $('aicIn').value; $('aicIn').value = ''; AIC.voiceReply = false; aicSend(t); });
$('aicStop').addEventListener('click', () => {
  AIC.stop = true;
  if (AIC.abort) AIC.abort.abort();
  if (AIC.pending) AIC.pending.resolve(false);
  if (window.speechSynthesis) speechSynthesis.cancel();
});
$('aicMic').addEventListener('click', aicMic);
$('aicIn').addEventListener('keydown', (e) => {
  e.stopPropagation();   // 図面のショートカットにしない
  if (e.key === 'Enter' && !e.shiftKey && !e.isComposing && e.keyCode !== 229) { e.preventDefault(); $('aicSend').click(); }
  if (e.key === 'Escape') $('aicIn').blur();
});
$('aicKey').addEventListener('keydown', (e) => e.stopPropagation());
