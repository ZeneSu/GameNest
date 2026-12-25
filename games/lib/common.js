const ROLE_PRESETS = require('../../public/js/party-roles');
const tiers = ['light', 'medium', 'heavy'];
const caps = { red: 'light', yellow: 'medium', green: 'heavy' };
const countPresets = { 2: '2p_pair', 3: '3p_hwb', 4: '4p_swap', many: 'many' };

function create() {
  return { preset: '3p_hwb', intensity: 'medium', started: false, frozenBy: null };
}

function roleFor(preset, index) {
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
  if (!c.manual) c.preset = countPresets[count] || 'many';
  c.effectiveCap = effectiveCap(room);
  c.started = true;
}

// Keep private choices on the seat object retained by resume and swap.
function publicSnapshot(room, player) {
  const { preset, intensity, started, frozenBy, frozenAt } = room.common;
  const players = seats(room);
  const limit = effectiveCap(room);
  const boundary = players.some(p => caps[p.calibration] === limit);
  return {
    preset, intensity, started, effectiveCap: limit,
    count: preset === 'many' ? 'many' : preset[0],
    // Report the limiting category without attaching a calibration to any seat.
    capSource: limit === intensity ? 'room' : boundary ? 'boundary' : 'locked',
    host: !!player && room.players.get(room.hostWS) === player,
    frozen: !!frozenBy, frozenBy: frozenBy?.index ?? null, mine: !!frozenBy && frozenBy === player,
    hostWait: frozenBy ? Math.max(0, frozenAt + 30000 - Date.now()) : 0,
    calibration: player?.calibration || null,
    readySeats: player?.calibration ? [player.index] : [],
    seats: players.map(p => ({ index: p.index, nickname: p.name, skipCount: p.skipCount || 0, ...roleFor(preset, p.index) })),
  };
}

function update(room, ws, type, data = {}, now = Date.now()) {
  const c = room.common;
  const p = room.players.get(ws);
  if (!p || (p.spectator && !(ws === room.hostWS && type === 'common:unfreeze'))) return 'ERR_PLAYER_ONLY';
  switch (type) {
    case 'common:set_count':
      if (ws !== room.hostWS) return 'ERR_HOST_ONLY';
      if (c.started) return 'ERR_PRESET_LOCKED';
      if (typeof data.count !== 'string' || !Object.hasOwn(countPresets, data.count)) return 'ERR_COUNT';
      if (['peachslots', 'posedice', 'partywheel'].includes(room.game) && data.count === 'many') return 'ERR_COUNT';
      c.preset = countPresets[data.count];
      c.manual = false;
      break;
    case 'common:set_preset':
      if (ws !== room.hostWS) return 'ERR_HOST_ONLY';
      if (c.started) return 'ERR_PRESET_LOCKED';
      if (typeof data.preset !== 'string' || !Object.hasOwn(ROLE_PRESETS, data.preset)) return 'ERR_PRESET';
      c.preset = data.preset;
      c.manual = true;
      break;
    case 'common:set_intensity':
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
