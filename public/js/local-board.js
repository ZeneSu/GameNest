// Same-screen controller: no room creation, seat token, socket or reconnect.
// The identical server reducer validates every action and supplies only its
// playerView to the renderer. The tab keeps its own game/mode save on reload.
const GNLocalBoard = (() => {
  const ENDED = { mooncourt: 'ended', permission: 'finished', ledgeraffair: 'MATCH_END', redline: 'ended', greenhat: 'ending' };
  const copy = value => value == null ? null : JSON.parse(JSON.stringify(value));
  const host = { index: 0, name: '玩家A', isHost: true, connected: true, ready: true };

  function open(game, mode, render, settings = {}) {
    const engine = (settings.engines || globalThis.GNBoardEngines)?.[game];
    if (!engine || !Object.hasOwn(ENDED, game)) throw new Error('游戏加载失败');
    mode = PartyMode.normalize(mode);
    const store = settings.storage || (() => { try { return sessionStorage; } catch { return null; } })();
    const key = 'gn.local-board.v1.' + game + '.' + mode;
    const fresh = settings.fresh ?? PartyUI.consumeFreshLocal();
    const max = mode === 'couple' ? 2 : engine.maxPlayers;
    const countOk = n => Number.isInteger(n) && n >= 2 && n <= max;
    const levelOk = n => n === undefined || [1, 2, 3].includes(n);
    let options = { mode, shared: true, count: 2 };
    let state = null, timer = null, closed = false;
    let tracker = PartyDeck.createTracker();
    let restored = false;

    function defaultState() {
      return game === 'greenhat' ? engine.createState(true, mode) : null;
    }
    function bind() {
      if (state) PartyDeck.bindState(state, tracker);
    }
    function snapshot() { return state ? copy(engine.playerView(state, 0)) : null; }
    function persist() {
      try {
        const buckets = [...tracker.buckets].map(([id, b]) => [id, { seen: [...b.seen], recent: b.recent, draws: b.draws }]);
        store?.setItem(key, JSON.stringify({ version: 1, options, state, buckets }));
      } catch {} // a blocked store must not prevent same-screen play
    }
    function reset() { options = { mode, shared: true, count: 2 }; state = defaultState(); tracker = PartyDeck.createTracker(); bind(); }
    reset();
    try {
      if (fresh) store?.removeItem(key);
      const saved = !fresh && JSON.parse(store?.getItem(key) || 'null');
      if (saved?.version === 1 && saved.options?.mode === mode && saved.options.shared === true &&
          countOk(saved.options.count) && levelOk(saved.options.level) &&
          (saved.state === null && game !== 'greenhat' ||
           saved.state?.shared === true && (saved.state._mode || saved.state.mode) === mode &&
           (game === 'greenhat' ? typeof saved.state.session === 'string' : saved.state.players?.length === saved.options.count))) {
        options = saved.options;
        state = saved.state;
        for (const [id, b] of saved.buckets || []) {
          const entry = tracker.bucket(id);
          entry.seen = new Set(b.seen);
          entry.recent = b.recent;
          entry.draws = b.draws;
        }
        bind();
        if (state) engine.conceal?.(state);
        snapshot(); // invalid/stale saved shape must fall back to clean lobby
        restored = !!state;
      }
    } catch { reset(); }

    function notify(error = null, first = false) {
      if (closed) return;
      render({ state: snapshot(), options: copy(options), players: [{ ...host }], seat: 0, error, restored: first && restored });
    }
    function schedule() {
      clearTimeout(timer);
      timer = null;
      if (!closed && state && engine.delay?.(state)) {
        const revision = state.revision;
        timer = setTimeout(() => {
          if (closed || state?.revision !== revision) return;
          engine.advance(state);
          persist();
          notify();
          schedule();
        }, engine.delay(state));
      }
    }
    function send(type, data = {}) {
      if (closed) return;
      let error = null;
      // Keep action and snapshot asynchronous just like the game-owned render
      // handlers; a submit may conceal its card before the resulting view arrives.
      queueMicrotask(() => {
        if (closed) return;
        try {
          if (type === 'set_option' && !state && game !== 'greenhat') {
            if (data.key === 'count' && countOk(data.value)) options.count = data.value;
            else if (data.key === 'level' && [1, 2, 3].includes(data.value)) options.level = data.value;
            else if (game === 'mooncourt' && data.key === 'autoDraw' && typeof data.value === 'boolean') options.autoDraw = data.value;
            else error = 'g_invalid_action';
          } else if (type === 'start_game' && !state && engine.initGame) {
            state = engine.createState();
            state._mode = mode;
            state._options = { ...options };
            bind();
            engine.initGame(state, options.count);
          } else if (type === 'return_to_room' && state?.phase === ENDED[game] && game !== 'greenhat') {
            state = null;
          } else if (type === 'game_move' && state) {
            error = engine.handleMove(data, state, 0, true, true);
            // Greenhat safety-word stop replaces game/session and wipes records.
            if (!error && game === 'greenhat' && ['stop', 'restart'].includes(data.action)) bind();
          } else error = 'g_invalid_action';
        } catch { error = 'g_invalid_action'; }
        persist();
        notify(error);
        schedule();
      });
    }

    return {
      start() { persist(); notify(null, true); schedule(); },
      send,
      close() { closed = true; clearTimeout(timer); },
    };
  }
  return { open };
})();
if (typeof window !== 'undefined') window.GNLocalBoard = GNLocalBoard;
if (typeof module === 'object') module.exports = GNLocalBoard;
