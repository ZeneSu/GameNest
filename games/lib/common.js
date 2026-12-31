const dice = require('../../public/js/lovedice');
const crown = require('../../public/js/crown');
const maid = require('../../public/js/ghostcard');
const undercover = require('../coupleundercover');
const autoRoles = { lovedice: dice.roles, ghostcard: maid.roles, heartcards: maid.roles, couplebomb: maid.roles, couplequiz: maid.roles, coupleundercover: undercover.roles, crown: crown.roles };
const ROLE_PRESETS = require('../../public/js/party-roles');
const PartyMode = require('../../public/js/party-mode');
const tiers = ['light', 'medium', 'heavy'];
const caps = { red: 'light', yellow: 'medium', green: 'heavy' };
const countPresets = { 2: '2p_pair', 3: '3p_hwb', 4: '4p_swap', many: 'many' };

function create(game, rules, mode = 'swap') {
  const normalized = PartyMode.normalize(mode, 'swap');
  const settings = { mode: normalized, preset: normalized === 'couple' ? 'couple' : '3p_hwb', intensity: 'medium', started: false, frozenBy: null };
  if (game === 'adventure') settings.intensity = 'heavy'; // The host selects L1–L3 in setup.
  if (autoRoles[game] || ['truthdare', 'pairquiz', 'partyludo', 'peachslots', 'posedice', 'partywheel', 'adventure'].includes(game)) {
    settings.limits = normalized === 'couple' && rules.minPlayers <= 2
      ? { min: 2, max: 2 } : { min: rules.minPlayers, max: rules.maxPlayers };
  }
  return settings;
}

function roleFor(preset, index, mode = 'swap') {
  if (mode === 'couple' || preset === 'couple') {
    return { roleId: 'player' + index, label: PartyMode.coupleRoleLabel(index) };
  }
  if (preset === '2p_pair' && index < 2) preset = '3p_hwb';
  const [roleId, label] = Object.entries(ROLE_PRESETS[preset] || {})[index] || ['guest', '玩家' + (index + 1)];
  return { roleId, label };
}

function seats(room) {
  return [...room.players.values()].filter(p => !p.spectator).sort((a, b) => a.index - b.index);
}

function effectiveCap(room) {
  const levels = seats(room).map(p => tiers.indexOf(caps[p.calibration] || 'heavy'));
  if (room.common.started) levels.push(tiers.indexOf(room.common.effectiveCap));
  return tiers[Math.min(tiers.indexOf(room.common.intensity), ...levels)];
}

function start(room, count) {
  const c = room.common;
  if (c.mode === 'couple') c.preset = 'couple';
  else if (!c.manual) c.preset = countPresets[count] || 'many';
  c.effectiveCap = effectiveCap(room);
  c.started = true;
}

// Keep private choices on the seat object retained by resume and swap.
function publicSnapshot(room, player) {
  const { preset, intensity, started, frozenBy, frozenAt } = room.common;
  const mode = PartyMode.normalize(room.common.mode || room.mode, 'swap');
  const isCouple = mode === 'couple';
  const players = seats(room);
  const assignRoles = autoRoles[room.game];
  const minCount = room.common.limits?.min || 2;
  const count = room.common.target || Math.max(minCount, players.length);
  const roles = assignRoles && (room.state?.roles || (isCouple ? PartyMode.coupleRoles(count) : assignRoles(count, mode)));
  const many = room.game === 'coupleundercover' && (room.common.undercoverMany || roles.length > 4);
  const presetCount = preset === 'couple' ? String(count) : preset === 'many' ? 'many' : preset[0];
  const roleCount = many ? 'many' : String(roles?.length);
  const limit = effectiveCap(room);
  const boundary = players.some(p => caps[p.calibration] === limit);
  return {
    mode, preset, intensity, started, effectiveCap: limit,
    ...(room.game === 'couplequiz' && { quizTotal: room.common.quizTotal || 10 }),
    ...(room.game === 'coupleundercover' && { undercoverSettings: room.common.undercoverSettings || { undercover: 1, blank: false } }),
    count: room.common.target ? String(room.common.target) : assignRoles ? roleCount : presetCount,
    ...(room.common.limits && { limits: room.common.limits, target: room.common.target }),
    ...((assignRoles || room.common.limits) && { autoCount: !room.common.target && !room.common.undercoverMany }),
    // Report the limiting category without attaching a calibration to any seat.
    capSource: limit === intensity ? 'room' : boundary ? 'boundary' : 'locked',
    host: !!player && room.players.get(room.hostWS) === player,
    frozen: !!frozenBy, frozenBy: frozenBy?.index ?? null, mine: !!frozenBy && frozenBy === player,
    hostWait: frozenBy ? Math.max(0, frozenAt + 30000 - Date.now()) : 0,
    calibration: player?.calibration || null,
    readySeats: player?.calibration ? [player.index] : [],
    seats: players.map((p, position) => {
      const seat = started ? p.index : position;
      const role = isCouple
        ? roleFor('couple', seat, 'couple')
        : roles ? { roleId: 'seat' + seat, label: roles[seat] } : roleFor(preset, p.index, mode);
      return { index: p.index, nickname: p.name, skipCount: p.skipCount || 0, ...role };
    }),
  };
}

