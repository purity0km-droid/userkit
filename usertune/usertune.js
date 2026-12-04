/* usertune — 主題歌。手元の曲と絵から、レコードが回る音つきの動画を作る。
   画面は canvas 1 枚。描き方は draw.js(TuneDraw。見本 12 の組み方 A・C を 3 つの形で)、音は audio.js(TuneAudio)。
   保存は Ed(IndexedDB の userkit-editor、キー usertune): 見た目・字・絵(dataURL)。曲そのものは保存しない(段 2 で、曲ごとの範囲とフェードだけ覚える)。
   初めは空の枠と案内だけ。「見本を見る」で、このページの中で合成した曲と架空の写真を出す(自分の曲を選ぶと消え、見本のままは書き出せない) */
(function () {
  'use strict';
  const { h, icon } = U;
  const $ = (id) => document.getElementById(id);
  const { THEMES, layoutOf, themeOf, fmt, clamp } = TuneDraw;
  const num = (v, d) => (Number.isFinite(Number(v)) ? Number(v) : d);

  /* ================================================================ 選べる物 */
  const DESIGNS = [['A', '盤が絵に食い込む', '盤は左下で切れ、絵の角を盤の丸でくり抜く'], ['C', '波形が盤を回る', '盤の外を波形が弧で回り、絵を傾けたプリントにする']];
  const RATIOS = [['1:1', '正方形', 'X の投稿向け', 16, 16], ['9:16', '縦長', 'TikTok 向け', 11, 19], ['16:9', '横長', 'YouTube 向け', 22, 13]];
  const DISCS = [['black', '黒い盤'], ['split', '二色の盤']];
  const LMODES = [['art', '絵のラベル'], ['color', '色のラベル']];
  /* 英字の書体(usersnap と同じく、見本の字をその書体で描いた札から選ぶ)。4 つの種類に 12 ずつ。どれも Google Fonts で、
     Yellowtail・Homemade Apple・Special Elite は Apache 2.0、ほかは SIL OFL 1.1(2026-12-04 に google/fonts の置き場で確かめた)。
     「:1」は太さが普通(400)だけの書体。ほかは 400・500・600・700 がそろう(css2 で確かめた)。種類に無い書体は名前を貼って使う */
  const FONT_GROUPS = [
    ['serif', 'セリフ', 'Fraunces,Playfair Display,Cormorant Garamond,EB Garamond,Bodoni Moda,DM Serif Display:1,Instrument Serif:1,Libre Baskerville,Prata:1,Gloock:1,Cinzel,Italiana:1'],
    ['sans', 'サンセリフ', 'DM Sans,Jost,Montserrat,Outfit,Manrope,Space Grotesk,Josefin Sans,Raleway,Syne,Unbounded,Poppins,Work Sans'],
    ['script', '筆記体', 'Great Vibes:1,Pinyon Script:1,Allura:1,Parisienne:1,Sacramento:1,Alex Brush:1,Mrs Saint Delafield:1,Herr Von Muellerhoff:1,Yellowtail:1,Dancing Script,Caveat,Homemade Apple:1'],
    ['display', '装飾', 'Bebas Neue:1,Anton:1,Oswald,Abril Fatface:1,Poiret One:1,Limelight:1,Monoton:1,Major Mono Display:1,Special Elite:1,Shrikhand:1,UnifrakturMaguntia:1,Grenze Gotisch']
  ].map(([id, label, list]) => ({ id, label, fonts: list.split(',').map((x) => { const [family, one] = x.split(':'); return { family, one: one === '1', group: id }; }) }));
  const FONT_BY = new Map(FONT_GROUPS.flatMap((g) => g.fonts.map((f) => [f.family, f])));
  const WEIGHTS = [[400, '普通'], [600, 'やや太い'], [700, '太い']];
  const STRS = [['low', '控えめ'], ['mid', 'ふつう'], ['high', '強め']];
  const WMODES = [['name', '名前と同じ'], ['label', 'ラベルのふちと同じ'], ['own', '自分で選ぶ']];
  const SPOTKINDS = [
    ['one', '一灯（左上から）', '画面の左上の外から、もやの中に見える光の筋が絵に差します。筋の角度は組み方に合わせて変わります。'],
    ['two', '二人の色の二灯', '左右から、一人目と二人目の色をうっすら帯びた 2 本の筋が差します。右の筋が絵まで届かない組み方では、ラベルを照らします。'],
    ['none', '光の筋なし', '絵のまわりを丸く照らし、外を暗くします。']
  ];
  const FXS = [
    ['sheen', '盤の光の筋が低音で揺れ、拍で強まる'],
    ['edge', '絵の縁が拍で脈打つ（C はプリントの外に細い線が広がる）'],
    ['dust', '光の粒の一部が拍で光る'],
    ['ring', 'ラベルのまわりの輪が音量で太り、盛り上がる所で二人目の色へ'],
    ['breathe', '大きな絵が低音で少し寄る（A だけ。動画が少し重くなる）']
  ];
  const GROUNDS = [
    ['none', 'そのまま', ''],
    ['tone', '地の明暗', '2 秒の平均の音量に合わせて、地の明るさがゆっくり変わります。暗い色の型に向いています。'],
    ['rings', '地に輪が広がる', '強い拍のたびに、盤の中心から地より少し濃い細い輪が広がります。C の組み方に向いています。'],
    ['paper', '紙の目', '動かない紙の質感を地に薄く敷きます。明るい色の型に向いています。']
  ];
  const INTROS = [
    ['full', '最初から全部見せる', '最初のコマが完成した絵になり、サムネイルにそのまま出ます。盤は止まった所から回り出します。'],
    ['art', '絵と盤から始める', '最初のコマには絵と盤だけが映り、題・名前・波形が順に出ます。'],
    ['build', '地から組み上がる', '最初のコマは地と盤だけなので、サムネイルに絵が出ません。']
  ];
  const SLOT = { art: ['大きな絵', '#f5c400'], label: ['ラベルの絵', '#3cc8f0'] };
  const COLOR_KEYS = [['bg', '地'], ['ink', '題の字'], ['c1', '一人目（名前・波形）'], ['c2', '二人目（名前・波形）']];
  const NEAR = { c1: '一人目', c2: '二人目', wa: '波形の始め', wb: '波形の終わり' };

  /* ================================================================ 保存の形(Ed) */
  function defaults() {
    return {
      design: 'A', ratio: '1:1', theme: 'tetsu',
      disc: 'black', split: null, ring: null, labelMode: 'art',   // split = { a, b }・ring = { a, b, one }(無ければ色の型の一人目・二人目)
      colors: {},                                                  // { bg, ink, c1, c2, waveMode, wave: { a, b } }(決めた物だけ)
      text: { title: '', n1: '', n2: '', font: 'google:Fraunces', w: 600, nameFont: null },   // font = 'google:書体の名前'・nameFont = 名前の書体(null は題と同じ)
      gfonts: [],                                                  // 貼った Google Fonts の書体 { name, one }(one = 太さが 1 つだけ)
      wstr: 'mid',
      fx: { spot: true, sheen: true, edge: true, dust: true, ring: false, breathe: false },
      spotKind: 'one', spotStr: 'mid', ground: 'none',
      intro: 'full', outro: true,
      art: null, label: null,                                      // { src(dataURL), w, h, fx, fy }
      showSlots: false,
      lastSong: null,                                              // { name, dur }(前に使った曲。曲そのものは保存しない)
      songs: {}                                                    // 曲ごとの範囲 { 'ファイル名|長さ': { len, range, fade, hand, at } }(新しい 30 曲まで)
    };
  }
  function migrate(st) {
    const d = defaults(), o = st && typeof st === 'object' ? st : {}, text = Object.assign(d.text, o.text);
    if (!String(text.font).startsWith('google:')) text.font = d.text.font;
    if (text.nameFont && !String(text.nameFont).startsWith('google:')) text.nameFont = null;
    return Object.assign(d, o, {
      text, fx: Object.assign(d.fx, o.fx),
      colors: o.colors && typeof o.colors === 'object' ? o.colors : {},
      songs: o.songs && typeof o.songs === 'object' && !Array.isArray(o.songs) ? o.songs : {},
      gfonts: (Array.isArray(o.gfonts) ? o.gfonts : []).map((x) => (typeof x === 'string' ? { name: x, one: false } : x)).filter((x) => x && typeof x.name === 'string')
    });
  }
  /** 書体の id('google:名前')→ { family, one, group }。種類に無い名前は貼った書体('pasted') */
  function fontOf(id) {
    const name = String(id || '').startsWith('google:') ? String(id).slice(7) : 'Fraunces';
    if (FONT_BY.has(name)) return FONT_BY.get(name);
    const p = ed.state.gfonts.find((x) => x.name === name);
    return { family: name, one: !!(p && p.one), group: 'pasted' };
  }
  /** 題に使う太さ(太さが 1 つだけの書体は普通にして、ブラウザが作る偽の太字にしない) */
  const titleW = () => (fontOf(ed.state.text.font).one ? 400 : num(ed.state.text.w, 600));
  const cfg = { app: 'usertune', version: 1, width: 1, defaults, migrate, render: () => h('div'), mount: h('div') };
  const ed = Ed.create(cfg);
  const baseSet = ed.set;
  ed.set = (p, v, o) => { baseSet(p, v); changed(); if (o && o.panel) renderPanel(); };
  ed.rerender = () => { loadPics().then(() => { renderPanel(); fitStage(); loadFonts(); }); };

  /* ================================================================ 絵 */
  const pics = { art: null, label: null };   // { src, img, id }(state の src から作った画像)
  let picSeq = 0;
  async function loadPics() {
    for (const k of ['art', 'label']) {
      const v = ed.state[k];
      if (!v || !v.src) { pics[k] = null; continue; }
      if (pics[k] && pics[k].src === v.src) continue;
      try { pics[k] = { src: v.src, img: await U.loadImage(v.src), id: ++picSeq }; } catch (e) { pics[k] = null; }
    }
    changed();
  }
  const picOf = (k) => { const p = pics[k], v = ed.state[k]; return p && v && p.src === v.src ? { img: p.img, fx: num(v.fx, 0.5), fy: num(v.fy, 0.5), id: p.id } : null; };
  /** 描く絵: 自分の絵 → 見本の絵(見本のときだけ)→ 無し(空の枠) */
  function resources() {
    const D = song.demo;
    return { art: picOf('art') || (D ? Object.assign({ id: 'demo' }, D.art) : null), label: picOf('label') || (D ? Object.assign({ id: 'demo' }, D.label) : null) };
  }
  async function setPic(kind, file) {
    try {
      const src = await U.fileToDataUrl(file, 2000);
      const img = await U.loadImage(src);
      ed.state[kind] = { src, w: img.naturalWidth, h: img.naturalHeight, fx: 0.5, fy: 0.5 };
      pics[kind] = { src, img, id: ++picSeq };
      ed.dirty(); renderPanel(); changed();
    } catch (e) { U.toast('この形式の絵は読み込めませんでした。JPEG・PNG・WebP をお試しください', 'error'); }
  }
  function removePic(kind) { ed.state[kind] = null; pics[kind] = null; ed.dirty(); renderPanel(); changed(); }
  let picFor = 'art';
  const picIn = $('picIn');
  function pickPic(kind) { picFor = kind; picIn.click(); }
  picIn.addEventListener('change', () => { const f = picIn.files[0]; picIn.value = ''; if (f) setPic(picFor, f); });

  /* ================================================================ 曲 */
  /* A = 解析(TuneAudio.analyse)・demo = 見本の一式(見本のときだけ)・range = 使う範囲 [始め, 終わり](秒・曲の中の時刻)・
     len = 長さの札('full' | '140' | '60' | '30' | 'free')・fade = 始め・終わりのフェード { a, b }(秒。0・1・3)・
     hand = 手で直したサビ(null は自動。TuneAudio.chorusIn)・bands = 範囲のサビ(chorusIn の返り値)・
     scout = 範囲の外を試聴している(位置は試聴の再生 scout から読む)・restored = 前回の範囲を戻した・target = 自由のとき ± で動かす端('a' | 'b') */
  const song = { A: null, demo: null, range: [0, 0], len: 'full', fade: { a: 0, b: 3 }, hand: null, bands: null, scout: false, restored: false, target: 'a', busy: null, err: '' };
  let loadSeq = 0, demoMem = null;   // demoMem = 見本の曲の範囲(保存しない。ページを開いている間だけ)
  const FPS = TuneAudio.FPS;
  const player = TuneAudio.player(() => { syncBar(); kick(); });
  const scout = TuneAudio.player(() => { syncBar(); kick(); });   // 範囲の外の試聴(曲全体を、止めるまで曲の終わりへ)
  const isAudio = (f) => /^audio\//.test(f.type) || /\.(mp3|m4a|aac|wav|wave|ogg|oga|opus|flac)$/i.test(f.name || '');
  async function openSong(file) {
    const my = ++loadSeq;
    stopAll();
    song.err = ''; song.busy = { label: '曲を読み込んでいます', p: 0 }; renderGuide();
    try {
      const buf = await TuneAudio.decode(file);
      if (my !== loadSeq) return;
      song.busy = { label: '曲を調べています', p: 0 }; renderGuide();
      const A = await TuneAudio.analyse(buf, file.name, (p) => { if (my === loadSeq && song.busy) { song.busy.p = p; progress(); } }, () => my !== loadSeq);
      if (my !== loadSeq) return;
      ed.state.lastSong = { name: file.name, dur: Math.round(A.dur * 10) / 10 }; ed.dirty();
      useSong(A, null);
    } catch (e) {
      if (my !== loadSeq || e.message === 'cancelled') return;
      song.err = e.message || '曲を読み込めませんでした';
    } finally { if (my === loadSeq) { song.busy = null; renderGuide(); } }
  }
  async function openDemo() {
    const my = ++loadSeq;
    song.err = ''; song.busy = { label: '見本を用意しています', p: 0 }; renderGuide();
    try {
      const D = await TuneDemo.get();
      if (!D.A) D.A = await TuneAudio.analyse(D.buf, D.name, (p) => { if (my === loadSeq && song.busy) { song.busy.p = p; progress(); } }, () => my !== loadSeq);
      if (my !== loadSeq) return;
      useSong(D.A, D);
      loadFonts();
    } catch (e) {
      if (my !== loadSeq || e.message === 'cancelled') return;
      song.err = '見本を用意できませんでした';
    } finally { if (my === loadSeq) { song.busy = null; renderGuide(); } }
  }
  function closeDemo() {
    ++loadSeq; stopAll();
    Object.assign(song, { A: null, demo: null, range: [0, 0], hand: null, bands: null, scout: false, restored: false });
    player.load(null); scout.load(null); renderPanel(); renderGuide(); syncBar(); changed();
  }
  function useSong(A, demo) {
    stopAll();
    Object.assign(song, { A, demo, scout: false, target: 'a' });
    if (!restore(demo ? demoMem : ed.state.songs[songKey(A)])) Object.assign(song, { len: 'full', range: [0, Math.min(A.dur, MAX_RANGE)], fade: { a: 0, b: 3 }, hand: null, restored: false });
    applyChorus();
    player.load(A.buf, song.range, fadesNow());
    scout.load(A.buf, [0, A.dur]);
    renderPanel(); renderGuide(); syncBar(); changed();
    if (song.restored) U.toast('前回この曲で使った範囲に戻しました');
  }
  /** 覚えていた範囲を戻す(曲に合わなければ戻さない)。戻したら true */
  function restore(rec) {
    const A = song.A, ok = (v) => FADES.some(([x]) => x === v);
    if (!rec || !Array.isArray(rec.range)) return false;
    const a = Number(rec.range[0]), b = Math.min(A.dur, Number(rec.range[1]));
    if (!(a >= 0 && b - a >= MIN_RANGE - 0.01 && b - a <= MAX_RANGE + 0.01)) return false;
    let len = LENS.some(([v]) => v === rec.len) ? rec.len : 'free';
    const L = len === 'full' ? Math.min(A.dur, MAX_RANGE) : len === 'free' ? 0 : Number(len);
    if (L && (Math.abs(b - a - L) > 0.05 || (len === 'full' && A.dur <= MAX_RANGE && a > 0.05))) len = 'free';
    const hand = Array.isArray(rec.hand) ? rec.hand.filter((x) => x && x.b > x.a && x.a >= 0).map((x) => ({ a: +x.a, b: Math.min(A.dur, +x.b), k: x.k < 1 ? x.k : 1, on: x.on !== false, auto: !!x.auto })) : null;
    const fade = { a: rec.fade && ok(rec.fade.a) ? rec.fade.a : 0, b: rec.fade && ok(rec.fade.b) ? rec.fade.b : 3 };
    Object.assign(song, { len, range: [a, b], fade, hand, restored: len !== 'full' || !!hand || fade.a !== 0 || fade.b !== 3 });
    return true;
  }
  /** 今の範囲・フェード・手で直したサビを、この曲(ファイル名と長さ)の分として覚える。見本の曲は覚えない(開いている間だけ) */
  function remember() {
    const A = song.A; if (!A) return;
    song.restored = false;
    const rec = { len: song.len, range: song.range.slice(), fade: Object.assign({}, song.fade), hand: song.hand ? song.hand.map((x) => Object.assign({}, x)) : null, at: Date.now() };
    if (song.demo) { demoMem = rec; return; }
    const m = ed.state.songs, keys = Object.keys(m);
    m[songKey(A)] = rec;
    if (keys.length >= 30) keys.sort((x, y) => (m[x].at || 0) - (m[y].at || 0)).slice(0, keys.length - 29).forEach((k) => { delete m[k]; });
    ed.dirty();
  }
  const songIn = $('songIn');
  songIn.addEventListener('change', () => { const f = songIn.files[0]; songIn.value = ''; if (f) openSong(f); });
  const pickSong = () => songIn.click();

  /* ================================================================ 使う範囲(段 2)
     長さの札(全体・2:20・1 分・30 秒・自由)を先に選び、曲全体の段で枠を滑らせる(自由なら両端の取っ手)・± ・聞きながら「ここから」「ここまで」。
     動画の中の波形と時間は使う範囲だけを 0 から(TuneAudio.sample)。フェードは音だけ */
  const MAX_RANGE = 600, MIN_RANGE = 5;   // 範囲は 10 分まで・5 秒から
  const GUARD = 0.012;                    // フェード「なし」でも、曲の途中で切る端には 12ms だけ掛ける(ぷつっと鳴らないように)
  const LENS = [['full', '全体'], ['140', '2:20'], ['60', '1 分'], ['30', '30 秒'], ['free', '自由']];
  const FADES = [[0, 'なし'], [1, '1 秒'], [3, '3 秒']];
  const IS_PHONE = /iPhone|iPod|Android/i.test(navigator.userAgent) || (navigator.maxTouchPoints > 1 && /Macintosh|iPad/.test(navigator.userAgent));
  const r1 = (x) => Math.round(x * 10) / 10;
  const fmt1 = (t) => { t = Math.round(Math.max(0, t) * 10) / 10; const m = Math.floor(t / 60); return `${m}:${(t - m * 60).toFixed(1).padStart(4, '0')}`; };
  /** 「1:02.4」「62.4」→ 秒(読めなければ null) */
  function parseTime(v) {
    const m = /^\s*(?:(\d+)\s*[:：]\s*)?(\d+(?:[.．]\d*)?)\s*$/.exec(String(v).replace(/[０-９]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0xfee0)));
    return m ? Number(m[1] || 0) * 60 + Number(m[2].replace('．', '.')) : null;
  }
  const songKey = (A) => `${A.name}|${A.dur.toFixed(1)}`;
  const rangeLen = () => song.range[1] - song.range[0];
  /** 枠ごと滑らせる長さ(固定の札。10 分を超える曲の「全体」も 10 分の枠)。自由と、10 分までの曲の「全体」は null(両端を動かせる) */
  function fixedLen() {
    const A = song.A; if (!A || song.len === 'free') return null;
    if (song.len === 'full') return A.dur > MAX_RANGE ? MAX_RANGE : null;
    return Number(song.len);
  }
  const atHead = () => song.range[0] <= 0.05, atTail = () => !song.A || song.range[1] >= song.A.dur - 0.05;
  /** 実際に掛けるフェード(秒)。端が曲の端ならなし。それぞれ範囲の半分まで */
  function fadesNow() {
    const cap = Math.max(0, rangeLen() / 2 - 0.02);
    return { a: atHead() ? 0 : Math.min(cap, song.fade.a || GUARD), b: atTail() ? 0 : Math.min(cap, song.fade.b || GUARD) };
  }
  /** サビを範囲に当て直し、灯りの表を作り直して A.fr に入れる(描き方は s.chorus などをこの表から読む) */
  function applyChorus() {
    const A = song.A; if (!A) { song.bands = null; return; }
    song.bands = TuneAudio.chorusIn(A, song.range, song.hand);
    Object.assign(A.fr, TuneAudio.lights(A.fr.F, song.bands.lit));
  }
  /** 範囲を置く(秒・曲の中)。o.live = なぞっている間(再生・記憶・設定の欄は、離したときの commitRange で) */
  function putRange(a, b, o) {
    song.range = [Math.max(0, a), Math.min(song.A.dur, b)];
    applyChorus();
    if (o && o.live) rangeMoved(); else commitRange();
  }
  function rangeMoved() { syncRangeText(); drawStrips(); changed(); }
  function commitRange() { player.setRange(song.range, fadesNow()); remember(); rangeMoved(); renderSongSec(); syncBar(); }
  const slideTo = (a, o) => { const L = rangeLen(); a = clamp(r1(a), 0, song.A.dur - L); putRange(a, a + L, o); };
  function setStart(a, o) { const b = song.range[1]; putRange(clamp(r1(a), Math.max(0, b - MAX_RANGE), b - MIN_RANGE), b, o); }
  function setEnd(b, o) { const a = song.range[0]; putRange(a, clamp(r1(b), a + MIN_RANGE, Math.min(song.A.dur, a + MAX_RANGE)), o); }
  /** 長さの札を選ぶ。固定の長さは今の始めのまま(曲の終わりに当たれば前へ寄せる)、自由は今の範囲のまま両端を動かせるように */
  function pickLen(v) {
    const A = song.A, a = song.range[0];
    song.len = v;
    if (v === 'free') { commitRange(); return; }
    const L = v === 'full' ? Math.min(A.dur, MAX_RANGE) : Number(v), s = v === 'full' && A.dur <= MAX_RANGE ? 0 : clamp(a, 0, A.dur - L);
    putRange(s, s + L);
  }

  /* ---- 再生・試聴・ここから/ここまで・± ---- */
  /** 今の位置(秒・曲の中)。範囲の外を試聴しているなら試聴の位置 */
  const pos = () => (song.scout ? scout.now() : song.range[0] + player.now());
  const anyPlaying = () => player.playing || scout.playing;
  let snipT = 0;   // ± のあとに 2 秒だけ鳴らすときの止める時計
  const cancelSnip = () => { clearTimeout(snipT); snipT = 0; };
  function stopAll() { cancelSnip(); player.stop(); scout.stop(); }
  /** 再生ボタン: いつも範囲を再生する(試聴していた位置が範囲の外なら、範囲の頭から) */
  function togglePlay() {
    if (!song.A) return;
    if (anyPlaying()) { stopAll(); return; }
    if (song.scout) { const p = scout.now(), [a, b] = song.range; song.scout = false; player.seek(p >= a && p < b - 0.05 ? p - a : 0); }
    player.play();
  }
  /** 曲全体の段を押した所から聞く。範囲の中なら範囲の再生(範囲の終わりで止まる)、外なら試聴(止めるまで曲の終わりへ進む。範囲は動かさない) */
  function listenAt(p) {
    cancelSnip();
    const [a, b] = song.range;
    if (p >= a && p < b - 0.05) { scout.stop(); song.scout = false; player.seek(p - a); if (!player.playing) player.play(); }
    else { player.stop(); song.scout = true; scout.seek(p); if (!scout.playing) scout.play(); }
    syncBar(); changed();
  }
  /** 範囲の波形を押した所(範囲の中の秒)へ */
  function seekIn(t) { cancelSnip(); scout.stop(); song.scout = false; player.seek(clamp(t, 0, rangeLen())); syncBar(); changed(); }
  /** 聞いている位置を始めに。固定の長さは枠ごと、全体と自由は始めだけ(終わりより後ろなら長さを保って動かす)。鳴っていれば新しい頭から続ける */
  function hereFrom() {
    if (!song.A) return;
    const p = r1(pos()), was = anyPlaying(), L = fixedLen(), [a, b] = song.range, dur = song.A.dur;
    stopAll(); song.scout = false;
    if (L) slideTo(p);
    else {
      song.len = 'free';
      if (p > b - MIN_RANGE) { const s = Math.min(p, dur - MIN_RANGE); putRange(s, Math.min(dur, s + Math.max(MIN_RANGE, b - a))); }
      else if (b - p > MAX_RANGE) putRange(p, p + MAX_RANGE);
      else setStart(p);
    }
    if (was) player.play();
  }
  /** 聞いている位置を終わりに。固定の長さは枠ごと(位置が長さより手前なら頭を 0 に)、全体と自由は終わりだけ */
  function hereTo() {
    if (!song.A) return;
    const p = r1(pos()), L = fixedLen(), [a, b] = song.range;
    stopAll(); song.scout = false;
    if (L) { const s = clamp(p - L, 0, song.A.dur - L); putRange(s, s + L); return; }
    song.len = 'free';
    if (p < a + MIN_RANGE) { const e = Math.max(p, MIN_RANGE); putRange(Math.max(0, e - Math.max(MIN_RANGE, b - a)), e); }
    else if (p - a > MAX_RANGE) putRange(p - MAX_RANGE, p);
    else setEnd(p);
  }
  /** ± の 1 回分(離すまでは仮)。固定の長さは枠ごと、全体と自由は song.target の端。返り値 = 動いた端('a' | 'b')、動かなければ null */
  function nudgeOnce(d) {
    if (!song.A) return null;
    const L = fixedLen(), [a, b] = song.range;
    if (L) { slideTo(a + d, { live: true }); return song.range[0] !== a ? 'a' : null; }
    if (song.target === 'b') setEnd(b + d, { live: true }); else setStart(a + d, { live: true });
    if (song.range[0] === a && song.range[1] === b) return null;
    song.len = 'free';
    return song.target;
  }
  /** 動かした端を耳で確かめる: 始めなら新しい頭から 2 秒、終わりなら終わりの手前 2 秒 */
  function auditionEdge(which) {
    stopAll(); song.scout = false;
    commitRange();
    if (which === 'b') { player.seek(Math.max(0, rangeLen() - 2)); player.play(); return; }
    player.seek(0); player.play();
    snipT = setTimeout(() => { snipT = 0; player.stop(); player.seek(0); }, 2000);
  }

  /* ---- サビの帯(範囲の波形の上の「ライト」の列) ---- */
  /** 自動のサビを、今見えている形(範囲で絞った形・外した帯)のまま手で直す形に写す。範囲で切っただけの端は元のまま */
  function ensureHand() {
    if (song.hand) return;
    const [ra, rb] = song.range, eff = song.bands ? song.bands.bands : [];
    song.hand = song.A.fr.auto.map(([x, y, k], i) => {
      const e = eff.find((bd) => bd.ref === i), a0 = x / FPS, b0 = y / FPS;
      return e ? { a: e.a > ra + 0.05 ? e.a : a0, b: e.b < rb - 0.05 ? e.b : b0, k, on: e.on, auto: true } : { a: a0, b: b0, k, on: true, auto: true };
    });
    applyChorus();
  }
  function chorusChanged(commit) {
    applyChorus(); drawStrips(); changed();
    if (commit) { remember(); renderSongSec(); syncBar(); }
  }
  /** 帯を押す: 自動で見つけた帯は入・切(切ると点線で残る)、手で足した帯は消す */
  function toggleBand(bd) {
    ensureHand();
    const x = song.hand[bd.ref];
    if (x.auto) x.on = !x.on; else song.hand.splice(bd.ref, 1);
    chorusChanged(true);
  }
  function resetChorus() { song.hand = null; chorusChanged(true); }
  /** 範囲の中の最初のサビの始め(範囲の始めから。無ければ null) */
  function firstChorus() {
    const bd = song.bands && song.bands.bands.find((x) => x.on);
    return bd ? Math.max(0, bd.a - song.range[0]) : null;
  }
  /** サビの説明。short = 「エフェクト」の欄に出す短い形 */
  function chorusText(short) {
    const A = song.A; if (!A) return '';
    const B = song.bands ? song.bands.bands : [], on = B.filter((x) => x.on), ra = song.range[0];
    const parts = [];
    if (on.length) parts.push(`サビ（${song.hand ? '手で直した所' : '自動で見つけた所'}。動画の中の時間）: ${on.map((x) => `${fmt1(x.a - ra)}〜${fmt1(x.b - ra)}${x.k < 1 ? '（はっきりしないので 7 割の強さ）' : ''}`).join('・')}。スポットライトはこの間に点きます。`);
    else if (!song.hand && !A.fr.auto.length) parts.push(A.fr.why === 'short' ? '20 秒より短い曲なので、サビを自動では探していません。' : 'この曲は大きさの差が小さいので、サビが自動では見つかりませんでした。');
    else parts.push('使う範囲にサビが無いので、スポットライトは点きません。');
    if (short) return parts[0];
    if (song.bands && song.bands.narrowed) parts.push('サビが範囲の 6 割を超えるので、強い所だけに絞りました。');
    if (B.length > on.length) parts.push('点線の帯は外したサビです。押すと戻ります。');
    parts.push('画面の下の「ライト」の列では帯の端をずらしたり、帯を押して外したり、空いた所をなぞって足したりできます。');
    return parts.join('');
  }

  /* ================================================================ 描く */
  const lay = () => layoutOf(ed.state.design, ed.state.ratio);
  const theme0 = () => THEMES.find((t) => t.id === ed.state.theme) || THEMES[3];
  let fontVer = 0;
  /** 描き方に渡す見た目の設定(O)。ph = 画面だけの仮の字(題・名前が空のとき、入る場所を薄い字で示す) */
  function optsOf(ph) {
    const s = ed.state, f = fontOf(s.text.font), nf = s.text.nameFont ? fontOf(s.text.nameFont) : null, D = song.demo && song.demo.text, t = s.text;
    const pick = (k) => (String(t[k] || '').trim() || !D ? String(t[k] || '') : D[k]);
    const R = resources();
    return {
      intro: s.intro, outro: !!s.outro, disc: s.disc, split: s.split, labelMode: s.labelMode,
      ring: s.ring ? { a: s.ring.a, b: s.ring.one ? s.ring.a : s.ring.b } : null,
      labelSig: R.label ? `${R.label.id}:${R.label.fx}:${R.label.fy}` : 'none', fontVer,
      text: { title: pick('title'), n1: pick('n1'), n2: pick('n2'), font: `"${String(f.family).replace(/["\\]/g, '')}"`, serif: f.group === 'serif', w: titleW(),
        nameFont: nf ? `"${String(nf.family).replace(/["\\]/g, '')}"` : null, nameSerif: !!nf && nf.group === 'serif' },
      colors: s.colors, wstr: s.wstr, fx: s.fx, spotStr: s.spotStr, spotKind: s.spotKind, ground: s.ground, ph: !!ph
    };
  }
  const sampleAt = (t, playing) => TuneAudio.sample(song.A, song.range, t, playing);
  /** 1 コマを描く(画面・最初のコマ・確かめ用で共用)。g の大きさに合わせて拡大する */
  function drawFrame(g, W, H, t, playing, ph) {
    const L = lay();
    g.save(); g.setTransform(W / L.w, 0, 0, H / L.h, 0, 0);
    L.draw(g, L.w, L.h, sampleAt(t, playing), resources(), theme0(), optsOf(ph));
    g.restore();
  }

  const cv = $('screen'), view = $('view'), stage = $('stage');
  let raf = 0, posterDirty = true;
  function changed() { posterDirty = true; kick(); }
  function kick() { if (!raf) raf = requestAnimationFrame(paint); }
  function paint() {
    raf = 0;
    const g = cv.getContext('2d'), L = lay();
    drawFrame(g, cv.width, cv.height, player.now(), player.playing, true);
    g.save(); g.setTransform(cv.width / L.w, 0, 0, cv.height / L.h, 0, 0); drawSlots(g, L); g.restore();
    if (song.scout) scoutVeil(g);
    syncTime();
    drawStrips();
    if (posterDirty) drawPoster();
    if (anyPlaying()) kick();
  }
  /* 範囲の外を試聴している間の画面(動画には入らない): 範囲の中の絵の上に薄い幕と知らせ */
  function scoutVeil(g) {
    const W = cv.width, H = cv.height, dpr = W / (parseFloat(cv.style.width) || W), f = clamp(W * 0.05, 13 * dpr, 22 * dpr);
    g.save(); g.fillStyle = 'rgba(14,14,18,.6)'; g.fillRect(0, 0, W, H);
    g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillStyle = '#fff';
    g.font = `700 ${Math.round(f)}px "Noto Sans JP", sans-serif`; g.fillText('範囲の外を試聴しています', W / 2, H / 2 - f * 0.7);
    g.font = `500 ${Math.round(f * 0.72)}px "Noto Sans JP", sans-serif`; g.fillStyle = 'rgba(255,255,255,.82)';
    g.fillText('この音は動画に入りません', W / 2, H / 2 + f * 0.75);
    g.restore();
  }
  /* 絵の入る場所の枠(画面だけ。動画には入らない)。絵が無い所はいつも、入れた所は「枠を示す」のときだけ */
  function drawSlots(g, L) {
    const R = resources(), k = Math.max(L.w, L.h) / 1280;
    g.save(); g.textAlign = 'left'; g.textBaseline = 'middle';
    for (const sl of L.draw.slots(optsOf(true))) {
      const has = !!R[sl.kind]; if (has && !ed.state.showSlots) continue;
      const [name, col] = SLOT[sl.kind], text = has ? name : `${name}を選ぶ`;
      g.beginPath();
      if (sl.rect) { const [x, y, w, hh] = sl.rect; g.save(); g.translate(x + w / 2, y + hh / 2); g.rotate(sl.rot || 0); g.rect(-w / 2, -hh / 2, w, hh); g.restore(); }
      else { const [cx, cy, r] = sl.circle; g.arc(cx, cy, r, 0, Math.PI * 2); }
      g.setLineDash([]); g.lineWidth = 6 * k; g.strokeStyle = 'rgba(0,0,0,.45)'; g.stroke();
      g.setLineDash([14 * k, 10 * k]); g.lineWidth = 3 * k; g.strokeStyle = col; g.stroke();
      g.font = `700 ${Math.round(20 * k)}px "Noto Sans JP", sans-serif`;
      const tw = g.measureText(text).width + 22 * k, th = 36 * k;
      let tx, ty;
      if (sl.rect) { const [x, y, w, hh] = sl.rect; tx = x + w / 2 - tw / 2; ty = y + hh / 2 - th / 2; }
      else { const [cx, cy, r] = sl.circle; tx = cx - tw / 2; ty = cy + r + 12 * k; }
      tx = clamp(tx, 12 * k, L.w - tw - 12 * k); ty = clamp(ty, 12 * k, L.h - th - 12 * k);
      g.setLineDash([]); g.fillStyle = 'rgba(14,14,18,.84)'; g.beginPath(); g.roundRect(tx, ty, tw, th, 8 * k); g.fill();
      g.fillStyle = col; g.fillText(text, tx + 11 * k, ty + th / 2 + 1 * k);
    }
    g.restore();
  }
  /** 画面の大きさを作業台に合わせる(書き出しと同じ縦横比)。狭い画面では高さを画面の 6 割まで */
  const narrow = matchMedia('(max-width: 920px)');
  function fitStage() {
    const L = lay(), aw = Math.max(80, view.clientWidth - 28);
    const ah = narrow.matches ? Math.min(aw * L.h / L.w, window.innerHeight * 0.62) : Math.max(80, view.clientHeight - 28);
    const k = Math.min(aw / L.w, ah / L.h), dw = Math.round(L.w * k), dh = Math.round(L.h * k), dpr = Math.min(2, window.devicePixelRatio || 1);
    cv.style.width = dw + 'px'; cv.style.height = dh + 'px';
    const pw = Math.round(dw * dpr), ph = Math.round(dh * dpr);
    if (cv.width !== pw || cv.height !== ph) { cv.width = pw; cv.height = ph; }
    changed();
  }
  new ResizeObserver(() => fitStage()).observe(view);
  narrow.addEventListener('change', fitStage);

  /* ---- 画面の絵: 空の枠を押すと選ぶ・入れた絵はドラッグで見せる所を動かす ---- */
  const toLayout = (e) => { const L = lay(), r = cv.getBoundingClientRect(); return { x: (e.clientX - r.left) * L.w / r.width, y: (e.clientY - r.top) * L.h / r.height }; };
  function hitSlot(pt) {
    const sl = lay().draw.slots(optsOf(true));
    const inside = (s) => {
      if (s.circle) { const [cx, cy, r] = s.circle; return Math.hypot(pt.x - cx, pt.y - cy) <= r; }
      const [x, y, w, hh] = s.rect, c = Math.cos(-(s.rot || 0)), sn = Math.sin(-(s.rot || 0)), dx = pt.x - (x + w / 2), dy = pt.y - (y + hh / 2);
      return Math.abs(dx * c - dy * sn) <= w / 2 && Math.abs(dx * sn + dy * c) <= hh / 2;
    };
    return sl.filter((s) => s.kind === 'label').find(inside) || sl.find(inside) || null;
  }
  let drag = null;
  cv.addEventListener('pointerdown', (e) => {
    const s = hitSlot(toLayout(e)); if (!s) return;
    const v = ed.state[s.kind];
    if (!v || !pics[s.kind]) { pickPic(s.kind); return; }
    const [w, hh] = s.circle ? [s.circle[2] * 2, s.circle[2] * 2] : [s.rect[2], s.rect[3]], k = Math.max(w / v.w, hh / v.h);
    drag = { kind: s.kind, p0: toLayout(e), fx0: num(v.fx, 0.5), fy0: num(v.fy, 0.5), ow: v.w * k - w, oh: v.h * k - hh, rot: s.rot || 0 };
    cv.setPointerCapture(e.pointerId); cv.classList.add('is-drag'); e.preventDefault();
  });
  cv.addEventListener('pointermove', (e) => {
    const pt = toLayout(e);
    if (!drag) { const s = hitSlot(pt); cv.classList.toggle('can-pick', !!s && !pics[s.kind]); cv.classList.toggle('can-drag', !!s && !!pics[s.kind]); return; }
    const v = ed.state[drag.kind]; if (!v) return;
    const c = Math.cos(-drag.rot), sn = Math.sin(-drag.rot), dx0 = pt.x - drag.p0.x, dy0 = pt.y - drag.p0.y, dx = dx0 * c - dy0 * sn, dy = dx0 * sn + dy0 * c;
    if (drag.ow > 1) v.fx = clamp(drag.fx0 - dx / drag.ow, 0, 1);
    if (drag.oh > 1) v.fy = clamp(drag.fy0 - dy / drag.oh, 0, 1);
    changed();
  });
  const endDrag = () => { if (!drag) return; drag = null; cv.classList.remove('is-drag'); ed.dirty(); };
  cv.addEventListener('pointerup', endDrag);
  cv.addEventListener('pointercancel', endDrag);

  /* ---- ドラッグで入れる(曲・絵)と、貼り付け(絵) ---- */
  stage.addEventListener('dragover', (e) => { if (e.dataTransfer && [...e.dataTransfer.types].includes('Files')) { e.preventDefault(); stage.classList.add('is-over'); } });
  stage.addEventListener('dragleave', (e) => { if (!stage.contains(e.relatedTarget)) stage.classList.remove('is-over'); });
  stage.addEventListener('drop', (e) => {
    const f = e.dataTransfer && e.dataTransfer.files[0];
    stage.classList.remove('is-over');
    if (!f) return;
    e.preventDefault();
    if (isAudio(f)) return openSong(f);
    if (/^image\//.test(f.type)) { const s = e.target === cv ? hitSlot(toLayout(e)) : null; return setPic(s ? s.kind : 'art', f); }
    U.toast('曲（MP3・M4A・WAV）か絵のファイルを入れてください', 'error');
  });
  document.addEventListener('paste', (e) => {
    if (e.target.closest && e.target.closest('input, textarea, [contenteditable]')) return;
    const f = U.imageFromPaste(e); if (!f) return;
    e.preventDefault(); setPic('art', f);
  });

  /* ================================================================ 再生と使う範囲(プレビューの下)
     上の段 = 範囲の波形(再生位置の棒も兼ねる)と、その上のサビの帯の列「ライト」。下の段 = 曲全体の波形と範囲の枠(範囲を動かすのはこの段だけ)。
     どちらの段も、指は横に数 px 動いてからなぞりを始め(縦のスクロールを邪魔しない)、押しただけかは離したときに決める */
  const bar = $('bar'), guide = $('guide');
  const AMBER = '#eea21b', INK = '#1c1d20', PRI = '#6d5dfc', GREY = '#b3b0c4';
  const SP = 12;                                   // 段の左右の余白(取っ手と再生位置の印の分。上下の段でそろえる)
  // 上の段: 帯の列(当たりは上の端まで)と範囲の波形。指で触る端末は帯の列の当たりを 36px に広げる(CSS の canvas.tune-range の高さも)
  const COARSE = matchMedia('(pointer: coarse)').matches;
  const BAND = COARSE ? { bot: 36, y: 15, h: 16 } : { bot: 26, y: 7, h: 14 };
  const WAVE = COARSE ? { y: 40, h: 44 } : { y: 30, h: 44 };
  const rangeCv = h('canvas.tune-range', { tabindex: 0, role: 'slider', 'aria-label': '再生の位置（範囲の中）', 'aria-valuemin': 0 });
  const wholeCv = h('canvas.tune-whole', { tabindex: 0, role: 'slider', 'aria-label': '使う範囲の場所（曲全体）', 'aria-valuemin': 0 });
  const tip = h('span.tune-tip', { hidden: true, 'aria-hidden': 'true' });
  const playBtn = h('button.btn.btn-primary.tune-play', { type: 'button', 'aria-label': '再生', onclick: togglePlay }, icon('play'));
  const timeEl = h('span.tune-time', '0:00.0 / 0:00.0');
  const scoutEl = h('span.tune-scouting', { hidden: true }, '範囲の外を試聴中');
  const fromBtn = h('button.btn.btn-outline.btn-sm', { type: 'button', title: '聞いている位置を、使う範囲の始めにします', onclick: hereFrom }, 'ここから');
  const toBtn = h('button.btn.btn-outline.btn-sm', { type: 'button', title: '聞いている位置を、使う範囲の終わりにします', onclick: hereTo }, 'ここまで');
  const chorusBtn = h('button.btn.btn-ghost.btn-sm', { type: 'button', title: 'サビの 3 秒前から再生します', onclick: () => { const c = firstChorus(); if (c == null) return; seekIn(Math.max(0, c - 3)); if (!player.playing) player.play(); } }, 'サビの手前へ');
  /* ±: 押すと 1 回、押し続けると続けて動く。離したら、動かした端を 2 秒だけ鳴らす。キーボードで押したときは click だけが来る(detail = 0) */
  function nudgeBtn(d, label, aria) {
    const b = h('button.btn.btn-outline.btn-sm.tune-nudge', { type: 'button', 'aria-label': aria }, label);
    let rep = 0, held = false, moved = null;
    const step = () => { const m = nudgeOnce(d); if (m) moved = m; };
    b.addEventListener('pointerdown', (e) => {
      if (e.button) return;
      held = true; moved = null; step();
      rep = setTimeout(function again() { step(); rep = setTimeout(again, 110); }, 420);
    });
    const release = () => { if (!held) return; held = false; clearTimeout(rep); if (moved) auditionEdge(moved); else commitRange(); };
    ['pointerup', 'pointerleave', 'pointercancel'].forEach((ev) => b.addEventListener(ev, release));
    b.addEventListener('click', (e) => { if (e.detail) return; moved = null; step(); if (moved) auditionEdge(moved); });
    return b;
  }
  const targetSeg = h('div.seg.tune-target', { role: 'group', 'aria-label': '± で動かす端' },
    [['a', '始め'], ['b', '終わり']].map(([v, t]) => h('button', { type: 'button', 'data-v': v, onclick: () => { song.target = v; syncBar(); drawStrips(); } }, t)));
  const rangeTextEl = h('span.tune-rtext');
  bar.append(
    h('div.tune-strips',
      h('div.tune-lane.is-range', h('div.tune-labs', h('span', 'ライト'), h('span', '範囲')), rangeCv),
      h('div.tune-ctl', playBtn, timeEl, scoutEl, h('span.tune-ctl-gap'), fromBtn, toBtn, chorusBtn),
      h('div.tune-lane.is-whole', h('div.tune-labs', h('span', '曲全体')), wholeCv),
      tip),
    h('div.tune-ctl.tune-nudges', nudgeBtn(-1, '−1 秒', '1 秒前へ'), nudgeBtn(-0.1, '−0.1', '0.1 秒前へ'), targetSeg, nudgeBtn(0.1, '+0.1', '0.1 秒後ろへ'), nudgeBtn(1, '+1 秒', '1 秒後ろへ'), h('span.tune-ctl-gap'), rangeTextEl));
  bar.hidden = true;
  new ResizeObserver(() => drawStrips()).observe(bar);

  const rangeText = () => { const [a, b] = song.range; return `使う範囲 ${fmt1(a)}〜${fmt1(b)}（長さ ${fmt1(b - a)}）`; };
  /** 範囲の字(プレビューの下・設定の欄・自由の数字の欄)を今の範囲に。なぞっている間も呼ぶ */
  function syncRangeText() {
    if (!song.A) return;
    rangeTextEl.textContent = rangeText();
    document.querySelectorAll('[data-range-text]').forEach((el) => { el.textContent = rangeText(); });
    document.querySelectorAll('input[data-rin]').forEach((el) => { if (el !== document.activeElement) el.value = fmt1(song.range[el.dataset.rin === 'a' ? 0 : 1]); });
  }
  function syncBar() {
    const has = !!song.A;
    syncMake();
    bar.hidden = !has;
    if (!has) return;
    const on = anyPlaying();
    playBtn.replaceChildren(icon(on ? 'pause' : 'play'));
    playBtn.setAttribute('aria-label', on ? '一時停止' : '再生');
    chorusBtn.hidden = firstChorus() == null || song.scout;
    const free = fixedLen() == null;
    targetSeg.hidden = !free;
    targetSeg.querySelectorAll('button').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.v === song.target)));
    syncRangeText();
  }
  function syncTime() {
    if (!song.A) return;
    // 試聴している間は、時間の所を札に替える(行の幅を変えないように、サビの手前へも隠す)
    scoutEl.hidden = !song.scout; timeEl.hidden = song.scout;
    if (song.scout) scoutEl.textContent = `範囲の外を試聴中・曲の ${fmt1(scout.now())}`;
    else timeEl.textContent = `${fmt1(player.now())} / ${fmt1(rangeLen())}`;
    rangeCv.setAttribute('aria-valuemax', rangeLen().toFixed(1)); rangeCv.setAttribute('aria-valuenow', player.now().toFixed(1)); rangeCv.setAttribute('aria-valuetext', fmt1(player.now()));
    wholeCv.setAttribute('aria-valuemax', song.A.dur.toFixed(1)); wholeCv.setAttribute('aria-valuenow', song.range[0].toFixed(1)); wholeCv.setAttribute('aria-valuetext', rangeText());
  }
  document.addEventListener('keydown', (e) => {
    if (e.key !== ' ' || e.repeat || !song.A) return;
    if (e.target.closest && e.target.closest('input, textarea, select, button, [contenteditable], summary')) return;
    e.preventDefault(); togglePlay();
  });

  /* ---- 段を描く ---- */
  function fitCv(c) {
    const r = c.getBoundingClientRect(), dpr = Math.min(2, window.devicePixelRatio || 1), w = Math.round(r.width * dpr), hh = Math.round(r.height * dpr);
    if (w && (c.width !== w || c.height !== hh)) { c.width = w; c.height = hh; }
    const g = c.getContext('2d'); g.setTransform(dpr, 0, 0, dpr, 0, 0); g.clearRect(0, 0, r.width, r.height);
    return { g, w: r.width, h: r.height };
  }
  const peakAt = (P, i, n) => { const a = Math.floor(i / n * P.length), b = Math.max(a + 1, Math.floor((i + 1) / n * P.length)); let m = 0; for (let j = a; j < b; j++) m = Math.max(m, P[j]); return m; };
  function rrect(g, x, y, w, hh, r) { g.beginPath(); g.roundRect(x, y, Math.max(0, w), hh, Math.min(r, Math.max(0, w) / 2)); }
  /** 上の段: 範囲の中の x(css px)と秒(曲の中) */
  const rangeX = (t, w) => SP + (t - song.range[0]) / rangeLen() * (w - SP * 2);
  const rangeT = (x, w) => song.range[0] + clamp((x - SP) / (w - SP * 2), 0, 1) * rangeLen();
  const wholeX = (t, w) => SP + t / song.A.dur * (w - SP * 2);
  const wholeT = (x, w) => clamp((x - SP) / (w - SP * 2), 0, 1) * song.A.dur;
  const editable = (bd, w) => bd.on && rangeX(bd.b, w) - rangeX(bd.a, w) >= 32;   // 細い帯(32px 未満)は端をずらせない(入・切だけ)
  let hot = null;   // なぞっている物(描くときに強める){ kind: 'edge' | 'band' | 'a' | 'b' | 'body', ref, side }
  function drawStrips() {
    if (!song.A || bar.hidden) return;
    drawRange(); drawWhole();
  }
  function drawRange() {
    const { g, w } = fitCv(rangeCv), A = song.A, [ra, rb] = song.range, len = rb - ra, spotOn = !!ed.state.fx.spot;
    // 帯の列の地
    g.fillStyle = 'rgba(30,20,60,.06)'; rrect(g, SP, BAND.y - 2, w - SP * 2, BAND.h + 4, 6); g.fill();
    g.font = '700 10px "Noto Sans JP", sans-serif'; g.textBaseline = 'middle';
    for (const bd of song.bands ? song.bands.bands : []) {
      const x0 = rangeX(bd.a, w), x1 = rangeX(bd.b, w), isHot = hot && hot.ref === bd.ref;
      if (bd.on) {
        g.globalAlpha = (spotOn ? 1 : 0.4) * (bd.k < 1 ? 0.72 : 1);
        g.fillStyle = AMBER; rrect(g, x0, BAND.y, x1 - x0, BAND.h, 4); g.fill();
        if (isHot) { g.lineWidth = 2; g.strokeStyle = INK; g.stroke(); }
        g.fillStyle = '#4a3000';
        if (x1 - x0 > 46) { g.textAlign = 'left'; g.fillText('サビ', x0 + 18, BAND.y + BAND.h / 2 + 0.5); }
        if (editable(bd, w)) {   // 端の取っ手(ずらせる端だけ)
          g.fillStyle = 'rgba(74,48,0,.55)';
          if (bd.a > ra + 0.05) g.fillRect(x0 + 4, BAND.y + 3, 2, BAND.h - 6);
          if (bd.b < rb - 0.05) g.fillRect(x1 - 6, BAND.y + 3, 2, BAND.h - 6);
        }
      } else {   // 外したサビ(押すと戻る)
        g.globalAlpha = spotOn ? 1 : 0.5; g.setLineDash([4, 3]); g.lineWidth = 1.5; g.strokeStyle = isHot ? INK : AMBER;
        rrect(g, x0 + 0.75, BAND.y + 0.75, x1 - x0 - 1.5, BAND.h - 1.5, 4); g.stroke(); g.setLineDash([]);
      }
      g.globalAlpha = 1;
    }
    // 範囲の波形(弾いた所は濃く)と、フェードの音量の線
    const P = TuneAudio.rangePeaks(A, ra, rb), n = Math.max(24, Math.floor((w - SP * 2) / 3)), bw = (w - SP * 2) / n, cy = WAVE.y + WAVE.h / 2;
    const cur = song.scout ? -1 : player.now() / len;
    for (let i = 0; i < n; i++) {
      const v = peakAt(P, i, n), bh = Math.max(2, v * (WAVE.h - 4));
      g.fillStyle = (i + 0.5) / n <= cur ? PRI : GREY;
      g.fillRect(SP + i * bw + 0.5, cy - bh / 2, Math.max(1, bw - 1), bh);
    }
    const F = fadesNow();
    for (const [k, fl] of [['a', F.a], ['b', F.b]]) {
      if (fl <= GUARD) continue;
      const pts = [];
      for (let i = 0; i <= 24; i++) { const t = k === 'a' ? fl * i / 24 : len - fl + fl * i / 24; pts.push([rangeX(ra + t, w), WAVE.y + WAVE.h * (1 - TuneAudio.gainAt(t, len, F))]); }
      g.beginPath(); g.moveTo(pts[0][0], WAVE.y); pts.forEach(([x, y]) => g.lineTo(x, y)); g.lineTo(pts[pts.length - 1][0], WAVE.y); g.closePath();
      g.fillStyle = 'rgba(244,243,248,.78)'; g.fill();
      g.beginPath(); pts.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y))); g.lineWidth = 1.5; g.strokeStyle = 'rgba(28,29,32,.55)'; g.stroke();
    }
    if (!song.scout) {   // 再生位置
      const x = SP + clamp(cur, 0, 1) * (w - SP * 2);
      g.fillStyle = INK; g.fillRect(x - 1, BAND.y - 3, 2, WAVE.y + WAVE.h - BAND.y + 3);
      g.beginPath(); g.moveTo(x - 5, BAND.y - 5); g.lineTo(x + 5, BAND.y - 5); g.lineTo(x, BAND.y + 1); g.closePath(); g.fill();
    }
  }
  function drawWhole() {
    const { g, w, h: hh } = fitCv(wholeCv), A = song.A, [ra, rb] = song.range, x0 = wholeX(ra, w), x1 = wholeX(rb, w);
    const P = TuneAudio.rangePeaks(A, 0, A.dur), n = Math.max(24, Math.floor((w - SP * 2) / 3)), bw = (w - SP * 2) / n, top = 5, H = hh - 14, cy = top + H / 2;
    // 範囲の枠(中を薄く塗る)
    g.fillStyle = 'rgba(109,93,252,.12)'; rrect(g, x0, top - 2, x1 - x0, H + 4, 5); g.fill();
    for (let i = 0; i < n; i++) {
      const t = (i + 0.5) / n * A.dur, v = peakAt(P, i, n), bh = Math.max(2, v * (H - 6));
      g.fillStyle = t >= ra && t <= rb ? 'rgba(109,93,252,.9)' : GREY;
      g.fillRect(SP + i * bw + 0.5, cy - bh / 2, Math.max(1, bw - 1), bh);
    }
    g.lineWidth = 2; g.strokeStyle = PRI; rrect(g, x0, top - 2, x1 - x0, H + 4, 5); g.stroke();
    // サビの場所(曲全体。ここでは直せない)
    const base = song.hand ? song.hand.filter((x) => x.on).map((x) => [x.a, x.b]) : A.fr.auto.map(([x, y]) => [x / FPS, y / FPS]);
    g.fillStyle = AMBER; for (const [a, b] of base) g.fillRect(wholeX(a, w), hh - 6, Math.max(2, wholeX(b, w) - wholeX(a, w)), 3);
    // 両端の取っ手(全体と自由のとき。枠の外側に出して、細い枠でも両端が重ならないように)。± で動かす端は塗る
    if (fixedLen() == null) {
      for (const [side, x] of [['a', x0 - 10], ['b', x1]]) {
        const on = song.target === side || (hot && hot.kind === side);
        g.fillStyle = on ? PRI : '#fff'; g.strokeStyle = PRI; g.lineWidth = 1.5;
        rrect(g, x + 0.75, top + 2, 9.5, H - 4, 3); g.fill(); g.stroke();
        g.fillStyle = on ? '#fff' : PRI; g.fillRect(x + 4, cy - 5, 1.2, 10); g.fillRect(x + 6.2, cy - 5, 1.2, 10);
      }
    }
    // 今の位置(試聴している所も)
    if (song.scout || anyPlaying() || player.now() > 0) { const x = wholeX(pos(), w); g.fillStyle = INK; g.fillRect(x - 1, 1, 2, hh - 8); }
  }

  /* ---- 段をなぞる ---- */
  const local = (c, e) => { const r = c.getBoundingClientRect(); return { x: e.clientX - r.left, y: e.clientY - r.top, w: r.width }; };
  function showTip(c, x, text) {
    tip.hidden = false; tip.textContent = text;
    const box = tip.parentElement.getBoundingClientRect(), r = c.getBoundingClientRect();
    tip.style.left = clamp(r.left - box.left + x, 30, box.width - 30) + 'px';
    tip.style.top = (r.top - box.top - 4) + 'px';
  }
  const hideTip = () => { tip.hidden = true; };
  /** 上の段の帯に当たったか。端(ずらせる帯だけ)→ 帯の中、の順 */
  function hitBand(x, w, touch) {
    const B = song.bands ? song.bands.bands : [], [ra, rb] = song.range, reach = touch ? 12 : 8;
    for (const bd of B) {
      if (!editable(bd, w)) continue;
      const x0 = rangeX(bd.a, w), x1 = rangeX(bd.b, w);
      if (bd.a > ra + 0.05 && Math.abs(x - x0) <= reach) return { bd, side: 'a' };
      if (bd.b < rb - 0.05 && Math.abs(x - x1) <= reach) return { bd, side: 'b' };
    }
    const bd = B.find((b) => x >= rangeX(b.a, w) - 2 && x <= rangeX(b.b, w) + 2);
    return bd ? { bd } : null;
  }
  /** なぞりの始まりを決める共通の形: 指は横に 5px 動くまで待ち、縦に動いたらやめる(スクロールに任せる)。マウスは now = true ならすぐ始める */
  function dragger(c, o) {
    let d = null;
    c.addEventListener('pointerdown', (e) => {
      if (!song.A || e.button) return;
      const p = local(c, e);
      d = { id: e.pointerId, p0: p, touch: e.pointerType !== 'mouse', go: false, st: o.down(p, e.pointerType !== 'mouse') };
      if (!d.st) { d = null; return; }
      c.setPointerCapture(e.pointerId);
      if (!d.touch && d.st.now) { d.go = true; o.start(d.st, p); }
    });
    c.addEventListener('pointermove', (e) => {
      const p = local(c, e);
      if (!d) { if (o.hover) o.hover(p); return; }
      if (!d.go) {
        const dx = p.x - d.p0.x, dy = p.y - d.p0.y;
        if (Math.abs(dx) < 5) { if (d.touch && Math.abs(dy) > 8) d = null; return; }
        if (d.touch && Math.abs(dy) > Math.abs(dx)) { d = null; return; }
        d.go = true; o.start(d.st, d.p0);
      }
      o.move(d.st, p);
    });
    const up = (e, cancel) => {
      if (!d) return;
      const p = local(c, e), st = d.st, went = d.go; d = null; hot = null; hideTip();
      if (cancel) { if (o.cancel) o.cancel(st); }
      else if (went) o.end(st, p); else o.tap(st, p);
      drawStrips();
    };
    c.addEventListener('pointerup', (e) => up(e, false));
    c.addEventListener('pointercancel', (e) => up(e, true));
  }
  /* 上の段: 帯の列 = 端をずらす・押して入・切・空きをなぞって足す。波形 = 押す・なぞると再生位置 */
  dragger(rangeCv, {
    down(p, touch) {
      // 帯の端も空きも、5px 動くまでは押しただけ(押すと入・切。端の近くを押しても切り替わる)
      if (p.y < BAND.bot) { const hit = hitBand(p.x, p.w, touch); return hit && hit.side ? { kind: 'edge', hit } : hit ? { kind: 'band', hit } : { kind: 'add' }; }
      return { kind: 'seek', now: true };
    },
    start(st, p) {
      const [ra, rb] = song.range;
      if (st.kind === 'seek') { seekIn(rangeT(p.x, p.w) - ra); return; }
      if (st.kind === 'band') return;
      ensureHand();
      const H = song.hand;
      if (st.kind === 'edge') {
        const i = st.hit.bd.ref; st.i = i;
        st.lo = Math.max(ra, i > 0 ? H[i - 1].b : 0); st.hi = Math.min(rb, i < H.length - 1 ? H[i + 1].a : song.A.dur);
        hot = { kind: 'edge', ref: i };
        return;
      }
      // 足す: 押した所を含む空きの中でだけ伸ばす(ほかの帯と重ならない)
      const t0 = r1(rangeT(p.x, p.w));
      let lo = ra, hi = rb, at = H.length;
      H.forEach((x, i) => { if (x.b <= t0) lo = Math.max(lo, x.b); if (x.a >= t0) { hi = Math.min(hi, x.a); at = Math.min(at, i); } });
      H.splice(at, 0, { a: t0, b: t0, k: 1, on: true, auto: false });
      Object.assign(st, { i: at, t0, lo, hi });
      hot = { kind: 'edge', ref: at };
    },
    move(st, p) {
      const t = rangeT(p.x, p.w);
      if (st.kind === 'seek') { seekIn(t - song.range[0]); showTip(rangeCv, p.x, fmt1(t - song.range[0])); return; }
      if (st.kind === 'band' || st.i == null) return;
      const x = song.hand[st.i];
      if (st.kind === 'edge') { if (st.hit.side === 'a') x.a = clamp(r1(t), st.lo, x.b - 1); else x.b = clamp(r1(t), x.a + 1, st.hi); }
      else { const u = clamp(r1(t), st.lo, st.hi); x.a = Math.min(st.t0, u); x.b = Math.max(st.t0, u); }
      showTip(rangeCv, rangeX(st.kind === 'edge' && st.hit.side === 'a' ? x.a : st.kind === 'edge' ? x.b : t, p.w), `サビ ${fmt1(x.a - song.range[0])}〜${fmt1(x.b - song.range[0])}`);
      chorusChanged(false);
    },
    end(st) {
      if (st.kind === 'seek') return;
      if (st.kind === 'add' && st.i != null) {
        const x = song.hand[st.i];
        if (x.b - x.a < 1) { song.hand.splice(st.i, 1); U.toast('サビは 1 秒より長くなぞって足してください'); }
      }
      chorusChanged(true);
    },
    tap(st, p) {
      if (st.kind === 'seek') { seekIn(rangeT(p.x, p.w) - song.range[0]); return; }
      if (st.kind === 'band' || st.kind === 'edge') { toggleBand(st.hit.bd); return; }
      U.toast('サビを足すときは、この列を横になぞってください');
    },
    cancel(st) { if (st.kind === 'add' && st.i != null) song.hand.splice(st.i, 1); if (st.kind !== 'seek' && st.kind !== 'band') chorusChanged(true); },
    hover(p) {
      let cur = 'pointer';
      if (p.y < BAND.bot) { const hit = hitBand(p.x, p.w, false); cur = hit && hit.side ? 'col-resize' : hit ? 'pointer' : 'copy'; }
      rangeCv.style.cursor = cur;
    }
  });
  /* 下の段: 枠をなぞると滑らせる・取っ手で伸び縮み(全体と自由)・押すとそこから聞く(範囲は動かさない) */
  function hitWhole(x, w) {
    const [ra, rb] = song.range, x0 = wholeX(ra, w), x1 = wholeX(rb, w);
    if (fixedLen() == null) { if (Math.abs(x - (x0 - 5)) <= 11) return 'a'; if (Math.abs(x - (x1 + 5)) <= 11) return 'b'; }
    const half = Math.max((x1 - x0) / 2, 22), mid = (x0 + x1) / 2;   // 細い枠でも当たりは 44px
    return Math.abs(x - mid) <= half ? 'body' : 'out';
  }
  dragger(wholeCv, {
    down(p) { return { kind: hitWhole(p.x, p.w), r0: song.range.slice(), x0: p.x }; },
    start(st) {
      if (st.kind === 'a' || st.kind === 'b') { song.target = st.kind; hot = { kind: st.kind }; syncBar(); }
    },
    move(st, p) {
      const t = wholeT(p.x, p.w);
      if (st.kind === 'body') slideTo(st.r0[0] + (t - wholeT(st.x0, p.w)), { live: true });
      else if (st.kind === 'a') setStart(t, { live: true });
      else if (st.kind === 'b') setEnd(t, { live: true });
      else return;
      const x = (wholeX(song.range[0], p.w) + wholeX(song.range[1], p.w)) / 2;
      showTip(wholeCv, x, `${fmt1(song.range[0])}〜${fmt1(song.range[1])}`);
    },
    end(st) {   // 離したら決める。鳴っていたら新しい範囲の頭から鳴らし直す
      if (st.kind === 'out') return;
      if ((st.kind === 'a' || st.kind === 'b') && song.len === 'full' && (song.range[0] !== st.r0[0] || song.range[1] !== st.r0[1])) song.len = 'free';
      const was = anyPlaying();
      stopAll(); song.scout = false; commitRange();
      if (was) player.play();
    },
    tap(st, p) { listenAt(wholeT(p.x, p.w)); },
    hover(p) { const k = hitWhole(p.x, p.w); wholeCv.style.cursor = k === 'a' || k === 'b' ? 'ew-resize' : k === 'body' && fixedLen() != null ? 'grab' : 'pointer'; }
  });
  /* キーボード: 上の段は ←→ で 1 秒(Shift で 5 秒)動く。下の段は ←→ で ± 1 秒(Shift で 0.1 秒) */
  rangeCv.addEventListener('keydown', (e) => {
    if (!song.A) return;
    const d = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0;
    if (e.key === 'Home') { e.preventDefault(); seekIn(0); return; }
    if (!d) return;
    e.preventDefault(); seekIn(player.now() + d * (e.shiftKey ? 5 : 1));
  });
  wholeCv.addEventListener('keydown', (e) => {
    if (!song.A) return;
    const d = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0;
    if (!d) return;
    e.preventDefault(); if (nudgeOnce(d * (e.shiftKey ? 0.1 : 1))) commitRange();
  });

  let progEl = null;
  function progress() { if (progEl && song.busy) progEl.style.setProperty('--p', Math.round(song.busy.p * 100) + '%'); }
  function renderGuide() {
    progEl = null;
    const btn = (label, fn, cls, ic) => h('button.btn.btn-sm' + (cls || '.btn-outline'), { type: 'button', onclick: fn }, ic && icon(ic, 15), label);
    let card = null;
    if (song.busy) {
      progEl = h('span.tune-prog', h('i'));
      card = h('div.tune-card', h('p', h('b', song.busy.label + '…'), '曲の長さによっては、少し時間がかかります。'), progEl);
      progress();
    } else if (song.err) {
      card = h('div.tune-card.is-err', h('p', h('b', song.err)), h('div.tune-btns', btn('曲を選ぶ', pickSong, '.btn-primary', 'music')));
    } else if (song.demo) {
      card = h('div.tune-card.is-sample',
        h('p', h('b', '見本を表示しています'), 'このページの中で合成した曲と、描いた架空の写真です。自分の曲を選ぶと見本は消えます。見本のままは書き出せません。'),
        h('div.tune-btns', btn('自分の曲を選ぶ', pickSong, '.btn-primary', 'music'), btn('見本を閉じる', closeDemo, '.btn-ghost')));
    } else if (!song.A) {
      const last = ed.state.lastSong;
      card = h('div.tune-card',
        h('p', h('b', '曲を選ぶと、プレビューが曲に合わせて動きます'), '15 分までの MP3・M4A・WAV を選ぶか、ここへドラッグしてください。',
          last && last.name ? ` 前に使った曲: ${last.name}（${fmt(last.dur)}）` : ''),
        h('div.tune-btns', btn('曲を選ぶ', pickSong, '.btn-primary', 'music'), btn('見本を見る', openDemo, '.btn-outline', 'eye')));
    }
    guide.replaceChildren(...(card ? [card] : []));
    syncMake();
  }

  /* ================================================================ 設定の欄 */
  const side = $('side');
  const makeBtn = h('button.btn.btn-primary.btn-sm.tune-make', { type: 'button', onclick: () => videoDialog() }, icon('video', 15), '動画を作る');
  const sideTop = h('div.tune-side-top', ed.statusEl, h('span.kit-spacer'), makeBtn, ed.fileMenu({ resetLabel: '最初に戻す', resetHint: '見た目・字・絵をすべて消して、初めの状態に戻します' }));
  /** 「動画を作る」を押せるか(曲を選んでいて、見本でなく、読み込み中でない)。押せない理由は title に */
  function syncMake() {
    const why = song.busy ? '曲を読み込んでいます' : song.demo ? '見本のままは書き出せません。自分の曲を選んでください' : !song.A ? '曲を選ぶと作れます' : '';
    makeBtn.disabled = !!why;
    makeBtn.title = why || '使う範囲の曲を入れた MP4 を作ります';
  }
  const sideBody = h('div.tune-side-body');
  side.append(sideTop, sideBody);
  /* 狭い画面(1 列)では設定の欄が画面の下に回り「動画を作る」が遠くなるので、この帯を画面の上へ移して上に貼り付ける */
  const work = stage.parentNode;
  function placeTop() {
    if (narrow.matches) { if (sideTop.parentNode !== work) work.insertBefore(sideTop, stage); }
    else if (sideTop.parentNode !== side) side.insertBefore(sideTop, sideBody);
  }
  placeTop();
  narrow.addEventListener('change', placeTop);

  const sec = (title, ...kids) => h('section.tune-sec', h('h2', title), ...kids);
  const field = (label, control, hint) => h('div.field', h('label', label, hint && h('small', hint)), control);
  /** 区切りの札。o.off(v) が理由の文を返す札は押せない(理由は title に) */
  function seg(label, items, cur, onPick, o) {
    const g = h('div.seg', { role: 'group', 'aria-label': label });
    items.forEach(([v, t]) => {
      const why = o && o.off ? o.off(v) : '';
      const b = h('button', { type: 'button', 'aria-pressed': String(v === cur), disabled: !!why, title: why || null }, t);
      b.addEventListener('click', () => { g.querySelectorAll('button').forEach((x) => x.setAttribute('aria-pressed', String(x === b))); onPick(v); });
      g.append(b);
    });
    return g;
  }
  /** 札の並び。items = [[値, 中身(Node の配列), title?]] */
  function opts(label, items, cur, onPick, cls, o) {
    const g = h('div.tune-opts' + (cls || ''), { role: 'group', 'aria-label': label });
    items.forEach(([v, kids, title]) => g.append(h('button.tune-opt', { type: 'button', 'aria-pressed': String(v === cur), title: title || null, disabled: !!(o && o.disabled), onclick: () => onPick(v) }, kids)));
    return g;
  }
  function radios(name, label, items, cur, onPick) {
    return h('div.tune-radios', { role: 'radiogroup', 'aria-label': label }, items.map(([v, t, small]) => h('label',
      h('input', { type: 'radio', name, value: v, checked: v === cur, onchange: (e) => { if (e.target.checked) onPick(v); } }),
      h('span', t), small && h('small', small))));
  }
  const check = (label, on, onChange) => h('label.check', h('input', { type: 'checkbox', checked: on, onchange: (e) => onChange(e.target.checked) }), h('span', label));
  /** 色の丸。押すと色を選ぶ(画像からスポイトも)。reset があれば「戻す」 */
  function colorChip(label, value, onPick, o) {
    o = o || {};
    return h('div.tune-color',
      h('button.tune-chip', { type: 'button', style: { '--sw': value }, title: `${label}の色を選ぶ`, 'aria-label': `${label}の色を選ぶ`, disabled: !!o.disabled,
        onclick: async () => { const v = await Ed.pickColor({ value, title: `${label}の色`, sources: ed.images() }); if (v) onPick(v); } }),
      h('span', label),
      o.reset && h('button.btn.btn-ghost', { type: 'button', disabled: !o.canReset, onclick: o.reset, title: '色の型の色に戻します' }, '戻す'));
  }
  const setPanel = (p, v) => ed.set(p, v, { panel: true });

  let songSec = null;   // 「曲」の節(範囲を変えたら、この節だけ作り直す)
  function secSong() {
    const A = song.A;
    songSec = sec('曲',
      A ? h('div.tune-song', icon('music', 20), h('div', h('b', song.demo ? '見本の曲（デモ）' : A.name), h('small', `長さ ${fmt1(A.dur)}`)))
        : h('p.tune-note', '曲はまだ選んでいません。画面の下の「曲を選ぶ」を押すか、作業台へドラッグして入れます。'),
      h('div.tune-row',
        h('button.btn.btn-sm' + (A && !song.demo ? '.btn-outline' : '.btn-primary'), { type: 'button', onclick: pickSong }, icon('music', 15), A && !song.demo ? '曲を替える' : '曲を選ぶ'),
        !A && h('button.btn.btn-outline.btn-sm', { type: 'button', onclick: openDemo }, icon('eye', 15), '見本を見る')),
      A && secRange(A),
      A && h('div.tune-col',
        h('p.tune-sub', 'サビ（スポットライト）'),
        h('p.tune-note', chorusText()),
        song.hand && h('div.tune-row', h('button.btn.btn-ghost.btn-sm', { type: 'button', onclick: resetChorus, title: '手で直したサビをすべて消して、自動で見つけた形に戻します' }, icon('undo', 15), '自動に戻す'))),
      h('p.tune-note', '市販の曲などを使うときは、動画にして載せてよいかを、曲の権利者の決まりで確かめてください。曲はこのブラウザの中だけで使い、保存も送信もしません。'));
    return songSec;
  }
  /** 使う範囲(長さの札・自由の数字の欄・フェード) */
  function secRange(A) {
    const L = fixedLen(), free = song.len === 'free', long = A.dur > MAX_RANGE;
    const lens = LENS.map(([v, t]) => [v, v === 'full' && long ? '10 分' : t]);
    const tooLong = (v) => (v !== 'full' && v !== 'free' && Number(v) >= A.dur ? '曲より長いので選べません' : '');
    const timeIn = (k) => {
      const el = h('input.tune-tin', { type: 'text', inputmode: 'decimal', value: fmt1(song.range[k === 'a' ? 0 : 1]), 'data-rin': k, 'aria-label': k === 'a' ? '使う範囲の始め' : '使う範囲の終わり', spellcheck: 'false', autocomplete: 'off' });
      el.addEventListener('change', () => {
        const t = parseTime(el.value);
        if (t == null) { U.toast('「1:02.4」のように、分:秒で書いてください', 'error'); el.value = fmt1(song.range[k === 'a' ? 0 : 1]); return; }
        stopAll(); song.scout = false; song.target = k;
        if (k === 'a') setStart(t); else setEnd(t);
      });
      el.addEventListener('keydown', (e) => { if (e.key === 'Enter' && !e.isComposing) el.blur(); });
      return el;
    };
    const notes = [];
    if (L) notes.push('画面の下の「曲全体」の段で枠をなぞると、長さを保ったまま範囲を動かせます。');
    else if (free) notes.push('範囲は「曲全体」の段の枠の両端をなぞるか、数字を書いて決めます。± は「始め」「終わり」で選んだ端を動かします。');
    else notes.push('曲をすべて使います。短くするときは長さを選ぶか、聞きながら「ここから」「ここまで」を押します。');
    if (long) notes.push('曲が 10 分より長いので、使う範囲は 10 分までです。');
    else if (LENS.some(([v]) => tooLong(v))) notes.push('曲より長い長さは選べません。');
    const fadeOff = (edge) => (v) => (edge && v !== 0 ? (edge === 'a' ? '範囲の始めが曲の頭なので、フェードしません' : '範囲の終わりが曲の終わりなので、フェードしません') : '');
    const setFade = (k) => (v) => { song.fade[k] = v; player.setFade(fadesNow()); remember(); drawStrips(); renderSongSec(); };
    const fnotes = [atHead() && '始めは曲の頭なので、フェードしません。', atTail() && '終わりは曲の終わりなので、フェードしません。'].filter(Boolean);
    return h('div.tune-col',
      h('p.tune-sub', '使う範囲', song.restored && h('span.tune-badge', '前回の範囲')),
      field('長さ', seg('長さ', lens, song.len, pickLen, { off: tooLong })),
      free && h('div.grid-2.tune-tins', field('始め', timeIn('a')), field('終わり', timeIn('b'))),
      h('p.tune-range', { 'data-range-text': '' }, rangeText()),
      h('p.tune-note', notes.join('')),
      IS_PHONE && rangeLen() > 300 && h('p.tune-note.is-warn', 'スマホでは、5 分を超える範囲の書き出しに時間がかかります。'),
      field('フェード（音だけ）', h('div.tune-fades',
        h('div.tune-fade', h('span', '始め'), seg('始めのフェード', FADES, atHead() ? 0 : song.fade.a, setFade('a'), { off: fadeOff(atHead() && 'a') })),
        h('div.tune-fade', h('span', '終わり'), seg('終わりのフェード', FADES, atTail() ? 0 : song.fade.b, setFade('b'), { off: fadeOff(atTail() && 'b') })))),
      fnotes.length ? h('p.tune-note', fnotes.join('')) : null);
  }
  function renderSongSec() {
    if (!songSec || !songSec.isConnected) return;
    const old = songSec, n = secSong();
    old.replaceWith(n); U.hydrateIcons(n);
  }
  function secLayout(s) {
    return sec('組み方',
      opts('組み方', DESIGNS.map(([id, name, d]) => [id, [h('span.id', id), h('span', h('b', name), h('small', d))]]), s.design, (v) => { setPanel('design', v); fitStage(); }),
      field('形', opts('形', RATIOS.map(([r, name, use, w, hh]) => [r, [h('i.tune-shape', { style: { width: w + 'px', height: hh + 'px' } }), h('span', h('b', name), h('small', `${r}・${use}`))]]), s.ratio, (v) => { setPanel('ratio', v); fitStage(); }, '.three')),
      h('p.tune-note', '組み方と形を変えても、色・字・絵はそのままです。'));
  }
  function secPics(s) {
    const colorLab = s.labelMode === 'color' && s.disc !== 'split';
    const row = (kind, title, col, round) => {
      const v = s[kind], has = !!(v && v.src), dim = kind === 'label' && colorLab;
      return h('div.tune-pic' + (dim ? '.is-dim' : ''),
        h('span.thumb' + (has ? '.has' : '') + (round ? '.round' : ''), { style: has ? { backgroundImage: `url("${v.src}")`, backgroundPosition: `${num(v.fx, 0.5) * 100}% ${num(v.fy, 0.5) * 100}%` } : null }),
        h('div', h('b', h('i.tune-key' + (round ? '.round' : ''), { style: { color: col } }), title),
          h('small.hint', dim ? 'いまは色のラベルなので使っていません' : has ? '画面の絵をドラッグすると、見せる所を動かせます' : kind === 'art' ? '横長・縦長のどちらでも入ります' : '真ん中を丸く切り抜き、盤と一緒に回ります')),
        h('div.tune-row',
          h('button.btn.btn-outline.btn-sm', { type: 'button', onclick: () => pickPic(kind) }, has ? '替える' : '選ぶ'),
          has && h('button.btn.btn-ghost.btn-sm', { type: 'button', onclick: () => removePic(kind) }, '外す')));
    };
    return sec('絵',
      row('art', '大きな絵', SLOT.art[1], false),
      row('label', 'ラベルの絵', SLOT.label[1], true),
      check('絵を入れた後も、入る場所を枠で示す', !!s.showSlots, (v) => ed.set('showSlots', v)),
      h('p.tune-note', '絵は画面の枠を押しても選べます。枠は画面に出るだけで、動画には入りません。'));
  }
  function secDisc(s) {
    const T = themeOf(theme0(), optsOf(false)), split = s.disc === 'split', colorLab = s.labelMode === 'color' && !split;
    const sa = s.split ? s.split.a : T.c1, sb = s.split ? s.split.b : T.c2;
    const ra = s.ring ? s.ring.a : T.c1, rb = s.ring ? (s.ring.one ? s.ring.a : s.ring.b) : T.c2, one = !!(s.ring && s.ring.one);
    const setRing = (k, v) => setPanel('ring', Object.assign({ a: ra, b: rb, one }, s.ring || {}, { [k]: v }));
    return sec('盤',
      opts('盤', DISCS.map(([id, name]) => [id, [h('span.tune-sw.disc', id === 'split' ? [h('i', { style: { background: sa } }), h('i', { style: { background: sb } })] : h('i', { style: { background: T.disc } })), h('b', name)]]), s.disc, (v) => setPanel('disc', v)),
      split && h('div.tune-col',
        h('p.tune-sub', '二色の盤の色'),
        h('div.tune-colors',
          colorChip('左半分', sa, (v) => setPanel('split', { a: v, b: sb })),
          colorChip('右半分', sb, (v) => setPanel('split', { a: sa, b: v }))),
        h('div.tune-row', h('button.btn.btn-ghost.btn-sm', { type: 'button', disabled: !s.split, onclick: () => setPanel('split', null) }, '色の型に戻す'),
          h('small.hint', s.split ? '選んだ色で描いています。色の型を変えても、この 2 色のままです。' : 'いまは色の型の一人目・二人目の色です。'))),
      !split && field('ラベル', seg('ラベル', LMODES, colorLab ? 'color' : 'art', (v) => setPanel('labelMode', v))),
      h('div.tune-col',
        h('p.tune-sub', colorLab ? 'ラベルの色（左半分・右半分。題と名前を白か墨で刷ります）' : 'ラベルのふちの色（絵のまわりの細い輪。左半分・右半分）'),
        h('div.tune-colors',
          colorChip('色 1', ra, (v) => setRing('a', v)),
          colorChip('色 2', rb, (v) => setRing('b', v), { disabled: one })),
        h('div.tune-row',
          check('1 色にする', one, (v) => setRing('one', v)),
          h('button.btn.btn-ghost.btn-sm', { type: 'button', disabled: !s.ring, onclick: () => setPanel('ring', null) }, '色の型に戻す')),
        h('small.hint', s.ring ? '選んだ色で描いています。色の型を変えても、この色のままです。' : 'いまは色の型の一人目・二人目の色です。')));
  }
  function secColors(s) {
    const C = s.colors, T = themeOf(theme0(), optsOf(false)), wm = C.waveMode || 'name';
    const setC = (k, v) => { if (v == null) delete C[k]; else C[k] = v; ed.dirty(); renderPanel(); changed(); };
    const notes = [];
    if (T.near.length) notes.push(`${T.near.map((k) => NEAR[k]).join('・')}の色は地の色に近いので、見えるように字の色へ少し寄せて描いています。`);
    else if (C.bg && !C.ink) notes.push('題の字は地の色に合わせて白か墨を選んでいます。');
    if (wm === 'label') notes.push(s.ring ? '波形は「盤」のラベルのふちの色 1・色 2 で描いています。' : 'いまはラベルのふちが一人目・二人目の色なので、名前と同じ色です。「盤」でふちの色を変えると、波形も変わります。');
    return sec('色',
      opts('色の型', THEMES.map((t) => [t.id, [h('span.tune-sw', h('i', { style: { background: t.bg } }), h('i', { style: { background: t.c1 } }), h('i', { style: { background: t.c2 } })), h('b', t.name)]]), s.theme, (v) => setPanel('theme', v)),
      h('p.tune-sub', '色の型の上に、自分で決めた色を重ねる'),
      h('div.tune-colors', COLOR_KEYS.map(([k, label]) => colorChip(label, C[k] || T[k], (v) => setC(k, v), { reset: () => setC(k, null), canReset: !!C[k] }))),
      field('波形の色', seg('波形の色', WMODES, wm, (v) => {
        if (v === 'name') delete C.waveMode; else C.waveMode = v;
        if (v === 'own' && !C.wave) C.wave = { a: T.c1, b: T.c2 };
        ed.dirty(); renderPanel(); changed();
      })),
      wm === 'own' && h('div.tune-colors',
        colorChip('波形の始め', C.wave ? C.wave.a : T.c1, (v) => setC('wave', { a: v, b: C.wave ? C.wave.b : T.c2 })),
        colorChip('波形の終わり', C.wave ? C.wave.b : T.c2, (v) => setC('wave', { a: C.wave ? C.wave.a : T.c1, b: v }))),
      notes.length ? h('p.tune-note', notes.join('')) : null);
  }
  let gfMsg = null;   // 貼った書体の知らせ { cls, text }(欄を作り直しても残す)
  const fontGroup = { font: null, nameFont: null };   // 開いている書体の種類(題・名前ごと。無ければ選んでいる書体の種類)
  /* 札の見本の字を描くための書体の CSS。種類ごとに 1 本(太さは普通だけ)。字の分割ファイルは、札に出ている字の分だけブラウザが読む(題や名前の字は送らない) */
  const previewed = new Set();
  function previewCss(families) {
    if (!families.length) return;
    const url = 'https://fonts.googleapis.com/css2?' + families.map((f) => 'family=' + encodeURIComponent(f).replace(/%20/g, '+')).join('&') + '&display=swap';
    if (previewed.has(url)) return;
    previewed.add(url);
    document.head.append(h('link', { rel: 'stylesheet', href: url }));
  }
  /** 札の見本の字。題の札は題、名前の札は名前(空なら仮の字。長い物は頭だけ) */
  function fontSample(key) {
    const O = optsOf(true).text, v = key === 'nameFont' ? ([O.n1, O.n2].filter((x) => String(x).trim()).join(' & ') || 'Name & Name') : (O.title || 'Song Title');
    return [...v].length > 16 ? [...v].slice(0, 15).join('') + '…' : v;
  }
  const refreshSamples = (key) => sideBody.querySelectorAll(`.tune-fonts[data-for="${key}"] b`).forEach((b) => { b.textContent = fontSample(key); });
  function fontGrid(group, key) {
    const s = ed.state, cur = fontOf(s.text[key]).family;
    const list = group === 'pasted' ? s.gfonts.map((p) => ({ family: p.name, one: p.one })) : (FONT_GROUPS.find((g) => g.id === group) || FONT_GROUPS[0]).fonts;
    previewCss(list.map((f) => f.family));
    return h('div.tune-fonts' + (group === 'script' ? '.script' : ''), { role: 'group', 'aria-label': key === 'nameFont' ? '名前の書体' : '題の書体', 'data-for': key },
      list.map((f) => h('button', { type: 'button', 'aria-pressed': String(f.family === cur), title: f.family + (key === 'font' && f.one ? '（太さは普通だけ）' : ''), onclick: () => pickFont(f.family, false, key) },
        h('b', { style: { fontFamily: `"${f.family}", serif` } }, fontSample(key)), h('small', f.family))));
  }
  /** 書体の札の一式(種類のタブと札)。key = 'font'(題)か 'nameFont'(名前) */
  function fontPicker(key) {
    const s = ed.state, cur = fontOf(s.text[key]);
    const groups = FONT_GROUPS.map((g) => [g.id, g.label]).concat(s.gfonts.length ? [['pasted', '貼った書体']] : []);
    if (!groups.some(([id]) => id === fontGroup[key])) fontGroup[key] = null;
    const group = fontGroup[key] || cur.group, gridBox = h('div', fontGrid(group, key));
    return h('div.tune-col', seg(key === 'nameFont' ? '名前の書体の種類' : '題の書体の種類', groups, group, (v) => { fontGroup[key] = v; gridBox.replaceChildren(fontGrid(v, key)); }), gridBox);
  }
  function pickFont(family, keepMsg, key) {
    if (!keepMsg) gfMsg = null;
    ed.set('text.' + (key || 'font'), 'google:' + family, { panel: true });
    loadFonts(true);
  }
  /** 名前を別の書体にしたときの初め: 題がセリフかサンセリフならその書体、筆記体・装飾・貼った書体なら読みやすい DM Sans */
  const nameFontStart = () => { const f = fontOf(ed.state.text.font); return 'google:' + (f.group === 'serif' || f.group === 'sans' ? f.family : 'DM Sans'); };
  function secText(s) {
    const t = s.text, cur = fontOf(t.font), ownName = !!t.nameFont;
    const input = (k, label, ph, max) => {
      const el = h('input', { type: 'text', value: t[k] || '', placeholder: ph, maxlength: max, 'aria-label': label, spellcheck: 'false' });
      el.addEventListener('input', () => { ed.set('text.' + k, el.value); loadFontsSoon(); refreshSamples(k === 'title' ? 'font' : 'nameFont'); });
      return el;
    };
    const wSel = h('select', { 'aria-label': '題の太さ', disabled: cur.one },
      cur.one ? h('option', { value: 400 }, '普通（この書体は太さが 1 つ）') : WEIGHTS.map(([w, l]) => h('option', { value: w, selected: w === num(t.w, 600) }, l)));
    wSel.addEventListener('change', () => { ed.set('text.w', Number(wSel.value)); loadFonts(true); });
    const gf = h('input', { type: 'text', placeholder: '例: Lora', autocomplete: 'off', spellcheck: 'false', 'aria-label': 'Google Fonts の書体' });
    const msg = h('p.hint.tune-msg' + (gfMsg ? '.' + gfMsg.cls : ''), gfMsg ? gfMsg.text : '上に無い書体は fonts.google.com で選んだ書体の名前か、書体のページの URL、「Get embed code」の <link> の行を貼ってください。貼った書体は題の書体になり、名前の書体でも「貼った書体」から選べます。');
    const use = () => useGoogle(gf.value, msg);
    gf.addEventListener('keydown', (e) => { if (e.key === 'Enter' && !e.isComposing) { e.preventDefault(); use(); } });
    return sec('字',
      field('題', input('title', '題', 'Song Title', 60)),
      h('div.grid-2', field('一人目', input('n1', '一人目の名前', 'Name', 30)), field('二人目', input('n2', '二人目の名前', 'Name', 30))),
      h('p.tune-note', '名前を一人分だけ書くと、その名前だけを出し、間の「&」も消えます。字は英字が主で、和字は Zen 角ゴシックで出します。題・名前の字は Google に送りません。'),
      field('題の書体', fontPicker('font')),
      field('題の太さ', wSel),
      field('名前の書体', h('div.tune-col',
        seg('名前の書体', [['same', '題と同じ'], ['own', '別に選ぶ']], ownName ? 'own' : 'same', (v) => { ed.set('text.nameFont', v === 'own' ? nameFontStart() : null, { panel: true }); loadFonts(); }),
        ownName ? h('div.tune-indent', fontPicker('nameFont')) : h('p.tune-note', '筆記体や装飾の書体で名前が読みにくいときは、「別に選ぶ」で名前だけ読みやすい書体にできます。'))),
      field('ほかの Google Fonts の書体を使う', h('div.tune-col', h('div.tune-gf', gf, h('button.btn.btn-outline.btn-sm', { type: 'button', onclick: use }, '使う')), msg)));
  }
  async function useGoogle(v, msg) {
    const name = KitFonts.parseGoogle(v), say = (cls, text) => { gfMsg = { cls, text }; msg.className = 'hint tune-msg' + (cls ? ' ' + cls : ''); msg.textContent = text; };
    if (!name) return say('is-err', '書体の名前を読み取れませんでした。fonts.google.com の書体の名前（英字）か、URL・埋め込みコードを貼ってください。');
    const known = FONT_BY.get(name) || FONT_GROUPS.flatMap((g) => g.fonts).find((f) => f.family.toLowerCase() === name.toLowerCase());
    if (known) { fontGroup.font = known.group; gfMsg = { cls: 'is-ok', text: `「${known.family}」は題の書体の「${FONT_GROUPS.find((g) => g.id === known.group).label}」にあるので、それを選びました。` }; return pickFont(known.family, true, 'font'); }
    say('', `「${name}」を読み込んでいます…`);
    const r = await KitFonts.load('google:' + name, [400], 'AaBbGg&0123');
    if (!r.ok) return say('is-err', `${r.why}。${r.hint || ''}（書体は前のままです）`);
    // 太字があるか(無い書体の題を太くすると、ブラウザが偽の太字を作るので、太さを選べなくする)。
    // 古い css の窓口は無い太さを省いて返す(css2 は無い太さで 400 を返し、コンソールにエラーが残る)
    const enc = encodeURIComponent(name).replace(/%20/g, '+');
    const bold = await fetch(`https://fonts.googleapis.com/css?family=${enc}:400,700`).then((x) => (x.ok ? x.text() : ''), () => '').then((c) => /font-weight:\s*700/.test(c));
    const s = ed.state, have = s.gfonts.find((p) => p.name === name);
    if (have) have.one = !bold; else s.gfonts.push({ name, one: !bold });
    fontGroup.font = 'pasted';
    gfMsg = { cls: 'is-ok', text: `「${name}」で題を描いています。${bold ? '' : 'この書体は太さが 1 つなので、題は普通の太さで出します。'}` };
    pickFont(name, true, 'font');
  }
  function secWave(s) {
    return sec('波形の揺れ',
      field('揺れの強さ', seg('揺れの強さ', STRS, s.wstr, (v) => ed.set('wstr', v)), '既定はふつう'),
      h('p.tune-note', '波形の棒は、全部が低音で一緒に伸び縮みします。今の位置のまわりの棒は近い物ほど低い音で揺れ、強い拍では今の位置から両側へ小さな波が走ります。'));
  }
  function secFx(s) {
    const fx = s.fx, setFx = (k, v, panel) => { fx[k] = v; ed.dirty(); if (panel) renderPanel(); changed(); };
    return sec('エフェクト',
      h('p.tune-note', 'どれも曲に合わせて動きます。最初のコマ（サムネイル）はエフェクトを入れても変わりません。'),
      h('div.tune-checks',
        check('サビでスポットライトが当たる（舞台の照明のように、光の筋が絵に差して、まわりが暗転する）', !!fx.spot, (v) => setFx('spot', v, true)),
        fx.spot && h('div.tune-spot',
          radios('spotKind', 'スポットライトの形', SPOTKINDS, s.spotKind, (v) => ed.set('spotKind', v)),
          field('まわりの暗さ', seg('まわりの暗さ', STRS, s.spotStr, (v) => ed.set('spotStr', v))),
          song.A && h('p.tune-note', chorusText(true))),
        FXS.map(([k, label]) => check(label, !!fx[k], (v) => setFx(k, v)))),
      field('地（1 つだけ）', radios('ground', '地', GROUNDS, s.ground, (v) => ed.set('ground', v))));
  }
  let posterCv = null;
  function secMotion(s) {
    posterCv = h('canvas', { 'aria-label': '書き出したときの最初のコマ' });
    posterDirty = true;
    return sec('動き',
      radios('intro', '始めの動き', INTROS, s.intro, (v) => ed.set('intro', v)),
      check('終わりに止まる（盤がゆっくり止まり、光の粒が消える）', !!s.outro, (v) => ed.set('outro', v)),
      h('div.tune-poster', h('p.tune-note', '書き出したときの最初のコマです。多くのアプリはこのコマをサムネイルにします。'), posterCv));
  }
  function drawPoster() {
    posterDirty = false;
    if (!posterCv || !posterCv.isConnected) return;
    const L = lay(), k = Math.min(300 / L.w, 220 / L.h), dpr = Math.min(2, window.devicePixelRatio || 1);
    const w = Math.round(L.w * k), hh = Math.round(L.h * k);
    posterCv.style.width = w + 'px'; posterCv.style.height = hh + 'px';
    if (posterCv.width !== Math.round(w * dpr)) { posterCv.width = Math.round(w * dpr); posterCv.height = Math.round(hh * dpr); }
    drawFrame(posterCv.getContext('2d'), posterCv.width, posterCv.height, 0, false, false);
  }

  function renderPanel() {
    const s = ed.state;
    const y = sideBody.scrollTop;
    sideBody.replaceChildren(secSong(), secLayout(s), secPics(s), secDisc(s), secColors(s), secText(s), secWave(s), secFx(s), secMotion(s));
    sideBody.scrollTop = y;
    U.hydrateIcons(sideBody);
    syncBar();
    changed();
  }

  /* ================================================================ 書き出し(段 3)
     使う範囲を 1 秒 30 コマで 1 コマずつ描き(drawFrame。画面と同じ絵)、範囲の音にフェードを掛けて AAC で入れる(Mp4.encode)。
     画質は短い辺の画素数(1080・720)。組み方の座標(16:9 = 1280×720 など)を拡大して描く(盤の層は描く倍率ごとに作るので、拡大してもぼけない)。
     最初のコマは止まった形(印は ▶)で、表紙の絵(covr)にも入れる。区切りのコマ(キーフレーム)は 2 秒ごとと、灯りが開き切ったコマ */
  const QUALS = [['1080', '1080p'], ['720', '720p']];
  const VIDEO_FPS = 30, BITRATE = { 1080: 8e6, 720: 5e6 }, QUAL_KEY = 'userkit:usertune:quality';
  function videoSize(q) { const L = lay(), k = Number(q) / Math.min(L.w, L.h); return { w: Math.round(L.w * k / 2) * 2, h: Math.round(L.h * k / 2) * 2 }; }
  /** 範囲の音(フェードを掛けた PCM)。2ch にそろえる(1ch の曲は両方に同じ音)。AAC にできない細かさ(sampleRate)の曲は 48 kHz に作り直す */
  async function audioOf(A, range, fade) {
    let buf = A.buf, a = range[0];
    const len = range[1] - range[0];
    if (!(await Mp4.aacConfig(buf.sampleRate, 2))) {
      if (!(await Mp4.aacConfig(48000, 2))) throw new Error('このブラウザは AAC の音を作れないので、動画に音を入れられません。パソコンの Chrome・Edge でお試しください');
      const sr0 = buf.sampleRate, i0 = Math.round(a * sr0), n0 = Math.ceil(len * sr0), nc = Math.min(2, buf.numberOfChannels);
      const src = new AudioBuffer({ length: n0, numberOfChannels: nc, sampleRate: sr0 });
      for (let c = 0; c < nc; c++) src.copyToChannel(buf.getChannelData(c).subarray(i0, i0 + n0), c);
      const oc = new OfflineAudioContext(nc, Math.ceil(len * 48000), 48000), node = oc.createBufferSource();
      node.buffer = src; node.connect(oc.destination); node.start();
      buf = await oc.startRendering(); a = 0;
    }
    const sr = buf.sampleRate, i0 = Math.round(a * sr), c0 = buf.getChannelData(0), c1 = buf.numberOfChannels > 1 ? buf.getChannelData(1) : c0;
    return {
      sampleRate: sr, channels: 2, frames: Math.round(len * sr), bitrate: 192000,
      read(o, n) {
        const out = new Float32Array(n * 2);
        for (let i = 0; i < n; i++) { const j = i0 + o + i, gn = TuneAudio.gainAt((o + i) / sr, len, fade); out[i] = (c0[j] || 0) * gn; out[n + i] = (c1[j] || 0) * gn; }
        return out;
      }
    };
  }
  /** 字の書体を待つ(読めなければやめる。代わりの書体のまま書き出すのを防ぐ) */
  async function waitFonts() {
    const O = optsOf(false).text, [rt, rn] = await loadFonts();
    if (document.fonts) await document.fonts.ready;
    const bad = (O.title.trim() || O.n1.trim() || O.n2.trim()) && [rt, rn].find((r) => r && !r.ok);
    if (bad) throw new Error(`${bad.why}。通信を確かめてから、もう一度お試しください`);
  }
  /** 最初のコマ(動画の表紙の絵と同じ絵)を PNG にする。q = 画質。返り値 Blob(image/png)。o.demo = 見本の曲でも作る(確かめ用) */
  async function makePoster(q, o) {
    if (!song.A || (song.demo && !(o && o.demo))) throw new Error('見本のままは書き出せません。自分の曲を選んでください');
    await waitFonts();
    const { w, h: hh } = videoSize(q), cv = document.createElement('canvas');
    cv.width = w; cv.height = hh;
    drawFrame(cv.getContext('2d'), w, hh, 0, false, false);
    const blob = await new Promise((res) => cv.toBlob(res, 'image/png'));
    if (!blob) throw new Error('画像を作れませんでした');
    return blob;
  }
  /** 動画を作る。q = 画質('1080' | '720')。返り値 Blob(video/mp4)。o.demo = 見本の曲でも作る(確かめ用) */
  async function makeVideo(q, onProgress, cancelled, o) {
    const A = song.A;
    if (!A || (song.demo && !(o && o.demo))) throw new Error('見本のままは書き出せません。自分の曲を選んでください');
    if (!Mp4.supported()) throw new Error('このブラウザでは WebCodecs が使えないので、動画を作れません。パソコンの Chrome・Edge でお試しください');
    await waitFonts();
    const range = song.range.slice(), len = range[1] - range[0], { w, h: hh } = videoSize(q), N = Math.max(1, Math.round(len * VIDEO_FPS));
    const au = await audioOf(A, range, fadesNow());
    const cv = document.createElement('canvas'); cv.width = w; cv.height = hh;
    const g = cv.getContext('2d');
    // 灯りが開き切ったコマ(アイリスの 5 コマの後)を区切りにする。スポットライトの層は、灯りのある最初のコマを 1 回描いて先に作っておく
    const fr = A.fr, fOf = (i) => clamp(Math.floor((range[0] + i / VIDEO_FPS) * FPS), 0, fr.F - 1), keys = new Set();
    let lit = -1;
    if (ed.state.fx.spot) for (let i = 1; i < N; i++) { const f = fOf(i); if (fr.chorus[f] > 0 && lit < 0) lit = i; if (fr.iris[f] >= 1 && fr.iris[fOf(i - 1)] < 1) keys.add(i); }
    if (lit >= 0) drawFrame(g, w, hh, lit / VIDEO_FPS, true, false);
    drawFrame(g, w, hh, 0, false, false);
    const cover = await new Promise((res) => cv.toBlob(res, 'image/jpeg', 0.9));
    return Mp4.encode({
      width: w, height: hh, fps: VIDEO_FPS, count: N, bitrate: BITRATE[q], keyEvery: VIDEO_FPS * 2, keyFrame: (i) => keys.has(i),
      audio: au, cover, cancelled, onProgress,
      frame: (i) => { drawFrame(g, w, hh, i / VIDEO_FPS, i > 0, false); return cv; }
    });
  }
  const durText = (sec) => { const r = Math.max(1, Math.round(sec)); return r >= 60 ? `${Math.floor(r / 60)} 分 ${r % 60} 秒` : `${r} 秒`; };
  /** 「動画を作る」の画面: 画質を選んで作り、見て(聞いて)から保存する */
  function videoDialog() {
    if (!song.A || song.demo || song.busy) return;
    stopAll(); song.scout = false; syncBar(); kick();
    let q = '1080', busy = false, closed = false, stop = false, url = '', lock = null;
    try { if (localStorage.getItem(QUAL_KEY) === '720') q = '720'; } catch (e) { /* 使えない環境 */ }
    const body = h('div.modal-body.tune-vd');
    const drop = () => { if (url) URL.revokeObjectURL(url); url = ''; };
    const unlock = () => { if (lock) { lock.release().catch(() => {}); lock = null; } };
    const ctl = U.openDialog({ title: '動画を作る', wide: true, content: body, onClose: () => { closed = true; stop = true; drop(); unlock(); } });
    function choose() {
      drop();
      const s = ed.state, T = optsOf(false).text, R = resources(), z = videoSize(q), [a, b] = song.range, len = b - a;
      const noLabel = !R.label && !(s.labelMode === 'color' && s.disc !== 'split');
      const empty = [!T.title.trim() && '題', !T.n1.trim() && !T.n2.trim() && '名前'].filter(Boolean);
      const go = h('button.btn.btn-primary', { type: 'button' }, icon('video'), '作る');
      const png = h('button.btn.btn-outline.tune-vd-png', { type: 'button', title: '最初のコマを動画と同じ大きさの PNG で保存します' }, icon('image'), '表紙を PNG で保存');
      const foot = h('div.modal-foot', png, h('button.btn.btn-outline', { type: 'button', onclick: () => ctl.close() }, '閉じる'), go);
      go.addEventListener('click', () => make(foot));
      png.addEventListener('click', () => savePoster(foot));
      body.replaceChildren(...[
        h('p.modal-lead', `使う範囲 ${fmt1(a)}〜${fmt1(b)}（長さ ${fmt1(len)}）の曲を入れた、MP4 の動画を作ります。`),
        field('画質', seg('画質', QUALS.map(([v, t]) => [v, `${t}（${videoSize(v).w} × ${videoSize(v).h}）`]), q, (v) => {
          q = v; try { localStorage.setItem(QUAL_KEY, v); } catch (e) { /* 使えない環境 */ } choose();
        })),
        h('p.hint', `大きさは ${z.w} × ${z.h} px、1 秒に ${VIDEO_FPS} コマで、ファイルは多くて約 ${Math.max(1, Math.round((BITRATE[q] + 192000) * len / 8 / 1048576))} MB です。最初のコマはサムネイル用の表紙の絵としても入れます。表紙の絵は同じ大きさの画像（PNG）でも保存できます。`),
        h('p.hint', '作る時間は、範囲の長さと端末の速さで変わります。作っている間は、このタブを開いたままにしてください。'),
        len > 140 && h('p.tune-note.is-warn', '2 分 20 秒を超える動画は、X に載せられないことがあります。'),
        empty.length ? h('p.tune-note.is-warn', `${empty.join('と')}が空なので、動画には入りません。`) : null,
        !R.art && h('p.tune-note.is-warn', '大きな絵を選んでいないので、絵の所は無地の面になります。'),
        noLabel && h('p.tune-note.is-warn', 'ラベルの絵を選んでいないので、ラベルは無地になります。'),
        foot].filter(Boolean));
      U.hydrateIcons(body);
    }
    /** 表紙の絵(最初のコマ)を PNG で保存する。作る間はボタンを押せなくする */
    async function savePoster(foot) {
      if (busy) return;
      busy = true;
      const btns = [...body.querySelectorAll('button')];
      btns.forEach((b) => { b.disabled = true; });
      try {
        const blob = await makePoster(q);
        if (!closed) await U.saveImage(blob, `${U.safeName(optsOf(false).text.title.trim(), 'usertune')}.png`);
      } catch (e) {
        console.error(e); U.toast(e.message || '画像を作れませんでした', 'error');
      } finally {
        busy = false;
        if (!closed && foot.isConnected) btns.forEach((b) => { b.disabled = false; });
      }
    }
    async function make(foot) {
      if (busy) return;
      busy = true; stop = false;
      body.querySelectorAll('.seg button').forEach((b) => { b.disabled = true; });   // 作っている間は画質を変えられない
      const bar = h('span.tune-prog', h('i')), msg = h('span.tune-vd-msg', '準備しています…');
      const cancel = h('button.btn.btn-outline', { type: 'button', onclick: () => { stop = true; cancel.disabled = true; msg.textContent = 'やめています…'; } }, icon('stop'), 'やめる');
      foot.replaceChildren(h('div.tune-vd-run', msg, bar), cancel);
      U.hydrateIcons(foot);
      try { if (navigator.wakeLock) lock = await navigator.wakeLock.request('screen'); } catch (e) { /* 画面が消えるのを止められない端末 */ }
      const t0 = performance.now();
      try {
        const blob = await makeVideo(q, (p) => {
          bar.style.setProperty('--p', Math.round(p * 100) + '%');
          const el = (performance.now() - t0) / 1000, left = p > 0.02 && el > 3 ? el * (1 - p) / p : 0;
          if (!stop) msg.textContent = `作っています… ${Math.round(p * 100)}%` + (left ? `（残り約 ${durText(left)}）` : '');
        }, () => stop || closed);
        if (!closed) result(blob);
      } catch (e) {
        if (!(e && e.name === 'AbortError')) { console.error(e); U.toast(e.message || '動画を作れませんでした', 'error'); }
        if (!closed) choose();
      } finally { busy = false; unlock(); }
    }
    function result(blob) {
      drop();
      url = URL.createObjectURL(blob);
      const mb = (blob.size / 1048576).toFixed(1) + ' MB', info = h('p.hint'), name = `${U.safeName(optsOf(false).text.title.trim(), 'usertune')}.mp4`;
      const media = h('video.tune-vd-out', { src: url, controls: true, playsinline: true, preload: 'metadata' });
      media.addEventListener('loadedmetadata', () => { info.textContent = `${media.videoWidth} × ${media.videoHeight} px・${fmt1(media.duration)}・MP4・${mb}`; });
      body.replaceChildren(media, info, h('div.modal-foot',
        h('button.btn.btn-outline', { type: 'button', onclick: choose }, '作り直す'),
        h('button.btn.btn-primary', { type: 'button', onclick: () => U.saveImage(blob, name) }, icon('download'), '保存する')));
      U.hydrateIcons(body);
    }
    choose();
  }

  /* ================================================================ 書体 */
  // 和字と時間の数字は Zen Kaku Gothic New(KitFonts の zen-kaku)。英字は選んだ書体。字は Google に送らない(KitFonts は使う字の分割ファイルを読むだけ)
  let fontKey = '', fontTimer = 0, fontJob = Promise.resolve([]);
  function loadFontsSoon() { clearTimeout(fontTimer); fontTimer = setTimeout(() => loadFonts(), 300); }
  /** 今の字に要る書体を読む。返り値 = [題の書体, 名前の書体(題と同じなら null), 和字] の結果(KitFonts.load の { ok, why })。
      同じ字と書体なら読み直さず、前の読み込み(途中でも)を返す(書き出しはこれを待ってから描く) */
  function loadFonts(report) {
    const s = ed.state, O = optsOf(false).text, txt = [O.title, O.n1, O.n2].join('');
    const w = titleW(), nf = s.text.nameFont, key = [s.text.font, w, nf, txt].join('|');
    if (key === fontKey) return fontJob;
    fontKey = key;
    fontJob = Promise.all([
      KitFonts.load(s.text.font, fontOf(s.text.font).one ? [400] : [400, 500, w], 'AaBbGg&SIDE0123456789' + txt),
      nf ? KitFonts.load(nf, fontOf(nf).one ? [400] : [400, 500], 'AaBbGg&SIDE' + O.n1 + O.n2) : null,
      KitFonts.load('zen-kaku', [400, 500, w], '0123456789:/ ' + txt)
    ]).then((rs) => {
      fontVer++; changed();
      if (report && rs[0] && !rs[0].ok) U.toast(`${rs[0].why}。代わりの書体で表示しています`, 'error');
      return rs;
    });
    return fontJob;
  }
  if (document.fonts) document.fonts.addEventListener('loadingdone', () => { fontVer++; changed(); });

  /* ================================================================ はじめ */
  Kit.mountBar('usertune');
  document.body.append(Kit.footer());
  $('help').append(Ed.help('usertune', [
    '曲を選ぶと、レコードが回る動画のプレビューが曲に合わせて動きます。曲はこのブラウザの中だけで使い、保存も送信もしません。',
    '大きな絵とラベルの絵は、画面の枠を押すか「絵」の欄で選びます。画面の絵をドラッグすると、見せる所を動かせます。',
    '使う範囲は、設定の欄の「曲」で長さを選んでから、画面の下の「曲全体」の段で枠をなぞって決めます。聞きながら「ここから」「ここまで」を押しても決められます。',
    'このページが曲を調べてサビを見つけ、サビの間は絵にスポットライトを当てます。サビは画面の下の「ライト」の列で直せます。',
    '見た目が決まったら「動画を作る」を押し、画質を選んで MP4 を作ります。最初のコマ（表紙の絵）は画像（PNG）でも保存できます。',
    '「見本を見る」を押すと、このページの中で合成した曲と架空の写真で、動きを試せます。'
  ]));
  renderGuide();
  syncBar();
  U.hydrateIcons(document);
  // 確かめ用: frame(t, W, H) = 時刻 t のコマ(書き出しと同じ。仮の字と枠なし)、song・player・state
  window.__usertune = {
    ed, song, player, optsOf, resources, lay,
    frame: (t, W, H) => { const L = lay(), c = document.createElement('canvas'); c.width = W || L.w; c.height = H || L.h; drawFrame(c.getContext('2d'), c.width, c.height, t || 0, false, false); return c; },
    openDemo, closeDemo,
    // make(q, onProgress) = 書き出しと同じ動画の Blob(見本のときも作れる。確かめ用)・videoSize(q)
    make: (q, onProgress, cancelled) => makeVideo(q || '720', onProgress, cancelled, { demo: true }),
    poster: (q) => makePoster(q || '720', { demo: true }),
    videoSize, videoDialog, setRange: (a, b) => putRange(a, b)
  };
  ed.load().then(() => loadPics()).then(() => { renderPanel(); fitStage(); loadFonts(); renderGuide(); });
})();
