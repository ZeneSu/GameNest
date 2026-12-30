// Shared by the GameNest server and pass-and-play. Paths adapted from
// zainsu-bot/party-ludo (MIT), see /party-ludo-LICENSE.txt.
const PartyLudo = (() => {
  const modeLib = typeof module === 'object' ? require('./party-mode') : (typeof PartyMode !== 'undefined' ? PartyMode : null);
  const deckLib = typeof module === 'object' ? require('./party-deck') : (typeof PartyDeck !== 'undefined' ? PartyDeck : null);
  const roles = { GENTLEMAN: '丈夫', LADY: '妻子', KNIGHT: '单男' };
  const ITEMS = {
    boost: { id: 'boost', name: '疾风卡', short: '+2步', desc: '本次掷骰步数额外 +2' },
    shield: { id: 'shield', name: '护盾卡', short: '免退步', desc: '拒绝任务时免退步、不回起点' },
    swap: { id: 'swap', name: '换位卡', short: '互换位置', desc: '与一名对手互换当前步数' },
  };
  const ITEM_ORDER = ['boost', 'shield', 'swap'];
  const MAX_ITEM_STACK = 2;
  const defaultItems = () => ({ boost: 1, shield: 1, swap: 1 });
  function ensureItems(player) {
    if (!player.items || typeof player.items !== 'object') player.items = defaultItems();
    for (const id of ITEM_ORDER) {
      if (!Number.isInteger(player.items[id]) || player.items[id] < 0) player.items[id] = 0;
    }
    if (!Array.isArray(player.claimedStars)) player.claimedStars = [];
    return player.items;
  }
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
      deadline: 0, card: null, roll: null, rollCount: 0, lastItem: null, swappedTurn: false, bags: {}, packs: [] };
  }

  function initGame(state, count) {
    Object.assign(state, createState(), { first: null });
    state.players = Array.from({ length: count }, () => ({ step: 0, config: null, items: defaultItems(), claimedStars: [] }));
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
    state.deadline = 0;
    state.rollCount = state.roll?.number ?? state.rollCount ?? 0;
    state.roll = null;
    state.card = null;
    state.swappedTurn = false;
    const count = state.players.filter(player => !player.left).length;
    for (let distance = 1; count >= 2 && distance <= state.players.length; distance++) {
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
    if (!state.players[seat] || state.players[seat].left) return;
    state.players[seat].left = true;
    // A single surviving seat is not a playable table, even if it owns the turn.
    if (state.players.filter(player => !player.left).length < 2) {
      advanceTurn(state);
    } else if (state.phase === 'setup') {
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
    const tiersByText = new Map();
    for (const theme of packs) {
      const lv = themeLevels.get(theme.id) ?? 5;
      const tier = lv <= 1 ? 'light' : lv <= 3 ? 'medium' : 'heavy';
      for (const text of theme.tasks) {
        cards.set(text, theme.name);
        tiersByText.set(text, tier);
      }
    }
    const texts = Array.from(cards.keys());
    const preferred = texts.filter(text => text.includes('[★') === lucky);
    const pool = preferred.length ? preferred : texts;
    if (deckLib && deckLib.isBound(state)) {
      const round = deckLib.nextLocalDraw(state, 'partyludo:round');
      const text = deckLib.pick(pool, {
        state,
        namespace: 'partyludo:' + (lucky ? 'star' : 'normal'),
        tierOf: t => tiersByText.get(t) || 'heavy',
        round,
        random,
      });
      return { text, source: cards.get(text) };
    }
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

  function grantLuckyItem(player, starIndex, excludeItem = null) {
    const items = ensureItems(player);
    if (Number.isInteger(starIndex) && player.claimedStars.includes(starIndex)) return null;
    const candidates = ITEM_ORDER.filter(id => id !== excludeItem);
    let pick = candidates.find(id => items[id] === 0);
    if (!pick) pick = candidates.find(id => items[id] < MAX_ITEM_STACK);
    if (!pick) return null;
    items[pick]++;
    if (Number.isInteger(starIndex)) player.claimedStars.push(starIndex);
    return pick;
  }

  function roll(state, seat, random, item, preview) {
    const player = state.players[seat];
    const items = ensureItems(player);
    if (item != null && item !== '' && (!['boost', 'shield'].includes(item) || !items[item])) {
      return 'g_invalid_action';
    }
    const bonus = item === 'boost' ? 2 : 0;
    const face = Math.floor(random() * 6) + 1;
    state.roll = {
      seat,
      face,
      consecutiveSix: face === 6 && player.lastFace === 6,
      from: player.step,
      number: (state.rollCount || 0) + 1,
      ...(bonus ? { bonus } : {}),
      ...(item ? { item } : {}),
    };
    player.lastFace = face;
    // Older clients roll and land in one request.
    if (preview) {
      state.roll.pending = true;
      return null;
    }
    return land(state, random);
  }

  function landing(state) {
    const { seat, from, face, bonus = 0 } = state.roll;
    const step = Math.min(52, from + face + bonus);
    const point = paths[seat][step];
    const opponent = state.players.findIndex((other, i) =>
      i !== seat && !other.left && paths[i][other.step] === point);
    return { step, point, opponent };
  }

  function land(state, random) {
    const { seat, item } = state.roll;
    const { step, point, opponent } = landing(state);
    const player = state.players[seat];
    const items = ensureItems(player);
    delete state.roll.pending;
    if (item) items[item]--;
    let armedShield = item === 'shield';
    state.lastItem = item ? { seat, item } : null;
    player.step = step;
    if (player.step === 52) {
      if (armedShield) items.shield = Math.min(MAX_ITEM_STACK, items.shield + 1);
      state.winner = seat;
      return null;
    }
    const index = ring.indexOf(point);
    const matchedStar = index >= 0 ? stars.find(star => Math.abs(star - index) <= 1) : undefined;
    const lucky = matchedStar !== undefined;
    const executor = opponent < 0 ? seat : opponent;
    if (armedShield && executor !== seat) {
      items.shield = Math.min(MAX_ITEM_STACK, items.shield + 1);
      armedShield = false;
    }
    const rewardItem = lucky ? grantLuckyItem(player, matchedStar, item || null) : null;
    state.card = {
      ...draw(state, seat, lucky, random),
      executor,
      lucky,
      collision: opponent >= 0,
      ...(armedShield ? { shielded: true } : {}),
      ...(rewardItem ? { rewardItem } : {}),
    };
    return null;
  }

  function useSwap(state, seat, target) {
    if (state.swappedTurn) return 'g_invalid_action';
    const player = state.players[seat];
    const items = ensureItems(player);
    if (items.swap <= 0) return 'g_invalid_action';
    if (!Number.isInteger(target) || target < 0 || target >= state.players.length || target === seat) return 'g_invalid_action';
    const other = state.players[target];
    if (!other || other.left || other.step === player.step) return 'g_invalid_action';
    items.swap--;
    const from = player.step;
    const to = other.step;
    player.step = to;
    other.step = from;
    state.swappedTurn = true;
    state.lastItem = { seat, item: 'swap', target, from, to };
    return null;
  }

  function handleMove(move, state, seat, library, random = Math.random, mode = state._mode || 'swap') {
    if (state.winner !== null || !state.players[seat] || state.players[seat].left ||
        state.players.filter(player => !player.left).length < 2) return 'g_invalid_action';
    if (move.action === 'stop') {
      const players = state.players.map(player => ({ step: 0, config: null, items: defaultItems(), claimedStars: [], left: player.left }));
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
    if (state.roll?.pending) {
      if (move.action !== 'fly' || move.number !== state.roll.number) return 'g_invalid_action';
      return land(state, random);
    }
    if (!card && move.action === 'roll') {
      return roll(state, seat, random, move.item, move.preview === true);
    }
    if (!card && move.action === 'use_item') {
      if (move.item !== 'swap') return 'g_invalid_action';
      return useSwap(state, seat, move.target);
    }
    if (!card || !['accept', 'reject'].includes(move.action)) return 'g_invalid_action';
    if (move.action === 'accept') {
      if (card.shielded) {
        const items = ensureItems(state.players[seat]);
        items.shield = Math.min(MAX_ITEM_STACK, items.shield + 1);
      }
    } else if (move.action === 'reject') {
      const player = state.players[seat];
      const items = ensureItems(player);
      let shielded = !!card.shielded;
      if (move.useShield === true && !shielded) {
        if (items.shield <= 0) return 'g_invalid_action';
        items.shield--;
        shielded = true;
      }
      if (shielded) {
        state.lastItem = { seat, item: 'shield', saved: true };
      } else {
        player.step = card.collision ? 0 : Math.max(0, player.step - 2);
      }
    }
    advanceTurn(state);
    return null;
  }

  return { roles, ITEMS, ITEM_ORDER, stars, ring, paths, landing, allowedThemes, eligible, valid, advanceTurn, createState, initGame, handleMove, leave };
})();
if (typeof module !== 'undefined') module.exports = PartyLudo;
