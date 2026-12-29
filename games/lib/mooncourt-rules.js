'use strict';

const MIN_PLAYERS = 2;
const MAX_PLAYERS = 14;
const CHAPTER_STRIDE = 4;
const tierWeights = {
  1: [78, 22, 0],
  2: [18, 57, 25],
  3: [0, 28, 72],
};
function chapterForRound(round) {
  return Math.min(3, 1 + Math.floor(Math.max(0, round - 1) / CHAPTER_STRIDE));
}
function shuffle(items, random = Math.random) {
  const out = [...items];
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}
function refillBag(names, previousKing, random = Math.random) {
  const bag = shuffle(names, random);
  if (previousKing != null && bag.length > 1 && bag[bag.length - 1] === previousKing) {
    bag.unshift(bag.pop());
  }
  return bag;
}
function roleKeys(card) {
  const keys = card.roles.map((_, index) => String.fromCharCode(65 + index));
  if (card.mode === 'all') keys.push('全员');
  if (card.mode === 'rest') keys.push('其余');
  return keys;
}
function cardFits(card, players) {
  return assignCast(card, players) !== null;
}
function eligible(role, player, anchor) {
  if (role.sex !== 'any' && player.sex !== role.sex) return false;
  if (role.relation === 'opposite') {
    if (!anchor) return false;
    if (!['m', 'f'].includes(player.sex) || !['m', 'f'].includes(anchor.sex)) return false;
    return player.sex !== anchor.sex;
  }
  return true;
}
function assignCast(card, players, random) {
  if (players.length < card.minPlayers) return null;
  const pool = random ? shuffle(players, random) : [...players];
  const assigned = {};
  const visit = (index, remaining) => {
    if (index === card.roles.length) {
      if (card.mode === 'rest' && remaining.length === 0) return false;
      return true;
    }
    const role = card.roles[index];
    const key = String.fromCharCode(65 + index);
    const anchor = assigned.A?.[0];
    const candidates = remaining.filter((player) => eligible(role, player, anchor));
    for (const player of candidates) {
      assigned[key] = [player];
      if (
        visit(
          index + 1,
          remaining.filter((item) => item.id !== player.id),
        )
      )
        return true;
    }
    delete assigned[key];
    return false;
  };
  if (!visit(0, pool)) return null;
  const cast = Object.fromEntries(
    Object.entries(assigned).map(([key, people]) => [key, people.map((person) => person.name)]),
  );
  const taken = new Set(
    Object.values(assigned)
      .flat()
      .map((person) => person.id),
  );
  if (card.mode === 'all') cast['全员'] = players.map((player) => player.name);
  if (card.mode === 'rest') {
    cast['其余'] = players.filter((player) => !taken.has(player.id)).map((player) => player.name);
  }
  return cast;
}
function rollTier(chapter, random = Math.random) {
  const weights = tierWeights[chapter] ?? tierWeights[1];
  let roll = random() * 100;
  for (const tier of [1, 2, 3]) {
    roll -= weights[tier - 1];
    if (roll < 0) return tier;
  }
  return 3;
}
function cardsForTable(cards, players, heatCap, used) {
  const fit = cards.filter((card) => card.tier <= heatCap && cardFits(card, players));
  const fresh = fit.filter((card) => !used.includes(card.id));
  return fresh.length >= 3 ? fresh : fit;
}
function drawHand(cards, options) {
  const random = options.random ?? Math.random;
  const blocked = new Set(options.used);
  const remaining = cards.filter((card) => !blocked.has(card.id));
  const drawn = [];
  while (drawn.length < options.count && remaining.length) {
    const tier = rollTier(options.chapter, random);
    const sameTier = remaining.filter((card) => card.tier === tier);
    const pool = sameTier.length ? sameTier : remaining;
    const index = Math.floor(random() * pool.length);
    const card = pool[index];
    drawn.push(card);
    remaining.splice(remaining.indexOf(card), 1);
  }
  return drawn;
}
function renderCardText(card, cast) {
  return card.text.replace(/\{([^{}]+)\}/g, (token, key) => {
    const names = cast?.[key];
    return names?.length ? names.join('、') : token;
  });
}
function validateCustomCard(card) {
  if (!card.title.trim() || card.title.trim().length > 16) return '题名请写 1 到 16 个字。';
  if (!card.text.trim() || card.text.trim().length > 180) return '敕令请写 1 到 180 个字。';
  if (card.mode === 'all' && card.roles.length !== 0) return '全员敕令不需要角色。';
  if (card.mode !== 'all' && card.roles.length === 0) return '请至少留下一个角色。';
  if (card.mode === 'opposite' && card.roles.length !== 2) return '对席敕令需要两个角色。';
  const keys = new Set(
    roleKeys({
      ...card,
      id: 'x',
      tier: 1,
      minPlayers: 2,
    }),
  );
  const used = [...card.text.matchAll(/\{([^{}]+)\}/g)].map((match) => match[1]);
  if (used.some((key) => !keys.has(key))) return '敕令里有无法识别的角色标记。';
  if ([...keys].some((key) => !used.includes(key))) return '请把每个角色标记都写进敕令。';
  return '';
}

module.exports = {
  MIN_PLAYERS,
  MAX_PLAYERS,
  chapterForRound,
  refillBag,
  roleKeys,
  assignCast,
  cardsForTable,
  drawHand,
  renderCardText,
  validateCustomCard,
};
