module.exports = {
  name: 'couplequiz',
  minPlayers: 2,
  maxPlayers: 4,
  createState: () => ({ winner: null }),
  ...require('../public/js/couplequiz')
};
