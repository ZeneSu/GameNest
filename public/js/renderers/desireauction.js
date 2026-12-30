(() => {
  const root = document.getElementById('board');
  const status = document.getElementById('status');
  const freeze = document.getElementById('freeze');
  const room = new URLSearchParams(location.search).get('room');
  let activeMode = typeof PartyMode !== 'undefined' ? PartyMode.readMode() : 'swap';
  let local = room ? null : DesireAuction.createState();
  const levels = ['轻', '中', '重'];
  let seat = 0;
  let roster = [];
  let view = DesireAuction.createState();
  let socket;
  let rounds = 10;
  let lobbyCount = 2;
  let lobbyLevel = 3;
  let disabledTags = new Set();
  let concealed = false;
  let offlineSeat = null;
  let consentDraft = new Set();
  let consentLevel = 1;
  let customBidDraft = '';
  let customBidKey = '';
  let retryTimer = null;
  let hasJoinedOnce = false;
  let notifiedDepartureRevision = null;

  const localSaveKey = () => 'desireauction.local.' + activeMode + '.v1';
  const escape = value => String(value ?? '').replace(/[&<>"']/g, char =>
    ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char]);

  function saveLocal() {
    if (!local || local.phase === 'lobby') return;
    try {
      const draftKey = local.phase === 'bidding' ? `${local.round}:${local.price}:${local.currentPlayer}` : '';
      const draft = draftKey && customBidKey === draftKey && /^\d{0,3}$/.test(customBidDraft) ? customBidDraft : '';
      sessionStorage.setItem(localSaveKey(), JSON.stringify({
        version: 1, snapshot: DesireAuction.exportLocal(local), customBidDraft: draft, customBidKey: draftKey,
        pause: local.frozenBy !== null ? { frozen: true, condition: 'explicit_resume' } : null
      }));
    } catch {} // unavailable storage must not prevent ordinary play
  }

  function restoreLocal() {
    const fresh = PartyUI.consumeFreshLocal?.();
    try {
      if (fresh) sessionStorage.removeItem(localSaveKey());
      const saved = fresh ? null : JSON.parse(sessionStorage.getItem(localSaveKey()) || 'null');
      const restored = saved?.version === 1 && DesireAuction.restoreLocal(saved.snapshot, activeMode);
      if (restored && (saved.pause?.frozen === true) === (restored.frozenBy !== null)) {
        local = restored;
        rounds = restored.rounds;
        lobbyCount = restored.players.length;
        lobbyLevel = restored._options.level;
        disabledTags = new Set(restored._options.disabled);
        const key = `${restored.round}:${restored.price}:${restored.currentPlayer}`;
        if (restored.phase === 'bidding' && key === saved.customBidKey &&
            typeof saved.customBidDraft === 'string' && /^\d{0,3}$/.test(saved.customBidDraft)) {
          customBidKey = key;
          customBidDraft = saved.customBidDraft;
        }
        // A restored auction lot is still private. The buyer must deliberately
        // open the existing card again before carrying out its task.
        concealed = true;
        return updateLocal();
      }
      sessionStorage.removeItem(localSaveKey());
    } catch {}
    render();
  }

  function resetLocal() {
    try { sessionStorage.removeItem(localSaveKey()); } catch {}
    const tracker = typeof PartyDeck !== 'undefined' && PartyDeck.isBound(local) ? PartyDeck.getTracker(local) : null;
    local = DesireAuction.createState();
    if (tracker) PartyDeck.bindState(local, tracker);
    view = DesireAuction.createState();
    seat = 0;
    concealed = true;
    customBidDraft = '';
    customBidKey = '';
    render();
  }

  function leaveLocal() {
    // Conceal a private task while the confirmation is on screen; the
    // current auction and its persisted state remain unchanged on cancel.
    conceal();
    PartyUI.dialog('返回大厅', '本局尚未结束。返回大厅会保留本局，再次选择同屏轮玩即可继续。确定离开吗？', () => {
      saveLocal();
      location.href = typeof PartyMode !== 'undefined' ? PartyMode.withMode('/', activeMode) : '/';
    });
  }

  function select(id, label, values, selected) {
    return `<label>${label}<select id="${id}">${values.map(([value, text]) =>
      `<option value="${value}" ${value === selected ? 'selected' : ''}>${text}</option>`
    ).join('')}</select></label>`;
  }

  function button(action, label, disabled = false, secondary = false) {
    return `<button data-action="${action}" class="${secondary ? 'secondary' : ''}" ${disabled ? 'disabled' : ''}>${label}</button>`;
  }

  function isHost() {
    return !!local || !!roster.find(p => p.index === seat)?.isHost;
  }

  function tagCheck(tag) {
    return `<label><input type="checkbox" id="tag-${tag}" ${disabledTags.has(tag) ? 'checked' : ''}>${tag}</label>`;
  }

  function lobby() {
    const roundsSelect = select('rounds', '轮数', [5, 10, 15].map(n => [n, n]), rounds);
    const levelSelect = select('level', '尺度上限', levels.map((name, i) => [i + 1, name]), lobbyLevel);
    const tagsField = `<fieldset><legend>禁用标签（可选）</legend>${DesireAuction.tags.map(tagCheck).join('')}</fieldset>`;
    if (local) return `<section><h1>同屏传机</h1><p>每人 100 欲望币，轮流竞拍私密任务。</p>
      ${select('count', '人数', (activeMode === 'couple' ? [2] : [2, 3, 4]).map(n => [n, n]), lobbyCount)}${roundsSelect}${levelSelect}${tagsField}${button('setup', '开始拍卖')}</section>`;
    const me = roster.find(p => p.index === seat);
    const list = roster.map(p => {
      const label = p.isHost ? '房主' : p.ready ? '已准备' : '待准备';
      const remove = isHost() && !p.connected && p !== me
        ? `<button class="secondary" data-action="remove" data-seat="${p.index}">移除离线座位</button>` : '';
      return `<p>${PartyUI.avatar(p.index, p.name, roster)} ${p.index + 1} 号 · ${label}${p === me ? ' · 我' : ''}${p.connected ? '' : ' · 离线'} ${remove}</p>`;
    }).join('');
    const canStart = roster.length >= 2 && roster.length <= 4 && roster.every(p => p.connected && (p.ready || p.isHost));
    const controls = isHost() ? roundsSelect + levelSelect + tagsField + button('start', '开始拍卖', !canStart)
      : `<p>本局 ${rounds} 轮 · 尺度上限 ${levels[lobbyLevel - 1]}${disabledTags.size ? ' · 禁用 ' + [...disabledTags].join('、') : ''}</p>` + button('ready', me?.ready ? '取消准备' : '准备', !me);
    return `<section><h1>房间 ${room} · ${PartyUI.range('desireauction')}</h1><p>在大厅输入房号加入</p>${list}${controls}</section>`;
  }

  function bidding() {
    const leader = view.players[view.leader];
    const min = view.price + 10;
    const coins = view.players[seat]?.coins ?? 0;
    const nextBidKey = `${view.round}:${view.price}:${view.currentPlayer}`;
    if (customBidKey !== nextBidKey) {
      customBidKey = nextBidKey;
      customBidDraft = '';
    }
    const controls = seat === view.currentPlayer ? `<div class="row">
      ${[10, 20, 50].map(delta => button('bid-' + delta, '加 ' + delta, view.price + delta > coins)).join('')}
      ${button('pass', '放弃本轮', false, true)}</div>
      <div class="row"><label>自定义总价 <input id="amount" type="number" inputmode="numeric" min="${min}" max="${coins}" step="1" value="${escape(customBidDraft)}"></label>
      ${button('custom', '出价', min > coins)}</div>` : '';
    const role = view.players[view.currentPlayer].role;
    return `<h2>轮到 ${PartyUI.avatarLabel(view.currentPlayer, role, role + ' 出价', roster)}</h2>
      <p>${leader ? leader.role + ' 领先 · ' + view.price + ' 币' : '尚未出价 · 10 币起拍'}</p>${controls}`;
  }

  function settlement() {
    if (view.leader === null) {
      return seat === view.currentPlayer ? button('next', '继续') : '<p>等待进入下一轮</p>';
    }
    const buyer = view.players[view.leader].role;
    const title = `<h2>${buyer}的私密任务</h2>`;
    if (seat !== view.leader) return title + '<p>等待成交者处理任务</p>';
    if (!view.card || concealed) {
      return title + `<p>${local ? '请把设备交给成交者。' : ''}仅由成交者本人打开。</p>
        <div class="row">${button(view.card ? 'unmask' : 'reveal', '查看任务')}${button('skip', '跳过 · 扣至多 10 币', false, true)}</div>`;
    }
    return title + `<p>执行者 · ${view.card.actor}　对象 · ${view.card.target}</p>
      <blockquote>${view.card.text}</blockquote>
      <div class="row">${button('complete', '完成 · 得 1 心动星')}${button('skip', '跳过 · 扣至多 10 币', false, true)}</div>`;
  }

  function play() {
    const finished = view.phase === 'finished';
    const winners = finished ? view.winners.map(i => {
      const role = view.players[i].role;
      return PartyUI.avatarLabel(i, role, role, roster);
    }).join('、') : '';
    const title = finished
      ? view.endReason === 'player_left' ? '本桌拍卖已结束' : winners ? winners + ' 获胜' : '本局结束'
      : `第 ${view.round} / ${view.rounds} 轮`;
    const lot = view.lot ? `<p>拍品 · ${levels[view.lot.level - 1]} · ${view.lot.tags.join('、')}</p>` : '';
    const players = view.players.map((p, i) => `<article class="${!finished && i === view.currentPlayer ? 'active' : ''}">
      <strong>${PartyUI.avatarLabel(i, p.role, p.role, roster)}${room && seat === i ? '（我）' : ''}</strong>
      <div>${p.coins} 币 · ${p.stars} 心动星</div>
      ${view.phase === 'bidding' && p.passed ? '<small>已放弃本轮</small>' : ''}</article>`).join('');
    const notice = view.notice ? `<p${view.endReason === 'player_left' ? ' role="status"' : ''}>${escape(view.notice)}</p>` : '';
    return `<section><h1>${title}</h1>${notice}${lot}
      ${finished ? '' : view.phase === 'bidding' ? bidding() : settlement()}</section>
      <div class="seats">${players}</div>`;
  }

  function render() {
    const frozen = view.frozenBy !== null;
    const canResolve = seat === view.frozenBy || !!local;
    freeze.hidden = ['lobby', 'finished'].includes(view.phase) || !view.players[seat];
    freeze.disabled = frozen && !canResolve;
    freeze.textContent = frozen ? '继续游戏' : '暂停一下';
    const seatDecision = !frozen && offlineSeat !== null && isHost() && view.phase !== 'finished'
      ? `<section><p>${offlineSeat + 1} 号离线</p><div class="row">
        ${button('remove-active', '移除离线座位')}${button('wait', '继续等待', false, true)}</div></section>` : '';
    const again = view.phase === 'finished' && (room || isHost())
      ? `<section>${button('restart', local ? '再玩一局' : '返回房间', false, true)}</section>` : '';
    const content = frozen
      ? `<section><h1>已暂停</h1><p>拍品已隐藏。</p>${canResolve ? button('end', '和平结束', false, true) : ''}</section>`
      : view.phase === 'lobby' ? lobby() : play();
    root.innerHTML = content + seatDecision + again;
  }

  function browserRandomInt(n) {
    const word = new Uint32Array(1);
    const limit = 2 ** 32 - (2 ** 32 % n);
    do { crypto.getRandomValues(word); } while (word[0] >= limit);
    return word[0] % n;
  }

  function updateLocal() {
    seat = local.frozenBy ?? local.currentPlayer;
    view = DesireAuction.playerView(local, seat);
    render();
    saveLocal();
  }

  function send(type, data) {
    if (socket?.readyState === WebSocket.OPEN) socket.send(JSON.stringify({ type, data }));
  }

  function move(action, extra = {}) {
    const data = { action, revision: view.revision, ...extra };
    status.textContent = '';
    if (room) return send('game_move', data);
    if (DesireAuction.handleMove(data, local, seat, browserRandomInt, true)) {
      status.textContent = '当前无法执行此操作。';
      return;
    }
    updateLocal();
  }

  freeze.onclick = () => move(view.frozenBy === null ? 'freeze' : 'resume');
  root.oninput = ({ target }) => {
    if (target.id === 'amount') {
      customBidDraft = target.value;
      saveLocal();
    }
  };
  root.onchange = ({ target }) => {
    if (target.id === 'count' && local) {
      lobbyCount = Number(target.value);
    } else if (target.id === 'rounds') {
      rounds = Number(target.value);
      if (room) send('set_option', { key: 'rounds', value: rounds });
    } else if (target.id === 'level') {
      lobbyLevel = Number(target.value);
      if (room) send('set_option', { key: 'level', value: lobbyLevel });
    } else if (target.type === 'checkbox' && target.id.startsWith('tag-')) {
      const tag = target.id.slice(4);
      if (target.checked) disabledTags.add(tag);
      else disabledTags.delete(tag);
      if (room) send('set_option', { key: 'disabled', value: DesireAuction.tags.filter(t => disabledTags.has(t)) });
    }
  };
  root.onclick = ({ target }) => {
    const { action } = target.dataset;
    if (!action) return;
    if (action === 'setup') {
      local._mode = activeMode;
      local._options = { rounds, level: lobbyLevel, disabled: DesireAuction.tags.filter(t => disabledTags.has(t)), mode: activeMode };
      lobbyCount = Number(document.getElementById('count').value);
      concealed = true;
      DesireAuction.initGame(local, lobbyCount, rounds, activeMode, browserRandomInt);
      return updateLocal();
    }
    if (action === 'restart') {
      if (room) return send('return_to_room', { personal: true });
      return resetLocal();
    }
    if (action === 'remove') return send('kick_player', { playerIndex: Number(target.dataset.seat) });
    if (action === 'remove-active' || action === 'wait') {
      return send('seat_decision', { index: offlineSeat, action: action === 'wait' ? 'wait' : 'remove' });
    }
    if (action === 'ready') return send('player_ready');
    if (room && action === 'start' && !PartyUI.begin('正在开局')) return;
    if (action === 'start') return send('start_game');
    if (action === 'reveal' || action === 'unmask') concealed = false;
    if (action === 'unmask') return render();
    if (action.startsWith('bid-')) return move('bid', { amount: view.price + Number(action.slice(4)) });
    if (action === 'custom') return move('bid', { amount: document.getElementById('amount').valueAsNumber });
    move(action);
  };

  function conceal() {
    if (view.card && !concealed) {
      concealed = true;
      render();
    }
  }
  window.addEventListener('blur', conceal);
  window.addEventListener('pagehide', conceal);
  document.addEventListener('visibilitychange', conceal);

  function scheduleReconnect() {
    if (retryTimer && typeof clearTimeout === 'function') clearTimeout(retryTimer);
    retryTimer = setTimeout(connect, 1200);
  }

  function connect() {
    if (PartyUI.redirecting) return;
    if (retryTimer && typeof clearTimeout === 'function') clearTimeout(retryTimer);
    retryTimer = null;
    if (socket && (socket.readyState === WebSocket.CONNECTING || socket.readyState === WebSocket.OPEN)) return;
    const tokenKey = 'desireauction-' + room;
    let resumeToken;
    try { resumeToken = sessionStorage.getItem(tokenKey); } catch {}
    if (!resumeToken || !/^\d{6}$/.test(room)) {
      status.textContent = '无法恢复座位，请检查会话存储。';
      return;
    }
    let joined = false;
    status.textContent = hasJoinedOnce ? '连接中断，正在重连…' : '正在连接房间…';
    socket = new WebSocket((location.protocol === 'https:' ? 'wss://' : 'ws://') + location.host);
    PartyUI.bindResultRoom?.(socket, true);
    PartyUI.bindBoard(socket, 'desireauction', room, {
      reconnecting: hasJoinedOnce,
      // Evaluate the current phase at click time: a paused or resumed seated
      // player still ends the running table, but a waiting/finished room or
      // spectator does not.
      leaveWarning: () => view.players[seat] && ['bidding', 'settlement', 'task'].includes(view.phase)
        ? '离开将结束本桌所有玩家的当前对局，不判胜负。' : '',
    });
    socket.onopen = () => send('join_room', { roomId: room, resumeToken, game: 'desireauction' });
    socket.onmessage = event => {
      const msg = JSON.parse(event.data);
      if (msg.type === 'kicked' || (msg.type === 'error' && !joined) ||
          (msg.type === 'room_joined' && (msg.game !== 'desireauction' || msg.resumeToken !== resumeToken))) {
        socket.onclose = null;
        socket.close();
        sessionStorage.removeItem(tokenKey);
        freeze.hidden = true;
        root.replaceChildren();
        status.textContent = '座位已失效，请回大厅重新加入。';
        return;
      }
      if (msg.type === 'error') {
        status.textContent = msg.message;
        return;
      }
      if (msg.type === 'room_joined') {
        joined = true;
        hasJoinedOnce = true;
        concealed = true;
        offlineSeat = null;
        if (typeof PartyMode !== 'undefined' && PartyMode.isValid(msg.mode)) {
          activeMode = msg.mode;
          PartyMode.syncUrl(activeMode);
          PartyMode.applyDocumentTitle('desireauction', activeMode);
        }
      }
      if (msg.type === 'room_update' && msg.phase === 'lobby' && view.phase !== 'lobby') {
        view = DesireAuction.createState();
        consentDraft.clear();
        consentLevel = 1;
        customBidDraft = '';
        customBidKey = '';
        offlineSeat = null;
        notifiedDepartureRevision = null;
      }
      if (msg.type === 'seat_waiting' && msg.reason === 'away' && Number.isInteger(msg.index) &&
          roster.some(p => p.index === msg.index && !p.connected)) offlineSeat = msg.index;
      if (msg.type === 'seat_waiting_over' && msg.index === offlineSeat) offlineSeat = null;
      if (['room_joined', 'player_index_updated'].includes(msg.type)) seat = msg.playerIndex;
      if (msg.players) roster = msg.players;
      if (msg.options) {
        rounds = [5, 10, 15].includes(msg.options.rounds) ? msg.options.rounds : 10;
        lobbyLevel = [1, 2, 3].includes(msg.options.level) ? msg.options.level : 3;
        disabledTags = new Set(Array.isArray(msg.options.disabled) ? msg.options.disabled : []);
      }
      if (msg.type === 'host_changed') {
        roster = roster.map(p => ({ ...p, isHost: p.index === msg.hostIndex }));
      }
      if (['room_joined', 'game_started', 'game_state'].includes(msg.type)) {
        view = msg.state || DesireAuction.createState();
        status.textContent = '';
        if (msg.type === 'game_started') notifiedDepartureRevision = null;
      }
      if (joined && (msg.state || msg.players ||
          ['host_changed', 'seat_waiting', 'seat_waiting_over'].includes(msg.type))) {
        PartyUI.syncBoardSwitch?.({
          socket,
          game: 'desireauction',
          mode: activeMode,
          playerCount: roster.length || 2,
          isHost: !!roster.find(p => p.index === seat)?.isHost,
          visible: view.frozenBy == null,
        });
        render();
        if (view.phase === 'finished' && view.endReason === 'player_left' &&
            notifiedDepartureRevision !== view.revision) {
          notifiedDepartureRevision = view.revision;
          PartyUI.notice?.(view.notice);
        }
      }
    };
    socket.onclose = () => {
      root.replaceChildren();
      freeze.hidden = true;
      status.textContent = '连接中断，正在重连…';
      scheduleReconnect();
    };
  }

  if (room) {
    window.addEventListener('online', connect);
    document.addEventListener('visibilitychange', () => { if (!document.hidden) connect(); });
    connect();
  }
  else {
    document.addEventListener('click', event => {
      if (!local || ['lobby', 'finished'].includes(local.phase) ||
          event.ctrlKey || event.metaKey || event.shiftKey || event.altKey ||
          !event.target.closest?.('nav a')) return;
      event.preventDefault();
      leaveLocal();
    });
    restoreLocal();
  }
})();
