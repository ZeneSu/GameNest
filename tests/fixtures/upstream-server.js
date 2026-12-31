// Upstream integration tests exercise games outside the public launch.
// Extend the allowlist only in this test server's process.
const fs = require('node:fs');
const path = require('node:path');
const { LAUNCHED_GAMES } = require('../../games/lib/launch');

const gamesDir = path.resolve(__dirname, '../../games');
for (const file of fs.readdirSync(gamesDir)) {
  if (!file.endsWith('.js')) continue;
  const game = require(path.join(gamesDir, file));
  if (typeof game.createState === 'function') LAUNCHED_GAMES.add(game.name);
}

// Classic games exercise multiplayer tables; this fixture is not the couple lobby.
require('../../public/js/party-mode').DEFAULT_MODE = 'swap';
require('../../server');
