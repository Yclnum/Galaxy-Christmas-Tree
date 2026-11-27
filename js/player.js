/* ==================================================================
   背景音乐 + 歌词滚动 + 底部进度条
   ------------------------------------------------------------------
   为什么单独一个文件：
     这块逻辑和 3D 场景没有任何耦合 —— 它只跟 <audio> 和歌词时间轴打交道。
     单独拎出来的好处是：删掉 index.html 里 <script src="js/player.js"> 这一行，
     整个圣诞树照样跑，只是没有音乐；反过来改歌词样式也不用碰 app.js。

   歌词数据从哪来：
     js/lyrics.js 里预解析好的 window.LYRIC_TRACK（源文件是 assets/song.lrc）。
     不能在运行时 fetch 那个 .lrc —— 双击打开时页面是 file:// 协议，
     fetch 读本地文件会被 CORS 直接拦掉，只有 <script> 能加载。

   音乐和歌词都是「可选」的：
     仓库里不附带任何音频和歌词（版权原因），所以克隆下来打开时
     assets/song.mp3 和 js/lyrics.js 都可能不存在。这时本文件必须优雅降级 ——
     音频缺失 → 播放条变成一行提示；歌词缺失 → 整个歌词列隐藏。
     绝不能出现坏掉的播放器、或者一直报错的空歌词列。

   三个必须注意的浏览器行为：
     1. 自动播放会被拦：没有用户手势就 audio.play()，Chrome 会抛 NotAllowedError。
        所以这里默认暂停，必须点播放键（play() 的 Promise 也做了 catch）。
     2. timeupdate 事件只有约 4Hz，拿它做进度条会一格一格跳；
        所以播放中用 requestAnimationFrame 逐帧刷进度，暂停时才退回事件驱动。
     3. 进度条用 transform:scaleX 而不是改 width —— 后者每帧触发重排。
   ================================================================== */
