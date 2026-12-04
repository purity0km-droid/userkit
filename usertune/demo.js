/* usertune の見本(TuneDemo)。「見本を見る」のときだけ使う、このページの中で合成した曲と、canvas で描いた架空の写真。
   見本のままは書き出せない(自分の曲を選ぶと消える)。作り方は見本 12(.tmp/song-mock/engine.js)のまま */
(() => {
  'use strict';
  /* デモの曲: 86bpm・Cmaj7-Am7-Fmaj7-G6 のやわらかい和音と、軽い打ち込み。16 小節(約 45 秒)で、
     前奏 2 小節 → A メロ 6 小節(3 小節目からキック・5 小節目から裏のハイハット)→ サビ 5 小節(約 22〜36 秒。フィルタが開き、
     ハイハットは 8 分・2 拍 4 拍に手拍子・旋律に 1 オクターブ上を重ねる)→ 後奏 3 小節(太鼓なし) */
  async function song() {
    const sr = 44100, sec = 45, oc = new OfflineAudioContext(2, sr * sec, sr);
    const beat = 60 / 86, bar = beat * 4, C0 = 8 * bar, C1 = 13 * bar;
    let seed = 20261204; const rand = () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296);   // 何度作っても同じ音
    const bus = oc.createGain(), lp = oc.createBiquadFilter(); lp.type = 'lowpass';
    bus.gain.setValueAtTime(0.55, 0); bus.gain.setValueAtTime(0.55, C0 - 0.05); bus.gain.linearRampToValueAtTime(0.72, C0 + 0.2); bus.gain.setValueAtTime(0.72, C1 - 0.05); bus.gain.linearRampToValueAtTime(0.5, C1 + 0.4);
    lp.frequency.setValueAtTime(2600, 0); lp.frequency.setValueAtTime(2600, C0 - 0.05); lp.frequency.linearRampToValueAtTime(5600, C0 + 0.3); lp.frequency.setValueAtTime(5600, C1 - 0.05); lp.frequency.linearRampToValueAtTime(2200, C1 + 0.6);
    bus.connect(lp); lp.connect(oc.destination);
    const chords = [[48, 55, 59, 64, 67], [45, 52, 55, 60, 64], [41, 48, 52, 57, 64], [43, 50, 55, 59, 64]];
    const hz = (m) => 440 * Math.pow(2, (m - 69) / 12);
    const noise = (t, len, type, f, gain) => {
      const n = oc.createBufferSource(), nb = oc.createBuffer(1, Math.floor(sr * len), sr), d = nb.getChannelData(0);
      for (let i = 0; i < d.length; i++) d[i] = (rand() * 2 - 1) * Math.pow(1 - i / d.length, 2);
      n.buffer = nb; const fl = oc.createBiquadFilter(); fl.type = type; fl.frequency.value = f;
      const g = oc.createGain(); g.gain.value = gain; n.connect(fl); fl.connect(g); g.connect(oc.destination); n.start(t);
    };
    for (let b = 0; b < 16; b++) {
      const ch = chords[b % 4], t = b * bar, cho = b >= 8 && b < 13, out = b >= 13;
      ch.forEach((m, i) => {
        for (const det of [-4, 4]) {
          const o = oc.createOscillator(), g = oc.createGain(), v = (i === 0 ? 0.09 : 0.022) * (out ? 0.7 : 1);
          o.type = i === 0 ? 'triangle' : 'sawtooth'; o.frequency.value = hz(m); o.detune.value = det;
          g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(v, t + 0.35);
          g.gain.setValueAtTime(v, t + bar - 0.3); g.gain.linearRampToValueAtTime(0, t + bar + 0.1);
          o.connect(g); g.connect(bus); o.start(t); o.stop(t + bar + 0.15);
        }
      });
      // 旋律(ペンタトニックで、小節ごとに決まった並び)。サビは 1 オクターブ上を重ねる
      const mel = [[76, 74, 72, 74], [72, 69, 67, 69], [69, 72, 74, 76], [74, 71, 67, 71]][b % 4];
      mel.forEach((m, k) => {
        const tt = t + k * beat + (k % 2 ? beat * 0.5 : 0);
        for (const [mm, v] of cho ? [[m, 0.12], [m + 12, 0.05]] : [[m, out ? 0.08 : 0.12]]) {
          const o = oc.createOscillator(), g = oc.createGain(); o.type = 'sine'; o.frequency.value = hz(mm);
          g.gain.setValueAtTime(0, tt); g.gain.linearRampToValueAtTime(v, tt + 0.01); g.gain.exponentialRampToValueAtTime(0.001, tt + beat * 1.4);
          o.connect(g); g.connect(bus); o.start(tt); o.stop(tt + beat * 1.5);
        }
      });
      if (out) continue;
      for (let k = 0; k < 4; k++) {
        const tk = t + k * beat;
        if (b >= 2 && (k === 0 || k === 2 || (cho && k === 3))) {   // キック(サビは 4 拍目にも)
          const o = oc.createOscillator(), g = oc.createGain();
          o.frequency.setValueAtTime(110, tk); o.frequency.exponentialRampToValueAtTime(42, tk + 0.18);
          g.gain.setValueAtTime(cho ? 0.62 : 0.55, tk); g.gain.exponentialRampToValueAtTime(0.001, tk + 0.32);
          o.connect(g); g.connect(oc.destination); o.start(tk); o.stop(tk + 0.35);
        }
        if (cho) { noise(tk, 0.05, 'highpass', 7000, 0.07); noise(tk + beat / 2, 0.06, 'highpass', 7000, 0.11); if (k % 2) noise(tk, 0.16, 'bandpass', 1500, 0.32); }   // 8 分のハイハットと手拍子
        else if (b >= 4) noise(tk + beat / 2, 0.06, 'highpass', 7000, 0.08);   // 裏のハイハット
      }
    }
    return oc.startRendering();
  }

  /* 架空の写真(見本のためだけに canvas で描く)。night = 夜の街の灯り(大きな絵)・dawn = 夜明けの海(ラベルの絵) */
  function rnd(seed) { let s = seed >>> 0; return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296); }
  function photo(kind, w, h) {
    const c = document.createElement('canvas'); c.width = w; c.height = h; const g = c.getContext('2d'), r = rnd(kind.length * 977 + w);
    if (kind === 'night') {
      const sky = g.createLinearGradient(0, 0, 0, h); sky.addColorStop(0, '#141a2e'); sky.addColorStop(0.6, '#2b2440'); sky.addColorStop(1, '#3d2a35');
      g.fillStyle = sky; g.fillRect(0, 0, w, h);
      for (let i = 0; i < 70; i++) {
        const x = r() * w, y = h * 0.35 + r() * h * 0.6, rad = 12 + r() * 46, hue = [38, 28, 200, 330, 48][i % 5];
        const gr = g.createRadialGradient(x, y, 0, x, y, rad); gr.addColorStop(0, `hsla(${hue},85%,72%,${0.35 + r() * 0.4})`); gr.addColorStop(0.7, `hsla(${hue},80%,60%,${0.12 + r() * 0.1})`); gr.addColorStop(1, 'hsla(0,0%,0%,0)');
        g.fillStyle = gr; g.beginPath(); g.arc(x, y, rad, 0, 7); g.fill();
      }
    } else {
      const sky = g.createLinearGradient(0, 0, 0, h); sky.addColorStop(0, '#9fb3c8'); sky.addColorStop(0.45, '#f1d2b8'); sky.addColorStop(0.62, '#f6e3cf'); sky.addColorStop(0.63, '#7f95a8'); sky.addColorStop(1, '#45586b');
      g.fillStyle = sky; g.fillRect(0, 0, w, h);
      const sun = g.createRadialGradient(w * 0.62, h * 0.6, 0, w * 0.62, h * 0.6, w * 0.5); sun.addColorStop(0, 'rgba(255,240,215,.95)'); sun.addColorStop(0.15, 'rgba(255,214,170,.5)'); sun.addColorStop(1, 'rgba(255,200,160,0)');
      g.fillStyle = sun; g.fillRect(0, 0, w, h);
      for (let i = 0; i < 260; i++) { const y = h * 0.64 + r() * h * 0.36, x = r() * w; g.fillStyle = `rgba(255,236,210,${0.06 + r() * 0.22 * (1 - (y - h * 0.63) / (h * 0.4))})`; g.fillRect(x, y, 10 + r() * 60, 1.5); }
    }
    return c;
  }
  /** 見本の一式: 曲(AudioBuffer)・絵({ img, fx, fy })・字 */
  let made = null;
  function get() {
    if (!made) made = song().then((buf) => ({
      buf, name: 'デモの曲（このページの中で合成した音）',
      art: { img: photo('night', 900, 1100), fx: 0.5, fy: 0.6 },
      label: { img: photo('dawn', 1600, 900), fx: 0.62, fy: 0.5 },
      text: { title: 'White Morning', n1: 'Akari', n2: 'Minato' }
    })).catch((e) => { made = null; throw e; });
    return made;
  }
  window.TuneDemo = { get };
})();
