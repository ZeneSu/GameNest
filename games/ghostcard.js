const rules = require('../public/js/ghostcard');

exports.name = 'ghostcard';
exports.minPlayers = 2;
exports.maxPlayers = 4;
exports.createState = () => ({ winner: null });
exports.initGame = rules.initGame;
exports.playerView = rules.playerView;
exports.handleMove = rules.handleMove;
exports.limit = rules.limit;
exports.onPlayerLeft = rules.leave;
exports.getCurrentActor = state => state.currentPlayer;

// The public round keeps its original seat labels, while membership and seat
// indices can change. Match scores belong to stable room resume identities,
// not to indices or nicknames (which may be reused by a different person).
// Tokens are kept on the server-side room only, never in state or playerView.
function rememberRound(room) {
  const previous = room.ghostcardRound;
  const state = room.state;
  if (!previous || !Array.isArray(state?.scores) || previous.tokens.length !== state.scores.length) return;
  Object.assign(previous, {
    scores: state.scores.slice(), first: state.first, round: state.round, revision: state.revision,
  });
}
exports.rememberRound = rememberRound;
exports.updateRoundName = function(room, player) {
  if (room.state?.winner !== null || !Array.isArray(room.state.seatNames) ||
      room.ghostcardRound?.tokens[player.index] !== player.resumeToken ||
      room.state.seatNames[player.index] === player.name) return false;
  room.state.seatNames[player.index] = player.name;
  return true;
};
exports.initRoomRound = function(room, count, cap) {
  rememberRound(room);
  const previous = room.ghostcardRound;
  const state = room.state;
  const seats = [...room.players.values()].filter(p => !p.spectator).sort((a, b) => a.index - b.index);
  const tokens = seats.map(p => p.resumeToken);
  if (Array.isArray(previous?.scores) && Number.isInteger(previous.round)) {
    const oldByToken = new Map(previous.tokens.map((token, i) => [token, previous.scores[i]]));
    state.scores = tokens.map(token => oldByToken.get(token) ?? 0);
    state.round = previous.round;
    state.revision = previous.revision;
    // Continue the clockwise rotation, skipping only departed seats.
    let next = 0;
    for (let offset = 1; offset <= previous.tokens.length; offset++) {
      const oldSeat = (previous.first + offset) % previous.tokens.length;
      const surviving = tokens.indexOf(previous.tokens[oldSeat]);
      if (surviving >= 0) { next = surviving; break; }
    }
    state.first = (next + count - 1) % count;
  }
  state.seatNames = seats.map(p => p.name);
  room.ghostcardRound = { tokens };
  return rules.initGame(state, count, cap);
};
