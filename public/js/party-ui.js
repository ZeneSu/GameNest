const PartyUI = (() => {
  let busy, delay, timeout, banner, dismiss;
  function message(text) {
    const node = document.createElement('div');
    node.className = 'party-message';
    node.textContent = text;
    const bar = document.querySelector('.lb-top, .game-topbar, body > nav');
    node.style.top = Math.max(8, (bar?.getBoundingClientRect().bottom || 0) + 8) + 'px';
    (document.querySelector('dialog[open]') || document.body).append(node);
    return node;
  }

  function notice(text) {
    clearTimeout(dismiss);
    banner?.remove();
    banner = message(text);
    banner.setAttribute('role', 'alert');
    const close = document.createElement('button');
    close.textContent = '关闭';
    close.onclick = () => banner.remove();
    banner.append(close);
    dismiss = setTimeout(() => banner.remove(), 4000);
  }

  function begin(text) {
    if (delay) return false;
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
    clearTimeout(delay);
    clearTimeout(timeout);
    delay = null;
    busy?.remove();
  }

  function dialog(title, content, confirm) {
    const modal = document.createElement('dialog');
    modal.className = 'party-dialog';
    modal.setAttribute('aria-label', title);
    modal.innerHTML = '<h2></h2><div class="party-body"></div><form method="dialog"><button value="cancel"></button></form>';
    modal.querySelector('h2').textContent = title;
    modal.querySelector('.party-body').append(content);
    modal.querySelector('button[value="cancel"]').textContent = confirm ? '取消' : '关闭';
    if (confirm) {
      const button = document.createElement('button');
      button.textContent = '确认';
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

  function seatLabel(index, roster) {
    const number = index + 1;
    return avatar(index, String(number), roster) + ' ' + number + ' 号';
  }

  function avatar(index, name, players = window._players) {
    const player = players?.find(p => p.index === index);
    return AvatarUI.html(player?.avatar, '', player || { index, name: name || String(index + 1) });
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
        location.replace('/');
      });
    };
    begin('正在进入房间');
    socket.addEventListener('message', event => {
      const msg = JSON.parse(event.data);
      if (['room_joined', 'game_started', 'game_state', 'error', 'kicked'].includes(msg.type)) end();
      if (msg.type === 'error') notice(msg.message);
    });
    socket.addEventListener('close', end);
  }

  window.addEventListener('pageshow', event => { if (event.persisted) end(); });
  return { begin, end, notice, dialog, avatar, range, countOptions, seatLabel, leaveHint, bindBoard };
})();
