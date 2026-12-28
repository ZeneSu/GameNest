module.exports = {
  name: 'heartcards',
  minPlayers: 2,
  maxPlayers: 4,
  createState: () => ({ winner: null }),
  getCurrentActor: state => state.task?.seat ?? state.currentPlayer,
  ...require('../public/js/heartcards')
};
