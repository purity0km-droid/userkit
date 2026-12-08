/* useryear — 今年のまとめ。画面の動き: 入力・設定・プレビュー・書き出し
   描くのは themes.js・themes2.js(見た目 6 種)、文字組みは typeset.js。保存は localStorage の userkit:useryear(同じオリジンのほかのツールと分けるため接頭辞付き)。
   共通バー・足もと・使い方・確かめの窓・ダウンロードは kit.js(Kit・U)と同じ物を使う */
(function () {
  'use strict';
  const T = window.Typeset;
  const TH = window.Themes;
  const KEY = 'userkit:useryear';
  const $ = (s, r) => (r || document).querySelector(s);
  const $$ = (s, r) => Array.from((r || document).querySelectorAll(s));

  const DEFAULTS = {
    theme: 'a', accent: 'gunjo', palette: 'season', bodyFont: 'sans', size: 'm', monthStyle: 'en',
    layout: 'std', excerpt: 'mid', start: 1, hideEmpty: false, pageRatio: '4:5',
    paper: 'light', stone: 'black', tone: 'dark',
  };
  const ALLOWED = {
    theme: ['a', 'b', 'c', 'd', 'e', 'f'], palette: ['season', 'accent'], bodyFont: ['sans', 'serif'], size: ['s', 'm', 'l'],
    monthStyle: ['en', 'wa', 'num'], layout: ['tall', 'std', 'wide'], excerpt: ['short', 'mid', 'full'],
    start: [1, 4], pageRatio: ['4:5', '9:16', 'free'],
    paper: ['light', 'dark'], stone: ['black', 'white', 'green'], tone: ['dark', 'light'],
  };
  const ACCENT_NOTE = {
    a: '大きな年・月の番号の帯・題の下の太い線に使います。',
    b: '大きな年と、月の名前に使います。',
    c: '色票を差し色の濃淡にしたときの元の色です。',
    d: '網点で刷る大きな年と、日付の段の号数に使います。',
    f: '大きな年と、年の軸の点に使います。',
  };
  const THEME_NOTE = {
    a: '明るい地に、差し色の帯で月を刻む',
    b: '紺の地に、大きな数字を薄く敷く',
    c: '月ごとの色票に、一年の色を並べる',
    d: '年に一度の新聞の一面に見立てる',
    e: '石の板に、金の数字を象嵌する',
    f: '余白と一本の年の軸だけで組む',
  };

  const str = (v) => (typeof v === 'string' ? v : '');
  function normalize(o) {
    o = o || {};
    const d = o.data || {};
    const data = window.EMPTY();
    for (const k of ['year', 'title', 'en', 'name', 'note', 'footer']) if (typeof d[k] === 'string') data[k] = d[k];
    if (Array.isArray(d.months)) {
      for (let i = 0; i < 12; i++) {
        const m = d.months[i] || {};
        data.months[i] = { title: str(m.title), body: str(m.body), quote: str(m.quote) };
      }
    }
    const s = Object.assign({}, DEFAULTS, o.settings || {});
    s.start = Number(s.start);
    for (const k of Object.keys(ALLOWED)) if (!ALLOWED[k].includes(s[k])) s[k] = DEFAULTS[k];
    if (typeof s.accent !== 'string' || !(TH.ACCENTS.some((a) => a.id === s.accent) || /^#[0-9a-f]{6}$/i.test(s.accent))) s.accent = DEFAULTS.accent;
    s.hideEmpty = !!s.hideEmpty;
    const ui = o.ui || {};
    return { data, settings: s, ui: { view: ui.view === 'month' ? 'month' : 'year', month: (ui.month >= 1 && ui.month <= 12) ? ui.month : 1 } };
  }
  function clone(x) { return JSON.parse(JSON.stringify(x)); }

  function load() {
    try {
      const raw = localStorage.getItem(KEY);
      if (raw) return normalize(JSON.parse(raw));
    } catch (e) { /* 読めなければ見本から */ }
    return normalize({ data: clone(window.SAMPLE), settings: DEFAULTS });
  }

  let state = load();
  let saveTimer = 0;
  function save() {
    clearTimeout(saveTimer);
    saveTimer = setTimeout(() => {
      try {
        localStorage.setItem(KEY, JSON.stringify(state));
      } catch (e) {
        setStatus('この端末に保存できませんでした。控えを書き出してください。', 'error');
      }
    }, 300);
  }

  /* ---------- 状態の表示 ---------- */
  let statusTimer = 0;
  function setStatus(msg, kind) {
    const el = $('#status');
    el.textContent = msg || '';
    el.dataset.kind = kind || '';
    clearTimeout(statusTimer);
    if (msg && kind !== 'busy' && kind !== 'error') statusTimer = setTimeout(() => { el.textContent = ''; }, 2600);
  }

  /* ---------- 描画 ---------- */
  const mctx = document.createElement('canvas').getContext('2d');
  let renderSeq = 0;
  let renderTimer = 0;
  let currentDocs = [];
  let lastInfo = {};
  let loadedFaces = -1;

  function countLoaded() {
    let n = 0;
    document.fonts.forEach((f) => { if (f.status === 'loaded') n++; });
    return n;
  }
  function withTimeout(p, ms) { return Promise.race([p, new Promise((r) => setTimeout(r, ms))]); }

  async function ensureFonts(theme) {
    const text = TH.allText(state.data);
    const fonts = theme.fonts(state.settings);
    let busy = true;
    const t = setTimeout(() => { if (busy) setStatus('書体を読み込んでいます', 'busy'); }, 400);
    await withTimeout(T.loadFonts(fonts.map((f) => ({ font: f, text }))), 6000);
    busy = false;
    clearTimeout(t);
    if ($('#status').dataset.kind === 'busy') setStatus('');
    const n = countLoaded();
    if (n !== loadedFaces) { loadedFaces = n; T.clearCache(); }
  }

  function scheduleRender(delay) {
    clearTimeout(renderTimer);
    renderTimer = setTimeout(render, delay == null ? 140 : delay);
  }

  async function render() {
    const seq = ++renderSeq;
    const theme = TH.get(state.settings.theme);
    await ensureFonts(theme);
    if (seq !== renderSeq) return;
    const ov = theme.overview(mctx, state.data, state.settings);
    lastInfo = ov.info;
    if (state.ui.view === 'year') currentDocs = [ov];
    else currentDocs = theme.month(mctx, state.data, state.settings, state.ui.month);
    paint(currentDocs);
    updateHints();
    updateMonthNav();
    if (state.pane === 'style') scheduleThumbs();
  }

  function isNarrow() { return window.matchMedia('(max-width: 899px)').matches; }

  function paint(docs) {
    const stage = $('#stage');
    while (stage.children.length > docs.length) stage.lastChild.remove();
    while (stage.children.length < docs.length) {
      const fig = document.createElement('figure');
      fig.className = 'sheet';
      fig.appendChild(document.createElement('canvas'));
      stage.appendChild(fig);
    }
    const cs = getComputedStyle(stage);
    const avail = stage.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight);
    const isYear = state.ui.view === 'year';
    const maxW = isYear ? Math.min(avail, 980) : Math.min(avail, 540);
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    docs.forEach((doc, i) => {
      const c = stage.children[i].firstChild;
      const cssW = Math.max(200, Math.floor(maxW));
      const cssH = cssW * doc.h / doc.w;
      const s = (cssW * dpr) / doc.w;
      c.width = Math.round(doc.w * s);
      c.height = Math.round(doc.h * s);
      c.style.width = cssW + 'px';
      c.style.height = cssH + 'px';
      const ctx = c.getContext('2d');
      ctx.setTransform(s, 0, 0, s, 0, 0);
      doc.draw(ctx);
      c.setAttribute('role', 'img');
      c.setAttribute('aria-label', isYear ? '一覧のプレビュー' : `${state.ui.month}月の${docs.length > 1 ? (i + 1) + '枚目の' : ''}プレビュー`);
    });
    stage.dataset.view = state.ui.view;
  }

  // 窓の大きさだけでなく、プレビューの台の幅が変わったとき(ページのつまみが出た・スマホでプレビューに切り替えた)も描き直す
  let resizeTimer = 0;
  let lastStageW = -1;
  const repaintSoon = () => {
    clearTimeout(resizeTimer);
    resizeTimer = setTimeout(() => paint(currentDocs), 120);
  };
  window.addEventListener('resize', repaintSoon);
  if (window.ResizeObserver) {
    new ResizeObserver(() => {
      const w = $('#stage').clientWidth;
      if (w && w !== lastStageW) { lastStageW = w; repaintSoon(); }
    }).observe($('#stage'));
  }

  /* ---------- 見た目の見本（小さな絵） ---------- */
  let thumbTimer = 0;
  function scheduleThumbs() { clearTimeout(thumbTimer); thumbTimer = setTimeout(renderThumbs, 500); }
  async function renderThumbs() {
    for (const theme of TH.list) {
      const c = $(`#thumb-${theme.id}`);
      if (!c) continue;
      await ensureFonts(theme);
      const st = Object.assign({}, state.settings, { theme: theme.id, excerpt: 'short' });
      const doc = theme.overview(mctx, state.data, st);
      const cssW = c.clientWidth || 120;
      const cssH = Math.round(cssW * 1.05);
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      const s = (cssW * dpr) / doc.w;
      c.width = Math.round(cssW * dpr);
      c.height = Math.round(cssH * dpr);
      const ctx = c.getContext('2d');
      ctx.setTransform(s, 0, 0, s, 0, 0);
      doc.draw(ctx);
    }
  }

  /* ---------- 中身の入力 ---------- */
  const CHEVRON = '<svg class="chev" viewBox="0 0 24 24" aria-hidden="true"><path d="M8 10l4 4 4-4"/></svg>';
  function countChars(s) { return T.graphemes(String(s || '').replace(/\s/g, '')).length; }

  function buildMonths() {
    const ol = $('#months');
    ol.innerHTML = '';
    const order = TH.monthOrder(state.settings.start);
    for (const m of order) {
      const li = document.createElement('li');
      li.className = 'mon';
      li.dataset.m = m;
      li.innerHTML = `
        <h3 class="mon-h"><button type="button" class="mon-head" id="mh-${m}" aria-expanded="false" aria-controls="mb-${m}">
          <span class="mon-num">${String(m).padStart(2, '0')}</span>
          <span class="mon-title"></span>
          <span class="mon-count"></span>${CHEVRON}
        </button></h3>
        <div class="mon-body" id="mb-${m}" role="region" aria-labelledby="mh-${m}" hidden>
          <label class="yr-field"><span>見出し</span><input type="text" data-mk="title" maxlength="60" autocomplete="off"></label>
          <label class="yr-field"><span>本文</span><textarea data-mk="body" rows="5"></textarea><small class="yr-hint" aria-live="polite"></small></label>
          <label class="yr-field"><span>締めのひとこと</span><input type="text" data-mk="quote" maxlength="120" autocomplete="off"><small>月ごとの 1 枚で、本文の下に入ります。</small></label>
          <button type="button" class="btn btn-outline btn-sm" data-show>この月の 1 枚を見る</button>
        </div>`;
      const mo = state.data.months[m - 1];
      $$('[data-mk]', li).forEach((el) => { el.value = mo[el.dataset.mk] || ''; });
      ol.appendChild(li);
      updateMonthHead(m);
    }
  }

  function updateMonthHead(m) {
    const li = $(`.mon[data-m="${m}"]`);
    if (!li) return;
    const mo = state.data.months[m - 1];
    const t = $('.mon-title', li);
    const empty = TH.isEmpty(mo);
    t.textContent = mo.title.trim() || (mo.body.trim() ? mo.body.trim().slice(0, 24) : 'まだ書いていません');
    li.classList.toggle('is-empty', empty);
    $('.mon-count', li).textContent = empty ? '' : `${countChars(mo.body)}字`;
  }

  function updateHints() {
    for (const li of $$('.mon')) {
      const m = Number(li.dataset.m);
      const mo = state.data.months[m - 1];
      const hint = $('.yr-hint', li);
      const n = countChars(mo.body);
      const inf = lastInfo[m];
      if (!n) { hint.textContent = ''; continue; }
      if (inf && inf.truncated) hint.textContent = `${n}字。一覧には最初の約${inf.shown}字が入り、続きは月ごとの 1 枚に入ります。`;
      else hint.textContent = `${n}字。一覧に全文が入ります。`;
    }
  }

  function autosize(el) {
    el.style.height = 'auto';
    el.style.height = Math.min(el.scrollHeight + 2, 640) + 'px';
  }

  function openMonth(m, focus) {
    for (const li of $$('.mon')) {
      const on = Number(li.dataset.m) === m;
      const head = $('.mon-head', li);
      const body = $('.mon-body', li);
      head.setAttribute('aria-expanded', on ? 'true' : 'false');
      body.hidden = !on;
      li.classList.toggle('is-open', on);
      if (on) {
        autosize($('textarea', li));
        if (focus) $('input', li).focus();
      }
    }
  }

  function bindContent() {
    $$('#pane-content [data-k]').forEach((el) => {
      el.value = state.data[el.dataset.k] || '';
      el.addEventListener('input', () => {
        state.data[el.dataset.k] = el.value;
        save();
        scheduleRender();
      });
    });
    const ol = $('#months');
    ol.addEventListener('click', (e) => {
      const head = e.target.closest('.mon-head');
      if (head) {
        const li = head.closest('.mon');
        const m = Number(li.dataset.m);
        const isOpen = head.getAttribute('aria-expanded') === 'true';
        openMonth(isOpen ? -1 : m, false);
        if (!isOpen && state.ui.view === 'month' && state.ui.month !== m) { state.ui.month = m; save(); scheduleRender(0); }
        return;
      }
      const show = e.target.closest('[data-show]');
      if (show) {
        state.ui.month = Number(show.closest('.mon').dataset.m);
        setView('month');
        if (isNarrow()) setPane('preview');
      }
    });
    ol.addEventListener('input', (e) => {
      const el = e.target.closest('[data-mk]');
      if (!el) return;
      const m = Number(el.closest('.mon').dataset.m);
      state.data.months[m - 1][el.dataset.mk] = el.value;
      if (el.tagName === 'TEXTAREA') autosize(el);
      updateMonthHead(m);
      save();
      scheduleRender();
    });
  }

  function refreshContentFields() {
    $$('#pane-content [data-k]').forEach((el) => { el.value = state.data[el.dataset.k] || ''; });
    buildMonths();
  }

  /* ---------- 見た目の設定 ---------- */
  function buildThemes() {
    const box = $('#themes');
    box.innerHTML = '';
    for (const t of TH.list) {
      const lab = document.createElement('label');
      lab.className = 'theme';
      lab.innerHTML = `<input type="radio" name="theme" value="${t.id}">
        <span class="theme-pic"><canvas id="thumb-${t.id}" aria-hidden="true"></canvas></span>
        <span class="theme-name">${t.name}</span>
        <span class="theme-note">${THEME_NOTE[t.id]}</span>`;
      box.appendChild(lab);
    }
    box.addEventListener('change', (e) => {
      if (e.target.name !== 'theme') return;
      state.settings.theme = e.target.value;
      syncSettings();
      save();
      scheduleRender(0);
    });
  }

  function buildSwatches() {
    const box = $('#swatches');
    const theme = TH.get(state.settings.theme);
    const mode = theme.mode === 'dark' ? 'dark' : 'light';
    box.innerHTML = '';
    for (const a of TH.ACCENTS) {
      const lab = document.createElement('label');
      lab.className = 'sw';
      lab.innerHTML = `<input type="radio" name="accent" value="${a.id}"><span class="sw-dot" style="--c:${a[mode]}"></span><span class="sw-name">${a.name}</span>`;
      box.appendChild(lab);
    }
    const custom = document.createElement('label');
    custom.className = 'sw sw-custom';
    const isHex = /^#/.test(state.settings.accent);
    custom.innerHTML = `<input type="color" value="${isHex ? state.settings.accent : '#7a4fd0'}" aria-label="差し色を自分で選ぶ"><span class="sw-dot" style="--c:${isHex ? state.settings.accent : 'transparent'}"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 7v10M7 12h10"/></svg></span><span class="sw-name">自分で</span>`;
    box.appendChild(custom);
    $$('input[name="accent"]', box).forEach((r) => { r.checked = r.value === state.settings.accent; });
    custom.classList.toggle('is-on', isHex);
  }

  function bindStyle() {
    $('#swatches').addEventListener('change', (e) => {
      const t = e.target;
      if (t.name === 'accent') state.settings.accent = t.value;
      else if (t.type === 'color') state.settings.accent = t.value.toLowerCase();
      else return;
      buildSwatches();
      save();
      scheduleRender(0);
    });
    $('#swatches').addEventListener('input', (e) => {
      if (e.target.type !== 'color') return;
      state.settings.accent = e.target.value.toLowerCase();
      const dot = e.target.parentElement.querySelector('.sw-dot');
      dot.style.setProperty('--c', e.target.value);
      $$('input[name="accent"]').forEach((r) => { r.checked = false; });
      e.target.parentElement.classList.add('is-on');
      save();
      scheduleRender(60);
    });
    $$('[data-s]').forEach((box) => {
      const key = box.dataset.s;
      if (box.type === 'checkbox') {
        box.addEventListener('change', () => { state.settings[key] = box.checked; save(); scheduleRender(0); });
        return;
      }
      box.addEventListener('change', (e) => {
        const v = e.target.value;
        state.settings[key] = key === 'start' ? Number(v) : v;
        if (key === 'start') { buildMonths(); }
        syncSettings();
        save();
        scheduleRender(0);
      });
    });
  }

  function syncSettings() {
    const s = state.settings;
    $$('input[name="theme"]').forEach((r) => { r.checked = r.value === s.theme; });
    $$('[data-s]').forEach((box) => {
      const key = box.dataset.s;
      if (box.type === 'checkbox') { box.checked = !!s[key]; return; }
      $$('input[type="radio"]', box).forEach((r) => { r.checked = String(s[key]) === r.value; });
    });
    buildSwatches();
    $('#paletteGroup').hidden = s.theme !== 'c';
    $('#paperGroup').hidden = s.theme !== 'd';
    $('#stoneGroup').hidden = s.theme !== 'e';
    $('#toneGroup').hidden = s.theme !== 'f';
    $('#bodyFontRow').hidden = ['d', 'e', 'f'].includes(s.theme);
    $('#accentGroup').hidden = (s.theme === 'c' && s.palette !== 'accent') || s.theme === 'e';
    $('#accentNote').textContent = ACCENT_NOTE[s.theme] || '';
  }

  /* ---------- 表示の切り替え ---------- */
  function setView(v) {
    state.ui.view = v;
    $('#yrWork').dataset.view = v;
    $$('.seg-view [data-view]').forEach((b) => b.setAttribute('aria-checked', b.dataset.view === v ? 'true' : 'false'));
    save();
    scheduleRender(0);
  }

  /* 中身・見た目(スマホではプレビューも)はページのスクロールを分け合うので、画面ごとに位置を覚えて戻す。
     初めて開く画面は、作業の欄の頭(上の帯の下)より下にいれば頭まで戻す */
  const paneScroll = {};
  function workTop() {
    const top = $('#yrWork').getBoundingClientRect().top + window.scrollY;
    const bar = parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--kitbar-h')) || 0;
    return Math.max(0, Math.round(top - bar));
  }
  function setPane(p) {
    const prev = state.pane;
    const moveScroll = !!prev && prev !== p;
    if (moveScroll) paneScroll[prev] = window.scrollY;
    state.pane = p;
    $('#yrWork').dataset.pane = p;
    $$('.side-tabs [role="tab"]').forEach((b) => {
      const on = b.dataset.pane === (p === 'style' ? 'style' : 'content');
      b.setAttribute('aria-selected', on ? 'true' : 'false');
      b.tabIndex = on ? 0 : -1;
    });
    $('#pane-content').hidden = p === 'style';
    $('#pane-style').hidden = p !== 'style';
    if (p === 'preview') $('#pane-content').hidden = false;
    $$('.mobile-nav [data-mpane]').forEach((b) => b.setAttribute('aria-pressed', b.dataset.mpane === p ? 'true' : 'false'));
    if (p === 'style') scheduleThumbs();
    const restore = () => {
      if (!moveScroll) return;
      window.scrollTo(0, paneScroll[p] != null ? paneScroll[p] : Math.min(window.scrollY, workTop()));
    };
    if (p === 'preview') requestAnimationFrame(() => { paint(currentDocs); restore(); });
    else restore();
  }

  function updateMonthNav() {
    const m = state.ui.month;
    const label = state.settings.monthStyle === 'wa' ? TH.WA[m - 1] : TH.EN[m - 1];
    const n = currentDocs.length;
    $('#monthLabel').innerHTML = `<b>${m}月</b><span>${label}</span>${state.ui.view === 'month' && n > 1 ? `<em>${n}枚</em>` : ''}`;
  }

  function stepMonth(d) {
    const order = TH.monthOrder(state.settings.start);
    const i = order.indexOf(state.ui.month);
    state.ui.month = order[(i + d + 12) % 12];
    save();
    openMonth(state.ui.month, false);
    scheduleRender(0);
  }

  /* ---------- 書き出し ---------- */
  function exportScale(doc) { return Math.min(2, Math.sqrt(16e6 / (doc.w * doc.h))); }
  function toBlob(doc) {
    const s = exportScale(doc);
    const c = document.createElement('canvas');
    c.width = Math.round(doc.w * s);
    c.height = Math.round(doc.h * s);
    const ctx = c.getContext('2d');
    ctx.setTransform(s, 0, 0, s, 0, 0);
    doc.draw(ctx);
    return new Promise((res) => c.toBlob(res, 'image/png'));
  }
  function download(blob, name) { U.downloadBlob(blob, name); }
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  function baseName() {
    const y = (state.data.year || '').replace(/[\\/:*?"<>|\s]+/g, '') || 'year';
    return y;
  }
  function pad2(n) { return String(n).padStart(2, '0'); }

  async function collect(kind) {
    const theme = TH.get(state.settings.theme);
    await ensureFonts(theme);
    const out = [];
    if (kind === 'year') {
      out.push({ doc: theme.overview(mctx, state.data, state.settings), name: `${baseName()}-一覧.png` });
    } else {
      const months = kind === 'month' ? [state.ui.month]
        : TH.monthOrder(state.settings.start).filter((m) => !TH.isEmpty(state.data.months[m - 1]));
      for (const m of months) {
        const pages = theme.month(mctx, state.data, state.settings, m);
        pages.forEach((doc, i) => out.push({ doc, name: `${baseName()}-${pad2(m)}${pages.length > 1 ? '-' + (i + 1) : ''}.png` }));
      }
    }
    return out;
  }

  async function doSave(kind) {
    closeMenu();
    const items = await collect(kind);
    if (!items.length) { setStatus('書いた月がまだありません。', 'info'); return; }
    setStatus('画像を作っています', 'busy');
    try {
      for (let i = 0; i < items.length; i++) {
        const blob = await toBlob(items[i].doc);
        download(blob, items[i].name);
        if (items.length > 1) await sleep(450);
      }
      setStatus(items.length > 1 ? `${items.length}枚を保存しました` : '保存しました', 'done');
    } catch (e) {
      setStatus('画像を作れませんでした。文を短くするか、「本文の長さ」を変えてお試しください。', 'error');
    }
  }

  async function doShare(kind) {
    closeMenu();
    const items = await collect(kind);
    if (!items.length) { setStatus('書いた月がまだありません。', 'info'); return; }
    setStatus('画像を作っています', 'busy');
    try {
      const files = [];
      for (const it of items) files.push(new File([await toBlob(it.doc)], it.name, { type: 'image/png' }));
      setStatus('');
      await navigator.share({ files });
    } catch (e) {
      if (e && e.name === 'AbortError') { setStatus(''); return; }
      setStatus('共有できませんでした。「保存」をお使いください。', 'error');
    }
  }

  function canShareFiles() {
    try {
      return !!(navigator.canShare && navigator.canShare({ files: [new File([''], 'a.png', { type: 'image/png' })] }))
        && window.matchMedia('(pointer: coarse)').matches;
    } catch (e) { return false; }
  }

  function buildMenu() {
    const menu = $('#saveMenu');
    const share = canShareFiles();
    const theme = TH.get(state.settings.theme);
    const items = [];
    if (state.ui.view === 'year') {
      items.push(['save:year', '一覧を保存', 'PNG 1 枚']);
      if (share) items.push(['share:year', '一覧を共有', '写真に保存・送る']);
    } else {
      const n = currentDocs.length;
      const written = TH.monthOrder(state.settings.start).filter((m) => !TH.isEmpty(state.data.months[m - 1]));
      let total = 0;
      for (const m of written) total += theme.month(mctx, state.data, state.settings, m).length;
      items.push(['save:month', `${state.ui.month}月を保存`, `PNG ${n} 枚`]);
      items.push(['save:all', '書いた月をすべて保存', `PNG ${total} 枚`]);
      if (share) items.push(['share:month', `${state.ui.month}月を共有`, '写真に保存・送る']);
    }
    menu.innerHTML = items.map(([act, label, sub]) => `<button type="button" role="menuitem" data-act="${act}"><span>${label}</span><small>${sub}</small></button>`).join('');
  }
  function openMenu() {
    buildMenu();
    const menu = $('#saveMenu');
    menu.hidden = false;
    $('#saveBtn').setAttribute('aria-expanded', 'true');
    const first = $('button', menu);
    if (first) first.focus();
  }
  function closeMenu() {
    $('#saveMenu').hidden = true;
    $('#saveBtn').setAttribute('aria-expanded', 'false');
  }

  /* ---------- 控え ---------- */
  function exportJson() {
    const blob = new Blob([JSON.stringify({ app: 'useryear', version: 1, data: state.data, settings: state.settings }, null, 2)], { type: 'application/json' });
    download(blob, `${baseName()}-控え.json`);
    setStatus('控えを書き出しました', 'done');
  }
  function hasContent() {
    const d = state.data;
    return !!(d.title || d.en || d.name || d.note || d.footer || d.months.some((m) => !TH.isEmpty(m) || m.quote));
  }

  /** 確かめの窓(kit.js の U.confirmDialog)。題はボタンと同じ言葉にする */
  function ask(message, okLabel, danger) {
    return U.confirmDialog({ title: okLabel, message, okLabel, danger: !!danger });
  }

  function replaceState(next) {
    state = next;
    state.pane = $('#yrWork').dataset.pane;
    refreshContentFields();
    syncSettings();
    setView(state.ui.view);
    save();
  }

  function bindBackup() {
    $('#exportJson').addEventListener('click', exportJson);
    $('#importJson').addEventListener('change', async (e) => {
      const f = e.target.files && e.target.files[0];
      e.target.value = '';
      if (!f) return;
      try {
        const o = JSON.parse(await f.text());
        if (!o || !o.data || !Array.isArray(o.data.months)) throw new Error('bad');
        if (hasContent() && !(await ask('今の中身を、読み込んだ控えで置き換えます。', '置き換える'))) return;
        replaceState(normalize({ data: o.data, settings: o.settings || state.settings, ui: state.ui }));
        setStatus('控えを読み込みました', 'done');
      } catch (err) {
        setStatus('このファイルは読み込めませんでした。「控えを書き出す」で作ったファイルを選んでください。', 'error');
      }
    });
    $('#loadSample').addEventListener('click', async () => {
      if (hasContent() && !(await ask('今の中身を消して、見本を入れます。', '見本を入れる'))) return;
      replaceState(normalize({ data: clone(window.SAMPLE), settings: state.settings, ui: state.ui }));
    });
    $('#clearAll').addEventListener('click', async () => {
      if (!(await ask('題・名前と十二か月の中身をすべて消します。元に戻せません。', 'すべて消す', true))) return;
      const keepYear = state.data.year;
      const d = window.EMPTY();
      d.year = keepYear;
      replaceState(normalize({ data: d, settings: state.settings, ui: state.ui }));
      openMonth(TH.monthOrder(state.settings.start)[0], true);
    });
  }

  /* ---------- はじめ ---------- */
  function init() {
    state.pane = 'content';
    buildThemes();
    refreshContentFields();
    bindContent();
    bindStyle();
    bindBackup();
    syncSettings();

    $$('.seg-view [data-view]').forEach((b) => b.addEventListener('click', () => setView(b.dataset.view)));
    $('.seg-view').addEventListener('keydown', (e) => {
      if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
      const v = state.ui.view === 'year' ? 'month' : 'year';
      setView(v);
      $(`.seg-view [data-view="${v}"]`).focus();
    });
    $$('.side-tabs [role="tab"]').forEach((b) => b.addEventListener('click', () => setPane(b.dataset.pane)));
    $('.side-tabs').addEventListener('keydown', (e) => {
      if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
      const p = state.pane === 'style' ? 'content' : 'style';
      setPane(p);
      $(`.side-tabs [data-pane="${p}"]`).focus();
    });
    $$('.mobile-nav [data-mpane]').forEach((b) => b.addEventListener('click', () => setPane(b.dataset.mpane)));
    $('#prevMonth').addEventListener('click', () => stepMonth(-1));
    $('#nextMonth').addEventListener('click', () => stepMonth(1));

    $('#saveBtn').addEventListener('click', (e) => {
      e.stopPropagation();
      if ($('#saveMenu').hidden) openMenu(); else closeMenu();
    });
    $('#saveMenu').addEventListener('click', (e) => {
      const b = e.target.closest('[data-act]');
      if (!b) return;
      const [act, kind] = b.dataset.act.split(':');
      if (act === 'save') doSave(kind); else doShare(kind);
    });
    $('#saveMenu').addEventListener('keydown', (e) => {
      const btns = $$('#saveMenu button');
      const i = btns.indexOf(document.activeElement);
      if (e.key === 'ArrowDown') { e.preventDefault(); btns[(i + 1) % btns.length].focus(); }
      if (e.key === 'ArrowUp') { e.preventDefault(); btns[(i - 1 + btns.length) % btns.length].focus(); }
    });
    document.addEventListener('click', (e) => { if (!e.target.closest('#saveMenu')) closeMenu(); });
    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && !$('#saveMenu').hidden) { closeMenu(); $('#saveBtn').focus(); }
    });

    setView(state.ui.view);
    setPane('content');
    render();
  }

  /* 使い方(editor.js の Ed.help と同じ形。閉じたらこの端末では閉じたままにする) */
  function help(lines) {
    const key = 'userkit:help:useryear';
    let closed = false;
    try { closed = localStorage.getItem(key) === 'closed'; } catch (e) { /* 使えない環境 */ }
    const box = U.h('details.ed-help', { open: !closed },
      U.h('summary', U.icon('help', 16), U.h('span', '使い方'), U.icon('down', 15)),
      U.h('ul', lines.map((t) => U.h('li', t))));
    box.addEventListener('toggle', () => { try { localStorage.setItem(key, box.open ? 'open' : 'closed'); } catch (e) { /* 使えない環境 */ } });
    return box;
  }

  Kit.mountBar('useryear');
  $('#help').append(help([
    '「中身」のタブで、題と十二か月の見出し・本文を書きます。書くそばからプレビューに入ります。',
    '「見た目」のタブで、6 種類の見た目と差し色・文字・並べ方を選べます。',
    '「一覧」は 1 年を 1 枚に、「月ごと」は 1 か月を 1 枚にします。一覧に入りきらない本文は、続きを月ごとの 1 枚に入れます。',
    '書いた中身はこの端末のブラウザにだけ残ります。別の端末へ移すときは、「控えを書き出す」でファイルにしてください。',
  ]));
  document.body.append(Kit.footer());
  init();

  // 確かめ用(TESTING.md)。collect('year'|'month'|'all') → [{ doc, name }]、toBlob(doc) → PNG の Blob
  window.__useryear = { get state() { return state; }, collect, toBlob, render, setView, setPane, KEY };
})();
