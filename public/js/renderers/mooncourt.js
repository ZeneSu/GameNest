(() => {
  if (PartyUI.redirecting) return;
  let admitted = false;
  try { admitted = localStorage.getItem('gn_adult_confirmed_v1') === '1'; } catch {}
  if (!admitted) return location.replace('/' + location.search);

  const board = document.getElementById('board');
  const status = document.getElementById('status');
  const freeze = document.getElementById('freeze');
  const leave = document.getElementById('leave');
  const art = '/assets/mooncourt/';
  const chapters = ['灯宴·初席', '夜谈·近席', '深宵·末席'];
  const tiers = ['轻档', '中档', '重档'];
  const guests = ['赤狐', '金狮', '夜兔', '黑犬', '赤牛', '屠夫猪', '赤熊猫', '金虎', '野猪'];
  const escape = value => String(value).replace(/[&<>"']/g, char => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
  })[char]);
  let room = new URLSearchParams(location.search).get('room');
  let mode = PartyMode.readMode();
  let socket, seat, view, retry;
  let roster = [];
  let options = {};
  let stopped = false;
  let concealed = false;

  function send(type, data = {}) {
    if (socket.readyState === WebSocket.OPEN) socket.send(JSON.stringify({ type, data }));
  }

  function button(action, label, kind = 'pill-btn', disabled = false) {
    return `<button class="${kind}" data-action="${action}" ${disabled ? 'disabled' : ''}>${label}</button>`;
  }

  function select(key, label, values, selected) {
    return `<label>${label} <select data-option="${key}">${values.map(([value, text]) =>
      `<option value="${value}" ${selected === value ? 'selected' : ''}>${text}</option>`).join('')}</select></label>`;
  }

  function lobby(me) {
    const level = options.level ?? 2;
    const count = options.shared && mode === 'swap'
      ? select('count', '入座人数', PartyUI.countOptions('mooncourt'), options.count) : '';
    const ready = options.shared || (roster.length >= 2 && roster.every(p => p.connected && (p.isHost || p.ready)));
    const settings = me.isHost
      ? count + select('level', '最高档位', tiers.map((t, i) => [i + 1, t]), level)
        + select('autoDraw', '点名方式', [[1, '自动'], [0, '手动']], Number(options.autoDraw !== false))
        + button('start', '开始游戏', 'gold-btn', !ready)
      : `<p>最高${tiers[level - 1]} · ${options.autoDraw === false ? '手动' : '自动'}点名</p>`
        + button('ready', me.ready ? '取消准备' : '准备', 'gold-btn');
    const seats = roster.map(p => `<p>${PartyUI.seatLabel(p.index, roster, true)}
      ${p === me ? '（我）' : ''} · ${p.isHost ? '房主' : p.ready ? '已准备' : '待准备'}
      ${p.connected ? '' : '离线' + (me.isHost ? button('remove-' + p.index, '移除') : '')}</p>`).join('');
    return `<h2>${options.shared ? '同屏轮玩' : '房间 ' + room}</h2>
      <p class="hint">${mode === 'couple' ? '情侣模式 · 2 人' : '多人模式 · ' + PartyUI.range('mooncourt')}</p>
      ${options.shared ? '' : `<div class="actions">${button('code', '复制房号')}${button('invite', '复制邀请链接')}</div>
        <details><summary>扫码加入</summary><img class="qr" alt="邀请二维码" src="/qr?room=${room}"></details>${seats}`}
      ${settings}<p>每轮抽一位国王，选一张敕令，再随机点名。每四轮进入下一幕，可随时暂停或跳过。</p>`;
  }

  function court(players) {
    const narrow = window.innerWidth <= 860;
    const king = view?.king;
    const phase = view?.phase;
    const seats = players.map(({ name, avatar }, i) => {
      const point = MoonSeats.seatPoint(i, players.length, narrow);
      const hand = MoonSeats.handPoint(point, narrow);
      const width = Math.round(128 * point.scale * MoonSeats.guestArtScale(avatar));
      const card = ['dealing', 'revealing'].includes(phase) ? `<div aria-hidden="true"
        class="court-card ${phase === 'dealing' ? 'is-flying' : 'is-up'} ${king === i ? 'is-royal' : ''}"
        style="z-index:28;--card-left:${hand.left}%;--card-top:${hand.top}%;--pile-left:50%;--pile-top:69%;--deal-delay:${180*i}ms;--card-w:${narrow ? 28 : 42}px">
        <div class="court-card-inner"><div class="court-card-back">月</div>
        <div class="court-card-face">${king === i ? '♛' : '✦'}</div></div></div>` : '';
      return `<div class="guest ${king === i ? 'is-king' : ''} ${point.z < 12 ? 'is-back' : ''}"
          style="left:${point.left}%;top:${point.top}%;z-index:${point.z};--guest-w:${width}px">
          ${king === i ? '<span class="guest-crown">♛</span>' : ''}
          <img alt="" src="${art}seat-${avatar}.webp"><span class="guest-name ${king === i ? 'crowned' : ''}">${escape(name)}</span>
        </div>${card}`;
    }).join('');
    const pill = !view ? players.length + ' 位玩家入座' : `${chapters[view.chapter - 1]} · 第 ${view.round} 轮`;
    return `<section class="court"><img class="court-art" src="${art}court.webp" alt=""><div class="court-shade"></div>
      <h1 class="court-title"><span>♛</span>国王庭院</h1>${seats}
      <div class="stage-controls"><div class="court-pill">${pill}</div>
      ${phase === 'waiting' && view.active ? button('deal', '发牌抽国王', 'deal-button') : ''}</div></section>`;
  }

  function setup() {
    const rows = view.players.map((p, i) => {
      if (!view.shared && i !== seat) return '';
      return `<div class="seat-row"><button class="face" data-action="avatar" data-avatar="${p.avatar}" aria-label="切换头像">
        <img alt="${guests[p.avatar]}" src="${art}face-${p.avatar}.webp"></button>
        <input aria-label="${i+1}号昵称" placeholder="${escape(p.name)}" maxlength="12">
        <select aria-label="${i+1}号对席偏好"><option value="any">不限</option><option value="m">男生</option><option value="f">女生</option></select></div>`;
    }).join('');
    return `<h2>落座庭院</h2><p class="hint">点击头像切换角色，昵称须各不相同。选择男生或女生可参与异性对席。</p>
      <div class="seat-list">${rows}</div>${button('setup', '确认入座', 'gold-btn')}`;
  }

  function cards(list, action) {
    return `<div class="cards">${list.map(card => `<button class="decree" data-action="${action}" data-id="${card.id}">
      <small>${tiers[card.tier - 1]} · ${card.mode === 'opposite' ? '异性对席' : card.minPlayers + ' 人起'}</small>
      <h3>${escape(card.title)}</h3><p>${escape(card.text)}</p></button>`).join('')}</div>`;
  }

  function decree() {
    const skip = button('skip', '跳过本轮', 'plain-btn');
    if (view.hand) return `<h2>王室敕令</h2>${cards(view.hand, 'choose')}
      <details><summary>自拟任务</summary>
        <select id="custom-mode"><option value="roles">双人 {A} {B}</option><option value="opposite">异性对席 {A} {B}</option>
        <option value="rest">主角 {A} 和 {其余}</option><option value="all">{全员}</option></select>
        <input id="title" placeholder="题名" maxlength="16"><textarea id="text" placeholder="请写入上方所有角色标记" maxlength="180"></textarea>
        ${button('custom', '预览敕令')}</details>
      <details><summary>全部题库</summary>${cards(view.library, 'library')}</details>
      <div class="actions">${button('refresh', '换一组')}${skip}</div>`;
    if (view.phase === 'confirm') return `<h2>${escape(view.card.title)}</h2><div class="paper">${escape(view.card.text)}</div>
      <div class="actions">${button('publish', '颁布敕令', 'wine-btn')}${button('back', '重新选牌')}${skip}</div>`;
    const reel = view.phase === 'drawing' ? `<div class="name-reel"><div class="name-strip">
      ${view.players.map(p => '<b>' + escape(p.name) + '</b>').join('')}<b>正在点名…</b></div></div>` : '';
    const roles = Object.entries(view.cast).map(([key, names]) => `<span class="chip group">${key} · ${escape(names.join('、'))}</span>`).join('');
    const next = view.phase === 'ready' ? button('draw', '开始点名', 'wine-btn')
      : view.phase === 'reveal' ? button('complete', '完成', 'wine-btn') : '';
    return `<h2>${escape(view.card.title)}</h2><div class="result">${escape(view.text)}</div>${reel}${roles}
      <div class="actions">${view.active ? next + skip : '等待国王操作'}</div>`;
  }

  function play(me) {
    const actor = escape(view.players[view.currentPlayer]?.name);
    if (view.phase === 'ended') return '<h2>本场已结束</h2>' + (me.isHost ? button('restart', '返回房间') : '等待房主返回房间');
    if (view.phase === 'setup') return view.active ? setup() : `等待 ${actor} 入座`;
    if (view.phase === 'waiting') return `<h2>${view.active ? '点击牌堆下方发牌' : '等待 ' + actor + ' 发牌'}</h2>
      ${seat === 0 ? button('end', '结束本场') : ''}`;
    if (view.phase === 'dealing') return '正在发牌…';
    const king = view.players[view.king];
    const banner = `<div class="king-line"><img class="king-face" alt="" src="${art}face-${king.avatar}.webp">♛ ${escape(king.name)}</div>`;
    if (view.phase === 'revealing') return '<h2>揭晓本轮国王</h2>' + banner;
    if (view.phase === 'ceremony' || view.phase === 'handoff' || concealed) {
      return banner + `<h2>${chapters[view.chapter - 1]}</h2><p>${view.shared ? '请把设备交给国王，单独查看。' : '全员同意后继续。'}</p>`
        + (view.active ? button(concealed ? 'show' : 'accept', '我是国王，确认查看', 'gold-btn') : '等待国王');
    }
    if (!view.hand && !view.card) return banner + '国王正在挑选敕令…';
    return `${banner}<div class="overlay"><div class="modal-card" role="dialog" aria-label="王室敕令">
      <div class="modal-head">${banner}${button('freeze', '暂停一下')}</div>${decree()}</div></div>`;
  }

  function render() {
    const me = roster.find(p => p.index === seat);
    if (!me) return;
    const frozen = view?.phase === 'frozen';
    freeze.hidden = !view || frozen || view.phase === 'ended';
    PartyUI.syncBoardSwitch({ socket, game: 'mooncourt', mode, playerCount: roster.length,
      isHost: me.isHost, visible: !options.shared && !frozen });
    const offline = roster.filter(p => !p.connected).map(p => p.name).join('、');
    status.textContent = options.shared ? '同屏轮玩' : `房间 ${room} · 我是 ${seat+1} 号${offline ? ' · 离线 ' + offline : ''}`;
    if (frozen) {
      board.innerHTML = `<section class="side"><h2>已暂停</h2>${view.frozenBy === seat
        ? button('resume', '继续') + button('end', '安全结束') : '请等待暂停者确认'}</section>`;
      return;
    }
    const players = view?.players || (options.shared
      ? Array.from({ length: options.count }, (_, i) => ({ name: guests[i%9] + (i+1), avatar: i%9 }))
      : roster.map(p => ({ name: p.name, avatar: p.index % 9 })));
    const log = view?.history?.length ? `<details><summary>庭院记录</summary>${view.history.slice().reverse().map(entry =>
      `<div class="history-entry"><small>第 ${entry.round} 轮 · ${escape(players[entry.king].name)} · ${entry.completed ? '已完成' : '已跳过'}</small>
      <p>${escape(entry.text || '')}</p></div>`).join('')}</details>` : '';
    board.innerHTML = court(players) + `<aside class="side">${view ? play(me) : lobby(me)}${log}</aside>`;
  }

  async function copy(value, label) {
    try {
      await navigator.clipboard.writeText(value);
      PartyUI.notice(label + '已复制');
    } catch {
      window.prompt('复制' + label, value);
    }
  }

  async function invite() {
    try {
      const response = await fetch('/api/share-url?room=' + room);
      const { url } = await response.json();
      if (!url || ['localhost', '127.0.0.1', '[::1]'].includes(new URL(url).hostname)) {
        return PartyUI.notice('请使用六位房号邀请');
      }
      return copy(PartyMode.withMode(url, mode), '邀请链接');
    } catch {
      PartyUI.notice('请使用六位房号邀请');
    }
  }

  board.onchange = event => {
    const key = event.target.dataset.option;
    if (key) send('set_option', { key, value: key === 'autoDraw' ? event.target.value === '1' : Number(event.target.value) });
  };

  freeze.onclick = () => send('game_move', { action: 'freeze', revision: view.revision });
  board.onclick = event => {
    const target = event.target.closest('[data-action]');
    if (!target) return;
    const { action, id } = target.dataset;
    if (action === 'code') return copy(room, '房号');
    if (action === 'invite') return invite();
    if (action === 'avatar') {
      const avatar = (Number(target.dataset.avatar) + 1) % guests.length;
      target.dataset.avatar = avatar;
      target.firstElementChild.src = art + 'face-' + avatar + '.webp';
      target.firstElementChild.alt = guests[avatar];
      return;
    }
    if (action.startsWith('remove-')) return send('kick_player', { playerIndex: Number(action.slice(7)) });
    if (action === 'ready') return send('player_ready');
    if (action === 'start') return send('start_game');
    if (action === 'restart') return send('return_to_room');
    if (action === 'show') {
      concealed = false;
      return render();
    }
    const move = { action, revision: view.revision, id };
    if (action === 'setup') {
      move.profiles = [...board.querySelectorAll('.seat-row')].map(row => ({
        name: row.querySelector('input').value, sex: row.querySelector('select').value,
        avatar: Number(row.querySelector('button').dataset.avatar)
      }));
    }
    if (action === 'custom') {
      move.title = document.getElementById('title').value;
      move.text = document.getElementById('text').value;
      move.mode = document.getElementById('custom-mode').value;
    }
    send('game_move', move);
  };

  function clear(message) {
    board.replaceChildren();
    view = null;
    roster = [];
    options = {};
    freeze.hidden = true;
    PartyUI.syncBoardSwitch({ visible: false });
    PartyUI.end();
    status.textContent = message;
  }

  function stop(message) {
    stopped = true;
    clearTimeout(retry);
    socket.onclose = null;
    socket.close();
    try { sessionStorage.removeItem('mooncourt-' + room); } catch {}
    clear(message);
  }

  leave.onclick = event => {
    event.preventDefault();
    PartyUI.dialog('离开房间', PartyUI.leaveHint, () => {
      if (socket) {
        send('leave_room');
        stop('已离开房间');
      }
      location.replace(PartyMode.withMode('/', mode));
    });
  };

  function connect() {
    if (stopped || (socket && socket.readyState < WebSocket.CLOSING)) return;
    clearTimeout(retry);
    let token;
    try { token = sessionStorage.getItem('mooncourt-' + room); } catch {}
    if (room !== null && (!/^\d{6}$/.test(room) || !token)) return clear('座位已失效，请返回大厅。');
    let joined = false;
    socket = new WebSocket((location.protocol === 'https:' ? 'wss://' : 'ws://') + location.host);
    socket.onopen = () => room === null
      ? send('create_room', { game: 'mooncourt', mode, shared: true, lang: 'zh' })
      : send('join_room', { game: 'mooncourt', roomId: room, resumeToken: token });
    socket.onmessage = event => {
      const msg = JSON.parse(event.data);
      if (msg.type === 'game_switched') {
        stopped = true;
        clear('切换游戏…');
        return PartyUI.handleGameSwitched(socket, msg);
      }
      if (['kicked', 'seat_replaced'].includes(msg.type) || (!joined && msg.type === 'error')) {
        return stop('房间或座位已失效，请返回大厅。');
      }
      if (msg.type === 'error') {
        PartyUI.end();
        return PartyUI.notice(msg.code === 'g_invalid_action'
          ? '操作无效，请检查昵称、角色标记或当前回合。' : msg.message);
      }
      if (['room_joined', 'room_created'].includes(msg.type)) {
        joined = true;
        room = msg.roomId;
        seat = msg.playerIndex;
        mode = msg.mode;
        const key = 'mooncourt-' + room;
        try {
          sessionStorage.setItem(key, msg.resumeToken);
          history.replaceState({ board: key }, '', '?room=' + room + '&mode=' + mode);
        } catch { return stop('请允许会话存储后再进入。'); }
        PartyUI.end();
      }
      if (!joined) return;
      if (msg.players) roster = msg.players;
      if (msg.options) options = msg.options;
      if (msg.type === 'player_index_updated') seat = msg.playerIndex;
      if (msg.type === 'host_changed') roster = roster.map(p => ({ ...p, isHost: p.index === msg.hostIndex }));
      if (msg.phase === 'lobby') view = null;
      if (msg.state) {
        view = msg.state;
        concealed = !!(document.hidden && (view.hand || view.phase === 'confirm'));
      }
      if (msg.players || msg.state || msg.options || ['host_changed', 'player_index_updated'].includes(msg.type)) render();
    };
    socket.onclose = () => {
      clear('连接中断，正在重连…');
      if (!stopped) retry = setTimeout(connect, 1200);
    };
  }

  function hide() {
    if (view?.hand || view?.phase === 'confirm') {
      concealed = true;
      render();
    }
  }
  window.addEventListener('online', connect);
  window.addEventListener('blur', hide);
  window.addEventListener('pagehide', hide);
  document.addEventListener('visibilitychange', () => document.hidden ? hide() : connect());
  PartyUI.enterRoom();
  connect();
})();
