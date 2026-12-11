/* talklog collector — zeta のトーク画面で動き、表示された発言を集めて HTML ファイルに書き出す
 *
 * 使い方: ブックマークレット / ユーザースクリプトから読み込む(talklog のページに手順あり)
 *   - window.__talklogAuto = true を立ててから読み込むと、すぐにパネルを開く(ブックマークレット)
 *   - 立てずに読み込むと、トーク画面に小さな起動ボタンだけを出す(ユーザースクリプト)
 *
 * しくみ:
 *   zeta のトークは「見えている範囲だけ DOM に置く」作り(仮想リスト)なので、
 *   スクロールしながら何度も読み取り、見えていた並びの重なりを手がかりにつなぎ合わせる。
 *   読み取った内容はこの端末の中だけで扱い、どこにも送信しない。
 *
 * zeta 固有の目印(画面の作りが変わったらここを直す):
 *   2026-11 から、トーク画面は別オリジンの iframe(https://frame.pingpong.ai/v1/index.html。2026-12-12 から Web は /v2/)の中にある。
 *   ブックマークレットは iframe の中に届かないので、ユーザースクリプトで iframe の中でも動かす。
 *   iframe の中ではファイルを保存できない(sandbox に allow-downloads が無い)ので、書き出した HTML は
 *   親のページ(zeta-ai.io)で動いている同じスクリプトに MessageChannel で渡して保存してもらう(saveViaHost / hostListen)。
 *
 *   iframe の中(今の画面):
 *     1件の塊   … [role="log"] の中の [data-index][data-key](キーは message-<id>。送った直後は別の id)
 *     文        … .chat(吹き出し・地の文・インフォボックスの行。マークダウンは中に p / em / strong)
 *     左右      … 右(自分)は外枠に ml-auto / items-end / self-end。左は名前 .caption1 が文の近く(前)にある。どちらも無ければ地の文
 *     プラグインの札 … 夢の札(☾ 〜の夢 と「のぞく」のボタン)などは文の後ろに付き、.caption1 を含む。名前とみなさない
 *     夢のパネル … 「のぞく」で開く層。見出しに戻るボタンと [data-dream="moon"]、本文は p[data-dream="paragraph"]、下に前・次のボタンと「1 / 3」
 *     インフォボックス … 行が .chat > span.font-bold(ラベル) + span(値)。閉じていると .text-ellipsis の1行(押すと開く)
 *     再生成候補 … 横にずらして並ぶ。行の左右からはみ出した候補は拾わない
 *     トーク名  … 見出しの [data-testid="chat-header-profile"] .title16(.title16.truncate)。枠の v2 には見出しが無く、
 *                 親のページ(zeta-ai.io)の同じ見出しを、ページの talklog が読んで渡す(hostTitle → takeHostTitle。1.6.2)
 *   以前の画面(zeta-ai.io に直接あった頃。残しておく):
 *     1件の塊   … [data-key^="message-"] / [data-key^="local-reply-"](PC) , ChatMessage / Candidate
 *     吹き出し  … ChatBubbleContainer(発言) / NarratorBubble(地の文) / InfoBoxContent(インフォボックス)
 *     左右      … Left/RightContentView, Left/RightTextContent(Right = 自分)
 *     名前      … .caption1
 *     再生成候補 … Swiper(.swiper-slide)。表示中は .swiper-slide-active
 */
