const rules = require('../public/js/couplebomb');

module.exports = {
  name: 'couplebomb',
  minPlayers: 2,
  maxPlayers: 4,
  createState: () => ({ winner: null }),
  getCurrentActor: state => state.currentPlayer,
  ...rules
};
