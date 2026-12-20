/* generator.js — log source (stand-in for the competition's starter generator).
   Only two entry points are used by app.js:
     LogGenerator.initial(count)          -> array of log objects
     LogGenerator.start(onBatch, rate)    -> { pause(), resume(), stop(), paused }
   A log object is { id, ts, level, svc, msg }. If the official starter uses other
   field names, map them inside make() / your adapter and nothing else changes. */
(function (global) {
  'use strict';

  var SERVICES = ['api-gateway', 'auth', 'payments', 'search', 'orders', 'inventory', 'notifier', 'cache', 'db-primary', 'scheduler'];
  var TEMPLATES = {
    INFO: [
      'GET /api/v1/orders/{id} 200 in {ms}ms',
      'User {user} signed in from {ip}',
      'Payment {hex} captured for order #{id}',
      'Cache hit ratio {pct}% on shard {n}',
      'Scheduled job nightly-sync completed in {ms}ms',
      'Health check OK on {ip}'
    ],
    DEBUG: [
      'Resolved upstream {ip}:8080 (pool={n})',
      'Query plan cached key={hex}',
      'Retry budget remaining: {n}',
      'Serialized payload of {n} bytes',
      'Session {hex} refreshed for {user}'
    ],
    WARN: [
      'Slow query detected: {ms}ms on orders_by_user',
      'Rate limit nearing for {user} ({pct}%)',
      'Retrying request {hex} attempt {n}/5',
      'Disk usage at {pct}% on node-{n}',
      'Deprecated endpoint /v0/cart called by {ip}'
    ],
    ERROR: [
      'Timeout after {ms}ms calling payments-provider',
      'Unhandled exception in worker-{n}: ECONNRESET',
      'Failed to write order #{id}: deadlock detected',
      'Auth token rejected for {user} (signature mismatch)',
      'Rejected input <script>alert(1)</script> from {ip}'
    ]
  };

  function rnd(n) { return Math.floor(Math.random() * n); }
  function pick(a) { return a[rnd(a.length)]; }
  var VARS = {
    id: function () { return 10000 + rnd(90000); },
    ms: function () { return 12 + rnd(1800); },
    n: function () { return 1 + rnd(32); },
    pct: function () { return 40 + rnd(60); },
    ip: function () { return '10.' + rnd(255) + '.' + rnd(255) + '.' + rnd(255); },
    user: function () { return 'user_' + rnd(5000); },
    hex: function () { return (0x100000 + rnd(0xefffff)).toString(16); }
  };
  function fill(s) { return s.replace(/\{(\w+)\}/g, function (_, k) { return VARS[k](); }); }

  function level() {           // INFO 60%, DEBUG 20%, WARN 12%, ERROR 8%
    var r = Math.random();
    return r < 0.6 ? 'INFO' : r < 0.8 ? 'DEBUG' : r < 0.92 ? 'WARN' : 'ERROR';
  }

  var nextId = 0;
  function make(ts) {
    var lv = level();
    return { id: nextId++, ts: ts, level: lv, svc: pick(SERVICES), msg: fill(pick(TEMPLATES[lv])) };
  }

  function initial(count) {
    var now = Date.now(), step = 250, out = new Array(count);
    for (var i = 0; i < count; i++) out[i] = make(now - (count - i) * step);
    return out;
  }

  function start(onBatch, rate) {
    rate = rate || 25;
    var acc = 0, last = performance.now(), api = { paused: false };
    var timer = setInterval(function () {
      var now = performance.now(), dt = Math.min(now - last, 2000);
      last = now;
      if (api.paused) return;                 // no catch-up burst after resume
      acc += dt * rate / 1000;
      var n = Math.floor(acc);
      if (!n) return;
      acc -= n;
      var t = Date.now(), batch = new Array(n);
      for (var i = 0; i < n; i++) batch[i] = make(t - (n - 1 - i) * (1000 / rate));
      onBatch(batch);
    }, 100);
    api.pause = function () { api.paused = true; };
    api.resume = function () { api.paused = false; last = performance.now(); };
    api.stop = function () { clearInterval(timer); };
    return api;
  }

  global.LogGenerator = { initial: initial, start: start };
})(window);
