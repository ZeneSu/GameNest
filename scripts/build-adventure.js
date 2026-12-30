// Builds the standalone adventure page served by the hosted preview (vercel.json).
const fs = require('fs');
const path = require('path');

const root = path.resolve(__dirname, '..');
const src = path.join(root, 'public');
const out = path.join(root, 'dist', 'adventure');
const files = [
  'favicon.svg',
  'css/adventure.css',
  'party-ui.css',
  'js/theme.js',
  'js/party-mode.js',
  'js/session-store.js',
  'js/party-deck.js',
  'js/party-ui.js',
  'js/adventure-data.js',
  'js/adventure-maps.js',
  'js/adventure.js',
  'js/renderers/adventure.js',
];

fs.rmSync(out, { recursive: true, force: true });
for (const file of files) {
  fs.mkdirSync(path.dirname(path.join(out, file)), { recursive: true });
  fs.copyFileSync(path.join(src, file), path.join(out, file));
}

const html = fs.readFileSync(path.join(src, 'adventure.html'), 'utf8')
  .replace('<script src="/party-limits.js"></script>', '')
  .replace("<script>if (new URLSearchParams(location.search).get('room')) PartyUI.enterRoom();</script>", '')
  .replace('<script src="/js/ui/avatar.js"></script>', '')
  .replace('<body>', '<body data-standalone="1">')
  .replace('<a class="adv-nav-link" href="/">返回大厅</a>', '')
  .replace(' | 烛光小聚', '');
fs.writeFileSync(path.join(out, 'index.html'), html);
