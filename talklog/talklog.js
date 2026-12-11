/* talklog ページ: 端末ごとの手順(ユーザースクリプト) と 書き出したログのビューア */
(function () {
  'use strict';
  const { h, icon } = U;

  Kit.mountBar('talklog');
  document.body.append(Kit.footer());
  U.hydrateIcons(document);

  /* ---------------------------------------------------------------- 端末ごとの手順 */
  const tabs = [...document.querySelectorAll('.dev-tabs button')];
  const showDev = (dev) => {
    tabs.forEach((b) => b.setAttribute('aria-pressed', b.dataset.dev === dev ? 'true' : 'false'));
    document.querySelectorAll('[data-dev-panel]').forEach((p) => { p.hidden = p.dataset.devPanel !== dev; });
  };
  tabs.forEach((b) => b.addEventListener('click', () => showDev(b.dataset.dev)));
  const ua = navigator.userAgent;
  if (/iPhone|iPad|iPod/.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1)) showDev('ios');
  else if (/Android/.test(ua)) showDev('android');

  // ブックマークレットは 2026-11 の zeta の更新(トークが別オリジンの iframe へ)で使えなくなったので、手順はユーザースクリプトだけ

  /* ---------------------------------------------------------------- ビューア */
  const fileIn = document.getElementById('log-file');
  const view = document.getElementById('log-view');
  document.getElementById('open-log').addEventListener('click', () => fileIn.click());
  // 日記とスマホのファイル(1.5.0〜。JSON は id="talklog-plugins")は、ここでは読まず Talklog Viewer の「日記とスマホ」を案内する
  const PLUG_URL = 'https://purity0km-droid.github.io/log-viewer/#plugins';
  const isPlugFile = (text) => /<script[^>]*id=["']talklog-plugins["']/i.test(text) || /^\s*\{[^]{0,200}"kind"\s*:\s*"plugins"/.test(text);
  fileIn.addEventListener('change', async () => {
    const f = fileIn.files[0];
    fileIn.value = '';
    if (!f) return;
    try {
      const text = await f.text();
      if (isPlugFile(text)) {
        view.replaceChildren(h('p.field-error', '日記とスマホのファイルはここでは読めません。',
          h('a', { href: PLUG_URL, target: '_blank', rel: 'noopener' }, 'Talklog Viewer の「日記とスマホ」'), 'で読めます。'));
        return;
      }
      showLog(parseLog(text, f.name));
    } catch (e) {
      view.replaceChildren(h('p.field-error', e.message));
    }
  });
  view.addEventListener('dragover', (e) => e.preventDefault());

  /* ---------------------------------------------------------------- ファイルをつなげる(2026-12-01) */
  /*
   * 「前回の続きから」(collector 1.4.3〜。JSON の continued)で書き出したファイルを、前のファイルとつないで 1 つにする。
   * このページの中だけで行い、zeta には触れない。発言の番号はファイルに入っていない(共有したファイルからアカウントをたどれないように)ので、文で照らし合わせる:
   *   続きのファイルの最初の項目を、それまでにつないだ分の終わりの近く(JOIN_TAIL 件)から探し、そこから先は新しいファイルの中身にする
   *   (前回の最後の返答を作り直していても、新しい方が残る)。続く項目まで一致する長さがいちばん長い所、同じなら後ろの方を選ぶ。
   * 保存した順に見ていき、continued の無いファイル(1.4.2 までは全部これ)は中身で見分ける(2026-12-02):
   *   最初から書き出した物(始まりがつないだ分の始まりと同じ。つながる所が無くても、つないだ分より件数が多い物)は、それまでの分の代わりに土台にする。
   *   途中から書き出した物(遡る前に書き出した・手で途中から書き出した)は、つないだ分のどこかと 3 件以上重なれば、そこでつなぐ。
   * 夢とメッセージの行(extra)は、書き出したときの設定や版で有ったり無かったりするので、重なりを探すときは発言と地の文(core)だけで照らす。
   * 新しい方を使う所(土台にしたファイル・重なった所)に無い夢とメッセージの中身は、前のファイルから同じ所へ引き継ぐ(carryExtras。1.4.7、2026-12-02 ユーザー依頼)
   */
  const JOIN_TAIL = 120;
  const isExtra = (x) => !!x.dream || x.note === 'message';
  const coreIdx = (arr) => arr.reduce((out, x, i) => (isExtra(x) || out.push(i), out), []);
  const joinIn = document.getElementById('join-file');
  document.getElementById('join-log').addEventListener('click', () => joinIn.click());
  joinIn.addEventListener('change', async () => {
    const files = [...joinIn.files];
    joinIn.value = '';
    if (!files.length) return;
    try {
      if (files.length < 2) throw new Error('つなげるには、talklog で書き出したファイルを 2 つ以上選んでください。');
      const logs = [];
      for (const f of files) logs.push(readRaw(await f.text(), f.name));
      const j = joinLogs(logs);
      const log = { title: j.title, savedAt: j.savedAt, items: j.items.map(viewItem) };
      const name = `talklog_${U.safeName(j.title, 'talk').slice(0, 30)}_${U.stamp(new Date(j.savedAt))}_つなげた.html`;
      const data = { app: 'talklog', version: 1, tool: j.tool, title: j.title, savedAt: j.savedAt, joined: j.parts, items: j.items };
      showLog(log, {
        report: j.report,
        save: () => U.download(name, fileHtml(data), 'text/html;charset=utf-8'),
        fix: () => window.TalklogFix.open({ name, data })
      });
    } catch (e) {
      view.replaceChildren(h('p.field-error', e.message));
    }
  });

  /** talklog の書き出しの JSON をそのまま読む(夢の中身などの項目も落とさない)。what = 「つなげられる」「直せる」 */
  function readData(text, name, what) {
    const t = text.trim();
    let data = null;
    try {
      if (t.startsWith('{')) data = JSON.parse(t);
      else {
        const node = new DOMParser().parseFromString(text, 'text/html').getElementById('talklog-data');
        if (node) data = JSON.parse(node.textContent);
      }
    } catch (e) { data = null; }
    if (!data || data.app !== 'talklog' || !Array.isArray(data.items) || !data.items.length) {
      throw new Error(`「${name}」は、${what || 'つなげられる'}ファイルではありません。talklog で書き出したファイルを選んでください。`);
    }
    return data;
  }
  /** つなげるために読む */
  function readRaw(text, name) {
    const data = readData(text, name);
    return { name, title: String(data.title || ''), savedAt: String(data.savedAt || ''), tool: String(data.tool || ''), continued: !!data.continued, items: data.items };
  }
  // 照らし合わせる本文。「4. 書き出したログを直す」で直した項目は、直す前の本文(unedited)で照らす(直したファイルもつなげられるように)
  const origBody = (x) => (x.unedited && typeof x.unedited.body === 'string' ? x.unedited.body : x.body);
  const sameItem = (a, b) => a.kind === b.kind && (a.name || '') === (b.name || '') && !!a.right === !!b.right && origBody(a) === origBody(b);
  /**
   * acc の終わりから tail 件の中で、next の始まりと重なる位置(at = acc の番号。無ければ -1)と、続けて一致した件数(run)。
   * 夢とメッセージの行は飛ばして、発言と地の文だけで照らす
   */
  function joinPoint(acc, next, tail) {
    const ai = coreIdx(acc), ni = coreIdx(next);
    let best = -1, bestRun = 0;
    for (let p = ai.length - 1; p >= 0 && ai[p] >= acc.length - tail; p--) {
      let run = 0;
      while (p + run < ai.length && run < ni.length && sameItem(acc[ai[p + run]], next[ni[run]])) run++;
      if (run > bestRun) { best = ai[p]; bestRun = run; }
    }
    return { at: best, run: bestRun };
  }
  /**
   * 2 つの並び(文字列)の対応。a の番号 → b の番号。ほとんど同じ並びを前から合わせ、食い違ったら近くで 2 件続けて合う所を探す(差が SYNC_MAX を超えたらあきらめる)
   */
  const SYNC_MAX = 400;
  function matchSeq(a, b) {
    const m = new Map();
    let i = 0, j = 0;
    while (i < a.length && j < b.length) {
      if (a[i] === b[j]) { m.set(i, j); i++; j++; continue; }
      let hit = null;
      for (let d = 1; d <= SYNC_MAX && !hit; d++) {
        for (let s = 0; s <= d; s++) {
          const ii = i + s, jj = j + d - s;
          if (ii < a.length && jj < b.length && a[ii] === b[jj] && (ii + 1 >= a.length || jj + 1 >= b.length || a[ii + 1] === b[jj + 1])) { hit = [ii, jj]; break; }
        }
      }
      if (!hit) break;
      [i, j] = hit;
    }
    return m;
  }
  /**
   * 新しい並び(neu)を土台にして、古い並び(old)にだけある夢とメッセージの中身を、同じ発言の後ろへ差し込む。
   * 発言と地の文で対応を取り、対応した発言の後ろにある extra の並びどうしを合わせる(対応しない発言 = 作り直した返答などの後ろの物は捨てる)。
   * 同じ夢(題)・同じメッセージの行(1 行目)が両方にあれば、夢は長い方、メッセージは中身のある方を使う。
   * 戻り値の carried は古い方から入れた夢と、中身のあるメッセージの行(報告に数える)
   */
  function carryExtras(old, neu) {
    const key = (x) => [x.kind, x.name || '', x.right ? 1 : 0, origBody(x)].join('\u0001');
    const oc = coreIdx(old), nc = coreIdx(neu);
    const pair = matchSeq(oc.map((i) => key(old[i])), nc.map((i) => key(neu[i])));
    const back = new Map();   // neu の core の番号 → old の core の番号(先頭の前は -1)
    pair.forEach((q, p) => back.set(q, p));
    if (pair.get(0) === 0) back.set(-1, -1);
    // core の番号ごとに、その後ろ(先頭の前は -1)にある extra の並び
    const runsOf = (arr) => {
      const runs = new Map();
      let p = -1;
      arr.forEach((x) => {
        if (!isExtra(x)) { p++; return; }
        if (!runs.has(p)) runs.set(p, []);
        runs.get(p).push(x);
      });
      return runs;
    };
    const oldRuns = runsOf(old), newRuns = runsOf(neu);
    const id = (x) => (x.dream ? 'd' + (x.dream.title || '') : 'n' + String(origBody(x)).split('\n')[0]);
    const hasMsg = (x) => Array.isArray(x.messages) && x.messages.length > 0;
    const carried = [];
    const mergeRun = (from, into) => {
      const out = into.slice();
      let at = 0;
      for (const o of from) {
        const k = out.findIndex((x, i) => i >= at && id(x) === id(o));
        if (k < 0) {
          out.splice(at++, 0, o);
          if (o.dream || hasMsg(o)) carried.push(o);
          continue;
        }
        const n = out[k];
        if ((o.dream && String(o.body).length > String(n.body).length) || (!o.dream && hasMsg(o) && !hasMsg(n))) { out[k] = o; carried.push(o); }
        at = k + 1;
      }
      return out;
    };
    const items = [];
    const put = (q) => {
      const run = newRuns.get(q) || [];
      const p = back.get(q);
      items.push(...(p === undefined ? run : mergeRun(oldRuns.get(p) || [], run)));
    };
    put(-1);
    nc.forEach((i, q) => { items.push(neu[i]); put(q); });
    return { items, carried };
  }
  // トーク名を読めなかった書き出しの題(talklog 1.6.1 は、zeta の枠が新しくなった 2026-12-12 から、題がすべて「zeta」になった)
  const unnamedTitle = (t) => !t || /^zeta$/i.test(t) || t === 'トーク';
  function joinLogs(logs) {
    // 題が「zeta」のファイルは、名前のあるファイルとつなげられる(つないだ題は名前のある方)。同じトークかどうかは、下のつなぎ目で中身を照らして確かめる
    const titles = [...new Set(logs.map((l) => l.title).filter((t) => !unnamedTitle(t)))];
    if (titles.length > 1) throw new Error(`トーク名が違うファイルが混ざっています（${titles.map((t) => `「${t}」`).join('・')}）。同じトークのファイルだけを選んでください。`);
    const title = titles.length ? titles[0] : logs[0].title;
    const mixed = titles.length > 0 && logs.some((l) => unnamedTitle(l.title));
    const time = (l) => Date.parse(l.savedAt) || 0;
    const sorted = logs.slice().sort((a, b) => time(a) - time(b));
    let acc = null, base = null, used = [], report = [];
    const skipped = [];   // 使わなかったファイルの報告(土台を何度替えても残す)
    // 引き継いだ夢とメッセージの中身を、元のファイルごとに数える
    const origin = new Map();
    logs.forEach((l) => l.items.forEach((x) => origin.set(x, l)));
    const tally = (carried) => {
      const by = new Map();
      carried.forEach((x) => {
        const l = origin.get(x);
        if (!l) return;
        const t = by.get(l) || { dreams: 0, msgs: 0 };
        if (x.dream) t.dreams++; else t.msgs++;
        by.set(l, t);
      });
      return by;
    };
    const what = (t) => [t.dreams ? `夢 ${t.dreams} 件` : '', t.msgs ? `メッセージの中身 ${t.msgs} 件` : ''].filter(Boolean).join('と');
    // 土台にする(それまでにつないだファイルからは、夢とメッセージの中身だけを引き継ぐ)
    const begin = (l) => {
      let kept = [];
      report = [];
      if (acc) {
        const c = carryExtras(acc, l.items);
        const by = tally(c.carried);
        used.forEach((u) => {
          if (by.has(u)) report.push(`${what(by.get(u))}を引き継いだ: ${u.name}（発言は、あとで最初から書き出した「${l.name}」に含まれるため）`);
          else skipped.push(`使わなかった: ${u.name}（あとで最初から書き出した「${l.name}」に含まれるため）`);
        });
        kept = used.filter((u) => by.has(u));
        acc = c.items;
      } else {
        acc = l.items.slice();
      }
      base = l;
      used = kept.concat(l);
      report.push(`もとにした: ${l.name}（${l.items.length}件）`);
    };
    const append = (l, at, note) => {
      const overlap = acc.length - at;
      // 重なりの始まりの前にある夢・メッセージの行も、新しいファイルの頭と合わせる(二重にしない)
      let cut = at;
      while (cut > 0 && isExtra(acc[cut - 1])) cut--;
      const c = carryExtras(acc.slice(cut), l.items);
      acc = acc.slice(0, cut).concat(c.items);
      used.push(l);
      const t = { dreams: 0, msgs: 0 };
      tally(c.carried).forEach((v) => { t.dreams += v.dreams; t.msgs += v.msgs; });
      const kept = t.dreams || t.msgs ? `。前のファイルにだけあった${what(t)}は残しました` : '';
      report.push(`つなげた: ${l.name}（${l.items.length}件。前のファイルと ${overlap} 件が重なり、重なった所は新しい方を使いました${note || ''}${kept}）`);
    };
    for (const l of sorted) {
      if (!acc) { begin(l); continue; }
      if (l.continued) {
        const p = joinPoint(acc, l.items, JOIN_TAIL);
        if (p.at < 0) throw new Error(`「${l.name}」の始まりが、その前のファイルの終わりの近くで見つかりませんでした。「前回の続きから」で書き出したファイルかどうかと、間のファイルが抜けていないかを確かめてください。`);
        append(l, p.at);
        continue;
      }
      // 「前回の続きから」の印が無いファイルは、最初から書き出した物か、途中から書き出した物かを中身で見分ける
      const p = joinPoint(acc, l.items, acc.length);
      const hit = p.at >= 0 && p.run >= Math.min(3, coreIdx(l.items).length);
      if (hit && p.at > coreIdx(acc)[0]) append(l, p.at, '。途中から書き出したファイルです');
      else if (hit) begin(l);
      // 中身がつながらない長いファイルは、最初から書き出し直した物とみなす。ただし題が「zeta」のファイルが混ざっているときは、
      // 別のトークのファイルを土台にしないように、中身がつながるときだけにする
      else if (l.items.length >= acc.length && mixed && (unnamedTitle(l.title) || unnamedTitle(base.title))) {
        throw new Error(`「${l.name}」は、前のファイルとつながる所が見つかりませんでした。題が「zeta」のファイルは、中身がつながるときだけ、ほかのファイルとつなげます。同じトークのファイルかどうかを確かめてください。`);
      }
      else if (l.items.length >= acc.length) begin(l);
      else throw new Error(`「${l.name}」は、前のファイルとつながる所が見つかりませんでした。途中から書き出したファイルなら、間の発言が抜けています。最初から書き出したファイルなら、それより前に保存したファイルを外して選び直してください。`);
    }
    const parts = used.map((l) => ({ savedAt: l.savedAt, tool: l.tool, n: l.items.length }));
    return { title, savedAt: sorted[sorted.length - 1].savedAt, tool: base.tool, items: acc, parts, report: skipped.concat(report) };
  }
  /** ビューアで見せる形(parseLog と同じ。夢は地の文として出る) */
  function viewItem(x) {
    const s = (v) => (v == null ? '' : String(v));
    return { kind: ['speech', 'narration', 'info'].includes(x.kind) ? x.kind : 'speech', name: s(x.name), right: !!x.right, body: s(x.body) };
  }
  /**
   * つないだログ・直したログを、collector.js の buildHtml と同じ形のファイルにする(Talklog Viewer・usermovie・userhome がそのまま読む)。
   * data = JSON の中身そのもの(app・version・tool・title・savedAt・items と、つないだら joined・直したら edited)。
   * つないだ物の tool は土台のファイルの版(Talklog Viewer は 1.2.0 の読み違いだけを版で直すため)。joined に元のファイルの保存日時・版・件数
   */
  function fileHtml(data) {
    const j = data;
    const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
    const lineHtml = (body) => String(body).split('\n').map((l) => {
      l = l.trim();
      if (!l) return '';
      const action = /^\*[^*].*\*$/.test(l) && l.indexOf('**') === -1;
      const x = esc(l).replace(/\*\*(.+?)\*\*/g, '<b>$1</b>').replace(/\*(.+?)\*/g, '<i>$1</i>');
      return '<p' + (action ? ' class="act"' : '') + '>' + x + '</p>';
    }).filter(Boolean).join('');
    const rows = j.items.map((x) => {
      const cls = x.dream ? 'nar dream' : x.note ? 'nar note' : x.kind === 'narration' ? 'nar' : x.kind === 'info' ? 'info' : (x.right ? 'me' : 'them');
      const phone = Array.isArray(x.messages) && x.messages.length ? '<div class="ph">' + x.messages.map((m) =>
        '<p class="pb ' + (m.right ? 'r' : 'l') + '">' + esc(m.text) + '</p>').join('') + '</div>' : '';
      return '<div class="m ' + cls + '">' + (x.name && x.kind !== 'narration' ? '<div class="nm">' + esc(x.name) + '</div>' : '') +
        '<div class="bb">' + lineHtml(phone ? String(x.body).split('\n')[0] : x.body) + '</div>' + phone + '</div>';
    }).join('\n');
    const json = JSON.stringify(j).replace(/</g, '\\u003c');
    const css = [
      ':root{--bg:#f5f7fb;--them:#fff;--me:#e9e6ff;--line:#e6e3fa;--text:#2c2c2c;--muted:#6b6478;--accent:#6d5dfc}',
      '*{box-sizing:border-box}body{margin:0;background:var(--bg);color:var(--text);font:15px/1.75 "Hiragino Sans","Yu Gothic UI","Meiryo",system-ui,sans-serif}',
      '.wrap{max-width:760px;margin:0 auto;padding:28px 18px 60px}',
      'header{border-bottom:3px solid var(--accent);padding-bottom:12px;margin-bottom:22px}',
      'h1{font-size:20px;margin:0 0 4px}.meta{font-size:12px;color:var(--muted)}',
      '.m{display:flex;flex-direction:column;margin:12px 0;max-width:84%}',
      '.m.them{align-items:flex-start;margin-right:auto}.m.me{align-items:flex-end;margin-left:auto}',
      '.nm{font-size:12px;font-weight:700;color:var(--muted);margin:0 0 3px 4px}',
      '.bb{padding:10px 15px;border-radius:16px;border:1px solid var(--line);white-space:normal;overflow-wrap:anywhere}',
      '.them .bb{background:var(--them);border-top-left-radius:4px}.me .bb{background:var(--me);border-color:#d6d0fb;border-top-right-radius:4px}',
      '.bb p{margin:3px 0}.bb p.act,.nar p{color:var(--muted);font-style:italic}',
      '.m.nar{max-width:100%;margin:14px 6%;align-items:stretch}.nar .bb{background:transparent;border:0;border-left:3px solid var(--line);border-radius:0;padding:4px 14px}',
      '.dream .bb{border-left-color:#b9b0f7}.dream .bb p{font-style:normal}.dream .bb p:first-child{color:var(--accent);font-weight:700}',
      '.note .bb{border-left:0;text-align:center;font-size:12.5px}.note .bb p{font-style:normal}',
      '.ph{display:flex;flex-direction:column;gap:4px;width:min(360px,100%);margin:4px auto 0;padding:10px 12px;border-radius:18px;background:#ecebf3}',
      '.ph .pb{margin:0;padding:6px 12px;border-radius:16px;max-width:80%;font-size:13.5px;line-height:1.55;font-style:normal;white-space:pre-wrap;overflow-wrap:anywhere}',
      '.ph .pb.l{align-self:flex-start;background:#fff;border:1px solid var(--line);color:var(--text)}.ph .pb.r{align-self:flex-end;background:#0a84ff;color:#fff}',
      '.m.info{max-width:100%;align-items:stretch}.info .nm{color:var(--accent)}.info .bb{background:#f3f1ff;border-style:dashed;font-size:13.5px}',
      'footer{margin-top:40px;font-size:11.5px;color:var(--muted);text-align:center}',
      '@media print{body{background:#fff}.m{break-inside:avoid}}'
    ].join('\n');
    // 見出しの下の 1 行(書き出し: collector.js と同じ ／ つないだ物 ／ 直した数)
    const when = new Date(j.savedAt), at = isNaN(when) ? '' : when.toLocaleString('ja-JP');
    let meta = Array.isArray(j.joined) ? `最後の書き出し: ${at} ／ ${j.items.length}件 ／ ${j.joined.length}個のファイルをつなげた`
      : `書き出し: ${at} ／ ${j.items.length}件` + (j.continued ? ' ／ 前回の書き出しの続きから' : '');
    if (j.edited) meta += ` ／ ${j.edited.n}件を直した`;
    return '<!DOCTYPE html><html lang="ja"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">' +
      '<title>' + esc(j.title) + ' — talklog</title><style>' + css + '</style></head><body><div class="wrap">' +
      '<header><h1>' + esc(j.title) + '</h1><div class="meta">' + esc(meta) + '</div></header>' +
      rows +
      '<footer>talklog で保存したトークです(zeta非公式ツール)。発言の日時は保存されません。</footer>' +
      '</div><script type="application/json" id="talklog-data">' + json + '</' + 'script></body></html>';
  }

  /** talklog の書き出し(HTML/JSON)を読む。ほかのツールの chatlog 形式も読めるようにしておく */
  function parseLog(text, name) {
    let data = null;
    const t = text.trim();
    if (t.startsWith('{')) {
      data = JSON.parse(t);
    } else {
      const doc = new DOMParser().parseFromString(text, 'text/html');
      const node = doc.getElementById('talklog-data') || doc.getElementById('chatlog-data');
      if (!node) throw new Error('トークのデータが見つかりませんでした。talklog で書き出したファイルを選んでください。');
      data = JSON.parse(node.textContent);
    }
    const s = (v) => (v == null ? '' : String(v));
    if (Array.isArray(data.items)) {
      return {
        title: s(data.title) || name, savedAt: s(data.savedAt),
        items: data.items.map((x) => ({ kind: ['speech', 'narration', 'info'].includes(x.kind) ? x.kind : 'speech', name: s(x.name), right: !!x.right, body: s(x.body) }))
      };
    }
    if (Array.isArray(data.turns)) {
      // 他ツールの形式: { who:'自分'|'相手', name, body, kind? }
      return {
        title: s(data.title) || name, savedAt: s(data.savedAt),
        items: data.turns.map((x) => {
          const narr = x.name === '地の文';
          return { kind: x.kind === 'info' ? 'info' : narr ? 'narration' : 'speech', name: narr ? '' : s(x.name), right: x.who === '自分', body: s(x.body) };
        })
      };
    }
    throw new Error('読み取れない形式のファイルです。');
  }

  function bodyNodes(body) {
    return body.split('\n').map((l) => l.trim()).filter(Boolean).map((l) => {
      const act = /^\*[^*].*\*$/.test(l) && !l.includes('**');
      const p = h('p' + (act ? '.act' : ''));
      // **太字** と *斜体* を、テキストのまま安全に組み立てる
      l.split(/(\*\*[^*]+\*\*|\*[^*]+\*)/).forEach((part) => {
        if (/^\*\*[^*]+\*\*$/.test(part)) p.append(h('b', part.slice(2, -2)));
        else if (/^\*[^*]+\*$/.test(part)) p.append(h('i', part.slice(1, -1)));
        else if (part) p.append(part);
      });
      return p;
    });
  }

  function toText(log, items) {
    const lines = [`【${log.title}】`];
    if (log.savedAt) lines.push(`保存: ${new Date(log.savedAt).toLocaleString('ja-JP')} ／ ${items.length}件`);
    lines.push('');
    items.forEach((x) => {
      if (x.kind === 'narration') lines.push('(地の文) ' + x.body.replace(/\n/g, '\n　'));
      else if (x.kind === 'info') lines.push('[インフォボックス]\n' + x.body);
      else lines.push(`${x.name || (x.right ? 'あなた' : '相手')}：\n${x.body}`);
      lines.push('');
    });
    return lines.join('\n');
  }

  /** extra(つなげたとき): { report: 文の配列, save: 1 つのファイルに保存する関数 } */
  function showLog(log, extra) {
    const st = { q: '', narr: true, info: true };
    const q = h('input', { type: 'search', placeholder: '発言を検索', 'aria-label': '発言を検索' });
    const narr = h('input', { type: 'checkbox', checked: true });
    const info = h('input', { type: 'checkbox', checked: true });
    const count = h('span.hint');
    const list = h('div.log-list');
    const names = {};
    log.items.forEach((x) => { if (x.kind === 'speech') { const k = x.name || (x.right ? 'あなた' : '相手'); names[k] = (names[k] || 0) + 1; } });
    const filtered = () => log.items.filter((x) => {
      if (x.kind === 'narration' && !st.narr) return false;
      if (x.kind === 'info' && !st.info) return false;
      return !st.q || U.norm(x.body + ' ' + x.name).includes(U.norm(st.q));
    });
    const draw = () => {
      const items = filtered();
      count.textContent = `${items.length} / ${log.items.length}件`;
      list.replaceChildren(...items.map((x) => {
        const cls = x.kind === 'narration' ? 'nar' : x.kind === 'info' ? 'info' : (x.right ? 'me' : 'them');
        return h('div.m.' + cls, x.name && x.kind !== 'narration' && h('div.nm', x.name), h('div.bb', bodyNodes(x.body)));
      }));
      if (!items.length) list.append(h('p.hint.center', '当てはまる発言がありません。'));
    };
    q.addEventListener('input', () => { st.q = q.value.trim(); draw(); });
    narr.addEventListener('change', () => { st.narr = narr.checked; draw(); });
    info.addEventListener('change', () => { st.info = info.checked; draw(); });

    view.replaceChildren(
      h('div.log-meta',
        h('h3', log.title),
        h('p.hint', [log.savedAt && `${extra ? '最後の書き出し' : '保存'}: ${new Date(log.savedAt).toLocaleString('ja-JP')}`, `全${log.items.length}件`,
          Object.entries(names).sort((a, b) => b[1] - a[1]).map(([k, v]) => `${k} ${v}`).join(' ・ ')].filter(Boolean).join(' ／ ')),
        extra && h('ul.join-report', extra.report.map((t) => h('li', t)))),
      h('div.log-tools',
        q,
        h('label.check', narr, '地の文'),
        h('label.check', info, 'インフォボックス'),
        count,
        h('span.tools-right',
          extra && h('button.btn.btn-primary.btn-sm', { type: 'button', onclick: extra.save }, icon('download'), '1つのファイルに保存'),
          extra && extra.fix && h('button.btn.btn-outline.btn-sm', { type: 'button', onclick: extra.fix }, icon('edit'), 'このまま直す'),
          h('button.btn.btn-outline.btn-sm', { type: 'button', onclick: () => U.copyText(toText(log, filtered())) }, icon('copy'), 'コピー'),
          h('button.btn.btn-outline.btn-sm', { type: 'button', onclick: () => U.download(`${U.safeName(log.title, 'talk')}.txt`, toText(log, filtered()), 'text/plain;charset=utf-8') }, icon('download'), 'テキストで保存'),
          h('button.btn.btn-outline.btn-sm', { type: 'button', onclick: () => window.print() }, icon('file'), '印刷・PDF'))),
      list);
    draw();
    view.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }

  // 「4. 書き出したログを直す」(fix.js)と分け合う物
  window.TalklogPage = { readData, fileHtml, bodyNodes };
})();
