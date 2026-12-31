(() => {
  const rules = PartyLudo;
  const local = document.getElementById('localFlight');
  const colors = ['#1673ff', '#ef254d', '#009d6b', '#ff9900'];
  const symbols = ['▲', '●', '◆', '■'];
  const pips = [[5], [1, 9], [1, 5, 9], [1, 3, 7, 9], [1, 3, 5, 7, 9], [1, 3, 4, 6, 7, 9]];
  const rollDuration = 400;
  const roles = Object.keys(rules.roles);
  const stepArrow = (from, to) => {
    const dr = to[0] - from[0];
    const dc = to[1] - from[1];
    if (dc > 0) return '→';
    if (dc < 0) return '←';
    if (dr > 0) return '↓';
    return '↑';
  };
  const starts = new Map(rules.paths.map((path, seat) =>
    [rules.ring.indexOf(path[1]), { seat, arrow: stepArrow(path[1], path[2]) }]
  ));
  const escape = value => String(value).replaceAll('&', '&amp;').replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;').replaceAll('"', '&quot;');
  function currentMode() {
    const online = !local && window.roomCommon?.mode;
    if (online === 'couple' || online === 'swap') return online;
    return typeof PartyMode !== 'undefined' ? PartyMode.readMode() : 'swap';
  }
  const key = currentMode() === 'couple' ? 'gn.partyLudo.couple.v1' : 'gn.partyLudo.v1';
  let root, state, me, library, animation, lastRoll, lastFace, loading, pendingResult, dismissedRoll;
  let autoTimer, pinnedRoll;
  let autoFly = true;
  try { autoFly = localStorage.getItem(key + '.auto') !== 'off'; } catch {}
  let armedItem = null;
  let frozen = false;
  let pauseCondition = null;
  let settings = { count: currentMode() === 'couple' ? 2 : 3, seats: [], edits: [] };
  const freezeBtn = local ? document.getElementById('localFreeze') : null;
  const pauseModal = local ? document.getElementById('localPause') : null;
  const hasLocalPause = !!(local && freezeBtn && pauseModal && freezeBtn !== local && pauseModal !== local);

  function seatTag(i, rawName) {
    const label = rawName || state?.players?.[i]?.config?.name || settings.seats?.[i]?.name || ('玩家' + (i + 1));
    return (i + 1) + '号·' + label;
  }

  function save() {
    if (!local) return;
    settings.pause = frozen ? { frozen: true, condition: pauseCondition || 'explicit_resume' } : null;
    try {
      localStorage.setItem(key, JSON.stringify({ ...settings, state }));
    } catch {
      PartyUI.dialog('飞行棋', '本机无法保存，请检查浏览器存储空间。');
    }
  }

  function syncLocalPause(showModal = false) {
    if (!local) return;
    const surface = root?.querySelector?.('.pl-board, .pl-setup');
    if (surface && surface !== root) surface.inert = frozen;
    if (frozen) {
      clearTimeout(animation);
      clearTimeout(autoTimer);
      root?.querySelectorAll?.('.pl-dialog')?.forEach?.(modal => modal.remove());
      dismissedRoll = null;
      if (showModal && hasLocalPause && !pauseModal.open && typeof pauseModal.showModal === 'function') {
        pauseModal.showModal();
      }
    }
  }

  function setFrozen(nextFrozen, persist = true) {
    // A saved board can coexist with the setup editor. Only the visible
    // running board can be paused; pause is never an implicit resume action.
    if (!local || (nextFrozen && (settings.configuring || state?.phase !== 'play' || state.winner !== null))) return;
    frozen = !!nextFrozen;
    pauseCondition = frozen ? 'explicit_resume' : null;
    if (persist) save();
    if (frozen) {
      syncLocalPause(true);
      if (root && state?.phase === 'play') board();
    } else if (root && state?.phase === 'play') {
      board();
    } else if (root && state?.phase === 'setup') {
      setup();
    }
  }

  function defaults(i) {
    const mode = currentMode();
    const seat = !local && window.roomCommon?.seats.find(p => p.index === i);
    const nick = !local && (seat?.nickname || window.getPlayerName?.(i));
    if (mode === 'couple') {
      const label = typeof PartyMode !== 'undefined' ? PartyMode.coupleRoleLabel(i) : '玩家' + String.fromCharCode(65 + i);
      return { name: nick || label, role: 'PLAYER', mixed: false, ids: [] };
    }
    const swap = local ? settings.count === 4 : window.roomCommon?.preset === '4p_swap';
    const role = swap ? roles[i % 2] : roles[Math.min(i, 2)];
    const label = swap ? ['夫妻A夫', '夫妻A妻', '夫妻B夫', '夫妻B妻'][i] : rules.roles[role];
    return { name: nick || label, role, mixed: false, ids: [] };
  }

  function options(entries, selected) {
    return Object.entries(entries).map(([value, label]) =>
      `<option value="${escape(value)}" ${selected === value ? 'selected' : ''}>${escape(label)}</option>`
    ).join('');
  }

  function dialog(html, task = false) {
    const modal = document.createElement('dialog');
    modal.className = task ? 'pl-dialog pl-task' : 'pl-dialog';
    modal.innerHTML = html;
    // Only the game surface is inert. The global pause control stays reachable.
    const surface = root.querySelector('.pl-board, .pl-setup');
    surface.inert = true;
    modal.onclose = () => {
      if (root && !root.querySelector('.pl-dialog[open]')) surface.inert = false;
      modal.remove();
    };
    modal.onkeydown = event => {
      if (event.key === 'Escape') modal.close();
    };
    root.append(modal);
    modal.show();
    return modal;
  }

  let setupCap;
  function permittedThemes() {
    const mode = currentMode();
    return local
      ? rules.allowedThemes(library, 'heavy', mode)
      : rules.allowedThemes(library, window.roomCommon?.effectiveCap, mode);
  }

  function selectThemes(config, seatIndex) {
    const mode = currentMode();
    const draft = new Set(config.ids);
    const available = permittedThemes().filter(t => rules.eligible(t, config.role, mode) && t.tasks.length);
    const title = seatIndex != null ? seatTag(seatIndex, config.name) : config.name;
    const modal = dialog(`<h2>${escape(title)} · 选择主题</h2>
      <label class="pl-mixed-toggle"><input type="checkbox" id="mixed" ${available.length < 2 ? 'disabled' : ''} ${config.mixed ? 'checked' : ''}> 混合模式（恰选两包）</label>
      <div class="pl-packs">${available.map(t => `<label class="pl-pack${draft.has(t.id) ? ' is-selected' : ''}">
        <input type="checkbox" value="${escape(t.id)}" ${draft.has(t.id) ? 'checked' : ''}>
        <span>${escape(t.name)} · ${t.tasks.length} 题<small>${escape(t.desc || '')}</small></span>
      </label>`).join('')}</div>
      <footer><button>取消</button><button class="primary">确认</button></footer>`);
    const mixed = modal.querySelector('#mixed');
    const checks = modal.querySelectorAll('.pl-packs input');
    function update() {
      for (const check of checks) {
        const selected = draft.has(check.value);
        check.checked = selected;
        (check.closest?.('label') || check.parentElement)?.classList?.toggle('is-selected', selected);
      }
      modal.querySelector('.primary').disabled = draft.size !== (mixed.checked ? 2 : 1);
    }
    mixed.onchange = () => {
      if (!mixed.checked && draft.size > 1) draft.clear();
      update();
    };
    for (const check of checks) {
      check.onchange = () => {
        if (!mixed.checked) draft.clear();
        if (check.checked && draft.size < 2) draft.add(check.value);
        else draft.delete(check.value);
        update();
      };
    }
    modal.querySelector('button').onclick = () => modal.close();
    modal.querySelector('.primary').onclick = () => {
      config.mixed = mixed.checked;
      config.ids = [...draft];
      modal.close();
      save();
      setup();
    };
    update();
  }

  function editPack(theme) {
    const mode = currentMode();
    const visibleLibrary = mode === 'couple' ? permittedThemes() : library;
    // Couple mode returns filtered copies. Match by id; “new” is a blank
    // draft, not an alias for the first built-in theme.
    const current = visibleLibrary.find(t => t.id === theme?.id) || { name: '', audience: 'common', tasks: [] };
    const audienceChoices = mode === 'couple' ? { common: '通用' } : { common: '通用', ...rules.roles };
    const modal = dialog(`<h2>主题库</h2>
      <select aria-label="主题">${options(Object.fromEntries(visibleLibrary.map(t => [t.id, t.name])), current.id)}
        <option value="new" ${current.id ? '' : 'selected'}>＋ 新建主题</option></select>
      <input maxlength="32" placeholder="主题名称" value="${escape(current.name)}">
      <select aria-label="适用角色">${options(audienceChoices, mode === 'couple' ? 'common' : current.audience)}</select>
      <label>每行一题，增删行即可增删任务。以 [★] 开头表示奖励。</label>
      <textarea rows="12" aria-label="任务">${escape(current.tasks.join('\n'))}</textarea>
      <footer><button>关闭</button><button class="primary">保存主题</button></footer>`);
    const [picker, audience] = modal.querySelectorAll('select');
    picker.onchange = () => {
      modal.close();
      editPack(visibleLibrary.find(t => t.id === picker.value));
    };
    modal.querySelector('button').onclick = () => modal.close();
    modal.querySelector('.primary').onclick = () => {
      const name = modal.querySelector('input').value.trim();
      if (!name) return PartyUI.dialog('飞行棋', '请输入主题名称');
      const tasks = modal.querySelector('textarea').value.split('\n').map(line => line.trim()).filter(Boolean);
      const pack = { ...current, name, tasks, audience: mode === 'couple' ? 'common' : audience.value, id: current.id || 'custom-' + Date.now() };
      settings.edits = settings.edits.filter(t => t.id !== pack.id).concat(pack);
      if (current.id) library[library.findIndex(t => t.id === current.id)] = pack;
      else library.push(pack);
      for (const seat of settings.seats) {
        seat.ids = seat.ids.filter(id => id !== pack.id || (rules.eligible(pack, seat.role, mode) && tasks.length));
      }
      save();
      modal.close();
      setup();
    };
  }

  function setup() {
    if (hasLocalPause) freezeBtn.disabled = true;
    const mode = currentMode();
    const isCouple = mode === 'couple';
    const indexes = local ? Array.from({ length: settings.count }, (_, i) => i) : me >= 0 ? [me] : [];
    for (const index of indexes) settings.seats[index] ??= defaults(index);
    const permitted = permittedThemes();
    if (isCouple) {
      for (const index of indexes) {
        const seat = settings.seats[index];
        seat.role = 'PLAYER';
        seat.ids = seat.ids.filter(id => permitted.some(t => t.id === id));
      }
    }
    if (!local && me >= 0) {
      setupCap = window.roomCommon?.effectiveCap;
      const seat = settings.seats[me];
      seat.ids = seat.ids.filter(id => permitted.some(t => t.id === id));
      if (permitted.length < 2) seat.mixed = false;
    }
    const backHref = typeof PartyMode !== 'undefined' ? PartyMode.withMode('/', mode) : '/';
    const introText = isCouple
      ? '18+ 仅限成年人。情侣模式 · 1 聊天破冰 · 2 浪漫互动 · 3 亲密接触 · 4 高亲密 · 5 深度挑战。先约定边界，任何人随时可以叫停。'
      : '18+ 仅限成年人。1 聊天破冰 · 2 浪漫互动 · 3 亲密接触 · 4 高亲密 · 5 成人挑战。情境包可能含露骨内容。先约定边界，任何人随时可以叫停。';
    root.innerHTML = `<section class="pl-setup">
      <header>${local && isCouple ? '<h1>飞行棋</h1>' : '<h2>飞行棋</h2>'}${local ? `<a href="${backHref}">返回大厅</a><button id="library">主题库</button>` : '联机选题'}</header>
      <p>${introText}</p>
      ${local ? `<nav>同屏人数 ${(isCouple ? [2] : [2,3,4]).map(n => `<button data-count="${n}" class="${settings.count === n ? 'primary' : ''}">${n}</button>`).join('')}</nav>` :
        state.players.map((p, i) => `<small>${PartyUI.avatar(i, p.config?.name)} ${escape(seatTag(i, p.config?.name || window.getPlayerName(i)))} · ${p.left ? '已离席' : p.config ? '已确认' : '选题中'}</small>`).join(' ')}
      ${indexes.map(i => {
        const seat = settings.seats[i];
        const names = permitted.filter(t => seat.ids.includes(t.id)).map(t => t.name);
        return `<div class="pl-seat" data-gn-seat="${i}"${isCouple ? '' : ` style="border-color:${colors[i]}"`}>
          <input aria-label="玩家${i + 1}昵称" maxlength="20" value="${escape(seat.name)}">
          ${isCouple ? '' : `<select aria-label="角色">${options(rules.roles, seat.role)}</select>`}
          <button class="pl-pack-btn${names.length ? ' is-selected' : ''}">${escape(names.join(' + ') || '选择主题')}</button></div>`;
      }).join('')}
      ${!local && state.waitingForPlayers ? '<p role="status">人数不足，等待玩家重连后继续。</p>' : !local && state.players.filter(p => !p.left).length < 2 ? '<p>人数不足，请返回房间重新邀请玩家。</p>' : ''}
      ${indexes.length ? `<button class="primary" id="confirmFlight" ${!local && state.waitingForPlayers ? 'disabled' : ''}>${local ? '开始飞行' : isCouple ? '确认配置 · 双方确认后起飞' : '确认配置 · 全员确认后起飞'}</button>` : ''}
      ${local && state.phase === 'play' ? `<button id="resumeFlight">${state.winner === null ? '继续上次飞行' : '查看上次结果'}</button>` : ''}
      <small>★ 及相邻格抽奖励 · 拒绝退后两步 · 相遇时由对方执行，拒绝回起点 · 先到 52 步获胜</small>
    </section>`;
    root.querySelectorAll('[data-count]').forEach(button => button.onclick = () => {
      const previous = settings.seats.map((_, i) => defaults(i));
      settings.count = Number(button.dataset.count);
      settings.seats.forEach((seat, i) => {
        const next = defaults(i);
        if (seat.name === previous[i].name) seat.name = next.name;
        if (!seat.ids.length && seat.role === previous[i].role) seat.role = next.role;
      });
      save();
      setup();
    });
    if (local) root.querySelector('#library').onclick = () => editPack(permitted[0] || library[0]);
    const resume = root.querySelector('#resumeFlight');
    if (resume) resume.onclick = () => {
      delete settings.configuring;
      save();
      board();
    };
    root.querySelectorAll('.pl-seat').forEach((row, j) => {
      const seat = settings.seats[indexes[j]];
      row.querySelector('input').oninput = e => {
        seat.name = e.target.value;
        save();
      };
      const roleSelect = row.querySelector('select');
      if (roleSelect) roleSelect.onchange = e => {
        seat.role = e.target.value;
        seat.ids = seat.ids.filter(id => library.some(t => t.id === id && rules.eligible(t, seat.role, mode)));
        save();
        setup();
      };
      row.querySelector('button').onclick = () => selectThemes(seat, indexes[j]);
    });
    if (!indexes.length) return;
    root.querySelector('#confirmFlight').onclick = () => {
      const allowed = permittedThemes();
      const invalid = indexes.find(i => !rules.valid(settings.seats[i], allowed, mode));
      if (invalid !== undefined) return PartyUI.dialog('飞行棋', '请为玩家 ' + (invalid + 1) + ' 填写昵称并选择主题，混合模式需选两包。');
      if (!local) {
        if (!playBlocked()) window.makeGameMove({ action: 'configure', config: settings.seats[me] });
        return;
      }
      frozen = false;
      pauseCondition = null;
      delete settings.configuring;
      rules.initGame(state, settings.count);
      state._mode = mode;
      indexes.forEach(i => rules.handleMove({ action: 'configure', config: settings.seats[i] }, state, i, allowed, Math.random, mode));
      save();
      board();
    };
  }

  function place([row, col]) {
    return `grid-area:${row + 1}/${col + 1}`;
  }

  function route(points, kind) {
    const coords = points.map(([row, col]) => (col + .5) + ',' + (row + .5)).join(' ');
    return `<svg class="pl-route ${kind}" viewBox="0 0 13 13" aria-hidden="true">
      <polyline points="${coords}" fill="none" stroke="currentColor" stroke-width=".075" stroke-dasharray=".18 .13"/></svg>`;
  }

  function track(active) {
    let html = rules.ring.map((point, i) => {
      const start = starts.get(i);
      if (start) {
        return `<div class="pl-tile pl-start" data-start-seat="${start.seat}" aria-label="玩家${start.seat + 1}起点" style="${place(point)};--seat:${colors[start.seat]}"><span class="pl-start-label">起</span><span class="pl-start-arrow" aria-hidden="true">${start.arrow}</span></div>`;
      }
      const nextPoint = rules.ring[(i + 1) % rules.ring.length];
      const content = rules.stars.includes(i)
        ? '<span class="pl-star">✦</span>'
        : `<span class="pl-dir" aria-hidden="true">${stepArrow(point, nextPoint)}</span>`;
      return `<div class="pl-tile" style="${place(point)}">${content}</div>`;
    }).join('');
    html += route([...rules.ring, rules.ring[0]], 'pl-guide');
    rules.paths.forEach((path, i) => {
      const [row, col] = path[0];
      html += `<div class="pl-camp${i === active ? ' pl-active' : ''}" aria-label="玩家${i + 1}停机坪" style="grid-area:${row}/${col}/span 3/span 3;--seat:${colors[i]}"></div>`;
      const homeDir = stepArrow(path[47], path[48]);
      path.slice(47, 52).forEach((point, stepIndex) => {
        const content = stepIndex === 0
          ? '<span class="pl-safe" aria-label="安全冲刺道"></span>'
          : `<span class="pl-dir pl-home-dir">${stepIndex === 4 ? '⚑' : homeDir}</span>`;
        html += `<div class="pl-home" style="${place(point)};--seat:${colors[i]}">${content}</div>`;
      });
    });
    return html + '<div class="pl-goal" role="img" aria-label="终点" style="grid-area:7/7"></div>';
  }

  function playBlocked() {
    return local ? frozen : !!(window.roomCommon?.frozen || state?.waitingForPlayers);
  }

  function move(action, extra = {}) {
    if (playBlocked()) return;
    const payload = { action, ...extra };
    if (!local) return window.makeGameMove(payload);
    const mode = currentMode();
    const err = rules.handleMove(payload, state, state.card?.executor ?? state.currentPlayer, permittedThemes(), Math.random, mode);
    if (err) return;
    armedItem = null;
    save();
    board();
  }

  function playerItems(player) {
    return player?.items || { boost: 1, shield: 1, swap: 1 };
  }

  function itemsPanel(active, canAct) {
    if (state.winner !== null || active === null) return '';
    const meSeat = local ? active : me;
    const player = state.players[meSeat];
    if (!player || player.left) return '';
    const items = playerItems(player);
    const usable = !state.roll?.pending && !state.card && canAct && meSeat === active;
    const swapTargets = state.players
      .map((other, idx) => ({ other, idx }))
      .filter(({ other, idx }) => idx !== active && !other.left && other.step !== player.step);
    const buttons = (rules.ITEM_ORDER || ['boost', 'shield', 'swap']).map(id => {
      const info = rules.ITEMS?.[id] || { name: id, short: '', desc: '' };
      const count = items[id] ?? 0;
      const isArmed = usable && armedItem === id;
      const disabled = !usable || count <= 0 || (id === 'swap' && (swapTargets.length === 0 || !!state.swappedTurn));
      return `<button type="button" class="pl-item-btn${isArmed ? ' is-armed' : ''}" data-item="${id}" title="${escape(info.desc)}" ${disabled ? 'disabled' : ''}>
        <span class="pl-item-name">${escape(info.name)}</span>
        <small>${escape(info.short)} · ×${count}</small>
      </button>`;
    }).join('');
    const swapPicker = usable && armedItem === 'swap' && !state.swappedTurn && swapTargets.length > 0
      ? `<div class="pl-swap-targets"><small>选择换位目标（换位后继续本回合掷骰）：</small>${swapTargets.map(({ other, idx }) =>
          `<button type="button" class="pl-swap-target" data-swap-target="${idx}">${escape(seatTag(idx, other.config?.name))} (${other.step}/52)</button>`
        ).join('')}</div>`
      : '';
    const armedHint = armedItem === 'shield'
      ? '已预装「护盾卡」· 仅在拒绝任务时消耗，接受任务自动退还'
      : armedItem && armedItem !== 'swap'
        ? `已装备「${escape(rules.ITEMS[armedItem].name)}」· ${escape(rules.ITEMS[armedItem].desc)}`
        : '';
    const hint = usable && armedHint
      ? `<small class="pl-item-hint">${armedHint}</small>`
      : (usable && state.swappedTurn && state.lastItem?.item === 'swap' && state.lastItem.seat === active
        ? '<small class="pl-item-hint">🔄 换位成功：已互换位置，请继续掷骰</small>'
        : (state.lastItem?.item === 'shield' && state.lastItem.saved
          ? '<small class="pl-item-hint">🛡️ 护盾生效：已免除退步惩罚</small>'
          : ''));
    return `<div class="pl-items" aria-label="道具选择"><div class="pl-item-row">${buttons}</div>${swapPicker}${hint}</div>`;
  }

  function pieces(active, canRoll, animate) {
    const { players, roll } = state;
    const cells = new Map();
    players.forEach((player, seat) => {
      if (player.left) return;
      const point = rules.paths[seat][player.step];
      if (!cells.has(point)) cells.set(point, []);
      cells.get(point).push(seat);
    });
    let html = '';
    for (const [point, seats] of cells) {
      const count = seats.length;
      seats.forEach((seat, index) => {
        const movable = canRoll && seat === active;
        const offset = (index - (count - 1) / 2) * 32;
        const position = animate && seat === roll.seat ? rules.paths[seat][roll.from] : point;
        html += `<b data-seat="${seat}" class="pl-piece" aria-current="${seat === active}"
          ${movable ? 'role="button" tabindex="0" aria-label="选择棋子"' : ''}
          style="--seat:${colors[seat]};--dx:${offset}%;--dy:${-offset / 2}%;${place(position)}">${symbols[seat]}</b>`;
      });
      if (count > 1) html += `<span class="pl-count" style="${place(point)}">×${count}</span>`;
    }
    return html;
  }

  function preview(roll) {
    const { step, point, opponent } = rules.landing(state);
    const path = rules.paths[roll.seat].slice(roll.from, step + 1);
    const jump = roll.bonus && step > roll.from + roll.face;
    const jumpMark = jump
      ? `<span class="pl-jump" aria-label="疾风跳跃" style="${place(rules.paths[roll.seat][roll.from + roll.face])}">»</span>`
      : '';
    const hint = [roll.from === 0 && '起飞', jump && '» 疾风跳跃',
      opponent >= 0 && '碰撞 · 对方执行，拒绝回起点', step === 52 && '到达终点'].filter(Boolean);
    return {
      overlay: route(path, 'pl-path') + jumpMark +
        `<span class="pl-ghost" style="${place(point)};--seat:${colors[roll.seat]}">${symbols[roll.seat]}</span>`,
      label: [`落点 ${step}/52`, ...hint].join(' · ')
    };
  }

  function board() {
    if (hasLocalPause) freezeBtn.disabled = state.winner !== null;
    clearTimeout(animation);
    clearTimeout(autoTimer);
    const { players, currentPlayer, card, winner } = state;
    const pending = state.roll?.pending;
    if (!pending) pinnedRoll = null;
    if (pending || card || winner !== null) armedItem = null;
    // Older saved boards retained the last roll between tasks.
    const roll = pending || card || winner !== null ? state.roll : null;
    const name = i => PartyUI.avatar(i, players[i].config.name) + escape(seatTag(i, players[i].config.name));
    const active = winner === null ? (card?.executor ?? currentPlayer) : null;
    const turnSeat = winner ?? active;
    const turnName = players[turnSeat].config.name;
    const turnDisplay = seatTag(turnSeat, turnName);
    const waiting = !local && state.waitingForPlayers;
    const isFrozen = playBlocked();
    const prefix = card ? '执行 · ' : (roll || state.rollCount ? '轮到 ' : '先手 · ');
    const turn = waiting ? '等待玩家重连 · ' + escape(turnDisplay) : isFrozen ? '已暂停 · ' + escape(turnDisplay) : winner !== null ? escape(turnDisplay) + ' 获胜' : prefix + escape(turnDisplay);
    const canAct = !isFrozen && (!!local || me === active);
    const canRoll = canAct && !card && winner === null;
    const landingPreview = pending && preview(roll);
    const isSwapRoll = roll?.item === 'swap';
    const animate = !isFrozen && !isSwapRoll && roll && lastRoll !== undefined && roll.number !== lastRoll && (card || winner !== null);
    const face = roll?.face;
    if (Number.isInteger(face) && face >= 1 && face <= 6) lastFace = face;
    const displayFace = (face >= 1 && face <= 6) ? face : (lastFace || 5);
    const action = isFrozen ? '已暂停' : pending ? (canAct ? '确认移动' : '等待移动') : card ? '查看任务' : (armedItem === 'boost' ? '疾风掷骰' : armedItem === 'shield' ? '护盾掷骰' : '掷骰');
    const faceLabel = roll
      ? (isSwapRoll ? '换位' : (roll.bonus ? `${face}+${roll.bonus} 点` : `${face} 点`))
      : '';
    const buttonText = waiting ? '等待玩家重连' : isFrozen ? '已暂停 · 请解除暂停' : roll ? `${faceLabel} · ${winner !== null ? '已到达' : action}` : (canAct ? action : '等待掷骰');
    const backHref = typeof PartyMode !== 'undefined' ? PartyMode.withMode('/', currentMode()) : '/';
    lastRoll = pending ? roll.number - 1 : roll?.number ?? 0;
    root.innerHTML = `<section class="pl-board">
      <div class="pl-track" data-moving="${!!animate}">${track(active)}${pieces(active, canRoll, animate)}${landingPreview ? landingPreview.overlay : ''}</div>
      <aside class="pl-tower">
        <div class="pl-dock">
          <div class="pl-dock-meta">
            <strong class="party-handoff" aria-live="polite"><span class="${!canAct && winner === null ? 'pl-wait' : ''}">${PartyUI.avatar(turnSeat, turnName)}</span><span>${turn}</span></strong>
            <div class="pl-nav-actions">
              ${local
                ? `<a id="backLobby" class="pl-back-lobby" href="${backHref}">返回大厅</a><button type="button" id="stopFlight">返回配置</button>`
                : '<button type="button" id="backLobby" class="pl-back-lobby">返回大厅</button>'}
            </div>
          </div>
          <button id="rollFlight" class="pl-roll-btn" aria-label="${action}${roll ? ' · ' + faceLabel : ''}" ${(isFrozen || (card ? animate : !canAct || winner !== null)) ? 'disabled' : ''}>
            <span class="pl-die" data-face="${displayFace}" aria-hidden="true" style="--roll-duration:${rollDuration}ms">${pips[displayFace - 1].map(pos =>
              `<i style="grid-area:${Math.ceil(pos / 3)}/${(pos - 1) % 3 + 1}"></i>`).join('')}</span><span class="pl-roll-label">${buttonText}</span></button>
        </div>
        <div class="pl-options">
          <label><input type="checkbox" id="autoFlight" ${autoFly ? 'checked' : ''}>唯一解自动走</label>
          <span aria-live="polite">${waiting ? '回合计时已暂停，重连后继续' : isFrozen ? '当前回合已保留' : landingPreview ? landingPreview.label : !local && winner === null ? '每步 15 秒超时跳过' : ''}</span>
        </div>
        ${itemsPanel(active, canAct)}
        <footer>${players.map((p, i) => p.left ? '' :
          `<span class="pl-score${i === active ? ' pl-active' : ''}" data-score-seat="${i}" style="--seat:${colors[i]}"><b>${symbols[i]}</b><span>${name(i)}</span><small>${animate && i === roll.seat ? roll.from : p.step}/52</small></span>`).join('')}</footer>
      </aside>
    </section>`;
    const backLobby = root.querySelector('#backLobby');
    if (backLobby) backLobby.onclick = () => {
      clearTimeout(animation);
      clearTimeout(autoTimer);
      armedItem = null;
      if (!local) {
        if (typeof window.doLeaveRoom === 'function') window.doLeaveRoom();
        else if (typeof location !== 'undefined') location.href = backHref;
      }
    };
    if (local) root.querySelector('#stopFlight').onclick = () => {
      clearTimeout(animation);
      clearTimeout(autoTimer);
      armedItem = null;
      lastRoll = state.roll?.number ?? 0;
      settings.configuring = true;
      save();
      setup();
    };
    root.querySelectorAll?.('[data-item]')?.forEach(btn => {
      btn.onclick = () => {
        const id = btn.dataset.item;
        armedItem = armedItem === id ? null : id;
        board();
      };
    });
    root.querySelectorAll?.('[data-swap-target]')?.forEach(btn => {
      btn.onclick = () => {
        const target = Number(btn.dataset.swapTarget);
        armedItem = null;
        move('use_item', { item: 'swap', target });
      };
    });
    const dice = root.querySelector('#rollFlight');
    const toggle = root.querySelector('#autoFlight');
    function scheduleFlight() {
      clearTimeout(autoTimer);
      if (isFrozen) return;
      if (pending && canRoll && autoFly && pinnedRoll !== roll.number) autoTimer = setTimeout(fly, rollDuration);
    }
    function fly() {
      clearTimeout(autoTimer);
      if (isFrozen || dice.disabled) return;
      dice.disabled = true;
      move('fly', { number: roll.number });
    }
    if (toggle) toggle.onchange = () => {
      pinnedRoll = null;
      autoFly = toggle.checked;
      try { localStorage.setItem(key + '.auto', autoFly ? 'on' : 'off'); } catch {}
      scheduleFlight();
    };
    if (canRoll) {
      const selected = root.querySelector(`.pl-piece[data-seat="${active}"]`);
      if (selected) {
        // Holding the plane pins the preview until explicit confirmation.
        function pinPreview() {
          clearTimeout(autoTimer);
          pinnedRoll = pending ? roll.number : (state.rollCount || 0) + 1;
        }
        selected.onpointerdown = () => {
          if (pending) pinPreview();
        };
        selected.onclick = () => {
          pinPreview();
          if (!pending) return dice.click();
          dice.focus();
        };
        selected.onkeydown = event => {
          if (event.key === 'Enter' || event.key === ' ') {
            event.preventDefault();
            selected.onclick();
          }
        };
      }
    }
    dice.onclick = () => {
      if (isFrozen) return;
      if (pending) return fly();
      if (card) return showCard(canAct);
      const item = armedItem === 'boost' || armedItem === 'shield' ? armedItem : undefined;
      armedItem = null;
      move('roll', { preview: true, item });
    };
    if (isFrozen) {
      syncLocalPause(true);
      return;
    }
    const reduced = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    if (pending) {
      if (!reduced) dice.classList.add('rolling');
      scheduleFlight();
      return;
    }
    if (!animate) return finishRoll(canAct);
    const piece = root.querySelector(`.pl-piece[data-seat="${roll.seat}"]`);
    const score = root.querySelector(`.pl-score[data-score-seat="${roll.seat}"] small`);
    if (reduced) {
      piece.style.cssText += ';' + place(rules.paths[roll.seat][players[roll.seat].step]);
      if (score) score.textContent = players[roll.seat].step + '/52';
      return finishRoll(canAct);
    }
    const distance = players[roll.seat].step - roll.from;
    const impact = card?.collision || roll.consecutiveSix || (roll.bonus && distance > roll.face);
    const interval = Math.min(120, Math.floor((impact ? 710 : 800) / distance));
    let step = roll.from;
    function advance() {
      dice.classList?.remove?.('rolling');
      const [row, col] = rules.paths[roll.seat][++step];
      piece.style.gridArea = (row + 1) + '/' + (col + 1);
      if (score) score.textContent = step + '/52';
      if (step < players[roll.seat].step) {
        animation = setTimeout(advance, interval);
      } else if (impact) {
        piece.classList?.add('pl-impact');
        window.navigator?.vibrate?.(20);
        animation = setTimeout(() => finishRoll(canAct), 90);
      } else finishRoll(canAct);
    }
    animation = setTimeout(advance, interval);
  }

  function finishRoll(canAct) {
    animation = null;
    root?.querySelector('.pl-track')?.setAttribute?.('data-moving', 'false');
    const dice = root?.querySelector('#rollFlight');
    dice?.classList?.remove?.('rolling');
    if (state.roll) {
      const score = root?.querySelector(`.pl-score[data-score-seat="${state.roll.seat}"] small`);
      if (score && state.players[state.roll.seat]) score.textContent = state.players[state.roll.seat].step + '/52';
    }
    if (state.card && !playBlocked()) {
      if (dice) dice.disabled = false;
      if (dismissedRoll !== state.roll.number) showCard(canAct);
    }
    const finish = pendingResult;
    pendingResult = null;
    if (finish) finish();
  }

  function showCard(canAct) {
    if (playBlocked()) return;
    const card = state.card;
    if (!card) return;
    const executor = state.players[card.executor];
    const shieldCount = playerItems(executor).shield || 0;
    const rewardNote = card.rewardItem && rules.ITEMS?.[card.rewardItem]
      ? `<small class="pl-item-reward">✦ 幸运格补给：获得「${escape(rules.ITEMS[card.rewardItem].name)}」×1</small>`
      : '';
    const shieldNote = card.shielded ? '<small class="pl-item-reward">🛡️ 护盾已预装：拒绝本任务将免退步并消耗；接受任务将自动退还</small>' : '';
    const rejectLabel = card.shielded
      ? '护盾免罚拒绝'
      : `拒绝（${card.collision ? '回到起点' : '退后两步'}）`;
    const shieldBtn = !card.shielded && shieldCount > 0
      ? `<button id="shieldReject" class="pl-shield-btn" ${canAct ? '' : 'disabled'}>使用护盾免罚拒绝（×${shieldCount}）</button>`
      : '';
    const modal = dialog(`<small>${card.collision ? '不期而遇' : card.lucky ? '幸运格' : '任务卡'} · ${escape(card.source)}</small>
      <h2>${escape(seatTag(card.executor, executor.config.name))} 执行</h2>
      <p>${escape(card.text)}</p>
      ${rewardNote}${shieldNote}
      <footer class="pl-task-actions"><button id="rejectFlight" ${canAct ? '' : 'disabled'}>${rejectLabel}</button>
      <button class="primary" ${canAct ? '' : 'disabled'}>接受任务</button></footer>
      ${shieldBtn}
      <button id="hideTask">暂时关闭</button>`, true);
    const number = state.roll.number;
    modal.addEventListener('close', () => { dismissedRoll = number; });
    modal.querySelector('#hideTask').onclick = () => modal.close();
    modal.querySelector('#rejectFlight').onclick = () => move('reject');
    const shieldReject = modal.querySelector('#shieldReject');
    if (shieldReject) shieldReject.onclick = () => move('reject', { useShield: true });
    modal.querySelector('.primary').onclick = () => move('accept');
  }

  function render(next, container, index) {
    const waitingChanged = !!state?.waitingForPlayers !== !!next.waitingForPlayers;
    state = next;
    me = index;
    root = container;
    root.classList.add('pl-root');
    if (!library) {
      if (loading) return;
      root.textContent = '正在加载主题…';
      loading = true;
      fetch('/party-ludo.json').then(response => response.json()).then(themes => {
        library = themes;
        if (local) {
          for (const theme of settings.edits) {
            const i = library.findIndex(t => t.id === theme.id);
            if (i < 0) library.push(theme);
            else library[i] = theme;
          }
        }
        if (root) render(state, root, me);
      }).catch(() => {
        loading = false;
        if (root) {
          root.textContent = '主题加载失败，请刷新重试';
          PartyUI.notice(root.textContent);
        }
      });
      return;
    }
    if (!local && state.phase === 'play' && me >= 0 && !settings.seats[me]) {
      settings.seats[me] = { ...state.players[me].config, ids: state.players[me].config.ids.slice() };
    }
    if (state.phase === 'setup' || (local && settings.configuring)) {
      clearTimeout(animation);
      clearTimeout(autoTimer);
      animation = pendingResult = null;
      dismissedRoll = lastRoll = lastFace = null;
      if (!waitingChanged && root.querySelector('.pl-packs')) return;
      if (!local && me >= 0 && state.players[me].config && !settings.seats[me]) {
        settings.seats[me] = JSON.parse(JSON.stringify(state.players[me].config));
      }
      setup();
    } else board();
  }

  if (local) {
    if (typeof PartyUI !== 'undefined') PartyUI.guardLocalLobbyExit?.(() => state?.phase === 'play' && state.winner === null, save);
    const freshEntry = typeof PartyUI !== 'undefined' && typeof PartyUI.consumeFreshLocal === 'function' && PartyUI.consumeFreshLocal();
    try { settings = JSON.parse(localStorage.getItem(key)) || settings; } catch {}
    if (hasLocalPause) {
      freezeBtn.onclick = () => setFrozen(true);
      pauseModal.oncancel = event => event.preventDefault();
      pauseModal.onclose = () => { if (frozen) setFrozen(false); };
    }
    if (currentMode() === 'couple' && settings.count !== 2) {
      settings.count = 2;
      settings.state = rules.createState();
      settings.pause = null;
    }
    if (freshEntry) {
      state = settings.state = rules.createState();
      delete settings.configuring;
      frozen = false;
      pauseCondition = null;
      save();
    } else if (!settings.configuring && settings.pause?.frozen === true && settings.state?.phase === 'play' && settings.state.winner === null) {
      frozen = true;
      pauseCondition = settings.pause.condition || 'explicit_resume';
    }
    render(settings.state || rules.createState(), local, 0);
  } else {
    window.gameRenderers = window.gameRenderers || new Map();
    window.gameRenderers.set('partyludo', {
      render,
      onSafety(common) {
        if (root && library && state.phase === 'setup' && setupCap !== common.effectiveCap) setup();
        if (root && state.phase === 'play' && common.frozen) {
          clearTimeout(animation);
          clearTimeout(autoTimer);
        }
      },
      onReturnToLobby() {
        if (!root) return;
        clearTimeout(animation);
        clearTimeout(autoTimer);
        animation = pendingResult = null;
        armedItem = null;
        pinnedRoll = lastRoll = dismissedRoll = undefined;
        lastFace = null;
        settings.seats = [];
        root.replaceChildren();
        root = null;
      },
      whenIdle(finish) {
        if (animation) pendingResult = finish;
        else finish();
      }
    });
  }
})();
