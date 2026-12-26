const rules = require('../public/js/crown');

module.exports = {
  name: 'crown',
  minPlayers: 2,
  maxPlayers: 4,
  createState: () => ({ winner: null }),
  // Turn indicators and idle-seat notifications must never identify the king.
  getCurrentActor: () => -1,
  ...rules
};
