// Serverless entry. `npm start` keeps using server.js directly.
const http = require('http');
const path = require('path');
const fs = require('fs');
const express = require('express');

process.env.GAMENEST_SERVERLESS = '1';
const { app, wss, server } = require('./server');

const upgrade = (req, socket, head) => {
  wss.handleUpgrade(req, socket, head, (ws) => wss.emit('connection', ws, req));
};
const attach = (host) => {
  if (!(host instanceof http.Server) || host === server || host.__gamenestWs) return;
  host.__gamenestWs = true;
  if (host.listenerCount('upgrade') === 0) host.on('upgrade', upgrade);
};

const listen = http.Server.prototype.listen;
http.Server.prototype.listen = function (...args) {
  attach(this);
  return listen.apply(this, args);
};

const lobby = fs.readFileSync(path.join(__dirname, 'public', 'index.html'));
const sendLobby = (req, res) => res.type('html').set('Cache-Control', 'no-cache').send(lobby);

const host = express();
host.use((req, res, next) => {
  attach(req.socket && req.socket.server);
  next();
});
host.get(['/', /^\/join\/[a-z0-9]{1,8}\/?$/i], sendLobby);
host.use(app);

module.exports = host;
