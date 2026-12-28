(() => {
  const board = document.getElementById('board');
  const status = document.getElementById('status');
  const freeze = document.getElementById('freeze');
  const leave = document.getElementById('leave');
  const phases = { apply: '申请', authorize: '授权', execute: '执行', report: '回报' };
  const results = { grant: '已授权', deny: '已拒绝，无需执行', skipped: '已跳过，无需执行', executed: '已执行，等待回报' };
  const levels = ['轻松', '交流', '深谈'];
  let room = new URLSearchParams(location.search).get('room');
  let activeMode = typeof PartyMode !== 'undefined' ? PartyMode.readMode() : 'swap';
  let socket;
  let seat;
  let roster = [];
  let options = {};
  let view;
  let receivedAt;
  let concealed = false;
  let freezeRevision = null;

  function seatLabel(index) {
    return PartyUI.seatLabel(index, options.shared ? [] : roster);
  }

  function send(type, data = {}) {
    if (socket.readyState === WebSocket.OPEN) socket.send(JSON.stringify({ type, data }));
  }

  function button(action, label, disabled = false, secondary = false) {
    return `<button data-action="${action}" class="${secondary ? 'secondary' : ''}" ${disabled ? 'disabled' : ''}>${label}</button>`;
  }

  function select(key, title, values, selected) {
    return `<label>${title}<select id="${key}">${values.map(([value, label]) =>
      `<option value="${value}" ${value === selected ? 'selected' : ''}>${label}</option>`).join('')}</select></label>`;
  }

  function lobby(me) {
    if (!window.partyLimits?.permission) return '<section>人数信息加载失败，请刷新页面重试。</section>';
    const count = options.shared ? select('count', '人数', PartyUI.countOptions('permission'), options.count) : '';
    const seats = options.shared ? '' : roster.map(p => {
      const role = p.isHost ? '房主' : p.ready ? '已准备' : '待准备';
      const remove = me.isHost && !p.connected ? button('remove-' + p.index, '移除离线座位', false, true) : '';
      return `<p>${seatLabel(p.index)} · ${role}${p === me ? '（我）' : ''}${p.connected ? '' : ' · 离线'} ${remove}</p>`;
    }).join('');
    const level = options.level ?? 1;
    const ready = options.shared || (roster.length >= window.partyLimits.permission.minPlayers && roster.every(p => p.connected && (p.isHost || p.ready)));
    const controls = me.isHost
      ? count + select('level', '最高等级', levels.map((name, i) => [i + 1, name]), level) + button('start', '开始游戏', !ready)
      : `<p>最高等级 · ${levels[level - 1]}</p>` + button('ready', me.ready ? '取消准备' : '准备');
    return `<section><h1>${options.shared ? '同屏轮玩' : '房间 ' + room} · ${PartyUI.range('permission')}</h1>
      <p>${options.shared ? '交接时请把设备传给指定玩家。' : '邀请朋友在大厅输入六位房号加入。'}</p>
      <p>仅限 18 岁以上自愿参与。</p>
      <details data-rules><summary>玩法与计分</summary><p>共 10 回合，轮流申请，由下一席授权。申请者执行并回报后得 1 分。拒绝、跳过和中止均不扣分。</p></details>
      ${seats}${controls}</section>`;
  }

  function actions() {
    if (!view.shared && seat !== view.currentPlayer) return `<p>等待 ${seatLabel(view.currentPlayer)}操作</p>`;
    if (view.handoff || concealed) {
      return `<h2>${view.shared ? '请交给 ' : '请由 '}${seatLabel(view.currentPlayer)}本人操作</h2>
        ${button(view.handoff ? 'accept' : 'show', '确认查看')}`;
    }
    const skip = button('skip', '跳过', false, true);
    switch (view.phase) {
      case 'apply': return button('apply', '提交申请') + skip;
      case 'authorize': return view.result ? button('ack', '确认免授权')
        : button('grant', '允许') + button('deny', '拒绝', false, true) + skip;
      case 'execute': return view.result === 'grant' ? button('execute', '已执行') + skip : button('ack', '确认免执行');
      case 'report': return view.result === 'executed' ? button('report', '回报完成 · 得 1 分') + skip : button('report', '回报未执行');
    }
  }

  function play(me) {
    const scores = view.players.map((player, index) =>
      `<article class="${index === view.currentPlayer ? 'active' : ''}">${seatLabel(index)}${!view.shared && index === seat ? '（我）' : ''} · ${player.score} 分</article>`
    ).join('');
    if (view.phase === 'finished') {
      const winners = view.winners.map(seatLabel).join('、');
      return `<section><h1>${view.notice}</h1>${winners ? '<p>最高分 · ' + winners + '</p>' : ''}
        ${me.isHost ? button('restart', '返回房间') : '等待房主返回房间'}</section><div class="seats">${scores}</div>`;
    }
    const frozen = view.frozenBy !== null;
    const header = `<h1>第 ${view.round} / 10 回合 · ${phases[view.phase]}</h1>
      <p>申请者 ${seatLabel(view.applicant)} · 授权者 ${seatLabel(view.authorizer)} · <span id="clock"></span></p>`;
    if (frozen || freezeRevision !== null) {
      const controls = frozen && (view.shared || view.frozenBy === seat)
        ? button('resume', '确认安全，继续') + button('end', '安全结束', false, true)
        : frozen ? '等待暂停发起者选择继续或结束' : '正在暂停…';
      return `<section>${header}<h2>${frozen ? '已暂停' : '正在暂停'} · 指令已遮蔽</h2><div class="row">${controls}</div></section>`;
    }
    const card = view.card && !concealed ? `<blockquote>${levels[view.card.level - 1]} · ${view.card.text}</blockquote>` : '';
    return `<section>${header}${view.result ? '<p>' + results[view.result] + '</p>' : ''}${card}
      <div class="row">${actions()}</div></section><div class="seats">${scores}</div>`;
  }

  function tick() {
    const clock = document.getElementById('clock');
    if (!clock) return;
    if (freezeRevision !== null) return;
    const delta = view.frozenBy === null ? performance.now() - receivedAt : 0;
    clock.textContent = Math.floor((view.elapsed + delta) / 1000) + ' 秒';
  }
  setInterval(tick, 500);

  function render() {
    const me = roster.find(p => p.index === seat);
    if (!me) return;
    const active = !!phases[view?.phase];
    freeze.hidden = !active;
    freeze.disabled = freezeRevision !== null || (active && view.frozenBy !== null);
    board.innerHTML = view && view.phase !== 'lobby' ? play(me) : lobby(me);
    tick();
  }

  function requestFreeze() {
    freezeRevision = view.revision;
    render();
    send('game_move', { action: 'freeze', revision: freezeRevision });
  }
  freeze.onclick = requestFreeze;
  board.onchange = ({ target }) => send('set_option', { key: target.id, value: Number(target.value) });
  board.onclick = ({ target }) => {
    const action = target.dataset.action;
    if (!action) return;
    if (action === 'show') {
      concealed = false;
      return render();
    }
    if (action.startsWith('remove-')) return send('kick_player', { playerIndex: Number(action.slice(7)) });
    if (action === 'start') {
      if (PartyUI.begin('正在开局')) send('start_game');
      return;
    }
    if (action === 'ready') return send('player_ready');
    if (action === 'restart') return send('return_to_room');
    if (view.shared && view.card) board.querySelector('blockquote')?.remove();
    send('game_move', { action, revision: view.revision });
  };

  function hideCard() {
    if (!view?.card || concealed) return;
    concealed = true;
    render();
  }
  window.addEventListener('blur', hideCard);
  window.addEventListener('pagehide', hideCard);
  document.addEventListener('visibilitychange', hideCard);

  function clearBoard(message) {
    board.replaceChildren();
    view = null;
    freeze.hidden = true;
    PartyUI.end();
    status.textContent = message;
    PartyUI.notice(message);
  }

  leave.onclick = event => {
    if (!socket || socket.readyState !== WebSocket.OPEN) return;
    event.preventDefault();
    PartyUI.dialog('离开房间', PartyUI.leaveHint, () => {
      if (socket.readyState !== WebSocket.OPEN) return PartyUI.notice('正在重连，请稍后再试');
      socket.onclose = null;
      send('leave_room');
      try { sessionStorage.removeItem('permission-' + room); } catch {}
      socket.close();
      location.replace(typeof PartyMode !== 'undefined' ? PartyMode.withMode('/', activeMode) : '/');
    });
  };

  function connect() {
    if (PartyUI.redirecting) return;
    let token;
    try { token = sessionStorage.getItem('permission-' + room); } catch {}
    if (room !== null && (!/^\d{6}$/.test(room) || !token)) return clearBoard('无法恢复座位，请检查会话存储。');
    let joined = false;
    PartyUI.begin('正在连接房间');
    socket = new WebSocket((location.protocol === 'https:' ? 'wss://' : 'ws://') + location.host);
    socket.onopen = () => room === null
      ? send('create_room', { game: 'permission', shared: true, mode: activeMode, lang: 'zh' })
      : send('join_room', { game: 'permission', roomId: room, resumeToken: token });
    socket.onmessage = event => {
      const msg = JSON.parse(event.data);
      if (['room_created', 'room_joined', 'game_started', 'game_state', 'error'].includes(msg.type)) PartyUI.end();
      if (['kicked', 'seat_replaced'].includes(msg.type) || (msg.type === 'error' && !joined)) {
        socket.onclose = null;
        socket.close();
        try { sessionStorage.removeItem('permission-' + room); } catch {}
        return clearBoard(msg.message || '房间或座位已失效，请回大厅重新加入。');
      }
      if (msg.type === 'error') {
        // A concurrent move may have advanced the revision before Freeze arrived.
        if (freezeRevision !== null && view.revision !== freezeRevision && msg.code === 'g_invalid_action') {
          return requestFreeze();
        }
        freezeRevision = null;
        render();
        PartyUI.notice(msg.code === 'g_invalid_action' ? '操作无效，请按当前阶段重试。' : msg.message);
        return;
      }
      if (msg.type === 'room_created') {
        room = msg.roomId;
        if (typeof PartyMode !== 'undefined' && PartyMode.isValid(msg.mode)) activeMode = msg.mode;
        try {
          sessionStorage.setItem('permission-' + room, msg.resumeToken);
          history.replaceState({ board: 'permission-' + room }, '', '?room=' + room + '&mode=' + encodeURIComponent(activeMode));
        } catch {
          socket.onclose = null;
          socket.close();
          return clearBoard('请允许会话存储后重新进入。');
        }
      }
      if (['room_created', 'room_joined'].includes(msg.type)) {
        joined = true;
        seat = msg.playerIndex;
        if (typeof PartyMode !== 'undefined' && PartyMode.isValid(msg.mode)) {
          activeMode = msg.mode;
          PartyMode.syncUrl(activeMode);
        }
        freezeRevision = null;
        status.textContent = '';
      }
      if (msg.type === 'player_index_updated') seat = msg.playerIndex;
      if (msg.players) roster = msg.players;
      if (msg.options) options = msg.options;
      if (msg.type === 'host_changed') roster = roster.map(p => ({ ...p, isHost: p.index === msg.hostIndex }));
      if (msg.type === 'room_update' && msg.phase === 'lobby') view = null;
      if (msg.state) {
        view = msg.state;
        receivedAt = performance.now();
        if (view.frozenBy !== null || view.phase === 'finished') freezeRevision = null;
        concealed = !!view.card && (msg.type === 'room_joined' || document.hidden);
        status.textContent = '';
      }
      if (joined && (msg.players || msg.state || msg.options || ['host_changed', 'player_index_updated'].includes(msg.type))) render();
    };
    socket.onclose = () => {
      if (!PartyUI.entering) clearBoard('连接中断，正在重连…');
      setTimeout(connect, 1200);
    };
  }
  connect();
})();
