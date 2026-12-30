(() => {
  const game = CoupleMono;
  const root = document.getElementById('board');
  const status = document.getElementById('status');
  const freeze = document.getElementById('freeze');
  const roomId = new URLSearchParams(location.search).get('room');
  let activeMode = typeof PartyMode !== 'undefined' ? PartyMode.readMode() : 'swap';
  const tokenKey = 'couplemono-' + roomId;
  const categories = {
    flirt: '调情', roleplay: '角色扮演', fantasy: '幻想', task: '任务', truth: '真心话', reward_penalty: '彩头'
  };
  let table, view, seat, socket, clock, pending;
  let revealed = false;
  let selectedRounds = 20;
  let draft = null;

  function escape(value) {
    return String(value).replaceAll('&', '&amp;').replaceAll('<', '&lt;')
      .replaceAll('>', '&gt;').replaceAll('"', '&quot;');
  }

  function gameTitle() {
    return activeMode === 'couple' ? '心动大富翁' : '派对大富翁';
  }

  function syncTitle() {
    if (typeof document === 'undefined') return;
    if (activeMode === 'couple' && typeof PartyMode !== 'undefined') {
      PartyMode.applyDocumentTitle('couplemono', activeMode);
      return;
    }
    const title = gameTitle();
    document.title = title + ' | 烛光小聚';
    const navTitle = document.querySelector?.('nav strong');
    if (navTitle) navTitle.textContent = title;
  }

  const houseSvg = '<svg class="tile-house" viewBox="0 0 16 16" fill="currentColor" aria-hidden="true"><path d="M8 2.2 2 7.2h1.6V13.5h8.8V7.2H14L8 2.2Z"/></svg>';
  const assetHouseSvg = '<svg class="asset-icon" viewBox="0 0 16 16" fill="currentColor" aria-hidden="true"><path d="M8 2.2 2 7.2h1.6V13.5h8.8V7.2H14L8 2.2Z"/></svg>';
  const eventIcons = {
    start: '<svg class="tile-svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 12h13"/><path d="m13 6 6 6-6 6"/></svg>',
    chance: '<svg class="tile-svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 3 20 12 12 21 4 12 12 3Z"/><circle cx="12" cy="12" r="2.2"/></svg>',
    task: '<svg class="tile-svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 19.5s-6.5-4.2-6.5-8.9A3.8 3.8 0 0 1 12 7.8a3.8 3.8 0 0 1 6.5 2.8c0 4.7-6.5 8.9-6.5 8.9Z"/></svg>',
    focus: '<svg class="tile-svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M2.5 12s3.5-6 9.5-6 9.5 6 9.5 6-3.5 6-9.5 6-9.5-6-9.5-6Z"/><circle cx="12" cy="12" r="2.6"/></svg>',
    rest: '<svg class="tile-svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 9h10v5a5 5 0 0 1-10 0V9Z"/><path d="M15 10h2.2a2.2 2.2 0 1 1 0 4.4H15"/><path d="M6 19.5h10"/></svg>',
  };

  function dieFace(value) {
    const pipMap = {
      1: [[24, 24]],
      2: [[34, 14], [14, 34]],
      3: [[34, 14], [24, 24], [14, 34]],
      4: [[14, 14], [34, 14], [14, 34], [34, 34]],
      5: [[14, 14], [34, 14], [24, 24], [14, 34], [34, 34]],
      6: [[14, 14], [34, 14], [14, 24], [34, 24], [14, 34], [34, 34]],
    };
    const pips = pipMap[value] || pipMap[5];
    const idle = !pipMap[value];
    const accent = value === 1 || value === 4;
    const r = value === 1 ? 5.2 : 3.7;
    return `<div class="die die-face${idle ? ' is-idle' : ''}" data-die="${value || 0}" aria-label="${value ? '骰子 ' + value + ' 点' : '待掷骰'}">
      <svg class="die-svg" viewBox="0 0 48 48" aria-hidden="true">
        <rect class="die-body" x="3" y="3" width="42" height="42" rx="10"/>
        ${pips.map(([cx, cy]) => `<circle class="die-pip${accent ? ' is-accent' : ''}" cx="${cx}" cy="${cy}" r="${r}"/>`).join('')}
      </svg>
    </div>`;
  }

  function random(count) {
    return Math.floor(Math.random() * count);
  }

  function button(action, title, disabled = false, target = '') {
    return `<button data-action="${action}" data-target="${target}" ${disabled ? 'disabled' : ''}>${title}</button>`;
  }

  function marker(p) {
    return `<b class="piece color${game.colors.indexOf(p.color)}">${p.index + 1}</b>`;
  }

  function roster() {
    const lobby = ['lobby', 'consent'].includes(view.phase);
    return `<div class="roster">${view.players.map(p => {
      const controls = roomId && seat === view.host && seat !== p.index && view.phase !== 'moving';
      const isTurn = !lobby && p.index === view.currentPlayer;
      const props = game.properties(view, p.index);
      const deedDots = props.length
        ? `<span class="asset-dots" aria-hidden="true">${props.map(pos => `<i class="deed-dot group${game.board[pos].group}"></i>`).join('')}</span>`
        : '';
      return `<div class="player asset-card ${isTurn ? 'active' : ''}">
        <div class="asset-head">
          <span class="asset-id">${PartyUI.avatar(p.index, p.name)} ${marker(p)} <b class="asset-name">${escape(p.name)}</b></span>
          <span class="asset-tags">
            ${isTurn ? '<em class="asset-turn-pill">当前回合</em>' : ''}
            ${p.focus && !lobby ? '<em class="asset-flag">焦点</em>' : ''}
            ${seat === p.index && roomId ? '<em class="asset-flag">我</em>' : ''}
            ${view.host === p.index ? '<em class="asset-flag">房主</em>' : ''}
            ${p.connected ? '' : '<em class="asset-flag is-off">重连中</em>'}
          </span>
        </div>
        ${lobby
          ? `<strong class="asset-lobby-status">${p.ready ? '已确认' : '待确认'}</strong>`
          : `<div class="asset-metrics">
              <span class="asset-bill"><small>筹码</small><strong>¥${p.chips}</strong></span>
              <span class="asset-deeds"><small>地产</small><strong>${assetHouseSvg}${props.length}</strong>${deedDots}</span>
              <span class="asset-hearts"><small>心动</small><strong>♥ ${p.points}</strong></span>
            </div>`}
        ${controls ? `<details class="asset-admin"><summary>管理</summary>${button('transfer', '移交房主', !p.connected, p.index)}
          ${button('kick', '移出房间', false, p.index)}</details>` : ''}
      </div>`;
    }).join('')}</div>`;
  }

  function boundaries(p, setup) {
    const values = draft || view.mine || { level: 3, disabled: [] };
    const names = activeMode === 'couple'
      ? { 吃醋: '语言吃醋 / 嫉妒', 接触: '轻度肢体接触', 代入: '虚拟角色扮演' }
      : { 吃醋: '语言吃醋 / 嫉妒', 接触: '轻度肢体接触', 代入: '第三方 / 虚拟角色代入' };
    return `<section id="limits">
      ${setup ? `<h2>${escape(p.name)} · 个人设置</h2>
        <div class="row"><label>昵称 / 代称<input id="nickname" maxlength="12" value="${escape(values.name ?? p.name)}"></label>
        <label>棋子<select id="color">${game.colors.map(color => {
          return `<option ${color === (values.color || p.color) ? 'selected' : ''}>${color}</option>`;
        }).join('')}</select></label></div>` : '<h2>调整我的边界</h2>'}
      <label>个人强度上限<select id="level">${['破冰轻暧昧', '情绪升温', '高张力幻想'].map((title, i) =>
        `<option value="${i + 1}" ${values.level === i + 1 ? 'selected' : ''}>L${i + 1} · ${title}</option>`).join('')}</select></label>
      <p>仅勾选愿意接受的内容。未选标签全桌禁用，强度取全桌最低值。</p>
      <div class="gn-chip-grid">${game.tags.map(tag => `<label class="check"><input type="checkbox" data-tag="${tag}"
        ${values.disabled.includes(tag) ? '' : 'checked'}>${names[tag] || tag}</label>`).join('')}</div>
      ${setup ? button('consent', '保存我的设置') : button('adjust', '保存并结束回合')}
    </section>`;
  }

  function readLimits() {
    return {
      name: root.querySelector('#nickname')?.value.trim(),
      color: root.querySelector('#color')?.value,
      level: +root.querySelector('#level').value,
      disabled: Array.from(root.querySelectorAll('[data-tag]:not(:checked)'), input => input.dataset.tag)
    };
  }

  function lobby() {
    const me = game.player(view, seat);
    const ready = view.players.length >= 2 && view.players.every(p => p.connected);
    return `<section><h1>${roomId ? '房间 ' + escape(roomId) + ' · ' + PartyUI.range('couplemono') : '同屏传机'}</h1>
      ${roomId ? `<div class="row">${button('invite', '复制邀请链接')}
        ${seat === view.host ? button('lock', view.locked ? '解锁房间' : '锁定房间') : ''}</div>` : ''}
      <p>每人 1000 筹码，绕行起点 +200。同组集齐三处，心动 +30，租金翻倍。互动先征得同意。</p>
      ${roster()}</section>
      <details><summary>自定义昵称与边界（可选）</summary>${boundaries(me, true)}</details>
      ${seat === view.host ? `<section><label>轮数<select id="rounds">${game.rounds.map(n =>
        `<option ${selectedRounds === n ? 'selected' : ''}>${n}</option>`).join('')}</select></label>
        ${button('start', ready ? '开始本局' : '等待至少两人到齐', !ready)}</section>` :
        '<p>等待房主开局</p>'}`;
  }

  let selectedTile = null;
  const events = {
    start: ['起点', '经过或停留获得 200 筹码'],
    chance: ['幻想事件', '抽取幻想、角色扮演或奖惩卡'],
    task: ['真心事件', '抽取真心话或任务卡'],
    focus: ['焦点席', '下一回合停走，可点评一次'],
    rest: ['休息站', '恢复 100 筹码或调整个人边界']
  };

  function tileDetails() {
    if (selectedTile === null) return '';
    const tile = game.board[selectedTile];
    const owner = game.player(view, view.owners[selectedTile] ?? -1);
    const [type, effect] = events[tile.type] || [
      game.groups[tile.group].name + '地产',
      `购入 ${tile.price} 筹码，基础租金 ${tile.rent}，集齐同组租金翻倍，可互动抵租（最高 L${tile.level}）`
    ];
    return `<section><h2>${tile.name} · ${type}</h2><p>效果 · ${effect}</p>
      <p>归属 · ${owner ? escape(owner.name) : tile.price ? '未购入' : '公共格'}</p>
      <button data-tile="">关闭详情</button></section>`;
  }

  function tileAt(tile, i) {
    const row = i <= 6 ? 1 : i <= 12 ? i - 5 : i <= 18 ? 7 : 25 - i;
    const col = i <= 6 ? i + 1 : i <= 12 ? 7 : i <= 18 ? 19 - i : 1;
    const owner = game.player(view, view.owners[i] ?? -1);
    const here = view.players.filter(p => p.position === i);
    const isCorner = i % 6 === 0;
    const isSite = tile.type === 'site';
    const isCurrent = here.some(p => p.index === view.currentPlayer);
    const ownerColor = owner ? game.colors.indexOf(owner.color) : -1;
    const classes = [
      'tile',
      isSite ? `tile-deed group${tile.group}` : `tile-event tile-${tile.type}`,
      isCorner ? 'tile-corner' : '',
      owner ? 'tile-owned' : '',
      isCurrent ? 'lit tile-current' : '',
    ].filter(Boolean).join(' ');
    const subLabels = { start: 'GO +200', focus: '停一轮', task: '抽卡', chance: '事件', rest: '+100' };
    const inner = isSite
      ? `<span class="tile-band" aria-hidden="true"></span>
        <span class="tile-body">
          <span class="tile-name">${tile.name}</span>
          ${owner
            ? `<span class="tile-foot"><span class="tile-owner color${ownerColor}" title="地主：${escape(owner.name)}">${houseSvg}</span><small class="tile-rent">租${tile.rent}</small></span>`
            : `<span class="tile-foot"><small class="tile-price">¥${tile.price}</small></span>`}
        </span>`
      : `<span class="tile-badge" aria-hidden="true">${eventIcons[tile.type] || ''}</span>
        <span class="tile-name">${tile.name}</span>
        <small class="tile-sub">${subLabels[tile.type] || ''}</small>`;
    return `<button data-tile="${i}" aria-expanded="${selectedTile === i}" class="${classes}"
        style="grid-area:${row}/${col}">
      ${inner}
      ${here.length ? `<span class="tokens">${here.map(marker).join('')}</span>` : ''}</button>`;
  }

  function resolve(p) {
    const tile = game.board[p.position];
    const owner = game.player(view, view.owners[p.position] ?? -1);
    if (tile.type === 'rest') {
      return button('recover', '休息 · 恢复 100 筹码') +
        `<details><summary>或调整个人标签</summary>${boundaries(p, false)}</details>`;
    }
    const title = `<h2>${game.groups[tile.group].name} · ${tile.name}</h2>`;
    if (!owner) return title + `<p>基础租金 ${tile.rent} · 互动上限 L${tile.level}</p>
      <div class="row">${button('buy', '购入 ' + tile.price, p.chips < tile.price)}${button('pass', '放弃')}</div>`;
    const cost = game.rent(view);
    return title + `<p>地主 · ${escape(owner.name)}</p>
      ${button('pay', '支付租金 ' + cost, p.chips < cost)}
      ${button('interact', '抽互动卡抵租 · 最高 L' + tile.level)}
      ${p.chips < cost ? button('gentle', '温和卡抵租 · L1') + game.properties(view, seat).map(i =>
        button('cede', '让渡' + game.board[i].name + '抵租', false, i)).join('') : ''}`;
  }

  function reviews() {
    return view.players.filter(p => p.focus && !p.reviewed && (table || p.index === seat)).map(p =>
      button('review', escape(p.name) + ' · 已口头点评 +50', false, p.index)).join('');
  }

  function cardPanel(p) {
    if (!view.card) return reviews() || '<p>等待 ' + escape(p.name) + ' 处理私密卡</p>';
    if (!revealed) return `<aside><section><h2>私密抽卡</h2>
      <p>${roomId ? '请确认周围环境适合查看。' : '请其他人移开视线，把设备交给 ' + escape(p.name) + '。'}</p>
      ${button('show', '确认我是 ' + escape(p.name))}${button('skip', '直接跳过')}${reviews()}</section></aside>`;
    const c = view.card;
    const target = { all: '全桌', self: '自己', virtual: '虚构角色' }[c.target] || game.player(view, c.recipient)?.name;
    return `<aside><section><small>L${c.level} · ${categories[c.category]} · ${escape(target)}</small>
      <h2>${c.title}</h2><p>${c.text}</p>
      <small>双方愿意再互动 · 心动 +${c.points}${c.chips ? ' · 筹码 +' + c.chips : ''}</small>
      ${button('complete', '自愿完成')}${button('skip', c.skipText)}
      ${button('lower', c.level === 1 ? '换一张低强度卡 · 已是 L1' : '换一张低强度卡')}
      ${table && reviews() ? button('hide', '遮住卡片，交给焦点席点评') : ''}</section></aside>`;
  }

  function play() {
    const p = game.player(view);
    const mine = seat === p.index;
    const phase = { rolling: '掷骰', moving: '移动中', resolving: '选择落点操作', card: '处理私密卡' }[view.phase];
    const myProps = game.properties(view, p.index).length;
    let controls = '';
    if (view.phase === 'card') controls = cardPanel(p);
    else if (mine && view.phase === 'resolving') controls = resolve(p);
    else controls = button('roll', mine ? phase : '等待 ' + escape(p.name) + ' · ' + phase, !mine || view.phase !== 'rolling');
    return `<div class="ring">${game.board.map(tileAt).join('')}
      <div class="center">
        <div class="center-header"><small class="center-round">第 ${view.round} / ${view.rounds} 轮</small></div>
        <div class="center-brand"><strong class="center-title">${gameTitle()}</strong></div>
        <div class="center-main">
          ${dieFace(view.die)}
          <div class="center-turn">
            <strong class="center-player">${PartyUI.avatarLabel(p.index, p.name, `${marker(p)} ${escape(p.name)}`)}</strong>
            <div class="center-chips"><span>筹码 <b>¥${p.chips}</b></span><span>地产 <b>${myProps}</b></span></div>
            <b class="center-phase">${p.connected ? (mine ? '' : '等待对方 · ') + phase : '等待重连'}</b>
          </div>
        </div>
        ${view.notice ? `<small class="center-notice">${escape(view.notice)}</small>` : ''}
      </div></div>
      <div id="tileDetails" aria-live="polite">${tileDetails()}</div>
      <section class="actions">${controls}</section><section class="roster-wrap">${roster()}</section>`;
  }

  function results() {
    return `<h1>今晚的心动收藏</h1><p>感谢彼此陪伴。总分 = 心动值 + 筹码每 10 折 1 分 + 地产原价</p>
      ${game.ranking(view).map((p, i) => `<section><h2>第 ${i + 1} 名 · ${PartyUI.avatarLabel(p.index, p.name, `${escape(p.name)} · ${p.score} 分`)}</h2>
        <strong>${p.title}</strong><p>心动 ${p.points} · 筹码 ${p.chips} · 地产 ${p.value}</p>
        ${p.sites.map(pos => game.board[pos].name).join(' · ') || '轻装旅行'}</section>`).join('')}`;
  }

  function render() {
    const frozen = view.phase === 'freeze';
    freeze.disabled = false;
    freeze.hidden = frozen || view.phase === 'finished';
    document.querySelector('nav a').hidden = frozen;
    if (frozen) {
      revealed = false;
      root.innerHTML = `<section><h1>已暂停</h1><p>请先确认大家愿意继续。由触发者或房主恢复。</p>
        ${button('resume', '恢复', roomId && seat !== view.by && seat !== view.host)}
        ${button('end', '结束本局')}</section>`;
    } else if (view.phase === 'finished') root.innerHTML = results();
    else if (['lobby', 'consent'].includes(view.phase)) root.innerHTML = lobby();
    else root.innerHTML = play();
  }

  function localRender() {
    clearTimeout(clock);
    if (table.phase === 'consent') seat = table.players.find(p => !p.ready)?.index ?? table.host;
    else if (table.phase === 'freeze') seat = table.by;
    else seat = table.currentPlayer;
    view = game.playerView(table, seat);
    render();
    if (table.phase === 'moving') {
      clock = setTimeout(() => {
        table = game.step(table, random);
        localRender();
      }, 260);
    }
  }

  function send(action, fields = {}) {
    const move = { action, revision: view.revision, freezeEpoch: view.freezeEpoch, ...fields };
    status.textContent = '';
    revealed = false;
    if (table) {
      const actor = action === 'review' ? fields.target : seat;
      if (action === 'review') delete move.target;
      const next = game.handleMove(table, actor, move, random);
      if (!next) {
        status.textContent = '请检查本次选择。';
        return;
      }
      table = next;
      draft = null;
      localRender();
    } else {
      if (socket.readyState !== WebSocket.OPEN || (pending && action !== 'freeze')) return;
      pending = action;
      root.querySelectorAll('button').forEach(b => b.disabled = true);
      if (action === 'freeze') {
        freeze.disabled = true;
        root.replaceChildren();
      }
      status.textContent = '同步中…';
      socket.send(JSON.stringify({ type: 'game_move', data: move }));
    }
  }

  async function copyInvite() {
    let url = location.origin + '/join/' + roomId;
    try {
      const response = await fetch('/api/share-url?room=' + roomId);
      url = (await response.json()).url || url;
      if (typeof PartyMode !== 'undefined') url = PartyMode.withMode(url, activeMode);
      await navigator.clipboard.writeText(url);
      status.textContent = '已复制邀请链接';
    } catch {
      if (typeof PartyMode !== 'undefined') url = PartyMode.withMode(url, activeMode);
      window.prompt('复制邀请链接', url);
    }
  }

  root.oninput = event => {
    if (event.target.id === 'rounds') selectedRounds = +event.target.value;
    if (event.target.closest('#limits')) draft = readLimits();
  };
  root.onclick = event => {
    const tile = event.target.closest('[data-tile]');
    if (tile) {
      const index = tile.dataset.tile;
      selectedTile = index === '' || Number(index) === selectedTile ? null : Number(index);
      for (const cell of root.querySelectorAll('.tile')) {
        cell.setAttribute('aria-expanded', String(Number(cell.dataset.tile) === selectedTile));
      }
      root.querySelector('#tileDetails').innerHTML = tileDetails();
      return;
    }
    const control = event.target.closest('[data-action]');
    if (!control || control.disabled) return;
    const { action, target } = control.dataset;
    if (action === 'setup') {
      table = game.createState();
      table._mode = activeMode;
      const count = +root.querySelector('#count').value;
      const roundsVal = +root.querySelector('#setupRounds')?.value || selectedRounds;
      const levelVal = +root.querySelector('#setupLevel')?.value || 3;
      const disabled = Array.from(root.querySelectorAll('[data-setup-tag]:not(:checked)'), input => input.dataset.setupTag);
      selectedRounds = roundsVal;
      for (let i = 0; i < count; i++) game.addSeat(table, i);
      const started = game.handleMove(table, 0, {
        action: 'start', revision: table.revision, freezeEpoch: table.freezeEpoch,
        rounds: roundsVal, level: levelVal, disabled
      }, random);
      if (started) table = started;
      return localRender();
    }
    if (action === 'invite') return copyInvite();
    if (action === 'hide') return conceal();
    if (action === 'show') {
      revealed = true;
      return render();
    }
    if (action === 'consent' || action === 'adjust') {
      const values = readLimits();
      if (action === 'consent' && !values.name) {
        status.textContent = '请填写代称。';
        return;
      }
      if (action === 'adjust') return send(action, { level: values.level, disabled: values.disabled });
      return send(action, values);
    }
    if (roomId && action === 'start' && !PartyUI.begin('正在开局')) return;
    if (action === 'start') return send(action, { rounds: selectedRounds });
    if (action === 'cede') return send(action, { site: +target });
    if (action === 'review' && roomId) return send(action);
    send(action, target === '' ? {} : { target: +target });
  };
  freeze.onclick = () => send('freeze');

  function conceal() {
    if (!revealed) return;
    revealed = false;
    render();
  }
  window.addEventListener('pagehide', conceal);
  window.addEventListener('blur', conceal);
  document.addEventListener('visibilitychange', conceal);

  let retryTimer = null;
  let hasJoinedOnce = false;
  function scheduleReconnect() {
    if (retryTimer && typeof clearTimeout === 'function') clearTimeout(retryTimer);
    retryTimer = setTimeout(connect, 1200);
  }
  function connect() {
    if (PartyUI.redirecting) return;
    if (retryTimer && typeof clearTimeout === 'function') clearTimeout(retryTimer);
    retryTimer = null;
    if (socket && (socket.readyState === WebSocket.CONNECTING || socket.readyState === WebSocket.OPEN)) return;
    let resumeToken;
    try { resumeToken = sessionStorage.getItem(tokenKey); } catch {}
    if (!resumeToken) {
      status.textContent = '无法恢复座位，请检查会话存储。';
      return;
    }
    status.textContent = hasJoinedOnce ? '连接中断，正在重连…' : '座位重连中…';
    const protocol = location.protocol === 'https:' ? 'wss://' : 'ws://';
    socket = new WebSocket(protocol + location.host);
    let joined = false;
    PartyUI.bindBoard(socket, 'couplemono', roomId, { reconnecting: hasJoinedOnce });
    socket.onopen = () => socket.send(JSON.stringify({ type: 'join_room', data: { roomId, resumeToken, game: 'couplemono' } }));
    socket.onmessage = event => {
      const msg = JSON.parse(event.data);
      if (msg.type === 'kicked' || msg.type === 'seat_replaced' || (msg.type === 'error' && !joined)) {
        if (msg.type !== 'seat_replaced') sessionStorage.removeItem(tokenKey);
        socket.onclose = null;
        socket.close();
        root.replaceChildren();
        freeze.hidden = true;
        document.querySelector('nav a').hidden = false;
        status.textContent = msg.type === 'seat_replaced' ? '座位已在另一页面恢复' :
          msg.type === 'kicked' ? '已被移出房间' : '座位已失效，请返回大厅。';
        return;
      }
      if (msg.type === 'error') {
        pending = null;
        status.textContent = msg.message;
        return render();
      }
      if (msg.type === 'room_joined') {
        seat = msg.playerIndex;
        joined = true;
        hasJoinedOnce = true;
        if (typeof PartyMode !== 'undefined' && PartyMode.isValid(msg.mode)) {
          activeMode = msg.mode;
          PartyMode.syncUrl(activeMode);
          syncTitle();
        }
      } else if (msg.type !== 'game_state') return;
      if (pending === 'freeze' && !['freeze', 'finished'].includes(msg.state.phase)) return;
      if (view?.card?.id !== msg.state.card?.id) revealed = false;
      view = msg.state;
      if (!['consent', 'lobby', 'resolving', 'freeze'].includes(view.phase)) draft = null;
      if (pending === 'consent' && view.players?.some(p => p.index === seat && p.ready)) draft = null;
      pending = null;
      status.textContent = '';
      PartyUI.syncBoardSwitch?.({
        socket,
        game: 'couplemono',
        mode: activeMode,
        playerCount: view.players?.length || 2,
        isHost: view.host === seat,
        visible: view.phase !== 'freeze',
      });
      render();
    };
    socket.onclose = () => {
      pending = null;
      view = null;
      root.replaceChildren();
      revealed = false;
      freeze.hidden = true;
      status.textContent = '连接中断，正在重连…';
      scheduleReconnect();
    };
  }
  if (roomId) {
    window.addEventListener('online', connect);
    document.addEventListener('visibilitychange', () => { if (!document.hidden) connect(); });
  }

  syncTitle();
  if (roomId) connect();
  else root.innerHTML = `<section><h1>心动大富翁</h1>
    <p>每人 1000 筹码，绕行起点 +200。同组集齐三处，心动 +30，租金翻倍。任何互动均可跳过。</p>
    <label>人数<select id="count">${(activeMode === 'couple' ? [2] : [2, 3, 4]).map(n => `<option>${n}</option>`).join('')}</select></label>
    <label>轮数<select id="setupRounds">${game.rounds.map(n =>
      `<option ${selectedRounds === n ? 'selected' : ''}>${n}</option>`).join('')}</select></label>
    <label>强度上限<select id="setupLevel">${['破冰轻暧昧', '情绪升温', '高张力幻想'].map((title, i) =>
      `<option value="${i + 1}" ${i === 2 ? 'selected' : ''}>L${i + 1} · ${title}</option>`).join('')}</select></label>
    <div class="gn-chip-grid">${game.tags.map(tag => `<label class="check"><input type="checkbox" data-setup-tag="${tag}" checked>${tag}</label>`).join('')}</div>
    ${button('setup', '开始本局')}</section>`;
})();
