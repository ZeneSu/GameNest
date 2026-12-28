// Shared room-scoped card/wordbank draw tracker:
// 1. Anti-repeat cooldown (recent items stay on cooldown after a full cycle)
// 2. No duplicate draws within the same room (persists across restarts in a room)
// 3. First 2 rounds icebreaker tier (rounds 1-2 draw light/level-1 prompts when available)
const PartyDeck = (() => {
  const DEFAULT_COOLDOWN = 6;
  const DEFAULT_ICEBREAKER_ROUNDS = 2;
  const MAX_RECENT = 64;

  const stateBindings = new WeakMap();

  function normalizeTier(tier) {
    if (tier === 'light' || tier === 'icebreaker' || tier === 1 || tier === '1') return 'light';
    if (tier === 'medium' || tier === 'party' || tier === 2 || tier === '2') return 'medium';
    if (tier === 'heavy' || tier === 'deep' || tier === 3 || tier === '3') return 'heavy';
    return null;
  }

  function defaultKeyOf(item) {
    if (item == null) return '';
    if (typeof item === 'string') return item;
    if (Array.isArray(item)) return item.join('|');
    if (typeof item === 'object') {
      if (item.id != null) return String(item.id);
      if (item.text != null) return String(item.text);
      if (item.prompt != null) return String(item.prompt);
      return JSON.stringify(item);
    }
    return String(item);
  }

  function createTracker(options = {}) {
    const cooldown = Number.isInteger(options.cooldown) && options.cooldown >= 0
      ? options.cooldown
      : DEFAULT_COOLDOWN;
    const icebreakerRounds = Number.isInteger(options.icebreakerRounds) && options.icebreakerRounds >= 0
      ? options.icebreakerRounds
      : DEFAULT_ICEBREAKER_ROUNDS;
    const buckets = new Map();

    function bucket(namespace) {
      const key = String(namespace || 'default');
      let entry = buckets.get(key);
      if (!entry) {
        entry = { seen: new Set(), recent: [], draws: 0 };
        buckets.set(key, entry);
      }
      return entry;
    }

    return {
      cooldown,
      icebreakerRounds,
      buckets,
      bucket,
      hasSeen(namespace, itemKey) {
        return bucket(namespace).seen.has(String(itemKey));
      },
      record(namespace, itemKey) {
        const key = String(itemKey);
        const b = bucket(namespace);
        b.seen.add(key);
        const existingIdx = b.recent.indexOf(key);
        if (existingIdx >= 0) b.recent.splice(existingIdx, 1);
        b.recent.push(key);
        const maxRecent = Math.max(MAX_RECENT, cooldown + 16);
        if (b.recent.length > maxRecent) b.recent.splice(0, b.recent.length - maxRecent);
        b.draws++;
      },
      draws(namespace) {
        return bucket(namespace).draws;
      },
      seenCount(namespace) {
        return bucket(namespace).seen.size;
      },
      recentKeys(namespace) {
        return bucket(namespace).recent.slice();
      },
    };
  }

  function bindState(state, tracker, options = {}) {
    if (!state || typeof state !== 'object') return tracker;
    const bound = tracker || createTracker(options);
    const icebreakerRounds = Number.isInteger(options.icebreakerRounds)
      ? options.icebreakerRounds
      : bound.icebreakerRounds;
    stateBindings.set(state, { tracker: bound, icebreakerRounds, localDraws: new Map() });
    return bound;
  }

  function getBinding(state) {
    if (!state || typeof state !== 'object') return null;
    let binding = stateBindings.get(state);
    if (!binding) {
      const optRounds = state._options && Number.isInteger(state._options.icebreakerRounds)
        ? state._options.icebreakerRounds
        : 0;
      const optCooldown = state._options && Number.isInteger(state._options.cooldown)
        ? state._options.cooldown
        : DEFAULT_COOLDOWN;
      binding = {
        tracker: createTracker({ cooldown: optCooldown, icebreakerRounds: optRounds }),
        icebreakerRounds: optRounds,
        localDraws: new Map(),
      };
      stateBindings.set(state, binding);
    }
    return binding;
  }

  function getTracker(state) {
    return getBinding(state)?.tracker || null;
  }

  function getIcebreakerRounds(state, explicit) {
    if (Number.isInteger(explicit) && explicit >= 0) return explicit;
    const binding = state && typeof state === 'object' ? stateBindings.get(state) : null;
    if (binding && Number.isInteger(binding.icebreakerRounds)) return binding.icebreakerRounds;
    const opt = state?._options?.icebreakerRounds;
    return Number.isInteger(opt) && opt >= 0 ? opt : 0;
  }

  function isIcebreakerRound(state, round, explicitRounds) {
    const limit = getIcebreakerRounds(state, explicitRounds);
    return limit > 0 && Number.isInteger(round) && round >= 1 && round <= limit;
  }

  function effectiveTierForRound(cap, round, state, explicitRounds) {
    if (isIcebreakerRound(state, round, explicitRounds)) return 'light';
    return cap;
  }

  function nextLocalDraw(state, namespace) {
    const binding = getBinding(state);
    if (!binding) return 1;
    const key = String(namespace || 'default');
    const next = (binding.localDraws.get(key) || 0) + 1;
    binding.localDraws.set(key, next);
    return next;
  }

  function currentLocalDraw(state, namespace) {
    const binding = getBinding(state);
    if (!binding) return 0;
    return binding.localDraws.get(String(namespace || 'default')) || 0;
  }

  function isBound(state) {
    return !!(state && typeof state === 'object' && stateBindings.has(state));
  }

  function pickIndex(length, random, randomIntFn) {
    if (length <= 1) return 0;
    if (typeof randomIntFn === 'function') {
      const idx = Math.floor(randomIntFn(length));
      return Math.max(0, Math.min(length - 1, idx));
    }
    if (typeof random === 'function') {
      // Support both Math.random style () => [0, 1) and (n) => 0..n-1 integer returns.
      if (random.length >= 1) {
        const idx = Math.floor(random(length));
        return Math.max(0, Math.min(length - 1, idx));
      }
      const idx = Math.floor(random() * length);
      return Math.max(0, Math.min(length - 1, idx));
    }
    return Math.floor(Math.random() * length);
  }

  function filterCandidates(pool, {
    tracker,
    state,
    namespace = 'default',
    keyOf = defaultKeyOf,
    tierOf = null,
    round = null,
    icebreakerRounds = undefined,
    cooldown = undefined,
    excludeKeys = null,
    strictExclude = false,
  } = {}) {
    if (!Array.isArray(pool) || pool.length === 0) return [];
    const activeTracker = tracker || (state ? getTracker(state) : null);
    const useIcebreaker = tierOf && round != null && isIcebreakerRound(state, round, icebreakerRounds);
    let tierPool = pool;
    if (useIcebreaker) {
      const lightItems = pool.filter(item => normalizeTier(tierOf(item)) === 'light');
      const availableLight = excludeKeys
        ? lightItems.filter(item => !excludeKeys.has(String(keyOf(item))))
        : lightItems;
      if (availableLight.length > 0) tierPool = availableLight;
      else if (lightItems.length > 0 && !excludeKeys) tierPool = lightItems;
    }

    // Deduplicate by key within the candidate pool while preserving order.
    const unique = [];
    const seenInPool = new Set();
    for (const item of tierPool) {
      const k = String(keyOf(item));
      if (seenInPool.has(k)) continue;
      seenInPool.add(k);
      if (excludeKeys && excludeKeys.has(k)) continue;
      unique.push({ item, key: k });
    }
    if (unique.length === 0) {
      if (strictExclude) return [];
      // If excludeKeys filtered everything out, retry without excludeKeys.
      const fbSeen = new Set();
      for (const item of tierPool) {
        const k = String(keyOf(item));
        if (fbSeen.has(k)) continue;
        fbSeen.add(k);
        unique.push({ item, key: k });
      }
    }
    if (!activeTracker) return unique;

    const b = activeTracker.bucket(namespace);
    const cd = Number.isInteger(cooldown) && cooldown >= 0 ? cooldown : activeTracker.cooldown;
    const windowSize = Math.min(cd, Math.max(0, unique.length - 1));
    const uniqueKeySet = new Set(unique.map(entry => entry.key));
    let blocked = null;
    if (windowSize > 0 && b.recent.length > 0) {
      const recentInPool = b.recent.filter(k => uniqueKeySet.has(k));
      if (recentInPool.length > 0) {
        blocked = new Set(recentInPool.slice(-windowSize));
      }
    }

    // 1. Prefer items never drawn yet in this room (同房不重复抽题),
    //    while also honoring the recent cooldown window after a cycle reset.
    const unseen = unique.filter(entry => !b.seen.has(entry.key));
    if (unseen.length > 0) {
      if (blocked) {
        const unseenCooled = unseen.filter(entry => !blocked.has(entry.key));
        if (unseenCooled.length > 0) return unseenCooled;
      }
      return unseen;
    }

    // 2. Pool exhausted in this room: reset cycle for these keys, while enforcing cooldown on recent draws.
    for (const entry of unique) b.seen.delete(entry.key);
    if (blocked) {
      const cooled = unique.filter(entry => !blocked.has(entry.key));
      if (cooled.length > 0) return cooled;
    }
    return unique;
  }

  function pick(pool, options = {}) {
    const candidates = filterCandidates(pool, options);
    if (candidates.length === 0) return undefined;
    const chosen = candidates[pickIndex(candidates.length, options.random, options.randomInt)];
    const activeTracker = options.tracker || (options.state ? getTracker(options.state) : null);
    if (activeTracker && options.record !== false) {
      activeTracker.record(options.namespace || 'default', chosen.key);
    }
    return chosen.item;
  }

  function pickMany(pool, count, options = {}) {
    if (!Array.isArray(pool) || pool.length === 0 || count <= 0) return [];
    const results = [];
    const excludeKeys = new Set(options.excludeKeys || []);
    const keyOf = options.keyOf || defaultKeyOf;
    const limit = Math.min(count, pool.length);
    for (let i = 0; i < limit; i++) {
      const itemRound = typeof options.roundFor === 'function'
        ? options.roundFor(i)
        : options.round;
      const picked = pick(pool, {
        ...options,
        round: itemRound,
        excludeKeys,
        strictExclude: true,
      });
      if (picked === undefined) break;
      const k = String(keyOf(picked));
      if (excludeKeys.has(k)) break;
      excludeKeys.add(k);
      results.push(picked);
    }
    return results;
  }

  return {
    DEFAULT_COOLDOWN,
    DEFAULT_ICEBREAKER_ROUNDS,
    normalizeTier,
    createTracker,
    bindState,
    isBound,
    getTracker,
    getIcebreakerRounds,
    isIcebreakerRound,
    effectiveTierForRound,
    nextLocalDraw,
    currentLocalDraw,
    pick,
    pickMany,
  };
})();
if (typeof window !== 'undefined') window.PartyDeck = PartyDeck;
if (typeof module === 'object') module.exports = PartyDeck;
