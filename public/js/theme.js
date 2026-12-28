(function(root) {
  var KEY = 'gn_theme';
  var BG = { light: '#F7F2EB', dark: '#0C0A09' };
  var mq = root.matchMedia ? root.matchMedia('(prefers-color-scheme: dark)') : null;

  function readPref() {
    try {
      var v = root.localStorage && root.localStorage.getItem(KEY);
      if (v === 'light' || v === 'dark' || v === 'auto') return v;
    } catch (e) {}
    return 'dark';
  }

  function writePref(v) {
    try {
      if (root.localStorage) root.localStorage.setItem(KEY, v);
    } catch (e) {}
  }

  function resolve(pref) {
    if (pref === 'light' || pref === 'dark') return pref;
    return (mq && mq.matches) ? 'dark' : 'light';
  }

  function setThemeColor(theme) {
    var color = BG[theme] || BG.dark;
    var meta = document.querySelector('meta[name="theme-color"]');
    if (!meta && document.head) {
      meta = document.createElement('meta');
      meta.name = 'theme-color';
      document.head.appendChild(meta);
    }
    if (meta) meta.setAttribute('content', color);
    var scheme = document.querySelector('meta[name="color-scheme"]');
    if (scheme) scheme.setAttribute('content', theme);
  }

  function apply(pref) {
    var theme = resolve(pref);
    document.documentElement.dataset.theme = theme;
    setThemeColor(theme);
    // Android app: recolour the native LAN-URL bar above the WebView.
    try {
      if (root.GameNestNative && root.GameNestNative.setTheme) root.GameNestNative.setTheme(theme === 'dark');
    } catch (e) {}
    try {
      root.dispatchEvent(new CustomEvent('gnthemechange', { detail: { theme: theme, preference: pref } }));
    } catch (e) {}
    syncRoomThemeBtn(theme);
    return theme;
  }

  function syncRoomThemeBtn(theme) {
    var btn = document.getElementById && document.getElementById('roomThemeBtn');
    if (!btn) return;
    var dark = theme === 'dark';
    btn.textContent = dark ? '☀' : '☾';
    btn.setAttribute('aria-label', dark ? '切换到浅色模式' : '切换到深色模式');
    btn.setAttribute('title', dark ? '切换到浅色模式' : '切换到深色模式');
  }

  apply(readPref());
  if (document.addEventListener) {
    document.addEventListener('DOMContentLoaded', function() {
      syncRoomThemeBtn(document.documentElement.dataset.theme === 'light' ? 'light' : 'dark');
    });
  }
  if (root.GameNestNative && document.documentElement.classList) document.documentElement.classList.add('gn-app');

  // Going between the lobby and a room slides the page (style.css). The app does its own.
  ['pageswap', 'pagereveal'].forEach(function(ev) {
    if (!root.addEventListener) return;
    root.addEventListener(ev, function(e) {
      if (!e.viewTransition) return;
      if (root.GameNestNative) e.viewTransition.skipTransition();
      else if (ev === 'pagereveal' && e.viewTransition.types) e.viewTransition.types.add(/game\.html$/.test(location.pathname) ? 'gn-enter' : 'gn-leave');
    });
  });

  if (mq) {
    var onMediaChange = function() {
      if (readPref() === 'auto') {
        apply('auto');
      }
    };
    if (mq.addEventListener) mq.addEventListener('change', onMediaChange);
    else if (mq.addListener) mq.addListener(onMediaChange);
  }

  root.GNTheme = {
    KEY: KEY,
    get: function() {
      return document.documentElement.dataset.theme === 'light' ? 'light' : 'dark';
    },
    set: function(mode) {
      var pref = (mode === 'light' || mode === 'dark' || mode === 'auto') ? mode : 'dark';
      writePref(pref);
      return apply(pref);
    },
    toggle: function() {
      var next = this.get() === 'dark' ? 'light' : 'dark';
      return this.set(next);
    }
  };
})(window);
