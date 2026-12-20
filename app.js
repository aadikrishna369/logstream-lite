/* app.js — Logstream 50K: windowed (virtualized) log terminal. Vanilla JS, no libraries. */
(function () {
  'use strict';

  var RH = 24;            // fixed row height in px (must match --rh in style.css)
  var OVER = 4;           // overscan rows above/below the viewport
  var MAX_DOM = 60;       // hard cap on .log-row nodes
  var MAX_LOGS = 200000;  // memory cap: oldest TRIM logs are dropped beyond this
  var TRIM = 10000;

  var $ = function (id) { return document.getElementById(id); };
  var vp = $('viewport'), spacer = $('spacer'), rowsEl = $('rows'), jumpBtn = $('jump');
  var qInput = $('q'), matchInfo = $('matchInfo');

  /* ---------- state ---------- */
  var all = LogGenerator.initial(50000);      // every log we hold
  var enabled = { INFO: true, DEBUG: true, WARN: true, ERROR: true };
  var view = all.slice();                     // logs passing the level filter
  var pinned = true;                          // sticky auto-scroll on/off
  var unseen = 0;                             // logs that arrived while unpinned
  var progTop = 0;                            // last scrollTop we set from code
  var query = '', useRegex = false, re = null, reG = null, invalid = '';
  var matches = [], matchPos = -1;            // matches = indices into `view`
  var queryVer = 0, pool = [], scheduled = false;

  /* ---------- search ---------- */
  function buildMatcher() {
    invalid = ''; re = reG = null;
    if (!query) return;
    try {
      var src = useRegex ? query : query.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      var t = new RegExp(src, 'i');
      if (t.test('')) throw new Error('pattern matches empty text');
      re = t; reG = new RegExp(src, 'gi');
    } catch (e) {
      invalid = 'Invalid regex: ' + String(e.message).replace(/^Invalid regular expression: /, '').slice(0, 40);
    }
  }
  function isMatch(l) { return re !== null && (re.test(l.msg) || re.test(l.svc)); }

  function recomputeMatches() {
    matches = []; matchPos = -1; queryVer++;
    if (!re) return;
    for (var i = 0; i < view.length; i++) if (isMatch(view[i])) matches.push(i);
  }
  function recomputeView() {
    view = all.filter(function (l) { return enabled[l.level]; });
    recomputeMatches();
    pinned = true; unseen = 0;
  }

  /* ---------- DOM pool ---------- */
  function span(cls) { var s = document.createElement('span'); s.className = cls; return s; }
  function makeRow() {
    var r = document.createElement('div');
    r.className = 'log-row';
    var f = [span('c-time'), span('c-lvl'), span('c-svc'), span('c-msg')];
    for (var i = 0; i < 4; i++) r.appendChild(f[i]);
    r._f = f; r._k = ''; r._on = true;
    return r;
  }
  // Pool size depends on viewport height but never exceeds MAX_DOM.
  function ensurePool() {
    var need = Math.min(MAX_DOM, Math.ceil(vp.clientHeight / RH) + OVER * 2 + 1);
    while (pool.length < need) { var r = makeRow(); pool.push(r); rowsEl.appendChild(r); }
    while (pool.length > need) rowsEl.removeChild(pool.pop());
  }
  // textContent / text nodes only -> no HTML injection possible.
  function setText(el, text) {
    if (!reG) { el.textContent = text; return; }
    el.textContent = '';
    reG.lastIndex = 0;
    var last = 0, m;
    while ((m = reG.exec(text))) {
      if (m[0].length === 0) { reG.lastIndex++; continue; }
      if (m.index > last) el.appendChild(document.createTextNode(text.slice(last, m.index)));
      var k = document.createElement('mark'); k.textContent = m[0]; el.appendChild(k);
      last = m.index + m[0].length;
    }
    if (last < text.length) el.appendChild(document.createTextNode(text.slice(last)));
  }
  function p2(n) { return (n < 10 ? '0' : '') + n; }
  function fmt(ts) {
    var d = new Date(ts), ms = d.getMilliseconds();
    return p2(d.getHours()) + ':' + p2(d.getMinutes()) + ':' + p2(d.getSeconds()) + '.' + (ms < 10 ? '00' : ms < 100 ? '0' : '') + ms;
  }

  /* ---------- render (runs at most once per animation frame) ---------- */
  function schedule() {
    if (scheduled) return;
    scheduled = true;
    requestAnimationFrame(render);
  }

  function render() {
    scheduled = false;
    var n = view.length, total = n * RH, vh = vp.clientHeight;
    spacer.style.height = total + 'px';
    var maxTop = Math.max(0, total - vh);

    if (pinned) { vp.scrollTop = maxTop; progTop = vp.scrollTop; }
    else if (vp.scrollTop > maxTop) { vp.scrollTop = maxTop; progTop = vp.scrollTop; }

    ensurePool();
    var st = vp.scrollTop;
    var start = Math.max(0, Math.floor(st / RH) - OVER);
    var end = Math.min(n, start + pool.length, Math.ceil((st + vh) / RH) + OVER);
    rowsEl.style.transform = 'translateY(' + (start * RH) + 'px)';
    var cur = matchPos >= 0 ? matches[matchPos] : -1;

    for (var i = 0; i < pool.length; i++) {
      var r = pool[i], idx = start + i;
      if (idx >= end) { if (r._on) { r.style.display = 'none'; r._on = false; r._k = ''; } continue; }
      if (!r._on) { r.style.display = ''; r._on = true; }
      var l = view[idx], isCur = idx === cur, key = l.id + '|' + queryVer + '|' + (isCur ? 1 : 0);
      if (r._k === key) continue;                       // row already shows this log
      r._k = key;
      r.className = 'log-row' + (isCur ? ' is-current' : '');
      var f = r._f;
      f[0].textContent = fmt(l.ts);
      f[1].textContent = l.level; f[1].className = 'c-lvl lvl-' + l.level;
      setText(f[2], l.svc);
      setText(f[3], l.msg);
    }

    jumpBtn.hidden = pinned;
    if (!pinned) jumpBtn.textContent = '\u2193 Jump to Latest' + (unseen ? ' (+' + unseen.toLocaleString() + ')' : '');
  }

  /* ---------- streaming + memory management ---------- */
  function onBatch(batch) {
    for (var i = 0; i < batch.length; i++) {
      var l = batch[i];
      all.push(l);
      if (enabled[l.level]) {
        view.push(l);
        if (isMatch(l)) matches.push(view.length - 1);
        if (!pinned) unseen++;
      }
    }
    if (all.length > MAX_LOGS) trim();
    schedule();
  }
  function trim() {
    var cut = all[TRIM].id;
    all.splice(0, TRIM);
    var r = 0;
    while (r < view.length && view[r].id < cut) r++;
    if (!r) return;
    view.splice(0, r);
    var nm = [], dropped = 0;
    for (var i = 0; i < matches.length; i++) { if (matches[i] >= r) nm.push(matches[i] - r); else dropped++; }
    matches = nm;
    if (matchPos >= 0) { matchPos -= dropped; if (matchPos < 0) matchPos = -1; }
    if (!pinned) { vp.scrollTop = Math.max(0, vp.scrollTop - r * RH); progTop = vp.scrollTop; }  // keep reader's place
  }

  var stream = LogGenerator.start(onBatch, 25);

  /* ---------- scrolling ---------- */
  vp.addEventListener('scroll', function () {
    var atBottom = vp.scrollHeight - vp.scrollTop - vp.clientHeight <= 2;
    if (atBottom) { if (!pinned) unseen = 0; pinned = true; }
    else if (Math.abs(vp.scrollTop - progTop) > 1) pinned = false;   // user moved it, not us
    schedule();
  }, { passive: true });
  vp.addEventListener('wheel', function (e) {                       // pause instantly on scroll-up
    if (e.deltaY < 0 && vp.scrollHeight > vp.clientHeight) { pinned = false; schedule(); }
  }, { passive: true });

  jumpBtn.addEventListener('click', function () { pinned = true; unseen = 0; schedule(); });

  /* ---------- match navigation ---------- */
  function gotoMatch(dir) {
    if (!matches.length) return;
    if (matchPos < 0) {                                 // first jump: start near what is on screen
      var mid = Math.floor((vp.scrollTop + vp.clientHeight / 2) / RH), p;
      if (dir > 0) { p = matches.findIndex(function (i) { return i >= mid; }); matchPos = p < 0 ? 0 : p; }
      else { p = -1; for (var k = matches.length - 1; k >= 0; k--) if (matches[k] < mid) { p = k; break; } matchPos = p < 0 ? matches.length - 1 : p; }
    } else matchPos = (matchPos + dir + matches.length) % matches.length;

    var total = view.length * RH, vh = vp.clientHeight;
    var target = matches[matchPos] * RH - (vh / 2 - RH / 2);           // center the matching row
    target = Math.min(Math.max(0, target), Math.max(0, total - vh));
    pinned = false;
    spacer.style.height = total + 'px';
    vp.scrollTop = target; progTop = vp.scrollTop;
    updateUI(); schedule();
  }

  /* ---------- controls ---------- */
  document.querySelectorAll('.chip').forEach(function (c) {
    c.addEventListener('click', function () {
      var lv = c.dataset.lvl;
      enabled[lv] = !enabled[lv];
      c.setAttribute('aria-pressed', String(enabled[lv]));
      recomputeView(); updateUI(); schedule();
    });
  });

  var tId = 0;
  function applyQuery() {
    query = qInput.value;
    buildMatcher(); recomputeMatches();
    qInput.classList.toggle('bad', !!invalid);
    updateUI(); schedule();
  }
  qInput.addEventListener('input', function () { clearTimeout(tId); tId = setTimeout(applyQuery, 120); });
  qInput.addEventListener('keydown', function (e) {
    if (e.key === 'Enter') {
      e.preventDefault();
      if (query !== qInput.value) { clearTimeout(tId); applyQuery(); }
      gotoMatch(e.shiftKey ? -1 : 1);
    }
  });
  $('nextBtn').addEventListener('click', function () { gotoMatch(1); });
  $('prevBtn').addEventListener('click', function () { gotoMatch(-1); });
  $('reBtn').addEventListener('click', function () {
    useRegex = !useRegex;
    this.setAttribute('aria-pressed', String(useRegex));
    applyQuery();
  });

  $('pauseBtn').addEventListener('click', function () {
    if (stream.paused) { stream.resume(); this.innerHTML = '&#10074;&#10074; Pause stream'; }
    else { stream.pause(); this.innerHTML = '&#9654; Resume stream'; }
    $('statusDot').className = 'dot ' + (stream.paused ? 'paused' : 'live');
    $('statusText').textContent = stream.paused ? 'PAUSED' : 'LIVE \u00b7 25 logs/s';
  });

  /* ---------- stats ---------- */
  function updateUI() {
    $('sTotal').textContent = all.length.toLocaleString();
    $('sFiltered').textContent = view.length.toLocaleString();
    $('sDom').textContent = document.querySelectorAll('.log-row').length;     // real count, not an estimate
    if (invalid) { matchInfo.textContent = invalid; matchInfo.className = 'match-info bad'; }
    else {
      matchInfo.className = 'match-info';
      matchInfo.textContent = query ? (matchPos >= 0 ? (matchPos + 1).toLocaleString() : '\u2013') + ' / ' + matches.length.toLocaleString() : '';
    }
  }
  setInterval(updateUI, 250);

  if (window.ResizeObserver) new ResizeObserver(schedule).observe(vp);
  window.addEventListener('resize', schedule);
  window.addEventListener('pagehide', function () { stream.stop(); });

  updateUI(); schedule();
})();
