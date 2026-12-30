// Reel timing and Web Animations adapted from johakr/html5-slot-machine
// Copyright (c) 2017 Johannes Kronmüller, MIT. See /peachslots-LICENSE.txt.
(() => {
  const rules = PeachSlots;
  const local = document.getElementById('psLocal');
  const columns = ['地点', '动作', '部位'];
  const tiers = { light: '轻松', medium: '进阶', heavy: '挑战' };
  function currentMode() {
    const online = !local && window.roomCommon?.mode;
    if (online === 'couple' || online === 'swap') return online;
    return typeof PartyMode !== 'undefined' ? PartyMode.readMode() : 'swap';
  }
  const effects = {
    wild: '任选一列，换一个同档词。',
    hold: '选一列保留，另外两列重新转动。',
    double: `本次完成可获得 ${rules.DOUBLE_POINTS} 点（上限 ${rules.WIN_SCORE}）。`,
    swap: currentMode() === 'couple'
      ? `本轮已重新配对，双人时互换执行者（完成仍计入当前摇奖者 +${rules.BASE_POINTS}）。`
      : `本轮已重新配对，双人时交换执行者（完成仍计入当前摇奖者 +${rules.BASE_POINTS}）。`,
  };
  const credit = '<a class="ps-credit" href="/peachslots-LICENSE.txt">转轮 · Johannes Kronmüller · MIT</a>';
  const escape = text => String(text).replaceAll('&', '&amp;').replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;').replaceAll('"', '&quot;');
  const reelIcons = [
    [
      { id: 'place-pin', paths: '<path d="M12 21s-6-5.5-6-10a6 6 0 1 1 12 0c0 4.5-6 10-6 10Z"/><circle cx="12" cy="11" r="2.2"/>' },
      { id: 'place-window', paths: '<rect x="4" y="3.5" width="16" height="17" rx="3"/><line x1="12" y1="3.5" x2="12" y2="20.5"/><line x1="4" y1="12" x2="20" y2="12"/>' },
      { id: 'place-lamp', paths: '<path d="M7 11l2-6h6l2 6H7Z"/><line x1="12" y1="11" x2="12" y2="19.5"/><line x1="8.5" y1="19.5" x2="15.5" y2="19.5"/>' },
      { id: 'place-sofa', paths: '<path d="M4 13v-2a2 2 0 0 1 2-2h12a2 2 0 0 1 2 2v2"/><path d="M3 13h18v4a1.5 1.5 0 0 1-1.5 1.5h-15A1.5 1.5 0 0 1 3 17v-4Z"/><line x1="6" y1="18.5" x2="6" y2="20.5"/><line x1="18" y1="18.5" x2="18" y2="20.5"/>' },
    ],
    [
      { id: 'action-sparkle', paths: '<path d="M12 3l2.1 5.6L19.7 11l-5.6 2.1L12 19l-2.1-5.9L4.3 11l5.6-2.4L12 3Z"/><path d="M18.5 4.2l.6 1.5 1.5.6-1.5.6-.6 1.5-.6-1.5-1.5-.6 1.5-.6.6-1.5Z"/>' },
      { id: 'action-feather', paths: '<path d="M19.5 4.5c-4.5.2-8.2 2.4-11 6.2-1.8 2.4-2.8 5.2-3.5 8.8 3.6-.7 6.4-1.7 8.8-3.5 3.8-2.8 6-6.5 6.2-11Z"/><path d="M5 19.5L14.5 10"/>' },
      { id: 'action-touch', paths: '<circle cx="12" cy="11.5" r="2.2"/><path d="M7.6 11.5a4.4 4.4 0 0 1 8.8 0"/><path d="M4.8 11.5a7.2 7.2 0 0 1 14.4 0"/><line x1="12" y1="13.8" x2="12" y2="20"/>' },
      { id: 'action-bloom', paths: '<path d="M12 4.5c2.2 0 4 1.8 4 4 0 3.2-4 6.5-4 6.5s-4-3.3-4-6.5c0-2.2 1.8-4 4-4Z"/><path d="M5.5 18.5c2-1.6 4.2-2.2 6.5-2.2s4.5.6 6.5 2.2"/>' },
    ],
    [
      { id: 'part-heart', paths: '<path d="M12 20s-7-4.5-7-9.6A4.2 4.2 0 0 1 12 7.2a4.2 4.2 0 0 1 7 3.2C19 15.5 12 20 12 20Z"/>' },
      { id: 'part-double-heart', paths: '<path d="M9.6 18.6s-5.2-3.3-5.2-7A3.2 3.2 0 0 1 9.6 9a3.2 3.2 0 0 1 5.2 2.6c0 3.7-5.2 7-5.2 7Z"/><path d="M15.4 15.8c2.1-1.6 4.3-3.7 4.3-6.1a2.7 2.7 0 0 0-4.4-2"/>' },
      { id: 'part-heart-spark', paths: '<path d="M12 20.2s-7.1-4.6-7.1-9.8A4.2 4.2 0 0 1 12 7.3a4.2 4.2 0 0 1 7.1 3.1c0 5.2-7.1 9.8-7.1 9.8Z"/><path d="M12 10.2l1.1 2.1 2.1 1.1-2.1 1.1L12 16.6l-1.1-2.1-2.1-1.1 2.1-1.1L12 10.2Z"/>' },
      { id: 'part-heart-arc', paths: '<path d="M12 19.8s-6.8-4.4-6.8-9.3A4.1 4.1 0 0 1 12 7.4a4.1 4.1 0 0 1 6.8 3.1c0 4.9-6.8 9.3-6.8 9.3Z"/><path d="M9 10.8a2.2 2.2 0 0 1 3-1.4"/>' },
    ],
  ];

  function hashWord(word) {
    let sum = 0;
    for (const ch of String(word)) sum = (sum * 31 + ch.charCodeAt(0)) >>> 0;
    return sum;
  }

  function pickReelIcon(colIndex, word) {
    const variants = reelIcons[colIndex] || reelIcons[0];
    if (!word) return variants[0];
    const text = String(word);
    if (colIndex === 0) {
      if (/[灯光台]/.test(text)) return variants[2];
      if (/[窗镜帘门]/.test(text)) return variants[1];
      if (/[沙椅垫枕毯床]/.test(text)) return variants[3];
    } else if (colIndex === 1) {
      if (/[拂扫滑羽丝]/.test(text)) return variants[1];
      if (/[指碰贴手点]/.test(text)) return variants[2];
      if (/[诗夸花吻吹赞色]/.test(text)) return variants[3];
    }
    return variants[hashWord(text) % variants.length];
  }

  function reelSvg(colIndex, word) {
    const icon = pickReelIcon(colIndex, word);
    return `<svg class="ps-reel-svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" data-icon="${icon.id}">${icon.paths}</svg>`;
  }

  function reelCell(colIndex, word) {
    if (!word) {
      return `<span class="ps-reel-cell ps-idle-mark" data-col="${colIndex}"><span class="ps-reel-icon">${reelSvg(colIndex, null)}</span></span>`;
    }
    return `<span class="ps-reel-cell" data-col="${colIndex}"><span class="ps-reel-icon">${reelSvg(colIndex, word)}</span><span class="ps-reel-word">${escape(word)}</span></span>`;
  }
  let root, state, me, deck, loading, roles, cap, frozen = false;
  let animations = [];

  const reelDuration = index => (1 + Math.pow(index / 2, 2)) * 750;
  const reelElapsed = animation => Number.isFinite(animation.currentTime) ? Math.max(0, animation.currentTime) : 0;
  const reelSettled = entry => entry.landed || entry.animation.playState === 'finished' ||
    reelElapsed(entry.animation) >= reelDuration(entry.column);

  // Only paused animation progress is persistent. The gameplay outcome has
  // already been committed; this is just the remaining visual presentation.
  function pausedSpinSnapshot() {
    if (!frozen || !state?.task) return null;
    const reels = [null, null, null];
    for (const entry of animations) {
      if (!reelSettled(entry)) reels[entry.column] = { from: entry.from, elapsed: reelElapsed(entry.animation) };
    }
    return reels.some(Boolean) ? { revision: state.revision, reels } : null;
  }

  function validPausedSpin(saved) {
    if (!frozen || !state.task || saved?.revision !== state.revision ||
        !Array.isArray(saved.reels) || saved.reels.length !== columns.length || !saved.reels.some(Boolean)) return null;
    return saved.reels.every((reel, i) => reel === null ||
      (reel && Number.isFinite(reel.elapsed) && reel.elapsed >= 0 && reel.elapsed < reelDuration(i) &&
        (reel.from === null || (deck[state.task.tier][i].includes(reel.from) && reel.from !== state.task.words[i]))))
      ? saved : null;
  }

  function setInGame(active) {
    document.body?.classList?.toggle('ps-in-game', !!active);
  }

  function load() {
    if (loading) return;
    loading = true;
    if (root) root.textContent = '正在加载词库…';
    fetch('/peachslots.json').then(response => response.json()).then(data => {
      loading = false;
      deck = data;
      if (local) restore();
      else if (root) draw();
    }).catch(() => {
      loading = false;
      if (!root) return;
      PartyUI.notice('词库加载失败');
      root.innerHTML = '<button>词库加载失败，点此重试</button>';
      root.querySelector('button').onclick = load;
    });
  }

  const saveKey = currentMode() === 'couple' ? 'peachslots.local.couple.v1' : 'peachslots.local.v1';

  const fourSeats = [
    { name: 'A1', avatar: '夫' }, { name: 'A2', avatar: '妻' },
    { name: 'B1', avatar: '夫' }, { name: 'B2', avatar: '妻' },
  ];

  function localRoles(count) {
    if (currentMode() === 'couple') {
      return typeof PartyMode !== 'undefined' ? PartyMode.coupleRoles(count) : Array.from({ length: count }, (_, i) => '玩家' + String.fromCharCode(65 + i));
    }
    if (count === 4) return fourSeats.map(seat => seat.name + '（' + seat.avatar + '）');
    return Object.values(ROLE_PRESETS['3p_hwb']).slice(0, count);
  }

  function saveDeckHistory() {
    if (!state || typeof PartyDeck === 'undefined') return null;
    const tracker = PartyDeck.getTracker(state);
    return {
      round: PartyDeck.currentLocalDraw(state, 'peachslots:round'),
      buckets: [...tracker.buckets].map(([key, bucket]) => [key, {
        seen: [...bucket.seen], recent: bucket.recent.slice(), draws: bucket.draws,
      }]),
    };
  }

  function restoreDeckHistory(saved) {
    if (!saved || typeof PartyDeck === 'undefined' || !Number.isSafeInteger(saved.round) ||
        saved.round < 0 || saved.round > state.revision || saved.round > 10000 ||
        !Array.isArray(saved.buckets) || saved.buckets.length > 9) return;
    const tracker = PartyDeck.createTracker({ icebreakerRounds: 0 });
    const activeDeck = rules.filterDeck(deck, currentMode());
    const used = new Set();
    for (const row of saved.buckets) {
      if (!Array.isArray(row) || row.length !== 2) return;
      const [key, data] = row;
      const match = typeof key === 'string' && /^peachslots:(light|medium|heavy):([0-2])$/.exec(key);
      if (!match || used.has(key) || !data || !Array.isArray(data.seen) || !Array.isArray(data.recent) ||
          !Number.isSafeInteger(data.draws) || data.draws < 0 || data.draws > saved.round) return;
      const pool = activeDeck[match[1]][Number(match[2])];
      if (data.seen.length > pool.length || data.recent.length > 64 ||
          data.seen.some(word => !pool.includes(word)) || new Set(data.seen).size !== data.seen.length ||
          data.recent.some(word => !data.seen.includes(word)) || new Set(data.recent).size !== data.recent.length ||
          data.draws < data.seen.length) return;
      used.add(key);
      const entry = tracker.bucket(key);
      entry.seen = new Set(data.seen);
      entry.recent = data.recent.slice();
      entry.draws = data.draws;
    }
    PartyDeck.bindState(state, tracker, { icebreakerRounds: 0 });
    for (let i = 0; i < saved.round; i++) PartyDeck.nextLocalDraw(state, 'peachslots:round');
  }

  function save(pausedSpin = pausedSpinSnapshot()) {
    if (!local || !roles) return;
    try {
      localStorage.setItem(saveKey, JSON.stringify({
        version: 1, mode: currentMode(), count: roles.length, cap, state,
        pause: frozen ? { frozen: true, condition: 'explicit_resume' } : null,
        deckHistory: saveDeckHistory(),
        ...(pausedSpin ? { pausedSpin } : {}),
      }));
    } catch {
      // Storage can be disabled in private browsing.
    }
  }

  function validGame(game, count) {
    const seat = index => Number.isInteger(index) && index >= 0 && index < count;
    if (game?._mode !== currentMode() || !Array.isArray(game?.scores) || game.scores.length !== count ||
        !game.scores.every(score => Number.isInteger(score) && score >= 0 && score <= 100) ||
        !Array.isArray(game.left) || game.left.length !== count || !game.left.every(left => left === false) ||
        !seat(game.currentPlayer) || !Number.isSafeInteger(game.revision) || game.revision < 0 ||
        !(game.winner === null || seat(game.winner))) return false;
    const task = game.task;
    const last = game.lastScore;
    if (last != null && (!seat(last.seat) || !['complete', 'skip'].includes(last.action) ||
        !Number.isInteger(last.delta) || last.delta < 0 || last.delta > rules.DOUBLE_POINTS ||
        last.total !== game.scores[last.seat] || (last.action === 'skip' && last.delta !== 0))) return false;
    if (game.winner !== null && (game.scores[game.winner] !== rules.WIN_SCORE || task !== null)) return false;
    if (task === null) return true;
    const activeDeck = rules.filterDeck(deck, currentMode());
    return game.winner === null && seat(task?.actor) && seat(task.partner) && task.actor !== task.partner &&
      typeof task.used === 'boolean' &&
      (!task.swap || (seat(task.swap.actor) && seat(task.swap.partner))) &&
      (task.special === null || Object.hasOwn(rules.specials, task.special)) &&
      rules.levels.includes(task.tier) && rules.levels.indexOf(task.tier) <= rules.levels.indexOf(cap) &&
      Array.isArray(task.words) && task.words.length === 3 &&
      task.words.every((word, i) => activeDeck[task.tier][i].includes(word));
  }

  function restore() {
    const freshEntry = typeof PartyUI !== 'undefined' && typeof PartyUI.consumeFreshLocal === 'function' && PartyUI.consumeFreshLocal();
    let saved;
    try {
      saved = JSON.parse(localStorage.getItem(saveKey));
    } catch {
      return setup();
    }
    // Preserve valid pre-version snapshots stored under this existing key.
    if ((saved?.version != null && (saved.version !== 1 || saved.mode !== currentMode())) ||
        !(currentMode() === 'couple' ? [2] : [2, 3, 4]).includes(saved?.count) || !rules.levels.includes(saved.cap)) return setup();
    roles = localRoles(saved.count);
    cap = saved.cap;
    if (freshEntry || !validGame(saved.state, saved.count)) return setup();
    state = saved.state;
    frozen = state.winner === null && saved.pause?.frozen === true;
    restoreDeckHistory(saved.deckHistory);
    document.getElementById('psFreeze').hidden = state.winner !== null;
    // Older saves and active (not paused) reloads still settle immediately.
    // If we paused during spin, recreate only the interrupted visual reels.
    draw(null, validPausedSpin(saved.pausedSpin));
    if (frozen) showPause();
  }

  function setup() {
    state = null;
    frozen = false;
    document.getElementById('psFreeze').hidden = true;
    setInGame(false);
    const isCouple = currentMode() === 'couple';
    const defaultCount = roles ? roles.length : (isCouple ? 2 : 3);
    root.innerHTML = `<section class="ps-panel ps-slots ps-slots-setup">
      <div class="ps-setup-hero"><img class="ps-cover" alt="桃色老虎机：显示三颗红心的金色三列老虎机" src="/assets/party/peachslots.webp"></div>
      <div class="ps-setup-title">
        <h1>桃色老虎机</h1>
        <p class="ps-setup-sub">18+ · 先约定边界。每次互动都需双方同意，任何人可暂停。</p>
      </div>
      <div class="ps-setup-fields">
        <label class="ps-setup-row"><span>同屏人数</span><select id="psCount">${(currentMode() === 'couple' ? [2] : [2, 3, 4]).map(n =>
          `<option${n === defaultCount ? ' selected' : ''}>${n}</option>`).join('')}</select></label>
        <p id="psSeats"></p>
        <label class="ps-setup-row"><span>共同上限</span><select id="psCap"><option value="light">轻松 · 隔空互动</option>
          <option value="medium">进阶 · 轻触</option><option value="heavy">挑战 · 亲吻</option></select></label>
      </div>
      <p class="ps-setup-rule">按参与者能接受的最低档选择。当前摇奖者完成加 ${rules.BASE_POINTS}（双倍加 ${rules.DOUBLE_POINTS}），跳过不扣分，先到 <span class="ps-no-break">${rules.WIN_SCORE} 获胜。</span></p>
      <footer class="ps-dock"><button class="ps-primary ps-gold-btn">开始轮玩</button></footer>
      <div class="ps-foot">${credit}</div></section>`;
    const count = root.querySelector('#psCount');
    const intensity = root.querySelector('#psCap');
    if (roles) count.value = String(roles.length);
    if (cap) intensity.value = cap;
    count.onchange = intensity.onchange = () => {
      roles = localRoles(Number(count.value));
      cap = intensity.value;
      save();
      root.querySelector('#psSeats').textContent = roles.join(' · ');
    };
    count.onchange();
    root.querySelector('button').onclick = () => {
      cap = intensity.value;
      state = rules.createState();
      state._mode = currentMode();
      rules.initGame(state, roles.length);
      document.getElementById('psFreeze').hidden = false;
      draw();
    };
  }

  function name(index, withAvatar = true) {
    if (local) {
      const seat = currentMode() !== 'couple' && roles.length === 4
        ? fourSeats[index]
        : { name: roles[index], avatar: roles[index] };
      return withAvatar ? PartyUI.avatarLabel(index, seat.avatar, seat.name) : seat.name;
    }
    if (state.left[index]) return `玩家${index + 1}（已离房）`;
    const seat = window.roomCommon?.seats.find(s => s.index === index);
    const label = seat ? escape(seat.nickname) + ' · ' + escape(seat.label) : escape(window.getPlayerName(index));
    return withAvatar ? PartyUI.avatarLabel(index, seat?.nickname, label) : label;
  }

  function move(action, extra = {}) {
    if (frozen || animations.length) return;
    const request = { action, revision: state.revision, ...extra };
    if (!local) return window.makeGameMove(request);
    const previous = state.task?.words.slice();
    if (!rules.handleMove(request, state, state.currentPlayer, deck, cap)) draw(previous);
  }

  function setFrozen(value) {
    frozen = value;
    for (const entry of animations) {
      // play() on an already finished WAAPI animation restarts it.
      if (reelSettled(entry)) continue;
      if (value) entry.animation.pause();
      else entry.animation.play();
    }
    if (local && state) save();
  }

  function spin(previous, playback) {
    const reels = root.querySelectorAll('.ps-strip');
    if (!reels[0]?.animate || window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return;
    const controls = root.querySelector('.ps-result');
    const machine = root.querySelector('.ps-machine');
    const running = [];
    reels.forEach((strip, i) => {
      const target = state.task.words[i];
      // A null saved entry was already stopped (or held); don't animate it.
      const resume = playback?.reels[i];
      if (playback ? !resume : previous?.[i] === target) return;
      const from = resume ? resume.from : previous?.[i] || null;
      const items = deck[state.task.tier][i];
      const tape = [from, ...items, target];
      strip.innerHTML = tape.map(word => reelCell(i, word)).join('');
      const animation = strip.animate([
        { top: '0%', filter: 'blur(0)' },
        { filter: 'blur(2px)', offset: 0.5 },
        { top: -(tape.length - 1) * 100 + '%', filter: 'blur(0)' },
      ], { duration: reelDuration(i), easing: 'ease-in-out', fill: 'forwards' });
      if (frozen) animation.pause();
      if (resume) animation.currentTime = resume.elapsed;
      running.push({ animation, reel: strip.parentElement, column: i, from, landed: false });
    });
    animations = running;
    if (!running.length) return;
    machine?.classList?.add('is-spinning');
    if (controls) controls.hidden = true;
    const progress = root.querySelector('.ps-progress');
    let stopped = reels.length - running.length;
    function update() {
      if (progress) progress.textContent = `转动中 · 已停 ${stopped} / ${reels.length} 列`;
    }
    update();
    const batch = animations;
    Promise.allSettled(running.map(entry => entry.animation.finished.then(() => {
      if (animations !== batch) return;
      entry.landed = true;
      stopped++;
      entry.reel?.classList?.add('is-landed');
      update();
    }))).then(() => {
      if (animations !== batch) return;
      animations = [];
      machine?.classList?.remove('is-spinning');
      if (progress) progress.textContent = '';
      if (controls) controls.hidden = false;
      if (local && frozen) save();
    });
  }

  function specialControls(task) {
    if (task.used || !['wild', 'hold'].includes(task.special)) return '';
    if (task.special === 'hold') {
      return columns.map((label, index) => `<button data-hold="${index}">锁${label}</button>`).join('');
    }
    return `<select aria-label="万能换词">${columns.map((label, i) =>
      `<optgroup label="${label}">${deck[task.tier][i].map((word, j) => word === task.words[i] ? '' :
        `<option value="${i}-${j}">${label} · ${escape(word)}</option>`).join('')}</optgroup>`).join('')}</select>
      <button data-wild>换词</button>`;
  }

  function draw(previous, playback = null) {
    if (local) save(playback);
    setInGame(true);
    const { task, scores, currentPlayer, winner } = state;
    const active = local || me === currentPlayer;
    const done = winner !== null;
    if (local) document.getElementById('psFreeze').hidden = done;
    const waiting = rules.participates(task, me)
      ? '<button class="ps-ghost-btn" data-action="skip">跳过</button><span class="ps-waiting-pill">等待当前玩家确认</span>'
      : '<span class="ps-waiting-pill">等待当前玩家操作</span>';
    const mode = currentMode();
    const isCouple = mode === 'couple';
    const swapTitle = isCouple ? '确认换位' : '确认换搭档';
    const points = task ? rules.pointsFor(task) : rules.BASE_POINTS;
    const specialBar = task ? specialControls(task) : '';
    const dockActions = done
      ? (local ? '<button class="ps-primary ps-gold-btn" data-again>重新开局</button>' : '')
      : !active
        ? waiting
        : task?.swap
          ? `<button class="ps-ghost-btn" data-action="skip">跳过</button><button class="ps-primary ps-gold-btn" data-action="confirm_swap">${swapTitle}</button>`
          : task
            ? `<button class="ps-ghost-btn" data-action="skip">跳过</button><button class="ps-primary ps-gold-btn" data-action="complete">已完成（${name(currentPlayer, false)} +${points}）</button>`
            : '<button class="ps-primary ps-gold-btn" data-action="spin">✦ 转动三列</button>';
    const effect = task?.swap
      ? `待确认：本轮改由 ${name(task.swap.actor, false)} 执行，搭档为 ${name(task.swap.partner, false)}。完成仍计入当前摇奖者（${name(currentPlayer, false)}）+${points}。`
      : (task?.special === 'swap' && isCouple ? `本轮已重新配对，改由另一位执行（完成仍计入当前摇奖者 +${points}）。` : effects[task?.special]);
    const specialName = task?.special ? (rules.specialLabel ? rules.specialLabel(task.special, mode) : rules.specials[task.special]) : '';
    const last = state.lastScore;
    const feedback = !task && last
      ? `<p class="ps-feedback" role="status">${last.action === 'complete'
        ? `${name(last.seat, false)} 完成${last.double ? '双倍' : ''}任务，欲望值 +${last.delta}（当前 ${last.total} / ${rules.WIN_SCORE}）`
        : `已跳过本轮，${name(last.seat, false)} 欲望值不变（${last.total} / ${rules.WIN_SCORE}）`}</p>`
      : '';
    const activeCount = scores.reduce((count, _s, i) => count + (state.left[i] ? 0 : 1), 0) || 1;
    const marquee = done
      ? '✦ 本局已决出胜负 ✦'
      : task
        ? `${tiers[task.tier]}档 · ${name(task.actor, false)} → ${name(task.partner, false)}${specialName ? ' · ' + specialName : ''}`
        : `待摇奖 · 完成 +${rules.BASE_POINTS} / 双倍 +${rules.DOUBLE_POINTS}`;
    root.innerHTML = `<section class="ps-panel ps-slots ps-slots-play">
      <header class="ps-head">
        <small class="ps-eyebrow">桃色老虎机 · 欲望值先到 ${rules.WIN_SCORE} 获胜</small>
        <h2>${done ? (winner === -1 ? '本局结束' : name(winner) + ' 获胜') : '轮到 ' + name(currentPlayer)}</h2>
      </header>
      <div class="ps-scores" style="--ps-players:${activeCount}">${scores.map((score, i) => state.left[i] ? '' :
        `<div class="${i === currentPlayer ? 'ps-active' : ''}"><div class="ps-score-row"><span class="ps-score-name">${name(i)}</span><span class="ps-score-val"><b>${score}</b>/${rules.WIN_SCORE}</span></div>
          <progress value="${score}" max="${rules.WIN_SCORE}" aria-label="欲望值"></progress></div>`).join('')}</div>
      <div class="ps-cabinet"${task?.special ? ` data-special="${escape(task.special)}"` : ''}>
        <div class="ps-marquee"><span class="ps-marquee-dot" aria-hidden="true"></span><span class="ps-marquee-text">${marquee}</span><span class="ps-marquee-dot" aria-hidden="true"></span></div>
        <div class="ps-machine">${columns.map((label, i) => `<div class="ps-col"><small>${label}</small>
          <div class="ps-reel"><div class="ps-strip">${reelCell(i, task ? task.words[i] : null)}</div></div></div>`).join('')}</div>
        <div class="ps-progress" role="status"></div>
        ${feedback}
      </div>
      <div class="ps-result" aria-live="polite">
        ${task ? `<div class="ps-readout">
          <small class="ps-readout-meta">${tiers[task.tier]} · ${name(task.actor, false)} → ${name(task.partner, false)}</small>
          <p class="ps-readout-phrase">${escape(task.words.join(' · '))}</p>
          ${task.special ? `<p class="ps-effect">✦ ${specialName} · ${task.used ? '已使用' : effect}</p>` : ''}
        </div>` : `<p class="ps-idle-hint">${done ? '本局已结束，可重新开局再来一轮。' : '按下底部金色按钮，随机组合地点、动作与部位。'}</p>`}
        ${active && !done && !task?.swap && specialBar ? `<div class="ps-special-bar">${specialBar}</div>` : ''}
        ${dockActions ? `<footer class="ps-dock">${dockActions}</footer>` : ''}
      </div>
      <div class="ps-foot"><small>18+ · 双方自愿，随时暂停 · 完成 +${rules.BASE_POINTS}（双倍加 ${rules.DOUBLE_POINTS}），跳过不扣分</small>${credit}</div></section>`;
    root.querySelectorAll('[data-action]').forEach(button => {
      button.onclick = () => {
        if (button.dataset.action !== 'confirm_swap') return move(button.dataset.action);
        PartyUI.dialog(swapTitle, root.querySelector('.ps-effect').textContent, () => {
          if (button.isConnected) move('confirm_swap');
        });
      };
    });
    root.querySelectorAll('[data-hold]').forEach(button => {
      button.onclick = () => move('hold', { column: Number(button.dataset.hold) });
    });
    const wild = root.querySelector('[data-wild]');
    if (wild) wild.onclick = () => {
      const [column, index] = root.querySelector('select').value.split('-').map(Number);
      const word = deck[task.tier][column][index];
      PartyUI.dialog('确认换词', `将本轮${columns[column]}从「${task.words[column]}」换为「${word}」？`, () => {
        if (wild.isConnected) move('wild', { column, word });
      });
    };
    const again = root.querySelector('[data-again]');
    if (again) again.onclick = () => {
      document.getElementById('psFreeze').hidden = true;
      setup();
    };
    if (task && (previous !== null || playback)) spin(previous, playback);
    // If reduced motion or WAAPI is unavailable, retain the pause but settle
    // the visuals, without keeping a stale pending animation.
    if (local && playback) save();
  }

  function reset() {
    for (const entry of animations) entry.animation.cancel();
    animations = [];
    setInGame(false);
    root = state = null;
  }

  function showPause() {
    const pause = document.getElementById('psPaused');
    if (!pause.open) {
      pause.returnValue = '';
      pause.showModal();
    }
  }

  function leaveLocal() {
    const navigate = () => {
      save();
      location.href = typeof PartyMode !== 'undefined' ? PartyMode.withMode('/', currentMode()) : '/';
    };
    if (!state || state.winner !== null) return navigate();
    const message = '本局尚未结束。返回大厅会保留当前进度，下次可以继续轮玩。确定返回吗？';
    if (typeof PartyUI !== 'undefined' && typeof PartyUI.dialog === 'function') PartyUI.dialog('返回大厅', message, navigate);
    else if (typeof window.confirm === 'function' && window.confirm(message)) navigate();
  }

  if (local) {
    root = local;
    const pause = document.getElementById('psPaused');
    document.getElementById('psFreeze').onclick = () => {
      setFrozen(true);
      showPause();
    };
    const back = document.getElementById('psLeavePaused');
    if (back) back.onclick = leaveLocal;
    pause.oncancel = e => e.preventDefault();
    pause.onclose = () => {
      if (pause.returnValue === 'resume') setFrozen(false);
      else if (frozen && state) showPause();
    };
    document.addEventListener('click', event => {
      if (!state || state.winner !== null || !event.target.closest?.('a.ps-nav-link, a.gn-nav-back')) return;
      event.preventDefault();
      leaveLocal();
    });
    load();
  } else {
    window.gameRenderers = window.gameRenderers || new Map();
    window.gameRenderers.set('peachslots', {
      render(next, container, index) {
        if (animations.length && root === container && state?.revision === next.revision && next.task) return;
        const previous = state && next.revision !== state.revision ? state.task?.words : null;
        reset();
        root = container;
        state = next;
        me = index;
        frozen = !!window.roomCommon?.frozen;
        if (deck) draw(previous);
        else load();
      },
      onSafety(common) { setFrozen(common.frozen); },
      onReturnToLobby: reset,
    });
  }
})();
