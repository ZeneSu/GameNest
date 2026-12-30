const rules = require('../public/js/couplebomb');
const roundParticipants = new WeakMap();

// The live roster may remove a departed seat before the result/history renders.
// Snapshot only the display names in the round; keep resume identities private.
function initRoomRound(room, count, cap) {
  const seats = [...room.players.values()].filter(p => !p.spectator).sort((a, b) => a.index - b.index);
  roundParticipants.set(room.state, seats.map(p => p.resumeToken));
  room.state.seatNames = seats.map(p => p.name);
  return rules.initGame(room.state, count, cap);
}
function updateRoundName(room, player) {
  const state = room.state;
  if (state?.winner !== null || !Array.isArray(state.seatNames) ||
      roundParticipants.get(state)?.[player.index] !== player.resumeToken ||
      state.seatNames[player.index] === player.name) return false;
  state.seatNames[player.index] = player.name;
  return true;
}

module.exports = {
  name: 'couplebomb',
  minPlayers: 2,
  maxPlayers: 4,
  createState: () => ({ winner: null }),
  getCurrentActor: state => state.currentPlayer,
  initRoomRound, updateRoundName,
  ...rules
};
