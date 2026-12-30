// Shared couple/swap mode state, role naming, and task/card blacklist filter.
// Loaded as a browser global (window.PartyMode) and Node CommonJS module.
const PartyMode = (() => {
  const MODES = ['couple', 'swap'];
  const DEFAULT_MODE = 'couple';
  const STORAGE_KEY = 'gn_party_mode';
  const LABELS = { couple: '情侣模式', swap: '多人模式' };

  // Lobby release switch: set true and redeploy to restore all eight games.
  // Only discovery is affected; game modules, direct links and saved rooms stay intact.
  const SHOW_UNPUBLISHED_LOBBY_GAMES = false;
  const UNPUBLISHED_LOBBY_GAMES = new Set([
    'couplequiz', 'couplemono', 'heartcards', 'pairquiz',
    'permission', 'ledgeraffair', 'redline', 'greenhat',
  ]);
  function isLobbyPublished(id) {
    return SHOW_UNPUBLISHED_LOBBY_GAMES || !UNPUBLISHED_LOBBY_GAMES.has(id);
  }

  // Words that must never appear in couple-mode roles, titles, or drawn cards/tasks.
  const BLACKLIST = [
    '丈夫', '妻子', '夫妻', '人妻',
    '绿帽', '绿主', '绿奴', 'NTR',
    '单男', '单女',
    '交换', '换伴', '换妻', '换搭档',
    '第三人', '第三者', '第三方', '第三个人', '第三位',
    '正宫', '暗线', '新欢', '原配',
    '三角恋', '三角关系', '三角误会', '三方',
    '情敌', '特邀嘉宾', '神秘嘉宾', '绿丝带',
    '男主', '女主',
  ];

  const BLACKLIST_RE = new RegExp(BLACKLIST.join('|'), 'i');

  const COUPLE_TITLES = {
    greenhat: '心动试探',
    desireauction: '欲望拍卖',
    adventure: '冒险棋',
    couplemono: '心动大富翁',
    mooncourt: '国王游戏',
    heartcards: '心动牌局',
    coupleundercover: '谁是卧底',
    couplebomb: '数字炸弹',
    ghostcard: '抽鬼牌',
    lovedice: '吹牛骰',
  };

  function isValid(mode) {
    return mode === 'couple' || mode === 'swap';
  }

  function normalize(mode, fallback = DEFAULT_MODE) {
    return isValid(mode) ? mode : fallback;
  }

  function isCouple(mode) {
    return normalize(mode) === 'couple';
  }

  function isSwap(mode) {
    return normalize(mode) === 'swap';
  }

  function readMode() {
    let fromUrl = null;
    try {
      if (typeof location !== 'undefined' && typeof URLSearchParams !== 'undefined') {
        fromUrl = new URLSearchParams(location.search).get('mode');
      }
    } catch {}
    if (isValid(fromUrl)) {
      try {
        if (typeof localStorage !== 'undefined') localStorage.setItem(STORAGE_KEY, fromUrl);
      } catch {}
      return fromUrl;
    }
    try {
      if (typeof localStorage !== 'undefined') {
        const stored = localStorage.getItem(STORAGE_KEY);
        if (isValid(stored)) return stored;
      }
    } catch {}
    return DEFAULT_MODE;
  }

  // Ordinary homepage visits open the multiplayer lobby. A couple lounge is
  // always reached with its explicit mode; don't let a saved couple preference
  // redirect the public homepage. "multi" is a link alias only, never a room
  // protocol mode. Preserve existing preference/default handling for invites.
  function readLobbyMode() {
    try {
      const params = new URLSearchParams(location.search);
      const mode = params.get('mode');
      if (mode === 'multi') return setMode('swap');
      if ((location.pathname === '/' || location.pathname === '/index.html') &&
          !params.has('mode') && !params.has('room')) return setMode('swap');
    } catch {}
    return readMode();
  }

  function setMode(mode) {
    const next = normalize(mode);
    try {
      if (typeof localStorage !== 'undefined') localStorage.setItem(STORAGE_KEY, next);
    } catch {}
    return next;
  }

  function syncUrl(mode) {
    const next = normalize(mode);
    try {
      if (typeof location === 'undefined' || typeof history === 'undefined' || !history.replaceState) return;
      const params = new URLSearchParams(location.search);
      params.set('mode', next);
      const query = params.toString();
      history.replaceState(history.state, '', location.pathname + (query ? '?' + query : '') + location.hash);
    } catch {}
  }

  function withMode(url, mode = readMode()) {
    const next = normalize(mode);
    const [base, hash = ''] = String(url).split('#');
    const [path, search = ''] = base.split('?');
    const params = new URLSearchParams(search);
    params.set('mode', next);
    return path + '?' + params.toString() + (hash ? '#' + hash : '');
  }

  function resolve(explicitMode) {
    if (isValid(explicitMode)) return explicitMode;
    return readMode();
  }

  function coupleRoleLabel(index) {
    if (Number.isInteger(index) && index >= 0 && index < 26) {
      return '玩家' + String.fromCharCode(65 + index);
    }
    return '玩家' + ((Number.isInteger(index) ? index : 0) + 1);
  }

  function coupleRoles(count) {
    return Array.from({ length: count }, (_, i) => coupleRoleLabel(i));
  }

  function cleanPlayerName(value) {
    if (typeof value !== 'string') return '';
    const text = value.replace(/[\p{Cc}\p{Cf}\p{Cs}<>&"'`]/gu, '').trim();
    const name = Array.from(text).slice(0, 20).join('').trimEnd();
    return hasBlacklistedWord(name) ? '' : name;
  }

  function hasBlacklistedWord(text) {
    return typeof text === 'string' && BLACKLIST_RE.test(text);
  }

  function containsBlacklisted(value) {
    if (value == null) return false;
    if (typeof value === 'string') return BLACKLIST_RE.test(value);
    if (Array.isArray(value)) return value.some(containsBlacklisted);
    if (typeof value === 'object') {
      return Object.values(value).some(containsBlacklisted);
    }
    return false;
  }

  function filterList(items, mode, extractor) {
    if (!Array.isArray(items) || !isCouple(mode)) return items;
    return items.filter(item => !containsBlacklisted(extractor ? extractor(item) : item));
  }

  function filterTextPool(items, mode) {
    if (!Array.isArray(items) || !isCouple(mode)) return items;
    return items.filter(text => !hasBlacklistedWord(text));
  }

  function gameName(gameId, fallbackName, mode) {
    if (isCouple(mode) && Object.hasOwn(COUPLE_TITLES, gameId)) {
      return COUPLE_TITLES[gameId];
    }
    return isCouple(mode) ? cleanText(fallbackName, mode) : fallbackName;
  }

  function cleanText(text, mode) {
    if (typeof text !== 'string' || !isCouple(mode)) return text;
    return text
      .replace(/\s*·?\s*情侣绿帽版/g, '')
      .replace(/情侣绿帽[·\s]*/g, '')
      .replace(/绿帽大富翁\s*[·/]?\s*情侣版/g, '心动大富翁')
      .replace(/\s*[·]\s*绿帽\/情侣版/g, '')
      .replace(/\s*[·]\s*情侣\s*\/\s*绿帽版/g, '')
      .replace(/[·]\s*情侣绿帽版/g, '')
      .replace(/情侣\s*\/\s*绿帽版/g, '情侣模式')
      .replace(/绿帽\/情侣派对/g, '情侣派对')
      .replace(/两人情侣对局，三到四人自愿扮演虚构成年角色。/g, '双人情侣对局。')
      .replace(/绿帽剧场/g, '多人派对')
      .replace(/绿帽版/g, '情侣模式')
      .replace(/绿帽/g, '心动')
      .replace(/全员/g, '双方')
      .replace(/每个人/g, '双方')
      .replace(/牵连他人/g, '影响对方')
      .replace(/下一位搭档/g, '对方')
      .trim();
  }

  function applyDocumentTitle(gameId, mode) {
    if (typeof document === 'undefined' || !isCouple(mode) || gameId === 'adventure') return;
    if (document.title) document.title = cleanText(document.title, mode);
    const navTitle = document.querySelector?.('body > nav strong');
    if (navTitle) navTitle.textContent = gameName(gameId, navTitle.textContent, mode) + ' · 情侣模式';
  }

  function updateBackLinks(mode) {
    if (typeof document === 'undefined' || !document.querySelectorAll) return;
    const next = normalize(mode);
    document.querySelectorAll('a[href="/"]').forEach(link => {
      link.setAttribute('href', withMode('/', next));
    });
  }

  if (typeof document !== 'undefined' && typeof location !== 'undefined' && document.addEventListener) {
    const pageMatch = location.pathname?.match(/^\/([a-z0-9-]+)\.html$/i);
    if (pageMatch && pageMatch[1] !== 'index' && pageMatch[1] !== 'game') {
      const pageId = pageMatch[1] === 'party-ludo' ? 'partyludo' : pageMatch[1];
      const syncChrome = () => {
        const mode = readMode();
        if (pageId === 'coupleundercover' && isCouple(mode) && !new URLSearchParams(location.search).has('room')) {
          location.replace(withMode('/', mode));
          return;
        }
        applyDocumentTitle(pageId, mode);
        updateBackLinks(mode);
      };
      if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', syncChrome, { once: true });
      else syncChrome();
    }
  }

  return {
    MODES,
    DEFAULT_MODE,
    STORAGE_KEY,
    LABELS,
    isLobbyPublished,
    BLACKLIST,
    BLACKLIST_RE,
    COUPLE_TITLES,
    isValid,
    normalize,
    isCouple,
    isSwap,
    readMode,
    readLobbyMode,
    setMode,
    syncUrl,
    withMode,
    resolve,
    coupleRoleLabel,
    coupleRoles,
    cleanPlayerName,
    hasBlacklistedWord,
    containsBlacklisted,
    filterList,
    filterTextPool,
    gameName,
    cleanText,
    applyDocumentTitle,
    updateBackLinks,
  };
})();
if (typeof window !== 'undefined') window.PartyMode = PartyMode;
if (typeof module === 'object') module.exports = PartyMode;
