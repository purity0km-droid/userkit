/* 見た目 3 種（時刻表・夜の誌面・色見本帳）。どれも Canvas 2D に描く */
(function (global) {
  'use strict';
  const T = global.Typeset;

  const EN = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
  const WA = ['睦月', '如月', '弥生', '卯月', '皐月', '水無月', '文月', '葉月', '長月', '神無月', '霜月', '師走'];
  const pad = (n) => String(n).padStart(2, '0');

  const F = {
    plex: "'IBM Plex Sans JP', sans-serif",
    plexCond: "'IBM Plex Sans Condensed', 'IBM Plex Sans JP', sans-serif",
    shippori: "'Shippori Mincho B1', serif",
    zenMin: "'Zen Old Mincho', serif",
    zenGo: "'Zen Kaku Gothic New', sans-serif",
    bodoni: "'Bodoni Moda', 'Zen Old Mincho', serif",
    notoSans: "'Noto Sans JP', sans-serif",
    notoSerif: "'Noto Serif JP', serif",
    instr: "'Instrument Serif', 'Noto Serif JP', serif",
  };
  const fnt = (w, px, fam, it) => `${it ? 'italic ' : ''}${w} ${px}px ${fam}`;

  /* ---------- 色 ---------- */
  function hexToRgb(h) {
    h = String(h).replace('#', '');
    if (h.length === 3) h = h.split('').map((c) => c + c).join('');
    const n = parseInt(h, 16) || 0;
    return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
  }
  function rgbToHex(c) {
    return '#' + c.map((v) => Math.round(Math.max(0, Math.min(255, v))).toString(16).padStart(2, '0')).join('');
  }
  function mix(a, b, t) {
    const A = hexToRgb(a), B = hexToRgb(b);
    return rgbToHex(A.map((v, i) => v + (B[i] - v) * t));
  }
  function lum(hex) {
    const c = hexToRgb(hex).map((v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); });
    return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
  }
  function contrast(a, b) {
    const la = lum(a), lb = lum(b);
    return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05);
  }
  function ensureContrast(color, against, min, toward) {
    let c = color;
    for (let i = 0; i < 24 && contrast(c, against) < min; i++) c = mix(c, toward, 0.1);
    return c;
  }
  function rgba(hex, a) { const [r, g, b] = hexToRgb(hex); return `rgba(${r},${g},${b},${a})`; }

  const ACCENTS = [
    { id: 'gunjo', name: '群青', light: '#2C4FBF', dark: '#9DB2FF' },
    { id: 'tokiwa', name: '常盤', light: '#1E7356', dark: '#86D6B2' },
    { id: 'akane', name: '茜', light: '#B4343A', dark: '#FF9E93' },
    { id: 'ayame', name: '菖蒲', light: '#5E45AD', dark: '#C1ABFF' },
    { id: 'odo', name: '黄土', light: '#8A5E00', dark: '#E9C677' },
    { id: 'sumi', name: '墨', light: '#2B2F33', dark: '#CDD2DA' },
  ];
  function accentBase(st, mode) {
    const p = ACCENTS.find((a) => a.id === st.accent);
    if (p) return p[mode];
    if (/^#[0-9a-f]{6}$/i.test(st.accent || '')) return st.accent;
    return ACCENTS[0][mode];
  }

  /* ---------- 共通 ---------- */
  const SIZE = { s: 0.9, m: 1, l: 1.12 };
  const LAYOUT = {
    tall: { cols: 2, w: 1080 },
    std: { cols: 3, w: 1440 },
    wide: { cols: 4, w: 1920 },
  };
  const EXCERPT = { short: 4, mid: 8, full: Infinity };
  const PAGE_H = { '4:5': 1350, '9:16': 1920, free: null };

  function monthOrder(start) {
    const a = [];
    for (let i = 0; i < 12; i++) a.push(((start - 1 + i) % 12) + 1);
    return a;
  }
  function monthLabel(m, style) { return style === 'en' ? EN[m - 1] : style === 'wa' ? WA[m - 1] : ''; }
  function isEmpty(mo) { return !(mo.title || '').trim() && !(mo.body || '').trim(); }
  function entries(data, st) {
    return monthOrder(st.start).map((m) => {
      const mo = data.months[m - 1] || {};
      return { m, num: pad(m), label: monthLabel(m, st.monthStyle), title: mo.title || '', body: mo.body || '', quote: mo.quote || '', empty: isEmpty(mo) };
    }).filter((e) => !st.hideEmpty || !e.empty);
  }
  function allText(data) {
    let s = (data.year || '') + (data.title || '') + (data.name || '') + (data.note || '') + (data.footer || '') + (data.en || '') + 'The Year in ReviewVol.No.IVXLC前面より続く一二三四五六七八九十月';
    for (const mo of data.months) s += (mo.title || '') + (mo.body || '') + (mo.quote || '');
    return s + EN.join('') + EN.join('').toUpperCase() + WA.join('') + '0123456789/…（続き）';
  }

  /** 本文の行をページに分ける */
  function paginate(n, lineH, H, firstTop, nextTop, bottom, tailH, lines) {
    if (!H) return [{ start: 0, end: n, tail: true }];
    const pages = [];
    let i = 0;
    let top = firstTop;
    for (let guard = 0; guard < 60; guard++) {
      while (i < n && lines[i] && lines[i].blank && pages.length) i++;
      const avail = H - bottom - top;
      const cap = Math.max(1, Math.floor(avail / lineH));
      const rest = n - i;
      if (rest <= cap) {
        const used = rest * lineH;
        if (avail - used >= tailH) pages.push({ start: i, end: n, tail: true });
        else {
          // ひとことだけの 1 枚にならないよう、本文の終わりの数行を一緒に送る
          const carry = Math.min(2, Math.max(0, rest - 1));
          pages.push({ start: i, end: n - carry, tail: false });
          pages.push({ start: n - carry, end: n, tail: true });
        }
        break;
      }
      pages.push({ start: i, end: i + cap, tail: false });
      i += cap;
      top = nextTop;
    }
    return pages;
  }
  function sliceLay(lay, s, e) { return { lines: lay.lines.slice(s, e) }; }

  function fillBg(ctx, w, h, c) { ctx.fillStyle = c; ctx.fillRect(0, 0, w, h); }
  function rect(ctx, x, y, w, h, c) { ctx.fillStyle = c; ctx.fillRect(x, y, w, h); }

  /** 設計の座標で (0,0)-(w,h) を覆う下書きの層。put() で元の絵に重ねる */
  function layer(ctx, w, h) {
    const t = ctx.getTransform();
    const sx = Math.hypot(t.a, t.b) || 1, sy = Math.hypot(t.c, t.d) || 1;
    const c = document.createElement('canvas');
    c.width = Math.max(1, Math.ceil(w * sx));
    c.height = Math.max(1, Math.ceil(h * sy));
    const x = c.getContext('2d');
    x.setTransform(sx, 0, 0, sy, 0, 0);
    return {
      x, c,
      put() { ctx.drawImage(c, 0, 0, w, h); },
      /** 別の層 m の形の中だけ残す（字ごとに描くと最後の字しか残らないので、型を 1 枚にしてから抜く） */
      keepIn(m) {
        x.save();
        x.setTransform(1, 0, 0, 1, 0, 0);
        x.globalCompositeOperation = 'destination-in';
        x.drawImage(m.c, 0, 0);
        x.restore();
      },
    };
  }

  /** 大きな年に向く字か（数字だけ）。数字以外を含む年は今までどおり小さく置く */
  function bigYearOk(year) { return /^[0-9]{1,5}$/.test(year || ''); }

  /* =========================================================
     A. 時刻表
     ========================================================= */
  const A = {
    id: 'a', name: '時刻表', mode: 'light',
    ground: '#ECEEEA', ink: '#1F2225', sub: '#5E6469', rule: 'rgba(31,34,37,0.2)',
    bodyFam(st) { return st.bodyFont === 'serif' ? { fam: F.shippori, w: 500, lh: 1.9 } : { fam: F.plex, w: 400, lh: 1.85 }; },
    fonts(st) {
      const b = this.bodyFam(st);
      return [fnt(800, 40, F.shippori), fnt(700, 40, F.shippori), fnt(500, 40, F.shippori), fnt(600, 40, F.shippori),
        fnt(700, 40, F.plexCond), fnt(600, 40, F.plexCond), fnt(500, 40, F.plexCond),
        fnt(500, 40, F.plex), fnt(b.w, 40, b.fam)];
    },
    accent(st) { return ensureContrast(accentBase(st, 'light'), '#FFFFFF', 4, '#000000'); },
    overview(m, data, st) {
      const L = LAYOUT[st.layout] || LAYOUT.std;
      const W = L.w, cols = L.cols;
      const k = SIZE[st.size] || 1;
      const M = { 2: 72, 3: 88, 4: 104 }[cols];
      const G = 40;
      const acc = this.accent(st);
      const ink = this.ink, sub = this.sub;
      const list = entries(data, st);
      const rows = Math.max(1, Math.ceil(list.length / cols));
      const colW = (W - 2 * M - G * (cols - 1)) / cols;
      const BW = 64, PX = 22;
      const cw = colW - BW - PX;
      const b = this.bodyFam(st);
      const tS = Math.round(25 * k), bS = 17.5 * k;
      const tF = fnt(700, tS, F.shippori), bF = fnt(b.w, bS, b.fam);
      const lblF = fnt(500, 16, F.plexCond);
      const numS = 34, numF = fnt(700, numS, F.plexCond);
      const padT = 22, padB = 28;
      const maxLines = EXCERPT[st.excerpt] || 8;

      // 見出しまわり
      const hS = { 2: 64, 3: 76, 4: 88 }[cols];
      const hF = fnt(800, hS, F.shippori);
      const hLH = hS * 1.32;
      // 二色刷り: 差し色の大きな年に、題が地の色の縁で切り込む（数字だけの年のとき）
      const big = bigYearOk(data.year);
      let yS = Math.round(hS * 2.6);
      let yLs = -Math.round(yS * 0.02);
      let yF = fnt(700, yS, F.plexCond);
      let yW = big ? T.textWidth(m, yF, data.year, yLs) : 0;
      if (big && yW > (W - 2 * M) * 0.6) {
        yS = Math.floor(yS * (W - 2 * M) * 0.6 / yW);
        yLs = -Math.round(yS * 0.02);
        yF = fnt(700, yS, F.plexCond);
        yW = T.textWidth(m, yF, data.year, yLs);
      }
      const yCap = yS * 0.7;
      const titleX = big ? M + BW + PX : M;
      const hLay = T.layout(m, data.title || '', { font: hF, size: hS, width: W - M - titleX, lineHeight: hLH });
      const noteF = fnt(500, 20, F.plex);
      const nameF = fnt(500, 20, F.plex);
      const tagF = fnt(600, 22, F.plexCond);
      const tagH = 38;
      const nameW = data.name ? T.textWidth(m, nameF, data.name) : 0;
      const tagW = data.year && !big ? T.textWidth(m, tagF, data.year, 1) + 28 : 0;
      const noteX = M + tagW + (tagW ? 18 : 0);
      const noteW = Math.max(120, W - M - noteX - (nameW ? nameW + 40 : 0));
      const noteLay = T.layout(m, data.note || '', { font: noteF, size: 20, width: noteW, lineHeight: 30 });
      let y = M;
      const rowTop = y;
      const row1H = Math.max(tagW ? tagH : 0, noteLay.height, data.name ? 30 : 0);
      y += row1H ? row1H + (big ? 34 : 26) : 0;
      let titleY = y;
      let bandY;
      const parts = [];
      if (big) {
        // 年の足を帯に乗せ、題の最後の行だけを年に重ねる。前の行は年の上に置く
        const n = hLay.lines.length;
        const gapB = Math.round(hS * 0.14);
        const half = (hLH - hS) / 2;
        if (n > 1) {
          const upTop = y;
          const digitTop = upTop + (n - 2) * hLH + half + hS + Math.round(hS * 0.24);
          bandY = digitTop + yCap;
          parts.push({ lay: sliceLay(hLay, 0, n - 1), y: upTop });
        } else {
          bandY = y + Math.max(yCap, n ? gapB + hS + half : 0);
        }
        if (n) parts.push({ lay: sliceLay(hLay, n - 1, n), y: bandY - gapB - half - hS });
      } else {
        y += hLay.lines.length ? hLay.height + 26 : 0;
        bandY = y;
      }
      const bandH = 12;
      const gridY = bandY + bandH;

      const info = {};
      const cells = list.map((e) => {
        const tl = T.layout(m, e.title, { font: tF, size: tS, width: cw, lineHeight: tS * 1.45 });
        const bl = T.layout(m, e.body, { font: bF, size: bS, width: cw, lineHeight: bS * b.lh, maxLines });
        info[e.m] = { shown: bl.shown, total: bl.total, truncated: bl.truncated };
        const lblH = e.label ? 28 : 0;
        let h = padT + lblH + (tl.lines.length ? tl.height : 0) + (tl.lines.length && bl.lines.length ? 10 : 0) + bl.height + padB;
        if (e.empty) h = padT + lblH + tS * 1.45 + padB;
        h = Math.max(h, padT + numS + 24 + padB);
        return { e, tl, bl, h };
      });
      const at = (c, r) => cells[c * rows + r];
      const rowH = [];
      for (let r = 0; r < rows; r++) {
        let mx = 0;
        for (let c = 0; c < cols; c++) { const cell = at(c, r); if (cell) mx = Math.max(mx, cell.h); }
        rowH.push(mx || 100);
      }
      const gridH = rowH.reduce((a, v) => a + v, 0);
      const gridEnd = gridY + gridH;
      const footF = fnt(500, 18, F.plex);
      const footLay = T.layout(m, data.footer || '', { font: footF, size: 18, width: W - 2 * M, lineHeight: 28 });
      const H = Math.ceil(gridEnd + 2 + (footLay.lines.length ? 26 + footLay.height : 0) + M * 0.9);

      const self = this;
      return {
        w: W, h: H, info,
        draw(ctx) {
          fillBg(ctx, W, H, self.ground);
          // 1 段目: 年の札・ひとこと・名前
          if (tagW) {
            rect(ctx, M, rowTop, tagW, tagH, ink);
            T.drawText(ctx, data.year, M + 14, rowTop + tagH / 2 + 8, tagF, self.ground, 1);
          }
          const r1 = tagW ? Math.max(0, (tagH - 30) / 2) : 0;
          if (noteLay.lines.length) {
            T.draw(ctx, noteLay, noteX, rowTop + r1, { font: noteF, size: 20, color: sub, lineHeight: 30, width: noteW });
          }
          if (data.name) T.drawText(ctx, data.name, W - M, rowTop + r1 + 22, nameF, ink, 0, 'right');
          // 題（と大きな年）
          const tOpt = { font: hF, size: hS, color: ink, lineHeight: hLH, width: W - M - titleX };
          if (big) {
            // 年の足は帯に乗る。題は年の上に、地の色の縁を付けて描く
            T.drawText(ctx, data.year, M, bandY, yF, acc, yLs);
            const halo = { color: self.ground, width: Math.round(hS * 0.06) };
            for (const p of parts) T.draw(ctx, p.lay, titleX, p.y, Object.assign({}, tOpt, { halo }));
          } else if (hLay.lines.length) T.draw(ctx, hLay, titleX, titleY, tOpt);
          // 帯
          rect(ctx, M, bandY, W - 2 * M, bandH, acc);
          // 格子
          for (let c = 0; c < cols; c++) {
            const x0 = M + c * (colW + G);
            let lastRow = -1;
            for (let r = 0; r < rows; r++) if (at(c, r)) lastRow = r;
            if (lastRow < 0) continue;
            const colH = rowH.slice(0, lastRow + 1).reduce((a, v) => a + v, 0);
            rect(ctx, x0, gridY, BW, colH, acc);
            let yy = gridY;
            for (let r = 0; r <= lastRow; r++) {
              const cell = at(c, r);
              if (r > 0) {
                rect(ctx, x0, yy - 1, BW, 2, self.ground);
                rect(ctx, x0 + BW, yy - 0.5, colW - BW, 1, self.rule);
              }
              if (cell) {
                const e = cell.e;
                T.drawText(ctx, e.num, x0 + BW / 2, yy + padT + numS * 0.74, numF, '#FFFFFF', 0, 'center');
                let cy = yy + padT;
                const cx = x0 + BW + PX;
                if (e.label) { T.drawText(ctx, e.label, cx, cy + 15, lblF, sub, 0.6); cy += 28; }
                if (e.empty) {
                  rect(ctx, cx, cy + tS * 0.75, 28, 2, self.rule);
                } else {
                  if (cell.tl.lines.length) {
                    T.draw(ctx, cell.tl, cx, cy, { font: tF, size: tS, color: ink, lineHeight: tS * 1.45, width: cw });
                    cy += cell.tl.height + (cell.bl.lines.length ? 10 : 0);
                  }
                  T.draw(ctx, cell.bl, cx, cy, { font: bF, size: bS, color: ink, lineHeight: bS * b.lh, width: cw, justify: true });
                }
              }
              yy += rowH[r];
            }
          }
          rect(ctx, M, gridEnd, W - 2 * M, 2, ink);
          if (footLay.lines.length) T.draw(ctx, footLay, M, gridEnd + 24, { font: footF, size: 18, color: sub, lineHeight: 28, width: W - 2 * M });
        },
      };
    },

    month(m, data, st, mNum) {
      const W = 1080;
      const PH = PAGE_H[st.pageRatio] === undefined ? 1350 : PAGE_H[st.pageRatio];
      const k = SIZE[st.size] || 1;
      const acc = this.accent(st);
      const ink = this.ink, sub = this.sub;
      const mo = data.months[mNum - 1] || {};
      const BW = 150;
      const big = bigYearOk(data.year);   // 年を左の帯の縁にまたがせる
      const dy = big ? 72 : 0;   // そのぶん月の番号を下げる
      const X = BW + 72, R = 72;
      const cw = W - X - R;
      const b = this.bodyFam(st);
      const bS = 28 * k, bLH = bS * b.lh;
      const bF = fnt(b.w, bS, b.fam);
      const tS = 52, tF = fnt(800, tS, F.shippori);
      const tl = T.layout(m, mo.title || '', { font: tF, size: tS, width: cw, lineHeight: tS * 1.4 });
      const bl = T.layout(m, mo.body || '', { font: bF, size: bS, width: cw, lineHeight: bLH });
      const qS = 25, qF = fnt(600, qS, F.shippori);
      const ql = T.layout(m, mo.quote || '', { font: qF, size: qS, width: cw - 40, lineHeight: qS * 1.7 });
      const tailH = ql.lines.length ? 56 + ql.height : 0;
      const headF = fnt(700, 21, F.shippori), tagF = fnt(600, 20, F.plexCond), nameF = fnt(500, 19, F.plex);
      const top1 = 184 + (tl.lines.length ? tl.height + 36 : 0);
      const topN = 184;
      const bottom = 140;
      const pages = paginate(bl.lines.length, bLH, PH, top1, topN, bottom, tailH, bl.lines);
      const numF = fnt(700, 92, F.plexCond);
      const label = monthLabel(mNum, st.monthStyle);
      const footF = fnt(500, 18, F.plex), pgF = fnt(500, 20, F.plexCond);
      const self = this;

      return pages.map((pg, pi) => {
        const first = pi === 0;
        const bodyTop = first ? top1 : topN;
        const bodyH = (pg.end - pg.start) * bLH;
        const H = PH || Math.ceil(bodyTop + bodyH + (pg.tail ? tailH : 0) + bottom);
        return {
          w: W, h: H,
          draw(ctx) {
            fillBg(ctx, W, H, self.ground);
            rect(ctx, 0, 0, BW, H, acc);
            T.drawText(ctx, pad(mNum), BW / 2, 72 + dy + 92 * 0.74, numF, '#FFFFFF', 0, 'center');
            if (label) {
              if (st.monthStyle === 'wa') {
                const lf = fnt(600, 26, F.shippori);
                let ly = 236 + dy;
                for (const g of T.graphemes(label)) { T.drawText(ctx, g, BW / 2, ly, lf, '#FFFFFF', 0, 'center'); ly += 34; }
              } else {
                const lf = fnt(500, 22, F.plexCond);
                ctx.save();
                ctx.translate(BW / 2 + 8, 210 + dy);
                ctx.rotate(Math.PI / 2);
                T.drawText(ctx, label, 0, 0, lf, '#FFFFFF', 2);
                ctx.restore();
              }
            }
            // 上の行
            let hx = X;
            if (big) {
              // 年を帯の縁にまたがせる（帯の上は白抜き、外は墨）
              const yf = fnt(700, 56, F.plexCond);
              const tw = T.textWidth(ctx, yf, data.year, -1);
              const x0 = BW - tw / 2;
              ctx.save(); ctx.beginPath(); ctx.rect(0, 0, BW, H); ctx.clip();
              T.drawText(ctx, data.year, x0, 100, yf, '#FFFFFF', -1);
              ctx.restore();
              ctx.save(); ctx.beginPath(); ctx.rect(BW, 0, W - BW, H); ctx.clip();
              T.drawText(ctx, data.year, x0, 100, yf, ink, -1);
              ctx.restore();
              hx = Math.max(X, BW + tw / 2 + 20);
            } else if (data.year) {
              const tw = T.textWidth(ctx, tagF, data.year, 1) + 22;
              rect(ctx, X, 66, tw, 34, ink);
              T.drawText(ctx, data.year, X + 11, 66 + 24, tagF, self.ground, 1);
              hx += tw + 16;
            }
            if (data.title) {
              const nameW = data.name ? T.textWidth(ctx, nameF, data.name) + 32 : 0;
              const hl = T.layout(ctx, data.title, { font: headF, size: 21, width: W - R - hx - nameW, lineHeight: 30, maxLines: 1 });
              T.draw(ctx, hl, hx, big ? 77 : 68, { font: headF, size: 21, color: ink, lineHeight: 30, width: W - R - hx - nameW });
            }
            if (data.name) T.drawText(ctx, data.name, W - R, big ? 99 : 90, nameF, sub, 0, 'right');
            rect(ctx, X, 126, cw, 2, ink);
            if (first && tl.lines.length) T.draw(ctx, tl, X, 184, { font: tF, size: tS, color: ink, lineHeight: tS * 1.4, width: cw });
            if (!first) T.drawText(ctx, '（続き）', X, 168, fnt(500, 18, F.plex), sub);
            T.draw(ctx, sliceLay(bl, pg.start, pg.end), X, bodyTop, { font: bF, size: bS, color: ink, lineHeight: bLH, width: cw, justify: true });
            if (pg.tail && ql.lines.length) {
              const qy = bodyTop + bodyH + (bodyH ? 40 : 0);
              rect(ctx, X, qy + 10, 4, ql.height - 4, acc);
              T.draw(ctx, ql, X + 28, qy, { font: qF, size: qS, color: ink, lineHeight: qS * 1.7, width: cw - 40 });
            }
            const fy = H - 64;
            rect(ctx, X, fy - 34, cw, 1, self.rule);
            if (data.footer) {
              const fl = T.layout(ctx, data.footer, { font: footF, size: 18, width: cw - 120, lineHeight: 26, maxLines: 1 });
              T.draw(ctx, fl, X, fy - 20, { font: footF, size: 18, color: sub, lineHeight: 26, width: cw - 120 });
            }
            if (pages.length > 1) T.drawText(ctx, `${pi + 1} / ${pages.length}`, W - R, fy, pgF, sub, 1, 'right');
          },
        };
      });
    },
  };

  /* =========================================================
     B. 夜の誌面
     ========================================================= */
  const B = {
    id: 'b', name: '夜の誌面', mode: 'dark',
    ground: '#151C2F', ink: '#EEE8DC', sub: '#A9AFC0',
    bodyFam(st) { return st.bodyFont === 'serif' ? { fam: F.zenMin, w: 400, lh: 1.95 } : { fam: F.zenGo, w: 400, lh: 1.9 }; },
    fonts(st) {
      const b = this.bodyFam(st);
      return [fnt(700, 40, F.zenMin), fnt(900, 40, F.zenMin), fnt(500, 40, F.zenMin), fnt(400, 40, F.zenMin), fnt(500, 40, F.zenGo), fnt(b.w, 40, b.fam),
        fnt(400, 40, F.bodoni), fnt(400, 40, F.bodoni, true), fnt(500, 40, F.bodoni, true)];
    },
    accent(st) { return ensureContrast(accentBase(st, 'dark'), this.ground, 6, '#FFFFFF'); },

    overview(m, data, st) {
      const L = LAYOUT[st.layout] || LAYOUT.std;
      const W = L.w, cols = L.cols;
      const k = SIZE[st.size] || 1;
      const M = { 2: 80, 3: 100, 4: 116 }[cols];
      const G = 56;
      const acc = this.accent(st);
      const ink = this.ink, sub = this.sub;
      const ghost = rgba(ink, 0.09);
      const list = entries(data, st);
      const rows = Math.max(1, Math.ceil(list.length / cols));
      const colW = (W - 2 * M - G * (cols - 1)) / cols;
      const b = this.bodyFam(st);
      const tS = Math.round(28 * k), bS = 17.5 * k;
      const tF = fnt(700, tS, F.zenMin), bF = fnt(b.w, bS, b.fam);
      const gS = 156, gF = fnt(400, gS, F.bodoni);
      const lblF = st.monthStyle === 'en' ? fnt(500, 24, F.bodoni, true) : fnt(500, 20, F.zenMin);
      const maxLines = EXCERPT[st.excerpt] || 8;
      const bodyColor = rgba(ink, 0.84);

      const yearF = fnt(400, 30, F.bodoni, true);
      const nameF = fnt(500, 20, F.zenGo);
      const hS = { 2: 70, 3: 84, 4: 96 }[cols];
      const hF = fnt(900, hS, F.zenMin);
      const hLH = hS * 1.3;
      const hLay = T.layout(m, data.title || '', { font: hF, size: hS, width: W - 2 * M, lineHeight: hLH });
      const noteF = fnt(400, 21, F.zenGo);
      const noteLay = T.layout(m, data.note || '', { font: noteF, size: 21, width: Math.min(W - 2 * M, 760), lineHeight: 34 });
      // 大きな斜体の年の肩に、題が暗い地の色の縁で食い込む（数字だけの年のとき）
      const big = bigYearOk(data.year);
      let yS = Math.round(hS * 2.3);
      let yF = fnt(400, yS, F.bodoni, true);
      const yWmax = (W - 2 * M) * 0.62;
      if (big) {
        const w0 = T.textWidth(m, yF, data.year, -2);
        if (w0 > yWmax) { yS = Math.floor(yS * yWmax / w0); yF = fnt(400, yS, F.bodoni, true); }
      }
      const yCap = yS * 0.66;
      let y = M;
      const topRow = y;
      let titleY, yearBase = 0;
      if (big) {
        yearBase = y + yCap;
        titleY = y + yCap * 0.56 - (hLH - hS) / 2;
        y = Math.max(yearBase + 24, hLay.lines.length ? titleY + hLay.height + 14 : 0);
      } else {
        y += (data.year || data.name) ? 58 : 0;
        titleY = y;
        y += hLay.lines.length ? hLay.height + 14 : 0;
      }
      const noteY = y;
      y += noteLay.lines.length ? noteLay.height : 0;
      const gridY = y + 84;
      const stagger = 76;

      const info = {};
      const cells = list.map((e) => {
        const tl = T.layout(m, e.title, { font: tF, size: tS, width: colW, lineHeight: tS * 1.45 });
        const bl = T.layout(m, e.body, { font: bF, size: bS, width: colW, lineHeight: bS * b.lh, maxLines });
        info[e.m] = { shown: bl.shown, total: bl.total, truncated: bl.truncated };
        const headTop = gS * 0.6;
        let h = headTop + (tl.lines.length ? tl.height : tS * 1.45) + (bl.lines.length ? 14 + bl.height : 0);
        return { e, tl, bl, h: Math.max(h, gS * 0.74), headTop };
      });
      const colsData = [];
      let maxBottom = gridY;
      for (let c = 0; c < cols; c++) {
        let yy = gridY + (c % 2 ? stagger : 0);
        const items = [];
        for (let r = 0; r < rows; r++) {
          const cell = cells[c * rows + r];
          if (!cell) continue;
          items.push({ cell, y: yy });
          yy += cell.h + 76;
        }
        if (items.length) maxBottom = Math.max(maxBottom, yy - 76);
        colsData.push(items);
      }
      const footF = fnt(400, 18, F.zenGo);
      const footLay = T.layout(m, data.footer || '', { font: footF, size: 18, width: W - 2 * M, lineHeight: 28 });
      const H = Math.ceil(maxBottom + (footLay.lines.length ? 72 + footLay.height : 0) + M);
      const self = this;

      return {
        w: W, h: H, info,
        draw(ctx) {
          fillBg(ctx, W, H, self.ground);
          if (big) T.drawText(ctx, data.year, M - yS * 0.04, yearBase, yF, acc, -2);
          else if (data.year) T.drawText(ctx, data.year, M, topRow + 28, yearF, acc, 0.5);
          if (data.name) T.drawText(ctx, data.name, W - M, topRow + 26, nameF, sub, 0, 'right');
          if (hLay.lines.length) {
            const halo = big ? { color: self.ground, width: Math.round(hS * 0.06) } : null;
            T.draw(ctx, hLay, M - 4, titleY, { font: hF, size: hS, color: ink, lineHeight: hLH, width: W - 2 * M, halo });
          }
          if (noteLay.lines.length) T.draw(ctx, noteLay, M, noteY, { font: noteF, size: 21, color: sub, lineHeight: 34, width: Math.min(W - 2 * M, 760) });
          colsData.forEach((items, c) => {
            const x = M + c * (colW + G);
            for (const { cell, y: cy0 } of items) {
              const e = cell.e;
              T.drawText(ctx, e.num, x - 8, cy0 + gS * 0.7, gF, ghost, -2);
              if (e.label) T.drawText(ctx, e.label, x, cy0 + gS * 0.52, lblF, acc, 0.3);
              let cy = cy0 + cell.headTop;
              if (e.empty) {
                rect(ctx, x, cy + tS * 0.7, 32, 2, rgba(ink, 0.3));
                continue;
              }
              if (cell.tl.lines.length) {
                T.draw(ctx, cell.tl, x, cy, { font: tF, size: tS, color: ink, lineHeight: tS * 1.45, width: colW });
                cy += cell.tl.height;
              }
              if (cell.bl.lines.length) {
                cy += 14;
                T.draw(ctx, cell.bl, x, cy, { font: bF, size: bS, color: bodyColor, lineHeight: bS * b.lh, width: colW, justify: true });
              }
            }
          });
          if (footLay.lines.length) T.draw(ctx, footLay, M, maxBottom + 72, { font: footF, size: 18, color: sub, lineHeight: 28, width: W - 2 * M });
        },
      };
    },

    month(m, data, st, mNum) {
      const W = 1080;
      const PH = PAGE_H[st.pageRatio] === undefined ? 1350 : PAGE_H[st.pageRatio];
      const k = SIZE[st.size] || 1;
      const acc = this.accent(st);
      const ink = this.ink, sub = this.sub;
      const mo = data.months[mNum - 1] || {};
      const X = 96, cw = W - 2 * X;
      const b = this.bodyFam(st);
      const bS = 28 * k, bLH = bS * b.lh, bF = fnt(b.w, bS, b.fam);
      const tS = 54, tF = fnt(700, tS, F.zenMin);
      const tl = T.layout(m, mo.title || '', { font: tF, size: tS, width: cw, lineHeight: tS * 1.4 });
      const bl = T.layout(m, mo.body || '', { font: bF, size: bS, width: cw, lineHeight: bLH });
      const qS = 26, qF = fnt(500, qS, F.zenMin);
      const ql = T.layout(m, mo.quote || '', { font: qF, size: qS, width: cw, lineHeight: qS * 1.75 });
      const tailH = ql.lines.length ? 64 + ql.height : 0;
      const label = monthLabel(mNum, st.monthStyle);
      const top1 = 360 + (tl.lines.length ? tl.height + 44 : 0);
      const topN = 200;
      const bottom = 150;
      const pages = paginate(bl.lines.length, bLH, PH, top1, topN, bottom, tailH, bl.lines);
      const gS = 560, gF = fnt(400, gS, F.bodoni);
      const ghost = rgba(ink, 0.07);
      const self = this;

      return pages.map((pg, pi) => {
        const first = pi === 0;
        const bodyTop = first ? top1 : topN;
        const bodyH = (pg.end - pg.start) * bLH;
        const H = PH || Math.ceil(bodyTop + bodyH + (pg.tail ? tailH : 0) + bottom);
        return {
          w: W, h: H,
          draw(ctx) {
            fillBg(ctx, W, H, self.ground);
            if (first) T.drawText(ctx, pad(mNum), W + 40, gS * 0.78, gF, ghost, -6, 'right');
            else T.drawText(ctx, pad(mNum), W - X, 136, fnt(400, 64, F.bodoni), ghost, 0, 'right');
            if (data.year) T.drawText(ctx, data.year, X, 104, fnt(400, 28, F.bodoni, true), acc, 0.5);
            const yw = data.year ? T.textWidth(ctx, fnt(400, 28, F.bodoni, true), data.year, 0.5) + 20 : 0;
            if (data.title) {
              const hf = fnt(500, 20, F.zenMin);
              const hl = T.layout(ctx, data.title, { font: hf, size: 20, width: cw - yw - 220, lineHeight: 30, maxLines: 1 });
              T.draw(ctx, hl, X + yw, 80, { font: hf, size: 20, color: sub, lineHeight: 30, width: cw - yw - 220 });
            }
            if (data.name && first) T.drawText(ctx, data.name, X, 148, fnt(500, 19, F.zenGo), sub);
            if (first) {
              if (label) T.drawText(ctx, label, X, 330, st.monthStyle === 'en' ? fnt(500, 44, F.bodoni, true) : fnt(500, 36, F.zenMin), acc, 0.4);
              else T.drawText(ctx, pad(mNum), X, 330, fnt(500, 44, F.bodoni, true), acc, 0.4);
              if (tl.lines.length) T.draw(ctx, tl, X, 360, { font: tF, size: tS, color: ink, lineHeight: tS * 1.4, width: cw });
            } else {
              T.drawText(ctx, '（続き）', X, 168, fnt(400, 18, F.zenGo), sub);
            }
            T.draw(ctx, sliceLay(bl, pg.start, pg.end), X, bodyTop, { font: bF, size: bS, color: rgba(ink, 0.9), lineHeight: bLH, width: cw, justify: true });
            if (pg.tail && ql.lines.length) {
              const qy = bodyTop + bodyH + (bodyH ? 44 : 0);
              rect(ctx, X, qy, 48, 2, acc);
              T.draw(ctx, ql, X, qy + 26, { font: qF, size: qS, color: ink, lineHeight: qS * 1.75, width: cw });
            }
            const fy = H - 72;
            if (data.footer) {
              const ff = fnt(400, 18, F.zenGo);
              const fl = T.layout(ctx, data.footer, { font: ff, size: 18, width: cw - 140, lineHeight: 26, maxLines: 1 });
              T.draw(ctx, fl, X, fy - 20, { font: ff, size: 18, color: sub, lineHeight: 26, width: cw - 140 });
            }
            if (pages.length > 1) T.drawText(ctx, `${pi + 1} / ${pages.length}`, W - X, fy, fnt(400, 24, F.bodoni, true), sub, 0.5, 'right');
          },
        };
      });
    },
  };

  /* =========================================================
     C. 色見本帳
     ========================================================= */
  const SEASON = ['#DCE3EC', '#E8DAE6', '#E5E8C8', '#F1DADF', '#D5E6CE', '#D9DAEF', '#CDE2EE', '#CBE7E1', '#EDE2C6', '#F2DAC6', '#EBD0CA', '#D7E0DA'];
  const C = {
    id: 'c', name: '色見本帳', mode: 'light',
    ground: '#F7F7F5', ink: '#1D2023', sub: '#5B6166',
    fam(st) { return st.bodyFont === 'serif' ? F.notoSerif : F.notoSans; },
    fonts(st) {
      const f = this.fam(st);
      return [fnt(700, 40, f), fnt(400, 40, f), fnt(500, 40, f), fnt(400, 40, F.instr), fnt(400, 40, F.instr, true)];
    },
    accent(st) { return ensureContrast(accentBase(st, 'light'), '#FFFFFF', 3, '#000000'); },
    swatch(st, m) {
      if (st.palette === 'accent') {
        const base = accentBase(st, 'light');
        const order = monthOrder(st.start);
        const i = order.indexOf(m);
        return mix(base, '#FFFFFF', 0.86 - (i / 11) * 0.2);
      }
      return SEASON[m - 1];
    },

    overview(m, data, st) {
      const L = LAYOUT[st.layout] || LAYOUT.std;
      const W = L.w, cols = L.cols;
      const k = SIZE[st.size] || 1;
      const M = { 2: 64, 3: 80, 4: 96 }[cols];
      const g = 12;
      const ink = this.ink, sub = this.sub;
      const fam = this.fam(st);
      const list = entries(data, st);
      const rows = Math.max(1, Math.ceil(list.length / cols));
      const colW = (W - 2 * M - g * (cols - 1)) / cols;
      const P = 28;
      const cw = colW - 2 * P;
      const tS = Math.round(23 * k), bS = 16.5 * k;
      const tF = fnt(700, tS, fam), bF = fnt(400, bS, fam);
      const numS = 60, numF = fnt(400, numS, F.instr);
      const lblF = st.monthStyle === 'en' ? fnt(400, 24, F.instr, true) : fnt(500, 18, fam);
      const maxLines = EXCERPT[st.excerpt] || 8;
      const lh = st.bodyFont === 'serif' ? 1.85 : 1.8;

      const yearF = fnt(400, 44, F.instr, true);
      const nameF = fnt(500, 20, fam);
      const hS = { 2: 60, 3: 70, 4: 82 }[cols];
      const hF = fnt(700, hS, fam);
      const hLay = T.layout(m, data.title || '', { font: hF, size: hS, width: W - 2 * M, lineHeight: hS * 1.3 });
      const noteF = fnt(400, 20, fam);
      const noteLay = T.layout(m, data.note || '', { font: noteF, size: 20, width: Math.min(W - 2 * M, 760), lineHeight: 32 });
      // 年の色票（12 か月の色を混ぜた 1 枚）に、題を半分掛ける（数字だけの年のとき）
      const big = bigYearOk(data.year);
      let y = M;
      const topRow = y;
      let titleY, chip = null;
      if (big) {
        const cnS = { 2: 120, 3: 132, 4: 140 }[cols], cnF = fnt(400, cnS, F.instr), cP = 30;
        const cnW = T.textWidth(m, cnF, data.year, 0);
        const cTop = y;
        const numBase = cTop + cP + cnS * 0.72;
        const cBot = numBase + 26 + hS * 0.55;
        chip = { x: M, y: cTop, w: Math.max(cnW + cP * 2, colW), h: cBot - cTop, numBase, cnF, cP };
        titleY = cBot - hS * 0.5 - hS * 0.15;
        y = hLay.lines.length ? titleY + hLay.height + 12 : cBot + 24;
      } else {
        y += (data.year || data.name) ? 60 : 0;
        titleY = y;
        y += hLay.lines.length ? hLay.height + 12 : 0;
      }
      const noteY = y;
      y += noteLay.lines.length ? noteLay.height + 8 : 0;
      const legendY = y + 30;
      const legendH = 22;
      const gridY = legendY + legendH + 40;

      const info = {};
      const cells = list.map((e) => {
        const tl = T.layout(m, e.title, { font: tF, size: tS, width: cw, lineHeight: tS * 1.5 });
        const bl = T.layout(m, e.body, { font: bF, size: bS, width: cw, lineHeight: bS * lh, maxLines });
        info[e.m] = { shown: bl.shown, total: bl.total, truncated: bl.truncated };
        const head = numS + 18;
        let h = P + head + (tl.lines.length ? tl.height : 0) + (tl.lines.length && bl.lines.length ? 10 : 0) + bl.height + P;
        if (e.empty) h = P + head + tS * 1.5 + P;
        return { e, tl, bl, h, head };
      });
      const rowH = [];
      for (let r = 0; r < rows; r++) {
        let mx = 0;
        for (let c = 0; c < cols; c++) { const cell = cells[r * cols + c]; if (cell) mx = Math.max(mx, cell.h); }
        rowH.push(mx);
      }
      const gridH = rowH.reduce((a, v) => a + v, 0) + g * (rows - 1);
      const gridEnd = gridY + gridH;
      const footF = fnt(400, 18, fam);
      const footLay = T.layout(m, data.footer || '', { font: footF, size: 18, width: W - 2 * M, lineHeight: 28 });
      const H = Math.ceil(gridEnd + (footLay.lines.length ? 36 + footLay.height : 0) + M);
      const self = this;
      const order = monthOrder(st.start);

      return {
        w: W, h: H, info,
        draw(ctx) {
          fillBg(ctx, W, H, self.ground);
          if (chip) {
            const gr = ctx.createLinearGradient(chip.x, 0, chip.x + chip.w, 0);
            order.forEach((mm, i) => gr.addColorStop(i / 11, self.swatch(st, mm)));
            ctx.fillStyle = gr;
            ctx.fillRect(chip.x, chip.y, chip.w, chip.h);
            T.drawText(ctx, data.year, chip.x + chip.cP - 3, chip.numBase, chip.cnF, ink, 0);
          } else if (data.year) T.drawText(ctx, data.year, M, topRow + 36, yearF, ink, 0.5);
          if (data.name) T.drawText(ctx, data.name, W - M, topRow + 32, nameF, sub, 0, 'right');
          if (hLay.lines.length) T.draw(ctx, hLay, M - 2, titleY, { font: hF, size: hS, color: ink, lineHeight: hS * 1.3, width: W - 2 * M });
          if (noteLay.lines.length) T.draw(ctx, noteLay, M, noteY, { font: noteF, size: 20, color: sub, lineHeight: 32, width: Math.min(W - 2 * M, 760) });
          // 一年の色の帯
          const segW = (W - 2 * M - 2 * 11) / 12;
          order.forEach((mm, i) => rect(ctx, M + i * (segW + 2), legendY, segW, legendH, self.swatch(st, mm)));
          // 色票
          let yy = gridY;
          for (let r = 0; r < rows; r++) {
            for (let c = 0; c < cols; c++) {
              const cell = cells[r * cols + c];
              if (!cell) continue;
              const x = M + c * (colW + g);
              const e = cell.e;
              rect(ctx, x, yy, colW, rowH[r], self.swatch(st, e.m));
              T.drawText(ctx, e.num, x + P - 2, yy + P + numS * 0.72, numF, ink, 0);
              if (e.label) T.drawText(ctx, e.label, x + colW - P, yy + P + 20, lblF, sub, 0.3, 'right');
              let cy = yy + P + cell.head;
              if (e.empty) { rect(ctx, x + P, cy + tS * 0.75, 28, 2, rgba(ink, 0.25)); continue; }
              if (cell.tl.lines.length) {
                T.draw(ctx, cell.tl, x + P, cy, { font: tF, size: tS, color: ink, lineHeight: tS * 1.5, width: cw });
                cy += cell.tl.height + (cell.bl.lines.length ? 10 : 0);
              }
              T.draw(ctx, cell.bl, x + P, cy, { font: bF, size: bS, color: rgba(ink, 0.86), lineHeight: bS * lh, width: cw, justify: true });
            }
            yy += rowH[r] + g;
          }
          if (footLay.lines.length) T.draw(ctx, footLay, M, gridEnd + 36, { font: footF, size: 18, color: sub, lineHeight: 28, width: W - 2 * M });
        },
      };
    },

    month(m, data, st, mNum) {
      const W = 1080;
      const PH = PAGE_H[st.pageRatio] === undefined ? 1350 : PAGE_H[st.pageRatio];
      const k = SIZE[st.size] || 1;
      const ink = this.ink, sub = this.sub;
      const fam = this.fam(st);
      const mo = data.months[mNum - 1] || {};
      const X = 80, cw = W - 2 * X;
      const lh = st.bodyFont === 'serif' ? 1.9 : 1.85;
      const bS = 27 * k, bLH = bS * lh, bF = fnt(400, bS, fam);
      const tS = 50, tF = fnt(700, tS, fam);
      const tl = T.layout(m, mo.title || '', { font: tF, size: tS, width: cw, lineHeight: tS * 1.4 });
      const bl = T.layout(m, mo.body || '', { font: bF, size: bS, width: cw, lineHeight: bLH });
      const qS = 25, qF = fnt(500, qS, fam);
      const ql = T.layout(m, mo.quote || '', { font: qF, size: qS, width: cw - 36, lineHeight: qS * 1.75 });
      const tailH = ql.lines.length ? 60 + ql.height : 0;
      const plane = PH ? Math.round(PH * 0.4) : 540;
      const top1 = plane + 72 + (tl.lines.length ? tl.height + 36 : 0);
      const stripH = 132;
      const topN = stripH + 72;
      const bottom = 140;
      const pages = paginate(bl.lines.length, bLH, PH, top1, topN, bottom, tailH, bl.lines);
      const label = monthLabel(mNum, st.monthStyle);
      const sw = this.swatch(st, mNum);
      const self = this;

      return pages.map((pg, pi) => {
        const first = pi === 0;
        const bodyTop = first ? top1 : topN;
        const bodyH = (pg.end - pg.start) * bLH;
        const H = PH || Math.ceil(bodyTop + bodyH + (pg.tail ? tailH : 0) + bottom);
        return {
          w: W, h: H,
          draw(ctx) {
            fillBg(ctx, W, H, self.ground);
            const ph = first ? plane : stripH;
            rect(ctx, 0, 0, W, ph, sw);
            // 上の行
            let hx = X;
            if (data.year) {
              const yf = fnt(400, 32, F.instr, true);
              T.drawText(ctx, data.year, X, 92, yf, ink, 0.4);
              hx += T.textWidth(ctx, yf, data.year, 0.4) + 18;
            }
            if (data.title) {
              const hf = fnt(500, 20, fam);
              const nameW = data.name ? T.textWidth(ctx, fnt(500, 19, fam), data.name) + 32 : 0;
              const hl = T.layout(ctx, data.title, { font: hf, size: 20, width: W - X - hx - nameW, lineHeight: 30, maxLines: 1 });
              T.draw(ctx, hl, hx, 68, { font: hf, size: 20, color: ink, lineHeight: 30, width: W - X - hx - nameW });
            }
            if (data.name) T.drawText(ctx, data.name, W - X, 90, fnt(500, 19, fam), sub, 0, 'right');
            if (first) {
              T.drawText(ctx, pad(mNum), X - 14, plane - 46, fnt(400, 330, F.instr), ink, -4);
              if (label) T.drawText(ctx, label, W - X, plane - 56, st.monthStyle === 'en' ? fnt(400, 52, F.instr, true) : fnt(500, 38, fam), ink, 0.5, 'right');
              if (tl.lines.length) T.draw(ctx, tl, X, plane + 72, { font: tF, size: tS, color: ink, lineHeight: tS * 1.4, width: cw });
            } else {
              T.drawText(ctx, pad(mNum), W - X, 92, fnt(400, 40, F.instr), ink, 0, 'right');
              T.drawText(ctx, '（続き）', X, stripH + 48, fnt(400, 18, fam), sub);
            }
            T.draw(ctx, sliceLay(bl, pg.start, pg.end), X, bodyTop, { font: bF, size: bS, color: rgba(ink, 0.9), lineHeight: bLH, width: cw, justify: true });
            if (pg.tail && ql.lines.length) {
              const qy = bodyTop + bodyH + (bodyH ? 40 : 0);
              rect(ctx, X, qy + 6, 14, 14, sw);
              T.draw(ctx, ql, X + 36, qy, { font: qF, size: qS, color: ink, lineHeight: qS * 1.75, width: cw - 36 });
            }
            const fy = H - 68;
            if (data.footer) {
              const ff = fnt(400, 18, fam);
              const fl = T.layout(ctx, data.footer, { font: ff, size: 18, width: cw - 140, lineHeight: 26, maxLines: 1 });
              T.draw(ctx, fl, X, fy - 20, { font: ff, size: 18, color: sub, lineHeight: 26, width: cw - 140 });
            }
            if (pages.length > 1) T.drawText(ctx, `${pi + 1} / ${pages.length}`, W - X, fy, fnt(400, 26, F.instr, true), sub, 0.4, 'right');
          },
        };
      });
    },
  };

  const LIST = [A, B, C];
  global.Themes = {
    list: LIST,
    get(id) { return LIST.find((t) => t.id === id) || A; },
    add(t) { LIST.push(t); },
    ACCENTS, EN, WA, allText, monthOrder, monthLabel, isEmpty, contrast, accentBase,
    h: { T, F, fnt, pad, mix, rgba, contrast, ensureContrast, accentBase, SIZE, LAYOUT, EXCERPT, PAGE_H, monthOrder, monthLabel, entries, paginate, sliceLay, fillBg, rect, layer, bigYearOk, EN, WA },
  };
})(window);
