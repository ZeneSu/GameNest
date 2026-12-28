// Shared by the GameNest server and pass-and-play. Paths adapted from
// zainsu-bot/party-ludo (MIT), see /party-ludo-LICENSE.txt.
const PartyLudo = (() => {
  const modeLib = typeof module === 'object' ? require('./party-mode') : (typeof PartyMode !== 'undefined' ? PartyMode : null);
  const roles = { GENTLEMAN: '丈夫', LADY: '妻子', KNIGHT: '单男' };
  const stars = [7, 16, 25, 34, 43];
  const ring = [];
  let quadrant = [[3,0],[3,1],[3,2],[3,3],[2,3],[1,3],[0,3],[0,4],[0,5],[0,6],[0,7],[0,8]];
  for (let side = 0; side < 4; side++) {
    ring.push(...quadrant);
    quadrant = quadrant.map(([row, col]) => [col, 12 - row]);
  }
  const camps = [[1,1], [1,11], [11,1], [11,11]];
  const paths = [0, 12, 36, 24].map((start, seat) => {
    const path = [camps[seat]];
    for (let i = 0; i < 46; i++) path.push(ring[(start + i) % 48]);
    const [row, col] = path[46];
    for (let i = 5; i >= 0; i--) {
      path.push([6 + Math.sign(row - 6) * i, 6 + Math.sign(col - 6) * i]);
    }
    return path;
  });

  // Unrated scenario packs are available only at the highest tier.
  const themeLevels = new Map([['sweet', 1], ['love', 2], ['couple', 3], ['intimate', 4], ['advanced', 5]]);
  function allowedThemes(library, cap, mode = 'swap') {
    const max = cap === 'heavy' ? 5 : cap === 'medium' ? 3 : 1;
    const filtered = library.filter(theme => (themeLevels.get(theme.id) ?? 5) <= max);
    if (!modeLib || !modeLib.isCouple(mode)) return filtered;
    return filtered.reduce((acc, theme) => {
      if (theme.audience !== 'common' || modeLib.hasBlacklistedWord(theme.name)) return acc;
      const tasks = modeLib.filterTextPool(theme.tasks || [], mode);
      if (tasks.length) acc.push({ ...theme, tasks });
      return acc;
    }, []);
  }

  function eligible(theme, role, mode = 'swap') {
    if (modeLib && modeLib.isCouple(mode)) {
      return theme.audience === 'common' && !modeLib.hasBlacklistedWord(theme.name);
    }
    return typeof role === 'string' && Object.hasOwn(roles, role) && (theme.audience === 'common' || theme.audience === role);
  }

  function valid(config, library, mode = 'swap') {
    if (!config || typeof config.name !== 'string' || !config.name.trim() || config.name.length > 20 ||
        typeof config.mixed !== 'boolean' || !Array.isArray(config.ids) ||
        config.ids.length !== (config.mixed ? 2 : 1) || new Set(config.ids).size !== config.ids.length) return false;
    return config.ids.every(id => library.some(theme => theme.id === id &&
      eligible(theme, config.role, mode) && theme.tasks.length));
  }

  function createState() {
    return { phase: 'setup', players: [], currentPlayer: null, winner: null,
      card: null, roll: null, rollCount: 0, bags: {}, packs: [] };
  }

  function initGame(state, count) {
    Object.assign(state, createState(), { first: null });
    state.players = Array.from({ length: count }, () => ({ step: 0, config: null }));
  }

  function configure(state, seat, config, library, random, mode = state._mode || 'swap') {
    if (!valid(config, library, mode)) return 'g_invalid_action';
    const { name, role, mixed, ids } = config;
    const storedRole = modeLib && modeLib.isCouple(mode) ? 'PLAYER' : role;
    state.players[seat].config = { name: name.trim(), role: storedRole, mixed, ids: ids.slice() };
    state.packs[seat] = library.filter(theme => ids.includes(theme.id));
    startIfReady(state, random);
    return null;
  }

  function startIfReady(state, random) {
    const seats = state.players.flatMap((player, i) => player.left ? [] : [i]);
    if (seats.length < 2 || seats.some(i => !state.players[i].config)) return;
    state.phase = 'play';
    state.currentPlayer = seats[Math.floor(random() * seats.length)];
    state.first = state.currentPlayer;
  }

  function advanceTurn(state) {
    state.rollCount = state.roll?.number ?? state.rollCount ?? 0;
    state.roll = null;
    state.card = null;
    for (let distance = 1; distance <= state.players.length; distance++) {
      const seat = (state.currentPlayer + distance) % state.players.length;
      if (!state.players[seat].left) {
        state.currentPlayer = seat;
        return;
      }
    }
    state.phase = 'setup';
    state.currentPlayer = null;
  }

  function leave(state, seat) {
    state.players[seat].left = true;
    if (state.phase === 'setup') {
      startIfReady(state, Math.random);
    } else if (seat === (state.card?.executor ?? state.currentPlayer)) {
      advanceTurn(state);
    }
  }

  // Share a bag between players using the same packs. Rewards have a separate
  // cycle so that normal landings can't deplete the star cards.
  function draw(state, seat, lucky, random) {
    const packs = state.packs[seat];
    const cards = new Map();
    for (const theme of packs) {
      for (const text of theme.tasks) cards.set(text, theme.name);
    }
    const texts = Array.from(cards.keys());
    const preferred = texts.filter(text => text.includes('[★') === lucky);
    const pool = preferred.length ? preferred : texts;
    const key = JSON.stringify([packs.map(theme => theme.id), pool[0].includes('[★')]);
    if (!state.bags[key]?.length) {
      for (let i = pool.length - 1; i > 0; i--) {
        const j = Math.floor(random() * (i + 1));
        [pool[i], pool[j]] = [pool[j], pool[i]];
      }
      state.bags[key] = pool;
    }
    const text = state.bags[key].pop();
    return { text, source: cards.get(text) };
  }

  function roll(state, seat, random) {
    const player = state.players[seat];
    const face = Math.floor(random() * 6) + 1;
    state.roll = { seat, face, from: player.step, number: (state.rollCount || 0) + 1 };
    player.step = Math.min(52, player.step + face);
    if (player.step === 52) {
      state.winner = seat;
      return;
    }
    const point = paths[seat][player.step];
    const index = ring.indexOf(point);
    const lucky = index >= 0 && stars.some(star => Math.abs(star - index) <= 1);
    const opponent = state.players.findIndex((other, i) => i !== seat && !other.left && paths[i][other.step] === point);
    const executor = opponent < 0 ? seat : opponent;
    state.card = { ...draw(state, seat, lucky, random), executor, lucky, collision: opponent >= 0 };
  }

  function handleMove(move, state, seat, library, random = Math.random, mode = state._mode || 'swap') {
    if (state.winner !== null || !state.players[seat] || state.players[seat].left) return 'g_invalid_action';
    if (move.action === 'stop') {
      const players = state.players.map(player => ({ step: 0, config: null, left: player.left }));
      const keptMode = state._mode;
      Object.assign(state, createState(), { players, first: null, ...(keptMode && { _mode: keptMode }) });
      return null;
    }
    if (state.phase === 'setup') {
      if (move.action !== 'configure') return 'g_invalid_action';
      return configure(state, seat, move.config, library, random, mode);
    }
    const card = state.card;
    if (seat !== (card?.executor ?? state.currentPlayer)) return 'g_not_your_turn';
    if (!card && move.action === 'roll') {
      roll(state, seat, random);
      return null;
    }
    if (!card || !['accept', 'reject'].includes(move.action)) return 'g_invalid_action';
    if (move.action === 'reject') {
      const player = state.players[seat];
      player.step = card.collision ? 0 : Math.max(0, player.step - 2);
    }
    advanceTurn(state);
    return null;
  }

  return { roles, stars, ring, paths, allowedThemes, eligible, valid, advanceTurn, createState, initGame, handleMove, leave };
})();
if (typeof module !== 'undefined') module.exports = PartyLudo;
