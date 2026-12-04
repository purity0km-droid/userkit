/* usertune の描き方(TuneDraw)。見本 12(.tmp/song-mock の layouts.js・kit3.js・concepts2.js)から、組み方 A・A1・A9・C・C1・C9 と、それが呼ぶ物だけを移した。
   draw(g, W, H, s, R, T, O): W×H は組み方の座標(16:9 = 1280×720・1:1 = 1080・9:16 = 1080×1920)。書き出しや画面の大きさは、g を拡大・縮小して合わせる。
   s = その時刻の音(TuneAudio.sample。t・dur・p は使う範囲の中の時刻、fr・env・fa は解析の表と曲の中のコマ)、
   R = 絵 { art: { img, fx, fy } | null, label: 同じ }、T = 色の型、O = 見た目の設定(usertune.js の optsOf)。
   値と作り方の理由は見本の注釈のまま。見本との違い: 曲の表を Song.S から読まず s から受け取る・盤の溝の揺らぎを種つきの乱数に(何度作っても同じ動画)・
   盤の層を描く倍率で作る(書き出しで溝がぼけない)・絵が無い所は地に近い色の面にする */
(() => {
  'use strict';
  const TAU = Math.PI * 2;
  const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
  const ease = (x) => { x = clamp(x, 0, 1); return x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2; };
  const rgba = (hex, a) => { const n = parseInt(hex.slice(1), 16); return `rgba(${n >> 16},${(n >> 8) & 255},${n & 255},${a})`; };
  const lum = (hex) => { const n = parseInt(hex.slice(1), 16); return (0.3 * (n >> 16) + 0.59 * ((n >> 8) & 255) + 0.11 * (n & 255)) / 255; };
  const hex = (r, g, b) => '#' + [r, g, b].map((v) => Math.round(clamp(v, 0, 255)).toString(16).padStart(2, '0')).join('');
  const mixh = (a, b, t) => { const A = parseInt(a.slice(1), 16), B = parseInt(b.slice(1), 16); return hex(...[16, 8, 0].map((k) => ((A >> k) & 255) * (1 - t) + ((B >> k) & 255) * t)); };
  const mixc = (a, b, t) => { const A = parseInt(a.slice(1), 16), B = parseInt(b.slice(1), 16), ch = (k) => Math.round(((A >> k) & 255) * (1 - t) + ((B >> k) & 255) * t); return `rgb(${ch(16)},${ch(8)},${ch(0)})`; };
  const onC = (c) => (lum(c) > 0.62 ? '#1c1d20' : '#ffffff');
  const rnd = (seed) => { let s = seed >>> 0; return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296); };
  const UI = '"Zen Kaku Gothic New"';   // 時間の数字と、英字の書体にない字(和字)
  const fmt = (t) => { t = Math.max(0, t); return `${Math.floor(t / 60)}:${String(Math.floor(t % 60)).padStart(2, '0')}`; };
  /** 描いている倍率(g の拡大)。盤の層をこの細かさで作る。4 分の 1 刻み */
  const zoomOf = (g) => Math.max(0.25, Math.min(3, Math.round((Math.abs(g.getTransform().a) || 1) * 4) / 4));

  function cover(g, img, x, y, w, h, zoom = 1, fx = 0.5, fy = 0.5) {
    const k = Math.max(w / img.width, h / img.height) * zoom, iw = img.width * k, ih = img.height * k;
    g.drawImage(img, x + (w - iw) * fx, y + (h - ih) * fy, iw, ih);
  }
  function rr(g, x, y, w, h, r) { g.beginPath(); g.moveTo(x + r, y); g.arcTo(x + w, y, x + w, y + h, r); g.arcTo(x + w, y + h, x, y + h, r); g.arcTo(x, y + h, x, y, r); g.arcTo(x, y, x + w, y, r); g.closePath(); }

  /* ---- 色の型(Fable の案) ---- */
  const THEMES = [
    { id: 'sumi', name: '白と墨', bg: '#f3f4f2', ink: '#1c1d20', disc: '#121214', c1: '#2f5d8a', c2: '#c8324b' },
    { id: 'yoru', name: '墨夜', bg: '#16181c', ink: '#e9e7e1', disc: '#0a0a0b', c1: '#d9b44a', c2: '#5aa9a3', dark: true },
    { id: 'seiji', name: '青磁', bg: '#dfe8e4', ink: '#20302c', disc: '#17201e', c1: '#1f6f5c', c2: '#d64f6a' },
    { id: 'tetsu', name: '鉄紺', bg: '#2b3440', ink: '#f1efe9', disc: '#101419', c1: '#f0c9cf', c2: '#8fb8de', dark: true }
  ];
  const INK_D = '#1c1d20', INK_L = '#efede7';
  const relLum = (h) => { const n = parseInt(h.slice(1), 16), f = (v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); }; return 0.2126 * f(n >> 16) + 0.7152 * f((n >> 8) & 255) + 0.0722 * f(n & 255); };
  const contrast = (a, b) => { const x = relLum(a), y = relLum(b); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); };
  /** 色の型に、選んだ色(O.colors = { bg, ink, c1, c2, waveMode, wave: { a, b } }。無い物は型のまま)を重ねる。
      暗い地かどうかは地の色から決め、字(自動)・薄い字・まだの所・粒の色を追わせる。名前と波形の色が地に近すぎるときは、表示だけ字の色へ 3 割寄せる */
  function themeOf(T, O) {
    const C = (O && O.colors) || {}, bg = C.bg || T.bg, lb = lum(bg), dark = lb < 0.45;
    const ink = C.ink || (C.bg ? (Math.abs(lum(INK_D) - lb) > Math.abs(lum(INK_L) - lb) ? INK_D : INK_L) : T.ink);
    // 地に近すぎるかは WCAG のコントラスト比で見る(1.8 未満。明るさの差だけだと、暗い地の上の鮮やかな色まで近いと出たため)
    const near = [], vis = (c, key) => { if (contrast(c, bg) < 1.8) { near.push(key); return mixh(c, ink, 0.3); } return c; };
    const c1 = vis(C.c1 || T.c1, 'c1'), c2 = vis(C.c2 || T.c2, 'c2');
    // 波形の色(C.waveMode): 無し = 名前と同じ・'label' = ラベルのふちの色(O.ring。決めていなければ名前と同じ)・'own' = 自分で選んだ C.wave
    const wm = C.waveMode, rg = wm === 'label' && O.ring ? O.ring : wm === 'own' && C.wave ? C.wave : null;
    const wa = rg ? vis(rg.a, 'wa') : c1, wb = rg ? vis(rg.b, 'wb') : c2;
    return Object.assign({}, T, { bg, dark, ink, c1, c2, wa, wb, near, disc: C.bg ? mixh(bg, '#000000', 0.85) : T.disc,
      sub: rgba(ink, 0.58), off: rgba(ink, dark ? 0.2 : 0.13), dust: dark ? 'rgba(255,255,255,A)' : rgba(ink, 'A') });
  }

  /* ---- 共通の動き ---- */
  const FPS = 30, W0 = TAU / 8;   // 盤の速さ: 1 周 8 秒
  function spin(t, T, O, t0 = 0) {   // 回り出す(1.2 秒)・惰性で止まる(2 秒、ラベルが正しい向きで止まる)
    const ru = O.intro ? 1.2 : 0, rd = O.outro ? 2.0 : 0, tt = t - t0, te = T - rd - t0;
    if (tt <= 0) return 0;
    const A = (x) => (ru && x < ru ? W0 * x * x / (2 * ru) : W0 * (x - ru / 2));
    if (!rd || tt <= te) return A(tt);
    const x = Math.min(tt, te + rd) - te, end = A(te) + W0 * rd / 2, fix = Math.ceil(end / TAU) * TAU - end;
    return A(te) + W0 * x - W0 * x * x / (2 * rd) + fix * ease(x / rd);
  }
  /* 始めの動き(O.intro): 'full' = 最初のコマから全部見せる(サムネイルに完成した絵が出る)・'art' = 絵と盤から始めて字と波形が順に出る・
     'build' = 地から組み上がる(最初のコマは地だけ)。どれも盤は止まった所から回り出し、光の粒は少しずつ出る */
  function mo(s, O) {
    const t = s.t, T = Math.max(1, s.dur), md = O.intro;
    const bt = (k) => ease((t - 0.1 - k * 0.16) / 0.7);
    const ap = (k) => (md === 'build' || (md === 'art' && k > 0) ? bt(k) : 1);
    const wv = md === 'build' || md === 'art' ? ease((t - 0.35) / 1.3) : 1;
    const din = md ? ease(t / 1.6) : 1, dout = O.outro ? 1 - ease((t - (T - 2)) / 2) : 1;
    return { ap, wv, dustK: din * dout, ang: (t0) => spin(t, T, O, t0) };
  }
  function txt(g, str, x, y, a, align = 'left') { if (a <= 0 || !str) return; g.save(); g.globalAlpha *= a; g.textAlign = align; g.fillText(str, x, y + (1 - a) * 10); g.restore(); }
  /* 絵の面(C のプリント)。img が無いときは地に近い色の面だけ */
  function art(g, img, x, y, w, h, a, zoom, fx = 0.5, fy = 0.5, frame = 0, T, shK = 1) {
    if (a <= 0) return; g.save(); g.globalAlpha *= a;
    if (frame) { g.save(); g.shadowColor = `rgba(0,0,0,${(0.2 * shK).toFixed(3)})`; g.shadowBlur = 24 * shK; g.shadowOffsetY = 8 * shK; g.fillStyle = '#fbfbf9'; g.fillRect(x - frame, y - frame, w + frame * 2, h + frame * 2); g.restore(); }
    else { g.save(); g.shadowColor = 'rgba(0,0,0,.22)'; g.shadowBlur = 26; g.shadowOffsetY = 10; g.fillStyle = T ? T.disc : '#222'; g.fillRect(x, y, w, h); g.restore(); }
    g.beginPath(); g.rect(x, y, w, h); g.clip();
    if (img) cover(g, img, x, y, w, h, zoom, fx, fy); else { g.fillStyle = '#e2e1dc'; g.fillRect(x, y, w, h); }
    g.restore();
  }
  function rim(g, cx, cy, r, T) { if (T.dark) { g.strokeStyle = '#2a2d33'; g.lineWidth = 2; g.beginPath(); g.arc(cx, cy, r, 0, TAU); g.stroke(); } }
  function peakN(P, i, n) { const a = Math.floor(i / n * P.length), b = Math.max(a + 1, Math.floor((i + 1) / n * P.length)); let m = 0; for (let j = a; j < b; j++) m = Math.max(m, P[j]); return m; }
  const NOPEAK = new Float32Array(400);

  /* ---- 盤(kit3.js から)。溝は使う範囲の音量から。回る層だけを作って使い回す(盤ごと・倍率ごとに最後の 1 枚だけ持つ) ---- */
  const slot = new Map();
  function discLayer(R0, z, env, envKey, labelFn, key, base, sig) {
    const k = key + R0 + '@' + z, full = [sig, envKey, base].join(':'), hit = slot.get(k);
    if (hit && hit.sig === full) return hit.c;
    const c = buildDisc(R0, z, env, labelFn, base); slot.set(k, { sig: full, c }); return c;
  }
  function buildDisc(R0, z, env, labelFn, base) {
    const S = Math.ceil((R0 * 2 + 4) * z), c = document.createElement('canvas'); c.width = c.height = S;
    const g = c.getContext('2d'), o = S / 2 / z, r = rnd(Math.round(R0 * 7) + 11);
    g.scale(z, z);
    g.fillStyle = base; g.beginPath(); g.arc(o, o, R0, 0, TAU); g.fill();
    const rgb = [1, 3, 5].map((i) => parseInt(base.slice(i, i + 2), 16));
    const rOut = R0 * 0.955, rIn = R0 * 0.41, rLab = R0 * 0.33;
    g.lineWidth = Math.max(0.6, R0 / 400);
    for (let rr0 = rOut; rr0 > rIn; rr0 -= Math.max(0.7, R0 / 330)) {
      const f = (rOut - rr0) / (rOut - rIn), v = env && env.length ? env[Math.min(env.length - 1, Math.floor(f * env.length))] : 0.4;
      const l = 1 + v * 20 + r() * 4; g.strokeStyle = `rgb(${rgb[0] + l},${rgb[1] + l},${rgb[2] + l + 2})`; g.beginPath(); g.arc(o, o, rr0, 0, TAU); g.stroke();
    }
    g.strokeStyle = `rgb(${rgb[0] + 22},${rgb[1] + 22},${rgb[2] + 24})`; for (let rr0 = R0 - 1; rr0 > rOut; rr0 -= 2) { g.beginPath(); g.arc(o, o, rr0, 0, TAU); g.stroke(); }
    g.fillStyle = `rgb(${rgb[0] + 4},${rgb[1] + 4},${rgb[2] + 5})`; g.beginPath(); g.arc(o, o, rIn, 0, TAU); g.fill();
    labelFn(g, o, o, rLab);
    g.fillStyle = '#ecebe8'; g.beginPath(); g.arc(o, o, Math.max(3, rLab * 0.07), 0, TAU); g.fill();
    return c;
  }
  /* 盤を描く: 回る層 + 動かない光(音で少し強まる) */
  function drawDisc(g, cx, cy, R0, ang, s, labelFn, key, base, sig) {
    const z = zoomOf(g), d = discLayer(R0, z, s.env, s.envKey, labelFn, key, base, sig);
    g.save(); g.shadowColor = 'rgba(0,0,0,.35)'; g.shadowBlur = R0 * 0.12; g.shadowOffsetY = R0 * 0.04;
    g.fillStyle = '#000'; g.beginPath(); g.arc(cx, cy, R0, 0, TAU); g.fill(); g.restore();
    g.save(); g.translate(cx, cy); g.rotate(ang); g.scale(1 / z, 1 / z); g.drawImage(d, -d.width / 2, -d.height / 2); g.restore();
    sheenOn(g, cx, cy, R0, 0.1 + 0.1 * s.level + (s.sheenAdd || 0), -0.6 + (s.sheenRot || 0), s.sheenW || 1);
  }
  /* 盤の光の筋(円錐のグラデーション。ラベルの上には掛けない) */
  function sheenOn(g, cx, cy, R0, a, rot, wk, clip) {
    if (!g.createConicGradient) return;
    const cg = g.createConicGradient(rot, cx, cy), w = 0.07 * wk;
    for (const [p, v] of [[0, a], [w, 0], [0.5 - w, 0], [0.5, a * 0.75], [0.5 + w, 0], [1 - w, 0], [1, a]]) cg.addColorStop(p, `rgba(255,255,255,${Math.max(0, v).toFixed(3)})`);
    g.save(); if (clip) clip(g); g.beginPath(); g.arc(cx, cy, R0, 0, TAU); g.moveTo(cx + R0 * 0.34, cy); g.arc(cx, cy, R0 * 0.34, 0, TAU, true); g.fillStyle = cg; g.fill('evenodd'); g.restore();
  }
  /* ラベル: 絵を丸く切り抜き、縁に細い二人の色の輪(止まった向きで左半分 = 一人目・右半分 = 二人目)。絵が無いときは盤より少し明るい面 */
  function labelArt(pic, T, rc) {
    return (g, x, y, r) => {
      g.save(); g.beginPath(); g.arc(x, y, r, 0, TAU); g.clip();
      if (pic) cover(g, pic.img, x - r, y - r, r * 2, r * 2, 1, pic.fx, pic.fy); else { g.fillStyle = mixh(T.disc, '#ffffff', 0.16); g.fillRect(x - r, y - r, r * 2, r * 2); }
      g.restore();
      g.lineWidth = r * 0.05; g.strokeStyle = rc.c1; g.beginPath(); g.arc(x, y, r * 0.97, Math.PI / 2, Math.PI * 1.5); g.stroke();
      g.strokeStyle = rc.c2; g.beginPath(); g.arc(x, y, r * 0.97, -Math.PI / 2, Math.PI / 2); g.stroke();
    };
  }

  /* 再生の印(線の絵) */
  function icons(g, cx, cy, size, color, playing) {
    g.save(); g.fillStyle = color; g.strokeStyle = color; g.lineWidth = size * 0.11; g.lineCap = 'round'; g.lineJoin = 'round';
    const tri = (x, y, w, dir) => { g.beginPath(); g.moveTo(x - w * 0.45 * dir, y - w * 0.5); g.lineTo(x + w * 0.5 * dir, y); g.lineTo(x - w * 0.45 * dir, y + w * 0.5); g.closePath(); g.fill(); };
    const gap = size * 2.4;
    tri(cx - gap - size * 0.1, cy, size * 0.6, -1); g.beginPath(); g.moveTo(cx - gap - size * 0.48, cy - size * 0.3); g.lineTo(cx - gap - size * 0.48, cy + size * 0.3); g.stroke();
    if (playing) { g.fillRect(cx - size * 0.32, cy - size * 0.42, size * 0.2, size * 0.84); g.fillRect(cx + size * 0.12, cy - size * 0.42, size * 0.2, size * 0.84); }
    else tri(cx + size * 0.06, cy, size * 0.85, 1);
    tri(cx + gap + size * 0.1, cy, size * 0.6, 1); g.beginPath(); g.moveTo(cx + gap + size * 0.48, cy - size * 0.3); g.lineTo(cx + gap + size * 0.48, cy + size * 0.3); g.stroke();
    g.restore();
  }

  /* 光の粒: 決まった並びで漂う。o.beat(見本 11 の E6): 瞬きをやめて数を 2 割減らし、拍で番号 % 10 が o.pick の粒だけ明るく大きく */
  const dots = Array.from({ length: 46 }, (_, i) => { const r = (n) => { const v = Math.sin(i * 127.1 + n * 311.7) * 43758.5453; return v - Math.floor(v); }; return { x: r(1), y: r(2), z: 0.4 + r(3) * 0.9, sp: 0.004 + r(4) * 0.01, ph: r(5) * TAU }; });
  function dust(g, W, H, s, color, o) {
    dots.forEach((d, i) => {
      if (o && o.beat && i % 5 === 4) return;
      const y = ((d.y - s.t * d.sp) % 1 + 1) % 1, x = d.x + Math.sin(s.t * 0.3 + d.ph) * 0.01, hit = o && o.beat && (i % 10 === o.pick || i % 10 === o.pick2) ? o.pulse : 0;
      let a = o && o.beat ? Math.min(1, (0.25 + 0.45 * d.z) * 0.85 + 0.55 * hit) : (0.25 + 0.45 * d.z) * (0.75 + 0.5 * s.level * Math.abs(Math.sin(d.ph + s.t)));
      let big = 1; if (o && o.lit) { const l = o.lit(x * W, y * H), k = o.poolK; a = Math.min(1, a * (1 + 0.8 * l * k) * (1 - 0.6 * (1 - l) * k)); big = 1 + 0.15 * l * k; }   // スポットライトの筋と輪の中は 1.8 倍に濃く・15% 大きく、外は 4 割に
      g.fillStyle = color.replace('A', a.toFixed(3)); g.beginPath(); g.arc(x * W, y * H, (1.2 + d.z * 2.2) * (1 + 0.4 * hit) * big * Math.max(1, W / 1280), 0, TAU); g.fill();
    });
  }

  /* ================= 見本 11: 音への反応・エフェクト ================= */
  /* コマごとに 1 度だけ作る反応の材料: 0.6 秒以内の拍(新しい順に 3 つまで)・1.5 秒以内の強い拍(2 つまで)・2 秒の平均の音量。f は曲の中のコマ */
  function rx(s) {
    if (s._rx) return s._rx;
    const fr = s.fr, env = s.envAll, f = fr ? clamp(s.fa, 0, fr.F - 1) : 0, on = [], big = [];
    if (fr) for (let j = f; j >= Math.max(0, f - 45); j--) { const v = fr.onset[j]; if (!v) continue; if (j >= f - 18 && on.length < 3) on.push({ dt: (f - j) / FPS, v, f: j }); if (v > 0.5 && big.length < 2) big.push({ dt: (f - j) / FPS, v }); }
    const mean = (a, b) => { if (!env) return 0; let m = 0, c = 0; for (let j = Math.max(0, a); j <= Math.min(env.length - 1, b); j++) { m += env[j]; c++; } return c ? m / c : 0; };
    const f8 = f - (f % 8);
    return (s._rx = { f, on, big, avg: mean(f - 60, f), avg8: mean(f8 - 60, f8) });
  }
  // 揺れの強さ。ふつう(mid)で Fable の目安の 1.5〜2 倍にしてある(目安のままだと今の位置のまわりが見本 10 と同じくらいしか動かなかった)
  const STR = { low: 0.55, mid: 1, high: 1.6 };
  /** 棒 i(全 n 本)の伸びの倍率。揺れ方は「呼吸＋さざ波」(見本 11 の mix に決定): 全部の棒が低音で伸び縮みし、今の位置のまわりは近い棒ほど低い音で揺れ、
      強い拍では今の位置から両側へ小さな波が走る。まだの所の伸びは 6 割。最初のコマは静止の形(サムネイル) */
  function wmul(s, O, i, n) {
    if (s.t < 1 / FPS) return 1;
    const k = STR[O.wstr] || 1, R = rx(s), cur = s.p * n, ad = Math.abs(i + 0.5 - cur), played = i + 0.5 < cur, sc = n / 100;
    let add = 0.3 * s.bass;
    const w = 1 - ad / (18 * sc); if (w > 0) add += 0.9 * w * s.bands[Math.min(31, 2 + Math.floor((1 - w) * 28))];   // 近い棒は低音・離れるほど高い音
    for (const o of R.on) {
      if (o.v < 0.5) continue;   // 強めの拍だけ・弱め
      const pos = 40 * sc * o.dt, A = 0.4 * (1 - o.dt / 0.6), sg = 1.6 * sc;
      add += A * Math.exp(-((ad - pos) ** 2) / (2 * sg * sg));
    }
    return 1 + add * k * (played ? 1 : 0.6);
  }
  const FX = (O) => (O && O.fx) || {};
  /* E6 粒の整理と E7: サビの間は、光の筋と輪の中の粒を 1.8 倍の濃さ・15% 大きく(光の中の塵)、外の粒を 4 割の濃さに(差で筋が見える)、拍で光る粒を 2 割に */
  const dustOpt = (s, O) => {
    const o = FX(O).dust && s.t >= 1 / FPS ? { beat: true, pick: rx(s).on.length ? rx(s).on[0].f % 10 : -1, pulse: s.pulse } : {};
    const k = Math.min(1, s.spot || 0), P = s.spotP; if (k > 0 && P) { o.lit = (x, y) => { const [pool, , beam] = litAt(P, x, y); return Math.max(pool, Math.min(1, beam * 2)); }; o.poolK = k; if (o.beat && o.pick >= 0) o.pick2 = (o.pick + 5) % 10; }
    return o;
  };
  /* 地(O.ground、1 つだけ): 'tone' = 2 秒の平均の音量で明るさが ±6%(8 コマごとに段で)・'rings' = 強い拍で盤の中心から細い輪が広がる・'paper' = 動かない紙の目 */
  function ground(g, W, H, s, T, O, cx, cy, RD) {
    const gd = O && O.ground, k = W / 1280;
    if (gd === 'tone' && s.t >= 1 / FPS) { const a = (rx(s).avg8 - 0.45) * 0.12; if (a) { g.fillStyle = a > 0 ? `rgba(255,255,255,${a.toFixed(3)})` : `rgba(0,0,0,${(-a).toFixed(3)})`; g.fillRect(0, 0, W, H); } }
    if (gd === 'rings') for (const o of rx(s).big) { const u = o.dt / 1.5; g.strokeStyle = rgba(T.ink, (0.09 * (1 - u) * (0.6 + 0.4 * o.v)).toFixed(3)); g.lineWidth = 2 * k; g.beginPath(); g.arc(cx, cy, RD * (1.04 + u * 1.3), 0, TAU); g.stroke(); }
    if (gd === 'paper') g.drawImage(paper(T.dark), 0, 0, W, H);
  }
  /* 紙の目(動かない): 細かい粒に、短い繊維とゆるいむらを重ねた 1 枚。地の上に薄く敷く(明暗で 1 枚ずつ作り置き) */
  const papers = {};
  function paper(dark) {
    if (papers[dark]) return papers[dark];
    const w = 960, h = 960, c = document.createElement('canvas'); c.width = w; c.height = h; const g = c.getContext('2d'), col = dark ? '255,255,255' : '40,36,30';
    const r = rnd(dark ? 7 : 3);
    for (let i = 0; i < 40; i++) { const x = r() * w, y = r() * h, rad = 80 + r() * 220, gr = g.createRadialGradient(x, y, 0, x, y, rad); gr.addColorStop(0, `rgba(${col},${(dark ? 0.018 : 0.03) * r()})`); gr.addColorStop(1, `rgba(${col},0)`); g.fillStyle = gr; g.fillRect(0, 0, w, h); }
    g.lineCap = 'round';
    for (let i = 0; i < 900; i++) { const x = r() * w, y = r() * h, a = r() * Math.PI, l = 3 + r() * 12; g.strokeStyle = `rgba(${col},${(dark ? 0.05 : 0.07) * (0.4 + r() * 0.6)})`; g.lineWidth = 0.6 + r() * 0.6; g.beginPath(); g.moveTo(x, y); g.lineTo(x + Math.cos(a) * l, y + Math.sin(a) * l); g.stroke(); }
    const im = g.getImageData(0, 0, w, h); for (let i = 0; i < im.data.length; i += 4) { if (r() < 0.5) continue; const v = r(); if (!im.data[i + 3]) { im.data[i] = im.data[i + 1] = im.data[i + 2] = dark ? 255 : 40; } im.data[i + 3] = Math.min(255, im.data[i + 3] + v * (dark ? 10 : 16)); }
    g.putImageData(im, 0, 0); return (papers[dark] = c);
  }

  /* E7 サビのスポットライト(見本 12 の 3 回目。「もっと舞台照明のスポットライトっぽく」。形と数字は Fable の 3 回目の勧め):
     盤・絵の上、波形・字・粒の下に 2 枚の層を重ねる。暗い層(乗算) = 光の輪の外を暗転(暗い地は青みの黒、明るい地は字の色)。
     光の層 = 画面の外の光源から、もやの中に見える光の筋(縁がくっきりして真ん中が一番濃い円錐)と、輪の中の白・輪の外のこぼれ光・光源が入る画面端のにじみ。
     暗い地は光の層を screen で、明るい地は筋の中だけ暗さを薄くして白を重ねる。輪は絵を基準に置き(A = 絵の中心から盤の側へ 8%・半径は絵の対角の半分 × 1.05、
     C = プリントの真ん中・対角の半分 × 1.1。どちらも短辺の 0.8 倍まで)、筋の向きに 1.15 倍伸ばした楕円で縁は硬め(92% まで素通し・8% でぼかす)。
     光源の向きは真上から 40〜58° の間で、見える筋が短辺の 35% 以上になる一番立った角度。光源は画面端から短辺の 25% 外。ラベルは小さな副灯で抜く(暗さを 3 割に)。
     絵・プリント・盤には光源と反対向きの影を付ける(平置きを斜めから照らした形)。
     O.spotKind: 'one' = 一灯・'two' = 二人の色の二灯(左 50°・右 35°。右の筋が短いときは二灯目を盤のラベルに当てる)・'none' = 光の筋なし(2 回目の形)。
     層は作り置き(もやの濃淡と 2px の粒 ±2 階調を焼き込み、暗い地の縞を防ぐ)で、毎コマは不透明度だけを 1/64 刻みで変える。
     点くときだけ、アイリスが開くように輪が 30% から 5 コマで広がる(輪の外を暗くする輪を毎コマ 1 枚描く)。強さは O.spotStr(外の暗さ) */
  // 筋・輪の明るさは Fable の目安(筋 22%→9%・縁 18%・輪 8%)より強く、縁を細く(目安のままだと、暗い地の上で筋が地に埋もれて見えなかった)。もやには筋の向きの筋目も
  const STAGE = { up: 0.25, rs: 0.04, beam: [0.38, 0.14], beamL: 0.14, edge: 0.08, haze: 0.25, streak: 0.35, poolIn: 0.92, stretch: 1.15, poolW: 0.12, spill: 0.08, glow: 0.16, col: '#fff8ec', amb: '#05060c', textBeam: 0.2 };
  const SPOT = { low: [0.55, 0.36], mid: [0.75, 0.52], high: [0.86, 0.62] }, spCache = new Map();
  const spotK = (s, O) => (FX(O).spot && s.t >= 1 / FPS ? s.chorus || 0 : 0);
  const sm = (u) => (u <= 0 ? 0 : u >= 1 ? 1 : u * u * (3 - 2 * u));
  /* 輪から見て ang(真上から、side = -1 は左・+1 は右)の向きへ伸ばした線が画面から出る所 E と、そこまでの長さ */
  function exitAt(W, H, x, y, ang, side) {
    const dx = side * Math.sin(ang), dy = -Math.cos(ang); let t = Infinity;
    if (dy < 0) t = Math.min(t, -y / dy); if (dx < 0) t = Math.min(t, -x / dx); if (dx > 0) t = Math.min(t, (W - x) / dx);
    return { ex: x + dx * t, ey: y + dy * t, len: t, dx, dy };
  }
  /* 光源を置く。fixed があればその角度、無ければ 40〜58° で見える長さが短辺の 35% 以上になる一番立った角度 */
  function beamTo(W, H, q, side, col, gain, fixed) {
    const sh = Math.min(W, H); let e;
    for (let a = fixed || 40; a <= (fixed || 58); a += 2) { e = exitAt(W, H, q.x, q.y, a * Math.PI / 180, side); if (e.len - q.R >= sh * 0.35) break; }
    const sx = e.ex + e.dx * sh * STAGE.up, sy = e.ey + e.dy * sh * STAGE.up, L = Math.hypot(q.x - sx, q.y - sy);
    return { sx, sy, ex: e.ex, ey: e.ey, vis: e.len - q.R, L, ux: (q.x - sx) / L, uy: (q.y - sy) / L, rs: sh * STAGE.rs, q, col, gain };
  }
  /* keep = 字のまとまりの四角 [x0, y0, x1, y1] の並び。明るい地では、そのまわりの暗転を 15% に弱める(字の副灯。
     明るい地は字が濃い色なので、暗転した灰色の上だと字の濃さの差が足りなくなる。暗い地は暗転で差が広がるので弱めない)。
     暗い地では代わりに、字の後ろを通る筋を筋ごと弱める(字の後ろの筋の濃さを STAGE.textBeam までに。明るい字の後ろが筋で明るくなると、字との差が縮むため。
     段 3 で測った C の正方形・一灯は、字と地の見やすさの比が 11 → 3.7 になっていた。字のまわりだけ弱めると、筋に楕円の穴が開いて見えた) */
  function spotGeo(W, H, x, y, R, dx, dy, dr, O, T, keep) {
    const kind = (O && O.spotKind) || 'one', sh = Math.min(W, H), q0 = { x, y, R: Math.min(R, sh * 0.8), st: 1, ux: 0, uy: 1 };
    const P = { W, H, sh, dx, dy, dr, kind, pools: [q0], beams: [], keep: keep || [] };
    if (kind === 'one') { const b = beamTo(W, H, q0, -1, STAGE.col, 1); q0.st = STAGE.stretch; q0.ux = b.ux; q0.uy = b.uy; P.beams.push(b); }
    if (kind === 'two') {
      const tint = (c) => mixh(STAGE.col, c, 0.28), b1 = beamTo(W, H, q0, -1, tint(T.c1), 0.6, 50);
      let b2 = beamTo(W, H, q0, 1, tint(T.c2), 0.6, 35);
      if (b2.vis < sh * 0.2) { const q1 = { x: dx, y: dy, R: dr * 1.3, st: 1, ux: 0, uy: 1 }; P.pools.push(q1); b2 = beamTo(W, H, q1, 1, tint(T.c2), 0.6, 35); }   // 右の筋が短いときはラベルへ
      q0.st = 1.05; q0.ux = b1.ux; q0.uy = b1.uy; P.beams.push(b1, b2);
    }
    if (T && T.dark) for (const b of P.beams) {
      let m = 0;
      for (const [x0, y0, x1, y1] of P.keep) for (let yy = y0; yy <= y1; yy += 6) for (let xx = x0; xx <= x1; xx += 6) { const r = beamRaw(b, xx, yy); if (r && r[0] > m) m = r[0]; }
      if (m * b.gain * STAGE.beam[0] > STAGE.textBeam) b.gain = STAGE.textBeam / (m * STAGE.beam[0]);
    }
    return P;
  }
  /** 筋 b の点 (px, py) の濃さ(強さ b.gain を掛ける前)と、筋の中の横の位置 ls(-1〜1)・光源からの距離 t(0〜1)。筋の外なら null */
  function beamRaw(b, px, py) {
    const vx = px - b.sx, vy = py - b.sy, t = (vx * b.ux + vy * b.uy) / b.L; if (t <= 0 || t >= 1) return null;
    const w = b.rs + (b.q.R - b.rs) * t, ls = (vx * b.uy - vy * b.ux) / w, lat = Math.abs(ls); if (lat >= 1) return null;
    const prof = sm((1 - lat) / STAGE.edge) * (1 - 0.25 * lat * lat), along = 1 - (1 - STAGE.beam[1] / STAGE.beam[0]) * t, into = sm(((1 - t) * b.L) / b.q.R);   // 輪の中では中心へ向かって消える
    return [prof * along * into, ls, t];
  }
  /** 点 (px, py) の光の当たり方: [輪の中(0〜1), こぼれ光(0〜1), 筋の最大(0〜1), 筋ごと] */
  function litAt(P, px, py) {
    let pool = 0, spill = 0;
    P.pools.forEach((q) => {
      const ax = px - q.x, ay = py - q.y, al = (ax * q.ux + ay * q.uy) / q.st, pe = ax * q.uy - ay * q.ux, r = Math.sqrt(al * al + pe * pe) / q.R;
      const pin = P.kind === 'none' ? 0.75 : STAGE.poolIn;
      pool = Math.max(pool, 1 - sm((r - pin) / (1 - pin))); if (P.kind !== 'none') spill = Math.max(spill, 1 - sm((r - 1) / 0.25));
    });
    const cs = [], bs = P.beams.map((b, n) => { const r = beamRaw(b, px, py); if (!r) return 0; cs[n] = [r[1], r[2]]; return r[0] * b.gain; });
    return [pool, spill, bs.length ? Math.max(...bs) : 0, bs, cs];
  }
  const spotSig = (P, T) => [P.W, P.H, P.dx, P.dy, P.dr, ...P.pools.flatMap((q) => [q.x, q.y, q.R, q.st * 100]), ...P.beams.flatMap((b) => [b.sx, b.sy, b.gain * 1000]), ...P.keep.flat()].map(Math.round).join(':') + P.kind + (T.dark ? STAGE.amb : T.ink) + T.dark + P.beams.map((b) => b.col).join('');
  function spotLayers(P, T) {
    const dark = T.dark, dimC = dark ? STAGE.amb : T.ink, amax = SPOT.high[dark ? 0 : 1];
    const sig = spotSig(P, T), hit = spCache.get(sig); if (hit) return hit;
    const { W, H } = P, n = parseInt(dimC.slice(1), 16), rgb = (c) => { const v = parseInt(c.slice(1), 16); return [v >> 16, (v >> 8) & 255, v & 255]; }, cols = P.beams.map((b) => rgb(b.col)), white = [255, 255, 255];
    // もやの濃淡: 動かない低い周波数のノイズ(2 段)
    const G = 40, grid = new Float32Array((G + 1) * (G + 1)); let sd = 4242; const rn = () => ((sd = (sd * 1103515245 + 12345) & 0x7fffffff) >> 8) / 8388608;
    for (let i = 0; i < grid.length; i++) grid[i] = rn();
    const at = (a, b) => grid[(b % G) * (G + 1) + (a % G)], vn = (u, v) => { const x0 = Math.floor(u), y0 = Math.floor(v), fx = sm(u - x0), fy = sm(v - y0); return (at(x0, y0) * (1 - fx) + at(x0 + 1, y0) * fx) * (1 - fy) + (at(x0, y0 + 1) * (1 - fx) + at(x0 + 1, y0 + 1) * fx) * fy; };
    const sc = P.sh / 7, grain = (x, y) => { let h = ((x >> 1) * 374761393 + (y >> 1) * 668265263) | 0; h = Math.imul(h ^ (h >>> 13), 1274126177); return ((h ^ (h >>> 16)) >>> 0) % 5 - 2; };   // 2px の粒 ±2
    const glowR = P.sh * 0.1;
    // 半分の解像度で作り、描くときに 2 倍にする(作る時間と記憶が 1/4。どれもなだらかなので見た目は変わらず、±2 階調の粒はちょうど 2px になる)
    const Z = 2, w2 = Math.ceil(W / Z), h2 = Math.ceil(H / Z);
    const dc = document.createElement('canvas'); dc.width = w2; dc.height = h2; const dg = dc.getContext('2d'), dim = dg.createImageData(w2, h2), dd = dim.data;
    const lc = document.createElement('canvas'); lc.width = w2; lc.height = h2; const lg = lc.getContext('2d'), lit = lg.createImageData(w2, h2), ld = lit.data;
    const bA = dark ? STAGE.beam[0] : STAGE.beamL, clear = dark ? 0.3 : 0.45, kf = P.sh * 0.07, keeps = dark ? [] : P.keep;
    // 四角に外接する楕円(半径 1.3 倍)の中は弱め、外へ kf でぼかす(四角のままだと札のように見えた)。外の距離は楕円の式の値を傾きで割った近似
    const keepAt = (x, y) => { let v = 0; for (const [x0, y0, x1, y1] of keeps) { const ax = (x1 - x0) * 0.65, ay = (y1 - y0) * 0.65, ex = x - (x0 + x1) / 2, ey = y - (y0 + y1) / 2, f = (ex / ax) ** 2 + (ey / ay) ** 2;
      if (f <= 1) return 1; const d = (f - 1) / (2 * Math.hypot(ex / (ax * ax), ey / (ay * ay))); v = Math.max(v, 1 - sm(d / kf)); } return v; };
    for (let y2 = 0; y2 < h2; y2++) for (let x2 = 0; x2 < w2; x2++) {
      const x = (x2 + 0.5) * Z, y = (y2 + 0.5) * Z, i = (y2 * w2 + x2) * 4, [pool, spill, beam, bs, cs] = litAt(P, x, y), bx = x - P.dx, by = y - P.dy, gr = grain(x2 * 2, y2 * 2);
      const sub = 0.3 + 0.7 * sm((Math.sqrt(bx * bx + by * by) / P.dr - 1.15) / 0.55);   // ラベルは副灯で暗さを 3 割に(Fable の半分だと濁った)
      dd[i] = n >> 16; dd[i + 1] = (n >> 8) & 255; dd[i + 2] = n & 255;
      const da = amax * (1 - pool) * sub * (1 - clear * beam) * (1 - 0.85 * keepAt(x, y)); dd[i + 3] = da > 0.004 ? Math.max(0, Math.min(255, Math.round(da * 255) + gr)) : 0;
      let A = 0, r = 0, g2 = 0, b2 = 0;
      const add = (a, c) => { if (a <= 0) return; A += a; r += a * c[0]; g2 += a * c[1]; b2 += a * c[2]; };
      const q0 = P.pools[0], rr0 = Math.min(1, Math.hypot(x - q0.x, y - q0.y) / q0.R);
      add(STAGE.poolW * pool * (1 - 0.3 * rr0) + STAGE.spill * (1 - pool) * spill, white);
      if (beam > 0) {
        const hz = 1 + STAGE.haze * (2 * (0.65 * vn(x / sc, y / sc) + 0.35 * vn(x / sc * 2.7 + 7, y / sc * 2.7 + 3)) - 1);
        bs.forEach((v, k) => { if (v <= 0) return; const [ls, t] = cs[k], st = 1 + STAGE.streak * (2 * (0.6 * vn((ls + 1) * 7 + 40 * k, t * 1.6 + 20) + 0.4 * vn((ls + 1) * 19 + 9, t * 3 + 5)) - 1); add(bA * v * hz * st, cols[k]); });   // 筋目: 横に細かく・縦に長いノイズ
      }
      for (const b of P.beams) { const d = Math.hypot(x - b.ex, y - b.ey); if (d < glowR) add(STAGE.glow * b.gain * (1 - sm(d / glowR)), white); }   // 光源が入る画面端のにじみ
      // 暗い地では、字のまわりの光に上限(STAGE.textCap)を付ける(明るい字の後ろを筋が通ると、字との差が縮むため。段 3 で測った C の正方形・一灯が 11 → 3.7)
      // 光の層は 1.5 倍で焼き、ふだんは 2/3 の不透明度で描く(点く瞬間の 2 コマだけ 1 倍 = 1.5 倍に光る)
      if (A > 0.003) { ld[i] = r / A; ld[i + 1] = g2 / A; ld[i + 2] = b2 / A; ld[i + 3] = Math.max(0, Math.min(255, Math.round(Math.min(1, A * 1.5) * 255) + gr)); }
    }
    dg.putImageData(dim, 0, 0); lg.putImageData(lit, 0, 0);
    const out = { dim: dc, light: lc, amax };
    if (spCache.size > 12) spCache.delete(spCache.keys().next().value);
    spCache.set(sig, out); return out;
  }
  const q64 = (v) => Math.max(0, Math.min(1, Math.round(v * 64) / 64));
  /* 点く前に、手の空いた時に層を作っておく(サビに入った瞬間に作ると再生が引っかかる。書き出しでは、書き出す前に作る) */
  const warming = new Set();
  function warm(P, T) {
    const key = spotSig(P, T); if (warming.has(key)) return; warming.add(key);
    (window.requestIdleCallback || setTimeout)(() => spotLayers(P, T));
  }
  /** スポットライトを描き、点き具合 k(0〜1)を返す。点く前の 0.4 秒は全面を少し暗くする(溜め)。s.spotP に輪と筋を残す(粒・盤の光が使う) */
  function spot(g, s, T, O, P) {
    const on = FX(O).spot && s.t >= 1 / FPS, a = (SPOT[O.spotStr] || SPOT.mid)[T.dark ? 0 : 1], k = on ? s.chorus || 0 : 0, pre = on ? (s.pre || 0) * (1 - k) : 0;
    s.spot = k; s.spotP = P;
    if (!k && FX(O).spot && s.hasChorus) warm(P, T);
    g.save(); g.globalCompositeOperation = 'multiply';
    if (pre > 0) { g.globalAlpha = q64(pre * (T.dark ? 0.1 : 0.07)); g.fillStyle = T.dark ? STAGE.amb : T.ink; g.fillRect(0, 0, P.W, P.H); }
    if (k > 0) {
      const L = spotLayers(P, T); g.globalAlpha = q64(k * a / L.amax); g.drawImage(L.dim, 0, 0, P.W, P.H);
      g.globalCompositeOperation = T.dark ? 'screen' : 'source-over'; g.globalAlpha = q64(k * (s.flash ? 1 : 2 / 3)); g.drawImage(L.light, 0, 0, P.W, P.H);
      // アイリス: 開ききるまでの 5 コマだけ、輪の内側の開いていない所を暗くする
      const ir = s.iris == null ? 1 : s.iris, q = P.pools[0];
      if (ir < 1) {
        const ri = 0.3 + 0.7 * ir, c = T.dark ? STAGE.amb : T.ink;
        g.globalCompositeOperation = 'multiply'; g.globalAlpha = q64(k * a);
        g.translate(q.x, q.y); g.rotate(Math.atan2(q.uy, q.ux)); g.scale(q.R * q.st, q.R);
        const gr = g.createRadialGradient(0, 0, 0, 0, 0, 1.06);
        gr.addColorStop(0, rgba(c, 0)); gr.addColorStop(Math.max(0, ri - 0.06) / 1.06, rgba(c, 0)); gr.addColorStop(ri / 1.06, rgba(c, 1));
        gr.addColorStop(0.96 / 1.06, rgba(c, 1)); gr.addColorStop(1, rgba(c, 0));
        g.fillStyle = gr; g.beginPath(); g.arc(0, 0, 1.06, 0, TAU); g.fill();
      }
    }
    g.restore(); return k;
  }
  /* 影: 光が当たっている間、絵・プリント・盤に光源と反対向きの影(短辺の 1.8%・ぼかし 0.5%・黒 35%。二灯は 2 本で各 20%)。
     shape(g) は影を落とす形を道にする関数、fill はその形を塗る色(形の上には本物を描くので、地の色などで塗ってよい) */
  function spotShadow(g, s, O, P, shape, fill) {
    const k = spotK(s, O); if (k <= 0 || !P.beams.length) return;
    const z = g.getTransform().a || 1;   // 影のずれとぼかしは座標の拡大を受けないので、縮小・拡大して描いても同じ見え方に
    for (const b of P.beams) {
      g.save(); g.shadowColor = `rgba(0,0,0,${(k * (P.beams.length > 1 ? 0.2 : 0.35)).toFixed(3)})`; g.shadowBlur = P.sh * 0.005 * z;
      g.shadowOffsetX = b.ux * P.sh * 0.018 * z; g.shadowOffsetY = b.uy * P.sh * 0.018 * z; g.fillStyle = fill; g.beginPath(); shape(g); g.fill(); g.restore();
    }
  }
  /* 灯りの層の上に盤の光の筋をもう一度(+0.2)。向きは光源の方へそろえる。clip は C9 のように盤がプリントの下にもぐるとき、プリントを除く道 */
  function spotSheen(g, cx, cy, R0, s, clip) {
    const k = s.spot || 0; if (k <= 0) return;
    const b = s.spotP && s.spotP.beams[0], rot = b ? Math.atan2(b.sy - cy, b.sx - cx) : -0.6 + (s.sheenRot || 0);
    sheenOn(g, cx, cy, R0, (0.2 + 0.1 * s.level + (s.sheenPulse || 0)) * k, rot, s.sheenW || 1, clip);
  }
  /* 灯りの間は、薄い色の物(まだ鳴っていない側の波形・小さい字)を少し濃く(暗い所に沈まないように)。
     明るい地では、名前と波形の色も字の色へ 2 割寄せて深くする(暗転した地の上でも字の濃さの差を保つ。字の副灯と合わせて、地のままの時に近い差に) */
  const spotInk = (T, k) => {
    if (k <= 0) return T;
    const o = { off: rgba(T.ink, ((T.dark ? 0.2 : 0.13) + 0.15 * k).toFixed(3)), sub: rgba(T.ink, Math.min(1, 0.58 + 0.15 * k).toFixed(3)) };
    if (!T.dark) { const d = (c) => (c && c[0] === '#' ? mixh(c, T.ink, 0.2 * k) : c); Object.assign(o, { c1: d(T.c1), c2: d(T.c2), wa: d(T.wa), wb: d(T.wb) }); }
    return Object.assign({}, T, o);
  };

  /* 字の設定(O.text = { title, n1, n2, font(CSS の書体名), serif, w, nameFont, nameSerif })。英字が主。和字は Zen Kaku Gothic New で出す。
     nameFont = 名前と小さい字(SIDE A)の書体。null なら題と同じ(筆記体の題でも、名前だけ読みやすい書体にできる)。
     O.ph(画面だけ): 題・名前が空なら、薄い色の仮の字で入る場所を示す(書き出しには出さない) */
  const PH = { title: 'Song Title', n1: 'Name', n2: 'Name' };
  function tx(O) {
    const X = Object.assign({ title: '', n1: '', n2: '', sep: ' & ', font: '"Fraunces"', serif: true, w: 600, nameFont: null, nameSerif: false }, O.text || {});
    if (O.ph && !X.title.trim()) { X.title = PH.title; X.phTitle = true; }
    if (O.ph && !X.n1.trim() && !X.n2.trim()) { X.n1 = PH.n1; X.n2 = PH.n2; X.phNames = true; }
    return X;
  }
  const fam = (X, serifish = X.serif) => `${X.font}, ${UI}, ${serifish ? 'serif' : 'sans-serif'}`;
  const famN = (X) => (X.nameFont ? `${X.nameFont}, ${UI}, ${X.nameSerif ? 'serif' : 'sans-serif'}` : fam(X));
  /** 題を max の幅に収める(収まらなければ字を小さく)。返り値は使った大きさ */
  function fitTitle(g, X, size, maxW) { let z = size; g.font = `${X.w} ${z}px ${fam(X)}`; const w = g.measureText(X.title).width; if (w > maxW) { z = Math.max(size * 0.45, size * maxW / w); g.font = `${X.w} ${z}px ${fam(X)}`; } return z; }
  /* 名前: 二人とも書いたときだけ間に「&」。一人だけなら、その名前を書いた欄の色で 1 つだけ */
  const who = (X) => { const a = (X.n1 || '').trim(), b = (X.n2 || '').trim(); return a && b ? `${X.n1}${X.sep}${X.n2}` : a || b; };
  function nameParts(X, T) {
    const a = (X.n1 || '').trim(), b = (X.n2 || '').trim(), ph = X.phNames;
    return a && b ? [[X.n1, ph ? T.off : T.c1], [X.sep, T.sub], [X.n2, ph ? T.off : T.c2]] : a ? [[a, T.c1]] : b ? [[b, T.c2]] : [];
  }
  function namesEn(g, x, y, size, T, a, X, align = 'left') {
    if (a <= 0) return; const parts = nameParts(X, T); g.font = `400 ${size}px ${famN(X)}`;
    let w = 0; for (const [t] of parts) w += g.measureText(t).width; let xx = align === 'right' ? x - w : x;
    g.save(); g.globalAlpha *= a; for (const [t, c] of parts) { g.fillStyle = c; g.fillText(t, xx, y + (1 - a) * 10); xx += g.measureText(t).width; } g.restore();
  }
  /* 二色の盤(スプリットカラー): 2 色が半分ずつの、少し透ける盤。色は O.split で選べる(無ければ一人目・二人目の色)。溝は使う範囲の音量から */
  const sCache = new Map();   // 盤ごと・倍率ごとに最後の 1 枚だけ持つ(色を選び直すたびに増えないように)
  function splitLayer(R0, z, env, envKey, labelFn, key, ca, cb, lv) {
    const k = key + R0 + '@' + z, sig = [ca, cb, lv, envKey].join(':'), hit = sCache.get(k); if (hit && hit.sig === sig) return hit.c;
    const S = Math.ceil((R0 * 2 + 4) * z), c = document.createElement('canvas'); c.width = c.height = S;
    const g = c.getContext('2d'), o = S / 2 / z, r = rnd(Math.round(R0 * 5) + 3);
    g.scale(z, z);
    const rOut = R0 * 0.955, rIn = R0 * 0.41;
    g.save(); g.beginPath(); g.arc(o, o, R0, 0, TAU); g.clip();
    g.globalAlpha = 0.86; g.fillStyle = ca; g.fillRect(0, 0, o, o * 2); g.fillStyle = cb; g.fillRect(o, 0, o, o * 2); g.globalAlpha = 1;
    const seam = g.createLinearGradient(o - 28, 0, o + 28, 0); seam.addColorStop(0, 'rgba(0,0,0,0)'); seam.addColorStop(0.5, 'rgba(0,0,0,.14)'); seam.addColorStop(1, 'rgba(0,0,0,0)'); g.fillStyle = seam; g.fillRect(o - 28, 0, 56, o * 2);
    g.lineWidth = Math.max(0.6, R0 / 400);
    let alt = 0;
    for (let rr0 = rOut; rr0 > rIn; rr0 -= Math.max(0.7, R0 / 330)) {   // 溝: 白と黒の細い線を交互に(音の大きい所ほど濃い)
      const f = (rOut - rr0) / (rOut - rIn), v = env && env.length ? env[Math.min(env.length - 1, Math.floor(f * env.length))] : 0.4;
      g.strokeStyle = (alt++ % 2) ? `rgba(255,255,255,${(0.05 + v * 0.12 + r() * 0.04).toFixed(3)})` : `rgba(0,0,0,${(0.03 + v * 0.07 + r() * 0.03).toFixed(3)})`;
      g.beginPath(); g.arc(o, o, rr0, 0, TAU); g.stroke();
    }
    g.strokeStyle = 'rgba(255,255,255,.22)'; for (let rr0 = R0 - 1; rr0 > rOut; rr0 -= 2) { g.beginPath(); g.arc(o, o, rr0, 0, TAU); g.stroke(); }
    g.fillStyle = 'rgba(255,255,255,.06)'; g.beginPath(); g.arc(o, o, rIn, 0, TAU); g.fill();
    g.restore();
    labelFn(g, o, o, R0 * 0.33);
    g.fillStyle = '#ecebe8'; g.beginPath(); g.arc(o, o, Math.max(3, R0 * 0.33 * 0.07), 0, TAU); g.fill();
    sCache.set(k, { sig, c }); return c;
  }
  /* ラベルのふちの色(O.ring があればそれ、なければ色の型の一人目・二人目) */
  const ringOf = (T, O) => (O.ring ? { c1: O.ring.a, c2: O.ring.b } : T);
  /* 色のラベル(黒い盤のときだけ選べる。O.labelMode = 'color'): 絵の代わりにふちの色で塗り、題と名前を刷る。
     止まった向きで左半分 = 色 1・右半分 = 色 2(「1 色にする」なら 1 色)。字は半分ごとに地に合わせて白か墨 */
  const colorLab = (O) => O.labelMode === 'color' && O.disc !== 'split';
  function labelFill(rc, X) {
    return (g, x, y, r) => {
      const fit = (str, w, z, wt, ff) => { g.font = `${wt} ${z}px ${ff}`; const m = g.measureText(str).width; if (m > w) g.font = `${wt} ${z * w / m}px ${ff}`; };
      const names = who(X);
      const face = (c) => {   // 地と、刷った輪・字
        g.globalAlpha = 1; g.fillStyle = c; g.fillRect(x - r - 1, y - r - 1, r * 2 + 2, r * 2 + 2);
        const ink = onC(c); g.fillStyle = ink; g.strokeStyle = ink;
        g.globalAlpha = 0.3; g.lineWidth = Math.max(1, r * 0.012); g.beginPath(); g.arc(x, y, r * 0.9, 0, TAU); g.stroke();   // 刷った細い輪
        g.globalAlpha = X.phTitle ? 0.4 : 1; if (X.title) { fit(X.title, r * 1.3, r * 0.17, X.w, fam(X)); g.fillText(X.title, x, y - r * 0.48); }
        g.globalAlpha = X.phNames ? 0.4 : 1; if (names) { fit(names, r * 1.4, r * 0.105, 400, famN(X)); g.fillText(names, x, y + r * 0.46); }
        g.globalAlpha = 0.66; g.font = `500 ${r * 0.068}px ${X.nameFont ? famN(X) : fam(X, false)}`; g.fillText('SIDE A', x, y + r * 0.68);
        g.globalAlpha = 1;
      };
      g.save(); g.beginPath(); g.arc(x, y, r, 0, TAU); g.clip();
      g.textAlign = 'center'; g.textBaseline = 'middle';
      // 全面を色 1 で刷り、右半分だけ色 2 で刷り重ねる(左右を半分ずつ刷ると、縮尺が半端なときにつなぎ目へ盤の黒が細く透け、縦線に見えた)
      face(rc.c1);
      if (rc.c2 !== rc.c1) { g.save(); g.beginPath(); g.moveTo(x, y); g.arc(x, y, r + 1, -Math.PI / 2, Math.PI / 2); g.closePath(); g.clip(); face(rc.c2); g.restore(); }
      g.restore(); g.textAlign = 'left'; g.textBaseline = 'alphabetic';
    };
  }
  /* ラベルの描き方(絵か色)と、盤の作り置きを描き直す合図 */
  function labelOf(R, T, O) { return colorLab(O) ? labelFill(ringOf(T, O), tx(O)) : labelArt(R.label, T, ringOf(T, O)); }
  const labSig = (T, O) => [T.disc, T.c1, T.c2, O.labelSig || '', O.ring ? O.ring.a + O.ring.b : '', colorLab(O) ? 'c' + JSON.stringify(tx(O)) + (O.fontVer || 0) : 'p'].join(':');
  /* ラベルの絵の入る場所(画面の枠の表示と、ドラッグで見せる所を動かす所。色のラベルのときは無い) */
  const labSlot = (O, cx, cy, RD) => (O && colorLab(O) ? [] : [{ kind: 'label', circle: [cx, cy, RD * 0.33] }]);
  /** 盤を描く。O.disc = 'split' なら二色の盤、ほかは黒い盤 */
  function discOf(g, cx, cy, R0, ang, s, labelFn, key, T, O) {
    // E1 盤の光の筋: 低音で ±3° 揺れ、拍で 0.1 強まる(0.28 秒で戻る)
    const sh = FX(O).sheen && s.t >= 1 / FPS, sp = spotK(s, O); s.sheenPulse = sh ? 0.1 * s.pulse : 0; s.sheenAdd = s.sheenPulse; s.sheenRot = sh ? (s.bass - 0.5) * 0.105 : 0;
    s.sheenW = 1 + 0.3 * sp;   // E7 サビの灯り: 光の筋の幅を 1.3 倍に(強さは灯りの層の上の spotSheen で足す)
    if (O.disc !== 'split') { drawDisc(g, cx, cy, R0, ang, s, labelFn, key, T.disc, labSig(T, O)); rim(g, cx, cy, R0, T); }
    else {
      const sp2 = O.split || {}, z = zoomOf(g), d = splitLayer(R0, z, s.env, s.envKey, labelFn, key, sp2.a || T.c1, sp2.b || T.c2, labSig(T, O));
      g.save(); g.shadowColor = 'rgba(0,0,0,.3)'; g.shadowBlur = R0 * 0.1; g.shadowOffsetY = R0 * 0.035; g.fillStyle = T.bg; g.beginPath(); g.arc(cx, cy, R0, 0, TAU); g.fill(); g.restore();
      g.save(); g.translate(cx, cy); g.rotate(ang); g.scale(1 / z, 1 / z); g.drawImage(d, -d.width / 2, -d.height / 2); g.restore();
      sheenOn(g, cx, cy, R0, 0.14 + 0.12 * s.level + s.sheenAdd, -0.6 + s.sheenRot, s.sheenW);
    }
    // E5 ラベルの輪: 音量で太さ 1→3px、2 秒の平均の音量が高い所(盛り上がり)で二人目の色へ
    if (FX(O).ring) {
      const k = R0 / 400, u = clamp((rx(s).avg - 0.45) / 0.3, 0, 1);
      g.save(); g.strokeStyle = mixh(T.c1, T.c2, u * u * (3 - 2 * u)); g.globalAlpha = 0.9 + 0.1 * sp; g.lineWidth = (1 + 2 * s.level + sp) * Math.max(1, k * 1.6);
      g.beginPath(); g.arc(cx, cy, R0 * 0.355, 0, TAU); g.stroke(); g.restore();
    }
  }
  /* 上下対称の棒の波形。済んだ所は一人目の色から二人目の色へ移り、今の位置の 1 本だけ高く明るい(丸いつまみは使わない) */
  function shiftBars(g, s, x0, x1, y, amp, n, T, rv, bw = 3, O) {
    const P = s.peaks || NOPEAK, step = (x1 - x0) / n, cur = Math.floor(s.p * n), on = s.p > 0 && s.p < 1, hs = new Float32Array(n);
    for (let i = 0; i < n; i++) hs[i] = Math.max(3, (0.14 + peakN(P, i, n) * 0.86) * amp * Math.min(1.9, wmul(s, O, i, n)));   // 1.9 倍まで(字にぶつからない)
    if (on) { let m = amp * 0.9; for (let j = Math.max(0, cur - 3); j <= Math.min(n - 1, cur + 3); j++) if (j !== cur) m = Math.max(m, hs[j]); hs[cur] = Math.min(amp * 2, Math.max(hs[cur], m) * 1.2); }   // 今の 1 本はまわりより高く
    for (let i = 0; i < n; i++) {
      const f = (i + 0.5) / n; if (f > rv) break;
      g.fillStyle = i === cur && on ? T.ink : f < s.p ? mixc(T.wa || T.c1, T.wb || T.c2, f) : T.off;
      rr(g, x0 + i * step + (step - bw) / 2, y - hs[i] / 2, bw, hs[i], bw / 2); g.fill();
    }
  }
  const timeStr = (s) => `${fmt(s.t)} / ${fmt(s.dur)}`;

  /* ================= A 盤が絵に食い込む(16:9・1:1・9:16 は数字だけ変える) ================= */
  function makeA(G) {
    const fn = function (g, W, H, s, R, T0, O) {
      const T = themeOf(T0, O), m = mo(s, O), X = tx(O), fx = FX(O), live = s.t >= 1 / FPS; g.fillStyle = T.bg; g.fillRect(0, 0, W, H);
      const [cx, cy, RD] = G.disc, [ax, ay, aw, ah] = G.art, RC = RD + 16, pic = R.art;
      const SP = spotGeo(W, H, ax + aw * 0.42, ay + ah * 0.5, Math.hypot(aw, ah) / 2 * 1.05, cx, cy, RD * 0.33, O, T,   // E7 の輪は絵の中心から盤の側へ 8%
        [[Math.min(G.icon[0] - 14, G.tx - 16), G.title[0] - G.title[1], G.wave[1] + 14, Math.max(G.wave[2] + G.wave[3], G.time[0]) + 12]]);   // 題から波形・時間まで
      ground(g, W, H, s, T, O, cx, cy, RD);
      spotShadow(g, s, O, SP, (gg) => gg.arc(cx, cy, RD, 0, TAU), T.bg);
      discOf(g, cx, cy, RD, m.ang(0), s, labelOf(R, T, O), 'A' + G.key, T, O);
      const zoom = 1 + 0.04 * s.p + (fx.breathe && live ? 0.006 * s.kick : 0);   // E2 絵の呼吸(低音の拍で 0.6% 寄る)
      const edgeA = (T.dark ? 0.28 : 0.2) + (fx.edge && live ? 0.3 * s.pulse : 0);   // E3 縁の脈
      // 絵: ぼかさない硬い縁。盤に近い所を盤の弧(すき間 16)でくり抜く
      const a0 = m.ap(0);
      // 盤のまわり(半径 RC)の外だけに描く切り抜き。外側の四角は画面と円を丸ごと含む大きさにする
      // (絵の四角と円を evenodd で重ねて切ると、円の中の絵の左の辺に、縁のにじみ同士が掛け合わさった細い線が残った)
      const offDisc = () => { const M = RC + W + H; g.beginPath(); g.rect(cx - M, cy - M, M * 2, M * 2); g.moveTo(cx + RC, cy); g.arc(cx, cy, RC, 0, TAU, true); g.clip('evenodd'); };
      if (a0 > 0) {
        g.save(); offDisc(); g.globalAlpha = a0; spotShadow(g, s, O, SP, (gg) => gg.rect(ax, ay, aw, ah), T.bg); g.restore();
        g.save(); g.globalAlpha = a0; offDisc(); g.beginPath(); g.rect(ax, ay, aw, ah); g.clip();
        if (pic) cover(g, pic.img, ax, ay, aw, ah, zoom, pic.fx, pic.fy); else { g.fillStyle = mixh(T.bg, T.ink, 0.07); g.fillRect(ax, ay, aw, ah); }
        g.restore();
        // 1px の淡い縁取り(四角の辺と、くり抜いた弧)
        g.save(); g.globalAlpha = a0; g.strokeStyle = rgba(T.ink, edgeA.toFixed(3)); g.lineWidth = 1.5;
        g.save(); offDisc(); g.strokeRect(ax, ay, aw, ah); g.restore();
        g.save(); g.beginPath(); g.rect(ax, ay, aw, ah); g.clip(); g.beginPath(); g.arc(cx, cy, RC, 0, TAU); g.stroke(); g.restore();
        g.restore();
      }
      // E7 サビのスポットライト: 盤と絵の上、字・波形・粒の下
      const k = spot(g, s, T, O, SP), Tt = spotInk(T, k);
      spotSheen(g, cx, cy, RD, s);
      g.fillStyle = X.phTitle ? T.off : T.ink; fitTitle(g, X, G.title[1], G.wave[1] - G.tx); txt(g, X.title, G.tx - 2, G.title[0], m.ap(1));
      namesEn(g, G.tx, G.names[0], G.names[1], Tt, m.ap(2), X);
      shiftBars(g, s, G.wave[0], G.wave[1], G.wave[2], G.wave[3], G.wave[4], Tt, m.wv, G.wave[5] || 3, O);
      g.save(); g.globalAlpha = m.ap(3); icons(g, G.icon[0], G.wave[2], G.icon[1], T.ink, s.playing);
      g.fillStyle = Tt.sub; g.font = `400 ${G.time[1]}px ${UI}`; g.textAlign = 'right'; g.fillText(timeStr(s), G.wave[1], G.time[0]); g.restore();
      g.save(); g.globalAlpha = m.dustK; dust(g, W, H, s, T.dust, dustOpt(s, O)); g.restore();
    };
    fn.slots = (O) => [{ kind: 'art', rect: G.art, rot: 0 }, ...labSlot(O, ...G.disc)];
    fn.discAt = G.disc;
    return fn;
  }

  /* ================= C 波形が盤を回る(16:9・1:1・9:16 は数字だけ変える) ================= */
  /* 盤は左で切れるが、ラベルは丸ごと見せる(盤の中心を左から 1 割ほど内側に)。弧は上下 72° まで(両端が画面で切れないように)。
     G.over = 波形の弧をプリントに重ねる(C9)。そのときは盤をプリントの下にもぐらせ、プリントの上の棒は白に薄い影 */
  function makeC(G) {
    const [cx, cy, RD] = G.disc, [pcx, pcy, pw, ph, rot] = G.art, SPAN = Math.PI * 0.8, FR = 14, [lw, amp, gap = 22, base = 6] = G.bar;
    const printPath = (g) => { g.save(); g.translate(pcx, pcy); g.rotate(rot); g.rect(-pw / 2 - FR, -ph / 2 - FR, pw + FR * 2, ph + FR * 2); g.restore(); };
    // 盤の外の弧に放射状の棒(上から下へ進む)。photo = 写真の上の棒
    function bars(g, s, T, m, photo, O) {
      const P = s.peaks || NOPEAK, N = 96, B = [], cap = G.over ? 1.4 : 9;   // C9 は絵に重なるので伸びを 4 割までに
      for (let i = 0; i < N; i++) {
        const f = (i + 0.5) / N; if (f > m.wv) break;
        const a = -SPAN / 2 + f * SPAN, r0 = RD + gap;   // 伸びは外向きだけ(盤とのすき間は保つ)
        B.push([Math.cos(a), Math.sin(a), r0, r0 + (base + peakN(P, i, N) * amp) * Math.min(cap, wmul(s, O, i, N)), f]);
      }
      const line = ([c, sn, r0, r1]) => { g.beginPath(); g.moveTo(c * r0, sn * r0); g.lineTo(c * r1, sn * r1); g.stroke(); };
      g.save(); g.translate(cx, cy); g.lineCap = 'round';
      if (photo) { g.lineWidth = lw + 4; g.strokeStyle = 'rgba(0,0,0,.3)'; B.forEach(line); }
      g.lineWidth = lw;
      for (const b of B) { g.strokeStyle = b[4] < s.p ? mixc(T.wa || T.c1, T.wb || T.c2, b[4]) : photo ? 'rgba(255,255,255,.62)' : T.off; line(b); }
      g.restore();
    }
    const fn = function (g, W, H, s, R, T0, O) {
      const T = themeOf(T0, O), m = mo(s, O), X = tx(O), pic = R.art; g.fillStyle = T.bg; g.fillRect(0, 0, W, H);
      const SP = spotGeo(W, H, pcx, pcy, Math.hypot(pw + FR * 2, ph + FR * 2) / 2 * 1.1, cx, cy, RD * 0.33, O, T,   // E7 の輪はプリントの真ん中
        [[G.title[0] - 12, G.title[1] - G.title[2], G.title[0] + G.title[3] + 12, G.title[1] + G.title[2] * 0.3], [G.names[0] - 12, G.names[1] - G.names[2] * 1.1, G.foot[0] + 12, G.names[1] + G.names[2] * 0.4]]);   // 題と、名前・時間の行
      ground(g, W, H, s, T, O, cx, cy, RD);
      spotShadow(g, s, O, SP, (gg) => gg.arc(cx, cy, RD, 0, TAU), T.bg);
      discOf(g, cx, cy, RD, m.ang(0), s, labelOf(R, T, O), 'C' + G.key, T, O);
      // 白いふちの写真プリント(少し傾ける)。E3 縁の脈: 拍のあと 0.3 秒、ふちの外に細い線が 6px 広がって消える
      if (m.ap(0) > 0) { g.save(); g.globalAlpha = m.ap(0); spotShadow(g, s, O, SP, (gg) => printPath(gg), '#fbfbf9'); g.restore(); }
      g.save(); g.translate(pcx, pcy); g.rotate(rot); art(g, pic && pic.img, -pw / 2, -ph / 2, pw, ph, m.ap(0), 1 + 0.04 * s.p, pic ? pic.fx : 0.5, pic ? pic.fy : 0.5, FR);
      const o = FX(O).edge && s.t >= 1 / FPS ? rx(s).on[0] : null, k0 = W / 1280;
      if (o && o.dt < 0.3) { const u = o.dt / 0.3, e = FR + (2 + 6 * u) * k0 * 1.4; g.strokeStyle = rgba(T.ink, (0.55 * (1 - u) * (0.5 + 0.5 * o.v)).toFixed(3)); g.lineWidth = 1.5 * k0; g.strokeRect(-pw / 2 - e, -ph / 2 - e, pw + e * 2, ph + e * 2); }
      g.restore();
      // E7 サビの灯り: 盤とプリントの上、波形・字・粒の下
      const outside = (gg) => { gg.beginPath(); gg.rect(0, 0, W, H); printPath(gg); gg.clip('evenodd'); };
      const k = spot(g, s, T, O, SP), Tt = spotInk(T, k);
      spotSheen(g, cx, cy, RD, s, G.over ? outside : null);
      if (G.over) {
        g.save(); outside(g); bars(g, s, Tt, m, false, O); g.restore();                                     // プリントの外: 地の色の棒
        g.save(); g.beginPath(); printPath(g); g.clip(); bars(g, s, Tt, m, true, O); g.restore();           // プリントの上: 白い棒
      } else bars(g, s, Tt, m, false, O);
      g.fillStyle = X.phTitle ? T.off : T.ink; fitTitle(g, X, G.title[2], G.title[3]); txt(g, X.title, G.title[0], G.title[1], m.ap(1));
      namesEn(g, G.names[0], G.names[1], G.names[2], Tt, m.ap(2), X);
      // 印と時間は名前と同じ行の右端(G.foot = [右端, 字の下の線, 字の大きさ])
      const [fr, fy, fz] = G.foot, ts = timeStr(s), iz = fz * 0.62;
      g.save(); g.globalAlpha = m.ap(3); g.fillStyle = Tt.sub; g.font = `400 ${fz}px ${UI}`; g.textAlign = 'right'; g.fillText(ts, fr, fy);
      icons(g, fr - g.measureText(ts).width - fz * 1.1 - iz * 2.9, fy - fz * 0.34, iz, T.ink, s.playing); g.restore();
      g.save(); g.globalAlpha = m.dustK; dust(g, W, H, s, T.dust, dustOpt(s, O)); g.restore();
    };
    fn.slots = (O) => [{ kind: 'art', rect: [pcx - pw / 2, pcy - ph / 2, pw, ph], rot }, ...labSlot(O, cx, cy, RD)];
    fn.discAt = G.disc;
    return fn;
  }

  /* 組み方 × 形。数字は見本 12 のまま */
  const LAYOUTS = [
    { id: 'A', design: 'A', ratio: '16:9', w: 1280, h: 720, draw: makeA({ key: 'w', disc: [150, 430, 400], art: [500, 50, 720, 470], tx: 560, title: [584, 46], names: [620, 20], time: [620, 16], wave: [572, 1220, 664, 40, 110], icon: [528, 9] }) },
    { id: 'A1', design: 'A', ratio: '1:1', w: 1080, h: 1080, draw: makeA({ key: 's', disc: [120, 600, 420], art: [470, 110, 540, 540], tx: 580, title: [748, 56], names: [792, 26], time: [792, 20], wave: [596, 1010, 880, 50, 76, 4], icon: [542, 10] }) },
    { id: 'A9', design: 'A', ratio: '9:16', w: 1080, h: 1920, draw: makeA({ key: 'v', disc: [40, 1500, 560], art: [280, 240, 740, 1000], tx: 640, title: [1362, 68], names: [1420, 26], time: [1580, 24], wave: [714, 1020, 1510, 56, 46, 4], icon: [664, 11] }) },
    { id: 'C', design: 'C', ratio: '16:9', w: 1280, h: 720, draw: makeC({ key: 'w', disc: [116, 360, 286], art: [880, 360, 640, 460, -0.035], title: [556, 78, 46, 660], names: [558, 664, 22], foot: [1210, 664, 16], bar: [4, 40] }) },
    { id: 'C1', design: 'C', ratio: '1:1', w: 1080, h: 1080, draw: makeC({ key: 's', disc: [104, 560, 256], art: [734, 556, 540, 430, -0.035], title: [450, 282, 56, 580], names: [452, 846, 26], foot: [1018, 846, 20], bar: [4, 40] }) },
    { id: 'C9', design: 'C', ratio: '9:16', w: 1080, h: 1920, draw: makeC({ key: 'v', disc: [150, 990, 400], art: [667, 970, 680, 1060, -0.035], title: [318, 370, 84, 690], names: [320, 1602, 32], foot: [1028, 1602, 24], bar: [6, 50, 24, 8], over: true }) }
  ];
  const layoutOf = (design, ratio) => LAYOUTS.find((L) => L.design === design && L.ratio === ratio) || LAYOUTS[1];

  window.TuneDraw = { LAYOUTS, THEMES, layoutOf, themeOf, spotLayers, fmt, clamp, mixh, contrast, FPS };
})();
