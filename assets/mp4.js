/* userkit 共通: 動画(MP4)を作る(usercard・usermix・usermovie・usertune が使う)。
   1 コマずつ描いた canvas を WebCodecs の H.264 で圧縮し、MP4 にまとめる。実時間で録らないので、重い端末でもコマ落ちしない。
   Mp4.encode({ width, height, fps, count, frame(i) → canvas, onProgress(0〜1) }) → Blob(video/mp4)。width・height は偶数にする。
   足せる物(usertune。どれも無くてよい):
     bitrate = 映像のビットレート(既定 8 Mbps)・keyEvery = 何コマごとに区切りのコマ(キーフレーム)を置くか(既定 1 秒)・keyFrame(i) → true でそのコマも区切りにする・
     audio = { sampleRate, channels, frames(長さ。音のコマの数), read(始め, 数) → Float32Array(チャンネルごとに続けて並べた planar), bitrate } → AAC の音の track を入れる・
     cover = JPEG か PNG の Blob(表紙の絵。moov/udta の covr)・cancelled() → true でやめる(name が 'AbortError' の例外)。
   中身は 1 秒ごとに「映像の塊 → 同じ間の音の塊」の順に並べ、8 MB ずつ Blob にためる(長い動画でも 1 本の配列にまとめない)。moov は頭に置く */
