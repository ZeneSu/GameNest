(() => {
  if (PartyUI.redirecting) return;
  let admitted = false;
  try { admitted = localStorage.getItem('gn_adult_confirmed_v1') === '1'; } catch {}
  if (!admitted) return location.replace('/' + location.search);

  const board = document.getElementById('board');
  const status = document.getElementById('status');
  const freeze = document.getElementById('freeze');
  const leave = document.getElementById('leave');
  const menu = document.getElementById('room-menu');
  const ruleDialog = document.getElementById('rule-dialog');
  const ruleButton = document.getElementById('rules');
  if (ruleButton) ruleButton.onclick = () => ruleDialog.showModal();
  let panel = null, lastPhase, panelTrigger = null;
  const art = '/assets/mooncourt/';
  const chapters = ['灯宴·初席', '夜谈·近席', '深宵·末席'];
  const tiers = ['轻档', '中档', '重档'];
  const guests = ['赤狐', '金狮', '夜兔', '黑犬', '赤牛', '屠夫猪', '赤熊猫', '金虎', '野猪'];
  const escape = value => String(value).replace(/[&<>"']/g, char => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
  })[char]);
  let room = new URLSearchParams(location.search).get('room');
  const localEntry = room === null;
  let localBoard;
  let mode = PartyMode.readMode();
  let socket, seat, view, retry;
  let roster = [];
  let options = {};
  let stopped = false;
  let concealed = false;
  let drafts = null, editingSeat = null;
  let decreeDraft = null;
  const rejoinStatus = document.getElementById('rejoin-status');
  let rejoinDeadlines = [], rejoinTimer = null;

  function setRoster(players) {
    roster = players;
    const now = Date.now();
    rejoinDeadlines = players.filter(p => !p.connected && Number.isFinite(p.rejoinMs))
      .map(p => ({ index: p.index, deadline: now + p.rejoinMs }));
  }

  function updateRejoinStatus() {
    if (!rejoinStatus) return;
    const waiting = view && view.phase !== 'ended' && !options.shared && rejoinDeadlines.length;
    rejoinStatus.hidden = !waiting;
    if (!waiting) {
      if (rejoinTimer !== null) clearInterval(rejoinTimer);
      rejoinTimer = null;
      rejoinStatus.textContent = '';
      return;
    }
    const seconds = Math.max(0, Math.ceil((Math.min(...rejoinDeadlines.map(p => p.deadline)) - Date.now()) / 1000));
    rejoinStatus.textContent = '离线座位重连剩余 ' + seconds + ' 秒，超时将结束本场';
    if (rejoinTimer === null) rejoinTimer = setInterval(updateRejoinStatus, 1000);
  }

  function sameDecreeRound() {
    return decreeDraft && view?.active && decreeDraft.room === room &&
      decreeDraft.round === view.round && decreeDraft.king === view.king;
  }

  function rememberDecreeField(target) {
    const field = { 'custom-mode': 'mode', title: 'title', text: 'text' }[target.id];
    if (!field || !view?.hand || !view.active || concealed) return;
    if (!sameDecreeRound()) decreeDraft = {
      room, round: view.round, king: view.king, mode: 'roles', title: '', text: ''
    };
    decreeDraft[field] = target.value;
  }
  const picker = document.getElementById('avatar-picker');
  const canEdit = i => view?.phase === 'setup' && view.active && (view.shared || i === seat);
  function closePicker() {
    editingSeat = null;
    if (picker?.open) picker.close();
  }
  function closeDrafts() {
    closePicker();
    drafts = null;
  }
  function openPicker(i) {
    if (!canEdit(i)) return;
    const p = drafts[i];
    editingSeat = i;
    document.getElementById('avatar-title').textContent = '为 ' + (i + 1) + ' 号选择头像';
    document.getElementById('avatar-choices').innerHTML = guests.map((name, n) =>
      `<button type="button" data-choice="${n}" aria-pressed="${p.avatar === n}">
        <img src="${art}face-${n}.webp" alt=""><span>${name}</span></button>`).join('');
    picker.showModal();
    (picker.querySelector('[aria-pressed="true"]') || picker.querySelector('[data-choice]')).focus();
  }
  function chooseAvatar(avatar) {
    const i = editingSeat;
    if (!canEdit(i) || !drafts?.[i]) return;
    drafts[i].avatar = avatar;
    closePicker();
    render();
    board.querySelector(`[data-action="avatar"][data-seat="${i}"]`)?.focus({ preventScroll: true });
  }
  picker?.addEventListener('click', event => {
    const choice = event.target.closest('[data-choice]');
    if (choice) chooseAvatar(Number(choice.dataset.choice));
  });

  function send(type, data = {}) {
    if (localEntry) return localBoard?.send(type, data);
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
    const setting = options.shared && mode === 'swap'
      ? select('count', '入座人数', PartyUI.countOptions('mooncourt'), options.count) : '';
    const seats = roster.map(p => `<p>${PartyUI.seatLabel(p.index, roster, true)}
      ${p === me ? '（我）' : ''} · ${p.isHost ? '房主' : p.ready ? '已准备' : '待准备'}
      ${p.connected ? '' : '离线' + (me.isHost ? button('remove-' + p.index, '移除') : '')}</p>`).join('');
    return `<h2>房间设置</h2><p class="hint">${options.shared ? '同屏轮玩' : '房间 ' + escape(room)} · ${mode === 'couple' ? '情侣场' : '多人场'}</p>`
      + (me.isHost ? setting + select('level', '最高档位', tiers.map((t, i) => [i + 1, t]), options.level ?? 2)
        + select('autoDraw', '点名方式', [[1, '自动'], [0, '手动']], Number(options.autoDraw !== false))
        : `<p>最高${tiers[(options.level ?? 2) - 1]} · ${options.autoDraw === false ? '手动' : '自动'}点名</p>`)
      + (options.shared ? '' : seats);
  }

  function invitation() {
    return `<h2>邀请好友</h2><p class="hint">房间号 · ${escape(room)}</p><div class="actions">${button('code','复制房号')}${button('invite','复制邀请链接')}</div>
      <img class="qr" alt="此房间的邀请二维码" src="/qr?room=${encodeURIComponent(room)}">`;
  }

  function roomHud(me, players) {
    let primary = '', extra = '';
    if (!view) {
      const ready = options.shared || (roster.length >= 2 && roster.every(p => p.connected && (p.isHost || p.ready)));
      primary = me.isHost ? button('start', '开始游戏', 'royal-primary', !ready)
        : button('ready', me.ready ? '取消准备' : '准备入座', 'royal-primary');
      extra = options.shared ? button('panel-room', '房间设置', 'royal-secondary') : button('panel-invite', '邀请好友', 'royal-secondary');
    } else if (view.phase === 'waiting' && view.active) {
      primary = button('deal','发牌抽国王','royal-primary'); extra = button('panel-game','本场信息','royal-secondary');
    } else if (view.phase === 'setup' && view.active) primary = button('panel-game','设置座位','royal-primary');
    else if (!['dealing','revealing'].includes(view.phase)) primary = button('panel-game',view.phase === 'ended' ? '查看结果' : '查看本轮','royal-primary');
    const capacity = options.shared ? '同屏轮玩' : (mode === 'couple' ? '2 人房' : '最多 14 人');
    return `<footer class="royal-dock" aria-label="房间操作">
      <div class="royal-count"><i aria-hidden="true">♟</i><div><b>${players.length} 位玩家</b><small>${capacity}</small></div></div>
      ${primary}${extra}</footer>`;
  }

  function setPanel(next) {
    panelTrigger = document.activeElement;
    panel = next; render();
    if (next) board.querySelector('.sheet-close')?.focus();
    else if (panelTrigger?.isConnected) panelTrigger.focus();
    else menu?.focus();
  }
  if (menu) menu.onclick = () => setPanel(panel ? null : view ? 'game' : 'room');
  document.addEventListener('keydown', e => {
    if (e.key === 'Escape' && panel && !picker?.open && !ruleDialog?.open) setPanel(null);
  });

  function court(players) {
    const narrow = window.innerWidth <= 860;
    const crowded = narrow && players.length >= 7;
    const dense = players.length >= 9 || crowded;
    const king = view?.king;
    const phase = view?.phase;
    const seats = players.map(({ name, avatar }, i) => {
      const seatNarrow = narrow && !crowded;
      const point = crowded ? MoonSeats.panSeatPoint(i, players.length) : MoonSeats.seatPoint(i, players.length, seatNarrow);
      const hand = MoonSeats.handPoint(point, seatNarrow);
      const width = Math.round((crowded ? 152 : 128) * point.scale * MoonSeats.guestArtScale(avatar));
      const heightLimit = point.maxHeight;
      const person = !view && !options.shared && (crowded || players.length <= 4) ? roster[i] : null;
      const tag = person ? `<small class="roster-state">${!person.connected ? '离线' : person.isHost ? '房主' : person.ready ? '已准备' : '待准备'}</small>` : '';
      const cardStyle = `z-index:28;--card-left:${hand.left}%;--card-top:${hand.top}%;--pile-left:50%;--pile-top:69%;`;
      const card = ['dealing', 'revealing'].includes(phase) ? `<div aria-hidden="true"
        class="court-card ${phase === 'dealing' ? 'is-flying' : 'is-up'} ${king === i ? 'is-royal' : ''}"
        style="${cardStyle}--deal-delay:${180*i}ms;--card-w:${narrow ? 28 : 42}px">
        <div class="court-card-inner"><div class="court-card-back">月</div>
        <div class="court-card-face">${king === i ? '♛' : '✦'}</div></div></div>` : '';
      const seatStyle = `style="left:${point.left}%;top:${point.top}%;z-index:${point.z};--guest-w:${width}px;--seat-max:${point.maxWidth}%;--seat-height-max:${heightLimit * 280 / 398 * MoonSeats.guestArtScale(avatar)}cqh"`;
      return `<div data-guest="${i}" class="guest ${king === i ? 'is-king' : ''} ${point.row === 'back' ? 'is-back' : ''}" ${seatStyle}>
          ${king === i ? '<span class="guest-crown">♛</span>' : ''}
          <img alt="" src="${art}seat-${avatar}.webp"><span class="guest-name ${king === i ? 'crowned' : ''}" title="${escape(name)}">${escape(name)}${tag}</span>
        </div>${card}`;
    }).join('');
    const pill = !view ? '等待开局' : ({setup:'玩家入座',waiting:'等待发牌',dealing:'正在发牌',revealing:'揭晓国王',ended:'本场结束'}[phase] || chapters[view.chapter - 1]);
    const sub = !view ? `${players.length} 位玩家入座` : `第 ${view.round} 轮 · ${chapters[view.chapter-1]}`;
    // Vacancies belong only to actual online rooms. Never imply that a shared-screen
    // seat can be joined remotely, or that a two-player room has fourteen slots.
    const maxSeats = mode === 'couple' ? 2 : window.partyLimits?.mooncourt?.maxPlayers || 14;
    const openSeats = !view && !options.shared && players.length < 5
      ? Math.min(2, Math.max(0, maxSeats - players.length)) : 0;
    const vacancies = Array.from({ length: openSeats }, (_, i) =>
      `<button class="vacant-seat vacant-seat-${i}" data-action="panel-invite" aria-label="邀请好友加入空座">
        <span aria-hidden="true">＋</span><small>邀请入座</small></button>`).join('');
    const deck = crowded && view?.phase === 'waiting' && view.active
      ? '<button class="book-hit pan-deck" data-action="deal" aria-label="点击中央牌盒发牌"></button>' : '';
    const scene = `<img class="court-art" src="${art}palace-room.webp" alt=""><div class="court-shade"></div>${seats}${vacancies}${deck}`;
    const span = Math.max(820, Math.ceil(players.length / 2) * 129 + 100);
    const seating = crowded ? `<div class="court-pan" role="region" aria-label="宫殿座位，可左右滑动查看" tabindex="0">
      <div class="pan-stage" style="--stage-span:${span}px">${scene}</div></div>` : scene;
    return `<section class="court${dense ? ' is-dense' : players.length % 2 ? ' has-middle' : ''}${crowded ? ' court-pan-layout' : ''}">
      ${seating}
      <header class="palace-mark"><div class="crest" aria-hidden="true">♛</div><div><h1>国王游戏</h1>
        <div class="inscription">KING’S GAME <b>·</b> ${mode === 'couple' ? '双人场' : '经典场'}</div>
        <small>${options.shared ? '同屏轮玩' : '房间号：' + escape(room)}</small></div></header>
      <div class="table-status"><b>✧ ${pill} ✧</b><small>${sub}</small>${crowded ? '<small>← 左右滑动查看全员 →</small><button type="button" data-action="center-court" class="pan-center">回到牌桌</button>' : ''}</div></section>`;

  }

  function setup() {
    const rows = view.players.map((p, i) => {
      if (!canEdit(i)) return '';
      const d = drafts[i];
      return `<div class="seat-row" data-seat="${i}"><button class="face" data-action="avatar" data-seat="${i}" aria-label="更改 ${i+1} 号头像">
        <img alt="" src="${art}face-${d.avatar}.webp"><span aria-hidden="true">换</span></button>
        <input aria-label="${i+1}号昵称" placeholder="${escape(p.name)}" maxlength="12" value="${escape(d.name)}">
        <select aria-label="${i+1}号对席偏好">${[['any','不限'],['m','男生'],['f','女生']].map(([v,t]) =>
          `<option value="${v}" ${d.sex === v ? 'selected' : ''}>${t}</option>`).join('')}</select></div>`;
    }).join('');
    return `<h2>落座庭院</h2><p class="hint">点座位头像，从 9 位庭院角色中选择。昵称须各不相同。</p>
      <div class="seat-list">${rows}</div>${button('setup', '确认入座', 'gold-btn')}`;
  }

  function cards(list, action) {
    return `<div class="cards">${list.map(card => `<button class="decree" data-action="${action}" data-id="${card.id}">
      <small>${tiers[card.tier - 1]} · ${card.mode === 'opposite' ? '异性对席' : card.minPlayers + ' 人起'}</small>
      <h3>${escape(card.title)}</h3><p>${escape(card.text)}</p></button>`).join('')}</div>`;
  }

  function decree() {
    const skip = button('skip', '跳过本轮', 'plain-btn');
    if (view.hand) {
      const draft = sameDecreeRound() ? decreeDraft : null;
      const modes = [['roles', '双人 {A} {B}'], ['opposite', '异性对席 {A} {B}'],
        ['rest', '主角 {A} 和 {其余}'], ['all', '{全员}']];
      const available = new Set(view.customModes || ['roles', 'rest', 'all']);
      const selected = available.has(draft?.mode) ? draft.mode : 'roles';
      const oppositeAvailable = available.has('opposite');
      return `<h2>王室敕令</h2>${cards(view.hand, 'choose')}
        <details ${draft ? 'open' : ''}><summary>自拟任务</summary>
          <select id="custom-mode" aria-label="自拟任务模板"${oppositeAvailable ? '' : ' aria-describedby="custom-mode-hint"'}>${modes.map(([value, label]) =>
            `<option value="${value}" ${selected === value ? 'selected' : ''}${available.has(value) ? '' : ' disabled'}>${label}${available.has(value) ? '' : '（不可用）'}</option>`).join('')}</select>
          ${oppositeAvailable ? '' : '<p id="custom-mode-hint" class="hint">异性对席需要至少一位对席偏好选“男生”、一位选“女生”的玩家；当前座位不满足。</p>'}
          <input id="title" placeholder="题名" maxlength="16" value="${escape(draft?.title ?? '')}">
          <textarea id="text" placeholder="请写入上方所有角色标记" maxlength="180">${escape(draft?.text ?? '')}</textarea>
          ${button('custom', '预览敕令')}</details>
        <details><summary>全部题库</summary>${cards(view.library, 'library')}</details>
        <div class="actions">${button('refresh', '换一组')}${skip}</div>`;
    }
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
    if (view.phase === 'ended') {
      const reason = view.endReason;
      const name = view.players[reason?.seat]?.name;
      const detail = reason?.kind === 'reconnect_expired' ? '重连超时'
        : reason?.kind === 'player_left' ? '已离开房间' : '';
      return '<h2>本场已结束</h2>' + (detail ? '<p>' + escape(name || '一位玩家') + detail +
        '。返回房间后可与剩余玩家重新开局。</p>' : '')
        + button('restart', '返回房间');
    }
    if (view.phase === 'setup') return view.active ? setup() : `等待 ${actor} 入座`;
    if (view.phase === 'waiting') return `<h2>${view.active ? '点击牌堆下方发牌' : '等待 ' + actor + ' 发牌'}</h2>
      ${seat === 0 ? button('end', '结束本场') : ''}`;
    if (view.phase === 'dealing') return '正在发牌…';
    const king = view.players[view.king];
    const banner = `<div class="king-line"><img class="king-face" alt="" src="${art}face-${king.avatar}.webp">♛ ${escape(king.name)}</div>`;
    if (view.phase === 'revealing') return '<h2>揭晓本轮国王</h2>' + banner;
    if (view.phase === 'ceremony' || view.phase === 'handoff' || concealed) {
      return banner + `<h2>${chapters[view.chapter - 1]}</h2><p>${view.shared ? '请把设备交给国王，单独查看。' : '请国王先询问全桌玩家是否愿意继续，再确认查看。'}</p>`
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
    const phase = view?.phase || 'lobby';
    const phaseChanged = phase !== lastPhase;
    if (phaseChanged) { panel = null; lastPhase = phase; }
    if (menu) {
      menu.hidden = !!frozen;
      menu.setAttribute('aria-expanded', String(!!panel));
      const caption = menu.querySelector('.menu-caption');
      if (caption) caption.textContent = view ? '本场' : '设置';
    }
    document.getElementById('connection-banner')?.classList.toggle('joined', true);
    if (!frozen && (!sameDecreeRound() || !['pick', 'confirm', 'handoff'].includes(view.phase))) decreeDraft = null;
    updateRejoinStatus();
    freeze.hidden = !view || frozen || view.phase === 'ended';
    PartyUI.syncBoardSwitch({ socket, game: 'mooncourt', mode, playerCount: roster.length,
      isHost: me.isHost, visible: !options.shared && !frozen });
    const offline = roster.filter(p => !p.connected).map(p => view?.players?.[p.index]?.name || p.name).join('、');
    status.textContent = options.shared ? '同屏轮玩' : `房间 ${room} · 我是 ${seat+1} 号${offline ? ' · 离线 ' + offline : ''}`;
    if (view?.phase === 'setup' && view.active) {
      if (!drafts) drafts = view.players.map(p => ({ avatar: p.avatar, name: '', sex: 'any' }));
    } else if (!frozen) closeDrafts();
    else closePicker();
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
    const preview = drafts && view?.phase === 'setup' && view.active
      ? players.map((p, i) => canEdit(i) ? { ...p, ...drafts[i], name: drafts[i].name.trim() || p.name } : p)
      : players;
    const needsTurn = !!view && !['waiting','dealing','revealing','setup'].includes(phase);
    const needsProfile = phase === 'setup' && view.active;
    const show = !!panel || needsTurn || needsProfile;
    const inner = !show ? '' : panel === 'invite' && !options.shared && !view ? invitation()
      : view ? play(me) + log : lobby(me);
    const modal = inner.includes('class="overlay"');
    const canClose = !needsTurn && !needsProfile;
    // Preserve the two independent scroll areas when roster or profile state changes.
    const oldGallery = board.querySelector?.('.court-pan');
    const galleryScroll = oldGallery?.scrollLeft ?? null;
    const sheetScroll = oldGallery && !phaseChanged ? board.querySelector?.('.royal-sheet')?.scrollTop ?? 0 : 0;
    board.innerHTML = court(preview) + roomHud(me, players) + (show ? `<aside class="side royal-sheet${modal ? ' has-modal' : ''}" id="room-details" aria-label="房间面板">
      ${canClose ? button('panel-close','关闭','sheet-close pill-btn') : ''}${inner}</aside>` : '');
    const gallery = board.querySelector?.('.court-pan');
    if (gallery) {
      gallery.scrollLeft = galleryScroll ?? (gallery.scrollWidth - gallery.clientWidth) / 2;
      const sheet = board.querySelector?.('.royal-sheet');
      if (sheet) sheet.scrollTop = sheetScroll;
      // The newly revealed king is public; bring that seat into the scrollable gallery.
      if (phaseChanged && phase === 'revealing' && Number.isInteger(view.king)) {
        gallery.querySelector?.(`[data-guest="${view.king}"]`)?.scrollIntoView?.({ block: 'nearest', inline: 'nearest' });
      }
    }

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

  board.oninput = event => {
    rememberDecreeField(event.target);
    const row = event.target.closest('.seat-row');
    if (!row || !canEdit(Number(row.dataset.seat))) return;
    const i = Number(row.dataset.seat);
    if (event.target.matches('input')) {
      drafts[i].name = event.target.value;
      board.querySelector(`[data-guest="${i}"] .guest-name`).textContent = event.target.value.trim() || view.players[i].name;
    }
  };
  board.onchange = event => {
    rememberDecreeField(event.target);
    const row = event.target.closest('.seat-row');
    if (row && canEdit(Number(row.dataset.seat)) && event.target.matches('select')) drafts[Number(row.dataset.seat)].sex = event.target.value;
    const key = event.target.dataset.option;
    if (key) send('set_option', { key, value: key === 'autoDraw' ? event.target.value === '1' : Number(event.target.value) });
  };

  freeze.onclick = () => send('game_move', { action: 'freeze', revision: view.revision });
  board.onclick = event => {
    const target = event.target.closest('[data-action]');
    if (!target) return;
    const { action, id } = target.dataset;
    if (action === 'center-court') {
      const stage = board.querySelector('.court-pan');
      if (stage) stage.scrollLeft = (stage.scrollWidth - stage.clientWidth) / 2;
      return;
    }
    if (action.startsWith('panel-')) return setPanel(action === 'panel-close' ? null : action.slice(6));
    if (action === 'code') return copy(room, '房号');
    if (action === 'invite') return invite();
    if (action === 'avatar') return openPicker(Number(target.dataset.seat));
    if (action.startsWith('remove-')) return send('kick_player', { playerIndex: Number(action.slice(7)) });
    if (action === 'ready') return send('player_ready');
    if (action === 'start') return send('start_game');
    if (action === 'restart') return send('return_to_room', !localEntry && !options.shared ? { personal: true } : undefined);
    if (action === 'show') {
      concealed = false;
      return render();
    }
    const move = { action, revision: view.revision, id };
    if (action === 'setup') {
      move.profiles = drafts.filter((_, i) => canEdit(i));
    }
    if (action === 'custom') {
      move.title = document.getElementById('title').value;
      move.text = document.getElementById('text').value;
      move.mode = document.getElementById('custom-mode').value;
    }
    send('game_move', move);
  };

  function clear(message) {
    closeDrafts();
    panel = null; lastPhase = null;
    if (menu) menu.hidden = true;
    document.getElementById('connection-banner')?.classList.toggle('joined', false);
    decreeDraft = null;
    rejoinDeadlines = [];
    board.replaceChildren();
    view = null;
    roster = [];
    options = {};
    updateRejoinStatus();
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
    if (!socket || socket.readyState !== WebSocket.OPEN) return;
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
    if (localEntry || PartyUI.redirecting || stopped || (socket && socket.readyState < WebSocket.CLOSING)) return;
    clearTimeout(retry);
    let token;
    try { token = sessionStorage.getItem('mooncourt-' + room); } catch {}
    if (room !== null && (!/^\d{6}$/.test(room) || !token)) return clear('座位已失效，请返回大厅。');
    let joined = false;
    socket = new WebSocket((location.protocol === 'https:' ? 'wss://' : 'ws://') + location.host);
    PartyUI.bindResultRoom?.(socket, true);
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
      if (msg.players) setRoster(msg.players);
      if (msg.options) options = msg.options;
      if (msg.type === 'player_index_updated') seat = msg.playerIndex;
      if (msg.type === 'host_changed') roster = roster.map(p => ({ ...p, isHost: p.index === msg.hostIndex }));
      if (msg.phase === 'lobby') view = null;
      if (msg.state) {
        view = msg.state;
        concealed = !!((concealed || document.hidden) && (view.hand || view.phase === 'confirm'));
      }
      if (msg.players || msg.state || msg.options || ['host_changed', 'player_index_updated'].includes(msg.type)) render();
    };
    socket.onclose = () => {
      clear(view && view.phase !== 'ended' ? '连接中断，正在重连…（游戏座位约保留 2 分钟）' : '连接中断，正在重连…');
      if (!stopped) retry = setTimeout(connect, 1200);
    };
  }

  function hide() {
    if (view?.hand || view?.phase === 'confirm') {
      concealed = true;
      render();
    }
  }
  // Re-position seats when the device changes between portrait and landscape,
  // without rebuilding the form during a keyboard/viewport height change.
  window.matchMedia?.('(max-width: 860px)').addEventListener?.('change', render);
  window.addEventListener('online', connect);
  window.addEventListener('blur', hide);
  window.addEventListener('pagehide', hide);
  document.addEventListener('visibilitychange', () => document.hidden ? hide() : connect());
  if (localEntry) {
    // GNLocalBoard persists each accepted move and conceals private cards on restore.
    PartyUI.guardLocalLobbyExit?.(() => view && view.phase !== 'ended');
    leave.href = PartyMode.withMode('/', mode);
    try {
      localBoard = GNLocalBoard.open('mooncourt', mode, next => {
        seat = next.seat;
        options = next.options;
        setRoster(next.players);
        view = next.state;
        concealed = !!((next.restored || concealed || document.hidden) && (view?.hand || view?.phase === 'confirm'));
        PartyUI.end();
        render();
        if (next.error) PartyUI.notice('操作无效，请检查昵称、角色标记或当前回合。');
      });
      localBoard.start();
    } catch {
      PartyUI.end();
      status.textContent = '游戏加载失败，请刷新页面重试。';
    }
  } else {
    PartyUI.enterRoom();
    connect();
  }
})();
