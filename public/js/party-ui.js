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
        '#joinBtn:enabled, #resumeBtn:enabled, #quickCreate:enabled, button[data-game]:enabled, .lan-room-card:enabled'
      ));
      for (const button of disabled) button.disabled = true;
    }
    entryTimer = setTimeout(() => location.replace('/?entryTimeout=1'), 15000);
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

  function dialog(title, content, confirm) {
    const modal = document.createElement('dialog');
    const leaving = content === leaveHint;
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
    return limits ? limits.minPlayers + '–' + limits.maxPlayers + ' 人' : '';
  }

  function countOptions(game) {
    const { minPlayers, maxPlayers } = window.partyLimits[game];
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

  function bindBoard(socket, game, room) {
    const link = document.querySelector('nav a');
    link.textContent = '离开房间';
    link.onclick = event => {
      event.preventDefault();
      dialog('离开房间', leaveHint, () => {
        if (socket.readyState !== WebSocket.OPEN) return notice('正在重连，请稍后再试');
        socket.send(JSON.stringify({ type: 'leave_room', data: { release: true } }));
        socket.onclose = null;
        try { sessionStorage.removeItem(game + '-' + room); } catch {}
        socket.close();
        const mode = typeof PartyMode !== 'undefined' ? PartyMode.readMode() : null;
        location.replace(mode ? '/?mode=' + encodeURIComponent(mode) : '/');
      });
    };
    enterRoom();
    socket.addEventListener('message', event => {
      const msg = JSON.parse(event.data);
      if (['room_joined', 'game_started', 'game_state', 'error', 'kicked', 'seat_replaced'].includes(msg.type)) end();
      if (msg.type === 'error') notice(msg.message);
    });
    socket.addEventListener('close', () => { if (!entry) end(); });
  }

  window.addEventListener('pageshow', event => { if (event.persisted) end(); });
  return {
    redirecting, enterRoom, get entering() { return !!entry; },
    begin, end, notice, dialog, avatar, avatarLabel, range, countOptions, seatLabel, leaveHint, bindBoard
  };
})();