(function () {
  'use strict';

  const supported = () => !!(window.VideoEncoder && window.VideoFrame);
  // 間を空ける(setTimeout と違い、別のタブを見ている間も 1 秒ごとに間引かれない)
  const yieldTask = () => new Promise((res) => { const ch = new MessageChannel(); ch.port1.onmessage = () => res(); ch.port2.postMessage(0); });
  const AAC_FRAME = 1024;   // AAC-LC の 1 つの塊の音のコマの数

  /**
   * 使える H.264 の設定を探す。水準(level)は 1 コマの大きさから選ぶ(4.0 は 1920×1080 まで、5.0・5.1 はそれより大きいコマ)。
   * B フレームの無い Constrained Baseline を先に試す(MP4 に表示の順の表を書かずに済む)
   */
  async function pickCodec(w, h, fps, bitrate) {
    const mbs = Math.ceil(w / 16) * Math.ceil(h / 16);
    const levels = ['28', '32', '33'].filter((lv, i) => mbs <= [8192, 22080, 36864][i]);
    for (const lv of levels) {
      for (const pf of ['42e0', '4d00', '6400']) {
        const cfg = { codec: `avc1.${pf}${lv}`, width: w, height: h, bitrate, framerate: fps, avc: { format: 'avc' } };
        try { if ((await VideoEncoder.isConfigSupported(cfg)).supported) return cfg; } catch (e) { /* 次を試す */ }
      }
    }
    return null;
  }
  /** AAC(音)の設定。作れなければ null */
  async function aacConfig(sampleRate, channels, bitrate) {
    if (!window.AudioEncoder || !window.AudioData || !AudioEncoder.isConfigSupported) return null;
    const cfg = { codec: 'mp4a.40.2', sampleRate, numberOfChannels: channels, bitrate: bitrate || 192000 };
    try { return (await AudioEncoder.isConfigSupported(cfg)).supported ? cfg : null; } catch (e) { return null; }
  }
  const abortErr = () => { const e = new Error('cancelled'); e.name = 'AbortError'; return e; };
  const bytesOf = (d) => (ArrayBuffer.isView(d) ? new Uint8Array(d.buffer, d.byteOffset, d.byteLength).slice() : new Uint8Array(d).slice());

  /** 音を AAC にする。返り値 { cfg, desc(AudioSpecificConfig), samples: [Uint8Array] } */
  async function encodeAudio(au, cancelled) {
    const cfg = await aacConfig(au.sampleRate, au.channels, au.bitrate);
    if (!cfg) throw new Error('このブラウザでは音を入れられません（AAC を作れません）。新しい Chrome・Edge でお試しください');
    const samples = [];
    let desc = null, fail = null;
    const enc = new AudioEncoder({
      output: (chunk, meta) => {
        const dc = meta && meta.decoderConfig && meta.decoderConfig.description;
        if (dc) desc = bytesOf(dc);
        const buf = new Uint8Array(chunk.byteLength);
        chunk.copyTo(buf);
        samples.push(buf);
      },
      error: (e) => { fail = e; }
    });
    enc.configure(cfg);
    try {
      const sr = au.sampleRate, step = sr;   // 1 秒ずつ渡す
      for (let o = 0; o < au.frames; o += step) {
        if (fail) throw fail;
        if (cancelled && cancelled()) throw abortErr();
        const n = Math.min(step, au.frames - o);
        enc.encode(new AudioData({ format: 'f32-planar', sampleRate: sr, numberOfFrames: n, numberOfChannels: au.channels, timestamp: Math.round(o * 1e6 / sr), data: au.read(o, n) }));
        while (enc.encodeQueueSize > 2 && !fail) await yieldTask();
        if (o % (step * 20) === 0) await yieldTask();
      }
      await enc.flush();
    } finally {
      if (enc.state !== 'closed') enc.close();
    }
    if (fail) throw fail;
    if (!desc || !samples.length) throw new Error('音を作れませんでした');
    return { cfg, desc, samples };
  }

  /** mdat の中身を書きためる。8 MB ごとに Blob にする(大きな配列を持ち続けない) */
  function writer() {
    let pend = [], pendN = 0, pos = 0;
    const parts = [];
    const flush = () => { if (pend.length) { parts.push(new Blob(pend)); pend = []; pendN = 0; } };
    return {
      add(u8) { pend.push(u8); pendN += u8.length; pos += u8.length; if (pendN >= 8 * 1048576) flush(); },
      get pos() { return pos; },
      done() { flush(); return parts; }
    };
  }

  async function encode(o) {
    if (!supported()) throw new Error('このブラウザでは動画を作れません（WebCodecs が使えません）。新しい Chrome・Edge・Safari でお試しください');
    const { width: w, height: h, fps, count: N } = o, keyEvery = o.keyEvery || fps, cancelled = o.cancelled;
    const cfg = await pickCodec(w, h, fps, o.bitrate || 8e6);
    if (!cfg) throw new Error('このブラウザでは H.264 の動画を作れません');
    // 音は先にまとめて作る(小さい。192 kbps で 10 分 14 MB ほど)。映像の 1 秒ごとに、同じ間の音を後ろへ並べる
    const aud = o.audio ? await encodeAudio(o.audio, cancelled) : null;
    const cover = o.cover ? new Uint8Array(await o.cover.arrayBuffer()) : null;
    const W = writer(), V = { sizes: [], keys: [], chunks: [] }, A = { sizes: [], chunks: [] };
    let aNext = 0;
    const pending = [];
    let desc = null, fail = null, lastTs = -1, outN = 0;
    /** 映像の塊(n コマ)と、その終わりまでの音を書く。end = 終わり(秒。null なら残りの音を全部) */
    const put = (n, end) => {
      const list = pending.splice(0, n);
      if (list.length) V.chunks.push([W.pos, list.length]);
      for (const c of list) { W.add(c.buf); V.sizes.push(c.buf.length); V.keys.push(c.key); }
      if (!aud) return;
      const lim = end == null ? aud.samples.length : Math.min(aud.samples.length, Math.ceil(end * o.audio.sampleRate / AAC_FRAME));
      if (lim <= aNext) return;
      A.chunks.push([W.pos, lim - aNext]);
      for (; aNext < lim; aNext++) { const b = aud.samples[aNext]; W.add(b); A.sizes.push(b.length); aud.samples[aNext] = null; }
    };
    const enc = new VideoEncoder({
      output: (chunk, meta) => {
        const dc = meta && meta.decoderConfig && meta.decoderConfig.description;
        if (dc) desc = bytesOf(dc);
        if (chunk.timestamp <= lastTs) fail = fail || new Error('動画を作れませんでした（コマの順が入れ替わる圧縮でした）');
        lastTs = chunk.timestamp;
        const buf = new Uint8Array(chunk.byteLength);
        chunk.copyTo(buf);
        pending.push({ buf, key: chunk.type === 'key' });
        outN++;
      },
      error: (e) => { fail = e; }
    });
    enc.configure(cfg);
    let written = 0;
    try {
      for (let i = 0; i < N; i++) {
        if (fail) throw fail;
        if (cancelled && cancelled()) throw abortErr();
        const src = await o.frame(i);
        const vf = new VideoFrame(src, { timestamp: Math.round(i * 1e6 / fps), duration: Math.round(1e6 / fps) });
        enc.encode(vf, { keyFrame: i % keyEvery === 0 || !!(o.keyFrame && o.keyFrame(i)) });
        vf.close();
        while (enc.encodeQueueSize > 2 && !fail) await yieldTask();
        while (pending.length >= fps) { put(fps, (written + fps) / fps); written += fps; }
        if (o.onProgress) o.onProgress((i + 1) / N);
        await yieldTask();
      }
      await enc.flush();
    } finally {
      if (enc.state !== 'closed') enc.close();
    }
    if (fail) throw fail;
    if (!desc || outN !== N) throw new Error('動画を作れませんでした');
    while (pending.length) { const n = Math.min(fps, pending.length); put(n, pending.length > n ? (written + n) / fps : null); written += n; }
    if (aud && aNext < aud.samples.length) put(0, null);
    const parts = W.done();
    if (W.pos + 8 > 0xffffffff) throw new Error('動画が大きすぎます（4 GB を超えます）。短くするか、画質を下げてください');
    const tracks = { v: { sizes: V.sizes, keys: V.keys, chunks: V.chunks, avcC: desc, w, h, fps } };
    if (aud) tracks.a = { sizes: A.sizes, chunks: A.chunks, asc: aud.desc, sr: o.audio.sampleRate, ch: o.audio.channels, frames: o.audio.frames, bitrate: aud.cfg.bitrate };
    const head = moovFor(tracks, cover, W.pos);
    return new Blob([head, ...parts], { type: 'video/mp4' });
  }

  /* ---- MP4 の箱 ---- */
  const u16 = (v) => [(v >> 8) & 255, v & 255];
  const u32 = (v) => [(v >>> 24) & 255, (v >>> 16) & 255, (v >>> 8) & 255, v & 255];
  const str = (s) => [...s].map((ch) => ch.charCodeAt(0));
  const zeros = (n) => new Array(n).fill(0);
  /** 数の並び → 4 バイトずつの Uint8Array(表が長くても 1 バイトずつの配列にしない) */
  const u32s = (arr) => { const b = new Uint8Array(arr.length * 4), dv = new DataView(b.buffer); for (let i = 0; i < arr.length; i++) dv.setUint32(i * 4, arr[i]); return b; };
  const cat = (parts) => {
    const list = [];
    const walk = (p) => {
      if (p instanceof Uint8Array) list.push(p);
      else if (Array.isArray(p)) { if (p.every((x) => typeof x === 'number')) list.push(Uint8Array.from(p)); else p.forEach(walk); }
      else if (typeof p === 'number') list.push(Uint8Array.of(p));
    };
    walk(parts);
    const out = new Uint8Array(list.reduce((s, p) => s + p.length, 0));
    let off = 0;
    for (const p of list) { out.set(p, off); off += p.length; }
    return out;
  };
  const box = (type, ...parts) => { const body = cat(parts); return cat([u32(body.length + 8), str(type), body]); };
  const full = (type, ver, flags, ...parts) => box(type, [ver, (flags >> 16) & 255, (flags >> 8) & 255, flags & 255], ...parts);
  const matrix = [u32(0x10000), u32(0), u32(0), u32(0), u32(0x10000), u32(0), u32(0), u32(0), u32(0x40000000)];
  /** 塊の表(stsc: 同じコマ数の塊が続く所は 1 行に)と位置(stco) */
  function chunkBoxes(chunks, base) {
    const rows = [];
    chunks.forEach(([, n], i) => { if (!rows.length || rows[rows.length - 1][1] !== n) rows.push([i + 1, n, 1]); });
    return [full('stsc', 0, 0, u32(rows.length), u32s(rows.flat())), full('stco', 0, 0, u32(chunks.length), u32s(chunks.map(([off]) => off + base)))];
  }
  /* 記述子(esds の中)。長さは 1 バイト(どれも 127 バイトより短い) */
  const descr = (tag, ...parts) => { const body = cat(parts); return cat([tag, body.length, body]); };

  function videoTrak(t, base, durMs) {
    const { sizes, keys, w, h: ht, fps } = t, N = sizes.length, TS = fps * 1000;
    const keyNos = []; keys.forEach((k, i) => { if (k) keyNos.push(i + 1); });
    return box('trak',
      full('tkhd', 0, 3, u32(0), u32(0), u32(1), u32(0), u32(durMs), zeros(8), u16(0), u16(0), u16(0), u16(0), matrix, u32(w * 65536), u32(ht * 65536)),
      box('mdia',
        full('mdhd', 0, 0, u32(0), u32(0), u32(TS), u32(N * 1000), u16(0x55c4), u16(0)),
        full('hdlr', 0, 0, u32(0), str('vide'), zeros(12), str('VideoHandler'), [0]),
        box('minf',
          full('vmhd', 0, 1, zeros(8)),
          box('dinf', full('dref', 0, 0, u32(1), full('url ', 0, 1))),
          box('stbl',
            full('stsd', 0, 0, u32(1), box('avc1', zeros(6), u16(1), zeros(16), u16(w), u16(ht), u32(0x480000), u32(0x480000), u32(0), u16(1), zeros(32), u16(0x18), u16(0xffff), box('avcC', t.avcC))),
            full('stts', 0, 0, u32(1), u32(N), u32(1000)),
            full('stss', 0, 0, u32(keyNos.length), u32s(keyNos)),
            ...chunkBoxes(t.chunks, base),
            full('stsz', 0, 0, u32(0), u32(N), u32s(sizes))))));
  }
  function audioTrak(t, base, durMs) {
    const { sizes, sr, ch } = t, N = sizes.length;
    const esds = full('esds', 0, 0, descr(0x03, u16(2), 0,
      descr(0x04, 0x40, 0x15, [0, 0, 0], u32(t.bitrate), u32(t.bitrate), descr(0x05, t.asc)),
      descr(0x06, 0x02)));
    return box('trak',
      full('tkhd', 0, 3, u32(0), u32(0), u32(2), u32(0), u32(durMs), zeros(8), u16(0), u16(1), u16(0x0100), u16(0), matrix, u32(0), u32(0)),
      // 編集の表: 音の長さ(範囲の長さ)だけを見せる(最後の塊の余りを鳴らさない)
      box('edts', full('elst', 0, 0, u32(1), u32(durMs), u32(0), u16(1), u16(0))),
      box('mdia',
        full('mdhd', 0, 0, u32(0), u32(0), u32(sr), u32(N * AAC_FRAME), u16(0x55c4), u16(0)),
        full('hdlr', 0, 0, u32(0), str('soun'), zeros(12), str('SoundHandler'), [0]),
        box('minf',
          full('smhd', 0, 0, u16(0), u16(0)),
          box('dinf', full('dref', 0, 0, u32(1), full('url ', 0, 1))),
          box('stbl',
            full('stsd', 0, 0, u32(1), box('mp4a', zeros(6), u16(1), zeros(8), u16(ch), u16(16), u16(0), u16(0), u32(sr * 65536), esds)),
            full('stts', 0, 0, u32(1), u32(N), u32(AAC_FRAME)),
            ...chunkBoxes(t.chunks, base),
            full('stsz', 0, 0, u32(0), u32(N), u32s(sizes))))));
  }
  /** 表紙の絵(iTunes の形: udta/meta/ilst/covr/data。型 13 = JPEG・14 = PNG) */
  function udta(cover) {
    const png = cover[0] === 0x89 && cover[1] === 0x50;
    return box('udta', full('meta', 0, 0,
      full('hdlr', 0, 0, u32(0), str('mdir'), str('appl'), zeros(8), [0]),
      box('ilst', box('covr', box('data', u32(png ? 14 : 13), u32(0), cover)))));
  }
  /** ftyp・moov・mdat の見出し。mdat の中身の位置は、この 3 つの後ろ(mdatLen = 中身の長さ) */
  function moovFor(tracks, cover, mdatLen) {
    const v = tracks.v, a = tracks.a;
    const vMs = Math.round(v.sizes.length * 1000 / v.fps), aMs = a ? Math.round(a.frames * 1000 / a.sr) : 0, durMs = Math.max(vMs, aMs);
    const ftyp = box('ftyp', str('isom'), u32(0x200), str('isomiso2avc1mp41'));
    const moov = (base) => box('moov',
      full('mvhd', 0, 0, u32(0), u32(0), u32(1000), u32(durMs), u32(0x10000), u16(0x100), zeros(10), matrix, zeros(24), u32(a ? 3 : 2)),
      videoTrak(v, base, vMs),
      a ? audioTrak(a, base, aMs) : [],
      cover ? udta(cover) : []);
    const base = ftyp.length + moov(0).length + 8;   // 中身の位置は ftyp・moov・mdat の見出しの後
    return cat([ftyp, moov(base), u32(mdatLen + 8), str('mdat')]);
  }

  window.Mp4 = { supported, encode, aacConfig };
})();
