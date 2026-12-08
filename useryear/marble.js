/* 大理石の模様を Canvas で作る（画像ファイルなし・毎回同じ石目） */
(function (global) {
  'use strict';

  function hash(ix, iy, seed) {
    let h = Math.imul(ix, 374761393) ^ Math.imul(iy, 668265263) ^ Math.imul(seed, 1442695041);
    h = Math.imul(h ^ (h >>> 13), 1274126177);
    h ^= h >>> 16;
    return (h >>> 0) / 4294967295;
  }
  function noise(x, y, seed) {
    const ix = Math.floor(x), iy = Math.floor(y);
    const fx = x - ix, fy = y - iy;
    const ux = fx * fx * (3 - 2 * fx), uy = fy * fy * (3 - 2 * fy);
    const a = hash(ix, iy, seed), b = hash(ix + 1, iy, seed), c = hash(ix, iy + 1, seed), d = hash(ix + 1, iy + 1, seed);
    return a + (b - a) * ux + (c - a) * uy + (a - b - c + d) * ux * uy;
  }
  function fbm(x, y, seed, oct) {
    let v = 0, amp = 0.5, f = 1, norm = 0;
    for (let i = 0; i < oct; i++) {
      v += amp * noise(x * f, y * f, seed + i * 31);
      norm += amp;
      f *= 2.02;
      amp *= 0.5;
    }
    return v / norm;
  }
  function hex(h) {
    h = h.replace('#', '');
    const n = parseInt(h, 16);
    return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
  }

  // 石の種類: 地・雲のゆらぎ・太い筋・細い筋・筋の強さ
  const STONES = {
    black: { name: '黒', base: '#141416', cloud: 5, vein: '#9C9890', fine: '#4A4945', vs: 0.62, fs: 0.4, seed: 23 },
    white: { name: '白', base: '#EFEDE8', cloud: 6, vein: '#9A968F', fine: '#BDB5A6', vs: 0.6, fs: 0.38, seed: 11 },
    green: { name: '深緑', base: '#14261F', cloud: 6, vein: '#7FA393', fine: '#3D5A4E', vs: 0.6, fs: 0.4, seed: 37 },
  };

  const RES = 0.5;          // 設計の 1px あたりの模様の画素
  const CHUNK = 400;        // 高さを伸ばすときの刻み（模様の画素）
  const cache = new Map();

  function fill(img, tw, y0, y1, st) {
    const base = hex(st.base), vein = hex(st.vein), fine = hex(st.fine);
    const data = img.data;
    const ca = Math.cos(0.58), sa = Math.sin(0.58);
    const cb = Math.cos(-0.35), sb = Math.sin(-0.35);
    for (let py = y0; py < y1; py++) {
      const Y = py / RES;
      for (let px = 0; px < tw; px++) {
        const X = px / RES;
        // 太い筋（斜めに流れ、ゆがむ）
        const turb = fbm(X / 620, Y / 620, st.seed, 4) + fbm(X / 160, Y / 160, st.seed + 3, 2) * 0.12;
        const u = (X * ca + Y * sa) / 520;
        const m = Math.sin(u * Math.PI + turb * 5.2);
        const k = 1 - Math.abs(m);
        const mask = Math.min(1, Math.max(0, (fbm(X / 700 + 7, Y / 700 + 3, st.seed + 5, 3) - 0.3) * 2.6));
        const v1 = (Math.pow(k, 22) * 0.8 + Math.pow(k, 5) * 0.2) * mask * st.vs;
        // 細い筋
        const turb2 = fbm(X / 300 + 11, Y / 300 + 5, st.seed + 9, 3);
        const u2 = (X * cb + Y * sb) / 240;
        const m2 = Math.sin(u2 * Math.PI + turb2 * 6);
        const mask2 = Math.min(1, Math.max(0, (fbm(X / 420 + 2, Y / 420 + 8, st.seed + 13, 3) - 0.45) * 3));
        const v2 = Math.pow(1 - Math.abs(m2), 40) * mask2 * st.fs;
        // 雲のゆらぎ
        const cl = (fbm(X / 600, Y / 600, st.seed + 21, 4) - 0.5) * 2 * st.cloud;
        const i = ((py - y0) * tw + px) * 4;
        for (let c = 0; c < 3; c++) {
          let val = base[c] + cl;
          val += (fine[c] - val) * v2;
          val += (vein[c] - val) * v1;
          data[i + c] = val;
        }
        data[i + 3] = 255;
      }
    }
  }

  function texture(stoneId, w, h) {
    const st = STONES[stoneId] || STONES.white;
    const tw = Math.ceil(w * RES);
    const need = Math.ceil(h * RES);
    const key = stoneId + ':' + tw;
    let ent = cache.get(key);
    if (!ent || ent.h < need) {
      const nh = Math.ceil(need / CHUNK) * CHUNK;
      const cv = document.createElement('canvas');
      cv.width = tw;
      cv.height = nh;
      const cx = cv.getContext('2d');
      let from = 0;
      if (ent) { cx.drawImage(ent.canvas, 0, 0); from = ent.h; }
      const img = cx.createImageData(tw, nh - from);
      fill(img, tw, from, nh, st);
      cx.putImageData(img, 0, from);
      ent = { canvas: cv, h: nh };
      cache.set(key, ent);
    }
    return ent.canvas;
  }

  /** 設計の座標で (0,0)-(w,h) に石を描く */
  function paint(ctx, stoneId, w, h) {
    const tex = texture(stoneId, w, h);
    const sh = Math.ceil(h * RES);
    ctx.save();
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(tex, 0, 0, tex.width, sh, 0, 0, w, h);
    ctx.restore();
  }

  global.Marble = { paint, STONES };
})(window);
