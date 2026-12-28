// games/truthdare.js
// 真心话大冒险 — party helper for drawing shared truth/dare cards.

const prompts = require('./truthdare.json');

exports.name = 'truthdare';
exports.maxPlayers = 10;
exports.minPlayers = 2;
exports.usesAbsentSeats = true;
exports.getPendingActors = state => {
  const absent = state._absentSeats || [];
  if (state.players - absent.length < exports.minPlayers || absent.includes(state.currentPlayer)) return [];
  return [state.currentPlayer];
};
// Keep the card during reconnect grace. On expiry the room advances to the next occupied seat.
exports.onPlayerLeft = (state, index) => {
  if (state.currentPlayer === index) {
    state.currentCard = null;
    state.pendingChoices = null;
  }
};

Object.assign(exports, require('../public/js/truthdare')(prompts));
