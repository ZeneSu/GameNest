// The server chooses the landing sector. The browser only presents the result.
(() => {
  const local = document.getElementById('pwLocal');
  const tierNames = { light: '1 级 · 轻松', medium: '2 级 · 进阶', heavy: '3 级 · 挑战' };
  const notice = '<small>18+ · 每次任务先征得双方同意，随时可跳过或暂停。</small>';
  const credit = '<a class="ps-credit" href="/third-party/lucky-canvas/NOTICE">转盘参考 · lucky-canvas · Apache-2.0</a>';
  const effects = {
    chain: '完成后可加转一次。',
    transfer: '下一位接手，由接手者确认完成。',
    pass: '本次跳过免记次数。',
  };
  let root = local;
  let deck, state, me, roles, cap, localSkips;
  let loading = false;
  let frozen = false;
  let pendingSpin = false;
  let betDraft = { target: 'none', stake: 1 };
  function currentMode() {
    const online = !local && window.roomCommon?.mode;
    if (online === 'couple' || online === 'swap') return online;
    return typeof PartyMode !== 'undefined' ? PartyMode.readMode() : 'swap';
  }
  const saveKey = currentMode() === 'couple' ? 'partywheel.local.couple.v1' : 'partywheel.local.v1';

  let night = false;
  let muted = false;
  let audio;
  let timer;
  let seconds = 0;
  try {
    night = localStorage.getItem('pwNight') === '1';
    muted = localStorage.getItem('gn_muted') === '1';
  } catch {}

  const hasLoungeTheme = () => !!local && currentMode() === 'couple';
  function preferences() {
    return hasLoungeTheme() ? '' : `<div class="pw-settings"><button data-night aria-pressed="${night}">夜间</button></div>`;
  }

  function bindSettings() {
    const panel = root.querySelector('.pw-panel');
    panel.classList.toggle('pw-night', !hasLoungeTheme() && night);
    const nightButton = panel.querySelector('[data-night]');
    if (nightButton) nightButton.onclick = event => {
      night = !night;
      panel.classList.toggle('pw-night', night);
      event.currentTarget.setAttribute('aria-pressed', night);
      try { localStorage.setItem('pwNight', night ? '1' : '0'); } catch {}
    };
    // A single persistent header control survives local board redraws.
    // Online play already uses the room's own mute control and turn cue.
    const muteButton = local ? document.getElementById('pwMute') : null;
    if (muteButton) {
      muteButton.setAttribute('aria-pressed', muted);
      muteButton.onclick = () => {
        muted = !muted;
        if (muted && audio) {
          audio.close();
          audio = null;
        }
        muteButton.setAttribute('aria-pressed', muted);
        try { localStorage.setItem('gn_muted', muted ? '1' : '0'); } catch {}
      };
    }
  }

  function spinCue() {
    if (muted) return;
    try {
      audio ??= new (window.AudioContext || window.webkitAudioContext)();
      audio.resume();
      const tone = audio.createOscillator();
      const volume = audio.createGain();
      volume.gain.value = 0.08;
      volume.gain.exponentialRampToValueAtTime(0.001, audio.currentTime + 0.2);
      tone.connect(volume).connect(audio.destination);
      tone.start();
      tone.stop(audio.currentTime + 0.2);
    } catch {}
  }

  function closeResult() {
    clearInterval(timer);
    const dialog = root?.querySelector('.pw-full');
    if (!dialog?.open) return;
    dialog.close();
    dialog.before(dialog.querySelector('.pw-result'));
  }

  function showResult() {
    if (frozen || !seconds) return;
    const dialog = root.querySelector('.pw-full');
    if (dialog.open) return;
    const result = root.querySelector('.pw-result');
    result.classList.remove('pw-reveal');
    dialog.append(result);
    const dismiss = () => {
      seconds = 0;
      closeResult();
    };
    dialog.oncancel = dismiss;
    dialog.querySelector('[data-close]').onclick = dismiss;
    const pause = local ? document.getElementById('pwFreeze') : document.querySelector('#roomSafety .freeze');
    const freeze = dialog.querySelector('[data-freeze]');
    freeze.hidden = !pause || pause.disabled;
    freeze.onclick = () => pause.click();
    const counter = dialog.querySelector('output');
    counter.textContent = seconds;
    dialog.showModal();
    timer = setInterval(() => {
      counter.textContent = --seconds;
      if (!seconds) dismiss();
    }, 1000);
  }

  function escape(text) {
    return String(text).replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');
  }

  function localRoles(count) {
    if (currentMode() === 'couple') {
      return typeof PartyMode !== 'undefined' ? PartyMode.coupleRoles(count) : Array.from({ length: count }, (_, i) => '玩家' + String.fromCharCode(65 + i));
    }
    return Object.values(ROLE_PRESETS[count === 4 ? '4p_swap' : '3p_hwb']).slice(0, count);
  }

  function save() {
    try {
      localStorage.setItem(saveKey, JSON.stringify({
        version: 1, mode: currentMode(), count: roles.length, cap, state, skips: localSkips, betDraft,
        pause: frozen && state?.winner === null ? { frozen: true, condition: 'explicit_resume' } : null,
      }));
    } catch {
      // Storage can be disabled in private browsing.
    }
  }

  function validGame(game, skips, count) {
    const seat = index => Number.isInteger(index) && index >= 0 && index < count;
    if (!Array.isArray(game?.turns) || game.turns.length !== count ||
        !game.turns.every(turn => Number.isInteger(turn) && turn >= 0 && turn <= PartyWheel.rounds) ||
        !Array.isArray(game.left) || game.left.length !== count || !game.left.every(left => left === false) ||
        (game.chips !== undefined && (!Array.isArray(game.chips) || game.chips.length !== count ||
          !game.chips.every(n => Number.isInteger(n) && n >= 0))) ||
        !seat(game.currentPlayer) ||
        !(game.sector === null || (Number.isInteger(game.sector) && game.sector >= 0 && game.sector < deck.sectors.length)) ||
        !Number.isSafeInteger(game.revision) || game.revision < 0 ||
        !Number.isSafeInteger(game.spins) || game.spins < 0 ||
        (game.angle !== undefined && !Number.isFinite(game.angle)) ||
        (game.prevAngle !== undefined && !Number.isFinite(game.prevAngle)) ||
        typeof game.bonus !== 'boolean' || typeof game.canChain !== 'boolean' ||
        !(game.winner === null || game.winner === -1) ||
        !Array.isArray(skips) || skips.length !== count || !skips.every(n => Number.isInteger(n) && n >= 0)) return false;
    const task = game.task;
    if (task === null) return true;
    return game.winner === null && Number.isInteger(game.sector) && seat(task?.actor) && seat(task.partner) &&
      (task.special === null || Object.hasOwn(effects, task.special)) &&
      PartyWheel.tiers.includes(task.tier) && PartyWheel.tiers.indexOf(task.tier) <= PartyWheel.tiers.indexOf(cap) &&
      typeof task.id === 'string' && typeof task.text === 'string' &&
      (task.pendingTransfer === undefined || typeof task.pendingTransfer === 'boolean');
  }

  function restore() {
    const freshEntry = typeof PartyUI !== 'undefined' && typeof PartyUI.consumeFreshLocal === 'function' && PartyUI.consumeFreshLocal();
    let saved;
    try {
      saved = JSON.parse(localStorage.getItem(saveKey));
    } catch {
      return setup();
    }
    if (!saved || (saved.version !== undefined && saved.version !== 1) ||
        (saved.mode !== undefined && saved.mode !== currentMode()) ||
        (saved.state?._mode !== undefined && saved.state._mode !== currentMode()) ||
        !(currentMode() === 'couple' ? [2] : [2, 3, 4]).includes(saved.count)) return setup();
    const legacyTiers = { mild: 'light', flirty: 'medium', spicy: 'heavy' };
    saved.cap = legacyTiers[saved.cap] ?? saved.cap;
    if (!PartyWheel.tiers.includes(saved.cap)) return setup();
    if (saved.state?.task && typeof saved.state.task === 'object') {
      saved.state.task.tier ??= saved.state.tier ?? saved.cap;
    }
    roles = localRoles(saved.count);
    cap = saved.cap;
    if (freshEntry || !validGame(saved.state, saved.skips, saved.count)) return setup();
    state = saved.state;
    state.tier ??= state.task?.tier ?? PartyWheel.tiers[0];
    state.bags ??= {};
    localSkips = saved.skips;
    frozen = state.winner === null && saved.pause?.frozen === true && saved.pause.condition === 'explicit_resume';
    const savedBet = saved.betDraft;
    if (state.winner === null && !state.task && savedBet && (savedBet.target === 'none' || Object.hasOwn(PartyWheel.BET_GROUPS, savedBet.target)) &&
        Number.isInteger(savedBet.stake) && savedBet.stake >= 1 && savedBet.stake <= PartyWheel.MAX_STAKE) {
      betDraft = { target: savedBet.target, stake: savedBet.stake };
    }
    draw(false);
    if (frozen) document.getElementById('pwPaused').showModal();
  }

  function name(index) {
    if (local) {
      const role = roles[index];
      const avatar = roles.length === 4 ? role.slice(-1) : role;
      return PartyUI.avatarLabel(index, avatar, role);
    }
    const seat = window.roomCommon?.seats.find(s => s.index === index);
    const label = seat ? escape(seat.nickname) + ' · ' + escape(seat.label) : escape(window.getPlayerName(index));
    return PartyUI.avatarLabel(index, seat?.nickname, label);
  }

  function wheel(sector = 0, fromAngle = -sector * 30, toAngle = fromAngle, spinning = false) {
    const labels = deck.sectors.map(({ label, id }, i) => {
      const angle = i * Math.PI / 6;
      return `<span class="pw-label ${effects[id] ? 'pw-special' : ''}"
        style="--x:${50 + Math.sin(angle) * 35}%;--y:${50 - Math.cos(angle) * 35}%">${label}</span>`;
    }).join('');
    return `<div class="pw-stage ${spinning ? 'pw-spin' : ''}" aria-hidden="true">
      <div class="pw-dial" style="--from:${fromAngle}deg;--to:${toAngle}deg">${labels}</div>
      <span class="pw-pointer"></span><span class="pw-hub">✦</span>
    </div>`;
  }

  function setup() {
    state = null;
    localSkips = null;
    frozen = false;
    seconds = 0;
    betDraft = { target: 'none', stake: 1 };
    const selectedCount = roles?.length || (currentMode() === 'couple' ? 2 : 3);
    document.getElementById('pwFreeze').hidden = true;
    root.innerHTML = `<section class="ps-panel pw-panel">
      ${preferences()}<h1>情趣转盘</h1>${notice}${wheel()}
      <label>同屏人数 <select id="pwCount">${(currentMode() === 'couple' ? [2] : [2, 3, 4]).map(n =>
        `<option value="${n}"${n === selectedCount ? ' selected' : ''}>${n}</option>`).join('')}</select></label>
      <p id="pwRoles"></p>
      <label>共同上限 <select id="pwCap"><option value="light">轻松 · 口头与手势</option>
        <option value="medium">进阶 · 轻触</option><option value="heavy">挑战 · 亲密互动</option></select></label>
      <p>按${currentMode() === 'couple' ? '双方' : '全员'}最低边界选档。每人三轮，从 1 级开始，转动前可选档。</p>
      <button class="ps-primary">开始轮玩</button>${credit}</section>`;
    bindSettings();
    const count = root.querySelector('#pwCount');
    const intensity = root.querySelector('#pwCap');
    if (roles) count.value = String(roles.length);
    if (cap) intensity.value = cap;
    count.onchange = intensity.onchange = () => {
      roles = localRoles(Number(count.value));
      cap = intensity.value;
      save();
      root.querySelector('#pwRoles').textContent = roles.join(' · ');
    };
    count.onchange();
    root.querySelector('.ps-primary').onclick = () => {
      cap = intensity.value;
      state = PartyWheel.createState();
      state._mode = currentMode();
      PartyWheel.initGame(state, roles.length);
      localSkips = roles.map(() => 0);
      betDraft = { target: 'none', stake: 1 };
      document.getElementById('pwFreeze').hidden = false;
      draw();
    };
  }

  function seatToAct() {
    return state.task?.actor ?? state.currentPlayer;
  }

  function currentChips(index) {
    return Array.isArray(state?.chips) && Number.isInteger(state.chips[index])
      ? state.chips[index]
      : (PartyWheel.START_CHIPS ?? 10);
  }

  function betSeat() {
    return local ? state.currentPlayer : me;
  }

  function activeBetPayload(seatIndex) {
    const chips = currentChips(seatIndex);
    if (!betDraft.target || betDraft.target === 'none' || chips <= 0) return null;
    const stake = Math.min(betDraft.stake, PartyWheel.MAX_STAKE ?? 5, chips);
    return stake >= 1 ? { target: betDraft.target, stake } : null;
  }

  function move(action, seat = seatToAct(), tier) {
    if (frozen) return;
    const request = { action, tier, revision: state.revision };
    if (action === 'spin') {
      const bet = activeBetPayload(seat);
      if (bet) request.bet = bet;
    } else if (action === 'bet') {
      const bet = activeBetPayload(seat);
      request.target = bet ? bet.target : 'none';
      request.stake = bet ? bet.stake : 0;
    }
    if (!local) return window.makeGameMove(request);
    const countSkip = action === 'skip' && state.task?.special !== 'pass';
    if (PartyWheel.handleMove(request, state, seat, deck, cap)) return;
    if (countSkip) localSkips[seat]++;
    if (action === 'spin') betDraft = { target: 'none', stake: 1 };
    if (action === 'spin') spinCue();
    draw(action === 'spin', action === 'spin' || action === 'redraw');
  }

  function chipsBar() {
    const count = state.turns.length;
    const maxChips = Math.max(...Array.from({ length: count }, (_, i) => currentChips(i)));
    const rows = Array.from({ length: count }, (_, i) => {
      if (state.left[i]) return '';
      const chips = currentChips(i);
      const isWinner = state.winner !== null && chips === maxChips;
      const isActive = state.winner === null && i === state.currentPlayer;
      const placed = state.bets?.[i];
      return `<div class="pw-chip-card${isActive ? ' is-active' : ''}${isWinner ? ' is-leader' : ''}">
        <span>${name(i)}</span>
        <strong>${isWinner ? '🏆 ' : ''}${chips} 筹码</strong>
        ${placed ? `<small>押 ${escape(placed.label)} ×${placed.stake}</small>` : ''}
      </div>`;
    }).join('');
    return `<div class="pw-chips">${rows}</div>`;
  }

  function bettingBox() {
    const { task, currentPlayer, winner } = state;
    if (task || winner !== null) return '';
    const seatIndex = betSeat();
    if (!Number.isInteger(seatIndex) || seatIndex < 0 || state.left[seatIndex]) return '';
    const chips = currentChips(seatIndex);
    const isSpinner = local || me === currentPlayer;
    const groups = Object.values(PartyWheel.BET_GROUPS || {});
    const maxStake = Math.min(PartyWheel.MAX_STAKE ?? 5, chips);
    const currentTarget = chips <= 0 ? 'none' : betDraft.target;
    const currentStake = Math.max(1, Math.min(betDraft.stake, maxStake || 1));
    const selectedGroup = PartyWheel.BET_GROUPS?.[currentTarget];
    const targetBtns = `<button type="button" class="pw-bet-btn${currentTarget === 'none' ? ' is-active' : ''}" data-bet-target="none">不下注</button>` +
      groups.map(g => `<button type="button" class="pw-bet-btn${currentTarget === g.id ? ' is-active' : ''}" data-bet-target="${g.id}" ${chips <= 0 ? 'disabled' : ''}>${g.label} <em>${g.mult}x</em></button>`).join('');
    const stakes = [...[1, 2, 3].filter(v => v < maxStake), maxStake];
    const stakeBtns = currentTarget === 'none' || chips <= 0 ? '' :
      `<div class="pw-bet-row pw-stakes">${stakes.map(v => {
        const label = v === maxStake ? `梭哈(${maxStake})` : `${v} 筹码`;
        return `<button type="button" class="pw-bet-btn${currentStake === v ? ' is-active' : ''}" data-bet-stake="${v}">${label}</button>`;
      }).join('')}</div>`;
    const summary = currentTarget === 'none'
      ? (chips <= 0 ? '筹码不足，完成任务可获得筹码。' : '稳妥模式：不押注，直接转动转盘。')
      : `押「${selectedGroup.label}」(${selectedGroup.hint}) ${currentStake} 筹码 · 押中净赢 +${currentStake * (selectedGroup.mult - 1)}，押错 -${currentStake}（完成任务回血 +2）`;
    const lockBtn = !isSpinner
      ? `<button type="button" class="pw-bet-lock" data-action="bet">${state.bets?.[seatIndex] ? '更新旁观下注' : '锁定旁观下注'}</button>`
      : '';
    return `<div class="pw-bet-box">
      <div class="pw-bet-title">${isSpinner ? '下注博弈 · 预测落点' : '观战下注 · 抢先押注'}</div>
      <div class="pw-bet-row">${targetBtns}</div>
      ${stakeBtns}
      <small class="pw-bet-hint">${summary}</small>
      ${lockBtn}
    </div>`;
  }

  function betResultsBanner() {
    const list = state.lastBetResults;
    if (!Array.isArray(list) || !list.length) return '';
    const original = deck.sectors[state.task?.originalSector]?.label;
    const title = original ? `首次转盘落点：${escape(original)} · 下注结算` : '首次转盘下注结算';
    return `<div class="pw-bet-results"><small>${title}（免费换题不重新结算）</small>${list.map(r => {
      if (r.voided) return `<small class="pw-bet-outcome">${name(r.seat)} 押注「${escape(r.label)}」无可抽题目，本次不扣筹码</small>`;
      const text = r.won
        ? `${name(r.seat)} 押中「${escape(r.label)}」${r.mult}x · +${r.delta} 筹码`
        : `${name(r.seat)} 未中「${escape(r.label)}」· ${r.delta} 筹码`;
      return `<small class="pw-bet-outcome ${r.won ? 'is-win' : 'is-loss'}">${text}</small>`;
    }).join('')}</div>`;
  }

  function controls() {
    const { task, currentPlayer, canChain } = state;
    if (state.winner !== null) return local ? '<button data-again>再玩一局</button>' : '';
    if (!task) {
      if (!local && me !== currentPlayer) return '等待转盘';
      const hasBet = !!activeBetPayload(betSeat());
      const spinLabel = canChain ? '连锁加转' : (hasBet ? '下注并转动转盘' : '转动转盘');
      const maximum = cap ?? 'light';
      const choices = PartyWheel.tiers.map((tier, index) =>
        `<option value="${tier}" ${tier === state.tier ? 'selected' : ''}
          ${index > PartyWheel.tiers.indexOf(maximum) ? 'disabled' : ''}>${tierNames[tier]}</option>`).join('');
      return `<label>强度 <select id="pwTier">${choices}</select></label>` +
        (canChain ? '<button data-action="pass_bonus">结束本轮</button>' : '') +
        `<button class="ps-primary" data-action="spin">${spinLabel}</button>`;
    }
    const skipLabel = task.special === 'pass' ? '跳过（免记）' : '跳过';
    const redraw = `<button data-action="redraw">换一题 · ${state.tier === 'light' ? '保持轻松' : '降一级'}（免费）</button>`;
    const skip = local
      ? [task.actor, task.partner].map(seat => `<button data-action="skip" data-skip-seat="${seat}">${name(seat)} ${skipLabel}</button>`).join('')
      : `<button data-action="skip">${skipLabel}</button>`;
    if (task.pendingTransfer && (local || me === currentPlayer)) {
      return redraw + skip + '<button data-action="cancel_transfer">取消互换</button>' +
        '<button class="ps-primary" data-action="confirm_transfer">确认互换</button>';
    }
    if (local || me === task.actor) return redraw + skip + '<button class="ps-primary" data-action="complete">双方已完成</button>';
    return '等待执行者确认' + (PartyWheel.canSkip(state, me) ? redraw + skip : '');
  }

  function draw(spinning = false, fresh = spinning) {
    closeResult();
    if (!state.task) seconds = 0;
    else if (fresh) seconds = 15;
    if (local) save();
    const { task, sector, currentPlayer, turns, winner, canChain } = state;
    const done = winner !== null;
    if (local) document.getElementById('pwFreeze').hidden = done;
    const shortTable = !local && state.left.filter(left => !left).length < 2;
    const title = done ? (shortTable ? '人数不足，本局结束' : '本局结束') : '轮到 ' + name(currentPlayer);
    const selected = sector !== null && deck.sectors[sector];
    const toAngle = Number.isFinite(state.angle) ? state.angle : -(sector ?? 0) * 30;
    const fromAngle = spinning && Number.isFinite(state.prevAngle) ? state.prevAngle : toAngle;
    const effect = task?.pendingTransfer
      ? `待确认：将上方任务交给 ${name(task.partner)} 执行，${name(task.actor)} 改为搭档。`
      : task?.special === 'transfer' && task.actor === currentPlayer
        ? `已取消互换，继续由 ${name(task.actor)} 执行。`
        : task?.special === 'chain' && state.bonus ? '本轮的加转机会已用完。' : effects[task?.special];
    const taskText = task ? `<small>${task.redrawn ? '换题结果 · ' : ''}${selected.label} · ${tierNames[task.tier]}</small>
      <p>${escape(task.text)}</p>
      <small>执行者 ${name(task.actor)} · 搭档 ${name(task.partner)}</small>
      ${task.special ? `<small class="pw-effect">${effect}</small>` : ''}` :
      (canChain ? '<p>连锁已生效。双方可商量是否加转。</p>' : '');
    root.innerHTML = `<section class="ps-panel pw-panel">
      ${preferences()}<small>情趣转盘 · ${done ? '谢谢参与' : '第 ' + (turns[currentPlayer] + 1) + ' / ' + PartyWheel.rounds + ' 轮'}</small>
      <h2>${title}</h2>
      ${done ? '' : `<small>当前强度 · ${tierNames[state.tier]}</small>`}
      ${chipsBar()}
      ${done ? '' : wheel(sector ?? 0, fromAngle, toAngle, spinning)}
      <div class="pw-result ${spinning ? 'pw-reveal' : ''}" aria-live="polite">
        ${betResultsBanner()}${taskText}${bettingBox()}${controls()}
      </div>
      <dialog class="pw-full" aria-label="转盘结果">
        <button data-close>收起（<output></output> 秒）</button>
        <button data-freeze>暂停</button>
      </dialog>
      ${local ? `<small>跳过次数 · ${roles.map((role, i) => role + ' ' + localSkips[i]).join(' / ')}</small>` : ''}
      ${notice}${credit}</section>`;
    root.querySelectorAll('[data-bet-target]').forEach(button => {
      button.onclick = () => {
        if (frozen) return;
        betDraft.target = button.dataset.betTarget;
        const maxStake = Math.min(PartyWheel.MAX_STAKE ?? 5, currentChips(betSeat()));
        if (betDraft.stake > maxStake && maxStake >= 1) betDraft.stake = maxStake;
        draw(false);
      };
    });
    root.querySelectorAll('[data-bet-stake]').forEach(button => {
      button.onclick = () => {
        if (frozen) return;
        betDraft.stake = Number(button.dataset.betStake);
        draw(false);
      };
    });
    bindSettings();
    const tier = root.querySelector('#pwTier');
    if (tier) tier.onchange = () => move('set_tier', state.currentPlayer, tier.value);
    root.querySelectorAll('[data-action]').forEach(button => {
      button.onclick = () => {
        if (button.dataset.action === 'confirm_transfer') {
          PartyUI.dialog('确认互换任务角色', root.querySelector('.pw-effect').textContent, () => {
            if (button.isConnected) move('confirm_transfer');
          });
          return;
        }
        const targetSeat = button.dataset.action === 'bet'
          ? betSeat()
          : (button.dataset.skipSeat === undefined ? seatToAct() : Number(button.dataset.skipSeat));
        move(button.dataset.action, targetSeat);
      };
    });
    const again = root.querySelector('[data-again]');
    if (again) again.onclick = setup;
    root.querySelector('.pw-panel').classList.toggle('pw-paused', frozen);
    if (spinning && !window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      root.querySelector('.pw-dial').onanimationend = showResult;
    } else showResult();
  }

  function setFrozen(value) {
    if (value === frozen) return;
    frozen = value;
    if (value) {
      closeResult();
      if (local && state) save();
    } else if (state && deck) draw();
    root?.querySelector('.pw-panel')?.classList.toggle('pw-paused', frozen);
  }

  async function load() {
    if (loading) return;
    loading = true;
    if (root) root.textContent = '正在加载词库…';
    try {
      const response = await fetch('/partywheel.json');
      deck = await response.json();
    } catch {
      if (root) {
        PartyUI.notice('词库加载失败');
      root.innerHTML = '<button>词库加载失败，点此重试</button>';
        root.querySelector('button').onclick = load;
      }
      return;
    } finally {
      loading = false;
    }
    if (local) restore();
    else if (root) {
      draw(pendingSpin);
      pendingSpin = false;
    }
  }

  if (local) {
    const pause = document.getElementById('pwPaused');
    bindPartyFreeze(document.getElementById('pwFreeze'), pause, setFrozen);
    const back = document.querySelector?.('nav a');
    if (back) back.onclick = event => {
      if (!state || state.winner !== null) return;
      event.preventDefault();
      PartyUI.dialog('返回大厅', '本局进度将保留，重新进入转盘可继续。确认返回大厅？', () => {
        save();
        location.href = back.href;
      });
    };
    load();
  } else {
    window.gameRenderers = window.gameRenderers || new Map();
    window.gameRenderers.set('partywheel', {
      render(next, container, index) {
        const fresh = !!next.task && (next.spins !== state?.spins || next.task.id !== state?.task?.id);
        const spinning = fresh && !!state && !state.task;
        cap = window.roomCommon?.effectiveCap;
        if (spinning) betDraft = { target: 'none', stake: 1 };
        state = next;
        root = container;
        me = index;
        frozen = !!window.roomCommon?.frozen;
        if (deck) draw(spinning, fresh);
        else {
          pendingSpin ||= spinning;
          seconds = next.task ? 15 : 0;
          load();
        }
      },
      onSafety(common) {
        setFrozen(common.frozen);
        if (cap !== common.effectiveCap) {
          cap = common.effectiveCap;
          if (state && deck && !state.task) draw();
        }
      },
      onReturnToLobby() { closeResult(); seconds = 0; root = state = null; pendingSpin = false; betDraft = { target: 'none', stake: 1 }; },
    });
  }
})();
