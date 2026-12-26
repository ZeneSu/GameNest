(() => {
  const board = document.getElementById('board');
  const status = document.getElementById('status');
  const freeze = document.getElementById('freeze');
  const leave = document.getElementById('leave');
  const phases = { SETUP: '开账', LEDGER_DRAFT: '暗盘派发', BLIND_CALL: '双盲表态', REVEAL_SETTLE: '对账', MATCH_END: '封账' };
  const roles = { ANCHOR: '正宫 / 主伴侣', CONFIDANT: '暗线', AUDITOR: '账房', WILDCARD: '变量席' };
  const choices = { attend: '赴约', revise: '改口', blank: '留白' };
  const levels = [['PG18_SOFT', '含蓄'], ['PG18_BOLD', '大胆']];
  const nicknames = ['月白', '晚风', '青灯', '星野'];
  let room = new URLSearchParams(location.search).get('room');
  let socket;
  let seat;
  let roster = [];
  let options = {};
  let view;
  let receivedAt;
  let concealed = false;
  let freezing = false;

  function name(index) {
    if (options.shared) return nicknames[index];
    const player = roster.find(p => p.index === index);
    return player ? player.name.replace(/[<>&]/g, '') : (index + 1) + ' 号';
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
    const count = options.shared ? select('count', '人数', [[2, 2], [3, 3], [4, 4]], options.count) : '';
    const seats = options.shared ? '<p>同屏昵称 · ' + nicknames.slice(0, options.count).join('、') + '</p>' :
      roster.map(p => {
        const remove = me.isHost && !p.connected ? button('remove-' + p.index, '移除离线座位', false, true) : '';
        const label = !p.connected ? '离线' : p.isHost ? '房主' : p.ready ? '已准备' : '待准备';
        return `<p>${name(p.index)}${p === me ? '（我）' : ''} · ${label} ${remove}</p>`;
      }).join('');
    const level = options.level || 'PG18_SOFT';
    const ready = options.shared || (roster.length >= 2 && roster.every(p => p.connected && (p.isHost || p.ready)));
    const controls = me.isHost
      ? count + select('level', '题库', levels, level) + button('start', '开始游戏', !ready)
      : `<p>题库 · ${levels.find(([id]) => id === level)[1]}</p>` + button('ready', me.ready ? '取消准备' : '准备');
    return `<section><h1>${options.shared ? '同屏轮玩' : '房间 ' + room}</h1>
      <p>绿帽 / 情侣 · 仅限 18 岁以上自愿参与，均为虚构情境。全员同意后再开启大胆题库。</p>
      <p>2 人玩 4 回合，3–4 人玩 6 回合。从第一席起按座号循环持账，跳过离席者。</p>
      <p>持账人派发议题和密语。赴约让双方各得 1 默契，改口各得 1 张力。留白或跳过不扣分，双分合计最高者可并列。</p>
      ${seats}${controls}</section>`;
  }

  function actions(me) {
    const keeper = view.shared || seat === view.keeper;
    const wait = '<p>等待 ' + name(view.keeper) + ' 持账</p>';
    if (view.suspended) {
      const canReturn = me.isHost && view.players.filter(p => p.active).length < 2;
      return '<h2>活跃席不足两人，已挂起</h2>' + (canReturn ? button('restart', '安全返回房间') : '等待重连');
    }
    if (freezing || view.frozenBy !== null) {
      return '<h2>冻结暂停 · 私密内容已遮蔽</h2>' +
        (freezing ? '' : view.shared || seat === view.frozenBy ? button('resume', '确认安全，继续') : '等待发起人继续');
    }
    if (concealed) return button('show', '本人查看');
    switch (view.phase) {
      case 'SETUP':
        return keeper ? button('setup', '开始派发') : wait;
      case 'LEDGER_DRAFT': {
        if (!view.draftForMe) return wait;
        const { topics, notes, targets } = view.draftForMe;
        const item = card => [card.id, card.text];
        return select('topic', '明面议题', topics.map(item), topics[0].id) +
          targets.map((i, n) => select('note-' + i, name(i) + ' 的密语', notes.map(item), notes[n].id)).join('') +
          '<div class="row">' + button('deal', '私密派发') + button('skip', '跳过本回合', false, true) + '</div>';
      }
      case 'BLIND_CALL': {
        const topic = '<h2>' + view.topic + '</h2>';
        if (!view.mySecretNote) return topic + '等待各席表态';
        if (view.myPendingChoice) return topic + '你已选择' + choices[view.myPendingChoice] + '，等待对账';
        return topic + '<blockquote>你的密语 · ' + view.mySecretNote + '</blockquote><p>' + view.aside +
          '</p><div class="row">' + Object.entries(choices).map(([id, label]) => button(id, label)).join('') + '</div>';
      }
      case 'REVEAL_SETTLE': {
        const result = view.summary;
        const totals = result.skipped ? '本回合已跳过' : `赴约 ${result.attend} · 改口 ${result.revise} · 留白 ${result.blank}`;
        return `<h2>${totals}</h2><p>${result.comment}</p>` +
          (keeper ? button('next', view.round === view.rounds ? '查看总分' : '下一回合') : wait);
      }
      case 'MATCH_END':
        return '<h2>最高分 · ' + view.winners.map(name).join('、') + '</h2>' +
          (me.isHost ? button('restart', '返回房间') : '等待房主返回房间');
    }
  }

  function play(me) {
    const scores = view.players.map((p, i) =>
      `<article class="${i === view.keeper ? 'active' : ''}">${name(i)}${!view.shared && i === seat ? '（我）' : ''}
        · ${p.active ? roles[p.role] : '离席'}<br>默契 ${p.rapport} · 张力 ${p.tension} · 合计 ${p.rapport + p.tension}</article>`
    ).join('');
    return `<section><h1>第 ${view.round} / ${view.rounds} 回合 · ${phases[view.phase]}</h1>
      <p>持账人 · ${name(view.keeper)} <span id="clock"></span></p>${actions(me)}</section><div class="seats">${scores}</div>`;
  }

  function tick() {
    const clock = document.getElementById('clock');
    if (!clock || view.elapsed == null) return;
    const delta = freezing || view.suspended || view.frozenBy !== null ? 0 : performance.now() - receivedAt;
    clock.textContent = Math.floor((view.elapsed + delta) / 1000) + ' 秒';
  }
  setInterval(tick, 500);

  function render() {
    const me = roster.find(p => p.index === seat);
    if (!me) return;
    const mask = view?.handoff && view.frozenBy === null && !freezing;
    document.querySelector('nav').hidden = !!mask;
    status.hidden = !!mask;
    freeze.hidden = !view || !phases[view.phase] || view.phase === 'MATCH_END' || view.suspended || mask;
    freeze.disabled = freezing || view?.frozenBy != null;
    if (mask) {
      board.innerHTML = `<div class="handoff"><h1>${name(view.target)}</h1>${button('accept', '我已就绪')}</div>`;
      return;
    }
    board.innerHTML = phases[view?.phase] ? play(me) : lobby(me);
    tick();
  }

  freeze.onclick = () => {
    freezing = true;
    render();
    send('game_move', { action: 'freeze', seq: view.seq });
  };
  board.onchange = ({ target }) => {
    if (target.id === 'count') send('set_option', { key: 'count', value: Number(target.value) });
    if (target.id === 'level') send('set_option', { key: 'level', value: target.value });
  };
  board.onclick = ({ target }) => {
    const action = target.dataset.action;
    if (!action) return;
    if (action === 'show') {
      concealed = false;
      return render();
    }
    if (action.startsWith('remove-')) return send('kick_player', { playerIndex: Number(action.slice(7)) });
    if (action === 'start') return send('start_game');
    if (action === 'ready') return send('player_ready');
    if (action === 'restart') return send('return_to_room');
    const move = { action, seq: view.seq };
    if (action === 'deal') {
      move.topic = Number(document.getElementById('topic').value);
      move.notes = {};
      for (const i of view.draftForMe.targets) move.notes[i] = Number(document.getElementById('note-' + i).value);
    }
    if (Object.hasOwn(choices, action)) Object.assign(move, { action: 'call', choice: action });
    if (view.shared) board.replaceChildren();
    send('game_move', move);
  };

  function hideCard() {
    if (!(view?.draftForMe || view?.mySecretNote) || concealed) return;
    concealed = true;
    render();
  }
  window.addEventListener('blur', hideCard);
  window.addEventListener('pagehide', hideCard);
  document.addEventListener('visibilitychange', hideCard);

  function clearBoard(message) {
    board.replaceChildren();
    document.querySelector('nav').hidden = status.hidden = false;
    view = null;
    freeze.hidden = true;
    status.textContent = message;
  }

  leave.onclick = () => {
    socket.onclose = null;
    send('leave_room');
    try { sessionStorage.removeItem('ledgeraffair-' + room); } catch {}
  };

  function connect() {
    let token;
    try { token = sessionStorage.getItem('ledgeraffair-' + room); } catch {}
    if (room !== null && (!/^\d{6}$/.test(room) || !token)) return clearBoard('请在大厅输入六位房号加入。');
    let joined = false;
    status.textContent = '正在连接房间…';
    socket = new WebSocket((location.protocol === 'https:' ? 'wss://' : 'ws://') + location.host);
    socket.onopen = () => room === null
      ? send('create_room', { game: 'ledgeraffair', shared: true, lang: 'zh' })
      : send('join_room', { game: 'ledgeraffair', roomId: room, resumeToken: token });
    socket.onmessage = event => {
      const msg = JSON.parse(event.data);
      if (['kicked', 'seat_replaced'].includes(msg.type) || (msg.type === 'error' && !joined)) {
        socket.onclose = null;
        socket.close();
        try { sessionStorage.removeItem('ledgeraffair-' + room); } catch {}
        return clearBoard('房间或座位已失效，请回大厅重新加入。');
      }
      if (msg.type === 'error') {
        freezing = false;
        render();
        status.textContent = msg.code === 'g_invalid_action' ? '操作无效，请按当前阶段重试。' : msg.message;
        return;
      }
      if (msg.type === 'room_created') {
        room = msg.roomId;
        try {
          sessionStorage.setItem('ledgeraffair-' + room, msg.resumeToken);
          history.replaceState(null, '', '?room=' + room);
        } catch {
          socket.onclose = null;
          socket.close();
          return clearBoard('请允许会话存储后重新进入。');
        }
      }
      if (['room_created', 'room_joined'].includes(msg.type)) {
        joined = true;
        seat = msg.playerIndex;
        freezing = false;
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
        if (view.frozenBy !== null || view.phase === 'MATCH_END') freezing = false;
        concealed = !!(view.draftForMe || view.mySecretNote) && (concealed || msg.type === 'room_joined' || document.hidden);
        status.textContent = '';
      }
      if (joined && (msg.players || msg.state || msg.options || ['host_changed', 'player_index_updated'].includes(msg.type))) render();
    };
    socket.onclose = () => {
      clearBoard('连接中断，正在重连…');
      setTimeout(connect, 1200);
    };
  }
  connect();
})();
