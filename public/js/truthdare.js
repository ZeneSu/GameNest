// Both room play and pass-and-play draw from the same loaded prompt list.
function createTruthDare(prompts) {
  const modeLib = typeof module === 'object' ? require('./party-mode') : (typeof PartyMode !== 'undefined' ? PartyMode : null);
  const deckLib = typeof module === 'object' ? require('./party-deck') : (typeof PartyDeck !== 'undefined' ? PartyDeck : null);
  const rules = {};
  // Keep GameNest deck keys for existing rooms and clients.
  const intensityDecks = { light: 'icebreaker', medium: 'party', heavy: 'deep' };
  const BUILTIN_DECKS = {
    icebreaker: { name: '轻松', nameEn: 'Light', truth: [], dare: [] },
    party: { name: '进阶', nameEn: 'Medium', truth: [], dare: [] },
    deep: { name: '挑战', nameEn: 'Heavy', truth: [], dare: [] },
  };
  for (const prompt of prompts) {
    BUILTIN_DECKS[intensityDecks[prompt.intensity]][prompt.type].push(prompt);
  }

  rules.createState = () => ({
    players: 0,
    currentPlayer: 0,
    winner: null,
    decks: {},
    enabledDecks: [],
    currentCard: null,
    pendingChoices: null,
    history: [],
    drawCount: 0,
  });

  rules.getDefaultDecks = function () {
    return cloneDecks(BUILTIN_DECKS);
  };

  rules.initGame = function (state, playerCount) {
    const options = state._options || {};
    const mode = state._mode || options.mode || 'swap';
    state._mode = mode;
    state.players = playerCount;
    state.currentPlayer = 0;
    state.winner = null;
    state.decks = buildDecks(options, mode);
    const intensity = options.intensity;
    state.enabledDecks = Object.hasOwn(intensityDecks, intensity)
      ? [intensityDecks[intensity]]
      : normalizeEnabledDecks(options.enabledDecks || ['icebreaker'], state.decks);
    state.currentCard = null;
    state.pendingChoices = null;
    state.history = [];
    state.drawCount = 0;
  };

  rules.limitDecks = function (state, cap) {
    const keys = Object.values(intensityDecks);
    const allowed = keys.slice(0, keys.indexOf(intensityDecks[cap]) + 1);
    const filtered = state.enabledDecks.filter(key => allowed.includes(key) || (key === 'custom' && cap === 'heavy'));
    state.enabledDecks = filtered.length ? filtered : [intensityDecks[cap]];
    if (Array.isArray(state.pendingChoices) &&
        state.pendingChoices.some(card => !allowed.includes(card.deck) && !(card.deck === 'custom' && cap === 'heavy'))) {
      state.pendingChoices = null;
    }
  };

  function makeCard(picked, kind, playerIndex, playerName, suffix = '') {
    return {
      id: Date.now() + '-' + Math.random().toString(36).slice(2, 8) + suffix,
      kind,
      text: picked.text,
      textEn: picked.textEn || picked.text,
      deck: picked.deck,
      deckName: picked.deckName,
      deckNameEn: picked.deckNameEn || picked.deckName,
      player: playerIndex,
      playerName,
      at: Date.now(),
    };
  }

  function poolForKind(state, kind, round) {
    if (deckLib && round != null && deckLib.isIcebreakerRound(state, round)) {
      const iceCards = collectCards({ ...state, enabledDecks: ['icebreaker'] }, kind);
      if (iceCards.length > 0) return iceCards;
    }
    let cards = collectCards(state, kind);
    if (cards.length === 0 && state.enabledDecks.includes('custom')) {
      // Fall back to the built-in decks for this draw only; the room's own decks stay as chosen.
      const builtIn = buildDecks({}, state._mode || 'swap');
      cards = collectCards({ decks: builtIn, enabledDecks: Object.keys(builtIn), _mode: state._mode }, kind);
    }
    return cards;
  }

  function pickDistinct(state, cards, count, namespace, round) {
    if (deckLib) {
      return deckLib.pickMany(cards, count, {
        state,
        namespace,
        keyOf: c => c.text,
        tierOf: c => c.deck,
        round,
      });
    }
    const unique = [];
    const seen = new Set();
    for (const card of cards) {
      if (seen.has(card.text)) continue;
      seen.add(card.text);
      unique.push(card);
    }
    const pool = unique.slice();
    const out = [];
    while (pool.length > 0 && out.length < count) {
      const idx = Math.floor(Math.random() * pool.length);
      out.push(pool.splice(idx, 1)[0]);
    }
    return out;
  }

  rules.handleMove = function (data, state, playerIndex, playerName) {
    if (!state || state.winner !== null) return 'g_game_over';
    const absent = state._absentSeats || [];
    if (state.players - absent.length < 2) return 'td_wait_players';
    if (playerIndex !== state.currentPlayer || absent.includes(playerIndex)) return 'g_not_your_turn';
    if (data?.drawCount !== undefined && data.drawCount !== state.drawCount) return 'g_invalid_action';

    const action = data && data.action;
    if (action === 'complete') {
      if (!state.currentCard) return 'g_invalid_action';
      rules.advance(state);
      return null;
    }
    if (action === 'skip') {
      if (!state.currentCard && !state.pendingChoices?.length) return 'g_invalid_action';
      rules.advance(state);
      return null;
    }
    if (action === 'pick') {
      if (state.currentCard || !Array.isArray(state.pendingChoices) || state.pendingChoices.length === 0) {
        return 'g_invalid_action';
      }
      let idx = -1;
      if (Number.isInteger(data.index) && data.index >= 0 && data.index < state.pendingChoices.length) {
        idx = data.index;
      } else if (typeof data.cardId === 'string') {
        idx = state.pendingChoices.findIndex(c => c.id === data.cardId);
      }
      if (idx < 0) return 'g_invalid_action';
      const card = state.pendingChoices[idx];
      state.currentCard = card;
      state.pendingChoices = null;
      state.drawCount = (state.drawCount || 0) + 1;
      state.history.unshift(card);
      if (state.history.length > 12) state.history.length = 12;
      return null;
    }
    if (state.currentCard || state.pendingChoices?.length) return 'td_finish_first';
    if (action !== 'draw' && action !== 'deal') return 'g_unknown_action';

    let kind = data.kind || 'random';
    if (kind !== 'truth' && kind !== 'dare' && kind !== 'random') {
      return 'td_choose_kind';
    }

    const round = deckLib ? deckLib.currentLocalDraw(state, 'truthdare:round') + 1 : 1;

    if (action === 'deal') {
      let choices = [];
      if (kind === 'random') {
        const truthPool = poolForKind(state, 'truth', round);
        const darePool = poolForKind(state, 'dare', round);
        if (truthPool.length > 0 && darePool.length > 0) {
          const [tCard] = pickDistinct(state, truthPool, 1, 'truthdare:truth', round);
          const [dCard] = pickDistinct(state, darePool, 1, 'truthdare:dare', round);
          choices = [
            makeCard(tCard, 'truth', playerIndex, playerName, '-a'),
            makeCard(dCard, 'dare', playerIndex, playerName, '-b'),
          ];
        } else {
          const fallbackKind = truthPool.length > 0 ? 'truth' : 'dare';
          const picked = pickDistinct(state, truthPool.length > 0 ? truthPool : darePool, 2, 'truthdare:' + fallbackKind, round);
          choices = picked.map((c, i) => makeCard(c, fallbackKind, playerIndex, playerName, '-' + i));
        }
      } else {
        const picked = pickDistinct(state, poolForKind(state, kind, round), 2, 'truthdare:' + kind, round);
        choices = picked.map((c, i) => makeCard(c, kind, playerIndex, playerName, '-' + i));
      }
      if (choices.length === 0) return 'td_empty_deck';
      state.pendingChoices = choices;
      state.drawCount = (state.drawCount || 0) + 1;
      return null;
    }

    if (kind === 'random') {
      const truthCards = poolForKind(state, 'truth', round);
      const dareCards = poolForKind(state, 'dare', round);
      if (truthCards.length === 0 && dareCards.length > 0) kind = 'dare';
      else if (dareCards.length === 0 && truthCards.length > 0) kind = 'truth';
      else kind = Math.random() < 0.5 ? 'truth' : 'dare';
    }

    const cards = poolForKind(state, kind, round);
    if (cards.length === 0) return 'td_empty_deck';

    const [picked] = pickDistinct(state, cards, 1, 'truthdare:' + kind, round);
    const card = makeCard(picked, kind, playerIndex, playerName);

    state.currentCard = card;
    state.drawCount = (state.drawCount || 0) + 1;
    state.history.unshift(card);
    if (state.history.length > 12) state.history.length = 12;
    return null;
  };

  function buildDecks(options, mode = 'swap') {
    const decks = cloneDecks(BUILTIN_DECKS, mode);
    const customTruth = filterList(splitCustomCards(options.customTruths), mode);
    const customDare = filterList(splitCustomCards(options.customDares), mode);
    decks.custom = {
      name: '自定义',
      nameEn: 'Custom',
      truth: customTruth,
      dare: customDare,
    };
    return decks;
  }

  function filterList(list, mode) {
    if (!modeLib || !modeLib.isCouple(mode)) return list;
    return modeLib.filterList(list, mode, card => typeof card === 'string' ? card : [card.text, card.textEn]);
  }

  function normalizeEnabledDecks(enabled, decks) {
    const allKeys = Object.keys(decks);
    if (!Array.isArray(enabled) || enabled.length === 0) {
      return allKeys.filter(key => key !== 'custom' || hasCards(decks.custom));
    }
    // Older hosts offered separate deep-truth and challenge decks.
    const keys = new Set(enabled.map(key => key === 'challenge' ? intensityDecks.heavy : key));
    const valid = [...keys].filter(key => Object.hasOwn(decks, key) && (key !== 'custom' || hasCards(decks.custom)));
    return valid.length > 0 ? valid : allKeys.filter(key => key !== 'custom' || hasCards(decks.custom));
  }

  function collectCards(state, kind) {
    const mode = state._mode || state._options?.mode || 'swap';
    const decks = state.decks && Object.keys(state.decks).length ? state.decks : buildDecks({}, mode);
    const enabled = normalizeEnabledDecks(state.enabledDecks, decks);
    const cards = [];
    enabled.forEach(deckKey => {
      const deck = decks[deckKey];
      if (!deck || !Array.isArray(deck[kind])) return;
      deck[kind].forEach(card => {
        if (typeof card === 'string') {
          if (modeLib && modeLib.isCouple(mode) && modeLib.hasBlacklistedWord(card)) return;
          cards.push({ text: card, textEn: card, deck: deckKey, deckName: deck.name || deckKey, deckNameEn: deck.nameEn || deckKey });
        } else {
          if (modeLib && modeLib.isCouple(mode) && modeLib.containsBlacklisted([card.text, card.textEn])) return;
          cards.push({ text: card.text, textEn: card.textEn || card.text, deck: deckKey, deckName: deck.name || deckKey, deckNameEn: deck.nameEn || deckKey });
        }
      });
    });
    return cards;
  }

  function splitCustomCards(text) {
    if (typeof text !== 'string') return [];
    return text
      .split(/\r?\n|[;；]/)
      .map(s => s.trim())
      .filter(Boolean)
      .slice(0, 80);
  }

  function hasCards(deck) {
    return !!deck && ((deck.truth && deck.truth.length > 0) || (deck.dare && deck.dare.length > 0));
  }

  function cloneDecks(decks, mode = 'swap') {
    const out = {};
    Object.keys(decks).forEach(key => {
      out[key] = {
        name: decks[key].name,
        nameEn: decks[key].nameEn || decks[key].name,
        truth: filterList(decks[key].truth.slice(), mode),
        dare: filterList(decks[key].dare.slice(), mode),
      };
    });
    return out;
  }

  rules.advance = function (state) {
    if (!state.currentCard && !state.pendingChoices?.length) return;
    state.currentCard = null;
    state.pendingChoices = null;
    state.currentPlayer = (state.currentPlayer + 1) % state.players;
    if (deckLib) deckLib.nextLocalDraw(state, 'truthdare:round');
  };
  return rules;
}
if (typeof module === 'object') module.exports = createTruthDare;
