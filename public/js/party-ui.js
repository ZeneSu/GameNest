const PartyUI = (() => {
  let busy, delay, timeout, banner, dismiss;
  // A new tab can inherit sessionStorage from its opener. Only a lobby handoff
  // or a reload of this history entry should reconnect directly to that seat.
  function routeInvite() {
    const page = location.pathname.match(/^\/([a-z0-9-]+)\.html$/i);
    const params = new URLSearchParams(location.search);
    const code = params.get('room');
    if (!page || page[1] === 'index' || !code) return false;
    const key = page[1] + '-' + code;
    try {
      if (sessionStorage.getItem(key) &&
          (sessionStorage.getItem('pendingBoard') === key || history.state?.board === key)) {
        sessionStorage.removeItem('pendingBoard');
        history.replaceState({ ...history.state, board: key }, '');
        return false;
      }
    } catch {}
    const mode = params.get('mode');
    const modePart = (mode === 'couple' || mode === 'swap') ? '&mode=' + encodeURIComponent(mode) : '';
    location.replace('/?room=' + encodeURIComponent(code) + modePart);
    return true;
  }

  const redirecting = routeInvite();

  // One same-screen lounge chrome. Keep the existing game-owned handlers and
  // state; the header delegates to their actual pause control, never a move.
  const LOUNGE_NAMES = {
    ghostcard: '抽鬼牌', coupleundercover: '谁是卧底', couplebomb: '数字炸弹',
    couplequiz: '情侣默契问答', heartcards: '心动牌局', 'party-ludo': '飞行棋',
    desireauction: '欲望拍卖', truthdare: '真心话大冒险', pairquiz: '色心成双',
    lovedice: '吹牛骰', couplemono: '心动大富翁', partywheel: '情趣转盘',
    adventure: '冒险棋', peachslots: '桃色老虎机', posedice: '姿势骰',
    mooncourt: '国王游戏', permission: '许可指令', ledgeraffair: '密室账本',
    redline: '红线供词', greenhat: '心动试探',
  };
  const directBoards = new Set(['mooncourt', 'permission', 'ledgeraffair', 'redline', 'greenhat']);
  const loungePage = location.pathname?.match(/^\/([a-z0-9-]+)\.html$/i)?.[1];
  const loungeMode = !redirecting && Object.hasOwn(LOUNGE_NAMES, loungePage) &&
    typeof PartyMode !== 'undefined' && PartyMode.readMode() === 'couple' &&
    !new URLSearchParams(location.search).has('room') && loungePage !== 'coupleundercover';
  if (loungeMode && document.documentElement?.dataset) {
    document.documentElement.dataset.partyMode = 'couple';
    document.documentElement.dataset.gnLounge = loungePage;
  }

  function mountLounge() {
    if (!loungeMode || !document.body || !document.createElement || !document.querySelector) return;
    const main = document.querySelector('body > main');
    if (!main) return;
    let nav = document.querySelector('body > nav');
    if (!nav) { nav = document.createElement('nav'); document.body.insertBefore(nav, main); }
    if (nav.classList.contains('gn-lounge-nav')) return;
    const back = nav.querySelector('a') || document.createElement('a');
    back.href = PartyMode.withMode('/', 'couple');
    back.textContent = '‹ 返回大厅';
    back.classList.add('gn-nav-back');
    const title = nav.querySelector('strong') || document.createElement('strong');
    const namePart = document.createElement('span');
    const modePart = document.createElement('span');
    namePart.textContent = LOUNGE_NAMES[loungePage];
    modePart.textContent = '· 情侣模式';
    title.replaceChildren(namePart, ' ', modePart);
    title.classList.add('gn-nav-title');
    const source = directBoards.has(loungePage) ? document.getElementById('freeze')
      : nav.querySelector('button[id]') || (loungePage === 'party-ludo' ? document.getElementById('localFreeze') : null);
    const extras = [...nav.children].filter(node => node !== back && node !== title && node !== source);
    const actions = document.createElement('div');
    actions.className = 'gn-nav-actions';
    const theme = document.createElement('button');
    theme.type = 'button'; theme.className = 'gn-nav-theme';
    const syncTheme = () => {
      const dark = document.documentElement.dataset.theme !== 'light';
      theme.textContent = dark ? '☀ 日间' : '☾ 夜间';
      theme.setAttribute('aria-label', dark ? '切换到浅色模式' : '切换到深色模式');
    };
    theme.onclick = () => { window.GNTheme?.toggle(); syncTheme(); };
    window.addEventListener('gnthemechange', syncTheme);
    syncTheme();
    const pause = document.createElement('button');
    pause.type = 'button'; pause.className = 'gn-nav-pause'; pause.textContent = '暂停';
    if (source) { source.classList.add('gn-lounge-pause-source'); actions.append(source); }
    actions.append(theme, pause, ...extras);
    nav.classList.add('gn-lounge-nav');
    nav.classList.toggle('gn-nav-extra', extras.length > 0);
    nav.setAttribute('aria-label', '游戏工具');
    nav.replaceChildren(back, title, actions);

    const dynamicPause = () => main.querySelector('button[data-ui="freeze"], button[data-action="freeze"], button[data-ui="thaw"], button[data-action="thaw"]');
    const currentPause = () => {
      if (directBoards.has(loungePage) && (!source || source.hidden || source.disabled)) {
        const resume = main.querySelector('button[data-action="resume"]');
        if (resume && !resume.disabled) return resume;
      }
      return source && !source.hidden ? source : dynamicPause();
    };
    const truthRestart = loungePage === 'truthdare' ? document.getElementById('restart') : null;
    const syncPause = () => {
      const button = currentPause();
      // Keep the original controls reachable within handoff/pause masks. The
      // header proxy handles the normal board; the game still owns all state.
      pause.disabled = button ? !!button.disabled : !(truthRestart && !truthRestart.hidden);
      pause.textContent = button && /解除暂停|继续|恢复|同意继续/.test(button.textContent) ? '继续' : '暂停';
      pause.setAttribute('aria-label', pause.textContent === '继续' ? '解除暂停' : '暂停游戏');
      if (!source && button) button.classList.toggle('gn-lounge-inner-pause', !button.closest('.gc-mask'));
    };
    pause.onclick = () => {
      const button = currentPause();
      if (button && !button.disabled) return button.click();
      // Truth-or-dare previously had no separate pause state. A native modal
      // temporarily conceals its current screen, without changing the card or turn.
      if (!truthRestart || truthRestart.hidden) return;
      const modal = document.createElement('dialog');
      modal.className = 'party-dialog gn-pause-dialog';
      modal.setAttribute('aria-label', '已暂停');
      modal.innerHTML = '<h2>已暂停</h2><p>双方都愿意后再继续。</p><form method="dialog"><button>继续游戏</button></form>';
      main.style.visibility = 'hidden';
      modal.onclose = () => { main.style.visibility = ''; modal.remove(); };
      document.body.append(modal);
      modal.showModal();
    };
    syncPause();
    if (typeof MutationObserver === 'function') {
      const observer = new MutationObserver(syncPause);
      observer.observe(main, { childList: true, subtree: true });
      if (source) observer.observe(source, { attributes: true, attributeFilter: ['hidden', 'disabled'], childList: true, subtree: true });
      if (truthRestart) observer.observe(truthRestart, { attributes: true, attributeFilter: ['hidden'] });
    }
  }
  if (loungeMode) {
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', mountLounge, { once: true });
    else mountLounge();
  }

  function message(text) {
    const node = document.createElement('div');
    node.className = 'party-message';
    node.textContent = text;
    const bar = document.querySelector('.lb-top, .game-topbar, body > nav');
    node.style.top = Math.max(8, (bar?.getBoundingClientRect().bottom || 0) + 8) + 'px';
    (document.querySelector('dialog[open]') || document.body).append(node);
    return node;
  }

  function notice(text, persistent = false) {
    clearTimeout(dismiss);
    banner?.remove();
    banner = message(text);
    banner.setAttribute('role', 'alert');
    const close = document.createElement('button');
    close.textContent = '关闭';
    close.onclick = () => banner.remove();
    banner.append(close);
    if (!persistent) dismiss = setTimeout(() => banner.remove(), 4000);
  }

  let entry, entryTimer;
  let disabled = [];

  function enterRoom(lobby = false) {
    if (entry || delay) return false;
    entry = message('正在进入房间…');
    entry.style.top = '0';
    entry.classList.add('party-entry');
    entry.setAttribute('role', 'status');
    if (lobby) {
      disabled = Array.from(document.querySelectorAll(
        '#joinBtn:enabled, #resumeBtn:enabled, #quickCreate:enabled, #randomStartBtn:enabled, button[data-game]:enabled, .lan-room-card:enabled'
      ));
      for (const button of disabled) button.disabled = true;
    }
    entryTimer = setTimeout(() => {
      const mode = typeof PartyMode !== 'undefined' ? PartyMode.readMode() : null;
      location.replace(mode ? '/?entryTimeout=1&mode=' + encodeURIComponent(mode) : '/?entryTimeout=1');
    }, 15000);
    return true;
  }

  function begin(text) {
    if (entry || delay) return false;
    delay = setTimeout(() => {
      busy = message(text + '…');
      busy.setAttribute('role', 'status');
    }, 250);
    timeout = setTimeout(() => {
      end();
      notice('等待超时，请重试');
    }, 15000);
    return true;
  }

  function end() {
    clearTimeout(entryTimer);
    entry?.remove();
    entry = null;
    for (const button of disabled) button.disabled = false;
    disabled = [];
    clearTimeout(delay);
    clearTimeout(timeout);
    delay = null;
    busy?.remove();
  }

  function dialog(title, content, confirm, leaving = content === leaveHint) {
    const modal = document.createElement('dialog');
    modal.className = leaving ? 'party-dialog party-leave' : 'party-dialog';
    modal.setAttribute('aria-label', title);
    modal.innerHTML = '<h2></h2><div class="party-body"></div><form method="dialog"><button value="cancel"></button></form>';
    modal.querySelector('h2').textContent = title;
    modal.querySelector('.party-body').append(content);
    modal.querySelector('button[value="cancel"]').textContent = leaving ? '继续留下' : confirm ? '取消' : '关闭';
    if (confirm) {
      const button = document.createElement('button');
      button.textContent = leaving ? '确认离开' : '确认';
      button.value = 'confirm';
      modal.querySelector('form').append(button);
    }
    modal.onclose = () => {
      modal.remove();
      if (modal.returnValue === 'confirm') confirm();
    };
    document.body.append(modal);
    modal.showModal();
  }

  document.addEventListener('click', event => {
    const summary = event.target.closest('details[data-rules] > summary');
    if (!summary) return;
    event.preventDefault();
    const content = summary.parentNode.cloneNode(true);
    content.querySelector('summary').remove();
    const body = document.createDocumentFragment();
    body.append(...content.childNodes);
    dialog(summary.textContent, body);
  });

  function range(game) {
    const limits = window.partyLimits?.[game];
    if (!limits) return '';
    if (typeof PartyMode !== 'undefined' && PartyMode.readMode() === 'couple' && game !== 'coupleundercover') return '2 人';
    return limits.minPlayers === limits.maxPlayers ? limits.minPlayers + ' 人' : limits.minPlayers + '–' + limits.maxPlayers + ' 人';
  }

  function countOptions(game) {
    const { minPlayers, maxPlayers } = window.partyLimits[game];
    if (typeof PartyMode !== 'undefined' && PartyMode.readMode() === 'couple' && game !== 'coupleundercover') return [[2, 2]];
    return Array.from({ length: maxPlayers - minPlayers + 1 }, (_, i) => [minPlayers + i, minPlayers + i]);
  }

  function seatLabel(index, roster, showName = false) {
    const number = index + 1;
    const name = showName && roster.find(player => player.index === index)?.name;
    const suffix = name ? ' · ' + name.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;') : '';
    return avatarLabel(index, String(number), number + ' 号' + suffix, roster);
  }

  function avatar(index, name, players = window._players) {
    const player = players?.find(p => p.index === index);
    return AvatarUI.html(player?.avatar, '', player || { index, name: name || String(index + 1) });
  }

  function avatarLabel(index, name, labelHtml, players) {
    return `<span class="party-avatar-label">${avatar(index, name, players)}<span>${labelHtml}</span></span>`;
  }

  const leaveHint = '离开后将释放座位。房主离开时由其他在线玩家接任，最后一个座位释放后房间解散。';

  const SWITCH_GAMES = [
    { id: 'partyludo', name: '飞行棋' },
    { id: 'adventure', name: '冒险棋' },
    { id: 'lovedice', name: '吹牛骰' },
    { id: 'posedice', name: '姿势骰子' },
    { id: 'desireauction', name: '欲望拍卖' },
    { id: 'couplemono', name: '大富翁' },
    { id: 'ghostcard', name: '抽鬼牌' },
    { id: 'mooncourt', name: '国王游戏' },
    { id: 'peachslots', name: '桃色老虎机' },
    { id: 'truthdare', name: '真心话大冒险' },
    { id: 'partywheel', name: '幸运轮盘' },
    { id: 'couplebomb', name: '数字炸弹' },
    { id: 'couplequiz', name: '默契测试' },
    { id: 'coupleundercover', name: '谁是卧底' },
    { id: 'heartcards', name: '心动牌局' },
    { id: 'pairquiz', name: '配对问答' },
    { id: 'permission', name: '授权指令' },
    { id: 'ledgeraffair', name: '密室帐本' },
    { id: 'redline', name: '红线口供' },
    { id: 'greenhat', name: '心动试探' },
  ];

  function displaySwitchName(id, fallback, mode) {
    const fromCatalog = typeof window !== 'undefined' && window.gameCatalog && typeof window.gameCatalog.byId === 'function'
      ? window.gameCatalog.byId(id)?.name
      : null;
    const base = fromCatalog || fallback || id;
    return typeof PartyMode !== 'undefined' ? PartyMode.gameName(id, base, mode) : base;
  }

  function openSwitchGame({ currentGame, mode = 'couple', playerCount = 2, onSelect } = {}) {
    if (typeof document === 'undefined' || typeof onSelect !== 'function') return null;
    const modal = document.createElement('dialog');
    modal.className = 'party-dialog party-switch-dialog';
    modal.setAttribute('aria-label', '保留房间 · 换个游戏');
    modal.innerHTML =
      '<h2>保留房间 · 换个游戏</h2>' +
      '<p class="party-switch-sub">保持当前 6 位房号与' + (mode === 'couple' ? '双方' : '全员') + '座位，直接切换到新游戏。</p>' +
      '<div class="party-body"><button type="button" class="party-switch-random" data-pick="random">🎲 随机换一款游戏</button><div class="party-switch-grid"></div></div>' +
      '<form method="dialog"><button value="cancel">取消</button></form>';
    const grid = modal.querySelector('.party-switch-grid');
    const limits = (typeof window !== 'undefined' && window.partyLimits) || {};
    let eligibleRandomCount = 0;
    for (const item of SWITCH_GAMES) {
      if (typeof PartyMode !== 'undefined' && PartyMode.isLobbyPublished && !PartyMode.isLobbyPublished(item.id)) continue;
      if (mode === 'couple' && item.id === 'coupleundercover') continue;
      const lim = limits[item.id];
      const minP = lim?.minPlayers || 2;
      const maxP = mode === 'couple' ? 2 : lim?.maxPlayers || 4;
      const tooFew = playerCount < minP;
      const tooMany = playerCount > maxP;
      const isCurrent = item.id === currentGame;
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'party-switch-item' + (isCurrent ? ' is-current' : '');
      btn.dataset.pick = item.id;
      btn.disabled = tooMany || isCurrent;
      const modeOk = (mode === 'couple' && minP <= 2) || (mode === 'swap' && maxP >= 3) || (mode !== 'couple' && mode !== 'swap');
      if (!tooMany && !isCurrent && modeOk) {
        eligibleRandomCount++;
      }
      const title = displaySwitchName(item.id, item.name, mode);
      const rangeText = lim ? (minP === maxP ? `${minP} 人` : `${minP}–${maxP} 人`) : '';
      const meta = isCurrent ? '当前游戏' : tooMany ? `最多 ${maxP} 人` : tooFew ? `至少 ${minP} 人` : rangeText;
      btn.innerHTML = '<strong></strong><small></small>';
      btn.querySelector('strong').textContent = title;
      btn.querySelector('small').textContent = meta;
      grid.appendChild(btn);
    }
    const randomBtn = modal.querySelector('.party-switch-random');
    if (randomBtn && eligibleRandomCount === 0) randomBtn.disabled = true;
    modal.addEventListener('click', event => {
      const btn = event.target.closest('[data-pick]');
      if (!btn || btn.disabled) return;
      const picked = btn.dataset.pick;
      modal.close();
      onSelect(picked);
    });
    modal.onclose = () => modal.remove();
    document.body.append(modal);
    modal.showModal();
    return modal;
  }

  function handleGameSwitched(socket, msg) {
    if (!msg || msg.type !== 'game_switched') return false;
    if (socket) {
      socket.onclose = null;
      try { socket.close(); } catch {}
    }
    const mode = msg.mode || (typeof PartyMode !== 'undefined' ? PartyMode.readMode() : 'couple');
    if (msg.standalone) {
      const key = msg.game + '-' + msg.roomId;
      try {
        sessionStorage.setItem(key, msg.resumeToken);
        sessionStorage.setItem('pendingBoard', key);
      } catch {}
      location.replace('/' + msg.game + '.html?room=' + encodeURIComponent(msg.roomId) + '&mode=' + encodeURIComponent(mode));
      return true;
    }
    try {
      if (typeof GNSession !== 'undefined' && typeof GNSession.set === 'function') {
        GNSession.set({ roomId: msg.roomId, playerIndex: msg.playerIndex, game: msg.game, resumeToken: msg.resumeToken });
      } else {
        const isTabGuest = sessionStorage.getItem('gn_tab_guest');
        const store = isTabGuest ? sessionStorage : localStorage;
        store.setItem('gn_session', JSON.stringify({
          roomId: msg.roomId,
          resumeToken: msg.resumeToken,
          playerIndex: msg.playerIndex,
          game: msg.game,
          savedAt: Date.now(),
        }));
        sessionStorage.setItem('roomId', String(msg.roomId));
        sessionStorage.setItem('playerIndex', String(msg.playerIndex));
        sessionStorage.setItem('game', String(msg.game));
      }
    } catch {}
    location.replace('/game.html?mode=' + encodeURIComponent(mode));
    return true;
  }

  function syncBoardSwitch({ socket, game, mode, playerCount, isHost, visible = true } = {}) {
    if (typeof document === 'undefined' || typeof document.querySelector !== 'function') return;
    const nav = document.querySelector('body > nav');
    if (!nav) return;
    let btn = document.getElementById('partySwitchGameBtn');
    const show = !!(socket && isHost && visible);
    if (!show) {
      if (btn) btn.hidden = true;
      return;
    }
    if (!btn) {
      btn = document.createElement('button');
      btn.type = 'button';
      btn.id = 'partySwitchGameBtn';
      btn.className = 'party-switch-nav';
      btn.textContent = '换游戏';
      nav.appendChild(btn);
    }
    btn.hidden = false;
    btn.onclick = () => {
      if (!socket || socket.readyState !== WebSocket.OPEN) return notice('正在重连，请稍后再试');
      openSwitchGame({
        currentGame: game,
        mode,
        playerCount: Math.max(1, playerCount || 2),
        onSelect: target => {
          if (socket.readyState !== WebSocket.OPEN) return notice('正在重连，请稍后再试');
          begin('正在切换游戏');
          socket.send(JSON.stringify({ type: 'switch_game', data: { game: target } }));
        },
      });
    };
  }

  // Only same-screen renderers register this. Capture dynamic board, header and
  // pause-dialog exits before an old handler can navigate or cancel a move.
  function guardLocalLobbyExit(active, save) {
    document.addEventListener('click', event => {
      const exit = event.target.closest?.('a[href="/"], a[href="/?mode=couple"], a[href="/?mode=swap"], button[data-ui="leave"]');
      if (!exit || event.defaultPrevented || !active()) return;
      if (exit.tagName === 'A' && (event.ctrlKey || event.metaKey || event.shiftKey || event.altKey || exit.target === '_blank')) return;
      event.preventDefault();
      event.stopPropagation();
      dialog('返回大厅', '本局尚未结束。返回大厅会保留进度，再次选择同一模式的同屏游戏即可继续。', () => {
        save?.();
        location.assign(PartyMode.withMode('/', PartyMode.readMode()));
      }, true);
    }, true);
  }

  function consumeFreshLocal() {
    let fresh = false;
    try {
      if (typeof location !== 'undefined' && typeof URLSearchParams !== 'undefined') {
        const params = new URLSearchParams(location.search);
        if (params.get('fresh') === '1') {
          fresh = true;
          params.delete('fresh');
          if (typeof history !== 'undefined' && history.replaceState) {
            const query = params.toString();
            history.replaceState(history.state, '', location.pathname + (query ? '?' + query : '') + location.hash);
          }
        }
      }
    } catch {}
    try {
      if (typeof sessionStorage !== 'undefined' && sessionStorage.getItem('gn_local_fresh')) {
        fresh = true;
        sessionStorage.removeItem('gn_local_fresh');
      }
    } catch {}
    return fresh;
  }

  // A small personal waiting room, separate from the table's actual lobby.
  // Only the server acknowledges entry; it also restores this preference to
  // the same resumed seat and clears it when the host actually starts a round.
  function bindResultRoom(socket, standalone = false) {
    let modal, id, seat, host = false;
    const send = (type, data) => {
      if (socket.readyState !== WebSocket.OPEN) return notice('正在重连，请稍后再试');
      socket.send(JSON.stringify({ type, data }));
    };
    function close() { if (modal) { modal.remove(); modal = null; } }
    function open() {
      if (!modal) {
        modal = document.createElement('dialog');
        modal.className = 'party-dialog party-result-room';
        modal.setAttribute('aria-label', '个人等待房');
        modal.innerHTML = '<h2></h2><p>你已返回房间，其他玩家仍可查看本局结算。</p><div class="party-result-actions"><button data-view>查看本局结算</button><button data-next>再来一局</button><button data-regroup>全员返回等待房</button></div>';
        modal.querySelector('h2').textContent = '房间 ' + id;
        modal.querySelector('[data-view]').onclick = () => send('view_result');
        modal.querySelector('[data-next]').onclick = () => send('game_restart');
        modal.querySelector('[data-regroup]').onclick = () => send('return_to_room', { regroup: true });
        modal.oncancel = e => { e.preventDefault(); send('view_result'); };
        document.body.append(modal);
        modal.showModal();
      }
      modal.querySelector('[data-next]').hidden = !host || standalone;
      modal.querySelector('[data-regroup]').hidden = !host;
    }
    socket.addEventListener('message', event => {
      const m = JSON.parse(event.data);
      if (m.roomId) id = m.roomId;
      if (Number.isInteger(m.playerIndex)) seat = m.playerIndex;
      if (m.players) host = m.players.some(p => !p.isBot && p.index === seat && p.isHost);
      if (m.type === 'host_changed') host = m.hostIndex === seat;
      if (m.type === 'result_room') return m.open ? open() : close();
      if (m.personalResultRoom) return open();
      if (['game_started', 'game_state', 'room_joined', 'game_switched', 'kicked', 'seat_replaced'].includes(m.type) ||
          (m.type === 'room_update' && m.phase !== 'playing')) return close();
      if (modal && (m.players || m.type === 'host_changed')) open();
    });
    socket.addEventListener('close', close);
  }

  let boardBound = false;
  function bindBoard(socket, game, room, opts = {}) {
    const link = document.querySelector('nav a');
    link.textContent = '离开房间';
    link.onclick = event => {
      event.preventDefault();
      const warning = opts.leaveWarning?.();
      dialog('离开房间', warning ? warning + ' ' + leaveHint : leaveHint, () => {
        if (socket.readyState !== WebSocket.OPEN) return notice('正在重连，请稍后再试');
        socket.send(JSON.stringify({ type: 'leave_room', data: { release: true } }));
        socket.onclose = null;
        try { sessionStorage.removeItem(game + '-' + room); } catch {}
        socket.close();
        const mode = typeof PartyMode !== 'undefined' ? PartyMode.readMode() : null;
        location.replace(mode ? '/?mode=' + encodeURIComponent(mode) : '/');
      }, true);
    };
    const isReconnect = !!(opts && opts.reconnecting) || boardBound;
    boardBound = true;
    if (!isReconnect) enterRoom();
    socket.addEventListener('message', event => {
      const msg = JSON.parse(event.data);
      if (msg.type === 'game_switched') {
        end();
        handleGameSwitched(socket, msg);
        return;
      }
      if (['room_joined', 'game_started', 'game_state', 'error', 'kicked', 'seat_replaced'].includes(msg.type)) end();
      if (msg.type === 'error') notice(msg.message);
    });
    socket.addEventListener('close', () => { if (!entry) end(); });
  }

  window.addEventListener('pageshow', event => { if (event.persisted) end(); });
  return {
    redirecting, enterRoom, get entering() { return !!entry; },
    consumeFreshLocal, guardLocalLobbyExit,
    begin, end, notice, dialog, avatar, avatarLabel, range, countOptions, seatLabel, leaveHint,
    bindResultRoom, SWITCH_GAMES, openSwitchGame, handleGameSwitched, syncBoardSwitch, bindBoard
  };
})();
