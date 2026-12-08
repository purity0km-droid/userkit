/* 文字組み: 禁則つきの改行・両端揃え・書体の読み込み（Canvas 2D 用） */
(function (global) {
  'use strict';

  // 行頭に来てはいけない字
  const NO_START = new Set([...'、。，．,.・：；:;？！?!ー－〜～ヽヾゝゞ々〻゠」』）］｝〕〉》】〙〗)]}”’ぁぃぅぇぉっゃゅょゎゕゖァィゥェォッャュョヮヵヶㇰㇱㇲㇳㇴㇵㇶㇷㇸㇹㇺㇻㇼㇽㇾㇿ%％‰°′″℃']);
  // 行末に来てはいけない字
  const NO_END = new Set([...'「『（［｛〔〈《【〘〖([{“‘']);
  // 行末からはみ出して置いてよい字（ぶら下げ）
  const HANG = new Set([...'、。，．,.']);
  // 続けて並んだら切らない字
  const RUN = new Set([...'…‥―—']);

  const CJK = /[⺀-⿟　-ヿ㆐-ㇿ㐀-䶿一-鿿豈-﫿︰-﹏＀-￯\u{1F000}-\u{1FAFF}\u{20000}-\u{3134F}]/u;

  const segmenter = (typeof Intl !== 'undefined' && Intl.Segmenter)
    ? new Intl.Segmenter('ja', { granularity: 'grapheme' }) : null;
  function graphemes(s) {
    return segmenter ? Array.from(segmenter.segment(s), (x) => x.segment) : Array.from(s);
  }

  function tokenize(text) {
    const out = [];
    let word = '';
    const flush = () => { if (word) { out.push({ t: word, k: 'w' }); word = ''; } };
    for (const g of graphemes(text)) {
      if (g === ' ' || g === '\t' || g === ' ') { flush(); out.push({ t: ' ', k: 's' }); continue; }
      if (RUN.has(g)) {
        flush();
        const last = out[out.length - 1];
        if (last && last.k === 'r' && last.t.endsWith(g)) last.t += g;
        else out.push({ t: g, k: 'r' });
        continue;
      }
      if (CJK.test(g)) { flush(); out.push({ t: g, k: 'c' }); continue; }
      word += g;
    }
    flush();
    return out;
  }

  const cache = new Map();
  function measure(ctx, font, text) {
    const key = font + '\u0000' + text;
    let w = cache.get(key);
    if (w === undefined) {
      ctx.font = font;
      w = ctx.measureText(text).width;
      if (cache.size > 40000) cache.clear();
      cache.set(key, w);
    }
    return w;
  }
  function clearCache() { cache.clear(); }

  function firstG(t) { return graphemes(t)[0] || ''; }
  function lastG(t) { const g = graphemes(t); return g[g.length - 1] || ''; }

  function tokWidth(ctx, font, tok, ls) {
    const n = graphemes(tok.t).length;
    return measure(ctx, font, tok.t) + ls * n;
  }

  /**
   * 文を行に分ける。
   * opt: { font, size, width, lineHeight(px), ls(字間 px), maxLines }
   * 返り値: { lines:[{tokens, w, end, blank}], height, truncated, shown(表示した字数), total }
   */
  function layout(ctx, text, opt) {
    const { font, width } = opt;
    const ls = opt.ls || 0;
    const lines = [];
    const src = String(text || '').replace(/\r\n?/g, '\n');
    const paras = src.split('\n');

    for (const p of paras) {
      if (p.trim() === '') { lines.push({ tokens: [], w: 0, end: true, blank: true }); continue; }
      let toks = tokenize(p).map((t) => ({ ...t, w: tokWidth(ctx, font, t, ls) }));
      // 幅より長い語は字で分ける
      const exp = [];
      for (const t of toks) {
        if (t.w > width && t.k !== 's') {
          for (const g of graphemes(t.t)) exp.push({ t: g, k: 'c', w: tokWidth(ctx, font, { t: g }, ls) });
        } else exp.push(t);
      }
      toks = exp;

      let cur = [];
      let w = 0;
      const nonSpace = (arr) => arr.filter((t) => t.k !== 's').length;
      const push = (end) => {
        while (cur.length && cur[cur.length - 1].k === 's') cur.pop();
        let nat = 0;
        for (const t of cur) if (!t.hang) nat += t.w;
        lines.push({ tokens: cur, w: nat, end, blank: false });
        cur = []; w = 0;
      };

      for (let i = 0; i < toks.length; i++) {
        const tok = toks[i];
        if (tok.k === 's' && cur.length === 0) continue;
        if (w + tok.w > width + 0.5 && nonSpace(cur) > 0) {
          if (tok.k === 's') { push(false); continue; }
          const next = toks[i + 1];
          if (HANG.has(tok.t) && !(next && NO_START.has(firstG(next.t)))) {
            cur.push({ ...tok, hang: true }); w += tok.w; push(false); continue;
          }
          let carry = [];
          if (NO_START.has(firstG(tok.t))) {
            while (cur.length && cur[cur.length - 1].k === 's') cur.pop();
            if (nonSpace(cur) > 1) carry.unshift(cur.pop());
          }
          while (cur.length > 1 && NO_END.has(lastG(cur[cur.length - 1].t))) carry.unshift(cur.pop());
          push(false);
          cur = carry;
          w = carry.reduce((a, t) => a + t.w, 0);
        }
        cur.push(tok);
        w += tok.w;
      }
      if (cur.some((t) => t.k !== 's') || !lines.length || lines[lines.length - 1].end) push(true);
      else { cur = []; lines[lines.length - 1].end = true; }
    }
    // 末尾の空行は詰める
    while (lines.length && lines[lines.length - 1].blank) lines.pop();

    const total = graphemes(src.replace(/\s/g, '')).length;
    let truncated = false;
    const maxLines = opt.maxLines || Infinity;
    if (lines.length > maxLines) {
      truncated = true;
      lines.length = maxLines;
      // 最後に空行が来たら詰める
      while (lines.length > 1 && lines[lines.length - 1].blank) lines.pop();
      const last = lines[lines.length - 1];
      const ell = { t: '…', k: 'c', w: tokWidth(ctx, font, { t: '…' }, ls) };
      last.tokens = last.tokens.filter((t) => !t.hang);
      let nat = last.tokens.reduce((a, t) => a + t.w, 0);
      while (last.tokens.length && nat + ell.w > width) {
        nat -= last.tokens.pop().w;
      }
      while (last.tokens.length && (last.tokens[last.tokens.length - 1].k === 's' || HANG.has(last.tokens[last.tokens.length - 1].t))) {
        nat -= last.tokens.pop().w;
      }
      last.tokens.push(ell);
      last.w = nat + ell.w;
      last.end = true;
    }
    let shown = 0;
    for (const l of lines) for (const t of l.tokens) if (t.k !== 's') shown += graphemes(t.t).length;
    if (truncated) shown -= 1;

    return { lines, height: lines.length * opt.lineHeight, truncated, shown, total };
  }

  /**
   * 行を描く。
   * opt: { font, size, color, lineHeight, width, ls, justify, align('left'|'center'|'right'), ascent }
   */
  function draw(ctx, lay, x, y, opt) {
    const { font, size, lineHeight, width } = opt;
    const ls = opt.ls || 0;
    const ascent = opt.ascent != null ? opt.ascent : 0.88;
    ctx.font = font;
    ctx.fillStyle = opt.color;
    ctx.textBaseline = 'alphabetic';
    ctx.textAlign = 'left';
    const off = (lineHeight - size) / 2 + size * ascent;

    // halo: 字のまわりに縁を付ける（先に縁をすべて描き、次に字を描く）
    if (opt.halo) {
      ctx.save();
      ctx.strokeStyle = opt.halo.color;
      ctx.lineWidth = opt.halo.width * 2;
      ctx.lineJoin = 'round';
      run((s, px, py) => ctx.strokeText(s, px, py));
      ctx.restore();
    }
    run((s, px, py) => ctx.fillText(s, px, py));

    function run(put) {
    lay.lines.forEach((line, li) => {
      if (line.blank) return;
      const base = y + li * lineHeight + off;
      const toks = line.tokens;
      let extra = 0;
      let gapIdx = [];
      if (opt.justify && !line.end && toks.length > 1) {
        const rest = width - line.w;
        const body = toks.filter((t) => !t.hang);
        const spaces = body.filter((t) => t.k === 's').length;
        if (spaces > 0 && body.filter((t) => t.k === 'w').length >= spaces) {
          // 英文寄りの行は空白に配る
          if (rest / spaces < size * 1.2) { extra = rest / spaces; gapIdx = 'space'; }
        } else if (body.length > 1 && rest / (body.length - 1) < size * 0.6) {
          extra = rest / (body.length - 1); gapIdx = 'all';
        }
      }
      let cx = x;
      if (opt.align === 'center') cx = x + (width - line.w) / 2;
      else if (opt.align === 'right') cx = x + (width - line.w);
      const bodyCount = toks.filter((t) => !t.hang).length;
      let bi = 0;
      for (const t of toks) {
        if (t.k !== 's') {
          if (ls) {
            let gx = cx;
            for (const g of graphemes(t.t)) { put(g, gx, base); gx += measure(ctx, font, g) + ls; }
          } else {
            put(t.t, cx, base);
          }
        }
        cx += t.w;
        if (!t.hang) {
          bi++;
          if (gapIdx === 'all' && bi < bodyCount) cx += extra;
          else if (gapIdx === 'space' && t.k === 's') cx += extra;
        }
      }
    });
    }
  }

  /** 1 行だけの字（見出し・数字など）の幅 */
  function textWidth(ctx, font, text, ls) {
    ls = ls || 0;
    return measure(ctx, font, text) + ls * Math.max(0, graphemes(text).length - 1);
  }

  /** 1 行だけの字を描く（字間つき） */
  function drawText(ctx, text, x, y, font, color, ls, align) {
    ls = ls || 0;
    ctx.font = font;
    ctx.fillStyle = color;
    ctx.textBaseline = 'alphabetic';
    ctx.textAlign = 'left';
    const w = textWidth(ctx, font, text, ls);
    let cx = x;
    if (align === 'center') cx = x - w / 2;
    else if (align === 'right') cx = x - w;
    if (!ls) { ctx.fillText(text, cx, y); return w; }
    for (const g of graphemes(text)) { ctx.fillText(g, cx, y); cx += measure(ctx, font, g) + ls; }
    return w;
  }

  /** 使う字だけ書体を読み込む */
  async function loadFonts(specs) {
    if (!document.fonts || !document.fonts.load) return;
    const jobs = specs.map((s) => document.fonts.load(s.font, s.text || 'Aあ1').catch(() => null));
    await Promise.all(jobs);
  }

  global.Typeset = { layout, draw, textWidth, drawText, loadFonts, graphemes, clearCache, measure };
})(window);