(function () {
  'use strict';
  var VER = '1.6.2';

  if (window.__talklog && window.__talklog.ver) {
    if (window.__talklogAuto) { window.__talklogAuto = false; window.__talklog.open(); }
    return;
  }

  /* ------------------------------------------------------------ 目印 */
  var SC = function (n) { return '[data-sentry-component="' + n + '"]'; };
  var SEL = {
    block: '[data-key^="message-"],[data-key^="local-reply-"],' + SC('ChatMessage') + ',' + SC('Candidate') + ',[role="log"] [data-index][data-key]',
    side: SC('RightContentView') + ',' + SC('RightTextContent') + ',' + SC('LeftContentView') + ',' + SC('LeftTextContent'),
    bubble: SC('ChatBubbleContainer') + ',' + SC('NarratorBubble'),
    info: SC('InfoBoxContent'),
    infoCollapsed: SC('InfoBoxCollapsedContent'),
    dice: SC('DiceRecordContent'),
    name: '.caption1',
    text: '.chat',
    old: '[data-sentry-component]'
  };
  // 行のキーのうち、発言でないもの(送信中・返答の途中・人物の選択・案内・区切り)。返答が終わると本物の行に置き換わる
  var NOT_MESSAGE = /^(pending-user-message|streaming-reply|player-character-select|first-guide|player-character-divider)$/;

  /* ------------------------------------------------------------ 集めたもの */
  var blocks = new Map();   // blockKey → { items:[{kind,name,right,body}], idx, local }
  var order = [];           // blockKey の並び(古い→新しい)
  /*
   * 覚える物(注意を確かめたこと・選んだ項目・前回の書き出しの終わり)の置き場(1.4.4)。
   * zeta のトークは別のサイト(frame.pingpong.ai)の枠の中にあり、枠の中では localStorage が使えないことがある(サードパーティ Cookie をブロックしているときなど。
   * 1.4.3 は開くたびに注意が出て、選んだ項目と前回の終わりも消えていた。2026-12-01 ユーザーの PC の Chrome)。
   * そこで枠の中では、zeta のページ(zeta-ai.io)で動いている talklog に預ける(memSync・hostMem)。やり取りはパネルを開いてからで、入れているだけでは何も送らない。
   * ページから返事が無いときは、今までどおり枠の localStorage を試す
   */
  var MEM_KEYS = ['userkit:talklog:opts', 'userkit:talklog:last', 'userkit:talklog:notice'];
  var mem = null;       // ページから受け取った値(キー → 文字列か null)。null のうちは枠の localStorage を使う
  var memPort = null;   // ページとの通り道(書き込みを送る)
  var memWait = null;   // 受け取り待ち(パネルを続けて開いても 1 回だけ)
  function localGet(k) { try { return localStorage.getItem(k); } catch (e) { return null; } }
  function localSet(k, v) { try { localStorage.setItem(k, v); } catch (e) { /* 覚えられない */ } }
  function memGet(k) { return mem ? mem[k] : localGet(k); }
  function memSet(k, v) {
    if (mem && memPort) {
      mem[k] = v;
      try { memPort.postMessage({ type: 'set', key: k, value: v }); return; } catch (e) { mem = null; memPort = null; }
    }
    localSet(k, v);
  }

  // 書き出す物の選択。夢は「のぞく」を talklog が押すので、初めは切っておく(1.4.3)。
  // インフォボックスを外すと、閉じた箱も押して開かない。選んだ物は上の置き場に覚える(覚えられない端末では毎回この初期値)
  // cont = 前回の続きから(前に書き出したトークは、そこまでで遡るのを止め、そこから後を書き出す。1.4.3)
  var OPTS_KEY = 'userkit:talklog:opts';
  // msg = メッセージの中身(利用者が開いたスマホの画面を読む。1.4.6)。夢と同じく初めはオフ
  var OPTS_DEFAULT = { narration: true, info: true, dream: false, msg: false, cont: true };
  var opts = {};
  function optsLoad() {
    Object.keys(OPTS_DEFAULT).forEach(function (k) { opts[k] = OPTS_DEFAULT[k]; });
    try {
      var savedOpts = JSON.parse(memGet(OPTS_KEY) || 'null');
      if (savedOpts) Object.keys(opts).forEach(function (k) { if (typeof savedOpts[k] === 'boolean') opts[k] = savedOpts[k]; });
    } catch (e) { /* 初期値のまま */ }
  }
  optsLoad();
  function optsSave() { memSet(OPTS_KEY, JSON.stringify(opts)); }
  // scrollDir: 最後に動いた向き(上 -1 / 下 1)。moveDir: 自動で動かしている間の向き(手で動かしているときは 0)
  var lastFromBottom = null, scrollDir = 0, moveDir = 0, sawBottom = false;
  var infoClicked = typeof WeakSet === 'function' ? new WeakSet() : null;

  /* ------------------------------------------------------------ 文字の取り出し */
  function textOf(el) {
    var c = el.cloneNode(true);
    var junk = c.querySelectorAll('.caption1,img,button,svg,video,audio,[role="button"]');
    for (var i = 0; i < junk.length; i++) junk[i].remove();
    function walk(node) {
      var out = '';
      for (var j = 0; j < node.childNodes.length; j++) {
        var n = node.childNodes[j];
        if (n.nodeType === 3) { out += n.textContent; continue; }
        if (n.nodeType !== 1) continue;
        var t = n.tagName;
        if (t === 'BR') out += '\n';
        else if (t === 'EM' || t === 'I') { var e = walk(n).trim(); if (e) out += '*' + e + '*'; }
        else if (t === 'STRONG' || t === 'B') { var s = walk(n).trim(); if (s) out += '**' + s + '**'; }
        else if (t === 'P' || t === 'DIV' || t === 'LI') { var w = walk(n); out += w + (/\n$/.test(w) ? '' : '\n'); }
        else out += walk(n);
      }
      return out;
    }
    return walk(c).replace(/ /g, ' ').replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim();
  }

  /** インフォボックス: 「ラベル：値」の行にする。閉じていたら一度だけ開く */
  function infoText(box) {
    var col = box.querySelector(SEL.infoCollapsed);
    if (col && opts.info && infoClicked && !infoClicked.has(box)) {
      infoClicked.add(box);
      var btn = col.closest('button');
      if (btn) { try { btn.click(); return null; } catch (e) { /* 見えている分で */ } }
    }
    var lines = [];
    var rows = box.querySelectorAll('.caption1,.chat');
    for (var i = 0; i < rows.length; i++) {
      var r = rows[i];
      if (r.classList.contains('caption1')) {
        var nm = r.textContent.trim();
        if (nm) lines.push('【' + nm + '】');
        continue;
      }
      if (r.parentElement && r.parentElement.closest('.chat')) continue;
      var cs = r.children;
      var label = cs.length >= 2 ? cs[0].textContent.trim() : '';
      var value = cs.length >= 2 ? cs[cs.length - 1].textContent.trim() : r.textContent.trim();
      if (label || value) lines.push(label ? label + '：' + value : value);
    }
    if (!lines.length) { var t = textOf(box); if (t) lines.push(t); }
    return lines.join('\n');
  }

  /** 再生成候補のうち、いま表示していないもの */
  function offSlide(el) {
    var slide = el.closest('.swiper-slide');
    if (!slide || !slide.parentElement) return offRow(el);
    var sibs = slide.parentElement.children;
    for (var i = 0; i < sibs.length; i++) {
      if (sibs[i].classList && sibs[i].classList.contains('swiper-slide-active')) return !slide.classList.contains('swiper-slide-active');
    }
    // Swiperがまだ動いていないときは、枠の左右に中心が収まっているかで判断
    var frame = (slide.parentElement.closest('.swiper') || slide.parentElement).getBoundingClientRect();
    if (!frame.width) return false;
    var r = el.getBoundingClientRect();
    if (!r.width && !r.height) return true;
    var cx = r.left + r.width / 2;
    return cx < frame.left || cx > frame.right;
  }
  /**
   * 今の画面の再生成候補: 横にずらして並ぶので、行の左右からはみ出した物は表示していない候補。
   * 候補の切り替えが隠している(aria-hidden / inert)物も外す。
   */
  function offRow(el) {
    var row = el.closest('[data-index]');
    if (!row) return false;
    for (var p = el; p && p !== row; p = p.parentElement) {
      if (p.getAttribute('aria-hidden') === 'true' || p.hasAttribute('inert')) return true;
    }
    var rr = row.getBoundingClientRect(), r = el.getBoundingClientRect();
    if (!rr.width || (!r.width && !r.height)) return false;
    var cx = r.left + r.width / 2;
    return cx < rr.left - 1 || cx > rr.right + 1;
  }

  function isRight(el) {
    var side = el.closest(SEL.side) || el.querySelector(SEL.side);
    if (side) return (side.getAttribute('data-sentry-component') || '').indexOf('Right') === 0;
    return !!(el.querySelector('.items-end,.self-end,.justify-end') || /\b(items-end|self-end|justify-end)\b/.test(el.className || ''));
  }

  /** 1つの塊から発言を取り出す */
  function readBlock(el) {
    var found = el.querySelectorAll(SEL.bubble + ',' + SEL.info);
    var items = [];
    var lastRight = false;
    for (var i = 0; i < found.length; i++) {
      var b = found[i];
      var parent = b.parentElement;
      if (parent && parent.closest(SEL.bubble + ',' + SEL.info) && el.contains(parent.closest(SEL.bubble + ',' + SEL.info))) continue; // 入れ子の内側
      if (offSlide(b)) continue;
      if (b.matches(SEL.info)) {
        var it = infoText(b);
        if (it === null) return null;   // 開いた直後。次の読み取りで拾う
        if (it) items.push({ kind: 'info', name: 'インフォボックス', right: false, body: it });
        continue;
      }
      var body = textOf(b);
      if (!body) continue;
      if (b.getAttribute('data-sentry-component') === 'NarratorBubble') {
        items.push({ kind: 'narration', name: '', right: false, body: body });
        continue;
      }
      var side = b.closest(SEL.side);
      var name = '';
      var right = lastRight;
      if (side) {
        var cap = side.querySelector(SEL.name);
        name = cap ? cap.textContent.trim() : '';
        right = (side.getAttribute('data-sentry-component') || '').indexOf('Right') === 0;
      } else {
        right = isRight(b);
      }
      lastRight = right;
      // 自分(右側)にも user の名前が出る画面があるので、取れた名前は残す
      items.push({ kind: 'speech', name: name, right: right, body: body });
    }
    if (!found.length) {
      // 目印が無い画面: 塊ごと1件にする
      if (el.querySelector(SEL.dice)) return [];
      var cap2 = el.querySelector(SEL.name);
      var body2 = textOf(el);
      if (body2) {
        var r2 = isRight(el);
        items.push({ kind: 'speech', name: cap2 ? cap2.textContent.trim() : '', right: r2, body: body2 });
      }
    }
    return items;
  }

  /*
   * 今の画面(iframe の中)の1行を読む。部品の名前の目印が無いので、文の箱(.chat)を手がかりに見分ける。
   *   - 文の箱ごとに、ほかの文を含まない所まで上がった枠を「1つの発言の外枠」とみなす
   *   - 外枠までの間に右寄せ(ml-auto / items-end / self-end)があれば自分の発言
   *   - 文の近くに名前(.caption1)があれば相手の発言(名前が空でも左の発言は名前の欄がある)
   *   - どちらでもなければ地の文
   *   - 「span.font-bold(ラベル) + span(値)」の行はインフォボックス。箱ごとに1件にまとめる
   */
  /** いちばん外側の文の箱(入れ子の内側は除く) */
  function topTexts(root) {
    var all = root.querySelectorAll(SEL.text), out = [];
    for (var i = 0; i < all.length; i++) {
      var up = all[i].parentElement && all[i].parentElement.closest(SEL.text);
      if (up && root.contains(up)) continue;
      out.push(all[i]);
    }
    return out;
  }
  function isInfoLine(c) {
    var f = c.firstElementChild;
    return !!f && f.tagName === 'SPAN' && /(^|\s)font-bold(\s|$)/.test(f.className || '') && c.children.length >= 2;
  }
  /** c から上へ、ほかの文の箱を含まない所までの枠(row は越えない) */
  function ownFrame(c, row, texts) {
    var r = c;
    while (r !== row && r.parentElement) {
      var p = r.parentElement, other = false;
      for (var i = 0; i < texts.length; i++) {
        if (texts[i] !== c && p.contains(texts[i]) && !r.contains(texts[i])) { other = true; break; }
      }
      if (other) break;
      r = p;
    }
    return r;
  }
  // 名前・右寄せを探すのは文から近い段だけ(今の zeta ではどちらも3〜4段上)。
  // 発言が1つだけの行は外枠が行全体になり、最新の返答の下の操作のバーなども入るため
  var NEAR = 6;
  var RIGHT_CLS = /(^|\s)(ml-auto|items-end|self-end)(\s|$)/;
  function pathRight(c, frame) {
    for (var e = c, d = 0; e && d <= NEAR; e = e.parentElement, d++) {
      if (typeof e.className === 'string' && RIGHT_CLS.test(e.className)) return true;
      if (e === frame) break;
    }
    return false;
  }
  /**
   * 文の近く(外枠の中で、文へ続く道の脇)にある名前。無ければ null
   * zeta は名前を文より前(上)に置く。文の後ろ(下)にある .caption1 は名前ではないので見ない:
   * 地の文だけの返答の下に付く夢の札(「のぞく」のボタン・過去の夢の印)、最新の返答の下の操作のバーなど
   */
  function nameNear(c, frame) {
    for (var e = c, d = 0; e && e !== frame && d < NEAR - 1; e = e.parentElement, d++) {
      for (var s = e.previousElementSibling; s; s = s.previousElementSibling) {
        var caps = s.matches(SEL.name) ? [s] : s.querySelectorAll(SEL.name);
        for (var i = 0; i < caps.length; i++) {
          var cap = caps[i];
          if (cap.closest(SEL.text) || cap.closest('button,[role="button"]')) continue;
          return cap.textContent.trim();
        }
      }
    }
    return null;
  }
  /** インフォボックスの箱。角丸の枠があればそれ、無ければインフォボックスの行だけを含む所まで */
  function infoFrame(c, row, others) {
    var box = c.closest('.rounded-12');
    if (box && row.contains(box) && box !== row) return box;
    return ownFrame(c, row, others);
  }
  /*
   * zeta の「メッセージ」プラグインの 1 行(1.4.6): 「名前 · メッセージをやり取りしました」(やり取りの記録)や、届いた知らせ(返事をすると消える)。
   * 文の箱の外にある、中央寄せの小さな灰色の字(caption2・text-gray-400・justify-center)で、先頭に吹き出しの印(svg)が付く。
   * 1 対 1 は「名前 · 文」の形。3 人以上は zeta の訳文の形が違うので、「·」では見分けない。
   * 押すとスマホの画面が開いて zeta から中身を読み込むので、押さずに行の文だけを地の文として入れる(2026-12-02 ユーザー選択)
   */
  var MSG_LINE = '.caption2.text-gray-400.justify-center';
  function msgLines(row) {
    var all = row.querySelectorAll(MSG_LINE), out = [];
    for (var i = 0; i < all.length; i++) {
      var el = all[i], t = msgLineText(el), icon = false;
      if (!t || t.length > 80 || el.closest(SEL.text) || el.querySelector(SEL.text)) continue;
      for (var c = el.firstElementChild; c; c = c.nextElementSibling) if (c.tagName.toLowerCase() === 'svg') { icon = true; break; }
      if (icon) out.push(el);
    }
    return out;
  }
  function msgLineText(el) { return (el.textContent || '').replace(/\s+/g, ' ').trim(); }
  function readRow(row) {
    var texts = topTexts(row);
    var items = [], boxes = [];
    var plain = texts.filter(function (c) { return !isInfoLine(c); });
    // メッセージの行は、文の箱と画面の並びどおりに混ぜて読む
    var notes = msgLines(row), list = texts;
    if (notes.length) list = texts.concat(notes).sort(function (a, b) { return a.compareDocumentPosition(b) & 4 ? -1 : 1; });
    for (var i = 0; i < list.length; i++) {
      var c = list[i];
      if (offSlide(c)) continue;
      if (notes.indexOf(c) >= 0) {
        // log = 「やり取りしました」の行(上に mt-2 の間がある。届いた知らせには無い)。who = 「·」の前の名前(1 対 1 のときだけ)
        var nt = msgLineText(c), sep = nt.indexOf(' · ');
        items.push({ kind: 'narration', name: '', right: false, body: nt, note: 'message',
          log: /(^|\s)mt-2(\s|$)/.test(typeof c.className === 'string' ? c.className : ''), who: sep > 0 ? nt.slice(0, sep) : '' });
        continue;
      }
      if (isInfoLine(c)) {
        var box = infoFrame(c, row, plain);
        if (boxes.indexOf(box) >= 0) continue;
        boxes.push(box);
        // 閉じていたら一度だけ開く(開いた後の行は次の読み取りで拾う)
        var shut = box.querySelector('.text-ellipsis');
        if (shut && opts.info && infoClicked && !infoClicked.has(box)) {
          infoClicked.add(box);
          var btn = shut.closest('button');
          if (btn) { try { btn.click(); return null; } catch (e) { /* 見えている分で */ } }
        }
        var it = infoText(box);
        if (it) items.push({ kind: 'info', name: 'インフォボックス', right: false, body: it });
        continue;
      }
      var body = textOf(c);
      if (!body) continue;
      var frame = ownFrame(c, row, texts);
      if (pathRight(c, frame)) {
        var me = nameNear(c, frame);
        items.push({ kind: 'speech', name: me || '', right: true, body: body });
        continue;
      }
      var nm = nameNear(c, frame);
      if (nm !== null) items.push({ kind: 'speech', name: nm, right: false, body: body });
      else items.push({ kind: 'narration', name: '', right: false, body: body });
    }
    return items;
  }

  /* ------------------------------------------------------------ 画面の読み取り */
  function hash(s) {
    var x = 5381;
    for (var i = 0; i < s.length; i++) x = ((x << 5) + x + s.charCodeAt(i)) | 0;
    return (x >>> 0).toString(36);
  }

  var sigOf = function (items) { return hash(items.map(function (x) { return x.kind + '|' + x.name + '|' + x.body; }).join('\n')); };

  /**
   * いま画面にある塊を、上から順に返す: [{key, el, sig, idx, local, items}]
   * key は data-key(PC) か id。どちらも無い画面(スマホ)では空で、並びの重なりでつなぐ。
   */
  function visibleBlocks() {
    var els = document.querySelectorAll(SEL.block);
    var out = [];
    var seen = new Set();
    for (var i = 0; i < els.length; i++) {
      var el = els[i];
      // 塊の中の塊(ChatMessage の中の Candidate など)は外側にまとめる
      var outer = el.parentElement && el.parentElement.closest(SEL.block);
      if (outer) continue;
      var row = el.closest('[data-index]') || el;
      var dk = el.getAttribute('data-key') || (row.getAttribute && row.getAttribute('data-key')) || '';
      if (NOT_MESSAGE.test(dk)) continue;
      // 今の画面(部品の名前の目印が無い行)は文の箱から読む。以前の画面は今までどおり
      var current = !el.matches(SEL.old) && !el.querySelector(SEL.old) && !!el.closest('[role="log"]');
      var items = current ? readRow(el) : readBlock(el);
      if (items === null) continue;
      if (!items.length) continue;
      var key = dk || (el.id ? 'id:' + el.id : '');
      if (key) { if (seen.has(key)) continue; seen.add(key); }
      var dc = current && key ? dreamCardIn(el) : null;
      if (dc) dreamCards.set(key, { owner: dc.owner, past: !dc.btn });
      var idx = row.getAttribute ? parseInt(row.getAttribute('data-index'), 10) : NaN;
      out.push({ key: key, el: el, sig: sigOf(items), idx: isNaN(idx) ? null : idx, local: /^local-reply-/.test(dk), items: items });
    }
    if (!out.length) out = fallbackRows();
    return out;
  }

  /** 目印が全く無い画面の最後の手段: 名前(.caption1)を1つだけ含む一番外側の箱を1件とみなす */
  function fallbackRows() {
    var caps = document.querySelectorAll(SEL.name);
    var out = [];
    for (var i = 0; i < caps.length; i++) {
      var row = caps[i].parentElement, best = null;
      while (row && row !== document.body) {
        if (row.querySelectorAll(SEL.name).length !== 1) break;
        best = row;
        row = row.parentElement;
      }
      if (!best || (panelHost && panelHost.contains(best))) continue;
      var body = textOf(best);
      if (!body) continue;
      var name = caps[i].textContent.trim();
      var right = isRight(best);
      var its = [{ kind: 'speech', name: name, right: right, body: body }];
      out.push({ key: '', el: best, sig: sigOf(its), idx: null, local: false, items: its });
    }
    return out;
  }

  /*
   * 画面で隣り合っていた塊どうしのつながり(いちばん確かな並び)。
   * 並び(order)は毎回このつながりで組み直すので、いったん違う位置に置いた塊も、
   * あとで前後とのつながりが見えれば正しい位置へ移る。
   */
  var nextOf = new Map(), prevOf = new Map();
  var chainOf = new Map();   // blockKey → つながりの塊(鎖)の番号。relink で付け直す
  function link(a, b) {
    if (a === b || nextOf.get(a) === b) return;
    var oldB = nextOf.get(a);
    if (oldB !== undefined && prevOf.get(oldB) === a) prevOf.delete(oldB);
    var oldA = prevOf.get(b);
    if (oldA !== undefined && nextOf.get(oldA) === b) nextOf.delete(oldA);
    nextOf.set(a, b);
    prevOf.set(b, a);
  }
  /** 隣どうしか。番号(data-index)があれば差が小さいときだけ(間に文字の無い行がはさまることがある) */
  function adjacent(a, b) {
    if (a.idx === null || b.idx === null) return true;
    var d = b.idx - a.idx;
    return d > 0 && d <= 3;
  }
  /** 鎖ごとにまとめ直す。鎖どうしの前後は、これまでの並びで先に出てくる順 */
  function relink() {
    var out = [];
    chainOf = new Map();
    for (var i = 0, c = 0; i < order.length; i++) {
      if (chainOf.has(order[i])) continue;
      var h = order[i];
      for (var s = 0; prevOf.has(h) && s < order.length; s++) h = prevOf.get(h);
      if (chainOf.has(h)) h = order[i];   // 輪になっていたときの保険
      for (var k = h; k !== undefined && !chainOf.has(k); k = nextOf.get(k)) { chainOf.set(k, c); out.push(k); }
      c++;
    }
    order = out;
  }

  /** 見えている並びを、これまでの並び(order)に継ぎ足す */
  function merge(vis) {
    var pos = function (k) { return order.indexOf(k); };
    var anchors = 0;
    for (var a = 0; a < vis.length; a++) if (blocks.has(vis[a].key)) anchors++;
    if (!anchors && order.length) {
      // 重なりが無い(間を飛ばした): ひとまず動いた向きの端に置く。間が読めてつながれば正しい位置へ並び直る。
      // data-index は古い分を読み込むたびに振り直されるので、覚えておいた番号とは比べない(比べて途中に差し込むと順番が崩れた)
      var keys = vis.map(function (v) { return v.key; });
      order = scrollDir < 0 ? keys.concat(order) : order.concat(keys);
    } else {
      var lastPos = -1, pending = [];
      for (var i = 0; i < vis.length; i++) {
        var k = vis[i].key;
        var p = pos(k);
        if (p >= 0) {
          if (pending.length) {
            var at = lastPos >= 0 ? lastPos + 1 : p;
            order.splice.apply(order, [at, 0].concat(pending));
            p += at <= p ? pending.length : 0;
            pending = [];
          }
          lastPos = p;
        } else {
          pending.push(k);
        }
      }
      if (pending.length) order.splice.apply(order, [lastPos + 1, 0].concat(pending));
    }
    for (var j = 0; j < vis.length; j++) {
      var v = vis[j];
      blocks.set(v.key, { items: v.items, idx: v.idx, local: v.local, sig: v.sig });
      if (j > 0 && adjacent(vis[j - 1], v)) link(vis[j - 1].key, v.key);
    }
    relink();
    return anchors > 0;
  }

  /*
   * 目印の無い画面(スマホ): 「見えている並び」を「これまでの並び」に、一番長く重なる位置で重ねる。
   * 同じ内容の発言(「うん」が何度も出る等)があっても、前後の並びごと比べるので取り違えにくい。
   * いま画面にあるDOM要素は覚えておき、表示途中で文字が伸びても同じ発言として扱う。
   */
  var elIds = typeof WeakMap === 'function' ? new WeakMap() : null;
  var seqN = 0, cursor = 0;
  var seqVisIds = [];   // 最後に見えていた塊に付けたid(前に見えていた所と重なったかを確かめるのに使う)
  function mergeSeq(vis) {
    var newId = function (v) {
      var id = 's' + (++seqN);
      blocks.set(id, { items: v.items, idx: null, local: false, sig: v.sig });
      if (elIds) elIds.set(v.el, id);
      return id;
    };
    vis.forEach(function (v) { var id = elIds && elIds.get(v.el); v.eid = id && blocks.has(id) ? id : null; });
    if (!order.length) { seqVisIds = vis.map(newId); order = seqVisIds.slice(); cursor = 0; return true; }

    // 直前に重ねた位置の近くで、見えている並びとの最長共通部分列(LCS)をとる。
    // 途中に塊が増えた/減った(インフォボックスを開いた等)場合も、前後の並びで位置が決まる。
    var L = vis.length;
    // 内容だけで合わせた対応は、隣の対応と位置のずれがほぼ同じものだけ使う
    // (「うん」のような短い発言が、離れた場所の同じ発言に合ってしまうため)。同じDOM要素で合ったものはそのまま使う
    var textLen = function (v) { return v.items.reduce(function (n, x) { return n + x.body.length; }, 0); };
    var near = function (p, q) {
      if (!q) return false;
      var di = p[0] - q[0], dg = p[1] - q[1];
      if (di * dg <= 0) return false;
      if (dg === di) return true;
      // 間で塊が増えた/減った(インフォボックスを開いた等)ずれは、ある程度長い発言のときだけ許す
      return Math.abs(dg - di) <= 2 && textLen(vis[p[0]]) >= 12;
    };
    var solid = function (ps) {
      if (L === 1) return ps;
      return ps.filter(function (p, n) { return vis[p[0]].eid || near(p, ps[n - 1]) || near(p, ps[n + 1]); });
    };
    var pairs = solid(lcsPairs(vis, Math.max(0, cursor - L * 2), Math.min(order.length, cursor + L * 3)));
    if (!pairs.length) pairs = solid(lcsPairs(vis, 0, order.length));
    if (!pairs.length) {
      // 重なりが無い(間を飛ばした): スクロールの向きで前後を決める
      var ids = seqVisIds = vis.map(newId);
      if (scrollDir < 0) { order = ids.concat(order); cursor = 0; } else { cursor = order.length; order = order.concat(ids); }
      return false;
    }
    var visIds = new Array(L), inserts = [], pending = [], lastG = -1, pi = 0;
    for (var i = 0; i < L; i++) {
      if (pi < pairs.length && pairs[pi][0] === i) {
        var g = pairs[pi][1];
        // 同じ発言: 中身を最新にする(表示途中で伸びた文字など)
        var b = blocks.get(order[g]);
        b.items = vis[i].items; b.sig = vis[i].sig;
        if (elIds) elIds.set(vis[i].el, order[g]);
        visIds[i] = order[g];
        if (pending.length) { inserts.push({ at: lastG >= 0 ? lastG + 1 : g, ids: pending }); pending = []; }
        lastG = g;
        pi++;
      } else {
        visIds[i] = newId(vis[i]);
        pending.push(visIds[i]);
      }
    }
    if (pending.length) inserts.push({ at: lastG + 1, ids: pending });
    inserts.sort(function (a, c) { return c.at - a.at; }).forEach(function (ins) {
      order.splice.apply(order, [ins.at, 0].concat(ins.ids));
    });
    cursor = Math.max(0, order.indexOf(visIds[0]));
    seqVisIds = visIds;
    return true;
  }
  /** vis と order[lo..hi) の対応(LCS)。返り値 [[visの番号, orderの番号], ...] */
  function lcsPairs(vis, lo, hi) {
    var n = vis.length, m = hi - lo;
    if (n <= 0 || m <= 0) return [];
    var same = function (i, g) {
      var v = vis[i];
      return v.eid ? v.eid === order[g] : blocks.get(order[g]).sig === v.sig;
    };
    var W = m + 1;
    var dp = new Uint16Array((n + 1) * W);
    for (var i = n - 1; i >= 0; i--) {
      for (var j = m - 1; j >= 0; j--) {
        dp[i * W + j] = same(i, lo + j) ? dp[(i + 1) * W + j + 1] + 1 : Math.max(dp[(i + 1) * W + j], dp[i * W + j + 1]);
      }
    }
    var out = [];
    i = 0; j = 0;
    while (i < n && j < m) {
      if (same(i, lo + j) && dp[i * W + j] === dp[(i + 1) * W + j + 1] + 1) { out.push([i, lo + j]); i++; j++; }
      else if (dp[(i + 1) * W + j] >= dp[i * W + j + 1]) i++;
      else j++;
    }
    return out;
  }

  var visNow = 0;
  // 最後の読み取りで見えていた塊のキー(キーの無い画面では mergeSeq が付けたid)、キーの無い画面か、前回までと重なりがあったか
  var visKeys = [], visSeq = false, lastLinked = true;
  // 前回までと重なりが見つからなかった(=間を読み飛ばしたかもしれない)回数。書き出し後に知らせる。
  // 1.4.8 からキーのある画面は数えず、読み残し(torn)として覚えて、埋まらなかった分だけ知らせる
  var gapEvents = 0;
  /** 読み取って継ぎ足す。前回までと重なりがあれば true。quiet のときは読み飛ばしとして数えない */
  function scan(quiet) {
    var before = snap();   // 跳んだときに、跳ぶ前に見えていた所として覚える(tear)
    // 向きは継ぎ足す前に決める(重なりが無いとき、どちらの端に置くかに使う)
    var t = scroller();
    if (t) {
      // 「下からの距離」で見る。古い分を上に足しても変わらないので、読み込みを動いたと取り違えない
      var fb = fromBottom(t);
      if (lastFromBottom !== null && Math.abs(fb - lastFromBottom) > 1) scrollDir = fb > lastFromBottom ? -1 : 1;
      lastFromBottom = fb;
    }
    if (moveDir) scrollDir = moveDir;
    var vis = visibleBlocks();
    visNow = vis.length;
    var hadOrder = order.length > 0;
    var linked = !hadOrder;
    var keyed = vis.length > 0 && vis.every(function (v) { return v.key; });
    if (vis.length) linked = (keyed ? merge(vis) : mergeSeq(vis)) || linked;
    visKeys = !vis.length ? [] : keyed ? vis.map(function (v) { return v.key; }) : seqVisIds.slice();
    visSeq = vis.length > 0 && !keyed;
    lastLinked = linked || !vis.length;
    // 自動で動かしていない間に跳んだ(手で速く動かした・止めた後に古い分を読み込んだ)。自動の間は stepBy・fillGap が埋めに行く
    if (vis.length && !linked && hadOrder && quiet !== true) tear(before);
    if (t && atBottom(t)) sawBottom = true;
    msgFill();
    diaryScan();
    phoneScan();
    updatePanel();
    return lastLinked;
  }
  /** いま見えている所の目印(動かす前に取っておき、動かした後につながったかを確かめる) */
  function snap() { return { keys: visKeys.slice(), fb: lastFromBottom, seq: visSeq }; }
  /**
   * 前に見えていた所と、いま見えている所がつながったか。
   * キーのある画面は鎖が同じか(間の画面を通してつながっていればよい)、キーの無い画面は前に見えていた塊がいまも見えているか。
   */
  function joined(prev) {
    if (!prev.keys.length || !visKeys.length) return lastLinked;
    if (prev.seq || visSeq) return visKeys.some(function (k) { return prev.keys.indexOf(k) >= 0; });
    var seen = {};
    prev.keys.forEach(function (k) { if (chainOf.has(k)) seen[chainOf.get(k)] = true; });
    return visKeys.some(function (k) { return seen[chainOf.get(k)] === true; });
  }

  /* ------------------------------------------------------------ 夢(zeta の dream プラグイン)
   * 地の文だけの返答などの後ろに「☾ 〜の夢 [のぞく]」の札が付く。中身はトーク欄には無く、「のぞく」で開くパネルに 1 ページずつ出る。
   * 一度見た夢は、もう一度開いてもピースはかからない(zeta は先に夢があるかを確かめ、あればパネルを開くだけ)。
   * 見ていない夢を買えるのは最新の返答だけ(それより前は「過去」の印になり、押しても買えない)。
   * なので自動で開くのは、最新の返答より前の札だけ。最新の返答の札と、手でスクロールしている間の札は案内を出し、利用者が開いた分を読む。
   */
  var dreams = new Map();      // blockKey → { owner, body }  読み取った夢
  var dreamCards = new Map();  // blockKey → { owner, past }  見かけた札(past = 過去の印で、開けない)
  var dreamTried = new Set();  // 自動で開こうとした札(開けなくても繰り返さない)
  var dreamBusy = false, dreamMsg = null;

  /** 行の中の夢の札。☾(aria-hidden の span)と「〜の夢」(.truncate)と、のぞくのボタン(過去の夢はボタンが無い) */
  function dreamCardIn(row) {
    var marks = row.querySelectorAll('span[aria-hidden="true"]');
    for (var i = 0; i < marks.length; i++) {
      if (marks[i].textContent.trim() !== '☾') continue;
      var card = marks[i].parentElement;   // ☾ そのものは aria-hidden なので、隠れた候補かは札で見る
      if (!card || card.querySelector(SEL.text) || offRow(card)) continue;
      var nm = card.querySelector('.truncate');
      var owner = nm ? nm.textContent.trim() : '';
      if (owner) return { el: card, owner: owner, btn: card.querySelector('button') };
    }
    return null;
  }
  /** 自動で開いてよい札か: 最新まで読んだあとで、最新の返答より前の行 */
  function dreamAutoOk(key) {
    if (!sawBottom || !/^message-/.test(key || '')) return false;
    var at = order.indexOf(key);
    return at >= 0 && at < lastReplyAt();
  }
  /**
   * 最新の返答(相手側の最後の発言)の位置。zeta が夢を買わせるのは「相手の最後の発言」の札なので、
   * 最後が自分の発言(返答が来ていない・失敗した)のときも、その前の返答を最新として扱う。中身の分からない行も返答とみなす
   */
  function lastReplyAt() {
    for (var i = order.length - 1; i >= 0; i--) {
      var b = blocks.get(order[i]);
      if (!b || !b.items || !b.items.length || b.items.some(function (x) { return !x.right; })) return i;
    }
    return -1;
  }
  /** 画面で見えている範囲(スクロール欄の枠の中で、talklog のパネルに隠れていない所) */
  function viewRect(t, el, underPanel) {
    var top = 0, bottom = window.innerHeight || document.documentElement.clientHeight;
    if (t && t !== document.scrollingElement && t !== document.documentElement && t !== document.body) {
      var s = t.getBoundingClientRect();
      top = Math.max(top, s.top); bottom = Math.min(bottom, s.bottom);
    }
    var p = !underPanel && ui && ui.panel && ui.panel.isConnected ? ui.panel.getBoundingClientRect() : null;
    if (p && p.height && el) {
      var r = el.getBoundingClientRect();
      if (r.left < p.right && r.right > p.left) bottom = Math.min(bottom, p.top);
    }
    return { top: top, bottom: bottom };
  }
  /** el が画面に見えているか(underPanel = talklog のパネルの裏も見えているとみなす) */
  function onScreen(el, t, underPanel) {
    var r = el.getBoundingClientRect(), v = viewRect(t, el, underPanel);
    return r.height > 0 && r.top >= v.top && r.bottom <= v.bottom;
  }
  function rowByKey(key) {
    var q = window.CSS && CSS.escape ? CSS.escape(key) : key.replace(/["\\]/g, '\\$&');
    return document.querySelector('[role="log"] [data-index][data-key="' + q + '"]');
  }
  /** 札を画面の真ん中あたりへ動かす。動かす前の位置(画面のいちばん上の行と、その高さ)を返す */
  async function bringIntoView(card, t, my) {
    var v = viewRect(t, card), rows = document.querySelectorAll('[role="log"] [data-index][data-key]'), anchor = null;
    for (var i = 0; i < rows.length; i++) {
      var rr = rows[i].getBoundingClientRect();
      if (rr.bottom > v.top + 1) { anchor = { key: rows[i].getAttribute('data-key'), top: rr.top }; break; }
    }
    var back = { scrollTop: t.scrollTop, anchor: anchor };
    var r = card.getBoundingClientRect(), before = domSig();
    t.scrollTop = t.scrollTop + Math.round((r.top + r.bottom) / 2 - (v.top + v.bottom) / 2);
    await settle(before, my, 8);
    return back;
  }
  /** bringIntoView の前の位置へ戻す(上に古い分が読み込まれても同じ行が同じ高さに来るように、行で合わせる) */
  async function returnTo(back, t, my) {
    var row = back.anchor && rowByKey(back.anchor.key), before = domSig();
    if (row) t.scrollTop = t.scrollTop + Math.round(row.getBoundingClientRect().top - back.anchor.top);
    else t.scrollTop = back.scrollTop;
    await settle(before, my, 8);
  }
  function dreamPanel() {
    var start = document.querySelector('[data-dream="moon"]') || document.querySelector('p[data-dream="paragraph"]');
    for (var r = start && start.parentElement; r && r !== document.body; r = r.parentElement) {
      if (r.querySelector('footer') && r.querySelector('h1')) return r;
    }
    return null;
  }
  /** パネルのいまのページ。「2 / 3」の番号(作っている途中は「…」が付く)と、ページの箱(入れ替わりの間は 2 つ重なる) */
  function dreamPage(panel) {
    var live = panel.querySelector('[aria-live="polite"]');
    var m = live && /(\d+)\s*\/\s*(\d+)\s*(…)?/.exec(live.textContent);
    var ps = panel.querySelectorAll('p[data-dream="paragraph"]'), boxes = [];
    for (var i = 0; i < ps.length; i++) {
      var b = ps[i].closest('article') || ps[i].parentElement;
      if (boxes.indexOf(b) < 0) boxes.push(b);
    }
    var text = boxes.length === 1 ? [].map.call(boxes[0].querySelectorAll('p[data-dream="paragraph"]'), dreamParaText) : null;
    return { at: m ? +m[1] : 0, of: m ? +m[2] : 0, done: !!m && !m[3], box: boxes.length === 1 ? boxes[0] : null, text: text };
  }
  /** 段落の文。段落の中の改行(文字の改行と <br>)は残す */
  function dreamParaText(p) {
    var c = p.cloneNode(true), brs = c.querySelectorAll('br');
    for (var i = 0; i < brs.length; i++) brs[i].replaceWith('\n');
    return c.textContent.replace(/\r\n?/g, '\n').replace(/[ \t]+\n/g, '\n').trim();
  }
  function dreamButtons(panel) {
    var f = panel.querySelector('footer');
    var bs = f ? f.querySelectorAll('button') : [];
    return { prev: bs[0] || null, next: bs.length > 1 ? bs[bs.length - 1] : null };
  }
  /** 開いたパネルを最後のページまでめくって読む。ページごとの段落の配列 [[段落, …], …] を返す。読めなければ null。wait = パネルが開くまで待つ時間 */
  async function readDream(wait) {
    var panel = null;
    for (var w = 0; w * 150 < wait && !(panel = dreamPanel()); w++) await sleep(150);
    if (!panel) return null;
    var pages = [], last = null, deadline = Date.now() + 120000;   // 作っている途中の夢は、できるまで待つ
    while (Date.now() < deadline && panel.isConnected) {
      var pg = dreamPage(panel);
      // 番号が出て、作り終わり、ページが 1 つだけになり、前のページと別の物になるまで待つ
      if (!pg.at || !pg.done || !pg.box || (last && pg.box === last.box && pg.text.join() === last.text.join())) { await sleep(150); continue; }
      pages[pg.at - 1] = pg.text;
      last = pg;
      if (pg.at >= pg.of) break;
      var nx = dreamButtons(panel).next;
      if (!nx || nx.disabled) { last = null; await sleep(150); continue; }
      nx.click();
      for (var k = 0; k < 15 && dreamPage(panel).at === pg.at; k++) await sleep(100);
      // めくれなければ、ページの右半分を押す(zeta はページの右半分の押下でも次へ進む)
      if (dreamPage(panel).at === pg.at && pg.box.isConnected) {
        var r = pg.box.getBoundingClientRect();
        pg.box.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, view: window, clientX: r.right - 12, clientY: r.top + r.height / 2 }));
        for (k = 0; k < 25 && dreamPage(panel).at === pg.at; k++) await sleep(100);
      }
    }
    if (!last || pages.length < last.of) return null;
    for (var i = 0; i < pages.length; i++) if (!pages[i]) return null;
    pages = pages.map(function (pg) { return pg.filter(Boolean); }).filter(function (pg) { return pg.length; });
    return pages.length ? pages : null;
  }
  async function closeDream() {
    var panel = dreamPanel();
    var h1 = panel && panel.querySelector('h1');
    var back = h1 && h1.parentElement && h1.parentElement.querySelector('button');
    if (back) back.click();
    for (var w = 0; w < 30 && dreamPanel(); w++) await sleep(100);
    return !dreamPanel();
  }
  async function firstDreamPage() {
    for (var i = 0; i < 60; i++) {
      var panel = dreamPanel();
      if (!panel) return;
      var pg = dreamPage(panel), pv = dreamButtons(panel).prev;
      if (pg.at <= 1 || !pv || pv.disabled) return;
      pv.click();
      for (var k = 0; k < 15 && dreamPage(panel).at === pg.at; k++) await sleep(100);
      if (dreamPage(panel).at === pg.at && pg.box && pg.box.isConnected) {
        var r = pg.box.getBoundingClientRect();
        pg.box.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, view: window, clientX: r.left + 12, clientY: r.top + r.height / 2 }));
        for (k = 0; k < 25 && dreamPage(panel).at === pg.at; k++) await sleep(100);
      }
      if (dreamPage(panel).at === pg.at) return;
    }
  }
  /** title = 札の「〜の夢」、pages = zeta で読んだページごとの段落 */
  function keepDream(key, title, pages) {
    dreams.set(key, { title: title, pages: pages });
  }
  /** 次に自動で開く札(最新の返答より前で、まだ開いていない物)。zeta は画面の少し外の行も描いておくので、画面の外の札も含む */
  function nextAutoDream(skip) {
    var rows = document.querySelectorAll('[role="log"] [data-index][data-key]');
    for (var i = 0; i < rows.length; i++) {
      var key = rows[i].getAttribute('data-key');
      if (dreams.has(key) || dreamTried.has(key) || skip.has(key) || !dreamAutoOk(key)) continue;
      var c = dreamCardIn(rows[i]);
      if (!c || !c.btn || c.btn.disabled) continue;
      return { key: key, card: c };
    }
    return null;
  }
  /**
   * 自動で遡る・読み込む間: 最新の返答より前の札を開いて読み、閉じる。
   * 押すのは画面に見えている札だけ。画面の外(描いてあるだけの行)の札は、画面に入れてから押し、閉じたら元の位置へ戻る
   */
  async function autoDreams(my) {
    if (!opts.dream || dreamBusy || dreamPanel()) return;
    dreamMsg = null;
    var t = scroller(), skip = new Set();
    for (var n; my === runId && (n = nextAutoDream(skip));) {
      var key = n.key, c = n.card, back = null, shut = true;
      dreamBusy = true;   // 動かしている間に手で「のぞく」を押されても重ねない
      try {
        if (!onScreen(c.btn, t)) {
          if (t) {
            back = await bringIntoView(c.el, t, my);
            var row = rowByKey(key);
            c = row && dreamCardIn(row);
          }
          // 画面に入らなければ、今回は押さない(あとで画面に入ったときに開く)。
          // いちばん下の近くで talklog のパネルの裏から出せないときは、スクロール欄の中に見えていれば押す
          if (!t || my !== runId || !c || !c.btn || c.btn.disabled || !(onScreen(c.btn, t) || onScreen(c.btn, t, true))) { skip.add(key); continue; }
        }
        dreamTried.add(key);
        dreamMsg = { text: '☾' + c.owner + 'を開いて読んでいます…' };
        updatePanel();
        c.btn.click();
        var pages = await readDream(6000);
        if (pages) keepDream(key, c.owner, pages);
        shut = await closeDream();
      } finally {
        if (back && shut) await returnTo(back, t, my);
        dreamBusy = false;
        dreamMsg = shut ? null : { warn: true, text: '夢のパネルを閉じられませんでした。パネルを閉じてください。閉じたあとは、残りの夢も開いて読みます。' };
      }
      scan(true);
      if (!shut) return;
    }
  }
  /** 利用者が「のぞく」を押したとき: パネルが開いたら最後までめくって読み、初めのページに戻す */
  function onDreamClick(e) {
    var b = e.target && e.target.closest ? e.target.closest('button') : null;
    if (!b || dreamBusy || !opts.dream) return;
    var row = b.closest('[role="log"] [data-index][data-key]');
    var c = row && dreamCardIn(row);
    if (!c || c.btn !== b) return;
    manualDream(row.getAttribute('data-key'), c.owner);
  }
  async function manualDream(key, owner) {
    dreamBusy = true;
    dreamMsg = { text: '☾' + owner + 'を読んでいます。ページは talklog がめくります…' };
    updatePanel();
    try {
      var pages = await readDream(60000);
      if (pages) {
        keepDream(key, owner, pages);
        await firstDreamPage();
        dreamMsg = { text: '☾' + owner + 'も書き出す内容に加えました。読み終えたら、パネルを閉じてください。' };
      } else if (dreamPanel()) {
        dreamMsg = { warn: true, text: '☾' + owner + 'を読み取れませんでした。パネルを閉じて、もう一度「のぞく」を押してください。' };
      } else dreamMsg = null;
    } finally { dreamBusy = false; updatePanel(); }
  }
  /** 案内の文: 画面にある、まだ読んでいない札 */
  function dreamGuide() {
    if (!opts.dream) {
      // 切っているときは押さない。開ける札が画面にあれば、入れ方だけ知らせる
      var open = false;
      dreamCards.forEach(function (c) { if (!c.past) open = true; });
      return open ? { text: '☾ 夢の中身も保存するときは、下の「夢を入れる」をオンにしてください。オンにすると、talklog が夢を開いてページをめくります。' } : null;
    }
    if (dreamMsg && !dreamBusy && !dreamPanel()) dreamMsg = null;   // パネルを閉じたら知らせも消す
    if (dreamMsg) return dreamMsg;
    var rows = document.querySelectorAll('[role="log"] [data-index][data-key]'), latest = false, any = false;
    for (var i = 0; i < rows.length; i++) {
      var key = rows[i].getAttribute('data-key');
      if (dreams.has(key)) continue;
      var c = dreamCardIn(rows[i]);
      if (!c || !c.btn) continue;
      if (dreamAutoOk(key) && (state === 'climbing' || state === 'sweeping')) continue;   // 自動で開く
      any = true;
      if (!dreamAutoOk(key)) latest = true;
    }
    if (!any) return null;
    return { text: '☾ 画面にある夢は、「のぞく」を押すと中身も一緒に保存します。' + (latest ? '最新の返答の夢は、まだ見ていなければ、のぞくとピースがかかります。' : '') };
  }
  /** まだ中身を読んでいない札の数(過去の印の札は開けないので数えない) */
  function dreamsLeft() {
    var n = 0;
    dreamCards.forEach(function (c, k) { if (!c.past && !dreams.has(k)) n++; });
    return n;
  }

  /* ------------------------------------------------------------ メッセージの中身(zeta の message プラグイン。1.4.6。届いた知らせは 1.4.7)
   * メッセージの行を押すか、プラグインの一覧からスマホの画面を開いて相手を選ぶと、その人とのやり取りが全部並ぶ
   * (data-testid="message-thread-view"。新しい方から 50 件で、上へスクロールすると古い分を足す)。やり取りの区切りは区切り線(role="separator")。
   * どの区切りがどの行かは画面に出ないので、行の種類ごとに、新しい方から順に対応させる(zeta の message-*.js の作りから):
   *   「やり取りしました」(log) = 自分の発言があって、進行中でないやり取り。閉じたときに出る行
   *   「届きました」(log でない) = 相手から始まり、返事をしなかったやり取りか、進行中のやり取り。返事をして閉じると zeta が行を消す
   *   (進行中のやり取りの前の区切りには見出しが付く。返事をしなかったやり取りの「やり取りしました」(unanswered)は zeta が出さない)。
   * いちばん上の塊は、もっと古い分が続くかもしれないので、スマホの画面がいちばん上で止まっているときだけ使う。
   * talklog は行を押さない。利用者が開いた画面を読むだけ(2026-12-02 ユーザー選択)
   */
  var msgReads = new Map();   // 行のキー(塊のキー#その塊の中のメッセージの行の番号) → [{ name, right, text }]
  var msgTopAt = 0, msgTopH = -1, MSG_TOP_WAIT = 2000;
  function threadView() { return document.querySelector('[data-testid="message-thread-view"]'); }
  /** スマホの画面の見出しの名前(相手) */
  function threadName(tv) {
    var p = tv.parentElement && tv.parentElement.querySelector('p.caption1.font-semibold');
    return p ? p.textContent.trim() : '';
  }
  /** スマホの画面を区切りで分けた塊(古い順)。top = 上に区切りが無い(いちばん上)、open = 進行中 */
  function threadSessions(tv) {
    var out = [], cur = null, sep = null;
    for (var el = tv.firstElementChild; el; el = el.nextElementSibling) {
      if (el.getAttribute('role') === 'separator') { sep = { labeled: !!el.textContent.trim() }; cur = null; continue; }
      var bs = el.querySelectorAll('[data-sender]');
      if (!bs.length) continue;
      if (!cur) { cur = { top: !sep && !out.length, open: !!(sep && sep.labeled), bubbles: [] }; out.push(cur); sep = null; }
      for (var i = 0; i < bs.length; i++) {
        if (bs[i].hasAttribute('data-pending')) continue;   // 送っている途中
        var p = bs[i].querySelector('p');
        var text = p ? (p.textContent || '').trim() : '';
        if (text) cur.bubbles.push({ right: bs[i].getAttribute('data-sender') === 'USER', text: text });
      }
    }
    return out;
  }
  /** トークで自分の発言に出ている名前(いちばん多い物) */
  function myName() {
    var cnt = {}, best = '', n = 0;
    blocks.forEach(function (b) { b.items.forEach(function (x) { if (x.right && x.name) cnt[x.name] = (cnt[x.name] || 0) + 1; }); });
    Object.keys(cnt).forEach(function (k) { if (cnt[k] > n) { n = cnt[k]; best = k; } });
    return best || '自分';
  }
  /**
   * 中身を入れられるメッセージの行のキー(トークの並び順)。1 対 1 の行(who のある物)だけ。
   * who を渡すとその人の行だけ、log を渡すと true =「やり取りしました」・false =「届きました」だけ
   */
  function msgLineKeys(who, log) {
    var out = [];
    order.forEach(function (k) {
      var b = blocks.get(k), n = 0;
      if (!b) return;
      b.items.forEach(function (x) {
        if (!x.note) return;
        var mk = k + '#' + (n++);
        if (x.who && (who === undefined || x.who === who) && (log === undefined || !!x.log === log)) out.push(mk);
      });
    });
    return out;
  }
  /** 開いているスマホの画面から、行ごとのやり取りを読む(scan から) */
  function msgFill() {
    var tv = opts.msg && threadView();
    if (!tv) { msgTopAt = 0; return; }
    var who = threadName(tv);
    if (!who) return;
    // いちばん上で、古い分の読み込み(上の「読み込み中」の字)も無く、高さが変わらないまま待てたか
    var atTopNow = tv.scrollTop <= 2 && !tv.querySelector(':scope > p');
    if (!atTopNow) msgTopAt = 0;
    else if (!msgTopAt || tv.scrollHeight !== msgTopH) { msgTopAt = Date.now(); msgTopH = tv.scrollHeight; }
    var topOk = atTopNow && msgTopAt && Date.now() - msgTopAt >= MSG_TOP_WAIT;
    var all = threadSessions(tv).filter(function (s) { return s.bubbles.length; });
    var mine = function (s) { return s.bubbles.some(function (b) { return b.right; }); };
    var me = myName(), changed = false;
    // 「やり取りしました」= 自分の発言があって閉じたやり取り。「届きました」= 相手から始まり、返事をしなかったか進行中のやり取り
    [[msgLineKeys(who, true), all.filter(function (s) { return !s.open && mine(s); })],
     [msgLineKeys(who, false), all.filter(function (s) { return !s.bubbles[0].right && (s.open || !mine(s)); })]].forEach(function (pair) {
      var lines = pair[0], ss = pair[1];
      for (var j = 1; j <= Math.min(lines.length, ss.length); j++) {
        var s = ss[ss.length - j], key = lines[lines.length - j];
        if (s.top && !topOk) continue;
        var ms = s.bubbles.map(function (b) { return { name: b.right ? me : who, right: b.right, text: b.text }; });
        var was = msgReads.get(key);
        if (!was || JSON.stringify(was) !== JSON.stringify(ms)) { msgReads.set(key, ms); changed = true; }
      }
    });
    return changed;
  }
  function msgsLeft() { return msgLineKeys().filter(function (k) { return !msgReads.has(k); }).length; }
  /** 案内の文 */
  function msgGuide() {
    var all = msgLineKeys();
    if (!all.length) return null;
    if (!opts.msg) return { text: 'メッセージのやり取りの中身も保存するときは、下の「メッセージの中身を入れる」をオンにしてください。' };
    var left = all.filter(function (k) { return !msgReads.has(k); }).length;
    if (!left) return null;
    var tv = threadView(), who = tv && threadName(tv);
    if (who) {
      var here = msgLineKeys(who).filter(function (k) { return !msgReads.has(k); }).length;
      if (here) return { text: 'スマホの画面のやり取りを読んでいます。古いやり取りはスマホの画面を上へスクロールすると入ります(まだ ' + here + ' 件)。' };
      return { text: '開いている人とのやり取りは入りました。ほかの人とのやり取りがまだ ' + left + ' 件あります。スマホの画面で、その人とのやり取りを開いてください。' };
    }
    return { text: 'メッセージの行を押すか、プラグインの一覧からスマホの画面を開いて相手を選ぶと、やり取りの中身も保存します(まだ ' + left + ' 件)。プラグインのボタンがこのパネルに隠れるときは、右上の「－」でパネルをたたんでください。' };
  }

  /* ------------------------------------------------------------ 日記(zeta の character-diary プラグイン。1.5.0)
   * プラグインの一覧からだけ開ける(トークの行は無い)。読む画面は日記ごとの article を横にめくる作りで、中は
   * 見出しの行 p(名前の span・「·」・何番目の記録の span)・題 h3・区切り線・段落 p(改行は whitespace-pre-line)。
   * 中身が届くまでは article が無い(回る印だけ)。今の日記と隣の日記だけ中身を持つ。
   * 一覧の画面(題と書き出しの 1 段落)は article ではないので読まない。talklog は押さない(新しく書かせるとピースがかかる)。
   * どの発言の日記か(appliedMessageId)は画面に出ないので、トークのログには入れず、別のファイルで書き出す(exportPlugins。2026-12-08 ユーザーが案 B を選択)
   */
  var DIARY_ROOT = '[data-testid="character-diary-safe-area"]';
  var diaries = new Map();   // 名前|何番目|題 → { name, nth, seq, title, paragraphs }。初めて読んだ順
  function diaryOpen() { return !!document.querySelector(DIARY_ROOT); }
  function oneLine(s) { return String(s || '').replace(/\s+/g, ' ').trim(); }
  function paraText(p) {
    return p.textContent.replace(/ /g, ' ').split('\n').map(function (l) { return l.replace(/[ \t]+/g, ' ').trim(); })
      .join('\n').replace(/\n{3,}/g, '\n\n').trim();
  }
  function diaryScan() {
    var roots = document.querySelectorAll(DIARY_ROOT), changed = false;
    for (var i = 0; i < roots.length; i++) {
      var arts = roots[i].querySelectorAll('article');
      for (var j = 0; j < arts.length; j++) if (readDiary(arts[j])) changed = true;
    }
    return changed;
  }
  function readDiary(a) {
    var h = a.querySelector('h3');
    if (!h) return false;
    var head = null, paras = [], ps = a.querySelectorAll('p');
    for (var i = 0; i < ps.length; i++) {
      var pos = ps[i].compareDocumentPosition(h);
      if (pos & 4) { if (!head) head = ps[i]; }              // 題より前 = 見出しの行
      else if (pos & 2) { var t = paraText(ps[i]); if (t) paras.push(t); }   // 題より後 = 段落
    }
    if (!paras.length) return false;
    var spans = head ? head.querySelectorAll('span') : [];
    var name = spans.length ? oneLine(spans[0].textContent) : '';
    var nth = spans.length > 1 ? oneLine(spans[spans.length - 1].textContent) : '';
    var title = oneLine(h.textContent);
    var m = nth.match(/\d+/);
    var d = { name: name, nth: nth, seq: m ? +m[0] : null, title: title, paragraphs: paras };
    var key = name + '|' + nth + '|' + title, was = diaries.get(key);
    if (was && JSON.stringify(was) === JSON.stringify(d)) return false;
    diaries.set(key, d);
    return true;
  }
  /** 書き出す順: 人は初めて読んだ順、同じ人の中は何番目かの順(番号の無い物は読んだ順で後ろ) */
  function diaryList() {
    var names = [], by = {};
    diaries.forEach(function (d) {
      if (!by[d.name]) { by[d.name] = []; names.push(d.name); }
      by[d.name].push(d);
    });
    var out = [];
    names.forEach(function (n) {
      by[n].map(function (d, i) { return { d: d, i: i }; }).sort(function (x, y) {
        var a = x.d.seq, b = y.d.seq;
        if (a !== null && b !== null && a !== b) return a - b;
        if ((a === null) !== (b === null)) return a === null ? 1 : -1;
        return x.i - y.i;
      }).forEach(function (o) { out.push(o.d); });
    });
    return out;
  }
  function diaryCounts() {
    var c = {}, names = [];
    diaries.forEach(function (d) { var n = d.name || '名前なし'; if (!c[n]) { c[n] = 0; names.push(n); } c[n]++; });
    return names.map(function (n) { return n + ' ' + c[n]; }).join('・');
  }
  function diaryGuide() {
    var n = diaries.size;
    return { text: n ? '日記を読んでいます(' + n + '冊)。めくると、ほかの日記も入ります。' : '日記を開くと、その日記を保存します。' };
  }

  /* ------------------------------------------------------------ スマホをのぞく(zeta の phone-peek プラグイン。1.6.0)
   * プラグインの一覧からだけ開ける。持ち主を選ぶ画面(phone-peek-select。選んだ人は aria-pressed の button)→ ロック画面 →
   * ホーム画面(phone-peek-home-screen。上に時刻と日付)→ アプリ。前の記録も、選ぶ画面から同じ作りのスマホで開く。
   * アプリの画面に目印は無く、アプリの名前は訳文なので、並び方の特徴でアプリを見分ける(作業メモ notes/zeta-screen.md の 2)。
   * 利用者が開いた画面だけ読み、押さない(新しく覗くとピースがかかる)。どの発言の時点のスマホかは画面に出ないので、
   * 日記と同じ別のファイルに入れる(2026-12-08)。同じ人でも覗いた時点ごとに中身が違うので、持ち主とホーム画面の日付で分ける
   */
  var PHONE_ROOT = '[data-testid="phone-peek-panel"]';
  var PHONE_APPS = ['calls', 'threads', 'videos', 'notes', 'wallet', 'browser', 'weather', 'events'];   // zeta のホーム画面の並び
  var PHONE_NAMES = { calls: '電話', threads: 'メッセージ', videos: 'Zプレイ', notes: 'メモ', wallet: 'ウォレット', browser: 'ブラウザ', weather: '天気', events: 'カレンダー' };
  var phones = new Map();   // 持ち主|ホーム画面の日付 → スマホ。初めて読んだ順
  var phoneOwner = '', phoneDate = '', phoneTime = '', phoneWhere = '';   // phoneWhere: select・home・app(案内に使う)
  function phoneOpen() { return !!document.querySelector(PHONE_ROOT); }
  function txt(e) { return e ? oneLine(e.textContent) : ''; }
  function kids(e) { return e ? Array.prototype.slice.call(e.children) : []; }
  function hasCls(e, c) { return !!(e && e.classList && e.classList.contains(c)); }
  function newPhone(owner, date) {
    return { owner: owner, date: date, time: '', titles: {}, subs: {}, calls: [], threads: [], notes: [], videos: [], browser: [], events: [],
      wallet: { card: '', items: [] }, weather: null };
  }
  function curPhone() {
    var key = phoneOwner + '|' + phoneDate, p = phones.get(key);
    if (!p) { p = newPhone(phoneOwner, phoneDate); phones.set(key, p); }
    if (phoneTime && !p.time) p.time = phoneTime;
    return p;
  }
  /** 持ち主か日付が後から分かったとき(パネルを開く前にスマホを開いていたなど)、分からないまま読んだ分を付け替える */
  function rekeyPhone(owner, date) {
    var from = phoneOwner + '|' + phoneDate, to = owner + '|' + date;
    phoneOwner = owner; phoneDate = date;
    if (from === to || !phones.has(from)) return;
    var p = phones.get(from);
    phones.delete(from);
    if (phones.has(to)) { mergePhone(phones.get(to), p); return; }
    p.owner = owner; p.date = date;
    phones.set(to, p);
  }
  function mergePhone(a, b) {
    PHONE_APPS.forEach(function (k) { if (b.titles[k] && !a.titles[k]) a.titles[k] = b.titles[k]; if (b.subs[k] && !a.subs[k]) a.subs[k] = b.subs[k]; });
    mergeList(a.calls, b.calls, keyCall); mergeList(a.videos, b.videos, keyVideo); mergeList(a.browser, b.browser, keyBrowser);
    mergeList(a.events, b.events, keyEvent); mergeList(a.wallet.items, b.wallet.items, keyPay);
    if (!a.wallet.card) a.wallet.card = b.wallet.card;
    if (!a.weather) a.weather = b.weather;
    b.threads.forEach(function (t) { var x = findBy(a.threads, 'name', t.name); if (!x) a.threads.push(t); else if (t.messages && !x.messages) x.messages = t.messages; });
    b.notes.forEach(function (n) { var x = findBy(a.notes, 'title', n.title); if (!x) a.notes.push(n); else if (n.body !== null && x.body === null) { x.body = n.body; x.stamp = n.stamp; } });
  }
  function findBy(arr, k, v) { for (var i = 0; i < arr.length; i++) if (arr[i][k] === v) return arr[i]; return null; }
  function keyCall(x) { return [x.name, x.dir, x.dur, x.when].join('|'); }
  function keyVideo(x) { return [x.day, x.title, x.channel, x.watched].join('|'); }
  function keyBrowser(x) { return [x.text, x.sub, x.when].join('|'); }
  function keyEvent(x) { return [x.title, x.date, x.time].join('|'); }
  function keyPay(x) { return [x.merchant, x.date, x.amount, x.memo].join('|'); }
  /**
   * 一覧を継ぎ足す。今の画面が前に読んだ分を全部含んでいれば画面の順に置き換え、
   * そうでなければ(カレンダーで日を選んで絞ったときなど)無い物だけ後ろに足す。変わったら true
   */
  function mergeList(arr, items, keyf) {
    var have = arr.map(keyf), now = items.map(keyf);
    if (have.every(function (k) { return now.indexOf(k) >= 0; })) {
      var ch = now.length !== have.length || now.some(function (k, i) { return k !== have[i]; });
      arr.length = 0;
      Array.prototype.push.apply(arr, items);
      return ch;
    }
    var n = 0;
    items.forEach(function (x, i) { if (have.indexOf(now[i]) < 0) { arr.push(x); have.push(now[i]); n++; } });
    return n > 0;
  }

  function phoneScan() {
    var root = document.querySelector(PHONE_ROOT);
    if (!root) { phoneWhere = ''; return false; }
    var sel = root.querySelector('[data-testid="phone-peek-select"]');
    if (sel) {
      // 選ぶ画面では、次に開くスマホの持ち主だけ覚える(日付はホーム画面で分かる)
      var on = sel.querySelector('button[aria-pressed="true"]');
      var nm = on ? oneLine(on.getAttribute('aria-label') || on.textContent) : '';
      if (nm) phoneOwner = nm;
      phoneDate = ''; phoneTime = ''; phoneWhere = 'select';
      return false;
    }
    var home = root.querySelector('[data-testid="phone-peek-home-screen"]');
    if (home) {
      var ps = home.querySelectorAll('p');
      if (ps.length >= 2) { rekeyPhone(phoneOwner, txt(ps[1])); phoneTime = txt(ps[0]); }
      phoneWhere = 'home';
      return false;
    }
    phoneWhere = 'app';
    return readPhoneApp(root);
  }
  /** 持ち主の名前が画面に出ていたら(ウォレットのカード・設定)、まだ分からないときだけ使う */
  function ownerSeen(name) { if (name && !phoneOwner) rekeyPhone(name, phoneDate); }
  function readPhoneApp(root) {
    // 設定(切り替えのスイッチがある画面)は持ち主の名前だけ見る
    if (root.querySelector('[role="switch"]')) {
      var big = root.querySelector('span.text-lg');
      ownerSeen(txt(big));
      return false;
    }
    var head = null, hs = root.querySelectorAll('h3');
    for (var i = 0; i < hs.length; i++) if (hasCls(hs[i], 'text-2xl')) { head = hs[i]; break; }
    var title = txt(head), sub = head && head.nextElementSibling && head.nextElementSibling.tagName === 'P' ? txt(head.nextElementSibling) : '';
    // やり取りの画面: 吹き出し(p.rounded-2xl)が並ぶ。上の見出しが相手の名前
    var bubbles = Array.prototype.filter.call(root.querySelectorAll('p.rounded-2xl'), function (b) { return hasCls(b.parentElement, 'items-end'); });
    if (bubbles.length) return readPhoneThread(root, bubbles);
    var art = root.querySelector('article');
    if (art && art.querySelector('h4')) return readPhoneNote(root, art);
    var h4 = root.querySelector('h4');
    if (h4) return readPhoneWeather(h4);
    var lis = root.querySelectorAll('ul > li'), app = '', rows = [];
    for (var j = 0; j < lis.length; j++) {
      var k = phoneLiKind(lis[j]);
      if (!k) continue;
      if (!app) app = k;
      if (k !== app) continue;
      var r = PHONE_READ[k](lis[j]);
      if (r) rows.push(r);
    }
    if (!app) return false;
    var p = curPhone(), changed = false;
    if (title && p.titles[app] !== title) { p.titles[app] = title; changed = true; }
    if (sub && p.subs[app] !== sub) { p.subs[app] = sub; changed = true; }
    if (app === 'wallet') {
      var card = Array.prototype.filter.call(root.querySelectorAll('span'), function (s) { return /^•{2,}/.test(txt(s)); })[0];
      if (card) { ownerSeen(txt(card.previousElementSibling)); if (p.wallet.card !== txt(card)) { p.wallet.card = txt(card); changed = true; } }
      return mergeList(p.wallet.items, rows, keyPay) || changed;
    }
    if (app === 'threads') {
      rows.forEach(function (r) {
        var t = findBy(p.threads, 'name', r.name);
        if (!t) { r.messages = null; r.unreadAt = -1; r.unreadLabel = ''; p.threads.push(r); changed = true; return; }
        if (t.when !== r.when || t.last !== r.last || t.unread !== r.unread) { t.when = r.when; t.last = r.last; t.unread = r.unread; changed = true; }
      });
      return changed;
    }
    if (app === 'notes') {
      rows.forEach(function (r) {
        var n = findBy(p.notes, 'title', r.title);
        if (!n) { r.stamp = ''; r.body = null; p.notes.push(r); changed = true; return; }
        if (n.when !== r.when || n.preview !== r.preview) { n.when = r.when; n.preview = r.preview; changed = true; }
      });
      return changed;
    }
    var keyf = { calls: keyCall, videos: keyVideo, browser: keyBrowser, events: keyEvent }[app];
    return mergeList(p[app], rows, keyf) || changed;
  }
  /** li の作りでアプリを見分ける(どれでもなければ '') */
  function phoneLiKind(li) {
    var c = kids(li), f = c[0];
    if (!f) return '';
    if (f.tagName === 'BUTTON') {   // メッセージの一覧(頭文字の丸) と メモの一覧(角丸の印)
      var g = f.firstElementChild;
      if (hasCls(g, 'relative')) return 'threads';
      if (hasCls(g, 'rounded-lg')) return 'notes';
      return '';
    }
    if (li.querySelector('[data-testid="phone-peek-video-cover"]')) return 'videos';
    if (f.tagName.toLowerCase() === 'svg') return 'calls';
    if (hasCls(f, 'w-1')) return 'events';
    if (hasCls(f, 'rounded-lg') && c.length >= 3) return 'browser';
    if (c.length === 2 && hasCls(c[1], 'tabular-nums')) return 'wallet';
    return '';
  }
  /** span の中の文字のある span(区切りの縦線は aria-hidden で文字が無い) */
  function textSpans(e) { return kids(e).filter(function (s) { return s.getAttribute('aria-hidden') !== 'true' && txt(s); }).map(txt); }
  var PHONE_READ = {
    calls: function (li) {
      var c = kids(li), col = kids(c[1]), meta = textSpans(col[1]);
      return { name: txt(col[0]), dir: meta[0] || '', dur: meta.slice(1).join(' '), when: txt(c[2]) };
    },
    threads: function (li) {
      var b = li.firstElementChild, col = kids(b.children[1]), top = kids(col[0]);
      return { name: txt(top[0]), when: txt(top[1]), last: txt(col[1]), unread: !!b.querySelector('[role="img"]') };
    },
    notes: function (li) {
      var b = li.firstElementChild, col = kids(b.children[1]), top = kids(col[0]);
      return { title: txt(top[0]), when: txt(top[1]), preview: txt(col[1]) };
    },
    videos: function (li) {
      var sec = li.closest('section'), hd = sec && sec.querySelector('header'), hk = kids(hd);
      var cover = li.querySelector('[data-testid="phone-peek-video-cover"]');
      var col = kids(kids(li)[1]);
      return { day: txt(hk[0]), aside: txt(hk[1]), title: txt(col[0]), channel: txt(col[1]), watched: txt(col[2]), cover: txt(cover) };
    },
    browser: function (li) {
      var c = kids(li), col = kids(c[1]);
      return { text: txt(col[0]), sub: txt(col[1]), when: txt(c[2]) };
    },
    events: function (li) {
      var c = kids(li), col = kids(c[1]), dt = textSpans(col[1]);
      return { title: txt(col[0]), date: dt[0] || '', time: dt.slice(1).join(' '), place: txt(col[2]) };
    },
    wallet: function (li) {
      var c = kids(li), col = kids(c[0]), meta = textSpans(col[1]);
      return { merchant: txt(col[0]), category: meta.length > 1 ? meta[0] : '', date: meta[meta.length - 1] || '', memo: txt(col[2]), amount: txt(c[1]) };
    }
  };
  /** やり取りの中: 日付の区切り p(真ん中寄せ)・未読の区切り p・吹き出しの行 div(自分の発言は flex-row-reverse。時刻はまとまりの最後にだけ) */
  function readPhoneThread(root, bubbles) {
    var h = null, hs = root.querySelectorAll('h3');
    for (var i = 0; i < hs.length; i++) if (hasCls(hs[i], 'text-center')) { h = hs[i]; break; }
    var name = txt(h), box = bubbles[0].parentElement.parentElement;
    var msgs = [], day = '', unreadAt = -1, unreadLabel = '';
    kids(box).forEach(function (e) {
      if (e.tagName === 'P') {
        if (hasCls(e, 'text-center')) day = txt(e);
        else { unreadAt = msgs.length; unreadLabel = txt(e); }
        return;
      }
      var b = e.querySelector('p');
      if (!b) return;
      var t = e.querySelector('time');
      msgs.push({ from: hasCls(e, 'flex-row-reverse') ? 'owner' : 'contact', text: paraText(b), day: day, time: txt(t), at: t ? t.getAttribute('datetime') || '' : '' });
    });
    if (!name || !msgs.length) return false;
    var p = curPhone(), t = findBy(p.threads, 'name', name);
    if (!t) { t = { name: name, when: '', last: msgs[msgs.length - 1].text, unread: false, messages: null, unreadAt: -1, unreadLabel: '' }; p.threads.push(t); }
    if (t.messages && JSON.stringify(t.messages) === JSON.stringify(msgs) && t.unreadAt === unreadAt) return false;
    t.messages = msgs; t.unreadAt = unreadAt; t.unreadLabel = unreadLabel;
    return true;
  }
  /** メモを開いた画面: article の中に 更新日時の p・題 h4・本文 p(改行はそのまま)。上の戻るの横にアプリの名前 */
  function readPhoneNote(root, art) {
    var ps = art.querySelectorAll('p'), title = txt(art.querySelector('h4'));
    if (!title) return false;
    var stamp = txt(ps[0]), body = ps.length > 1 ? paraText(ps[ps.length - 1]) : '';
    var p = curPhone(), n = findBy(p.notes, 'title', title);
    var app = root.querySelector('span.text-primary-300');
    if (app && txt(app) && !p.titles.notes) p.titles.notes = txt(app);
    if (!n) { n = { title: title, when: '', preview: '', stamp: '', body: null }; p.notes.push(n); }
    if (n.body === body && n.stamp === stamp) return false;
    n.body = body; n.stamp = stamp;
    return true;
  }
  /** 天気: 場所の h4 の前後の p(前は「現在地」などの札、後ろは気温・空模様・日付・観測時刻) */
  function readPhoneWeather(h4) {
    var before = [], after = [], e;
    for (e = h4.previousElementSibling; e; e = e.previousElementSibling) if (txt(e)) before.unshift(txt(e));
    for (e = h4.nextElementSibling; e; e = e.nextElementSibling) if (txt(e)) after.push(txt(e));
    var w = { label: before.join(' '), place: txt(h4), lines: after };
    var p = curPhone();
    if (p.weather && JSON.stringify(p.weather) === JSON.stringify(w)) return false;
    p.weather = w;
    return true;
  }
  function phoneFilled(p) {
    return PHONE_APPS.filter(function (k) {
      if (k === 'wallet') return p.wallet.items.length > 0;
      if (k === 'weather') return !!p.weather;
      return p[k].length > 0;
    });
  }
  /** 書き出す物(中身を一つも読んでいないスマホは入れない) */
  function phoneList() {
    var out = [];
    phones.forEach(function (p) { if (phoneFilled(p).length) out.push(p); });
    return out;
  }
  function phoneLabel(p) { return (p.owner || '持ち主不明') + (p.date ? ' ' + p.date.replace(/\s*\S曜日$/, '') : ''); }   // 案内は短く(曜日は外す)
  function phoneGuide() {
    if (phoneWhere === 'select') return { text: '持ち主を選んでスマホを開くと、見た画面の中身を保存します。' };
    if (phoneWhere === 'home' || phoneWhere === 'app') {
      var p = phones.get(phoneOwner + '|' + phoneDate), n = p ? phoneFilled(p).length : 0;
      return { text: 'スマホを読んでいます(' + (phoneOwner || '持ち主不明') + (n ? '・アプリ' + n + '個' : '') + ')。開いたアプリの中身が入ります。やり取りとメモは、開いた物だけ全文が入ります。' };
    }
    return null;
  }

  /* 日記とスマホは同じ別のファイルに書き出す(1.6.0)。どちらかだけなら、その名前で */
  function plugJoin(d, p) {   // 「日記を2冊」「スマホを1台」「日記2冊とスマホ1台を」(後ろに「書き出しました」などが続く)
    return d && p ? '日記' + d + 'とスマホ' + p + 'を' : d ? '日記を' + d : 'スマホを' + p;
  }
  function plugWhat() {
    var n = diaries.size, m = phoneList().length;
    return plugJoin(n ? n + '冊' : '', m ? m + '台' : '');
  }
  function plugKind() { var n = diaries.size, m = phoneList().length; return n && m ? '日記とスマホ' : m ? 'スマホ' : '日記'; }
  function plugCount() { return diaries.size + phoneList().length; }
  function plugGuide() {
    if (diaryOpen()) return diaryGuide();
    if (phoneOpen()) return phoneGuide();
    var n = diaries.size, list = phoneList();
    if (!n && !list.length) return null;
    var what = plugJoin(n ? n + '冊(' + diaryCounts() + ')' : '', list.length ? list.length + '台(' + list.map(phoneLabel).join('・') + ')' : '');
    return { text: what + '読みました。「' + plugKind() + 'を書き出す」を押すと、トークとは別のファイルに保存します。' };
  }

  /* ------------------------------------------------------------ スクロール */
  function scroller() {
    var one = document.querySelector(SEL.block) || document.querySelector(SEL.name);
    var c = one && one.parentElement;
    while (c && c !== document.body && c !== document.documentElement) {
      var st = getComputedStyle(c);
      if (/(auto|scroll)/.test(st.overflowY) && c.scrollHeight > c.clientHeight + 10) return c;
      c = c.parentElement;
    }
    var se = document.scrollingElement;
    return se && se.scrollHeight > window.innerHeight + 10 ? se : null;
  }
  /*
   * zeta のトーク欄は flex-direction: column-reverse(下から積む)。この場合 scrollTop は
   * いちばん下(最新)が 0 で、上へ行くほどマイナスになる(Chrome/Safari/Firefox 共通)。
   * 「上からの距離」にそろえて判定する。動かす向き(足すと下、引くと上)はどちらも同じ。
   */
  var reversed = function (t) { return t.scrollTop < 0 || getComputedStyle(t).flexDirection === 'column-reverse'; };
  var fromTop = function (t) { return reversed(t) ? t.scrollHeight - t.clientHeight + t.scrollTop : t.scrollTop; };
  var fromBottom = function (t) { return t.scrollHeight - t.clientHeight - fromTop(t); };
  var atTop = function (t) { return fromTop(t) <= 2; };
  var atBottom = function (t) { return fromBottom(t) <= 8; };
  var sleep = function (ms) { return new Promise(function (r) { setTimeout(r, ms); }); };

  var runId = 0;
  /** 画面に並んでいる塊の「顔ぶれ」。描き直されたかどうかの目安 */
  function domSig() {
    var els = document.querySelectorAll(SEL.block);
    if (!els.length) return '0';
    var f = function (e) { return e.getAttribute('data-key') || (e.textContent || '').slice(0, 40); };
    return els.length + '|' + f(els[0]) + '|' + f(els[els.length - 1]);
  }
  /** 画面が描き直されるのを待つ(塊の顔ぶれが変わるまで。変わらなくても ticks×80ms で先へ) */
  async function settle(before, my, ticks) {
    for (var w = 0; w < (ticks || 20) && my === runId; w++) {
      await sleep(80);
      if (domSig() !== before) break;
    }
    await sleep(60);
  }
  /**
   * スクロールして、画面が描き直されるのを待ってから読み取る。
   * 前に見えていた所とつながらなければ(=速すぎたり、古い分の読み込みで画面が跳んだりして間を飛ばした)、戻って間を埋める。
   */
  async function stepBy(t, dy, my) {
    var prev = snap(), before = domSig();
    moveDir = dy < 0 ? -1 : 1;
    t.scrollTop = t.scrollTop + dy;   // 端を越える分はブラウザが止める(下から積む画面では上がマイナス)
    await settle(before, my);
    scan(true);
    if (!joined(prev)) await fillGap(t, prev, my);
    moveDir = 0;
  }
  /**
   * 間を飛ばしたとき: 来た方へ少しずつ戻りながら読み直し、前に見えていた所とつながったら元の位置へ戻る。
   * 戻る幅は初めは細かく(1/4ずつ)、つながらなければ1歩ずつ。前に見えていた所を1画面ぶん過ぎてもだめならあきらめる。
   * (古い分の読み込みが続けて起きると、何十行も跳ぶことがあるので、回数ではなく位置で区切る)
   */
  async function fillGap(t, prev, my, mending) {
    var dir = moveDir || scrollDir || -1;   // 進んでいた向き。戻るのはその逆
    var step = Math.max(80, Math.round(t.clientHeight * 0.45));
    var back = t.scrollTop, filled = false;
    for (var k = 1; k <= (prev.fb === null ? 15 : 3000) && my === runId; k++) {
      var before = domSig(), was = t.scrollTop;
      t.scrollTop = back - dir * step * (k <= 3 ? k / 4 : k - 3);
      if (Math.abs(t.scrollTop - was) < 1) break;   // 端まで戻った
      await settle(before, my, 8);
      scan(true);
      await autoDreams(my);   // 読み込みで画面が跳んだときは、ここでしか見えない行がある
      if (joined(prev)) { filled = true; break; }
      if (prev.fb !== null && dir * (fromBottom(t) - prev.fb) > t.clientHeight) break;
    }
    var b2 = domSig();
    t.scrollTop = back;
    await settle(b2, my);
    scan(true);
    // 埋められなかった・止めたはずみで埋め終わらなかったときは、読み残しとして覚えて後で埋め直す
    if (!filled && !mending) tear(prev);
  }
  /*
   * 読み残し(1.4.8): 画面が跳んで、読まないまま残った間。跳ぶ前に見えていた所 prev(位置 fb つき)と跳んだ先 after の組で覚える。
   * 1.4.7 までは、古い分の読み込みで跳んだ直後に「止める」を押すと、間を埋める途中で終わるか、止めた後の読み込みで跳んだまま残り、
   * 遡り直してもその間を読まず、警告も出なかった(模擬ページで再現。止めずに遡れば抜けない)。
   * 埋まったかは鎖で見る(prev と after が同じ鎖になれば、間を読んだということ。手で動かして読んだ分も埋まる)。
   * 遡り直す前と書き出す前に、近くの読み残しを埋めに行き(mendTorn)、残った分は書き出しの警告に数える。キーの無い画面は今までどおり数えるだけ
   */
  var torn = [];
  // 埋めに行くのは、今の位置から「跳んだ幅＋この画面数」までの読み残しだけ(止めてすぐ遡り直すときは届き、遡り進めた後の遠い所までは動かさない)
  var MEND_NEAR = 4;
  function sameChain(a, b) {
    var seen = {};
    a.forEach(function (k) { if (chainOf.has(k)) seen[chainOf.get(k)] = true; });
    return b.some(function (k) { return seen[chainOf.get(k)] === true; });
  }
  function tear(prev) {
    if (prev.seq || visSeq || !prev.keys.length || !visKeys.length) { gapEvents++; return; }
    if (sameChain(prev.keys, visKeys)) return;
    var dup = torn.some(function (h) { return sameChain(h.prev.keys, prev.keys) && sameChain(h.after, visKeys); });
    if (!dup) torn.push({ prev: prev, after: visKeys.slice(), afterFb: lastFromBottom });
  }
  /** 埋まっていない読み残しのうち、order の from から後にかかる物の数(埋まった物は外す) */
  function tornLeft(from) {
    torn = torn.filter(function (h) { return !sameChain(h.prev.keys, h.after); });
    return torn.filter(function (h) {
      return h.prev.keys.concat(h.after).some(function (k) { return order.indexOf(k) >= (from || 0); });
    }).length;
  }
  async function mendTorn(t, my) {
    tornLeft();
    for (var i = torn.length - 1; i >= 0 && my === runId; i--) {
      var h = torn[i], fb = fromBottom(t);
      if (h.prev.fb === null || h.afterFb === null || sameChain(h.prev.keys, h.after)) continue;
      if (Math.abs(fb - h.prev.fb) > Math.abs(h.afterFb - h.prev.fb) + t.clientHeight * MEND_NEAR) continue;
      moveDir = fb > h.prev.fb ? -1 : 1;   // fillGap は moveDir の逆へ戻りながら読むので、跳ぶ前に見えていた所の方へ向かう
      await fillGap(t, h.prev, my, true);
      moveDir = 0;
    }
    tornLeft();
  }
  /** 少しずつ下ろして、最新まで読み込む(最後の1画面を取りこぼさないため) */
  async function sweepDown() {
    var my = ++runId;
    var t = scroller();
    if (!t) { scan(); return; }
    var stuck = 0;
    scan();
    for (var i = 0; i < 800 && my === runId; i++) {
      if (atBottom(t)) break;
      var prev = fromTop(t);
      await stepBy(t, Math.max(80, Math.round(t.clientHeight * 0.45)), my);
      await autoDreams(my);
      stuck = fromTop(t) <= prev ? stuck + 1 : 0;
      if (stuck > 3) break;
    }
    scan();
    await autoDreams(my);
  }
  /*
   * 前回の続き(1.4.3): 書き出しに成功したら、新しい方の塊のキーを 5 つ覚える(置き場は memGet・memSet。書き出し 30 回分まで)。
   * 部屋の番号は覚えない。zeta の発言のキー(message-<id>)は部屋をまたいで重ならないので、遡る途中で覚えたキーが出てきたら、そこが前回の終わり。
   * 最後の返答を作り直すとキーが変わるので、5 つのうち見つかったいちばん新しい物を使う
   */
  var LAST_KEY = 'userkit:talklog:last', LAST_KEEP = 5, LAST_MAX = 30;
  /*
   * 今回だけ最初から(1.4.8): 前回の終わりで止まっている間は「自動で遡る」が「最初まで遡る」になり、押すとこの回だけ前回の続きを使わない。
   * 「前回の続きから」(opts.cont)は覚えて全部の部屋に効くので、1 つの部屋を取り直すために外すと、次の部屋も最初まで遡っていた(2026-12-07 ユーザー)。
   * fromStart は覚えない。最初から書き出し終えたとき(途中までの書き出しは除く)・「止める」・パネルを開き直したときに戻す
   */
  var fromStart = false;
  function useCont() { return opts.cont && !fromStart; }
  var CLIMB_CAP = 1000;   // 自動で遡るは、1 回でこの数の塊を読み込んだら止まる(続けるときはもう一度押す)
  /*
   * 遡る前の書き出しを防ぐ(1.4.5): 「書き出す」は、いちばん上(か前回の書き出しの終わり)まで来るか、「自動で遡る」を押した後でないと押せない。
   * 手でスクロールしたときは、上の端で TOP_WAIT の間、古い発言が足されなければ、いちばん上とみなす(自動で遡るの終わり方と同じ考え)。
   * 途中までの書き出し(止めた後・1000 件で止まった後)は、前回の終わりを覚え直さない(次の「前回の続きから」が間を飛ばさないように)
   */
  var reachedTop = false, climbed = false, topAt = 0, topH = 0, TOP_WAIT = 6000;
  /** 書き出す範囲が最初(か前回の終わり)から始まるか */
  function reachedStart() { return reachedTop || (useCont() && prevEnd() >= 0) || !scroller(); }
  function exportReady() { return climbed || reachedStart(); }
  /** 手でスクロールして、いちばん上に着いたか(idleScan から) */
  function watchTop() {
    if (reachedTop || state === 'sweeping' || state === 'climbing' || state === 'exporting') { topAt = 0; return; }
    var t = scroller();
    if (!t || !atTop(t)) { topAt = 0; return; }
    if (!topAt || t.scrollHeight !== topH) { topAt = Date.now(); topH = t.scrollHeight; return; }
    if (Date.now() - topAt < TOP_WAIT) return;
    reachedTop = true;
    if (state === 'ready' || state === 'paused') setState('top'); else updatePanel();
  }
  function lastList() {
    try { var a = JSON.parse(memGet(LAST_KEY) || '[]'); return Array.isArray(a) ? a : []; } catch (e) { return []; }
  }
  var endSet = null;   // 覚えたキーの集まり(読み直しを避ける。覚え直したら作り直す)
  function lastKeys() {
    if (endSet) return endSet;
    var set = {};
    lastList().forEach(function (e) { (e && Array.isArray(e.k) ? e.k : []).forEach(function (k) { set[k] = true; }); });
    return (endSet = set);
  }
  /** order の中で、前回の書き出しの終わり(覚えたキーのうち、いちばん新しい物)の位置。無ければ -1 */
  function prevEnd(set) {
    set = set || lastKeys();
    for (var i = order.length - 1; i >= 0; i--) if (set[order[i]]) return i;
    return -1;
  }
  function newestKeys() {
    var out = [];
    for (var i = order.length - 1; i >= 0 && out.length < LAST_KEEP; i--) if (/^message-/.test(order[i])) out.push(order[i]);
    return out;
  }
  function rememberEnd(keys) {
    if (!keys || !keys.length) return;
    try {
      var a = lastList().filter(function (e) { return e && Array.isArray(e.k) && e.k.join() !== keys.join(); });
      a.push({ k: keys, t: Date.now() });
      memSet(LAST_KEY, JSON.stringify(a.slice(-LAST_MAX)));
    } catch (e) { /* 覚えられなければ、次は最初まで遡る */ }
    endSet = null;
  }

  /** 一番上(最初の発言)まで自動で遡る。古い分の読み込みを待ちながら進む */
  async function climbUp() {
    var my = ++runId;
    climbed = true;
    var t = scroller();
    if (!t) { scan(); return; }
    setState('climbing');
    var still = 0, from = order.length, ends = useCont() ? lastKeys() : {}, stop = 'top';
    scan();
    await autoDreams(my);
    // 前に止めたはずみの読み残しがあれば、先に埋める(1.4.8)
    if (torn.length) { await mendTorn(t, my); from = order.length; }
    while (my === runId) {
      // 前回の書き出しの終わりまで来た / 1 回で読み込む数の上限に来た
      if (useCont() && prevEnd(ends) >= 0) { stop = 'cont'; break; }
      if (order.length - from >= CLIMB_CAP) { stop = 'paused'; break; }
      if (atTop(t)) {
        var h0 = t.scrollHeight, prev = snap();
        await sleep(2000);   // 古い発言の読み込みを待つ(1.4.3 で 1.2 秒から延ばした)
        // 読み込んだはずみで画面が跳んで、間を飛ばすことがある → つながるまで戻って読み直す
        moveDir = -1;
        scan(true);
        if (!joined(prev)) await fillGap(t, prev, my);
        moveDir = 0;
        await autoDreams(my);
        if (t.scrollHeight === h0 && atTop(t)) { if (++still >= 3) break; } else still = 0;
        continue;
      }
      still = 0;
      await stepBy(t, -Math.max(80, Math.round(t.clientHeight * 0.45)), my);
      await autoDreams(my);
    }
    scan();
    if (my !== runId) return;
    if (stop === 'top') reachedTop = true;
    setState(stop);
  }
  // 止めたら前回の続きに戻す(最初まで遡る途中で止めても、前回の終わりから後を書き出せる。続けるときはもう一度「最初まで遡る」)
  function stopRun() { runId++; fromStart = false; setState('ready'); }

  /* ------------------------------------------------------------ 書き出し */
  /** 書き出す範囲の始め。前回の続きからなら、前回の終わりの塊(重ねて 1 つ入れる)。無ければ最初から */
  function collectFrom() { return useCont() ? Math.max(0, prevEnd()) : 0; }
  function collect() {
    var out = [];
    var seenMsg = {};
    order.forEach(function (k) {
      var b = blocks.get(k);
      if (b && !b.local) b.items.forEach(function (x) { seenMsg[x.name + '|' + x.body] = true; });
    });
    order.slice(collectFrom()).forEach(function (k) {
      var b = blocks.get(k);
      if (!b) return;
      var noteN = 0;
      b.items.forEach(function (x) {
        var mk = x.note ? k + '#' + (noteN++) : '';   // メッセージの行のキー(msgLineKeys と同じ数え方)
        // 送った直後の返答(local-reply)が、あとで本番の行に置き直されて二重になったら落とす
        if (b.local && seenMsg[x.name + '|' + x.body]) return;
        // メッセージの行(note)は地の文の形で入れるが、地の文を外しても残す(物語の文ではなく、やり取りがあった印なので)
        if (x.kind === 'narration' && !opts.narration && !x.note) return;
        if (x.kind === 'info' && !opts.info) return;
        var o = { kind: x.kind, name: x.name, right: x.right, body: x.body };
        if (x.note) {
          o.note = x.note;
          // 読んだやり取りは、行の文のあとに「名前：文」で続け(読む側がメッセージを知らなくても地の文として出る)、messages にもそのまま持たせる
          var ms = opts.msg && x.who && msgReads.get(mk);
          if (ms) {
            o.body = x.body + '\n\n' + ms.map(function (m) { return m.name + '：' + m.text; }).join('\n');
            o.messages = ms.map(function (m) { return { name: m.name, right: m.right, text: m.text }; });
          }
        }
        out.push(o);
      });
      // 夢は、その返答の後ろに地の文として入れる(「☾〜の夢」の行と空行で区切った段落。読む側が夢を知らなくても地の文として出る)。
      // dream にはページの区切りもそのまま持たせる(1.3.x は dream: true で、段落を改行 1 つでつないでいた)
      var d = opts.dream && dreams.get(k);
      if (d) out.push({ kind: 'narration', name: '', right: false,
        body: '☾' + d.title + '\n\n' + [].concat.apply([], d.pages).join('\n\n'),
        dream: { title: d.title, pages: d.pages.map(function (pg) { return pg.slice(); }) } });
    });
    return out;
  }

  function esc(s) { return String(s).replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; }); }
  function lineHtml(body) {
    return body.split('\n').map(function (l) {
      l = l.trim();
      if (!l) return '';
      var action = /^\*[^*].*\*$/.test(l) && l.indexOf('**') === -1;
      var h = esc(l).replace(/\*\*(.+?)\*\*/g, '<b>$1</b>').replace(/\*(.+?)\*/g, '<i>$1</i>');
      return '<p' + (action ? ' class="act"' : '') + '>' + h + '</p>';
    }).filter(Boolean).join('');
  }
  // 日記とスマホを開いている間は見出しが見つからず、題が「zeta」になっていた(2026-12-08 の実際の書き出し)。
  // トーク画面で見つけたトーク名を覚えておき、見つからないときに使う(1.6.1。読み取りのたびに idleScan で覚え直す)
  var roomTitle = '';
  // zeta の枠の v2(2026-12-12 から Web で使われている)は、トーク名の見出しが枠の中に無く、親のページ(zeta-ai.io)にある。
  // ページで動いている talklog が見出しを読んで渡した名前(1.6.2。takeHostTitle。1.6.1 はここが無く、題がすべて「zeta」になった)
  var hostRoom = '';
  function headText(sel) { var el = document.querySelector(sel); return el ? el.textContent.trim() : ''; }
  function pageTitle() {
    var t = (document.title || '').replace(/\s*[-|｜]\s*zeta.*$/i, '').trim();
    // zeta のページタイトルは「zeta」だけなので、画面上部のヘッダーにあるトーク名を使う
    if (!t || /^zeta$/i.test(t)) {
      // 枠の v1 は枠の中の見出し(chat-header-profile の .title16)、以前の画面は Header の中。どちらも無ければページから受け取った名前。
      // .title16.truncate だけで探すのはその後(v2 の枠では、発言を選ぶ画面の見出しにも当たる)
      var hd = headText('[data-testid="chat-header-profile"] .title16') || headText(SC('Header') + ' .title16') || headText(SC('Header') + ' .truncate') ||
        hostRoom || headText('.title16.truncate') || roomTitle;
      if (hd) t = hd;
    }
    if (t && !/^zeta$/i.test(t)) roomTitle = t;
    return t || 'トーク';
  }
  /** 枠の中: ページの talklog から受け取ったトーク名を覚える(空や「zeta」は覚えない) */
  function takeHostTitle(v) {
    if (typeof v !== 'string') return;
    v = v.trim().slice(0, 200);
    if (v && !/^zeta$/i.test(v)) hostRoom = v;
  }

  /** cont = 前回の書き出しの続きから書き出したか(見出しの下と JSON の continued に入れる) */
  function buildHtml(items, cont) {
    var title = pageTitle();
    var now = new Date();
    var rows = items.map(function (x) {
      var cls = x.dream ? 'nar dream' : x.note ? 'nar note' : x.kind === 'narration' ? 'nar' : x.kind === 'info' ? 'info' : (x.right ? 'me' : 'them');
      // メッセージの中身は、行の文の下にスマホの吹き出しのように並べる(文の欄には行の文だけ)
      var phone = x.messages && x.messages.length ? '<div class="ph">' + x.messages.map(function (m) {
        return '<p class="pb ' + (m.right ? 'r' : 'l') + '">' + esc(m.text) + '</p>';
      }).join('') + '</div>' : '';
      return '<div class="m ' + cls + '">' + (x.name && x.kind !== 'narration' ? '<div class="nm">' + esc(x.name) + '</div>' : '') +
        '<div class="bb">' + lineHtml(phone ? x.body.split('\n')[0] : x.body) + '</div>' + phone + '</div>';
    }).join('\n');
    var meta = { app: 'talklog', version: 1, tool: VER, title: title, savedAt: now.toISOString() };
    if (cont) meta.continued = true;
    meta.items = items;
    var data = JSON.stringify(meta)
      .replace(/</g, '\\u003c');
    var css = [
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
    return '<!DOCTYPE html><html lang="ja"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">' +
      '<title>' + esc(title) + ' — talklog</title><style>' + css + '</style></head><body><div class="wrap">' +
      '<header><h1>' + esc(title) + '</h1><div class="meta">書き出し: ' + esc(now.toLocaleString('ja-JP')) + ' ／ ' + items.length + '件' + (cont ? ' ／ 前回の書き出しの続きから' : '') + '</div></header>' +
      rows +
      '<footer>talklog で保存したトークです(zeta非公式ツール)。発言の日時は保存されません。</footer>' +
      '</div><script type="application/json" id="talklog-data">' + data + '</' + 'script></body></html>';
  }

  /** kind = 名前に足す種類(「日記」など)。親のページは talklog_ で始まる名前だけ受け取る(hostListen) */
  function fileName(kind) {
    var d = new Date(), p = function (n) { return String(n).padStart(2, '0'); };
    var t = pageTitle().replace(/[\\/:*?"<>|\u0000-\u001f]/g, '').replace(/\s+/g, '_').slice(0, 30) || 'talk';
    return 'talklog_' + t + (kind ? '_' + kind : '') + '_' + d.getFullYear() + p(d.getMonth() + 1) + p(d.getDate()) + '-' + p(d.getHours()) + p(d.getMinutes()) + '.html';
  }

  /**
   * 日記とスマホのファイル(日記 1.5.0・スマホ 1.6.0)。トークのログとは別のファイル。
   * 日記は人ごとに何番目かの順、スマホは持ち主と日付ごとに、zeta のホーム画面の並びでアプリを並べる。
   * JSON は id="talklog-plugins"(トークのログの talklog-data とは別。ログを読む道具に入れても、ログとは取り違えない)
   */
  function buildPlugHtml(list, plist) {
    var title = pageTitle(), now = new Date();
    var names = [], by = {};
    list.forEach(function (d) { if (!by[d.name]) { by[d.name] = []; names.push(d.name); } by[d.name].push(d); });
    var body = names.map(function (n) {
      return '<section><h2>' + esc(n ? n + 'の日記' : '日記') + '</h2>' + by[n].map(function (d) {
        return '<article>' + (d.nth ? '<div class="nth">' + esc(d.nth) + '</div>' : '') + '<h3>' + esc(d.title) + '</h3>' +
          d.paragraphs.map(function (p) { return '<p>' + esc(p) + '</p>'; }).join('') + '</article>';
      }).join('\n') + '</section>';
    }).join('\n');
    body += plist.map(phoneHtml).join('\n');
    var data = JSON.stringify({ app: 'talklog', kind: 'plugins', version: 1, tool: VER, title: title, savedAt: now.toISOString(), diaries: list, phones: plist })
      .replace(/</g, '\\u003c');
    var meta = [];
    if (list.length) meta.push('日記 ' + list.length + '冊');
    if (plist.length) meta.push('スマホ ' + plist.length + '台');
    var kind = list.length && plist.length ? '日記とスマホ' : plist.length ? 'スマホ' : '日記';
    var css = [
      ':root{--bg:#f5f7fb;--card:#fff;--line:#e6e3fa;--text:#2c2c2c;--muted:#6b6478;--accent:#6d5dfc}',
      '*{box-sizing:border-box}body{margin:0;background:var(--bg);color:var(--text);font:15px/1.75 "Hiragino Sans","Yu Gothic UI","Meiryo",system-ui,sans-serif}',
      '.wrap{max-width:760px;margin:0 auto;padding:28px 18px 60px}',
      'header{border-bottom:3px solid var(--accent);padding-bottom:12px;margin-bottom:22px}',
      'h1{font-size:20px;margin:0 0 4px}.meta{font-size:12px;color:var(--muted)}',
      'h2{font-size:16px;margin:30px 0 12px;color:var(--accent)}',
      'article{background:var(--card);border:1px solid var(--line);border-radius:14px;padding:18px 22px 20px;margin:0 0 16px}',
      '.nth{font-size:12px;font-weight:700;color:var(--muted)}h3{font-size:17px;margin:4px 0 14px;padding-bottom:12px;border-bottom:1px solid var(--line)}',
      'article p{margin:0 0 12px;white-space:pre-line;overflow-wrap:anywhere}article p:last-child{margin-bottom:0}',
      // スマホ(1.6.0)
      '.phone{background:var(--card);border:1px solid var(--line);border-radius:14px;padding:16px 20px 20px;margin:0 0 18px}',
      '.phone h2{margin:0 0 2px}.phone .when{font-size:12px;color:var(--muted);margin-bottom:6px}',
      '.app{font-size:14px;margin:20px 0 8px;padding-bottom:5px;border-bottom:1px solid var(--line);display:flex;gap:8px;align-items:baseline}',
      '.app small{font-size:11.5px;font-weight:400;color:var(--muted)}',
      '.rows{list-style:none;margin:0;padding:0}.rows li{display:flex;gap:10px;align-items:baseline;padding:6px 0;border-top:1px solid #f0eef8}.rows li:first-child{border-top:0}',
      '.rows .main{flex:1;min-width:0;overflow-wrap:anywhere}.rows .sub{display:block;font-size:12px;color:var(--muted)}.rows .end{flex:none;font-size:12px;color:var(--muted);text-align:right}',
      '.rows .amt{font-size:14px;color:var(--text);font-weight:700}.rows .day{display:block;font-size:12px;font-weight:700;color:var(--accent);padding-top:6px}',
      '.thread{margin:10px 0 14px}.thread h4{font-size:13.5px;margin:0 0 6px}.thread .list{font-size:12px;color:var(--muted);margin:0 0 6px}',
      '.bub{display:flex;gap:6px;align-items:flex-end;margin:3px 0}.bub p{margin:0;max-width:78%;padding:6px 12px;border-radius:16px;background:#f0eef8;white-space:pre-wrap;overflow-wrap:anywhere}',
      '.bub.me{flex-direction:row-reverse}.bub.me p{background:var(--accent);color:#fff}.bub time{flex:none;font-size:10.5px;color:var(--muted)}',
      '.sep{text-align:center;font-size:11.5px;color:var(--muted);margin:8px 0 4px}.sep.unread{display:flex;gap:8px;align-items:center}.sep.unread:before,.sep.unread:after{content:"";flex:1;border-top:1px solid var(--line)}',
      '.note{margin:8px 0 12px}.note .stamp{font-size:11.5px;color:var(--muted)}.note h4{font-size:14px;margin:2px 0 4px}.note p{margin:0;white-space:pre-wrap;overflow-wrap:anywhere}.note .pv{color:var(--muted);font-size:12.5px}',
      '.wx{font-size:14px}.wx b{font-size:16px}',
      'footer{margin-top:40px;font-size:11.5px;color:var(--muted);text-align:center}',
      '@media print{body{background:#fff}article,.phone{break-inside:avoid}}'
    ].join('\n');
    return '<!DOCTYPE html><html lang="ja"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">' +
      '<title>' + esc(title) + ' ' + kind + ' — talklog</title><style>' + css + '</style></head><body><div class="wrap">' +
      '<header><h1>' + esc(title) + '</h1><div class="meta">' + meta.join(' ／ ') + ' ／ 書き出し: ' + esc(now.toLocaleString('ja-JP')) + '</div></header>' +
      body +
      '<footer>talklog で保存した' + (kind === '日記' ? kind : kind + 'の中身') + 'です(zeta非公式ツール)。' + (kind === '日記' ? 'どの場面の日記か' : 'どの場面の物か') + 'は保存されません。</footer>' +
      '</div><script type="application/json" id="talklog-plugins">' + data + '</' + 'script></body></html>';
  }
  /** スマホ 1 台ぶん。アプリの名前と小見出しは zeta の画面に出ていた物(読めなかったときは日本語の名前) */
  function phoneHtml(p) {
    var apps = phoneFilled(p).map(function (k) {
      var h = '<h3 class="app">' + esc(p.titles[k] || PHONE_NAMES[k]) + (p.subs[k] ? '<small>' + esc(p.subs[k]) + '</small>' : '') + '</h3>';
      return h + PHONE_HTML[k](p);
    }).join('\n');
    var when = [p.date, p.time].filter(Boolean).join(' ');
    return '<section class="phone"><h2>' + esc((p.owner ? p.owner + 'の' : '') + 'スマホ') + '</h2>' +
      (when ? '<div class="when">スマホの日時: ' + esc(when) + '</div>' : '') + apps + '</section>';
  }
  function rowLi(main, sub, end) {
    return '<li><span class="main">' + main + (sub ? '<span class="sub">' + esc(sub) + '</span>' : '') + '</span>' + (end ? '<span class="end">' + end + '</span>' : '') + '</li>';
  }
  var PHONE_HTML = {
    calls: function (p) {
      return '<ul class="rows">' + p.calls.map(function (c) { return rowLi(esc(c.name), [c.dir, c.dur].filter(Boolean).join(' '), esc(c.when)); }).join('') + '</ul>';
    },
    threads: function (p) {
      return p.threads.map(function (t) {
        var h = '<div class="thread"><h4>' + esc(t.name) + '</h4>';
        if (!t.messages) return h + '<p class="list">' + esc([t.when, t.last].filter(Boolean).join(' ')) + '(開いていないので、一覧に出ていた分だけ)</p></div>';
        var day = null;
        return h + t.messages.map(function (m, i) {
          var s = '';
          if (m.day !== day) { day = m.day; if (day) s += '<div class="sep">' + esc(day) + '</div>'; }
          if (i === t.unreadAt) s += '<div class="sep unread">' + esc(t.unreadLabel || '未読') + '</div>';
          return s + '<div class="bub' + (m.from === 'owner' ? ' me' : '') + '"><p>' + esc(m.text) + '</p>' + (m.time ? '<time' + (m.at ? ' datetime="' + esc(m.at) + '"' : '') + '>' + esc(m.time) + '</time>' : '') + '</div>';
        }).join('') + '</div>';
      }).join('\n');
    },
    videos: function (p) {
      var day = null;
      return '<ul class="rows">' + p.videos.map(function (v) {
        var d = [v.day, v.aside].filter(Boolean).join(' ');
        var s = d !== day ? '<span class="day">' + esc(d) + '</span>' : '';
        day = d;
        return rowLi(s + esc(v.title), [v.channel, v.cover ? '(' + v.cover + ')' : ''].filter(Boolean).join(' '), esc(v.watched));
      }).join('') + '</ul>';
    },
    notes: function (p) {
      return p.notes.map(function (n) {
        if (n.body === null) return '<div class="note"><div class="stamp">' + esc(n.when) + '</div><h4>' + esc(n.title) + '</h4><p class="pv">' + esc(n.preview) + '(開いていないので、一覧に出ていた分だけ)</p></div>';
        return '<div class="note"><div class="stamp">' + esc(n.stamp || n.when) + '</div><h4>' + esc(n.title) + '</h4><p>' + esc(n.body) + '</p></div>';
      }).join('\n');
    },
    wallet: function (p) {
      return (p.wallet.card ? '<div class="when">カード ' + esc(p.wallet.card) + '</div>' : '') + '<ul class="rows">' + p.wallet.items.map(function (w) {
        return rowLi(esc(w.merchant), [w.category, w.date].filter(Boolean).join(' ／ ') + (w.memo ? ' ／ ' + w.memo : ''), '<span class="amt">' + esc(w.amount) + '</span>');
      }).join('') + '</ul>';
    },
    browser: function (p) {
      return '<ul class="rows">' + p.browser.map(function (b) { return rowLi(esc(b.text), b.sub, esc(b.when)); }).join('') + '</ul>';
    },
    weather: function (p) {
      var w = p.weather;
      return '<div class="wx">' + (w.label ? esc(w.label) + ' ' : '') + '<b>' + esc(w.place) + '</b><br>' + w.lines.map(esc).join(' ／ ') + '</div>';
    },
    events: function (p) {
      return '<ul class="rows">' + p.events.map(function (e) { return rowLi(esc(e.title), [e.date, e.time].filter(Boolean).join(' ') + (e.place ? ' ／ ' + e.place : ''), ''); }).join('') + '</ul>';
    }
  };
  /** 日記とスマホを書き出す。トークのログの状態(前回の続き・遡った所)には触れない */
  var extraBusy = false, extraPrev = null;
  async function exportPlugins() {
    if (extraBusy || !plugCount()) return;
    extraBusy = true;
    diaryScan();
    phoneScan();
    var list = diaryList(), plist = phoneList();
    await askHostTitle();
    var file = { kind: 'extra', name: fileName(plugKind()), html: buildPlugHtml(list, plist), n: list.length + plist.length, what: plugWhat() };
    var ok = true;
    if (!inFrame()) downloadHtml(file.name, file.html);
    else ok = await saveViaHost(file);
    extraBusy = false;
    if (ok) { extraSaved(file); return; }
    pending = file;
    extraPrev = state;
    setState('savefail', file.n);
  }
  function extraSaved(file) {
    if (state === 'savefail') setState(!extraPrev || extraPrev === 'done' || extraPrev === 'savefail' ? 'ready' : extraPrev);
    extraPrev = null;
    say(file.what + '書き出しました。トークのログとは別のファイルです。');
  }

  async function exportNow() {
    if (!exportReady()) return;
    setState('exporting');
    // 最後に、いちばん下まで一度通って取りこぼしを防ぐ
    if (!sawBottom) await sweepDown();
    // 止めたはずみの読み残しを埋めてから集める(1.4.8)
    var t = scroller();
    if (t && torn.length) await mendTorn(t, ++runId);
    scan();
    var items = collect();
    if (!items.length) { setState('ready'); say('発言が見つかりませんでした。トーク画面で開いているか確かめてください。', true); return; }
    var cont = useCont() && prevEnd() >= 0;
    await askHostTitle();
    var file = { name: fileName(), html: buildHtml(items, cont), n: items.length, cont: cont, keys: newestKeys(), partial: !reachedStart(), torn: tornLeft(collectFrom()) };
    if (!inFrame()) { downloadHtml(file.name, file.html); saved(file); return; }
    // iframe の中ではファイルを保存できないので、親のページ(zeta-ai.io)で動いている talklog に渡す
    if (await saveViaHost(file)) { saved(file); return; }
    pending = file;
    setState('savefail', items.length);
  }
  /** 保存できたら、次の「前回の続き」のために終わりを覚える(保存できたか分からない「共有」の取り消しでは覚えない) */
  function saved(file) {
    if (file.kind === 'extra') { extraSaved(file); return; }   // 日記のファイル(共有で保存したとき)
    // 途中までの書き出しでは覚え直さない(覚えると、次の「前回の続きから」がこのファイルの前の間を飛ばす)
    // 最初から書き出し終えたら、次は前回の続きに戻す(途中までなら、もう一度遡ると最初まで続ける)
    if (!file.partial) { rememberEnd(file.keys); fromStart = false; }
    doneCont = file.cont;
    donePartial = file.partial;
    doneTorn = file.torn || 0;
    setState('done', file.n);
  }

  function inFrame() { try { return window.parent !== window; } catch (e) { return true; } }
  function downloadHtml(name, html) {
    var blob = new Blob([html], { type: 'text/html;charset=utf-8' });
    var url = URL.createObjectURL(blob);
    var a = document.createElement('a');
    a.href = url;
    a.download = name;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(function () { URL.revokeObjectURL(url); }, 5000);
  }

  /*
   * 親のページとの受け渡し。中身は MessageChannel の口だけを通すので、zeta 自身の画面のメッセージには流れない
   * (最初の合図 { talklog: 'save' } は親のページの message なので、zeta の画面からも見える)。
   *   iframe → 親: window.postMessage({ talklog: 'save', v: 1 }, 親のオリジン(hostOrigin), [口])
   *   親 → 口: { type: 'ready' } → 口 → 親: { type: 'save', name, html } → 親 → 口: { type: 'saved' } / { type: 'failed' }
   */
  function saveViaHost(file) {
    return new Promise(function (resolve) {
      if (typeof MessageChannel !== 'function') { resolve(false); return; }
      var ch = new MessageChannel(), done = false, tm = 0;
      var finish = function (ok) {
        if (done) return;
        done = true;
        clearTimeout(tm);
        try { ch.port1.close(); } catch (e) { /* 閉じ済み */ }
        resolve(ok);
      };
      tm = setTimeout(function () { finish(false); }, 3000);
      ch.port1.onmessage = function (ev) {
        var d = ev.data || {};
        if (d.type === 'ready') ch.port1.postMessage({ type: 'save', name: file.name, html: file.html });
        else if (d.type === 'saved') finish(true);
        else if (d.type === 'failed') finish(false);
      };
      var target = hostOrigin();
      if (!target) { finish(false); return; }
      try { window.parent.postMessage({ talklog: 'save', v: 1 }, target, [ch.port2]); } catch (e) { finish(false); }
    });
  }
  /**
   * 書き出しを渡す先(親のページのオリジン)。zeta のページ(と、127.0.0.1 どうしの模擬ページ)にだけ渡す。'*' は使わない(1.4.3)。
   * ancestorOrigins があればそれで決める(zeta でなければ渡さない)。無いブラウザ(Firefox)は referrer を見て、
   * zeta か分からなければ https://zeta-ai.io に宛てる(親が別のサイトなら、ブラウザが届けない)
   */
  function hostOrigin() {
    var zeta = /^https:\/\/([a-z0-9-]+\.)*zeta-ai\.io$/;
    var local = /^http:\/\/127\.0\.0\.1(:\d+)?$/;
    var ok = function (o) { return zeta.test(o) || (local.test(o) && local.test(location.origin)); };
    try {
      if (location.ancestorOrigins && location.ancestorOrigins.length) {
        var a = location.ancestorOrigins[0];
        return ok(a) ? a : null;
      }
    } catch (e) { /* 使えないブラウザ */ }
    var r = '';
    try { r = document.referrer ? new URL(document.referrer).origin : ''; } catch (e) { /* 読めない */ }
    return ok(r) ? r : 'https://zeta-ai.io';
  }

  /** 親のページ側: iframe の中の talklog から受け取った HTML を保存する */
  function hostAllowed(origin) {
    if (/^https:\/\/([a-z0-9-]+\.)*pingpong\.ai$/.test(origin)) return true;
    // 開発用の模擬ページ(127.0.0.1 の別の番号のサーバー)
    var local = /^http:\/\/127\.0\.0\.1(:\d+)?$/;
    return local.test(location.origin) && local.test(origin);
  }
  function childFrame(src) {
    for (var i = 0; i < window.frames.length; i++) if (window.frames[i] === src) return true;
    return false;
  }
  function hostListen() {
    window.addEventListener('message', function (e) {
      var d = e.data;
      if (!d || (d.talklog !== 'save' && d.talklog !== 'mem') || !e.ports || !e.ports[0]) return;
      if (!hostAllowed(e.origin) || !childFrame(e.source)) return;
      var port = e.ports[0];
      if (d.talklog === 'mem') { hostMem(port); return; }
      port.onmessage = function (ev) {
        var m = ev.data || {};
        if (m.type !== 'save' || typeof m.html !== 'string') return;
        var name = typeof m.name === 'string' && /^talklog_[^\\/:*?"<>|\u0000-\u001f]{1,80}\.html$/.test(m.name) ? m.name : 'talklog.html';
        try { downloadHtml(name, m.html); port.postMessage({ type: 'saved' }); }
        catch (err) { port.postMessage({ type: 'failed' }); }
        try { port.close(); } catch (err) { /* 閉じ済み */ }
      };
      port.postMessage({ type: 'ready', ver: VER });
    });
  }
  /**
   * 親のページ側: 枠の中の talklog の覚える物を、このページの localStorage に預かる(1.4.4)。
   * 受け付けるのは MEM_KEYS の 3 つで、形の合う値だけ(memValid)。読むだけでは書かない(書くのは枠から set が来たときだけ)。
   * 前回の終わりの一覧は、ここにある分とつなぎ合わせて書く(zeta を 2 つのタブで開いていても、片方の書き出しの記録を消さない)
   */
  function hostMem(port) {
    var send = function () {
      var values = {};
      MEM_KEYS.forEach(function (k) { values[k] = localGet(k); });
      port.postMessage({ type: 'values', values: values, title: hostTitle() });
    };
    port.onmessage = function (ev) {
      var m = ev.data || {};
      if (m.type === 'get') { send(); return; }
      if (m.type === 'title') { port.postMessage({ type: 'title', title: hostTitle() }); return; }
      if (m.type !== 'set' || MEM_KEYS.indexOf(m.key) < 0 || !memValid(m.key, m.value)) return;
      localSet(m.key, m.key === LAST_KEY ? lastMerge(localGet(LAST_KEY), m.value) : m.value);
    };
    send();
  }
  /**
   * 親のページ側: トーク名(1.6.2)。zeta の枠の v2 から、見出しは枠の外のこのページにある(SceneHeader の chat-header-profile)。
   * .title16.truncate だけでは探さない(このページのほかの所に別のトークの名前があっても拾わないように)。
   * 見出しが無ければページの題の「トーク名 - zeta」(画面を移って開いたときは「zeta」だけなので空)
   */
  function hostTitle() {
    var hd = headText('[data-testid="chat-header-profile"] .title16') || headText('[data-sentry-source-file="SceneHeader.tsx"] .title16');
    var t = hd || (document.title || '').replace(/\s*[-|｜]\s*zeta.*$/i, '').trim();
    return t && !/^zeta$/i.test(t) ? t.slice(0, 200) : '';
  }
  function memValid(k, v) {
    if (typeof v !== 'string' || v.length > 65536) return false;
    if (k === NOTICE_KEY) return /^\d{1,4}$/.test(v);
    try {
      var o = JSON.parse(v);
      if (k === OPTS_KEY) return !!o && typeof o === 'object' && !Array.isArray(o) && Object.keys(o).every(function (x) { return typeof o[x] === 'boolean'; });
      return Array.isArray(o) && o.every(function (e) { return e && Array.isArray(e.k) && e.k.every(function (x) { return typeof x === 'string'; }); });
    } catch (e) { return false; }
  }
  /** 前回の終わりの一覧を 2 つつなぐ(同じキーの組は新しい方。古い順に並べて LAST_MAX 件まで) */
  function lastMerge(a, b) {
    var seen = Object.create(null), out = [];
    [a, b].forEach(function (s) {
      var list;
      try { list = JSON.parse(s || '[]'); } catch (e) { list = []; }
      (Array.isArray(list) ? list : []).forEach(function (e) {
        if (!e || !Array.isArray(e.k)) return;
        var id = e.k.join();
        if (!seen[id] || (+e.t || 0) > (+seen[id].t || 0)) seen[id] = e;
      });
    });
    Object.keys(seen).forEach(function (id) { out.push(seen[id]); });
    out.sort(function (x, y) { return (+x.t || 0) - (+y.t || 0); });
    return JSON.stringify(out.slice(-LAST_MAX));
  }
  /**
   * 枠の中: zeta のページの talklog に預けた物を受け取る。パネルを開くたびに取り直す(ほかのタブで書いた分も読む)。
   * 返事が無ければ(ページ側に talklog が無い、応答が遅いなど)、今回は枠の localStorage を使い、次に開いたときにもう一度つなぐ。
   * 初めてつないだとき、ページ側が空で、枠の localStorage に前の版で覚えた物があれば、ページ側へ移す
   */
  function memSync() {
    if (!inFrame() || typeof MessageChannel !== 'function') return Promise.resolve();
    if (memWait) return memWait;
    memWait = new Promise(function (resolve) {
      var reuse = memPort, ch = reuse ? null : new MessageChannel();
      var port = reuse || ch.port1, done = false, tm = 0;
      var finish = function (values) {
        if (done) return;
        done = true;
        clearTimeout(tm);
        memWait = null;
        if (values) {
          var got = {};
          memPort = port;
          MEM_KEYS.forEach(function (k) {
            var v = typeof values[k] === 'string' ? values[k] : null;
            var old = reuse ? null : localGet(k);
            if (v === null && old !== null) {
              v = old;
              try { port.postMessage({ type: 'set', key: k, value: v }); } catch (e) { /* 移せなくても読むのはこの値 */ }
            }
            got[k] = v;
          });
          mem = got;
          optsLoad();
          endSet = null;
        } else {
          mem = null;
          memPort = null;
          try { port.close(); } catch (e) { /* 閉じ済み */ }
        }
        resolve();
      };
      tm = setTimeout(function () { finish(null); }, 1500);
      port.onmessage = function (ev) {
        var d = ev.data || {};
        // トーク名はどちらの返事にも付いてくる(1.6.2。zeta の枠の v2 では、枠の中に見出しが無いため)
        if (d.type === 'values' || d.type === 'title') takeHostTitle(d.title);
        if (d.type === 'title' && titleWait) titleWait();
        if (d.type === 'values' && d.values && typeof d.values === 'object') finish(d.values);
      };
      if (reuse) {
        try { port.postMessage({ type: 'get' }); } catch (e) { finish(null); }
        return;
      }
      var target = hostOrigin();
      if (!target) { finish(null); return; }
      try { window.parent.postMessage({ talklog: 'mem', v: 1 }, target, [ch.port2]); } catch (e) { finish(null); }
    });
    return memWait;
  }
  /**
   * 枠の中: 書き出す直前に、ページの talklog にトーク名を聞き直す(1.6.2。パネルを開いた後に見出しが出た・替わったときのため)。
   * 返事は 1 秒まで待つ。ページとつながっていない(memPort が無い)ときや返事が無いときは、それまでの名前で書き出す
   */
  var titleWait = null;
  function askHostTitle() {
    if (!memPort) return Promise.resolve();
    return new Promise(function (resolve) {
      var done = false, tm = 0;
      var end = function () {
        if (done) return;
        done = true;
        clearTimeout(tm);
        if (titleWait === end) titleWait = null;
        resolve();
      };
      if (titleWait) titleWait();
      titleWait = end;
      tm = setTimeout(end, 1000);
      try { memPort.postMessage({ type: 'title' }); } catch (e) { end(); }
    });
  }

  /*
   * 親のページに渡せなかったときの予備: 押してすぐの操作なら、共有(iPhone の「ファイルに保存」など)とコピーは iframe の中でも使える
   */
  var pending = null;
  function shareFile() {
    if (!pending) return;
    try {
      var f = new File([pending.html], pending.name, { type: 'text/html' });
      if (navigator.canShare && navigator.canShare({ files: [f] })) {
        navigator.share({ files: [f], title: pending.name }).then(function () { saved(pending); }, function () { /* 取り消し */ });
        return;
      }
    } catch (e) { /* 共有できない */ }
    say('この端末では共有で保存できません。「HTMLをコピー」を使ってください。', true);
  }
  function copyHtml() {
    if (!pending) return;
    var ok = function () { say('コピーしました。メモ帳などに貼り付けて、名前の最後を .html にして保存してください。'); };
    var ng = function () { say('コピーできませんでした。', true); };
    // 押してすぐの間に、選んで写す昔ながらの方法を先に試す(iframe の中ではクリップボードの書き込みが断られることがあるため)
    var ta = el('textarea');
    ta.value = pending.html;
    ta.setAttribute('readonly', '');
    ta.style.cssText = 'position:fixed;left:-9999px;top:0;opacity:0';
    ui.root.appendChild(ta);
    ta.select();
    var done = false;
    try { done = document.execCommand('copy'); } catch (e) { done = false; }
    ta.remove();
    if (done) { ok(); return; }
    try { navigator.clipboard.writeText(pending.html).then(ok, ng); } catch (e) { ng(); }
  }

  /* ------------------------------------------------------------ パネル(Shadow DOMで画面のCSSと分ける) */
  var panelHost = null, ui = null, state = 'ready', observer = null, timer = null;

  function el(tag, attrs, text) {
    var n = document.createElement(tag);
    if (attrs) Object.keys(attrs).forEach(function (k) { n.setAttribute(k, attrs[k]); });
    if (text != null) n.textContent = text;
    return n;
  }

  var PANEL_CSS = [
    ':host{all:initial}',
    '.p{position:fixed;left:50%;bottom:16px;transform:translateX(-50%);z-index:2147483646;width:min(440px,calc(100vw - 20px));',
    'background:#fff;color:#2c2c2c;border:1px solid #dcd7fb;border-radius:16px;box-shadow:0 14px 40px rgba(40,20,70,.28);',
    'font:13.5px/1.6 "Hiragino Sans","Yu Gothic UI","Meiryo",system-ui,sans-serif;padding:12px 14px 12px}',
    '.hd{display:flex;align-items:center;gap:8px;margin-bottom:4px}.logo{font:700 15px/1 Georgia,serif;color:#2c2c2c}.logo b{color:#6d5dfc}',
    '.ver{font-size:10.5px;color:#9a93a8}.x{margin-left:auto;border:0;background:none;font-size:18px;line-height:1;color:#8a8399;cursor:pointer;padding:4px 6px;border-radius:8px}',
    '.x:hover{background:#f3f1ff}.count{font-size:15px;font-weight:700}.count small{font-size:11.5px;font-weight:400;color:#8a8399;margin-left:6px}',
    '.guide{color:#5b5567;margin:4px 0 10px}.guide.warn{color:#c4425a}',
    '.guide.dream{margin-top:-4px;padding:6px 10px;border-radius:10px;background:#f3f1ff;color:#4b42b0}.guide.dream.warn{background:#fdeef1;color:#c4425a}',
    '.row{display:flex;gap:8px;flex-wrap:wrap}.row.alt{margin-top:8px}',
    'button.b{flex:1;min-height:40px;border-radius:999px;border:1px solid #cdc6fd;background:#fff;color:#5b51c9;font:700 13px/1 inherit;cursor:pointer;padding:0 12px}',
    'button.b:hover{background:#f3f1ff}button.b.pri{background:#6d5dfc;border-color:#6d5dfc;color:#fff}button.b.pri:hover{background:#5b51c9}',
    'button.b:disabled{opacity:.5;cursor:default}',
    '.opt{display:flex;flex-wrap:wrap;gap:6px 14px;margin-top:8px;font-size:12px;color:#5b5567}.opt label{display:flex;align-items:center;gap:5px;cursor:pointer;white-space:nowrap}',
    '.note{margin-top:6px;font-size:11px;color:#9a93a8}',
    '.lk{border:0;background:none;padding:0;margin-left:4px;color:#6d5dfc;font:inherit;text-decoration:underline;text-underline-offset:2px;cursor:pointer}',
    '.ntc h3{margin:2px 0 6px;font-size:14px;font-weight:700;color:#2c2c2c}',
    '.ntc ul{margin:0 0 6px;padding-left:1.2em;max-height:min(46vh,340px);overflow:auto;font-size:12.5px;line-height:1.6;color:#3d3a4c}',
    '.ntc li{margin:3px 0}.ntc li::marker{color:#6d5dfc}.ntc .src{margin:0 0 10px;font-size:11px;color:#8a8399}',
    '.launch{position:fixed;right:14px;bottom:86px;z-index:2147483645;border:0;border-radius:999px;background:#6d5dfc;color:#fff;',
    'font:700 12.5px/1 "Hiragino Sans","Yu Gothic UI",system-ui,sans-serif;padding:10px 14px;box-shadow:0 6px 18px rgba(40,20,70,.3);cursor:pointer;opacity:.92}',
    '.launch:hover{opacity:1}',
    // たたんだとき(1.4.9): 右の端の中ほどに小さな札を出し、zeta の入力欄・下から出るプラグインの一覧を空ける
    '.x.fold{margin-left:auto;font-size:16px}.x.fold+.x{margin-left:0}',
    '.mini{position:fixed;right:0;top:42%;z-index:2147483646;border:1px solid #cdc6fd;border-right:0;border-radius:999px 0 0 999px;background:#fff;color:#2c2c2c;',
    'font:12px/1 "Hiragino Sans","Yu Gothic UI",system-ui,sans-serif;padding:8px 10px 8px 12px;box-shadow:0 4px 14px rgba(40,20,70,.3);cursor:pointer;opacity:.94}',
    '.mini b{font:700 13px/1 Georgia,serif;color:#6d5dfc;margin-right:6px}.mini:hover{background:#f3f1ff}'
  ].join('');

  function ensureHost() {
    if (panelHost && panelHost.isConnected) return;
    panelHost = el('div', { id: 'talklog-host' });
    var root = panelHost.attachShadow ? panelHost.attachShadow({ mode: 'open' }) : panelHost;
    var style = el('style', null, PANEL_CSS);
    root.appendChild(style);
    ui = { root: root };
    document.documentElement.appendChild(panelHost);
  }

  /*
   * 利用上の注意: 初めてパネルを開いたとき(と注意を書き換えたとき)は、画面を動かす前にこれを出し、「確認して使う」で始める。
   * 覚えるのは memGet・memSet の置き場(覚えられない端末では毎回出す)。パネルの下の「利用上の注意」でいつでも読み直せる。
   * 文はページの「利用上の注意」の要点(どちらも yomiyasu で推敲済み。直すときは両方そろえる)。
   * 規約の条項の番号は変わることがあるので、ここには書かない(番号はページと README だけ。2026-11-23 ユーザー指示)
   */
  var NOTICE_KEY = 'userkit:talklog:notice', NOTICE_VER = '2';
  var NOTICE = [
    'talklog は zeta 公式の機能ではなく、運営の許可や動作の保証は受けていません。',
    '画面を自動でスクロールし、表示された文を読み取って保存します。閉じたインフォボックスも押して開きます。zeta が用意していないこの方法が規約に反するかどうかは、運営の判断によります。',
    '規約に反すると判断されると、初めての違反でも警告なく永久に利用を止められ、持っているピースも使えなくなることがあります。理由を示されないまま、ほかのアカウントも含めて止められたという報告もあります。止められると困るアカウントでは、使わないことも考えてください。',
    'talklog を入れていると、使っていないときでも zeta のトーク画面に talklog の部品が加わります。talklog は新しいバージョンに自動で更新されます。',
    '短い間に何度も取り直すと、zeta に負担をかけ、利用の制限につながるおそれがあります。エラーや制限の表示が出たら止めてください。',
    'アンリミテッドモードで生成された扇情的・暴力的な内容を SNS などで共有することは、運営規約で禁止されています。',
    'talklog を使用したことで発生したアカウントの制限などについて、作者は責任を負いかねます。'
  ];
  var noticeMode = null;   // 'first'(初めて。確認して使う) / 'back'(読み直し。戻る) / null
  function noticeOk() { return memGet(NOTICE_KEY) === NOTICE_VER; }
  function noticeSave() { memSet(NOTICE_KEY, NOTICE_VER); }   // 覚えられなければ次も出す
  function buildNotice() {
    var box = el('div', { class: 'ntc' });
    box.appendChild(el('h3', null, '使う前に確かめてください'));
    var ul = el('ul');
    NOTICE.forEach(function (t) { ul.appendChild(el('li', null, t)); });
    box.appendChild(ul);
    box.appendChild(el('p', { class: 'src' }, 'くわしくは、talklog のページ（purity0km-droid.github.io/userkit/talklog/）の「利用上の注意」を見てください。'));
    var row = el('div', { class: 'row' });
    ui.ntcNo = el('button', { class: 'b' }, '閉じる');
    ui.ntcNo.addEventListener('click', close);
    ui.ntcOk = el('button', { class: 'b pri' }, '確認して使う');
    ui.ntcOk.addEventListener('click', function () {
      if (noticeMode === 'first') { noticeSave(); start(); } else showNotice(null);
    });
    row.appendChild(ui.ntcNo);
    row.appendChild(ui.ntcOk);
    box.appendChild(row);
    return box;
  }
  function showNotice(mode) {
    noticeMode = mode;
    ui.notice.style.display = mode ? '' : 'none';
    ui.body.style.display = mode ? 'none' : '';
    ui.ntcNo.style.display = mode === 'first' ? '' : 'none';
    ui.fold.style.display = mode === 'first' ? 'none' : '';
    ui.ntcOk.textContent = mode === 'first' ? '確認して使う' : '戻る';
    ui.panel.setAttribute('aria-label', mode ? 'talklog 利用上の注意' : 'talklog トーク保存');
  }

  /** 選ぶ項目。開くたびに作り直す(書き出した後に開き直しても「前回の続きから」が出るように。1.4.4) */
  function renderOpts() {
    if (!ui || !ui.opt) return;
    ui.opt.textContent = '';
    var optList = [['narration', '地の文を入れる'], ['info', 'インフォボックスを入れる'], ['dream', '夢を入れる']];
    // 前に書き出したことがあるときだけ出す(覚えたキーが無ければ、オンでも最初まで遡る)
    // メッセージは、トークにメッセージの行(1 対 1 の物)があるときだけ出す(1.4.6。行を見つけたら updatePanel が作り直す)
    ui.optMsg = opts.msg || msgLineKeys().length > 0;
    if (ui.optMsg) optList.splice(3, 0, ['msg', 'メッセージの中身を入れる']);
    if (lastList().length) optList.push(['cont', '前回の続きから']);
    optList.forEach(function (o) {
      var lb = el('label');
      var cb = el('input', { type: 'checkbox' });
      cb.checked = opts[o[0]];
      cb.addEventListener('change', function () { opts[o[0]] = cb.checked; optsSave(); if (o[0] === 'msg') msgFill(); updatePanel(); });
      lb.appendChild(cb);
      lb.appendChild(document.createTextNode(o[1]));
      ui.opt.appendChild(lb);
    });
  }
  function buildPanel() {
    ensureHost();
    if (ui.panel) return;
    var p = el('div', { class: 'p', role: 'dialog', 'aria-label': 'talklog トーク保存' });
    var hd = el('div', { class: 'hd' });
    var logo = el('span', { class: 'logo' }, 'talk');
    logo.appendChild(el('b', null, 'log'));
    hd.appendChild(logo);
    hd.appendChild(el('span', { class: 'ver' }, 'v' + VER));
    ui.fold = el('button', { class: 'x fold', title: 'たたむ', 'aria-label': 'たたむ' }, '－');
    ui.fold.addEventListener('click', function () { setFolded(true); });
    hd.appendChild(ui.fold);
    var x = el('button', { class: 'x', title: '閉じる', 'aria-label': '閉じる' }, '×');
    x.addEventListener('click', close);
    hd.appendChild(x);
    ui.count = el('div', { class: 'count' });
    ui.guide = el('div', { class: 'guide' });
    var row = el('div', { class: 'row' });
    ui.climb = el('button', { class: 'b' }, '自動で遡る');
    ui.climb.addEventListener('click', function () {
      if (state === 'climbing') { stopRun(); return; }
      if (atPrevEnd()) fromStart = true;   // 「最初まで遡る」(1.4.8)
      climbUp();
    });
    ui.exp = el('button', { class: 'b pri' }, '書き出す');
    ui.exp.addEventListener('click', exportNow);
    row.appendChild(ui.climb);
    row.appendChild(ui.exp);
    // 親のページに渡せなかったときだけ出す
    ui.alt = el('div', { class: 'row alt' });
    var sh = el('button', { class: 'b' }, '共有で保存');
    sh.addEventListener('click', shareFile);
    var cp = el('button', { class: 'b' }, 'HTMLをコピー');
    cp.addEventListener('click', copyHtml);
    ui.alt.appendChild(sh);
    ui.alt.appendChild(cp);
    ui.opt = el('div', { class: 'opt' });
    renderOpts();
    ui.body = el('div');
    ui.body.appendChild(ui.count);
    ui.body.appendChild(ui.guide);
    ui.dream = el('div', { class: 'guide dream' });
    ui.body.appendChild(ui.dream);
    ui.msg = el('div', { class: 'guide dream' });
    ui.body.appendChild(ui.msg);
    ui.dia = el('div', { class: 'guide dream' });   // 日記(1.5.0)
    ui.body.appendChild(ui.dia);
    ui.body.appendChild(row);
    ui.body.appendChild(ui.alt);
    ui.diaRow = el('div', { class: 'row alt' });
    ui.diaBtn = el('button', { class: 'b' }, '日記を書き出す');
    ui.diaBtn.addEventListener('click', exportPlugins);
    ui.diaRow.appendChild(ui.diaBtn);
    ui.body.appendChild(ui.diaRow);
    ui.body.appendChild(ui.opt);
    var note = el('div', { class: 'note' }, '読み取った内容はこの端末の中だけで扱い、どこにも送信しません。');
    var lk = el('button', { class: 'lk', type: 'button' }, '利用上の注意');
    lk.addEventListener('click', function () { showNotice('back'); });
    note.appendChild(lk);
    ui.body.appendChild(note);
    ui.notice = buildNotice();
    ui.notice.style.display = 'none';
    p.appendChild(hd);
    p.appendChild(ui.notice);
    p.appendChild(ui.body);
    ui.panel = p;
    ui.root.appendChild(p);
  }

  var msgOverride = null, doneCont = false, donePartial = false, doneTorn = 0;
  function say(text, warn) { msgOverride = { text: text, warn: !!warn }; updatePanel(); }

  function setState(s, n) {
    state = s;
    msgOverride = null;
    if (s === 'done') {
      var miss = gapEvents + doneTorn;   // キーの無い画面で読み飛ばした回数と、書き出す範囲に残った読み残し(1.4.8)
      msgOverride = miss
        ? { warn: true, text: n + '件を書き出しました。ただし途中で読み飛ばした可能性があります(' + miss + '回)。抜けがないかファイルを確かめ、足りなければ、もう一度ゆっくり遡ってから書き出してください。' }
        : doneCont
          ? { text: n + '件を書き出しました。前回の書き出しの最後の発言から後の分です。保存したファイルを開いて、前回の最後の発言と新しい発言が入っているか確かめてください。' }
          : donePartial
            ? { text: n + '件を書き出しました。途中で止めたので、読み込んだ所から後の分だけです。次の「前回の続きから」はこのファイルより前に書き出した所から続けます。' }
            : { text: n + '件を書き出しました。保存したファイルを開いて、いちばん古い発言と新しい発言が入っているか確かめてください。' };
      var left = opts.dream ? dreamsLeft() : 0;
      if (left) msgOverride.text += ' 中身を入れていない夢が' + left + '件あります。';
      var mleft = opts.msg ? msgsLeft() : 0;
      if (mleft) msgOverride.text += ' 中身を入れていないメッセージが' + mleft + '件あります。';
    }
    if (s === 'savefail') {
      msgOverride = { warn: true, text: (pending && pending.kind === 'extra' ? pending.what : n + '件を') + 'まとめましたが、ファイルを保存できませんでした。zeta のページ(zeta-ai.io)でも talklog が動くよう、拡張機能の許可を確かめてください。下のボタンでも保存できます。' };
    }
    updatePanel();
  }
  /** トークが別オリジンの iframe の中にある(このページからは読めない)か */
  function chatInFrame() {
    return !inFrame() && !!document.querySelector('iframe[src*="pingpong.ai"],iframe[name^="zeta-scene"]');
  }
  /** 前回の書き出しの終わりまで来て待っているか。このとき「自動で遡る」は「最初まで遡る」になる(1.4.8) */
  function atPrevEnd() { return (state === 'cont' || state === 'ready') && useCont() && prevEnd() >= 0; }
  var CONT_TEXT = '前回の書き出しの最後の発言まで来ました。「書き出す」を押すと、そこから後を書き出します。最初から書き出すときは、「最初まで遡る」を押してください。最初まで遡るのはこの回だけで、次の回からはまた前回の続きから書き出します。';

  function updatePanel() {
    if (!ui || !ui.panel) return;
    var n = collect().length;
    ui.count.textContent = '集めた発言: ' + n + '件';
    var sm = el('small', null, '(いま画面にある塊: ' + visNow + ')');
    ui.count.appendChild(sm);
    var text, warn = false;
    if (msgOverride) { text = msgOverride.text; warn = msgOverride.warn; }
    else if (state === 'sweeping') text = 'いちばん新しい発言まで読み込んでいます…';
    else if (state === 'climbing') text = '上へ遡っています。止めたいときや、zeta の画面にエラーや制限の表示が出たときは「止める」を押してください。';
    else if (state === 'top') text = 'いちばん上まで来ました。「書き出す」を押してください。';
    else if (state === 'cont') text = CONT_TEXT;
    else if (state === 'paused') text = CLIMB_CAP + '件を読み込んだので、いったん止めました。続けるときは、もう一度「自動で遡る」を押してください。';
    else if (state === 'exporting') text = '書き出しています…';
    else if (!visNow && chatInFrame()) { text = 'zeta の更新でトークが別の枠に移ったため、このページからはトークを読めません。talklog のページの手順で、ユーザースクリプトを入れて使ってください。'; warn = true; }
    else if (!visNow) { text = 'トークが見つかりません。zeta のトーク画面で開いてください。'; warn = true; }
    else if (useCont() && prevEnd() >= 0) text = CONT_TEXT;
    else if (climbed) text = '途中で止めました。続けるときは、もう一度「自動で遡る」を押してください。ここまで読み込んだ分だけを書き出すときは、「書き出す」を押してください。';
    else if (useCont() && lastList().length) text = '「自動で遡る」を押すか、手で上へゆっくりスクロールして、前回の書き出しの最後の発言まで戻ってください。戻ると「書き出す」を押せます。';
    else text = '「自動で遡る」を押すか、手で上へゆっくりスクロールして、いちばん古い発言まで戻ってください。戻ると「書き出す」を押せます。手でスクロールしたときは、上の端で数秒待ってください。';
    ui.guide.textContent = text;
    ui.guide.className = 'guide' + (warn ? ' warn' : '');
    var dg = state === 'exporting' || state === 'done' || state === 'savefail' ? dreamMsg : dreamGuide();
    ui.dream.textContent = dg ? dg.text : '';
    ui.dream.className = 'guide dream' + (dg && dg.warn ? ' warn' : '');
    ui.dream.style.display = dg ? '' : 'none';
    var mg = state === 'exporting' || state === 'done' || state === 'savefail' ? null : msgGuide();
    ui.msg.textContent = mg ? mg.text : '';
    ui.msg.style.display = mg ? '' : 'none';
    if (!ui.optMsg && msgLineKeys().length) renderOpts();
    ui.climb.textContent = state === 'climbing' ? '止める' : atPrevEnd() ? '最初まで遡る' : '自動で遡る';
    // 遡る前は押せない(1.4.5)。自動で遡る間も押せない(遡る途中で書き出すと、遡り終わりの表示が書き出し後の表示を上書きしていた)
    ui.exp.disabled = state === 'exporting' || state === 'sweeping' || state === 'climbing' || !exportReady();
    ui.climb.disabled = state === 'exporting' || state === 'sweeping';
    ui.alt.style.display = state === 'savefail' ? '' : 'none';
    // 日記(1.5.0)とスマホ(1.6.0): 書き出しはトークのログと別。遡っている間と書き出している間は押せない
    var dd = state === 'exporting' || state === 'savefail' ? null : plugGuide();
    ui.dia.textContent = dd ? dd.text : '';
    ui.dia.style.display = dd ? '' : 'none';
    ui.diaRow.style.display = plugCount() && state !== 'savefail' ? '' : 'none';
    ui.diaBtn.textContent = plugKind() + 'を書き出す';
    ui.diaBtn.disabled = extraBusy || state === 'exporting' || state === 'sweeping' || state === 'climbing';
    if (folded) miniLabel(n);
  }

  /*
   * たたむ(1.4.9): パネルは画面の下にあり、zeta の入力欄の左端のプラグインのボタンや、開いた一覧に重なる。
   * たたむとパネルを隠して右の端に小さな札(件数)を出す。読み取りと自動で遡るのは続ける。札を押すと戻す。
   */
  var folded = false;
  function setFolded(on) {
    folded = !!on;
    if (!ui || !ui.panel) return;
    if (!ui.mini) {
      ui.mini = el('button', { class: 'mini', type: 'button', title: 'パネルを開く' });
      ui.mini.addEventListener('click', function () { setFolded(false); });
      ui.root.appendChild(ui.mini);
    }
    ui.panel.style.display = folded ? 'none' : '';
    ui.mini.style.display = folded ? '' : 'none';
    if (folded) miniLabel(collect().length);
    else updatePanel();
  }
  function miniLabel(n) {
    ui.mini.textContent = '';
    var b = el('b', null, 'talklog');
    ui.mini.appendChild(b);
    ui.mini.appendChild(document.createTextNode(n + '件' + (diaries.size ? '・日記 ' + diaries.size + '冊' : '') + (phoneList().length ? '・スマホ ' + phoneList().length + '台' : '') + (state === 'climbing' ? '・遡っています' : '')));
  }

  function startWatching() {
    if (!observer) {
      observer = new MutationObserver(function () { schedule(); });
      observer.observe(document.body, { childList: true, subtree: true, characterData: true, attributes: true, attributeFilter: ['class'] });
      document.addEventListener('scroll', schedule, true);
      document.addEventListener('click', onDreamClick, true);
    }
    if (!timer) timer = setInterval(idleScan, 700);
  }
  // 自動で動かしている間は stepBy が重なりを確かめるので、ここでの読み取りは読み飛ばしとして数えない
  function idleScan() { scan(state === 'sweeping' || state === 'climbing' || state === 'exporting'); watchTop(); pageTitle(); }
  var pendingScan = 0;
  function schedule() {
    if (pendingScan) return;
    pendingScan = setTimeout(function () { pendingScan = 0; idleScan(); }, 120);
  }
  function stopWatching() {
    if (observer) {
      observer.disconnect(); observer = null;
      document.removeEventListener('scroll', schedule, true);
      document.removeEventListener('click', onDreamClick, true);
    }
    if (timer) { clearInterval(timer); timer = null; }
  }

  var opening = false;
  async function open() {
    if (opening) return;
    opening = true;
    hideLauncher();
    // 枠の中では、覚えた物を zeta のページから受け取ってから開く(ふつうはすぐ。返事が無ければ 1.5 秒で枠の localStorage に切り替える)
    try { await memSync(); } finally { opening = false; }
    buildPanel();
    renderOpts();
    setFolded(false);
    ui.panel.style.display = '';
    // 初めて(か注意を書き換えた後)は、画面を動かす前に利用上の注意を出す
    if (!noticeOk()) { showNotice('first'); return; }
    await start();
  }
  async function start() {
    showNotice(null);
    fromStart = false;
    startWatching();
    setState('sweeping');
    await sweepDown();
    if (state === 'sweeping') setState('ready');
  }
  function close() {
    runId++;
    stopWatching();
    // 集めた分は残す(もう一度開けば続きから)
    folded = false;
    if (ui && ui.panel) ui.panel.style.display = 'none';
    if (ui && ui.mini) ui.mini.style.display = 'none';
    showLauncherIfChat();
  }

  /* ------------------------------------------------------------ 起動ボタン(ユーザースクリプト用) */
  function showLauncherIfChat() {
    if (!window.__talklogLauncher) return;
    var inChat = !!document.querySelector(SEL.block + ',' + SEL.bubble);
    // トーク画面でないページ(トークが枠の中にある zeta のページ、トークを開いていないページ)には、部品を置かない(1.4.3)。
    // 一度置いた後は、ほかの画面へ移っても起動ボタンを隠すだけ
    if (!inChat && !(panelHost && panelHost.isConnected)) return;
    ensureHost();
    if (!ui.launch) {
      ui.launch = el('button', { class: 'launch', title: 'talklog でトークを保存' }, 'talklog');
      ui.launch.addEventListener('click', open);
      ui.root.appendChild(ui.launch);
    }
    // 開く途中(zeta のページから覚えた物を受け取っている間)も、開いているものとして隠す
    // たたんだ間も開いているものとする(札の方を出す。1.4.9)
    var panelOpen = opening || folded || (ui.panel && ui.panel.style.display !== 'none');
    ui.launch.style.display = inChat && !panelOpen ? '' : 'none';
    if (ui.mini) ui.mini.style.display = inChat && folded ? '' : 'none';
  }
  function hideLauncher() { if (ui && ui.launch) ui.launch.style.display = 'none'; }

  window.__talklog = {
    ver: VER, open: open, close: close, scan: scan, collect: collect, buildHtml: buildHtml,
    // 動作確認用: 集めた塊の数、読み飛ばしたかもしれない回数、つながりの塊(鎖)の数(1なら途中の切れ目なし。キーのある画面だけ)
    stats: function () {
      var chains = {};
      chainOf.forEach(function (c) { chains[c] = true; });
      return { blocks: order.length, gaps: gapEvents, chains: Object.keys(chains).length, keys: order.slice(),
        torn: torn.map(function (h) { return { prev: h.prev.keys.slice(), after: h.after.slice(), fb: h.prev.fb, afterFb: h.afterFb }; }),
        dreams: { read: Array.from(dreams.keys()), tried: Array.from(dreamTried), cards: Array.from(dreamCards.keys()) },
        msgs: { lines: msgLineKeys(), read: Array.from(msgReads.keys()) },
        diaries: diaryList(), phones: phoneList() };
    }
  };

  // いちばん外のページでは、iframe の中の talklog から書き出しを受け取れるようにしておく
  if (!inFrame()) hostListen();

  if (window.__talklogAuto) {
    window.__talklogAuto = false;
    open();
  } else {
    // ユーザースクリプトから読み込まれたとき: トーク画面にだけ起動ボタンを出す(zetaは画面遷移でページを読み直さない)
    window.__talklogLauncher = true;
    showLauncherIfChat();
    setInterval(showLauncherIfChat, 2000);
  }
})();
