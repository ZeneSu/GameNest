// Both room play and pass-and-play draw from the same loaded prompt list.
function createTruthDare(prompts) {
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
    history: [],
    drawCount: 0,
  });

  rules.getDefaultDecks = function () {
    return cloneDecks(BUILTIN_DECKS);
  };

  rules.initGame = function (state, playerCount) {
    const options = state._options || {};
    state.players = playerCount;
    state.currentPlayer = 0;
    state.winner = null;
    state.decks = buildDecks(options);
    const intensity = options.intensity;
    state.enabledDecks = Object.hasOwn(intensityDecks, intensity)
      ? [intensityDecks[intensity]]
      : normalizeEnabledDecks(options.enabledDecks || ['icebreaker'], state.decks);
    state.currentCard = null;
    state.history = [];
    state.drawCount = 0;
  };

  rules.limitDecks = function (state, cap) {
    const keys = Object.values(intensityDecks);
    const allowed = keys.slice(0, keys.indexOf(intensityDecks[cap]) + 1);
    const filtered = state.enabledDecks.filter(key => allowed.includes(key) || (key === 'custom' && cap === 'heavy'));
    state.enabledDecks = filtered.length ? filtered : [intensityDecks[cap]];
  };

  rules.handleMove = function (data, state, playerIndex, playerName) {
    if (!state || state.winner !== null) return 'g_game_over';
    const absent = state._absentSeats || [];
    if (state.players - absent.length < 2) return 'td_wait_players';
    if (playerIndex !== state.currentPlayer || absent.includes(playerIndex)) return 'g_not_your_turn';
    if (data?.drawCount !== undefined && data.drawCount !== state.drawCount) return 'g_invalid_action';

    const action = data && data.action;
    if (action === 'complete' || action === 'skip') {
      if (!state.currentCard) return 'g_invalid_action';
      rules.advance(state);
      return null;
    }
    if (state.currentCard) return 'td_finish_first';
    if (action !== 'draw') return 'g_unknown_action';

    let kind = data.kind || 'random';
    if (kind !== 'truth' && kind !== 'dare' && kind !== 'random') {
      return 'td_choose_kind';
    }

    if (kind === 'random') {
      const truthCards = collectCards(state, 'truth');
      const dareCards = collectCards(state, 'dare');
      if (truthCards.length === 0 && dareCards.length > 0) kind = 'dare';
      else if (dareCards.length === 0 && truthCards.length > 0) kind = 'truth';
      else kind = Math.random() < 0.5 ? 'truth' : 'dare';
    }

    let cards = collectCards(state, kind);
    if (cards.length === 0 && state.enabledDecks.includes('custom')) {
      // Fall back to the built-in decks for this draw only; the room's own decks stay as chosen.
      const builtIn = buildDecks({});
      cards = collectCards({ decks: builtIn, enabledDecks: Object.keys(builtIn) }, kind);
    }
    if (cards.length === 0) return 'td_empty_deck';

    const picked = cards[Math.floor(Math.random() * cards.length)];
    const card = {
      id: Date.now() + '-' + Math.random().toString(36).slice(2, 8),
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

    state.currentCard = card;
    state.drawCount = (state.drawCount || 0) + 1;
    state.history.unshift(card);
    if (state.history.length > 12) state.history.length = 12;
    return null;
  };

  function buildDecks(options) {
    const decks = cloneDecks(BUILTIN_DECKS);
    const customTruth = splitCustomCards(options.customTruths);
    const customDare = splitCustomCards(options.customDares);
    decks.custom = {
      name: '自定义',
      nameEn: 'Custom',
      truth: customTruth,
      dare: customDare,
    };
    return decks;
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
    const decks = state.decks && Object.keys(state.decks).length ? state.decks : buildDecks({});
    const enabled = normalizeEnabledDecks(state.enabledDecks, decks);
    const cards = [];
    enabled.forEach(deckKey => {
      const deck = decks[deckKey];
      if (!deck || !Array.isArray(deck[kind])) return;
      deck[kind].forEach(card => {
        if (typeof card === 'string') {
          cards.push({ text: card, textEn: card, deck: deckKey, deckName: deck.name || deckKey, deckNameEn: deck.nameEn || deckKey });
        } else {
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

  function cloneDecks(decks) {
    const out = {};
    Object.keys(decks).forEach(key => {
      out[key] = {
        name: decks[key].name,
        nameEn: decks[key].nameEn || decks[key].name,
        truth: decks[key].truth.slice(),
        dare: decks[key].dare.slice(),
      };
    });
    return out;
  }

  rules.advance = function (state) {
    if (!state.currentCard) return;
    state.currentCard = null;
    state.currentPlayer = (state.currentPlayer + 1) % state.players;
  };
  return rules;
}
if (typeof module === 'object') module.exports = createTruthDare;
