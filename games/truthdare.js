// games/truthdare.js
// 真心话大冒险 — party helper for drawing shared truth/dare cards.

const prompts = require('./truthdare.json');

exports.name = 'truthdare';
exports.maxPlayers = 10;
exports.minPlayers = 2;
// Anyone can draw. No seat blocks play or needs an idle-turn reminder.
exports.getPendingActors = () => [];

Object.assign(exports, require('../public/js/truthdare')(prompts));