(function () {
  'use strict';

  /* ---------- DOM ---------- */
  const audio   = document.getElementById('bgm');
  const wrap    = document.getElementById('lyrics');
  const inner   = document.getElementById('lyricsInner');
  const bar     = document.getElementById('plBar');
  const fill    = document.getElementById('plFill');
  const knob    = document.getElementById('plKnob');
  const curEl   = document.getElementById('plCur');
  const durEl   = document.getElementById('plDur');
  const btnPlay = document.getElementById('btnPlay');
  const icPlay  = document.getElementById('icPlay');
  const icPause = document.getElementById('icPause');
  const titleEl = document.getElementById('plTitle');

  /* 任何一个节点缺失就整体退出，绝不让播放器把主场景带崩 */
  if (!audio || !wrap || !inner || !bar || !btnPlay) return;

  /* ================================================================
     1. 歌词时间轴 → DOM
     ----------------------------------------------------------------
     开头 13 秒是前奏，一行词都没有。空着会让人以为坏了，
     所以补一行 [0, "♪ 曲名"] 把前奏也填上。

     没有 js/lyrics.js（比如刚克隆仓库、还没加自己的歌词）时
     window.LYRIC_TRACK 是 undefined：这一列整个藏掉，不建任何 DOM。
     ================================================================ */
  const track = window.LYRIC_TRACK || null;
  const hasLyrics = !!(track && track.lines && track.lines.length);
  const lines = hasLyrics
    ? [[0, '♪ ' + (track.title || '背景音乐')]].concat(track.lines)
    : [];

  const LY = [];               // 每行的 DOM，和 lines 一一对应
  if (hasLyrics){
    const frag = document.createDocumentFragment();
    for (let i = 0; i < lines.length; i++){
      const d = document.createElement('div');
      d.className = 'ly';
      d.textContent = lines[i][1];
      frag.appendChild(d);
      LY.push(d);
    }
    inner.appendChild(frag);

    /* 底部标题：曲名 + 演唱者 */
    if (titleEl && track.title){
      titleEl.textContent = track.title + (track.artist ? ' · ' + track.artist : '');
    }
  } else {
    wrap.style.display = 'none';   // 没歌词就不占画面左侧那条空带
  }

  /* ================================================================
     2. 当前行高亮 + 滚动
     ----------------------------------------------------------------
     滚动不是给每一行加 margin/scrollTop，而是整块 inner 上移：
       offset = 当前行垂直中心 - 容器高度一半
     这样只有一层 transform 在动，动画全程走合成器，不重排。
     ================================================================ */
  let curIdx = -1;
  let lastOffset = 0;
  let padSet = -1;

  /* 上下各垫半个容器高：这样第一行也能滚到中线，而不是永远贴在顶上。
     容器高度由内容撑到 max-height（几十行必然超），所以这个值算一次就稳定。 */
  function ensurePad(){
    const h = Math.round(wrap.clientHeight / 2);
    if (h === padSet || h <= 0) return;
    padSet = h;
    inner.style.paddingTop = h + 'px';
    inner.style.paddingBottom = h + 'px';
  }

  function applyScroll(){
    ensurePad();
    const el = LY[curIdx];
    if (!el) return;
    /* offsetTop 是相对 inner 的（inner 在 CSS 里设了 position:relative），
       所以这里算的是"要在 inner 上移多少才能把这行摆到中线" */
    const target = el.offsetTop + el.offsetHeight / 2 - wrap.clientHeight / 2;
    lastOffset = Math.max(0, target);
    inner.style.transform = 'translateY(' + (-lastOffset) + 'px)';

    /* ?dbg=1：把这一坨量出来的数值挂到 body 的 data-lyr-dbg 上，
       方便核对"当前行到底在中线哪一侧"（写 #diag 会被 app.js 的 reportDiag 覆盖） */
    if (/[?&]dbg=1/.test(location.search)){
      const r = wrap.getBoundingClientRect();
      document.body.dataset.lyrDbg = JSON.stringify({
        vp: [innerWidth, innerHeight],
        wrapTop: Math.round(r.top),
        wrapH: Math.round(r.height),
        clientH: wrap.clientHeight,
        padTop: inner.style.paddingTop,
        idx: curIdx,
        offsetTop: el.offsetTop,
        offsetH: el.offsetHeight,
        target: Math.round(target),
        screenCenter: Math.round(r.top + el.offsetTop + el.offsetHeight / 2 - lastOffset)
      });
    }
  }

  function setLine(idx){
    if (idx === curIdx) return;
    if (curIdx >= 0 && LY[curIdx]) LY[curIdx].classList.remove('cur');
    curIdx = idx;
    for (let i = 0; i < LY.length; i++){
      LY[i].classList.toggle('cur', i === curIdx);
      LY[i].classList.toggle('done', i < curIdx);
    }
    applyScroll();
  }

  /* 从后往前找最后一个 t <= now 的行。行数只有几十条，不必二分 */
  function lineAt(t){
    let k = 0;
    for (let i = 0; i < lines.length; i++){
      if (lines[i][0] <= t + 0.02) k = i; else break;
    }
    return k;
  }

  /* 窗口尺寸变了，行高/容器高都变，必须重新对齐一次 */
  let resizeTimer = 0;
  window.addEventListener('resize', function () {
    clearTimeout(resizeTimer);
    resizeTimer = setTimeout(applyScroll, 120);
  });

  /* ================================================================
     3. 进度条 / 时间
     ================================================================ */
  function fmt(s){
    if (!isFinite(s) || s < 0) s = 0;
    const m = Math.floor(s / 60);
    const r = Math.floor(s % 60);
    return m + ':' + (r < 10 ? '0' : '') + r;
  }

  function paint(){
    const dur = audio.duration;
    const r = (isFinite(dur) && dur > 0) ? Math.min(1, audio.currentTime / dur) : 0;
    fill.style.transform = 'scaleX(' + r + ')';
    knob.style.left = (r * 100) + '%';
    if (curEl) curEl.textContent = fmt(audio.currentTime);
  }

  audio.addEventListener('loadedmetadata', function () {
    if (durEl) durEl.textContent = fmt(audio.duration);
    paint();
  });

  /* 元数据还没到、但已经在缓存里时，duration 可能已经可读 */
  if (audio.readyState >= 1 && isFinite(audio.duration)){
    if (durEl) durEl.textContent = fmt(audio.duration);
  }

  /* timeupdate 兜底：暂停状态下也要能跟着进度更新 */
  audio.addEventListener('timeupdate', function () {
    if (audio.paused) paint();
    setLine(lineAt(audio.currentTime));
  });

  /* ================================================================
     2.5 没有音乐时的「静默态」
     ----------------------------------------------------------------
     仓库不带 mp3（版权原因），所以"打开没歌"是常态而不是异常。
     这时把播放器收成一行说明文字：隐藏播放键、进度条、两个时间，
     只留标题栏那句话，告诉人音乐要自己放。
     ================================================================ */
  const NO_SONG = '未加载音乐 · 把 mp3 命名为 assets/song.mp3 放进来（见 README）';

  function enterNoSong(msg){
    document.body.classList.add('no-song');
    if (titleEl) titleEl.textContent = msg;
    wrap.style.display = 'none';
    /* 播放键直接撤掉，而不是留一个"灰色不可点"的圆圈 ——
       一个点不动的按钮比没有按钮更让人以为页面坏了 */
    btnPlay.disabled = true;
    btnPlay.style.display = 'none';
    if (bar)   bar.style.display = 'none';
    if (curEl) curEl.style.display = 'none';
    if (durEl) durEl.style.display = 'none';
    stopLoop();
  }

  audio.addEventListener('error', function () {
    enterNoSong(NO_SONG);
  });

  /* 文件根本不存在时，error 事件可能在脚本还没执行完就触发了，
     监听器挂上时已经错过 —— 所以再补一次状态检查（异步，等脚本跑完） */
  setTimeout(function () {
    if (!audio.getAttribute('src') || audio.error) enterNoSong(NO_SONG);
  }, 0);

  /* ================================================================
     4. 逐帧刷新（播放时）
     ----------------------------------------------------------------
     只在播放中挂 rAF，暂停立刻摘掉 —— 不然一个静止的页面每秒还在画 60 次。
     ================================================================ */
  let rafId = 0;

  function loop(){
    paint();
    setLine(lineAt(audio.currentTime));
    rafId = requestAnimationFrame(loop);
  }
  function startLoop(){
    if (!rafId) rafId = requestAnimationFrame(loop);
  }
  function stopLoop(){
    if (rafId) cancelAnimationFrame(rafId);
    rafId = 0;
  }

  /* ================================================================
     5. 播放 / 暂停
     ================================================================ */
  function reflectState(playing){
    if (icPlay)  icPlay.style.display  = playing ? 'none' : '';
    if (icPause) icPause.style.display = playing ? '' : 'none';
    btnPlay.setAttribute('aria-label', playing ? '暂停' : '播放');
    btnPlay.title = playing ? '暂停' : '播放';
    document.body.classList.toggle('music-on', playing);
  }

  function togglePlay(){
    if (btnPlay.disabled) return;
    if (audio.paused){
      /* play() 返回 Promise：浏览器策略拦截、文件损坏都会走到 catch，
         不接住就是一个没人处理的 rejection，控制台一片红 */
      const p = audio.play();
      if (p && p.catch){
        p.catch(function (err) {
          console.warn('[player] 播放失败：', err && err.name, err && err.message);
          reflectState(false);
        });
      }
    } else {
      audio.pause();
    }
  }

  btnPlay.addEventListener('click', togglePlay);
  audio.addEventListener('play',  function () { reflectState(true);  startLoop(); });
  audio.addEventListener('pause', function () { reflectState(false); stopLoop(); paint(); });
  audio.addEventListener('ended', function () { reflectState(false); stopLoop(); });

  /* ================================================================
     6. 点 / 拖 进度条跳转
     ----------------------------------------------------------------
     拖动时每次 pointermove 都写 currentTime 会让解码器反复 seek，
     所以按 80ms 节流；松手再补一次，保证落点准确。
     ================================================================ */
  let dragging = false;
  let lastSeekAt = 0;

  function ratioAt(clientX){
    const rect = bar.getBoundingClientRect();
    if (!rect.width) return 0;
    return Math.min(1, Math.max(0, (clientX - rect.left) / rect.width));
  }

  function seek(clientX, force){
    const dur = audio.duration;
    if (!isFinite(dur) || dur <= 0) return;
    const now = performance.now();
    if (!force && now - lastSeekAt < 80) return;
    lastSeekAt = now;
    audio.currentTime = ratioAt(clientX) * dur;
    paint();
    setLine(lineAt(audio.currentTime));
  }

  bar.addEventListener('pointerdown', function (e) {
    dragging = true;
    if (bar.setPointerCapture) bar.setPointerCapture(e.pointerId);
    seek(e.clientX, true);
    e.preventDefault();
  });
  bar.addEventListener('pointermove', function (e) {
    if (!dragging) return;
    seek(e.clientX, false);
  });
  function endDrag(e){
    if (!dragging) return;
    dragging = false;
    if (e && e.clientX !== undefined) seek(e.clientX, true);
  }
  bar.addEventListener('pointerup', endDrag);
  bar.addEventListener('pointercancel', function () { dragging = false; });

  /* ================================================================
     7. 键盘
     ----------------------------------------------------------------
     空格已经给 3D 场景做「爆散」了，这里不抢。
     只接管 M（静音）和 ← →（前后 5 秒）。
     输入框里打字时不拦。
     ================================================================ */
  window.addEventListener('keydown', function (e) {
    const t = e.target;
    if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.isContentEditable)) return;
    const k = e.key.toLowerCase();
    if (k === 'm'){
      audio.muted = !audio.muted;
      if (titleEl) titleEl.dataset.muted = audio.muted ? '1' : '';
    } else if (e.key === 'ArrowRight' || e.key === 'ArrowLeft'){
      if (e.repeat) return;
      const d = (e.key === 'ArrowRight' ? 1 : -1) * 5;
      audio.currentTime = Math.min(audio.duration || 0, Math.max(0, audio.currentTime + d));
      paint();
      setLine(lineAt(audio.currentTime));
    }
  });

  /* 首帧先把第一行点亮，别等播放才出歌词。
     ?lyric=75 → 直接停在第 75 秒对应的那一行，用来检查滚动后的排版/
     截布局图（配合 ?static=1&ui=1 用），不影响正常播放。
     首次定位关掉 transition：否则打开页面的第一秒会看到歌词从顶部滑下来，
     像是页面加载时"抖了一下"。定位完再恢复动画。 */
  const qLyric = parseFloat(new URLSearchParams(location.search).get('lyric'));
  inner.style.transition = 'none';
  setLine((isFinite(qLyric) && qLyric > 0) ? lineAt(qLyric) : 0);
  void inner.offsetHeight;          // 强制回流，让"无动画"的这一帧真正生效
  inner.style.transition = '';
  paint();

  /* 字体和布局可能晚一拍才定下来，load 后再对齐一次，
     否则第一次滚动会差半行（offsetTop 读到的是旧行高）。 */
  window.addEventListener('load', function () { padSet = -1; applyScroll(); });
  setTimeout(function () { padSet = -1; applyScroll(); }, 120);
})();