function update(room, ws, type, data = {}, now = Date.now()) {
  const c = room.common;
  const p = room.players.get(ws);
  if (!p || (p.spectator && !(ws === room.hostWS && type === 'common:unfreeze'))) return 'ERR_PLAYER_ONLY';
  switch (type) {
    case 'common:undercover_settings':
      if (room.game !== 'coupleundercover') return 'ERR_COMMON_ACTION';
      if (ws !== room.hostWS) return 'ERR_HOST_ONLY';
      if (c.started) return 'ERR_PRESET_LOCKED';
      if (![1, 2].includes(data.undercover) || typeof data.blank !== 'boolean') return 'ERR_COUNT';
      c.undercoverSettings = { undercover: data.undercover, blank: data.blank };
      break;
    case 'common:quiz_total':
      if (ws !== room.hostWS) return 'ERR_HOST_ONLY';
      if (c.started) return 'ERR_PRESET_LOCKED';
      if (room.game !== 'couplequiz' || ![5, 10, 15].includes(data.total)) return 'ERR_COUNT';
      c.quizTotal = data.total;
      break;
    case 'common:set_count':
      if (ws !== room.hostWS) return 'ERR_HOST_ONLY';
      if (c.started) return 'ERR_PRESET_LOCKED';
      if (typeof data.count !== 'string') return 'ERR_COUNT';
      if (c.mode === 'couple') {
        if (data.count !== '2' && data.count !== 'auto') return 'ERR_COUNT';
        room.maxPlayers = 2;
        break;
      }
      if (room.game === 'coupleundercover' && data.count === 'many') {
        delete c.target;
        c.undercoverMany = true;
        room.maxPlayers = undercover.maxPlayers;
        break;
      }
      if ((c.limits || autoRoles[room.game]) && room.game !== 'crown' && data.count === 'auto') {
        delete c.target;
        delete c.undercoverMany;
        room.maxPlayers = c.limits?.max || (room.game === 'coupleundercover' ? undercover.maxPlayers : 4);
        c.preset = c.mode === 'couple' ? 'couple' : (countPresets[Math.max(c.limits?.min || 2, room.players.size)] || 'many');
        c.manual = false;
        break;
      }
      if (c.limits || autoRoles[room.game]) {
        const count = Number(data.count);
        const { min, max } = c.limits || { min: 2, max: 4 };
        if (!Number.isInteger(count) || String(count) !== data.count ||
            count < min || count > max || count < room.players.size) return 'ERR_COUNT';
        delete c.undercoverMany;
        c.target = room.maxPlayers = count;
      } else if (!Object.hasOwn(countPresets, data.count)) {
        return 'ERR_COUNT';
      }
      c.preset = c.mode === 'couple' ? 'couple' : (countPresets[data.count] || 'many');
      c.manual = false;
      break;
    case 'common:set_preset':
      if (c.mode === 'couple' || autoRoles[room.game]) return 'ERR_PRESET';
      if (ws !== room.hostWS) return 'ERR_HOST_ONLY';
      if (c.started) return 'ERR_PRESET_LOCKED';
      if (typeof data.preset !== 'string' || !Object.hasOwn(ROLE_PRESETS, data.preset)) return 'ERR_PRESET';
      if (c.limits) {
        const count = Object.keys(ROLE_PRESETS[data.preset]).length;
        if (count < room.players.size || count < c.limits.min || count > c.limits.max) return 'ERR_COUNT';
        c.target = room.maxPlayers = count;
      }
      c.preset = data.preset;
      c.manual = true;
      break;
    case 'common:set_intensity':
      if (ws !== room.hostWS) return 'ERR_HOST_ONLY';
      if (!tiers.includes(data.intensity)) return 'ERR_INTENSITY';
      if (c.started && tiers.indexOf(data.intensity) > tiers.indexOf(c.intensity)) return 'ERR_CAP_LOCKED';
      c.intensity = data.intensity;
      break;
    case 'common:calibration':
      if (typeof data.color !== 'string' || !Object.hasOwn(caps, data.color)) return 'ERR_COLOR';
      p.calibration = data.color;
      if (c.started) c.effectiveCap = effectiveCap(room);
      break;
    case 'common:freeze':
      if (!c.frozenBy) {
        c.frozenBy = p;
        c.frozenAt = now;
      }
      break;
    case 'common:unfreeze':
      if (c.frozenBy !== p && (ws !== room.hostWS || now - c.frozenAt < 30000)) return 'ERR_FREEZE_OWNER';
      c.frozenBy = null;
      break;
    case 'common:skip':
      if (c.frozenBy) return 'ERR_ROOM_FROZEN';
      p.skipCount = (p.skipCount || 0) + 1;
      break;
    case 'common:set_nickname': {
      if (typeof data.nickname !== 'string') return 'ERR_NICKNAME';
      const clean = data.nickname.replace(/[<>&"'`\u0000-\u001f\u007f]/g, '').trim();
      if (!clean) return 'ERR_NICKNAME';
      p.name = Array.from(clean).slice(0, 12).join('');
      break;
    }
    default: return 'ERR_COMMON_ACTION';
  }
}

module.exports = { ROLE_PRESETS, create, roleFor, effectiveCap, start, publicSnapshot, update };
