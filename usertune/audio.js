/* usertune の音(TuneAudio): 曲の読み込み・解析・再生と、時刻ごとの音の値(描き方が読む s)。
   解析は曲全体で 1 回(analyse)。描き方は表から読むので、止めていても再生中でも書き出しでも、同じ時刻なら同じ絵になる。
   使う範囲(range = [始め, 終わり] 秒)で切って使う: 波形と時間は範囲の中だけを 0 から、音への反応は曲の中の時刻の表から。
   値と作り方は見本 12(.tmp/song-mock/engine.js)のまま。曲は外へ送らず、保存もしない */
(() => {
  'use strict';
  const FPS = 30;
  const MAX_SONG = 15 * 60;   // 入れる曲は 15 分まで(メモリの userkit-song-video)

  /** ファイル → AudioBuffer。読めない形式・長すぎる曲は例外(画面に出す文) */
  async function decode(file) {
    let buf;
    const ctx = new (window.AudioContext || window.webkitAudioContext)();
    try { buf = await ctx.decodeAudioData(await file.arrayBuffer()); }
    catch (e) { throw new Error('この形式の音は読み込めませんでした。MP3・M4A・WAV をお試しください'); }
    finally { ctx.close(); }
    if (buf.duration > MAX_SONG + 0.5) throw new Error('15 分までの曲を選んでください');
    if (buf.duration < 1) throw new Error('短すぎる音です。1 秒より長い曲を選んでください');
    return buf;
  }

  /* ---- 解析 1: 30 コマ/秒の音量(env。曲全体の一番大きな所で 0〜1) ---- */
  function envelope(buf) {
    const d0 = buf.getChannelData(0), d1 = buf.numberOfChannels > 1 ? buf.getChannelData(1) : d0, n = d0.length;
    const F = Math.ceil(buf.duration * FPS), env = new Float32Array(F), step = buf.sampleRate / FPS;
    for (let f = 0; f < F; f++) {
      let s = 0, c = 0; const a = Math.floor(f * step), b = Math.min(n, Math.floor((f + 1) * step));
      for (let i = a; i < b; i += 4) { const v = (d0[i] + d1[i]) / 2; s += v * v; c++; }
      env[f] = Math.sqrt(s / Math.max(1, c));
    }
    let me = 0; for (let f = 0; f < F; f++) if (env[f] > me) me = env[f];
    me = me || 1; for (let f = 0; f < F; f++) env[f] /= me;
    return env;
  }
  /** 範囲 [a, b] 秒の波形(P 本。範囲の中の一番大きな所で割り、0.55 乗で低い所を持ち上げる) */
  function peaksOf(buf, a, b, P = 400) {
    const d0 = buf.getChannelData(0), d1 = buf.numberOfChannels > 1 ? buf.getChannelData(1) : d0, sr = buf.sampleRate;
    const i0 = Math.max(0, Math.floor(a * sr)), i1 = Math.min(d0.length, Math.ceil(b * sr)), n = Math.max(1, i1 - i0), out = new Float32Array(P);
    for (let p = 0; p < P; p++) {
      let m = 0; const x = i0 + Math.floor(p * n / P), y = i0 + Math.floor((p + 1) * n / P);
      for (let i = x; i < y; i += 16) { const v = Math.abs(d0[i] + d1[i]) / 2; if (v > m) m = v; }
      out[p] = m;
    }
    let mx = 0; for (let p = 0; p < P; p++) if (out[p] > mx) mx = out[p];
    mx = mx || 1; for (let p = 0; p < P; p++) out[p] = Math.pow(out[p] / mx, 0.55);
    return out;
  }

  /* ---- 解析 2: コマごとの表(見本 11)。30 コマ/秒ごとに、32 本の帯域の強さ(低い方から・0〜1)・低音・拍の立ち上がり(全体と低音)・拍のあとの減衰(pulse) ---- */
  function fftMag(re, im, N, out) {   // 実数の入力を複素の FFT(基数 2)で。out = 振幅(0〜N/2)
    for (let i = 1, j = 0; i < N; i++) { let b = N >> 1; for (; j & b; b >>= 1) j ^= b; j ^= b; if (i < j) { let t = re[i]; re[i] = re[j]; re[j] = t; t = im[i]; im[i] = im[j]; im[j] = t; } }
    for (let len = 2; len <= N; len <<= 1) {
      const ang = -2 * Math.PI / len, wr = Math.cos(ang), wi = Math.sin(ang), h = len >> 1;
      for (let i = 0; i < N; i += len) {
        let cr = 1, ci = 0;
        for (let k = 0; k < h; k++) {
          const a = i + k, b = a + h, tr = re[b] * cr - im[b] * ci, ti = re[b] * ci + im[b] * cr;
          re[b] = re[a] - tr; im[b] = im[a] - ti; re[a] += tr; im[a] += ti;
          const nr = cr * wr - ci * wi; ci = cr * wi + ci * wr; cr = nr;
        }
      }
    }
    for (let k = 0; k <= N / 2; k++) out[k] = Math.hypot(re[k], im[k]);
  }
  const pct = (arr, q) => { const a = Float32Array.from(arr).sort(); return a[Math.min(a.length - 1, Math.floor(q * a.length))]; };
  async function frames(buf, onProgress, isCancelled) {
    const sr = buf.sampleRate, d0 = buf.getChannelData(0), d1 = buf.numberOfChannels > 1 ? buf.getChannelData(1) : d0, n = d0.length;
    const N = 2048, F = Math.ceil(buf.duration * FPS), NB = 32, hop = sr / FPS;
    const win = new Float32Array(N); for (let i = 0; i < N; i++) win[i] = 0.5 - 0.5 * Math.cos(2 * Math.PI * i / (N - 1));
    const lo = 40, hi = Math.min(16000, sr / 2);
    const edge = Array.from({ length: NB + 1 }, (_, i) => Math.max(1, Math.round(lo * Math.pow(hi / lo, i / NB) * N / sr)));
    for (let i = 1; i <= NB; i++) if (edge[i] <= edge[i - 1]) edge[i] = edge[i - 1] + 1;
    const kBass = Math.round(160 * N / sr), kLow = Math.round(200 * N / sr);
    const raw = new Float32Array(F * NB), bassDb = new Float32Array(F), flux = new Float32Array(F), fluxLo = new Float32Array(F), loud = new Float32Array(F);
    const re = new Float32Array(N), im = new Float32Array(N), mag = new Float32Array(N / 2 + 1), prev = new Float32Array(N / 2 + 1);
    for (let f = 0; f < F; f++) {
      const c = Math.floor((f + 0.5) * hop) - N / 2;
      let sq = 0; for (let i = 0; i < N; i++) { const j = c + i, v = j >= 0 && j < n ? (d0[j] + d1[j]) * 0.5 : 0; sq += v * v; re[i] = v * win[i]; im[i] = 0; }
      loud[f] = 10 * Math.log10(sq / N + 1e-10);
      fftMag(re, im, N, mag);
      for (let b = 0; b < NB; b++) { let e = 0; for (let k = edge[b]; k < edge[b + 1]; k++) e += mag[k] * mag[k]; raw[f * NB + b] = 10 * Math.log10(e / (edge[b + 1] - edge[b]) + 1e-10); }
      let eb = 0; for (let k = 1; k <= kBass; k++) eb += mag[k] * mag[k]; bassDb[f] = 10 * Math.log10(eb / kBass + 1e-10);
      let fl = 0, fll = 0;
      for (let k = 1; k <= N / 2; k++) { const v = Math.log(1 + 100 * mag[k]), dv = v - prev[k]; if (dv > 0) { fl += dv; if (k <= kLow) fll += dv; } prev[k] = v; }
      flux[f] = f ? fl : 0; fluxLo[f] = f ? fll : 0;
      if (f % 240 === 239) {
        if (onProgress) onProgress(f / F * 0.9);
        await new Promise((r) => setTimeout(r));
        if (isCancelled && isCancelled()) throw new Error('cancelled');
      }
    }
    // 帯域ごとに、曲の中の静かな所(2 割)〜大きな所(98%)を 0〜1 に。上がるのは速く、下がるのはゆっくり
    const bands = new Float32Array(F * NB);
    for (let b = 0; b < NB; b++) {
      const col = new Float32Array(F); for (let f = 0; f < F; f++) col[f] = raw[f * NB + b];
      const p0 = pct(col, 0.2), p1 = pct(col, 0.98), sp = Math.max(6, p1 - p0); let y = 0;
      for (let f = 0; f < F; f++) { const v = Math.min(1, Math.max(0, (col[f] - p0) / sp)); y += (v - y) * (v > y ? 0.65 : 0.18); bands[f * NB + b] = y; }
    }
    const b0 = pct(bassDb, 0.2), b1 = pct(bassDb, 0.98), bass = new Float32Array(F);
    { let y = 0; for (let f = 0; f < F; f++) { const v = Math.min(1, Math.max(0, (bassDb[f] - b0) / Math.max(6, b1 - b0))); y += (v - y) * (v > y ? 0.7 : 0.2); bass[f] = y; } }
    // 拍の立ち上がり: 前後 8 コマの中央値を引き、前 3 秒〜後 1 秒の一番大きな所で割って 0〜1 に(静かな所の拍も拾う。
    // ただし曲全体の 98% の 2 割より小さい揺れは拍にしない)。前後 2 コマで一番高い所だけを拍とする
    const peaks = (src) => {
      const on = new Float32Array(F), med = new Float32Array(F), w = [];
      for (let f = 0; f < F; f++) { w.length = 0; for (let j = Math.max(0, f - 8); j <= Math.min(F - 1, f + 8); j++) w.push(src[j]); w.sort((a, b) => a - b); med[f] = Math.max(0, src[f] - w[w.length >> 1]); }
      const floor = Math.max(1e-6, pct(med, 0.98) * 0.2), top = new Float32Array(F);
      for (let f = 0; f < F; f++) { let m = floor; for (let j = Math.max(0, f - 90); j <= Math.min(F - 1, f + 30); j++) if (med[j] > m) m = med[j]; top[f] = m; }
      for (let f = 0; f < F; f++) {
        const v = Math.min(1, med[f] / top[f]); let ok = v > 0.3 && med[f] > floor * 0.5;
        for (let j = Math.max(0, f - 2); ok && j <= Math.min(F - 1, f + 2); j++) if (j !== f && med[j] > med[f]) ok = false;
        on[f] = ok ? v : 0;
      }
      return on;
    };
    const onset = peaks(flux), kick = peaks(fluxLo);
    const decay = (src, sec) => { const k = Math.exp(-1 / (sec * FPS)), out = new Float32Array(F); let y = 0; for (let f = 0; f < F; f++) { y = Math.max(y * k, src[f]); out[f] = y; } return out; };
    const found = findChorus(F, NB, loud, bands, onset, kick);
    if (onProgress) onProgress(1);
    const fr = { fps: FPS, F, NB, bands, bass, onset, kick, pulse: decay(onset, 0.28), kickPulse: decay(kick, 0.22), auto: found.sections, why: found.why, score: found.score };
    Object.assign(fr, lights(F, found.sections));
    return fr;
  }
  /* サビ(Fable の方式): 点数 = 大きさ(生の dB を曲の 10〜95% で 0〜1)3.5 割＋帯域の埋まり 2.5 割＋高域 2.5 割＋拍の混み 1.5 割を 4 秒で均した物。
     中央値 + (90% − 中央値) × 0.5(静かな曲は 0.35)を越えた所をサビの候補にし、4 秒より短い切れ目はつなぎ、8 秒より短い所は捨てる。
     1 つは 45 秒まで・合わせて曲の 35% まで・頭の 10 秒は除く。入りは越えた所の ±2 秒で点数が一番上がるコマを探し、その ±0.5 秒の一番強い拍にそろえる。
     サビとそれ以外の大きさの差(生の dB)が 2dB 以上ならそのまま、1〜2dB なら一番高い 1 つだけを 7 割の強さで、1dB 未満はサビなし。
     返り値 sections = [[始め, 終わり, 強さ](コマ)]、why = サビなしの理由('short' | 'flat')、score = 4 秒で均した点数(コマごと。範囲で 6 割に絞るときに使う。短い曲は null) */
  function findChorus(F, NB, loud, bands, onset, kick) {
    let s4 = null;
    const none = (why) => ({ sections: [], why, score: s4 });
    if (F < FPS * 20) return none('short');
    const avg = (a, half) => { const p = new Float64Array(F + 1), o = new Float32Array(F); for (let f = 0; f < F; f++) p[f + 1] = p[f] + a[f]; for (let f = 0; f < F; f++) { const x = Math.max(0, f - half), y = Math.min(F, f + half + 1); o[f] = (p[y] - p[x]) / (y - x); } return o; };
    const cl = (v) => Math.min(1, Math.max(0, v)), mean = (a, x, y) => { let m = 0; for (let f = x; f < y; f++) m += a[f]; return m / Math.max(1, y - x); };
    const full = new Float32Array(F), hi = new Float32Array(F), hit = new Float32Array(F);
    for (let f = 0; f < F; f++) { let m = 0, h = 0; for (let b = 0; b < NB; b++) { const v = bands[f * NB + b]; m += v; if (b >= 20) h += v; } full[f] = m / NB; hi[f] = h / (NB - 20); hit[f] = onset[f] > 0 ? 1 : 0; }
    const dn = avg(hit, FPS * 2), d95 = Math.max(1e-6, pct(dn, 0.95));
    const l10 = pct(loud, 0.1), l90 = pct(loud, 0.9), lsp = Math.max(1, pct(loud, 0.95) - l10), sc = new Float32Array(F);
    for (let f = 0; f < F; f++) sc[f] = 0.35 * cl((loud[f] - l10) / lsp) + 0.25 * full[f] + 0.25 * hi[f] + 0.15 * cl(dn[f] / d95);
    s4 = avg(sc, FPS * 2); const med = pct(s4, 0.5), th = med + (l90 - l10 < 6 ? 0.35 : 0.5) * (pct(s4, 0.9) - med);
    let secs = [], a = -1;
    for (let f = FPS * 10; f <= F; f++) { const on = f < F && s4[f] > th; if (on && a < 0) a = f; if (!on && a >= 0) { secs.push([a, f]); a = -1; } }
    for (let i = secs.length - 1; i > 0; i--) if (secs[i][0] - secs[i - 1][1] < FPS * 4) { secs[i - 1][1] = secs[i][1]; secs.splice(i, 1); }
    secs = secs.filter(([x, y]) => y - x >= FPS * 8);
    const best = ([x, y], len) => { if (y - x <= len) return [x, y]; let b = x, bm = -1; for (let s = x; s + len <= y; s += FPS >> 1) { const m = mean(s4, s, s + len); if (m > bm) { bm = m; b = s; } } return [b, b + len]; };
    secs = secs.map((q) => best(q, FPS * 45));
    const total = () => secs.reduce((s, [x, y]) => s + y - x, 0), cap = Math.floor(F * 0.35);
    while (secs.length > 1 && total() > cap) { let k = 0; secs.forEach((q, i) => { if (mean(s4, ...q) < mean(s4, ...secs[k])) k = i; }); secs.splice(k, 1); }
    if (secs.length === 1) secs[0] = best(secs[0], cap);
    if (!secs.length) return none('flat');
    // はっきりしない曲: サビの中とそれ以外の大きさの差(生の dB)
    const lmed = pct(loud, 0.5); let inL = 0, cnt = 0; for (const [x, y] of secs) for (let f = x; f < y; f++) { inL += loud[f]; cnt++; }
    const diff = inL / cnt - lmed; let k = 1;
    if (diff < 1) return none('flat');
    if (diff < 2) { let b = secs[0]; for (const q of secs) if (mean(s4, ...q) > mean(s4, ...b)) b = q; secs = [best(b, FPS * 30)]; k = 0.7; }
    // 入りと終わりの位置合わせ(見本で試して直した: 1 秒の平均の差は拍のたびに跳ねて 1 拍ずれたので、前後 2 秒の差にした)。
    // 入り = しきい値を越えた所の ±2 秒の拍(強さ 0.3 以上)のうち、後ろ 2 秒と前 2 秒の点数の差が一番大きい拍。拍が無ければ差だけで
    // 終わり = 割った所の ±2 秒で、前 2 秒と後ろ 2 秒の差が一番大きいコマ(4 秒の平均は端で早めに割るため)
    const ps = new Float64Array(F + 1); for (let f = 0; f < F; f++) ps[f + 1] = ps[f] + sc[f];
    const win = (x, y) => { x = Math.max(0, x); y = Math.min(F, y); return (ps[y] - ps[x]) / Math.max(1, y - x); };
    const W2 = FPS * 2, strong = (f) => Math.max(onset[f] || 0, kick[f] || 0);
    for (const q of secs) {
      let bs = q[0], bd = -1e9;
      for (let pass = 0; pass < 2 && bd === -1e9; pass++)
        for (let f = Math.max(1, q[0] - W2); f <= Math.min(F - 2, q[0] + W2); f++) {
          if (!pass && strong(f) < 0.3) continue;
          const d = win(f, f + W2) - win(f - W2, f); if (d > bd) { bd = d; bs = f; }
        }
      let be = q[1], bx = -1e9;
      for (let f = Math.max(bs + FPS * 4, q[1] - W2); f <= Math.min(F, q[1] + W2); f++) { const d = win(f - W2, f) - win(f, f + W2); if (d > bx) { bx = d; be = f; } }
      q[0] = bs; q[1] = be;
    }
    return { sections: secs.map(([x, y]) => [x, y, k]), why: '', score: s4 };
  }
  /* 点き方(見本 12 の 3 回目、Fable): 点く 0.4 秒前から全面を少し暗くする溜め(pre)。拍の 2 コマ前から 2 コマで点き(chorus)、
     同時にアイリスが開くように輪が 5 コマで広がる(iris)。点いた所の 2 コマだけ光が 1.5 倍(flash)。抜けは 1 秒を 2 コマごとの段で。曲の終わりまで続くなら抜けなし。
     sections はコマの [始め, 終わり, 強さ, o]。o.noIntro = 溜め・アイリス・光の 1.5 倍を作らず始めから点ける(範囲の頭がサビの途中のとき)、
     o.endless = 抜けを作らない(サビが範囲の終わりまで続くとき)。o が無ければ見本 12 と同じ */
  function lights(F, sections) {
    const chorus = new Float32Array(F), flash = new Float32Array(F), pre = new Float32Array(F), iris = new Float32Array(F).fill(1);
    const io = (u) => u * u * (3 - 2 * u), eo = (u) => 1 - (1 - u) * (1 - u), OUT = FPS;
    for (const [x, y, k, o] of sections) {
      const endless = !!(o && o.endless) || y >= F - FPS, cold = !!(o && o.noIntro);
      for (let f = Math.max(0, cold ? x : x - 14); f < (endless ? F : Math.min(F, y + OUT)); f++) {
        if (!cold && f < x + 2) pre[f] = Math.max(pre[f], k * Math.min(1, (f - x + 15) / 4));
        if (f < x - 2) continue;
        let v = f < x ? io((f - x + 3) / 3) : 1;
        if (!endless && f >= y) v *= 1 - io(Math.floor((f - y) / 2) * 2 / OUT);
        chorus[f] = Math.max(chorus[f], v * k);
        if (cold) continue;
        if (f < x + 3) iris[f] = Math.min(iris[f], eo((f - x + 2) / 5));
        if (f === x || f === x + 1) flash[f] = 1;
      }
    }
    return { chorus, flash, pre, iris, sections: sections.map(([x, y, k]) => [x / FPS, y / FPS, k]) };
  }

  /* ---- 使う範囲のサビ(段 2) ----
     hand = 手で直したサビ([{ a, b, k, on, auto }]。秒・曲の中の時刻・重ならない・始めの順。null なら自動で見つけた fr.auto)。
     自動のときは、範囲に掛かるサビが範囲の 6 割を超えたら、点数(fr.score)の低い帯から外し、1 つになってもまだ長ければ点数の高い所に絞る。
     外した帯は on = false で返す(画面では点線で残し、押すと戻せる)。手で直したサビは絞らない(利用者が決めた物)。
     範囲の頭がサビの途中なら入りを作らず(noIntro)、サビが範囲の終わりまで続くなら抜けを作らない(endless)。
     返り値 { bands: 範囲に掛かる帯 [{ a, b(範囲で切った秒), k, on, auto, ref(元の並びの番号) }], lit: lights に渡す物, narrowed: 絞ったか } */
  function chorusIn(A, range, hand) {
    const fr = A.fr, [ra, rb] = range, aF = Math.round(ra * FPS), bF = Math.round(rb * FPS);
    const src = hand ? hand.map((b, i) => ({ x: Math.round(b.a * FPS), y: Math.round(b.b * FPS), k: b.k || 1, on: b.on !== false, auto: !!b.auto, ref: i }))
      : fr.auto.map(([x, y, k], i) => ({ x, y, k, on: true, auto: true, ref: i }));
    const inR = src.filter((b) => b.y > aF && b.x < bF).map((b) => Object.assign(b, { cx: Math.max(b.x, aF), cy: Math.min(b.y, bF) }));
    let narrowed = false;
    if (!hand && fr.score && inR.length) {
      const sc = fr.score, ps = new Float64Array(sc.length + 1);
      for (let f = 0; f < sc.length; f++) ps[f + 1] = ps[f] + sc[f];
      const mean = (x, y) => (ps[Math.min(sc.length, y)] - ps[x]) / Math.max(1, y - x);
      const cap = Math.floor((bF - aF) * 0.6), on = inR.slice(), total = () => on.reduce((s, b) => s + b.cy - b.cx, 0);
      while (on.length > 1 && total() > cap) {
        let k = 0; on.forEach((b, i) => { if (mean(b.cx, b.cy) < mean(on[k].cx, on[k].cy)) k = i; });
        on[k].on = false; on.splice(k, 1); narrowed = true;
      }
      if (on.length === 1 && on[0].cy - on[0].cx > cap) {
        const b = on[0]; let best = b.cx, bm = -1;
        for (let s = b.cx; s + cap <= b.cy; s += FPS >> 1) { const m = mean(s, s + cap); if (m > bm) { bm = m; best = s; } }
        // 絞った頭は拍に合わせる(±0.5 秒の一番強い拍。自動のサビの入りと同じく、光が拍で点くように)。範囲の頭のままなら動かさない
        if (best > b.cx) {
          let bf = best, bv = 0.3;
          for (let f = Math.max(b.cx, best - 15); f <= Math.min(b.cy - cap, best + 15); f++) { const v = Math.max(fr.onset[f] || 0, fr.kick[f] || 0); if (v > bv) { bv = v; bf = f; } }
          best = bf;
        }
        b.cx = best; b.cy = best + cap; narrowed = true;
      }
    }
    const lit = [];
    for (const b of inR) {
      if (!b.on) continue;
      const o = {}, cold = b.x < aF && b.cx <= aF;
      if (cold) o.noIntro = true;
      if (rb < A.dur - 0.05 && b.cy >= bF - FPS) o.endless = true;
      // 範囲で切っただけの端は元の値のまま渡す(範囲が曲全体なら見本 12 と同じ表になる)。絞って縮めた端だけ変える
      lit.push([cold ? aF : b.cx, b.cy < Math.min(b.y, bF) ? b.cy : b.y, b.k, o]);
    }
    return { bands: inR.map((b) => ({ a: b.cx / FPS, b: b.cy / FPS, k: b.k, on: b.on, auto: b.auto, ref: b.ref })), lit, narrowed };
  }

  /* ---- フェード(音だけ。絵は最初から最後まで全部見せる)。なめらかな S 字(余弦)で上げ下げする。書き出しでも同じ形を使う ---- */
  const ramp = (u) => (1 - Math.cos(Math.PI * Math.min(1, Math.max(0, u)))) / 2;
  /** 範囲の中の時刻 t の音量(0〜1)。len = 範囲の長さ、fade = { a: 始めの秒, b: 終わりの秒 } */
  function gainAt(t, len, fade) {
    const a = (fade && fade.a) || 0, b = (fade && fade.b) || 0;
    let g = 1;
    if (a > 0 && t < a) g *= ramp(t / a);
    if (b > 0 && t > len - b) g *= ramp((len - t) / b);
    return g;
  }

  /** 曲を解析する。返り値 A = { buf, name, dur, env, fr, id }。onProgress(0〜1) */
  let seq = 0;
  async function analyse(buf, name, onProgress, isCancelled) {
    const env = envelope(buf);
    const fr = await frames(buf, onProgress, isCancelled);
    return { buf, name, dur: buf.duration, env, fr, id: 'song' + (++seq), peaks: new Map() };
  }
  /** 範囲 [a, b] の波形(作り置き) */
  function rangePeaks(A, a, b) {
    const k = a.toFixed(2) + ':' + b.toFixed(2);
    if (!A.peaks.has(k)) { if (A.peaks.size > 8) A.peaks.delete(A.peaks.keys().next().value); A.peaks.set(k, peaksOf(A.buf, a, b)); }
    return A.peaks.get(k);
  }

  /* 時刻 t(範囲の始めから)の音。曲が無ければ、波形も反応も無い止まった形(空の枠の画面) */
  const NOB = new Float32Array(32);
  const EMPTY = { level: 0, bands: NOB, bass: 0, pulse: 0, kick: 0, onset: 0, chorus: 0, flash: 0, pre: 0, iris: 1 };
  /**
   * 描き方が読む s。A = 解析(無ければ null)、range = [a, b] 秒、t = 範囲の中の時刻、playing = 再生中か(印の形)。
   * t・dur・p は範囲の中、fa = 曲の中のコマ、env = 範囲の音量(盤の溝)、envAll = 曲全体の音量(2 秒の平均)
   */
  function sample(A, range, t, playing) {
    if (!A) return Object.assign({ t: 0, dur: 0, p: 0, peaks: null, playing: false, fr: null, env: null, envAll: null, envKey: 'none', fa: 0, hasChorus: false }, EMPTY);
    const [a, b] = range, dur = Math.max(0.01, b - a), tt = Math.max(0, Math.min(dur, t)), fr = A.fr;
    const f = Math.max(0, Math.min(fr.F - 1, Math.floor((a + tt) * FPS)));
    const ea = Math.floor(a * FPS), eb = Math.max(ea + 1, Math.ceil(b * FPS));
    return {
      t: tt, dur, p: tt / dur, peaks: rangePeaks(A, a, b), playing: !!playing,
      fr, fa: f, env: A.env.subarray(ea, Math.min(A.env.length, eb)), envAll: A.env, envKey: A.id + ':' + ea + ':' + eb,
      hasChorus: fr.sections.some(([x, y]) => y > a && x < b),
      level: A.env[Math.min(A.env.length - 1, f)], bands: fr.bands.subarray(f * fr.NB, f * fr.NB + fr.NB), bass: fr.bass[f], pulse: fr.pulse[f], kick: fr.kickPulse[f],
      onset: fr.onset[f], chorus: fr.chorus[f], flash: fr.flash[f], pre: fr.pre[f], iris: fr.iris[f]
    };
  }

  /* ---- 再生(範囲の中だけ。終わりまで来たら止まって頭へ戻る)。fade = { a, b }(秒。gainAt と同じ形で音量を上げ下げする) ---- */
  function player(onState) {
    const P = { buf: null, range: [0, 0], fade: null, ctx: null, src: null, t0: 0, off: 0, playing: false };
    /* 音量の動きを予約する。曲線どうしと、曲線の間に置く点が重なると例外になるので、始めの曲線の後ろに 2ms 空けて終わりの曲線を置く */
    function schedule(gn, t0, off, len) {
      const f = P.fade || {}, a = f.a || 0, b = f.b || 0;
      const curve = (x, y) => { const n = 48, arr = new Float32Array(n); for (let i = 0; i < n; i++) arr[i] = gainAt(x + (y - x) * i / (n - 1), len, f); return arr; };
      const inC = a > 0 && off < a, outS = Math.max(off, len - b, inC ? a + 0.002 : off), outC = b > 0 && len - outS > 0.002;
      try {
        if (inC) gn.gain.setValueCurveAtTime(curve(off, a), t0, a - off);
        if (outC && !inC && outS - off < 0.001) gn.gain.setValueCurveAtTime(curve(outS, len), t0, len - outS);
        else {
          if (!inC) gn.gain.setValueAtTime(gainAt(off, len, f), t0);
          if (outC) gn.gain.setValueCurveAtTime(curve(outS, len), t0 + (outS - off), len - outS);
        }
      } catch (e) { console.warn('usertune: フェードを掛けられませんでした', e); gn.gain.cancelScheduledValues(0); gn.gain.value = 1; }
    }
    const ac = () => { if (!P.ctx) P.ctx = new (window.AudioContext || window.webkitAudioContext)(); return P.ctx; };
    const now = () => (P.playing ? Math.min(P.range[1] - P.range[0], P.ctx.currentTime - P.t0) : P.off);
    function stop(keep) {
      if (P.src) { P.src.onended = null; try { P.src.stop(); } catch (e) { /* 止まっている */ } P.src = null; }
      if (P.playing && keep !== false) P.off = now();
      const was = P.playing; P.playing = false; if (was && onState) onState();
    }
    function play() {
      if (!P.buf || P.playing) return;
      const c = ac(); c.resume();
      const len = P.range[1] - P.range[0];
      if (P.off >= len - 0.05) P.off = 0;
      P.src = c.createBufferSource(); P.src.buffer = P.buf;
      const gn = c.createGain(); P.src.connect(gn); gn.connect(c.destination);
      P.src.onended = () => { if (P.playing) { P.playing = false; P.off = 0; P.src = null; if (onState) onState('end'); } };
      const t0 = c.currentTime;
      schedule(gn, t0, P.off, len);
      P.t0 = t0 - P.off; P.src.start(t0, P.range[0] + P.off, len - P.off); P.playing = true;
      if (onState) onState();
    }
    function seek(t) { const p = P.playing; stop(); P.off = Math.max(0, Math.min(P.range[1] - P.range[0] - 0.01, t)); if (p) play(); }
    function load(buf, range, fade) { stop(false); P.buf = buf; P.range = range ? range.slice() : [0, buf ? buf.duration : 0]; P.fade = fade || null; P.off = 0; if (onState) onState(); }
    /** 範囲を替える。再生中なら新しい頭から続ける */
    function setRange(range, fade) { const p = P.playing; stop(false); P.range = range.slice(); if (fade !== undefined) P.fade = fade; P.off = 0; if (p) play(); }
    /** フェードだけ替える。再生中なら今の位置から掛け直す */
    function setFade(fade) { P.fade = fade || null; if (P.playing) { stop(); play(); } }
    return { load, setRange, setFade, play, stop: () => stop(), seek, now, get playing() { return P.playing; }, get range() { return P.range; }, close: () => { stop(false); if (P.ctx) P.ctx.close(); P.ctx = null; } };
  }

  window.TuneAudio = { FPS, MAX_SONG, decode, analyse, lights, chorusIn, gainAt, sample, player, rangePeaks };
})();
