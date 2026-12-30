(() => {
  const board = document.getElementById('board');
  const status = document.getElementById('status');
  const freeze = document.getElementById('freeze');
  const leave = document.getElementById('leave');
  const levels = ['L1 微醺试探', 'L2 边界暗涌', 'L3 心理博弈'];
  const guide = `<details data-rules><summary>玩法与计分</summary>
    <p>每轮随机指定一名伪装者。守约者改写原句并保留原意，伪装者按提示悄悄改动约定。</p>
    <p>供词打乱后匿名公开。请选择你怀疑的一条供词。仅两人提交时，会混入一条系统供词。</p>
    <p>准确指认得 2 分。有人投票且无人识破时，伪装者得 2 分。跳过得 0 分。</p></details>`;
  const escape = value => value.replace(/[&<>"']/g, char => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
  })[char]);
  let room = new URLSearchParams(location.search).get('room');
  const localEntry = room === null;
  let localBoard;
  let activeMode = typeof PartyMode !== 'undefined' ? PartyMode.readMode() : 'swap';
  let socket;
  let seat;
  let roster = [];
  let options = {};
  let view;
  let concealed = false;
  let draftText = '';
  let freezeRevision = null;

  function seatLabel(index, showName = false) {
    return PartyUI.seatLabel(index, options.shared ? [] : roster, showName);
  }

  function send(type, data = {}) {
    if (localEntry) return localBoard?.send(type, data);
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
    if (!window.partyLimits?.redline) return '<section>人数信息加载失败，请刷新页面重试。</section>';
    const count = options.shared ? select('count', '人数', PartyUI.countOptions('redline'), options.count) : '';
    const seats = options.shared ? '' : roster.map(p => {
      const role = p.isHost ? '房主' : p.ready ? '已准备' : '待准备';
      const remove = me.isHost && !p.connected ? button('remove-' + p.index, '移除离线座位', false, true) : '';
      return `<p>${seatLabel(p.index)} · ${role}${p === me ? '（我）' : ''}${p.connected ? '' : ' · 离线'} ${remove}</p>`;
    }).join('');
    const level = options.level ?? 1;
    const ready = options.shared || (roster.length >= window.partyLimits.redline.minPlayers && roster.every(p => p.connected && (p.isHost || p.ready)));
    const controls = me.isHost
      ? count + select('level', '剧情等级', levels.map((name, i) => [i + 1, name]), level) + button('start', '开始游戏', !ready)
      : `<p>剧情等级 · ${levels[level - 1]}</p>` + button('ready', me.ready ? '取消准备' : '准备');
    return `<section><h1>${options.shared ? '同屏轮玩' : '房间 ' + room} · ${PartyUI.range('redline')}</h1>
      <p>${options.shared ? '交接时请把设备传给指定玩家。' : '邀请朋友在大厅输入六位房号加入。'}</p>
      <p>共 6 回合，角色按人数自动分配。</p>
      <p>${options.shared ? '请选择人数和等级后开局。' : me.isHost ? '请房主选好等级，等全员准备后开局。' : '请确认等级后准备，等待房主开局。'}</p>
      ${seats}<div class="row">${controls}</div>${guide}</section>`;
  }

  function choices(actor) {
    if (view.handoff || concealed) {
      return `<h2>${view.shared ? '请把设备交给' : '请由'} ${seatLabel(actor)}，确认后查看</h2>
        ${button(view.handoff ? 'accept' : 'show', '我是 ' + (actor + 1) + ' 号，确认查看')}`;
    }
    const waiting = '<p>已完成操作，请等待其他玩家。</p>';
    if (view.players[actor].submitted && view.phase !== 'vote') return waiting;
    const skip = button('skip', '跳过本回合', false, true);
    if (view.phase === 'draft' && view.mine) {
      const { roleSecret, text, hint } = view.mine;
      const instruction = roleSecret === '伪装者' ? '按越界提示改动原意，让供词听起来自然。' : '换一种说法，保留原句中的约定。';
      return `<p>你的身份 · ${roleSecret}。 ${instruction}</p>
        <blockquote>${text}</blockquote><p>越界提示 · ${hint}</p>
        <label for="draft">你的供词（1–100 字）</label>
        <textarea id="draft" rows="3" maxlength="100" placeholder="只写虚构内容，避免真实姓名或隐私">${escape(draftText)}</textarea>
        <div class="row">${button('submit', '匿名提交', !draftText.trim())}${skip}</div>`;
    }
    const statements = view.statements.map((text, i) =>
      `<article><h2>供词 ${i + 1}</h2><blockquote>${escape(text)}</blockquote>
        ${!view.mine ? '' : i === view.mine.ownIndex ? '<p>你的供词</p>' : button('vote-' + i, '指认供词 ' + (i + 1))}</article>`);
    return `${view.mine ? '<p>哪一条供词悄悄改了约定？</p>' : waiting}
      ${statements.join('')}${view.mine ? '<div class="row">' + skip + '</div>' : ''}`;
  }

  function play(me) {
    if (view.phase === 'frozen' || freezeRevision !== null) {
      const controls = view.phase !== 'frozen' ? '正在暂停…' : view.shared || view.frozenBy === seat
        ? button('resume', '确认后继续') + button('end', '安全结束', false, true)
        : '等待暂停发起者选择继续或结束';
      return `<section><h1>已暂停 · 私密内容已遮蔽</h1><div class="row">${controls}</div></section>`;
    }
    const actor = view.shared ? view.currentPlayer : seat;
    const title = { draft: '改写供词', vote: '指认伪装者',
      settle: '回合结算', ended: '终局成绩' }[view.phase];
    const scores = view.players.map(p => {
      const role = p.role ? ' · ' + p.role : '';
      const points = view.phase === 'settle' ? ' · 本轮 +' + p.points : '';
      const winner = view.phase === 'ended' && view.winners.includes(p.seat) ? ' · 第一名' : '';
      return `<article>${seatLabel(p.seat)}${role}<br>${p.score} 分${points}${winner}</article>`;
    });
    let content;
    if (view.phase === 'ended') {
      content = `<p>${view.notice}</p>${me.isHost ? button('restart', '返回房间') : '等待房主返回房间'}`;
    } else if (view.phase === 'settle') {
      content = `<p>${view.notice}</p>${actor === view.currentPlayer
        ? button('next', view.round === view.totalRounds ? '查看终局成绩' : '下一回合') : '等待 1 号翻页'}`;
    } else {
      content = choices(actor);
    }
    return `<section><h1>${view.round && view.phase !== 'ended' ? view.round + ' / ' + view.totalRounds + ' · ' : ''}${title}</h1>
      ${content}${guide}</section><div class="seats">${scores.join('')}</div>`;
  }

  function render() {
    const me = roster.find(p => p.index === seat);
    if (!me) return;
    const active = view && !['lobby', 'ended'].includes(view.phase);
    freeze.hidden = !active;
    freeze.disabled = freezeRevision !== null || (active && view.frozenBy !== null);
    board.innerHTML = view && view.phase !== 'lobby' ? play(me) : lobby(me);
  }

  function requestFreeze() {
    freezeRevision = view.revision;
    render();
    send('game_move', { action: 'freeze', revision: freezeRevision });
  }
  freeze.onclick = requestFreeze;
  board.onchange = ({ target }) => {
    if (['count', 'level'].includes(target.id)) send('set_option', { key: target.id, value: Number(target.value) });
  };
  board.oninput = ({ target }) => {
    if (target.id !== 'draft') return;
    draftText = target.value;
    board.querySelector('[data-action="submit"]').disabled = !draftText.trim();
  };
  board.onclick = ({ target }) => {
    const action = target.dataset.action;
    if (!action) return;
    if (action === 'show') {
      concealed = false;
      return render();
    }
    if (action.startsWith('remove-')) return send('kick_player', { playerIndex: Number(action.slice(7)) });
    if (action === 'start') {
      if (PartyUI.begin('正在开局')) {
        if (options.shared && activeMode === 'couple' && options.count !== 2) send('set_option', { key: 'count', value: 2 });
        send('start_game');
      }
      return;
    }
    if (action === 'ready') return send('player_ready');
    if (action === 'restart') return send('return_to_room');
    const move = { action, revision: view.revision };
    if (action === 'submit') move.draft = draftText;
    if (action.startsWith('vote-')) {
      move.action = 'vote';
      move.voteTarget = Number(action.slice(5));
    }
    if (view.shared && action !== 'accept') {
      concealed = !!view.mine;
      if (['submit', 'skip'].includes(action)) draftText = '';
      board.textContent = '内容已遮蔽，正在交接…';
    }
    send('game_move', move);
  };

  function hideCard() {
    if (!view?.mine || concealed) return;
    concealed = true;
    render();
  }
  window.addEventListener('blur', hideCard);
  window.addEventListener('pagehide', hideCard);
  document.addEventListener('visibilitychange', hideCard);

  function clearBoard(message, preserveDraft = false) {
    board.replaceChildren();
    view = null;
    if (!preserveDraft) draftText = '';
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
      try { sessionStorage.removeItem('redline-' + room); } catch {}
      socket.close();
      location.replace(typeof PartyMode !== 'undefined' ? PartyMode.withMode('/', activeMode) : '/');
    });
  };

  let retryTimer = null;
  let lastDraftRound = null;
  let hasJoinedOnce = false;
  function connect() {
    if (localEntry || PartyUI.redirecting) return;
    if (retryTimer && typeof clearTimeout === 'function') clearTimeout(retryTimer);
    retryTimer = null;
    if (socket && (socket.readyState === WebSocket.CONNECTING || socket.readyState === WebSocket.OPEN)) return;
    let token;
    try { token = sessionStorage.getItem('redline-' + room); } catch {}
    if (room !== null && (!/^\d{6}$/.test(room) || !token)) return clearBoard('无法恢复座位，请检查会话存储。');
    let joined = false;
    if (!hasJoinedOnce) PartyUI.begin('正在连接房间');
    socket = new WebSocket((location.protocol === 'https:' ? 'wss://' : 'ws://') + location.host);
    socket.onopen = () => room === null
      ? send('create_room', { game: 'redline', shared: true, mode: activeMode, lang: 'zh' })
      : send('join_room', { game: 'redline', roomId: room, resumeToken: token });
    socket.onmessage = event => {
      const msg = JSON.parse(event.data);
      if (msg.type === 'game_switched') {
        PartyUI.end();
        PartyUI.handleGameSwitched?.(socket, msg);
        return;
      }
      if (['room_created', 'room_joined', 'game_started', 'game_state', 'error'].includes(msg.type)) PartyUI.end();
      if (['kicked', 'seat_replaced'].includes(msg.type) || (msg.type === 'error' && !joined)) {
        socket.onclose = null;
        socket.close();
        try { sessionStorage.removeItem('redline-' + room); } catch {}
        return clearBoard(msg.message || '房间或座位已失效，请回大厅重新加入。');
      }
      if (msg.type === 'error') {
        // A concurrent move may have advanced the revision before Freeze arrived.
        if (freezeRevision !== null && view && !['ended', 'frozen'].includes(view.phase) && view.revision !== freezeRevision && msg.code === 'g_invalid_action') {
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
          sessionStorage.setItem('redline-' + room, msg.resumeToken);
          history.replaceState({ board: 'redline-' + room }, '', '?room=' + room + '&mode=' + encodeURIComponent(activeMode));
        } catch {
          socket.onclose = null;
          socket.close();
          return clearBoard('请允许会话存储后重新进入。');
        }
      }
      if (['room_created', 'room_joined'].includes(msg.type)) {
        joined = true;
        hasJoinedOnce = true;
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
        if (document.activeElement?.id === 'draft' && view?.revision === msg.state.revision &&
            msg.state.mine && !msg.state.handoff && freezeRevision === null) return;
        const prevRound = view?.round ?? lastDraftRound;
        const sameDraftRound = prevRound === msg.state.round &&
          (!view || ['draft', 'frozen'].includes(view.phase)) && ['draft', 'frozen'].includes(msg.state.phase);
        if (!sameDraftRound || (msg.state.phase === 'draft' && !msg.state.handoff && !msg.state.mine)) draftText = '';
        if (['draft', 'frozen'].includes(msg.state.phase)) lastDraftRound = msg.state.round;
        else lastDraftRound = null;
        view = msg.state;
        if (view.frozenBy !== null || view.phase === 'ended') freezeRevision = null;
        concealed = !!view.mine && (concealed || msg.type === 'room_joined' || document.hidden);
        status.textContent = '';
      }
      if (joined && (msg.players || msg.state || msg.options || ['host_changed', 'player_index_updated'].includes(msg.type))) {
        PartyUI.syncBoardSwitch?.({
          socket,
          game: 'redline',
          mode: activeMode,
          playerCount: roster.length || 2,
          isHost: !!roster.find(p => p.index === seat)?.isHost,
          visible: !options.shared && view?.phase !== 'frozen',
        });
        render();
      }
    };
    socket.onclose = () => {
      clearBoard('连接中断，正在重连…', true);
      retryTimer = setTimeout(connect, 1200);
    };
  }
  window.addEventListener('online', connect);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) connect(); });
  if (localEntry) {
    leave.href = PartyMode.withMode('/', activeMode);
    try {
      localBoard = GNLocalBoard.open('redline', activeMode, next => {
        seat = next.seat;
        roster = next.players;
        options = next.options;
        view = next.state;
        freezeRevision = null;
        concealed = !!view?.mine && (next.restored || document.hidden);
        status.textContent = '';
        PartyUI.end();
        render();
        if (next.error) PartyUI.notice('操作无效，请按当前阶段重试。');
      });
      localBoard.start();
    } catch {
      PartyUI.end();
      status.textContent = '游戏加载失败，请刷新页面重试。';
    }
  } else connect();
})();
