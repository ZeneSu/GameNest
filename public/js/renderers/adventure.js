(() => {
  const root = document.getElementById('board');
  const status = document.getElementById('status');
  const freeze = document.getElementById('freeze');
  const room = new URLSearchParams(location.search).get('room');
  let activeMode = typeof PartyMode !== 'undefined' ? PartyMode.readMode() : 'swap';
  const local = room ? null : Adventure.createState();
  const counts = '<label>人数<select id="count"><option>2</option><option>3</option><option>4</option></select></label>';
  const levels = ['破冰', '心动', '角色幻想'];
  const labels = { 普通: '·', 真心: '真', 挑战: '挑', 事件: '事', 休息: '休', 捷径: '捷', 陷阱: '陷', 终点: '终' };
  let seat = 0;
  let roster = [];
  let view = local;
  let socket;
  let revealed = false;
  let positions = [];
  let targetCount = 2;

  function button(action, title, disabled = false, secondary = false) {
    return `<button data-action="${action}" class="${secondary ? 'secondary' : ''}" ${disabled ? 'disabled' : ''}>${title}</button>`;
  }

  function lobby() {
    if (local) return `<section><h1>同屏传机</h1><p>18+ · 每人一条轨道，先到第 28 格获胜。</p>
      ${counts}${button('setup', '分配角色')}</section>`;
    const me = roster.find(p => p.index === seat);
    const list = roster.map(p => {
      const label = p.isHost ? '房主' : p.ready ? '已准备' : '待准备';
      const remove = me?.isHost && !p.connected && p !== me
        ? `<button class="secondary" data-action="remove" data-seat="${p.index}">移除离线座位</button>` : '';
      return `<p>${PartyUI.avatar(p.index, p.name, roster)} ${p.index + 1} 号 · ${label}${p === me ? ' · 我' : ''}${p.connected ? '' : ' · 离线'} ${remove}</p>`;
    }).join('');
    const controls = me?.isHost
      ? counts + button('start', '分配角色', roster.length !== targetCount || roster.some(p => !p.connected || (!p.ready && !p.isHost)))
      : `<p>本局 ${targetCount} 人</p>` + button('ready', me?.ready ? '取消准备' : '准备', !me);
    return `<section><h1>房间 ${room} · ${PartyUI.range('adventure')}</h1><p>邀请朋友在大厅输入房号加入 · 仅限 18+</p>${list}${controls}</section>`;
  }

  function setup() {
    const player = view.players[seat];
    if (!view.level) {
      if (seat !== 0) return '<section>等待 1 号选择强度等级</section>';
      return `<section><h1>选择强度等级</h1><p>所有人确认后开始，仅抽取所选等级的卡牌。</p>
        <label>强度<select id="level">${levels.map((title, i) => `<option value="${i + 1}">L${i + 1} · ${title}</option>`).join('')}</select></label>
        ${button('level', '确认等级')}</section>`;
    }
    const ready = view.players.filter(p => p.agreed).length;
    const info = `<p>L${view.level} · ${levels[view.level - 1]} · 已确认 ${ready} / ${view.players.length}</p>`;
    if (!player || player.agreed) return `<section>${info}等待其他玩家确认</section>`;
    return `<section><h1>${local ? '请传给 ' : ''}${seat + 1} 号 · ${player.role}</h1>${info}
      <label><input type="checkbox" id="adult">我已满 18 岁</label>
      <label><input type="checkbox" id="willing">我了解角色设定，自愿参与</label>
      <label><input type="checkbox" id="canSkip">我知道可以随时跳过或暂停</label>
      ${button('agree', '本人确认')}</section>`;
  }

  function lane(p, index) {
    const current = view.phase === 'playing' && view.currentPlayer === index;
    const cells = Adventure.track.map((type, i) => {
      const style = p.position === i + 1 ? 'piece' : ['捷径', '陷阱', '休息', '终点'].includes(type) ? 'special' : '';
      return `<span class="${style}" title="${i + 1} · ${type}">${labels[type]}</span>`;
    });
    return `<article class="${current ? 'active' : ''}">
      <header><b>${PartyUI.avatarLabel(index, p.role, `${index + 1} · ${p.role}`, roster)}${room && seat === index ? '（我）' : ''}${p.rest ? ' · 休息' : ''}</b>
      <span>${current ? '本回合 · ' : ''}${p.position} / 28　${p.score} 分</span></header>
      <div class="track">${cells.join('')}</div></article>`;
  }

  function turn() {
    if (view.phase === 'finished') {
      const winner = view.players[view.winner];
      return `<h1>${winner ? PartyUI.avatarLabel(view.winner, winner.role, winner.role + ' 率先抵达终点', roster) : '本局结束'}</h1>`;
    }
    const actor = view.players[view.currentPlayer];
    const mine = seat === view.currentPlayer;
    const label = `${view.currentPlayer + 1} 号 · ${actor.role}`;
    const title = `<h2>${PartyUI.avatarLabel(view.currentPlayer, actor.role, label, roster)}</h2>`;
    if (view.step === 'roll') return title + (mine ? button('roll', '掷骰') : '等待掷骰');
    if (!view.card) return title + '正在查看私密卡';
    const event = view.card.type === '事件';
    const skip = button('skip', '跳过 −1 分', false, true);
    if (local && !event && !revealed) {
      return title + `<p>请把手机交给${actor.role}，由本人翻开私密卡。</p>
        <div class="row">${button('reveal', '我是' + actor.role + '，查看')}${skip}</div>`;
    }
    const complete = mine ? button('complete', event ? '全员完成 +2 分' : '完成 +2 分 / +1 格') : '';
    return title + `<b>L${view.card.level} · ${event ? '全员事件' : '私密' + view.card.type}</b>
      <blockquote>${view.card.text}</blockquote>
      <div class="row">${complete}${seat >= 0 ? skip : ''}</div>`;
  }

  function animatePieces() {
    if (!matchMedia('(prefers-reduced-motion: reduce)').matches) {
      root.querySelectorAll('.track').forEach((track, index) => {
        const before = positions[index] ?? 0;
        const after = view.players[index].position;
        if (!after || before === after) return;
        const piece = track.children[after - 1];
        const frames = [];
        const direction = Math.sign(after - before);
        for (let pos = before; pos !== after; pos += direction) {
          const cell = track.children[Math.max(0, pos - 1)];
          const x = cell.offsetLeft - piece.offsetLeft;
          const y = cell.offsetTop - piece.offsetTop;
          frames.push({ transform: `translate(${x}px, ${y}px) scale(${pos ? 1 : 0})` });
        }
        frames.push({ transform: 'translate(0, 0) scale(1)' });
        piece.animate(frames, { duration: Math.min(800, frames.length * 115), easing: 'ease-out' });
      });
    }
    positions = view.players.map(p => p.position);
  }

  function render() {
    freeze.hidden = !['setup', 'playing'].includes(view.phase) || seat < 0;
    const frozen = view.frozenBy != null;
    const draft = room && view.phase === 'setup' && !frozen
      ? [...root.querySelectorAll('input:checked')].map(input => input.id) : [];
    freeze.disabled = frozen && view.frozenBy !== seat;
    freeze.textContent = frozen ? '继续游戏' : '暂停一下';
    if (frozen) {
      root.innerHTML = `<section>已暂停，等待 ${view.frozenBy + 1} 号恢复。</section>`;
    } else if (view.phase === 'lobby') {
      root.innerHTML = lobby();
      const count = document.getElementById('count');
      if (count) count.value = targetCount;
    } else if (view.phase === 'setup') {
      root.innerHTML = setup();
      for (const id of draft) {
        const input = document.getElementById(id);
        if (input) input.checked = true;
      }
    } else {
      root.innerHTML = `<section>${view.notice ? '<p>' + view.notice + '</p>' : ''}${turn()}</section>
        ${view.players.map(lane).join('')}
        <details data-rules><summary>格子与计分</summary>
          每条轨道从左往右，换行继续。普通格停留，真心和挑战由本人抽取，事件由全员参与、共同计分。
          捷径前进两格，陷阱后退两格，休息停掷一轮。奖励移动不连锁触发。先到第 28 格获胜。
        </details>`;
      animatePieces();
    }
  }

  function updateLocal() {
    if (local.frozenBy !== null) seat = local.frozenBy;
    else if (local.phase === 'setup') seat = local.players.findIndex(p => !p.agreed);
    else seat = local.currentPlayer;
    view = Adventure.playerView(local, seat);
    revealed = false;
    render();
  }

  function send(type, data) {
    if (socket?.readyState === WebSocket.OPEN) socket.send(JSON.stringify({ type, data }));
  }

  function move(action, extra = {}) {
    const intent = { action, revision: view.revision, ...extra };
    status.textContent = '';
    if (room) return send('game_move', intent);
    if (Adventure.handleMove(intent, local, seat)) return;
    updateLocal();
  }

  freeze.onclick = () => move(view.frozenBy === null ? 'freeze' : 'resume');
  root.onchange = event => {
    if (event.target.id === 'count') {
      targetCount = Number(event.target.value);
      if (room) send('set_option', { key: 'count', value: targetCount });
      render();
    }
  };
  root.onclick = event => {
    const action = event.target.dataset.action;
    if (!action) return;
    if (action === 'setup') {
      local._mode = activeMode;
      Adventure.initGame(local, targetCount, activeMode);
      return updateLocal();
    }
    if (action === 'remove') return send('kick_player', { playerIndex: Number(event.target.dataset.seat) });
    if (action === 'ready') return send('player_ready');
    if (room && action === 'start' && !PartyUI.begin('正在开局')) return;
    if (action === 'start') return send('start_game');
    if (action === 'level') return move(action, { level: Number(document.getElementById('level').value) });
    if (action === 'agree') {
      const consent = {};
      for (const id of ['adult', 'willing', 'canSkip']) {
        consent[id] = document.getElementById(id).checked;
        if (!consent[id]) {
          status.textContent = '请由本人逐项确认后继续。';
          return;
        }
      }
      return move(action, consent);
    }
    if (action === 'reveal') {
      revealed = true;
      return render();
    }
    move(action);
  };
  function conceal() {
    if (revealed) {
      revealed = false;
      render();
    }
  }
  window.addEventListener('blur', conceal);
  window.addEventListener('pagehide', conceal);
  document.addEventListener('visibilitychange', conceal);

  function connect() {
    if (PartyUI.redirecting) return;
    let resumeToken;
    try { resumeToken = sessionStorage.getItem('adventure-' + room); } catch {}
    if (!resumeToken || !/^\d{6}$/.test(room)) {
      status.textContent = '无法恢复座位，请检查会话存储。';
      return;
    }
    let joined = false;
    status.textContent = '正在连接房间…';
    socket = new WebSocket((location.protocol === 'https:' ? 'wss://' : 'ws://') + location.host);
    PartyUI.bindBoard(socket, 'adventure', room);
    socket.onopen = () => send('join_room', { roomId: room, resumeToken, game: 'adventure' });
    socket.onmessage = event => {
      const msg = JSON.parse(event.data);
      if (msg.type === 'kicked' || (msg.type === 'error' && !joined) ||
          (msg.type === 'room_joined' && (msg.game !== 'adventure' || msg.resumeToken !== resumeToken))) {
        socket.onclose = null;
        socket.close();
        sessionStorage.removeItem('adventure-' + room);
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
        if (typeof PartyMode !== 'undefined' && PartyMode.isValid(msg.mode)) {
          activeMode = msg.mode;
          PartyMode.syncUrl(activeMode);
          PartyMode.applyDocumentTitle('adventure', activeMode);
        }
      }
      if (Number.isInteger(msg.playerIndex) && ['room_joined', 'player_index_updated'].includes(msg.type)) {
        seat = msg.playerIndex;
      }
      if (msg.players) roster = msg.players;
      if ([2, 3, 4].includes(msg.options?.count)) targetCount = msg.options.count;
      if (['room_joined', 'game_started', 'game_state'].includes(msg.type)) {
        view = msg.state || Adventure.createState();
        status.textContent = '';
        PartyUI.syncBoardSwitch?.({
          socket,
          game: 'adventure',
          mode: activeMode,
          playerCount: roster.length || 2,
          isHost: !!roster.find(p => p.index === seat)?.isHost,
          visible: view.frozenBy == null,
        });
        render();
      } else if (view?.phase === 'lobby' && msg.players) {
        PartyUI.syncBoardSwitch?.({
          socket,
          game: 'adventure',
          mode: activeMode,
          playerCount: roster.length || 2,
          isHost: !!roster.find(p => p.index === seat)?.isHost,
          visible: true,
        });
        render();
      }
    };
    socket.onclose = () => {
      root.replaceChildren();
      freeze.hidden = true;
      status.textContent = '连接中断，正在重连…';
      setTimeout(connect, 1200);
    };
  }

  if (room) connect();
  else render();
})();
