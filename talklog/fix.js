/*
 * talklog のページ「4. 書き出したログを直す」(2026-12-02)。zeta には触れず、このページの中だけで直す。
 * 中身(当て方・候補・直す操作)は fixcore.js(TalklogFixCore)、ファイルの読み書きは talklog.js(TalklogPage)。
 * 覚える物: IndexedDB `userkit-talklog`(store fixes)。'sets' = 記録の一覧 [{ id, title, name, n, at }]、'set:<id>' = { id, title, name, at, edits }。
 *   記録はトーク名(title)ごとに、名前を付けて分けられる(zeta のトーク名はプロットの名前なので、部屋が違っても同じ名前になる)。
 *   開いたときは、同じトーク名の記録のうち、いちばん多く当たる物を使う(当たる物が無ければトーク名と同じ名前の記録か、新しい記録)。
 *   直しの形は前の道具(ZetaLinks/tools/logedit)の編集表 { no, name, kind, orig, fixed, drop? } に、直前の発言 before と、夢・メッセージの欄 parts を足した物。
 * 画面で直している間は、項目ごとの状態 S.st(番号 → { fields } / { drop, fields? })が正。覚えるときに直しの並びへ作り直す(当てなかった直しは残す)。
 */
(function () {
  'use strict';
  const { h, icon } = U;
  const C = window.TalklogFixCore, P = window.TalklogPage;
  const PAGE = 30;
  const db = U.kv('userkit-talklog', 'fixes');

  const sec = document.getElementById('fix');
  const view = document.getElementById('fix-view');
  const fileIn = document.getElementById('fix-file');
  const recIn = h('input', { type: 'file', accept: '.json,application/json', hidden: true });
  sec.append(recIn);
  document.getElementById('fix-open').addEventListener('click', () => fileIn.click());
  fileIn.addEventListener('change', async () => {
    const f = fileIn.files[0];
    fileIn.value = '';
    if (!f) return;
    try {
      await open({ name: f.name, data: P.readData(await f.text(), f.name, '直せる') });
    } catch (e) {
      view.replaceChildren(h('p.field-error', e.message));
    }
  });
  recIn.addEventListener('change', async () => {
    const f = recIn.files[0];
    recIn.value = '';
    if (f && S) importEdits(f);
  });

  let S = null;   // 開いているログ

  /* ---------------------------------------------------------------- 記録(IndexedDB) */
  async function loadSets() {
    try { const v = await db.get('sets'); return Array.isArray(v) ? v : []; } catch (e) { return []; }
  }
  async function loadSet(id) {
    try { const v = await db.get('set:' + id); return v && Array.isArray(v.edits) ? v : null; } catch (e) { return null; }
  }
  const newSet = (title, name) => ({ id: U.uid(), title, name, at: '', edits: [] });
  /** 今の状態から、覚える直しの並び(当てなかった直しも残す。鍵が同じなら画面の方を使う) */
  function buildEdits() {
    const keep = new Map();
    S.unused.forEach((e) => keep.set(C.keyOf(e), e));
    [...S.st.keys()].sort((a, b) => a - b).forEach((i) => {
      const e = C.recordOf(S.base, S.before, i, S.st.get(i), S.src.get(i));
      keep.set(C.keyOf(e), e);
    });
    return [...keep.values()];
  }
  let timer = 0;
  function schedule() {
    if (!S) return;
    S.dirty = true;
    status('覚えています…');
    clearTimeout(timer);
    timer = setTimeout(flush, 700);
  }
  async function flush() {
    clearTimeout(timer);
    if (!S || !S.dirty) return;
    S.dirty = false;
    const set = S.set;
    set.edits = buildEdits();
    set.at = new Date().toISOString();
    try {
      await db.set('set:' + set.id, { id: set.id, title: set.title, name: set.name, at: set.at, edits: set.edits });
      const list = await loadSets();
      const row = { id: set.id, title: set.title, name: set.name, n: set.edits.length, at: set.at };
      const k = list.findIndex((s) => s.id === set.id);
      if (k < 0) list.push(row); else list[k] = row;
      await db.set('sets', list);
      if (S && S.set === set) { S.sets = list.filter((s) => s.title === S.title); fillSelect(); status('このブラウザに覚えました'); }
    } catch (e) {
      status('覚えられませんでした');
      U.toast('このブラウザに直しを覚えられませんでした。「記録を書き出す」で控えを取ってください。', 'error');
    }
  }
  window.addEventListener('pagehide', () => { flush(); });
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') flush(); });

  /* ---------------------------------------------------------------- 開く */
  async function open(src) {
    await flush();
    view.replaceChildren(h('p.hint', '読み込んでいます…'));
    sec.scrollIntoView({ behavior: 'smooth', block: 'start' });
    await new Promise((r) => setTimeout(r, 30));
    const meta = Object.assign({}, src.data);
    delete meta.items;
    const { base, fileState } = C.splitEdited(src.data.items);
    const title = String(src.data.title || '') || src.name;
    S = { name: src.name, meta, title, base, before: C.beforeOf(base), fileState, tab: 'bullet', q: '', page: 0, ui: {} };
    // 同じトーク名の記録のうち、いちばん多く当たる物を使う
    const same = (await loadSets()).filter((s) => s.title === title);
    const bodies = new Set(base.map((x) => String(x.body)));
    let best = null, bestHit = 0;
    for (const row of same) {
      const set = await loadSet(row.id);
      if (!set) continue;
      const hit = set.edits.filter((e) => bodies.has(e.orig)).length;
      if (hit > bestHit) { best = set; bestHit = hit; }
    }
    if (!best) {
      const named = same.find((s) => s.name === title);
      best = (named && await loadSet(named.id)) || newSet(title, title);
    }
    S.sets = same;
    use(best);
  }
  /** 記録を当てて、画面を作る */
  function use(set) {
    S.set = set;
    const r = C.applyEdits(S.base, set.edits);
    S.st = r.state;
    S.unused = r.unused;
    S.report = r.report;
    S.src = r.src;
    // ファイルに入っていた直し(ここで直して保存したファイル)のうち、記録に無い物を引き継ぐ
    let inh = 0;
    S.fileState.forEach((v, i) => { if (!S.st.has(i)) { S.st.set(i, { fields: v.fields.slice() }); inh++; } });
    S.inherited = inh;
    S.norm = null;
    S.flags = S.base.map((x, i) => flagsFor(i));
    S.counts = { bullet: 0, bulk: 0, star: 0, dash: 0 };
    S.flags.forEach((f) => { for (const k in S.counts) if (f[k]) S.counts[k]++; });
    S.page = 0;
    render();
    if (inh) schedule();
  }

  /* ---------------------------------------------------------------- 状態 */
  const NOFLAG = { bullet: false, bulk: false, star: false, dash: false };
  const fieldsNow = (i) => { const s = S.st.get(i); return s && s.fields ? s.fields : C.fieldsOf(S.base[i]); };
  const itemNow = (i) => { const s = S.st.get(i); return s && s.fields ? C.withFields(S.base[i], s.fields) : S.base[i]; };
  const isDrop = (i) => { const s = S.st.get(i); return !!(s && s.drop); };
  function flagsFor(i) { return isDrop(i) ? NOFLAG : C.flagsOf(fieldsNow(i)); }
  /** 項目 i を直したあと: 候補の数・タブの数を直し、覚える */
  function changed(i) {
    const old = S.flags[i], nw = flagsFor(i);
    for (const k in S.counts) S.counts[k] += (nw[k] ? 1 : 0) - (old[k] ? 1 : 0);
    S.flags[i] = nw;
    drawTabs();
    schedule();
  }

  /* ---------------------------------------------------------------- 画面 */
  const TABS = [
    ['bullet', '行頭の •'], ['star', '* が片方だけ'], ['dash', '-- のまま'], ['find', '言葉で探す'], ['all', '全件'], ['done', '直した']
  ];
  const EMPTY = {
    bullet: '行頭が「•」の発言はありません。', star: '「*」が片方だけの行はありません。', dash: '「--」のままの発言はありません。',
    find: '当てはまる発言がありません。', all: '発言がありません。', done: 'まだ直した発言はありません。'
  };
  function status(t) { if (S && S.ui.status) S.ui.status.textContent = t; }

  function render() {
    const ui = S.ui = {};
    ui.status = h('span.fx-status');
    ui.select = h('select', { 'aria-label': '使う直しの記録', onchange: () => switchSet(ui.select.value) });
    ui.report = h('div.fx-report');
    ui.tabs = h('div.seg.fx-tabs', { role: 'tablist', 'aria-label': '並べる発言' });
    ui.find = h('input', { type: 'search', placeholder: '探す言葉（OOC・AIへの指示など）', 'aria-label': '探す言葉', value: S.q });
    let ft = 0;
    ui.find.addEventListener('input', () => { clearTimeout(ft); ft = setTimeout(() => { S.q = ui.find.value; S.page = 0; snap(); drawList(); }, 300); });
    ui.bulk = h('button.btn.btn-primary.btn-sm', { type: 'button', onclick: bulk });
    ui.save = h('button.btn.btn-primary.btn-sm', { type: 'button', onclick: saveFile }, icon('download'), '直したファイルを保存');
    ui.range = h('p.fx-range');
    ui.list = h('div.fx-list');
    ui.pager = h('div.fx-pager');
    const n = S.base.length;
    view.replaceChildren(
      h('div.log-meta',
        h('h3', S.title),
        h('p.hint', [S.name, `全${n.toLocaleString()}件`].join(' ／ '))),
      h('div.fx-rec',
        h('span.fx-rec-l', '直しの記録'),
        ui.select,
        h('button.btn.btn-ghost.btn-sm', { type: 'button', onclick: makeSet }, icon('plus'), '新しい記録'),
        h('button.btn.btn-ghost.btn-sm', { type: 'button', onclick: renameSet }, icon('edit'), '名前を変える'),
        h('button.btn.btn-ghost.btn-sm', { type: 'button', onclick: exportEdits }, icon('download'), '記録を書き出す'),
        h('button.btn.btn-ghost.btn-sm', { type: 'button', onclick: () => recIn.click() }, icon('upload'), '記録を読み込む'),
        ui.status),
      ui.report,
      h('div.log-tools.fx-tools', ui.tabs, ui.find, ui.bulk, h('span.tools-right', ui.save)),
      ui.range, ui.list, ui.pager);
    fillSelect();
    drawReport();
    snap();
    drawTabs();
    drawList();
  }
  function fillSelect() {
    const ui = S.ui;
    if (!ui.select) return;
    const rows = S.sets.slice();
    if (!rows.some((s) => s.id === S.set.id)) rows.push({ id: S.set.id, name: S.set.name, n: -1 });
    ui.select.replaceChildren(...rows.map((s) => h('option', { value: s.id, selected: s.id === S.set.id },
      s.n < 0 ? `${s.name}（新しい記録）` : `${s.name}（${s.n}件）`)));
  }
  function drawReport() {
    const r = S.report, set = S.set, box = S.ui.report;
    const lines = [];
    if (!set.edits.length) lines.push(h('p', `記録「${set.name}」にはまだ直しがありません。直すと、このブラウザに覚えます。`));
    else {
      const miss = r.miss.concat(r.unclear);
      lines.push(h('p', `記録「${set.name}」の直しを当てました。`,
        h('b', `当てた ${r.hit}件`), ' ／ ', `すでに直っていた ${r.already}件`, ' ／ ', h('b', `当たらなかった ${miss.length}件`)));
      if (r.many) lines.push(h('p', `同じ本文の発言が複数あった直し ${r.many}件は、その発言すべてに当てました。`));
      if (miss.length) {
        lines.push(h('details',
          h('summary', '当たらなかった直しを見る'),
          h('p.hint', '当たらなかったのは、zeta で書き直した発言の直しか、別の部屋の直しです。別の部屋なら「新しい記録」で分けてください。記録からは消さずに残します。'),
          h('ul', miss.slice(0, 200).map((e) => h('li',
            `${e.no ? e.no + '件目あたり ' : ''}${e.name || ''}：${oneLine(e.orig, false, 50)}`,
            r.unclear.includes(e) ? '（同じ本文の発言が複数あり、直前の発言でも見分けられませんでした）' : '')),
            miss.length > 200 && h('li', `ほか ${miss.length - 200}件`))));
      }
    }
    if (S.inherited) lines.push(h('p', `このファイルに入っていた直し ${S.inherited}件を、記録に足しました。`));
    box.replaceChildren(...lines);
  }
  function drawTabs() {
    const ui = S.ui;
    if (!ui.tabs) return;
    const cnt = { bullet: S.counts.bullet, star: S.counts.star, dash: S.counts.dash, all: S.base.length, done: S.st.size };
    ui.tabs.replaceChildren(...TABS.map(([id, label]) => h('button', {
      type: 'button', role: 'tab', 'aria-pressed': String(S.tab === id),
      onclick: () => { if (S.tab === id) return; S.tab = id; S.page = 0; snap(); drawTabs(); drawList(); if (id === 'find') ui.find.focus(); }
    }, label, id in cnt && h('span.fx-n', cnt[id].toLocaleString()))));
    ui.find.hidden = S.tab !== 'find';
    ui.bulk.hidden = !(S.tab === 'bullet' && S.counts.bulk);
    ui.bulk.textContent = `まとめて直す（${S.counts.bulk}件）`;
    ui.save.disabled = !S.st.size;
  }
  /** 今のタブで並べる項目(タブを選んだ時に決める。直しても並びからは消さない) */
  function snap() {
    const n = S.base.length, out = [], t = S.tab;
    if (t === 'all') for (let i = 0; i < n; i++) out.push(i);
    else if (t === 'done') out.push(...[...S.st.keys()].sort((a, b) => a - b));
    else if (t === 'find') {
      const q = U.norm(S.q.trim());
      if (q) {
        if (!S.norm) S.norm = S.base.map((x) => U.norm(String(x.body) + ' ' + String(x.name || '')));
        for (let i = 0; i < n; i++) {
          const s = S.st.get(i);
          const txt = s && s.fields ? U.norm(itemNow(i).body + ' ' + String(S.base[i].name || '')) : S.norm[i];
          if (txt.includes(q)) out.push(i);
        }
      }
    } else for (let i = 0; i < n; i++) if (S.flags[i][t]) out.push(i);
    S.list = out;
  }
  function drawList() {
    const ui = S.ui, total = S.list.length, pages = Math.max(1, Math.ceil(total / PAGE));
    if (S.page >= pages) S.page = pages - 1;
    const from = S.page * PAGE, slice = S.list.slice(from, from + PAGE);
    ui.range.textContent = S.tab === 'find' && !S.q.trim() ? '探す言葉を入れると、その言葉が入る発言を並べます。'
      : total ? `${total.toLocaleString()}件のうち ${(from + 1).toLocaleString()}〜${(from + slice.length).toLocaleString()}件目` : '';
    ui.list.replaceChildren(...slice.map(card));
    if (!slice.length && !(S.tab === 'find' && !S.q.trim())) ui.list.append(h('p.hint.center', EMPTY[S.tab]));
    ui.pager.replaceChildren();
    if (pages > 1) {
      const go = (p) => { S.page = Math.min(pages - 1, Math.max(0, p)); drawList(); ui.list.scrollIntoView({ block: 'start' }); };
      const num = h('input', { type: 'number', min: 1, max: pages, value: S.page + 1, 'aria-label': 'ページ' });
      num.addEventListener('change', () => go((parseInt(num.value, 10) || 1) - 1));
      ui.pager.append(
        h('button.btn.btn-outline.btn-sm', { type: 'button', disabled: S.page === 0, onclick: () => go(S.page - 1) }, icon('left'), '前'),
        num, h('span', `/ ${pages.toLocaleString()} ページ`),
        h('button.btn.btn-outline.btn-sm', { type: 'button', disabled: S.page >= pages - 1, onclick: () => go(S.page + 1) }, '次', icon('right')));
    }
    requestAnimationFrame(() => ui.list.querySelectorAll('textarea').forEach(fit));
  }

  /* ---------------------------------------------------------------- 1 件ずつ */
  function whoOf(x) {
    const s = C.shapeOf(x);
    if (x.dream) return '夢';
    if (x.note === 'message' || s === 'message') return 'メッセージ';
    if (x.kind === 'narration') return '地の文';
    if (x.kind === 'info') return 'インフォボックス' + (x.name ? '・' + x.name : '');
    return x.name || (x.right ? 'あなた' : '相手');
  }
  function oneLine(s, tail, n) {
    const t = String(s || '').replace(/\s+/g, ' ').trim();
    n = n || 60;
    if (t.length <= n) return t;
    return tail ? '…' + t.slice(-n) : t.slice(0, n) + '…';
  }
  function fit(t) {
    t.style.height = 'auto';
    t.style.height = (t.scrollHeight + 3) + 'px';
  }
  /** 文を入れ替える(ブラウザの「元に戻す」(Ctrl+Z)が効くように、できれば入力として入れる) */
  function put(t, r) {
    const old = t.value, a = t.selectionStart;
    t.focus();
    t.setSelectionRange(0, t.value.length);
    let ok = false;
    try { ok = document.execCommand('insertText', false, r.value); } catch (e) { ok = false; }
    if (!ok || t.value !== r.value) { t.value = r.value; t.dispatchEvent(new Event('input', { bubbles: true })); }
    if (r.start != null) t.setSelectionRange(r.start, r.end);
    else { const c = C.caretAfter(old, r.value, a); t.setSelectionRange(c, c); }
  }
  function chipsOf(i) {
    const f = S.flags[i], s = S.st.get(i), out = [];
    if (f.bullet) out.push(h('span.fx-chip', '行頭が •'));
    if (f.star) out.push(h('span.fx-chip', '* が片方だけ'));
    if (f.dash) out.push(h('span.fx-chip', '-- のまま'));
    if (s && s.drop) out.push(h('span.fx-chip.drop', '消す'));
    else if (s) out.push(h('span.fx-chip.ok', '直した'));
    return out;
  }
  /** 表示の見本(書き出したファイルと同じ読み方。* が片方だけの行には印) */
  function lines(text) {
    const ls = String(text).split('\n').map((l) => l.trim()).filter(Boolean);
    return P.bodyNodes(String(text)).map((p, k) => { if (C.oddStar(ls[k])) p.append(h('span.fx-odd', '← * が片方だけ')); return p; });
  }
  function preview(y) {
    const shape = C.shapeOf(y);
    const cls = y.dream ? 'nar.dream' : y.note ? 'nar.note' : y.kind === 'narration' ? 'nar' : y.kind === 'info' ? 'info' : (y.right ? 'me' : 'them');
    return h('div.m.' + cls,
      y.name && y.kind !== 'narration' && h('div.nm', y.name),
      h('div.bb', lines(shape === 'message' ? C.msgLine(y) : y.body)),
      shape === 'message' && h('div.ph', y.messages.map((m) => h('p.pb.' + (m.right ? 'r' : 'l'), m.text))));
  }
  function card(i) {
    const x = S.base[i], shape = C.shapeOf(x), f = fieldsNow(i);
    const tas = [];
    let last = null;
    const ta = (val, label) => {
      const t = h('textarea', { rows: 1, spellcheck: 'false', 'aria-label': label });
      t.value = val;
      t.addEventListener('focus', () => { last = t; });
      t.addEventListener('input', () => { fit(t); edited(); });
      tas.push(t);
      return t;
    };
    let ed;
    if (shape === 'dream') {
      let k = 0;
      const pages = x.dream.pages.map((pg) => (Array.isArray(pg) ? pg : [pg]));
      ed = h('div.fx-ed.fx-dream', h('p.fx-dt', '☾' + x.dream.title),
        pages.map((pg, p) => h('div.fx-page', h('span.fx-pg', `${p + 1} / ${pages.length} ページ`),
          pg.map(() => { const v = f[k++]; return ta(v, `夢の ${p + 1} ページ目の段落`); }))));
    } else if (shape === 'message') {
      ed = h('div.fx-ed.fx-msg', h('p.fx-line', C.msgLine(x)),
        x.messages.map((m, k) => h('div.fx-pb.' + (m.right ? 'r' : 'l'),
          h('span.fx-pn', m.name || (m.right ? 'あなた' : '相手')), ta(f[k], `${m.name || ''}のメッセージ`))));
    } else {
      ed = h('div.fx-ed', ta(f[0], '本文'));
    }
    const chips = h('span.fx-chips');
    const pv = h('div.fx-pv-b');
    const el = h('article.fx-item',
      h('div.fx-hd', h('span.fx-no', `${(i + 1).toLocaleString()}件目`), h('b.fx-who', whoOf(x)), chips),
      ctx(i - 1, '前'), ed, ctx(i + 1, '次'));

    // 直す操作(押してもカーソルが欄から外れないように、mousedown を止める)
    const run = (name) => {
      if (isDrop(i)) return;
      // 押した時にカーソルのある欄(ボタンの mousedown を止めているので、ふつうはそのまま残る)。無ければ最後に触った欄
      const target = tas.includes(document.activeElement) ? document.activeElement : (last || tas[0]);
      const sel = target.selectionStart !== target.selectionEnd;
      // 「-- を ---」と、範囲を選んでいない「行頭の • を *」は、この発言の欄すべてに
      const targets = name === 'dash' || (name === 'bullet' && !sel) ? tas : [target];
      const fn = name === 'wrap1' ? C.OPS.wrap('*') : name === 'wrap2' ? C.OPS.wrap('**') : C.OPS[name];
      let did = false, need = false;
      for (const t of targets) {
        const r = fn(t.value, t.selectionStart, t.selectionEnd);
        if (!r) continue;
        if (r.need) { need = true; continue; }
        put(t, r);
        did = true;
      }
      if (need && !did) U.toast('先に、直したい所を選んでください');
      else if (!did) U.toast('直す所がありませんでした');
    };
    const op = (label, name) => h('button.btn.btn-outline.btn-sm', { type: 'button', onmousedown: (e) => e.preventDefault(), onclick: () => run(name) }, label);
    const dropBtn = h('button.btn.btn-outline.btn-sm.btn-danger-o', { type: 'button', onclick: () => {
      const s = S.st.get(i);
      if (s && s.drop) { if (s.fields) S.st.set(i, { fields: s.fields }); else S.st.delete(i); }
      else S.st.set(i, s && s.fields ? { drop: true, fields: s.fields } : { drop: true });
      changed(i);
      update();
    } });
    const backBtn = h('button.btn.btn-ghost.btn-sm', { type: 'button', onmousedown: (e) => e.preventDefault(), onclick: () => {
      const orig = C.fieldsOf(x);
      S.st.delete(i);
      tas.forEach((t, k) => { if (t.value !== orig[k]) put(t, { value: orig[k], start: 0, end: 0 }); });
      S.st.delete(i);
      changed(i);
      update();
    } }, icon('undo'), '元に戻す');
    el.append(
      h('div.fx-btns',
        op('行頭に *', 'head'), op('行末に *', 'tail'), op('選んだ所を * で囲む', 'wrap1'), op('選んだ所を ** で囲む', 'wrap2'),
        op('選んだ * を消す', 'unstar'), op('行頭の • を * に', 'bullet'), op('-- を --- に', 'dash'),
        h('span.fx-gap'), dropBtn, backBtn),
      h('div.fx-pv', h('span.fx-pv-l', '表示の見本'), pv));

    function edited() {
      if (isDrop(i)) return;
      const nf = tas.map((t) => t.value);
      if (C.sameFields(nf, C.fieldsOf(x))) S.st.delete(i); else S.st.set(i, { fields: nf });
      changed(i);
      update();
    }
    function update() {
      const s = S.st.get(i), drop = !!(s && s.drop);
      el.classList.toggle('is-done', !!s);
      el.classList.toggle('is-drop', drop);
      tas.forEach((t) => { t.readOnly = drop; });
      chips.replaceChildren(...chipsOf(i));
      dropBtn.textContent = drop ? '消すのをやめる' : 'この発言を消す';
      backBtn.disabled = !s;
      pv.replaceChildren(drop ? h('p.hint', '保存するファイルからはこの発言を消します。') : preview(itemNow(i)));
    }
    update();
    return el;
  }
  function ctx(j, label) {
    if (j < 0 || j >= S.base.length) return null;
    const y = itemNow(j);
    return h('p.fx-ctx', h('b', label), ` ${whoOf(y)}：${oneLine(y.body, label === '前')}`);
  }

  /* ---------------------------------------------------------------- まとめて直す(行頭の • だけ) */
  async function bulk() {
    const ids = [];
    S.flags.forEach((f, i) => { if (f.bulk) ids.push(i); });
    if (!ids.length) return;
    const ok = await U.confirmDialog({
      title: '行頭の • をまとめて直す',
      message: `${ids.length}件の発言で、「•」で始まり「*」で終わる行の「•」を外し、行が「*」で始まるように直します。「**」が入る行は直しません。「•」で始まって「*」で終わらない行がある発言は、箇条書きかもしれないので触りません。直したあとも、1件ずつ見直せます。`,
      okLabel: 'まとめて直す'
    });
    if (!ok) return;
    ids.forEach((i) => {
      const nf = fieldsNow(i).map(C.bulletFix);
      if (C.sameFields(nf, C.fieldsOf(S.base[i]))) S.st.delete(i); else S.st.set(i, { fields: nf });
      changed(i);
    });
    snap();
    drawList();
    U.toast(`${ids.length}件を直しました`);
  }

  /* ---------------------------------------------------------------- 保存 */
  function fileName() {
    return S.name.replace(/\.(html?|json)$/i, '').replace(/_直した$/, '') + '_直した.html';
  }
  function saveFile() {
    if (!S || !S.st.size) return;
    const items = C.outItems(S.base, S.st);
    const data = Object.assign({}, S.meta, { edited: { at: new Date().toISOString(), n: S.st.size }, items });
    delete data.items;
    data.items = items;   // items を最後に(collector.js の書き出しと同じ並び)
    U.download(fileName(), P.fileHtml(data), 'text/html;charset=utf-8');
  }

  /* ---------------------------------------------------------------- 記録の操作 */
  async function switchSet(id) {
    await flush();
    const set = id === S.set.id ? S.set : await loadSet(id);
    if (set) use(set);
  }
  function askName(title, label, value) {
    return new Promise((resolve) => {
      let result = null;
      const inp = h('input', { type: 'text', value, maxlength: 60, 'aria-label': label });
      const ok = () => { const v = inp.value.trim(); if (!v) { inp.focus(); return; } result = v; ctl.close(); };
      inp.addEventListener('keydown', (e) => { if (e.key === 'Enter' && !e.isComposing) { e.preventDefault(); ok(); } });
      const body = h('div.modal-body',
        h('div.field', h('label', label), inp),
        h('div.modal-foot',
          h('button.btn.btn-outline', { type: 'button', onclick: () => ctl.close() }, 'キャンセル'),
          h('button.btn.btn-primary', { type: 'button', onclick: ok }, 'OK')));
      const ctl = U.openDialog({ title, content: body, onClose: () => resolve(result) });
      setTimeout(() => { inp.focus(); inp.select(); }, 30);
    });
  }
  async function makeSet() {
    const name = await askName('新しい記録', '記録の名前（部屋の名前など）', S.title + ' 2');
    if (!name) return;
    await flush();
    const set = newSet(S.title, name);
    use(set);
    S.dirty = true;
    await flush();
    U.toast(`「${name}」を作りました`);
  }
  async function renameSet() {
    const name = await askName('記録の名前を変える', '記録の名前', S.set.name);
    if (!name || name === S.set.name) return;
    S.set.name = name;
    S.dirty = true;
    await flush();
    fillSelect();
    drawReport();
  }
  async function exportEdits() {
    await flush();
    const out = { tool: 'talklog', app: 'talklog-edits', version: 1, room: S.set.name, title: S.title, savedAt: new Date().toISOString(), from: S.name, edits: buildEdits() };
    U.download(`talklog_直しの記録_${U.safeName(S.set.name, 'edits').slice(0, 30)}_${U.stamp()}.json`, JSON.stringify(out, null, 1), 'application/json');
  }
  async function importEdits(f) {
    let j = null;
    try { j = JSON.parse(await f.text()); } catch (e) { j = null; }
    const edits = j && Array.isArray(j.edits) ? j.edits.filter((e) => e && typeof e.orig === 'string' && (typeof e.fixed === 'string' || e.drop)) : [];
    if (!edits.length) { U.toast('直しの記録が見つかりませんでした。「記録を書き出す」で保存した JSON を選んでください。', 'error'); return; }
    if (j.title && j.title !== S.title) {
      const go = await U.confirmDialog({ title: '記録を読み込む', message: `記録のトーク名は「${j.title}」で、開いているログの「${S.title}」と違います。読み込みますか？`, okLabel: '読み込む' });
      if (!go) return;
    }
    await flush();
    const name = String(j.room || j.name || '').trim() || S.set.name;
    let set = S.set;
    if (name !== S.set.name) {
      const row = S.sets.find((s) => s.name === name);
      set = (row && await loadSet(row.id)) || newSet(S.title, name);
    }
    const map = new Map();
    set.edits.forEach((e) => map.set(C.keyOf(e), e));
    edits.forEach((e) => map.set(C.keyOf(e), e));
    set.edits = [...map.values()];
    use(set);
    S.dirty = true;
    await flush();
    U.toast(`記録「${name}」に直しを ${edits.length}件読み込みました`);
  }

  window.TalklogFix = { open };
  // 確かめ用
  window.__talklogFix = { state: () => S, flush };
})();
