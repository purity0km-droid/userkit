/* 見た目の追加 3 種（英字新聞・大理石・シンプル） */
(function (global) {
  'use strict';
  const TH = global.Themes;
  const H = TH.h;
  const T = H.T;
  const { fnt, pad, mix, rgba, ensureContrast, accentBase, SIZE, LAYOUT, EXCERPT, PAGE_H, monthOrder, entries, sliceLay, fillBg, rect, layer, bigYearOk, EN, WA } = H;

  const F = {
    fraktur: "'UnifrakturCook', 'Zen Antique', serif",
    oldstd: "'Old Standard TT', 'BIZ UDPMincho', serif",
    zenAnt: "'Zen Antique', serif",
    bizMin: "'BIZ UDPMincho', serif",
    cinzel: "'Cinzel', 'Noto Serif JP', serif",
    notoSerif: "'Noto Serif JP', serif",
    murecho: "'Murecho', sans-serif",
    tight: "'Inter Tight', 'Murecho', sans-serif",
  };
  const KAN = ['一', '二', '三', '四', '五', '六', '七', '八', '九', '十', '十一', '十二'];
  const ROMAN = ['I', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII', 'IX', 'X', 'XI', 'XII'];

  function toRoman(s) {
    const n = parseInt(String(s).trim(), 10);
    if (!/^\d{1,4}$/.test(String(s).trim()) || n < 1 || n > 3999) return String(s || '');
    const map = [[1000, 'M'], [900, 'CM'], [500, 'D'], [400, 'CD'], [100, 'C'], [90, 'XC'], [50, 'L'], [40, 'XL'], [10, 'X'], [9, 'IX'], [5, 'V'], [4, 'IV'], [1, 'I']];
    let r = '', x = n;
    for (const [v, c] of map) while (x >= v) { r += c; x -= v; }
    return r;
  }
  const ph = (st) => (PAGE_H[st.pageRatio] === undefined ? 1350 : PAGE_H[st.pageRatio]);
  const optLay = (m, text, font, size, width, lh, max) => T.layout(m, text || '', { font, size, width, lineHeight: size * lh, maxLines: max });
  const drawLay = (ctx, lay, x, y, font, size, color, width, lh, extra) => T.draw(ctx, lay, x, y, Object.assign({ font, size, color, lineHeight: size * lh, width }, extra || {}));

  /** 段組みのページ分け（cols 段に流す） */
  function paginateCols(n, lineH, PH, top1, topN, bottom, tailH, cols) {
    if (!PH) return [{ start: 0, end: n, tail: true, per: Math.ceil(n / cols) }];
    const pages = [];
    let i = 0, top = top1;
    for (let g = 0; g < 60; g++) {
      const avail = PH - bottom - top;
      const cap = Math.max(1, Math.floor(avail / lineH));
      const rest = n - i;
      if (rest <= cap * cols) {
        const per = Math.ceil(rest / cols);
        if (avail - per * lineH >= tailH) pages.push({ start: i, end: n, tail: true, per });
        else {
          const carry = Math.min(cols, Math.max(0, rest - 1));
          const r1 = rest - carry;
          pages.push({ start: i, end: i + r1, tail: false, per: Math.ceil(r1 / cols) });
          pages.push({ start: i + r1, end: n, tail: true, per: Math.ceil(carry / cols) });
        }
        break;
      }
      pages.push({ start: i, end: i + cap * cols, tail: false, per: cap });
      i += cap * cols;
      top = topN;
    }
    return pages;
  }

  /* =========================================================
     D. 英字新聞（年刊の一面）
     ========================================================= */
  const D = {
    id: 'd', name: '英字新聞', mode: 'light',
    pal(st) {
      return st.paper === 'dark'
        ? { mode: 'dark', paper: '#151412', ink: '#E6DFCF', sub: '#A39C8D', rule: '#4D483F' }
        : { mode: 'light', paper: '#ECE5D5', ink: '#1B1916', sub: '#665F55', rule: '#B5AC99' };
    },
    fonts() {
      return [fnt(700, 40, F.fraktur), fnt(400, 40, F.oldstd), fnt(700, 40, F.oldstd), fnt(400, 40, F.oldstd, true),
        fnt(400, 40, F.zenAnt), fnt(400, 40, F.bizMin), fnt(700, 40, F.bizMin)];
    },
    accent(st) {
      const p = this.pal(st);
      return ensureContrast(accentBase(st, p.mode), p.paper, 4.5, p.mode === 'dark' ? '#FFFFFF' : '#000000');
    },
    kicker(m, st) {
      if (st.monthStyle === 'en') return `${EN[m - 1].toUpperCase()}  —  ${KAN[m - 1]}月`;
      if (st.monthStyle === 'wa') return `${WA[m - 1]}  —  ${KAN[m - 1]}月`;
      return `${KAN[m - 1]}月`;
    },
    masthead(data) { return (data.en || '').trim() || 'The Year in Review'; },

    overview(m, data, st) {
      const L = LAYOUT[st.layout] || LAYOUT.std;
      const W = L.w, cols = L.cols;
      const k = SIZE[st.size] || 1;
      const p = this.pal(st);
      const acc = this.accent(st);
      const M = { 2: 64, 3: 80, 4: 96 }[cols];
      const G = 48;
      const list = entries(data, st);
      const rows = Math.max(1, Math.ceil(list.length / cols));
      const colW = (W - 2 * M - G * (cols - 1)) / cols;
      const maxLines = EXCERPT[st.excerpt] || 8;
      const cw = W - 2 * M;

      // 題字
      let mS = { 2: 104, 3: 128, 4: 150 }[cols];
      const mText = this.masthead(data);
      while (mS > 40 && T.textWidth(m, fnt(700, mS, F.fraktur), mText) > cw * 0.92) mS -= 4;
      const mF = fnt(700, mS, F.fraktur);
      const dlF = fnt(400, 17, F.oldstd), dlJ = fnt(400, 17, F.bizMin);
      const hS = { 2: 60, 3: 72, 4: 84 }[cols];
      const hF = fnt(400, hS, F.zenAnt);
      const hLay = optLay(m, data.title, hF, hS, cw, 1.3);
      const noteLay = optLay(m, data.note, dlJ, 17, cw * 0.5, 1.5, 1);

      let y = M;
      const mY = y;                    // 題字の上端
      y += mS * 1.08;
      const r1 = y + 18;               // 二重罫（上）
      const dlY = r1 + 10;             // 日付の段
      const r2 = dlY + 44;             // 二重罫（下）
      y = r2 + 10;
      // 大見出しの後ろに、差し色の網点で刷った大きな年を敷く（数字だけの年のとき）
      const big = bigYearOk(data.year);
      const hLH = hS * 1.3;
      const ySz = hS * 2.8, ySx = 0.74, yFnt = fnt(700, ySz, F.oldstd);
      const yCap = ySz * 0.7;
      const titleY = y + (big ? 34 : 22);
      let yearBase = 0;
      if (big) {
        yearBase = titleY + hLH / 2 + yCap / 2;
        y = Math.max(hLay.lines.length ? titleY + hLay.height : 0, yearBase + 6) + 22;
      } else {
        y = hLay.lines.length ? titleY + hLay.height + 22 : y + 8;
      }
      const r3 = y;                    // 細い罫
      const gridY = r3 + 30;

      const kF = fnt(700, 14, F.oldstd);
      const tS = Math.round(27 * k), tF = fnt(400, tS, F.zenAnt);
      const bS = 17 * k, bF = fnt(400, bS, F.bizMin);
      const qS = 15.5 * k, qF = fnt(700, qS, F.bizMin);
      const info = {};
      const arts = list.map((e) => {
        const tl = optLay(m, e.title, tF, tS, colW, 1.42);
        const bl = T.layout(m, e.body, { font: bF, size: bS, width: colW, lineHeight: bS * 1.85, maxLines });
        const ql = optLay(m, e.quote, qF, qS, colW - 24, 1.7);
        info[e.m] = { shown: bl.shown, total: bl.total, truncated: bl.truncated };
        let h = 22;
        if (tl.lines.length) h += 12 + tl.height;
        else if (e.empty) h += 12 + tS * 1.42;
        if (bl.lines.length) h += 12 + bl.height;
        if (ql.lines.length) h += 22 + 14 + ql.height + 14;
        return { e, tl, bl, ql, h };
      });
      const colItems = [];
      let maxBottom = gridY;
      for (let c = 0; c < cols; c++) {
        let yy = gridY;
        const items = [];
        for (let r = 0; r < rows; r++) {
          const a = arts[c * rows + r];
          if (!a) continue;
          if (items.length) yy += 26;    // 記事の間の罫
          items.push({ a, y: yy });
          yy += a.h + 26;
        }
        maxBottom = Math.max(maxBottom, yy - 26);
        colItems.push(items);
      }
      const footF = fnt(400, 16, F.bizMin);
      const footLay = optLay(m, data.footer, footF, 16, cw * 0.7, 1.6, 1);
      const Hh = Math.ceil(maxBottom + 24 + 8 + (footLay.lines.length ? 40 : 10) + M * 0.8);
      const self = this;

      return {
        w: W, h: Hh, info,
        draw(ctx) {
          fillBg(ctx, W, Hh, p.paper);
          T.drawText(ctx, mText, W / 2, mY + mS * 0.86, mF, p.ink, 0, 'center');
          // 日付の段（太細の二重罫ではさむ）
          rect(ctx, M, r1, cw, 2.5, p.ink); rect(ctx, M, r1 + 6, cw, 1, p.ink);
          if (data.year) T.drawText(ctx, `No. ${data.year}`, M, dlY + 28, fnt(700, 17, F.oldstd), acc, 1);
          if (noteLay.lines.length) drawLay(ctx, noteLay, M + cw * 0.25, dlY + 6, dlJ, 17, p.ink, cw * 0.5, 1.5, { align: 'center' });
          if (data.name) T.drawText(ctx, data.name, W - M, dlY + 28, dlJ, p.ink, 0, 'right');
          rect(ctx, M, r2 - 7, cw, 1, p.ink); rect(ctx, M, r2 - 2.5, cw, 2.5, p.ink);
          if (big) {
            const top = yearBase - yCap - 8, bot = yearBase + 8;
            const L = layer(ctx, W, bot), mk = layer(ctx, W, bot);
            const yw = T.textWidth(ctx, yFnt, data.year, 0) * ySx;
            const pitch = 6.5, r = 1.8;   // 斜め 45 度の網点（面の 4 割ほどを刷る）
            L.x.fillStyle = acc;
            L.x.beginPath();
            let row = 0;
            for (let yy = top; yy < bot; yy += pitch * 0.5, row++) {
              for (let xx = W / 2 - yw / 2 - 10 + (row % 2 ? pitch / 2 : 0); xx < W / 2 + yw / 2 + 10; xx += pitch) {
                L.x.moveTo(xx + r, yy);
                L.x.arc(xx, yy, r, 0, Math.PI * 2);
              }
            }
            L.x.fill();
            mk.x.save();
            mk.x.translate(W / 2, yearBase);
            mk.x.scale(ySx, 1);
            T.drawText(mk.x, data.year, 0, 0, yFnt, '#000', 0, 'center');
            mk.x.restore();
            L.keepIn(mk);
            L.put();
          }
          if (hLay.lines.length) drawLay(ctx, hLay, M, titleY, hF, hS, p.ink, cw, 1.3, { align: 'center', halo: big ? { color: p.paper, width: 4 } : null });
          rect(ctx, M, r3, cw, 1, p.ink);
          // 段の間の縦罫
          for (let c = 1; c < cols; c++) rect(ctx, M + c * (colW + G) - G / 2, gridY, 1, maxBottom - gridY, p.rule);
          colItems.forEach((items, c) => {
            const x = M + c * (colW + G);
            items.forEach(({ a, y: y0 }, i) => {
              if (i) rect(ctx, x, y0 - 26, colW, 1, p.rule);
              const e = a.e;
              let cy = y0;
              T.drawText(ctx, self.kicker(e.m, st), x, cy + 13, kF, p.sub, 1.6);
              cy += 22;
              if (a.tl.lines.length) { cy += 12; drawLay(ctx, a.tl, x, cy, tF, tS, p.ink, colW, 1.42); cy += a.tl.height; }
              else if (e.empty) { cy += 12; rect(ctx, x, cy + tS * 0.75, 30, 1.5, p.rule); cy += tS * 1.42; }
              if (a.bl.lines.length) { cy += 12; drawLay(ctx, a.bl, x, cy, bF, bS, p.ink, colW, 1.85, { justify: true }); cy += a.bl.height; }
              if (a.ql.lines.length) {
                cy += 22;
                rect(ctx, x, cy, colW, 1, p.ink);
                drawLay(ctx, a.ql, x + 12, cy + 14, qF, qS, p.ink, colW - 24, 1.7, { align: 'center' });
                cy += 14 + a.ql.height + 14;
                rect(ctx, x, cy, colW, 1, p.ink);
              }
            });
          });
          const by = maxBottom + 24;
          rect(ctx, M, by, cw, 1, p.ink); rect(ctx, M, by + 4.5, cw, 2.5, p.ink);
          if (footLay.lines.length) drawLay(ctx, footLay, M, by + 18, footF, 16, p.sub, cw * 0.7, 1.6);
        },
      };
    },

    month(m, data, st, mNum) {
      const W = 1080, PH = ph(st);
      const k = SIZE[st.size] || 1;
      const p = this.pal(st);
      const acc = this.accent(st);
      const mo = data.months[mNum - 1] || {};
      const X = 72, cw = W - 2 * X;
      const G = 44, cols = 2;
      const colW = (cw - G) / cols;
      const bS = 25 * k, bLH = bS * 1.8, bF = fnt(400, bS, F.bizMin);
      const tS = 58, tF = fnt(400, tS, F.zenAnt);
      const tl = optLay(m, mo.title, tF, tS, cw, 1.32);
      const bl = T.layout(m, mo.body || '', { font: bF, size: bS, width: colW, lineHeight: bLH });
      const qS = 26, qF = fnt(700, qS, F.bizMin);
      const ql = optLay(m, mo.quote, qF, qS, cw - 80, 1.7);
      const tailH = ql.lines.length ? 40 + 26 + ql.height + 26 : 0;
      const top1 = 196 + 30 + (tl.lines.length ? tl.height + 26 : 0) + 30;
      const topN = 196;
      const bottom = 130;
      const pages = paginateCols(bl.lines.length, bLH, PH, top1, topN, bottom, tailH, cols);
      const head = this.masthead(data);
      const kF = fnt(700, 16, F.oldstd);
      const self = this;

      return pages.map((pg, pi) => {
        const first = pi === 0;
        const bodyTop = first ? top1 : topN;
        const colH = pg.per * bLH;
        const Hh = PH || Math.ceil(bodyTop + colH + (pg.tail ? tailH : 0) + bottom);
        return {
          w: W, h: Hh,
          draw(ctx) {
            fillBg(ctx, W, Hh, p.paper);
            // 柱
            let hf = 40;
            while (hf > 22 && T.textWidth(ctx, fnt(700, hf, F.fraktur), head) > cw * 0.55) hf -= 2;
            T.drawText(ctx, head, X, 96, fnt(700, hf, F.fraktur), p.ink);
            T.drawText(ctx, `No. ${pad(mNum)}`, W - X, 70, fnt(700, 17, F.oldstd), acc, 1, 'right');
            const right = [data.year, data.name].filter(Boolean).join('    ');
            if (right) T.drawText(ctx, right, W - X, 98, fnt(400, 17, F.oldstd), p.sub, 0, 'right');
            rect(ctx, X, 124, cw, 2.5, p.ink); rect(ctx, X, 130, cw, 1, p.ink);
            if (first) {
              T.drawText(ctx, self.kicker(mNum, st), X, 196, kF, p.sub, 1.8);
              if (tl.lines.length) drawLay(ctx, tl, X, 196 + 30, tF, tS, p.ink, cw, 1.32);
              rect(ctx, X, top1 - 30, cw, 1, p.ink);
            } else {
              T.drawText(ctx, '前面より続く', X, 168, fnt(400, 17, F.bizMin), p.sub);
            }
            // 2 段
            for (let c = 0; c < cols; c++) {
              const s0 = pg.start + c * pg.per;
              const s1 = Math.min(pg.end, s0 + pg.per);
              if (s1 <= s0) continue;
              drawLay(ctx, sliceLay(bl, s0, s1), X + c * (colW + G), bodyTop, bF, bS, p.ink, colW, 1.8, { justify: true });
            }
            if (pg.per > 0 && pg.end - pg.start > pg.per) rect(ctx, X + colW + G / 2, bodyTop, 1, colH, p.rule);
            if (pg.tail && ql.lines.length) {
              const qy = bodyTop + colH + (colH ? 40 : 0);
              rect(ctx, X, qy, cw, 2.5, p.ink);
              drawLay(ctx, ql, X + 40, qy + 26, qF, qS, p.ink, cw - 80, 1.7, { align: 'center' });
              rect(ctx, X, qy + 26 + ql.height + 22, cw, 1, p.ink);
            }
            const fy = Hh - 64;
            rect(ctx, X, fy - 34, cw, 1, p.ink);
            if (data.footer) {
              const fl = optLay(ctx, data.footer, fnt(400, 17, F.bizMin), 17, cw - 160, 1.5, 1);
              drawLay(ctx, fl, X, fy - 20, fnt(400, 17, F.bizMin), 17, p.sub, cw - 160, 1.5);
            }
            if (pages.length > 1) T.drawText(ctx, `${pi + 1} / ${pages.length}`, W - X, fy, fnt(400, 19, F.oldstd, true), p.sub, 0.5, 'right');
          },
        };
      });
    },
  };

  /* =========================================================
     E. 大理石（金で象嵌した石板）
     ========================================================= */
  const STONE = {
    black: { panel: 'rgba(17,17,19,0.88)', text: '#ECE6DA', sub: '#A8A296', gold: ['#A8823C', '#E3CB92', '#B8924A'], line: '#C2A060', mode: 'dark' },
    white: { panel: 'rgba(245,243,238,0.9)', text: '#25231F', sub: '#66625A', gold: ['#7A5B22', '#A88540', '#806024'], line: '#A8843F', mode: 'light' },
    green: { panel: 'rgba(15,29,24,0.88)', text: '#E8EEEA', sub: '#9CB2A8', gold: ['#A8823C', '#E3CB92', '#B8924A'], line: '#C2A060', mode: 'dark' },
  };
  function gold(ctx, s, x, y, w, h) {
    const g = ctx.createLinearGradient(x, y, x + w, y + h);
    g.addColorStop(0, s.gold[0]);
    g.addColorStop(0.5, s.gold[1]);
    g.addColorStop(1, s.gold[2]);
    return g;
  }
  /** 石に彫った字（影だけ）。下の縁に光を、字の中に影を置く */
  function engrave(ctx, s, text, x, y, font, ls) {
    const dark = s.mode === 'dark';
    T.drawText(ctx, text, x + 2, y + 2.5, font, dark ? 'rgba(255,255,255,0.18)' : 'rgba(255,255,255,0.95)', ls, 'center');
    T.drawText(ctx, text, x, y, font, dark ? 'rgba(0,0,0,0.6)' : 'rgba(70,58,36,0.24)', ls, 'center');
  }
  function slab(ctx, s, x, y, w, h, inner) {
    ctx.fillStyle = s.panel;
    ctx.fillRect(x, y, w, h);
    ctx.strokeStyle = s.line;
    ctx.lineWidth = 1.2;
    ctx.strokeRect(x + 0.6, y + 0.6, w - 1.2, h - 1.2);
    if (inner) {
      ctx.lineWidth = 0.7;
      ctx.strokeRect(x + inner, y + inner, w - inner * 2, h - inner * 2);
    }
  }

  const E = {
    id: 'e', name: '大理石', mode: 'dark',
    stone(st) { return STONE[st.stone] ? st.stone : 'black'; },
    fonts() {
      return [fnt(500, 40, F.cinzel), fnt(600, 40, F.cinzel), fnt(700, 40, F.notoSerif), fnt(500, 40, F.notoSerif)];
    },
    label(m, st) {
      if (st.monthStyle === 'en') return EN[m - 1].toUpperCase();
      if (st.monthStyle === 'wa') return WA[m - 1];
      return `${m}月`;
    },

    overview(m, data, st) {
      const L = LAYOUT[st.layout] || LAYOUT.std;
      const W = L.w, cols = L.cols;
      const k = SIZE[st.size] || 1;
      const sid = this.stone(st), s = STONE[sid];
      const M = { 2: 64, 3: 80, 4: 96 }[cols];
      const g = 18;
      const list = entries(data, st);
      const rows = Math.max(1, Math.ceil(list.length / cols));
      const colW = (W - 2 * M - g * (cols - 1)) / cols;
      const P = 34;
      const cw = colW - 2 * P;
      const maxLines = EXCERPT[st.excerpt] || 8;
      const fullW = W - 2 * M;

      // 上の石板
      const enF = fnt(600, 22, F.cinzel);
      const yrF = fnt(500, 26, F.cinzel);
      const hS = { 2: 58, 3: 70, 4: 80 }[cols];
      const hF = fnt(700, hS, F.notoSerif);
      const hLay = optLay(m, data.title, hF, hS, fullW - 120, 1.32);
      const noteF = fnt(500, 19, F.notoSerif);
      const noteLay = optLay(m, data.note, noteF, 19, fullW - 160, 1.7);
      const roman = toRoman(data.year);
      // 石に彫った大きな年（影だけ）の上に、金の題を置く（数字だけの年のとき）
      const big = bigYearOk(data.year) && roman !== data.year;
      const hLH = hS * 1.32;
      let eS = Math.round(hS * 2), eF = fnt(600, eS, F.cinzel);
      const eLs = Math.round(eS * 0.06);
      if (big) {
        const w0 = T.textWidth(m, eF, roman, eLs);
        if (w0 > fullW - 120) { eS = Math.floor(eS * (fullW - 120) / w0); eF = fnt(600, eS, F.cinzel); }
      }
      const eCap = eS * 0.7;
      let hy = M + 56;
      const yrY = hy; hy += roman && !big ? 44 : 0;
      const enY = hy; hy += data.en ? 40 : 0;
      let tY, eBase = 0;
      if (big) {
        const eTop = hy + 4;
        eBase = eTop + eCap;
        tY = eTop + eCap * 0.42 - (hLH - hS) / 2;
        hy = Math.max(eBase + 14, hLay.lines.length ? tY + hLay.height + 8 : 0);
      } else {
        tY = hy + 6; hy = hLay.lines.length ? tY + hLay.height + 8 : hy;
      }
      const nY = hy + 6; hy = noteLay.lines.length ? nY + noteLay.height + 6 : hy;
      const nmY = hy + 24; hy += data.name ? 44 : 0;
      const headH = hy + 48 - M;
      const gridY = M + headH + g;

      const numF = fnt(600, 46, F.cinzel);
      const lbF = st.monthStyle === 'en' ? fnt(500, 13, F.cinzel) : fnt(500, 15, F.notoSerif);
      const tS = Math.round(23 * k), tF = fnt(700, tS, F.notoSerif);
      const bS = 15.5 * k, bF = fnt(500, bS, F.notoSerif);
      const qS = 15 * k, qF = fnt(500, qS, F.notoSerif);
      const info = {};
      const tiles = list.map((e) => {
        const tl = optLay(m, e.title, tF, tS, cw, 1.5);
        const bl = T.layout(m, e.body, { font: bF, size: bS, width: cw, lineHeight: bS * 1.9, maxLines });
        const ql = optLay(m, e.quote, qF, qS, cw, 1.7);
        info[e.m] = { shown: bl.shown, total: bl.total, truncated: bl.truncated };
        let h = P + 50 + 18 + 24;   // 数字・線・月名
        if (tl.lines.length) h += 14 + tl.height;
        else if (e.empty) h += 14 + tS * 1.5;
        if (bl.lines.length) h += 14 + bl.height;
        if (ql.lines.length) h += 22 + ql.height + 6;
        h += P;
        return { e, tl, bl, ql, h };
      });
      const colItems = [];
      let maxBottom = gridY;
      for (let c = 0; c < cols; c++) {
        let yy = gridY;
        const items = [];
        for (let r = 0; r < rows; r++) {
          const t = tiles[c * rows + r];
          if (!t) continue;
          items.push({ t, y: yy });
          yy += t.h + g;
        }
        maxBottom = Math.max(maxBottom, yy - g);
        colItems.push(items);
      }
      const footF = fnt(500, 16, F.notoSerif);
      const footLay = optLay(m, data.footer, footF, 16, fullW - 80, 1.6, 1);
      const footH = footLay.lines.length ? 64 : 0;
      const Hh = Math.ceil(maxBottom + (footH ? g + footH : 0) + M);

      return {
        w: W, h: Hh, info,
        draw(ctx) {
          global.Marble.paint(ctx, sid, W, Hh);
          slab(ctx, s, M, M, fullW, headH, 8);
          if (big) engrave(ctx, s, roman, W / 2, eBase, eF, eLs);
          else if (roman) T.drawText(ctx, roman, W / 2, yrY, yrF, gold(ctx, s, W / 2 - 120, yrY - 26, 240, 30), 8, 'center');
          if (data.en) T.drawText(ctx, data.en.toUpperCase(), W / 2, enY + 26, enF, s.sub, 6, 'center');
          if (hLay.lines.length) {
            const tc = big ? gold(ctx, s, M + 60, tY, fullW - 120, hLay.height) : s.text;
            drawLay(ctx, hLay, M + 60, tY, hF, hS, tc, fullW - 120, 1.32, { align: 'center' });
          }
          if (noteLay.lines.length) drawLay(ctx, noteLay, M + 80, nY, noteF, 19, s.sub, fullW - 160, 1.7, { align: 'center' });
          if (data.name) {
            rect(ctx, W / 2 - 20, nmY - 8, 40, 1, s.line);
            T.drawText(ctx, data.name, W / 2, nmY + 24, fnt(500, 18, F.notoSerif), s.text, 2, 'center');
          }
          colItems.forEach((items, c) => {
            const x = M + c * (colW + g);
            for (const { t, y: y0 } of items) {
              slab(ctx, s, x, y0, colW, t.h, 0);
              const e = t.e;
              const cx = x + colW / 2;
              let cy = y0 + P;
              T.drawText(ctx, ROMAN[e.m - 1], cx, cy + 40, numF, gold(ctx, s, cx - 60, cy, 120, 46), 2, 'center');
              cy += 50 + 10;
              rect(ctx, cx - 18, cy, 36, 1.2, s.line);
              cy += 8;
              T.drawText(ctx, self_label(e.m), cx, cy + 18, lbF, s.sub, st.monthStyle === 'en' ? 4 : 2, 'center');
              cy += 24;
              if (t.tl.lines.length) { cy += 14; drawLay(ctx, t.tl, x + P, cy, tF, tS, s.text, cw, 1.5, { align: 'center' }); cy += t.tl.height; }
              else if (e.empty) { cy += 14; rect(ctx, cx - 14, cy + tS * 0.75, 28, 1, s.line); cy += tS * 1.5; }
              if (t.bl.lines.length) { cy += 14; drawLay(ctx, t.bl, x + P, cy, bF, bS, s.text, cw, 1.9, { justify: true }); cy += t.bl.height; }
              if (t.ql.lines.length) {
                cy += 22;
                rect(ctx, cx - 10, cy - 8, 20, 1, s.line);
                drawLay(ctx, t.ql, x + P, cy, qF, qS, s.sub, cw, 1.7, { align: 'center' });
              }
            }
          });
          if (footH) {
            const fy = maxBottom + g;
            slab(ctx, s, M, fy, fullW, footH, 0);
            drawLay(ctx, footLay, M + 40, fy + (footH - 26) / 2, footF, 16, s.sub, fullW - 80, 1.6, { align: 'center' });
          }
        },
      };
      function self_label(mm) { return E.label(mm, st); }
    },

    month(m, data, st, mNum) {
      const W = 1080, PH = ph(st);
      const k = SIZE[st.size] || 1;
      const sid = this.stone(st), s = STONE[sid];
      const mo = data.months[mNum - 1] || {};
      const O = 56;                 // 石の見える縁
      const X = O + 76, cw = W - 2 * X;
      const bS = 25 * k, bLH = bS * 1.95, bF = fnt(500, bS, F.notoSerif);
      const tS = 46, tF = fnt(700, tS, F.notoSerif);
      const tl = optLay(m, mo.title, tF, tS, cw, 1.45);
      const bl = T.layout(m, mo.body || '', { font: bF, size: bS, width: cw, lineHeight: bLH });
      const qS = 24, qF = fnt(500, qS, F.notoSerif);
      const ql = optLay(m, mo.quote, qF, qS, cw - 60, 1.75);
      const tailH = ql.lines.length ? 48 + ql.height + 30 : 0;
      const top1 = 360 + (tl.lines.length ? tl.height + 44 : 0);
      const topN = 250;
      const bottom = 150;
      const pages = H.paginate(bl.lines.length, bLH, PH, top1, topN, bottom, tailH, bl.lines);
      const lbl = this.label(mNum, st);
      const roman = toRoman(data.year);

      return pages.map((pg, pi) => {
        const first = pi === 0;
        const bodyTop = first ? top1 : topN;
        const bodyH = (pg.end - pg.start) * bLH;
        const Hh = PH || Math.ceil(bodyTop + bodyH + (pg.tail ? tailH : 0) + bottom);
        return {
          w: W, h: Hh,
          draw(ctx) {
            global.Marble.paint(ctx, sid, W, Hh);
            slab(ctx, s, O, O, W - 2 * O, Hh - 2 * O, 10);
            const cx = W / 2;
            if (first) {
              T.drawText(ctx, ROMAN[mNum - 1], cx, 214, fnt(600, 112, F.cinzel), gold(ctx, s, cx - 160, 110, 320, 110), 4, 'center');
              rect(ctx, cx - 30, 244, 60, 1.4, s.line);
              T.drawText(ctx, lbl, cx, 288, st.monthStyle === 'en' ? fnt(500, 18, F.cinzel) : fnt(500, 22, F.notoSerif), s.sub, st.monthStyle === 'en' ? 7 : 3, 'center');
              if (tl.lines.length) drawLay(ctx, tl, X, 334, tF, tS, s.text, cw, 1.45, { align: 'center' });
            } else {
              T.drawText(ctx, ROMAN[mNum - 1], cx, 168, fnt(600, 54, F.cinzel), gold(ctx, s, cx - 80, 120, 160, 54), 3, 'center');
              rect(ctx, cx - 20, 192, 40, 1.2, s.line);
            }
            drawLay(ctx, sliceLay(bl, pg.start, pg.end), X, bodyTop, bF, bS, s.text, cw, 1.95, { justify: true });
            if (pg.tail && ql.lines.length) {
              const qy = bodyTop + bodyH + (bodyH ? 48 : 0);
              rect(ctx, cx - 24, qy - 14, 48, 1.2, s.line);
              drawLay(ctx, ql, X + 30, qy + 4, qF, qS, s.text, cw - 60, 1.75, { align: 'center' });
              rect(ctx, cx - 24, qy + 4 + ql.height + 14, 48, 1.2, s.line);
            }
            const fy = Hh - O - 50;
            const leftF = fnt(500, 16, F.cinzel);
            let fx = X;
            if (roman) { T.drawText(ctx, roman, fx, fy, leftF, s.line, 4); fx += T.textWidth(ctx, leftF, roman, 4) + 20; }
            const footText = [data.title, data.footer].filter(Boolean).join('　');
            if (footText) {
              const fl = optLay(ctx, footText, fnt(500, 16, F.notoSerif), 16, W - X - fx - 120, 1.5, 1);
              drawLay(ctx, fl, fx, fy - 18, fnt(500, 16, F.notoSerif), 16, s.sub, W - X - fx - 120, 1.5);
            }
            if (pages.length > 1) T.drawText(ctx, `${toRoman(pi + 1)} / ${toRoman(pages.length)}`, W - X, fy, fnt(500, 16, F.cinzel), s.line, 3, 'right');
          },
        };
      });
    },
  };

  /* =========================================================
     F. シンプル（展示室の札と年の軸）
     ========================================================= */
  const FF = {
    id: 'f', name: 'シンプル', mode: 'dark',
    pal(st) {
      return st.tone === 'light'
        ? { mode: 'light', bg: '#F7F7F5', text: '#141414', sub: '#62605B', line: '#CFCDC8' }
        : { mode: 'dark', bg: '#161616', text: '#ECEAE5', sub: '#9C9A94', line: '#3C3C3B' };
    },
    fonts() {
      return [fnt(300, 40, F.murecho), fnt(400, 40, F.murecho), fnt(500, 40, F.murecho), fnt(300, 40, F.tight), fnt(400, 40, F.tight), fnt(800, 40, F.tight)];
    },
    accent(st) {
      const p = this.pal(st);
      return ensureContrast(accentBase(st, p.mode), p.bg, 3.5, p.mode === 'dark' ? '#FFFFFF' : '#000000');
    },
    label(m, st) { return st.monthStyle === 'en' ? EN[m - 1] : st.monthStyle === 'wa' ? WA[m - 1] : ''; },

    overview(m, data, st) {
      const L = LAYOUT[st.layout] || LAYOUT.std;
      const W = L.w, cols = L.cols;
      const k = SIZE[st.size] || 1;
      const p = this.pal(st);
      const acc = this.accent(st);
      const M = { 2: 80, 3: 96, 4: 112 }[cols];
      const G = 56;
      const list = entries(data, st);
      const rows = Math.max(1, Math.ceil(list.length / cols));
      const colW = (W - 2 * M - G * (cols - 1)) / cols;
      const fullW = W - 2 * M;
      const maxLines = EXCERPT[st.excerpt] || 8;

      const hS = { 2: 78, 3: 94, 4: 108 }[cols];
      const hF = fnt(300, hS, F.murecho);
      const hLay = optLay(m, data.title, hF, hS, fullW, 1.22);
      const noteF = fnt(400, 19, F.murecho);
      const noteLay = optLay(m, data.note, noteF, 19, Math.min(fullW, 760), 1.7);
      // 極太の年の中を、細い題が抜けて通る（数字だけの年のとき）
      const big = bigYearOk(data.year);
      const hLH = hS * 1.22;
      let yS = Math.round(hS * 2.3), yF = fnt(800, yS, F.tight);
      let yLs = -Math.round(yS * 0.03);
      if (big) {
        const w0 = T.textWidth(m, yF, data.year, yLs);
        if (w0 > fullW * 0.62) { yS = Math.floor(yS * fullW * 0.62 / w0); yF = fnt(800, yS, F.tight); yLs = -Math.round(yS * 0.03); }
      }
      const yCap = yS * 0.73;
      let y = M;
      const topY = y; y += 40;
      let tY, yBase = 0;
      if (big) {
        const yTop = y + 10;
        yBase = yTop + yCap;
        // 題の 1 行目の字の上半分だけを年の下の方に掛ける（字の割れ目を少なくする）
        tY = yBase - hS * 0.5 - (hLH - hS) / 2;
        y = Math.max(yBase, hLay.lines.length ? tY + hLay.height : 0);
      } else {
        tY = y + 18; y = hLay.lines.length ? tY + hLay.height : y;
      }
      const nY = y + 16; y = noteLay.lines.length ? nY + noteLay.height : y;
      const axisY = y + 64;
      const gridY = axisY + 96;

      const numF = fnt(300, 30, F.tight);
      const lbF = fnt(400, 15, F.tight);
      const tS = Math.round(28 * k), tF = fnt(300, tS, F.murecho);
      const bS = 16.5 * k, bF = fnt(400, bS, F.murecho);
      const qS = 15 * k, qF = fnt(400, qS, F.murecho);
      const info = {};
      const cells = list.map((e) => {
        const tl = optLay(m, e.title, tF, tS, colW, 1.45);
        const bl = T.layout(m, e.body, { font: bF, size: bS, width: colW, lineHeight: bS * 1.95, maxLines });
        const ql = optLay(m, e.quote ? '― ' + e.quote : '', qF, qS, colW, 1.7);
        info[e.m] = { shown: bl.shown, total: bl.total, truncated: bl.truncated };
        let h = 34;
        if (tl.lines.length) h += 16 + tl.height;
        else if (e.empty) h += 16 + tS * 1.45;
        if (bl.lines.length) h += 14 + bl.height;
        if (ql.lines.length) h += 16 + ql.height;
        return { e, tl, bl, ql, h };
      });
      const rowH = [];
      for (let r = 0; r < rows; r++) {
        let mx = 0;
        for (let c = 0; c < cols; c++) { const cell = cells[r * cols + c]; if (cell) mx = Math.max(mx, cell.h); }
        rowH.push(mx);
      }
      const rowGap = 64;
      const gridH = rowH.reduce((a, v) => a + v, 0) + rowGap * (rows - 1);
      const footF = fnt(400, 16, F.murecho);
      const footLay = optLay(m, data.footer, footF, 16, fullW, 1.6, 1);
      const Hh = Math.ceil(gridY + gridH + (footLay.lines.length ? 72 + 26 : 0) + M);
      const order = monthOrder(st.start);

      return {
        w: W, h: Hh, info,
        draw(ctx) {
          fillBg(ctx, W, Hh, p.bg);
          if (!big && data.year) T.drawText(ctx, data.year, M, topY + 22, fnt(400, 20, F.tight), p.sub, 1);
          if (data.name) T.drawText(ctx, data.name, W - M, topY + 22, fnt(400, 18, F.murecho), p.sub, 1, 'right');
          const tx = M - hS * 0.04;
          if (big) T.drawText(ctx, data.year, M - yS * 0.03, yBase, yF, acc, yLs);
          if (hLay.lines.length) drawLay(ctx, hLay, tx, tY, hF, hS, p.text, fullW, 1.22);
          if (big && hLay.lines.length) {
            // 年に重なった所だけ、題を地の色で抜く
            const L = layer(ctx, W, yBase + yS * 0.05);
            const mk = layer(ctx, W, yBase + yS * 0.05);
            drawLay(L.x, hLay, tx, tY, hF, hS, p.bg, fullW, 1.22);
            T.drawText(mk.x, data.year, M - yS * 0.03, yBase, yF, '#000', yLs);
            L.keepIn(mk);
            L.put();
          }
          if (noteLay.lines.length) drawLay(ctx, noteLay, M, nY, noteF, 19, p.sub, Math.min(fullW, 760), 1.7);
          // 年の軸
          rect(ctx, M, axisY, fullW, 1.5, p.line);
          const step = fullW / 11;
          order.forEach((mm, i) => {
            const x = M + i * step;
            const written = !TH.isEmpty(data.months[mm - 1]);
            if (written) {
              ctx.fillStyle = acc;
              ctx.beginPath(); ctx.arc(x, axisY + 0.5, 6.5, 0, Math.PI * 2); ctx.fill();
            } else rect(ctx, x - 0.5, axisY - 7, 1, 15, p.line);
            T.drawText(ctx, pad(mm), x, axisY + 38, fnt(400, 16, F.tight), written ? p.text : p.sub, 0.5, 'center');
          });
          let yy = gridY;
          for (let r = 0; r < rows; r++) {
            for (let c = 0; c < cols; c++) {
              const cell = cells[r * cols + c];
              if (!cell) continue;
              const x = M + c * (colW + G);
              const e = cell.e;
              let cy = yy;
              const nw = T.drawText(ctx, e.num, x - 1, cy + 26, numF, p.text, 0.5);
              const lb = FF.label(e.m, st);
              if (lb) T.drawText(ctx, lb, x + nw + 14, cy + 25, lbF, p.sub, 0.5);
              cy += 34;
              if (cell.tl.lines.length) { cy += 16; drawLay(ctx, cell.tl, x, cy, tF, tS, p.text, colW, 1.45); cy += cell.tl.height; }
              else if (e.empty) { cy += 16; rect(ctx, x, cy + tS * 0.75, 24, 1, p.line); cy += tS * 1.45; }
              if (cell.bl.lines.length) { cy += 14; drawLay(ctx, cell.bl, x, cy, bF, bS, rgba(p.text, 0.86), colW, 1.95, { justify: true }); cy += cell.bl.height; }
              if (cell.ql.lines.length) { cy += 16; drawLay(ctx, cell.ql, x, cy, qF, qS, p.sub, colW, 1.7); }
            }
            yy += rowH[r] + rowGap;
          }
          if (footLay.lines.length) drawLay(ctx, footLay, M, gridY + gridH + 72, footF, 16, p.sub, fullW, 1.6);
        },
      };
    },

    month(m, data, st, mNum) {
      const W = 1080, PH = ph(st);
      const k = SIZE[st.size] || 1;
      const p = this.pal(st);
      const acc = this.accent(st);
      const mo = data.months[mNum - 1] || {};
      const AX = 104;                 // 軸の x
      const X = 216, cw = W - X - 120;
      const bS = 25 * k, bLH = bS * 2, bF = fnt(400, bS, F.murecho);
      const tS = 58, tF = fnt(300, tS, F.murecho);
      const tl = optLay(m, mo.title, tF, tS, cw, 1.3);
      const bl = T.layout(m, mo.body || '', { font: bF, size: bS, width: cw, lineHeight: bLH });
      const qS = 22, qF = fnt(400, qS, F.murecho);
      const ql = optLay(m, mo.quote ? '― ' + mo.quote : '', qF, qS, cw, 1.75);
      const tailH = ql.lines.length ? 48 + ql.height : 0;
      const headY = PH ? Math.round(PH * 0.22) : 300;
      const top1 = headY + 44 + (tl.lines.length ? tl.height + 48 : 0);
      const topN = 200;
      const bottom = 150;
      const pages = H.paginate(bl.lines.length, bLH, PH, top1, topN, bottom, tailH, bl.lines);
      const lbl = this.label(mNum, st);
      const order = monthOrder(st.start);

      return pages.map((pg, pi) => {
        const first = pi === 0;
        const bodyTop = first ? top1 : topN;
        const bodyH = (pg.end - pg.start) * bLH;
        const Hh = PH || Math.ceil(bodyTop + bodyH + (pg.tail ? tailH : 0) + bottom);
        return {
          w: W, h: Hh,
          draw(ctx) {
            fillBg(ctx, W, Hh, p.bg);
            // 縦の年の軸
            const a0 = 120, a1 = Hh - 120;
            rect(ctx, AX, a0, 1, a1 - a0, p.line);
            const step = (a1 - a0) / 11;
            order.forEach((mm, i) => {
              const ay = a0 + i * step;
              if (mm === mNum) {
                ctx.fillStyle = acc;
                ctx.beginPath(); ctx.arc(AX + 0.5, ay, 7, 0, Math.PI * 2); ctx.fill();
                T.drawText(ctx, pad(mm), AX - 22, ay + 7, fnt(400, 20, F.tight), p.text, 0.5, 'right');
              } else {
                rect(ctx, AX - 5, ay, 11, 1, p.line);
                T.drawText(ctx, pad(mm), AX - 22, ay + 5, fnt(400, 13, F.tight), p.sub, 0.5, 'right');
              }
            });
            // 上の行
            const left = [data.year, data.title].filter(Boolean).join('　');
            if (left) {
              const hl = optLay(ctx, left, fnt(400, 18, F.murecho), 18, cw - 200, 1.5, 1);
              drawLay(ctx, hl, X, 96, fnt(400, 18, F.murecho), 18, p.sub, cw - 200, 1.5);
            }
            if (data.name) T.drawText(ctx, data.name, W - 120, 118, fnt(400, 18, F.murecho), p.sub, 1, 'right');
            if (first) {
              if (lbl) T.drawText(ctx, lbl, X, headY + 20, fnt(400, 20, F.tight), p.sub, 1);
              if (tl.lines.length) drawLay(ctx, tl, X - 3, headY + 44, tF, tS, p.text, cw, 1.3);
            } else {
              T.drawText(ctx, '（続き）', X, 168, fnt(400, 17, F.murecho), p.sub);
            }
            drawLay(ctx, sliceLay(bl, pg.start, pg.end), X, bodyTop, bF, bS, rgba(p.text, 0.9), cw, 2, { justify: true });
            if (pg.tail && ql.lines.length) drawLay(ctx, ql, X, bodyTop + bodyH + (bodyH ? 48 : 0), qF, qS, p.sub, cw, 1.75);
            const fy = Hh - 96;
            if (data.footer) {
              const fl = optLay(ctx, data.footer, fnt(400, 16, F.murecho), 16, cw - 120, 1.5, 1);
              drawLay(ctx, fl, X, fy - 18, fnt(400, 16, F.murecho), 16, p.sub, cw - 120, 1.5);
            }
            if (pages.length > 1) T.drawText(ctx, `${pi + 1} / ${pages.length}`, W - 120, fy, fnt(400, 16, F.tight), p.sub, 1, 'right');
          },
        };
      });
    },
  };

  TH.add(D);
  TH.add(E);
  TH.add(FF);
  TH.toRoman = toRoman;
})(window);
