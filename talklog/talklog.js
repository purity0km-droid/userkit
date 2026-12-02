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
  fileIn.addEventListener('change', async () => {
    const f = fileIn.files[0];
    fileIn.value = '';
    if (!f) return;
    try {
      showLog(parseLog(await f.text(), f.name));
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
   */
  const JOIN_TAIL = 120;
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
      showLog(log, {
        report: j.report,
        save: () => U.download(`talklog_${U.safeName(j.title, 'talk').slice(0, 30)}_${U.stamp(new Date(j.savedAt))}_つなげた.html`, fileHtml(j), 'text/html;charset=utf-8')
      });
    } catch (e) {
      view.replaceChildren(h('p.field-error', e.message));
    }
  });

  /** つなげるために、talklog の書き出しをそのまま読む(夢の中身などの項目も落とさない) */
  function readRaw(text, name) {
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
      throw new Error(`「${name}」は、つなげられるファイルではありません。talklog で書き出したファイルを選んでください。`);
    }
    return { name, title: String(data.title || ''), savedAt: String(data.savedAt || ''), tool: String(data.tool || ''), continued: !!data.continued, items: data.items };
  }
  const sameItem = (a, b) => a.kind === b.kind && (a.name || '') === (b.name || '') && !!a.right === !!b.right && a.body === b.body;
  /** acc の終わりから tail 件の中で、next の始まりと重なる位置(at。無ければ -1)と、続けて一致した件数(run) */
  function joinPoint(acc, next, tail) {
    let best = -1, bestRun = 0;
    for (let i = acc.length - 1; i >= Math.max(0, acc.length - tail); i--) {
      let run = 0;
      while (i + run < acc.length && run < next.length && sameItem(acc[i + run], next[run])) run++;
      if (run > bestRun) { best = i; bestRun = run; }
    }
    return { at: best, run: bestRun };
  }
  function joinLogs(logs) {
    const titles = [...new Set(logs.map((l) => l.title))];
    if (titles.length > 1) throw new Error(`トーク名が違うファイルが混ざっています（${titles.map((t) => `「${t}」`).join('・')}）。同じトークのファイルだけを選んでください。`);
    const time = (l) => Date.parse(l.savedAt) || 0;
    const sorted = logs.slice().sort((a, b) => time(a) - time(b));
    let acc = null, base = null, used = [], report = [], parts = [];
    // 土台にする(それまでにつないだファイルは使わない)
    const begin = (l) => {
      report = used.map((u) => `使わなかった: ${u.name}（あとで最初から書き出した「${l.name}」に含まれるため）`);
      acc = l.items.slice();
      base = l;
      used = [l];
      report.push(`もとにした: ${l.name}（${acc.length}件）`);
      parts = [{ savedAt: l.savedAt, tool: l.tool, n: acc.length }];
    };
    const append = (l, at, note) => {
      const overlap = acc.length - at;
      acc = acc.slice(0, at).concat(l.items);
      used.push(l);
      report.push(`つなげた: ${l.name}（${l.items.length}件。前のファイルと ${overlap} 件が重なり、重なった所は新しい方を使いました${note || ''}）`);
      parts.push({ savedAt: l.savedAt, tool: l.tool, n: l.items.length });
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
      const hit = p.at >= 0 && p.run >= Math.min(3, l.items.length);
      if (hit && p.at > 0) append(l, p.at, '。途中から書き出したファイルです');
      else if (hit || l.items.length >= acc.length) begin(l);
      else throw new Error(`「${l.name}」は、前のファイルとつながる所が見つかりませんでした。途中から書き出したファイルなら、間の発言が抜けています。最初から書き出したファイルなら、それより前に保存したファイルを外して選び直してください。`);
    }
    return { title: base.title, savedAt: sorted[sorted.length - 1].savedAt, tool: base.tool, items: acc, parts, report };
  }
  /** ビューアで見せる形(parseLog と同じ。夢は地の文として出る) */
  function viewItem(x) {
    const s = (v) => (v == null ? '' : String(v));
    return { kind: ['speech', 'narration', 'info'].includes(x.kind) ? x.kind : 'speech', name: s(x.name), right: !!x.right, body: s(x.body) };
  }
  /**
   * つないだログを、collector.js の buildHtml と同じ形のファイルにする(Talklog Viewer・usermovie・userhome がそのまま読む)。
   * tool は土台のファイルの版(Talklog Viewer は 1.2.0 の読み違いだけを版で直すため)。parts に元のファイルの保存日時・版・件数
   */
  function fileHtml(j) {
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
    const data = JSON.stringify({ app: 'talklog', version: 1, tool: j.tool, title: j.title, savedAt: j.savedAt, joined: j.parts, items: j.items }).replace(/</g, '\\u003c');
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
    const when = new Date(j.savedAt);
    return '<!DOCTYPE html><html lang="ja"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">' +
      '<title>' + esc(j.title) + ' — talklog</title><style>' + css + '</style></head><body><div class="wrap">' +
      '<header><h1>' + esc(j.title) + '</h1><div class="meta">最後の書き出し: ' + esc(isNaN(when) ? '' : when.toLocaleString('ja-JP')) + ' ／ ' + j.items.length + '件 ／ ' + j.parts.length + '個のファイルをつなげた</div></header>' +
      rows +
      '<footer>talklog で保存したトークです(zeta非公式ツール)。発言の日時は保存されません。</footer>' +
      '</div><script type="application/json" id="talklog-data">' + data + '</' + 'script></body></html>';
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
          h('button.btn.btn-outline.btn-sm', { type: 'button', onclick: () => U.copyText(toText(log, filtered())) }, icon('copy'), 'コピー'),
          h('button.btn.btn-outline.btn-sm', { type: 'button', onclick: () => U.download(`${U.safeName(log.title, 'talk')}.txt`, toText(log, filtered()), 'text/plain;charset=utf-8') }, icon('download'), 'テキストで保存'),
          h('button.btn.btn-outline.btn-sm', { type: 'button', onclick: () => window.print() }, icon('file'), '印刷・PDF'))),
      list);
    draw();
    view.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }
})();
