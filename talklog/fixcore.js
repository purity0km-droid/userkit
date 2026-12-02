/*
 * talklog のページ「4. 書き出したログを直す」の中身(画面に依らない所。2026-12-02)。ページ(fix.js)と、確かめ用の Node の両方で読む。
 * 下敷きは ZetaLinks/tools/logedit(前の道具)。決まりはそこの README と同じ:
 *   - 直しの鍵は「元の本文」。番号は使わない(書き出し直すと、場面のかたまりごと並びが入れ替わることがあるため)。
 *   - 同じ本文の発言が複数あるときは、直前の発言(夢とメッセージの行は飛ばす)の元の本文で見分ける(before)。
 *     before の無い直し(前の道具の編集表)は、同じ本文の発言すべてに当てる(前の道具と同じ)。
 *   - **……** は太字。* の数を数えるときは外す。zeta は行をまたいで * を閉じられないので、行ごとに数える。
 *   - まとめて直すのは行頭の • だけ(bulletFix。前の道具の規則そのまま)。部屋ごとの方針と、本編でない発言の自動の見分けは入れない(2026-12-02 ユーザー)。
 * 直せる欄(fields): ふつうの発言は本文 1 つ、夢はページの段落ごと、中身のあるメッセージの行は吹き出しごと。
 */
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.TalklogFixCore = api;
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  const str = (v) => (v == null ? '' : String(v));
  const isExtra = (x) => !!x.dream || x.note === 'message';

  /* ---------------------------------------------------------------- 直せる欄 */
  /** plain = 本文 1 つ / dream = 夢(ページの段落) / message = 中身のあるメッセージの行(吹き出し) */
  function shapeOf(x) {
    if (x.dream && typeof x.dream === 'object' && Array.isArray(x.dream.pages)) return 'dream';
    if (x.note === 'message' && Array.isArray(x.messages) && x.messages.length) return 'message';
    return 'plain';
  }
  const msgTail = (ms) => '\n\n' + ms.map((m) => str(m.name) + '：' + str(m.text)).join('\n');
  /** メッセージの行の文(本文 = 行の文 + 空行 + 「名前：文」の並び。collector.js の collect と同じ形) */
  function msgLine(x) {
    const body = str(x.body), tail = msgTail(x.messages);
    return body.endsWith(tail) ? body.slice(0, body.length - tail.length) : body.split('\n')[0];
  }
  function fieldsOf(x) {
    const s = shapeOf(x);
    if (s === 'dream') return [].concat(...x.dream.pages.map((pg) => (Array.isArray(pg) ? pg : [pg]).map(str)));
    if (s === 'message') return x.messages.map((m) => str(m.text));
    return [str(x.body)];
  }
  /** 欄を入れ替えた項目(元は書き換えない)。夢とメッセージは本文も作り直す(collector.js と同じ形) */
  function withFields(x, f) {
    const s = shapeOf(x);
    const y = Object.assign({}, x);
    if (s === 'dream') {
      let k = 0;
      const pages = x.dream.pages.map((pg) => (Array.isArray(pg) ? pg : [pg]).map(() => str(f[k++])));
      y.dream = Object.assign({}, x.dream, { pages });
      y.body = '☾' + str(x.dream.title) + '\n\n' + [].concat(...pages).join('\n\n');
    } else if (s === 'message') {
      const ms = x.messages.map((m, i) => Object.assign({}, m, { text: str(f[i]) }));
      y.messages = ms;
      y.body = msgLine(x) + msgTail(ms);
    } else {
      y.body = str(f[0]);
    }
    return y;
  }
  const sameFields = (a, b) => a.length === b.length && a.every((v, i) => v === b[i]);

  /* ---------------------------------------------------------------- 候補の見分け */
  /** **……** は太字。ふつうに使うので、* の数を数えるときは外す */
  const noBold = (s) => str(s).replace(/\*\*(.+?)\*\*/g, '$1');
  /** 行の中で * が片方だけ(太字を外して奇数) */
  const oddStar = (line) => ((noBold(line).match(/\*/g) || []).length) % 2 === 1;
  const DASH = /(?<!-)--(?!-)/;
  const DASH_G = /(?<!-)--(?!-)/g;
  const BULLET = /^\s*•/m;

  // 行頭の • の打ち間違いを直す(前の道具の bulletFix そのまま)。* で終わる行だけを見る(= 行動の文)。
  //   「•*……*」→ • が余計な 1 文字なので消す ／「•……*」→ 開きの * を • と打っているので * にする
  //   「•••••* * * *──…*」→ • を外したあとに残る「* 」の連なり(区切り)も外す(残すと * が奇数になり、閉じ忘れと見て足すと太字になる)
  // 触らない: ** が入る行(太字)・同じ欄に「• で始まるのに * で終わらない行」があるとき(本当の箇条書き)
  const bulletTypoLine = (ln) => /^\s*•/.test(ln) && /\*\s*$/.test(ln) && !/\*\*/.test(ln);
  function bulletLine(ln) {
    const m = ln.match(/^(\s*)((?:•\s*)+)(.*)$/);   // 行頭の • の連なり(•・••・• * など)を外す
    if (!m) return ln;
    const rest = m[3].replace(/^(?:\*[ 　\t]+)+/, '');   // 残った「* 」の区切りも外す
    return m[1] + (rest.startsWith('*') ? rest : '*' + rest);
  }
  function bulletFix(b) {
    const lines = str(b).split('\n');
    if (lines.some((ln) => /^\s*•/.test(ln) && !bulletTypoLine(ln))) return str(b);
    return lines.map((ln) => (bulletTypoLine(ln) ? bulletLine(ln) : ln)).join('\n');
  }
  const dashFix = (s) => str(s).replace(DASH_G, '---');

  /** 欄の並びから候補の印。bullet = 行頭が • ／ bulk = まとめて直せる • ／ star = * が片方だけ ／ dash = -- のまま */
  function flagsOf(fields) {
    const f = { bullet: false, bulk: false, star: false, dash: false };
    for (const s of fields) {
      if (BULLET.test(s)) { f.bullet = true; if (bulletFix(s) !== s) f.bulk = true; }
      if (s.includes('*') && s.split('\n').some(oddStar)) f.star = true;
      if (DASH.test(s)) f.dash = true;
    }
    return f;
  }

  /* ---------------------------------------------------------------- 直す操作(1 つの欄。v = 文、a・b = 選んだ範囲) */
  // 戻り値は { value, start?, end? }(直した文と、そのあと選ぶ範囲。範囲が無ければ、画面がカーソルを元の位置の近くに戻す)。
  // 直す所が無ければ null、範囲を選ぶ操作で選んでいなければ { need: 'select' }
  /** 選んだ範囲がかかる行(選んでいなければカーソルの行)の始まりと終わり */
  function lineSpan(v, a, b) {
    const s = v.lastIndexOf('\n', a - 1) + 1;
    let e = v.indexOf('\n', b > a && v[b - 1] === '\n' ? b - 1 : b);
    if (e < 0) e = v.length;
    return [s, e];
  }
  function mapLines(v, a, b, fn, all) {
    const [s, e] = all ? [0, v.length] : lineSpan(v, a, b);
    const seg = v.slice(s, e);
    const next = seg.split('\n').map(fn).join('\n');
    if (next === seg) return null;
    const out = v.slice(0, s) + next + v.slice(e);
    // 範囲を選んでいたら直した行をまとめて選ぶ(カーソルだけなら、画面が元の位置の近くに戻す)
    return a !== b ? { value: out, start: s, end: s + next.length } : { value: out };
  }
  /** 文を直したあとのカーソルの位置(直した所より前ならそのまま、後ろなら長さの差だけずらす) */
  function caretAfter(v, out, a) {
    let d = 0;
    while (d < v.length && d < out.length && v[d] === out[d]) d++;
    return a <= d ? Math.min(a, out.length) : Math.max(0, Math.min(out.length, a + out.length - v.length));
  }
  const blank = (l) => !l.trim();
  const OPS = {
    /** 行頭に *(空の行と、もう * 1 つで始まる行は飛ばす) */
    head: (v, a, b) => mapLines(v, a, b, (l) => (blank(l) || /^\s*\*(?!\*)/.test(l) ? l : l.replace(/^(\s*)/, '$1*'))),
    /** 行末に *(空の行と、もう * 1 つで終わる行は飛ばす) */
    tail: (v, a, b) => mapLines(v, a, b, (l) => (blank(l) || /(^|[^*])\*\s*$/.test(l) ? l : l.replace(/\s+$/, '') + '*')),
    /** 選んだ所を mark で囲む。行をまたいでいたら行ごとに囲む(zeta は行をまたいで閉じられない)。選んだ所の端の * は外してから囲む */
    wrap: (mark) => (v, a, b) => {
      if (a === b) return { need: 'select' };
      const sel = v.slice(a, b);
      const next = sel.split('\n').map((p) => {
        const m = p.match(/^(\s*)([\s\S]*?)(\s*)$/);
        const core = m[2].replace(/^\*+|\*+$/g, '');
        return core ? m[1] + mark + core + mark + m[3] : p;
      }).join('\n');
      if (next === sel) return null;
      return { value: v.slice(0, a) + next + v.slice(b), start: a, end: a + next.length };
    },
    /** 選んだ所の * を消す */
    unstar: (v, a, b) => {
      if (a === b) return { need: 'select' };
      const sel = v.slice(a, b), next = sel.replace(/\*/g, '');
      if (next === sel) return null;
      return { value: v.slice(0, a) + next + v.slice(b), start: a, end: a + next.length };
    },
    /** 行頭の • を * に。範囲を選んでいればその行だけ、選んでいなければ欄の中の • で始まる行すべて(ボタンは押した人が決めるので、箇条書きの見分けはしない) */
    bullet: (v, a, b) => mapLines(v, a, b, (l) => (/^\s*•/.test(l) ? bulletLine(l) : l), a === b),
    /** -- を ---(欄の全体) */
    dash: (v) => { const next = dashFix(v); return next === v ? null : { value: next }; }
  };

  /* ---------------------------------------------------------------- 直しを当てる */
  /** 各項目の直前の発言(夢とメッセージの行は飛ばす)の本文。最初の発言の前は '' */
  function beforeOf(items) {
    const out = new Array(items.length);
    let prev = '';
    items.forEach((x, i) => { out[i] = prev; if (!isExtra(x)) prev = str(x.body); });
    return out;
  }
  function toState(x, e) {
    if (e.drop) return { drop: true };
    if (Array.isArray(e.parts)) {
      if (shapeOf(x) === 'plain' || e.parts.length !== fieldsOf(x).length) return null;
      return { fields: e.parts.map(str) };
    }
    if (shapeOf(x) !== 'plain') return null;
    return { fields: [str(e.fixed)] };
  }
  /**
   * 覚えた直し(edits)を元の並び(items)に当てる。items は書き換えない。
   * 戻り値: state = Map(項目の番号 → { fields } か { drop: true })、unused = 当てなかった直し(記録には残す)、
   *   report = { hit 当てた直しの数, already すでに直っていた数, miss 当たらなかった直し, unclear 同じ本文が複数あり前の発言でも見分けられなかった直し, many 同じ本文の発言にまとめて当てた直しの数 }
   */
  function applyEdits(items, edits) {
    const at = new Map();
    items.forEach((x, i) => { const k = str(x.body); const a = at.get(k); if (a) a.push(i); else at.set(k, [i]); });
    const before = beforeOf(items);
    const state = new Map(), unused = [], src = new Map();   // src: 項目の番号 → 当てた直し
    const report = { hit: 0, already: 0, miss: [], unclear: [], many: 0 };
    const list = (edits || []).filter((e) => e && typeof e.orig === 'string');
    // 前の発言で見分ける直しを後に当てて、見分けない直し(前の道具の編集表)より強くする
    const order = list.filter((e) => e.before == null).concat(list.filter((e) => e.before != null));
    for (const e of order) {
      let where = at.get(e.orig) || [];
      // 前の発言で見分ける: 同じ本文が複数あるとき。消す直しは 1 件でも見る(短い相づちなどで、別の発言を消さないように)
      if (e.before != null && (where.length > 1 || (e.drop && where.length))) {
        where = where.filter((i) => before[i] === e.before);
        if (!where.length) {
          if (e.drop) report.already++;   // 消す発言はもう無い(消したあとに保存したファイルなど)
          else report.unclear.push(e);
          unused.push(e);
          continue;
        }
      }
      if (!where.length) {
        if (e.drop || at.has(str(e.fixed))) report.already++;   // 消す分はもう無い・直した文がもうある
        else report.miss.push(e);
        unused.push(e);
        continue;
      }
      const st = toState(items[where[0]], e);
      if (!st) { report.miss.push(e); unused.push(e); continue; }
      if (st.fields && sameFields(st.fields, fieldsOf(items[where[0]]))) { report.already++; unused.push(e); continue; }
      if (where.length > 1) report.many++;
      where.forEach((i) => { state.set(i, st.drop ? { drop: true } : { fields: st.fields.slice() }); src.set(i, e); });
      report.hit++;
    }
    return { state, unused, report, src };
  }
  /**
   * 直した項目から、覚える直しを作る(鍵は元の本文と直前の発言の本文)。
   * prev = その項目に当てた直し。直前の発言はそれが持っていた物を使う(消した発言の無いファイルを開き直しても、元の書き出しの並びで見分けられるように)
   */
  function recordOf(items, before, i, st, prev) {
    const x = items[i];
    const e = { no: i + 1, name: str(x.name), kind: str(x.kind), orig: str(x.body) };
    if (st.drop) Object.assign(e, { fixed: '', drop: true });
    else {
      e.fixed = withFields(x, st.fields).body;
      if (shapeOf(x) !== 'plain') e.parts = st.fields.slice();
    }
    e.before = prev && typeof prev.before === 'string' ? prev.before : before[i];
    return e;
  }
  const keyOf = (e) => e.orig + '\u0000' + (e.before == null ? '\u0001' : e.before);

  /* ---------------------------------------------------------------- 書き出したファイルとの行き来 */
  /** 直したファイルの項目には、直す前の中身(unedited)を持たせる。開き直したときに元の本文を鍵にできるように */
  function uneditedOf(x) {
    const u = { body: str(x.body) };
    if (x.dream) u.dream = x.dream;
    if (x.messages) u.messages = x.messages;
    return u;
  }
  /** 直した並び(消す項目は抜く) */
  function outItems(items, state) {
    const out = [];
    items.forEach((x, i) => {
      const st = state.get(i);
      if (!st) { out.push(x); return; }
      if (st.drop) return;
      const y = withFields(x, st.fields);
      y.unedited = uneditedOf(x);
      out.push(y);
    });
    return out;
  }
  /** 開いたファイルの項目から、元の並び(base)と、ファイルに入っていた直し(fileState)を取り出す */
  function splitEdited(items) {
    const base = [], fileState = new Map();
    items.forEach((x, i) => {
      if (!x || typeof x !== 'object' || !x.unedited || typeof x.unedited !== 'object') { base.push(x); return; }
      const y = Object.assign({}, x, x.unedited);
      delete y.unedited;
      if (!x.unedited.dream) delete y.dream;
      if (!x.unedited.messages) delete y.messages;
      base.push(y);
      const f = fieldsOf(x);
      if (shapeOf(x) === shapeOf(y) && f.length === fieldsOf(y).length && !sameFields(f, fieldsOf(y))) fileState.set(i, { fields: f });
    });
    return { base, fileState };
  }

  return {
    isExtra, shapeOf, msgLine, fieldsOf, withFields, sameFields,
    noBold, oddStar, bulletFix, dashFix, flagsOf, OPS, caretAfter,
    beforeOf, applyEdits, recordOf, keyOf, outItems, splitEdited
  };
});
