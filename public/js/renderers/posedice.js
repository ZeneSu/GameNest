// CSS D6 renderer inspired by Sarah Rosanna Busch's dice roller (MIT).
// See /posedice-LICENSE.txt. Only the rules engine selects the landing faces.
(() => {
  const local = document.getElementById('pdLocal');
  const labels = ['动作', '部位', '姿势', '时长'];
  const tierNames = { light: '轻松', medium: '进阶', heavy: '挑战' };
  const credit = '<a class="ps-credit" href="/posedice-LICENSE.txt">3D 骰子参考 · Sarah Rosanna Busch · MIT</a>';
  const notice = '<small>18+ · 每次先确认双方意愿，随时可暂停或跳过。</small>';
  const angles = [[0, 0], [0, 90], [90, 0], [-90, 0], [0, -90], [0, 180]];
  let root = local;
  let deck, state, me, roles, cap;
  let loading = false;
  let frozen = false;
  let pendingRoll = false;
  let pendingRevision = null;
  function currentMode() {
    const online = !local && window.roomCommon?.mode;
    if (online === 'couple' || online === 'swap') return online;
    return typeof PartyMode !== 'undefined' ? PartyMode.readMode() : 'swap';
  }
  const saveKey = currentMode() === 'couple' ? 'posedice.local.couple.v1' : 'posedice.local.v1';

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
        count: roles.length,
        cap,
        state,
        pause: frozen ? { frozen: true, condition: 'explicit_resume' } : null,
      }));
    } catch {
      // Storage can be disabled in private browsing.
    }
  }

  function validGame(game, count) {
    const seat = index => Number.isInteger(index) && index >= 0 && index < count;
    if (!Number.isInteger(game?.round) || game.round < 1 || game.round > PoseDice.rounds ||
        !Array.isArray(game.turns) || game.turns.length !== count ||
        !game.turns.every(turn => Number.isInteger(turn) && turn >= 0 && turn <= PoseDice.rounds) ||
        !Array.isArray(game.left) || game.left.length !== count || !game.left.every(left => left === false) ||
        !seat(game.currentPlayer) || !Number.isSafeInteger(game.revision) || game.revision < 0 ||
        !(game.winner === null || game.winner === -1)) return false;
    const task = game.task;
    if (task === null) return true;
    return game.winner === null && PoseDice.tiers.includes(task?.tier) &&
      PoseDice.tiers.indexOf(task.tier) <= PoseDice.tiers.indexOf(cap) &&
      seat(task.partner) && Array.isArray(task.faces) && task.faces.length === 4 &&
      task.faces.every(face => Number.isInteger(face) && face >= 1 && face <= 6);
  }

  function restore() {
    const freshEntry = typeof PartyUI !== 'undefined' && typeof PartyUI.consumeFreshLocal === 'function' && PartyUI.consumeFreshLocal();
    let saved;
    try {
      saved = JSON.parse(localStorage.getItem(saveKey));
    } catch {
      return setup();
    }
    if (!(currentMode() === 'couple' ? [2] : [2, 3, 4]).includes(saved?.count) || !PoseDice.tiers.includes(saved.cap)) return setup();
    roles = localRoles(saved.count);
    cap = saved.cap;
    if (freshEntry || saved.state?.winner !== null || !validGame(saved.state, saved.count)) {
      state = null;
      frozen = false;
      if (freshEntry || saved.state?.winner !== null) save();
      return setup();
    }
    state = saved.state;
    frozen = !!(saved.pause && saved.pause.frozen === true);
    document.getElementById('pdFreeze').hidden = false;
    draw(false);
    if (frozen) {
      const pause = document.getElementById('pdPaused');
      if (pause && !pause.open && typeof pause.showModal === 'function') pause.showModal();
    }
  }

  function name(index) {
    if (local) return PartyUI.avatarLabel(index, roles[index], roles[index]);
    const seat = window.roomCommon?.seats.find(s => s.index === index);
    const label = seat ? escape(seat.nickname) + ' · ' + escape(seat.label) : escape(window.getPlayerName(index));
    return PartyUI.avatarLabel(index, seat?.nickname, label);
  }

  function dice(tier, faces, rolling, resolvedWords = null) {
    return `<div class="pd-tray ${rolling ? 'pd-roll' : ''}">${labels.map((label, die) => {
      const face = faces[die];
      const [x, y] = angles[face - 1];
      const activeWord = Array.isArray(resolvedWords) && typeof resolvedWords[die] === 'string'
        ? resolvedWords[die] : deck[tier][die][face - 1];
      const sides = deck[tier][die].map((word, i) => {
        const [a, b] = angles[i];
        const text = i + 1 === face ? activeWord : word;
        return `<span class="pd-side" aria-hidden="${face !== i + 1}"
          style="--a:${a}deg;--b:${b}deg">${escape(text)}</span>`;
      }).join('');
      return `<div class="pd-die"><small>${label}</small>
        <div class="pd-cube" data-die="${die}" data-face="${face}" data-word="${escape(activeWord)}" style="--x:${-x}deg;--y:${-y}deg;--delay:${die * 75}ms">${sides}</div></div>`;
    }).join('')}</div>`;
  }

  function setup() {
    state = null;
    const selectedCount = roles?.length || (currentMode() === 'couple' ? 2 : 3);
    document.getElementById('pdFreeze').hidden = true;
    root.innerHTML = `<section class="ps-panel pd-panel">
      <h1>姿势骰</h1>${notice}
      ${dice('light', [2, 1, 3, 4], false)}
      <label>同屏人数 <select id="pdCount">${(currentMode() === 'couple' ? [2] : [2, 3, 4]).map(n =>
        `<option value="${n}"${n === selectedCount ? ' selected' : ''}>${n}</option>`).join('')}</select></label>
      <p id="pdRoles"></p>
      <label>共同上限 <select id="pdCap"><option value="light">轻松 · 隔空互动</option>
        <option value="medium">进阶 · 轻触</option><option value="heavy">挑战 · 亲吻</option></select></label>
      <p>按${currentMode() === 'couple' ? '双方' : '全员'}最低边界选档。每人三轮，与${currentMode() === 'couple' ? '对方' : '下一位搭档'}。遇到自选面，一起商量再选。</p>
      <button class="ps-primary">开始轮玩</button>${credit}</section>`;
    const count = root.querySelector('#pdCount');
    const intensity = root.querySelector('#pdCap');
    if (roles) count.value = String(roles.length);
    if (cap) intensity.value = cap;
    count.onchange = intensity.onchange = () => {
      roles = localRoles(Number(count.value));
      cap = intensity.value;
      save();
      root.querySelector('#pdRoles').textContent = roles.join(' · ');
    };
    count.onchange();
    root.querySelector('button').onclick = () => {
      cap = intensity.value;
      frozen = false;
      state = PoseDice.createState();
      PoseDice.initGame(state, roles.length);
      document.getElementById('pdFreeze').hidden = false;
      draw();
    };
  }

  function move(action, extra = {}) {
    if (frozen) return;
    const request = { action, revision: state.revision, ...extra };
    if (!local) {
      if (pendingRevision === state.revision) return;
      pendingRevision = state.revision;
      return window.makeGameMove(request);
    }
    if (!PoseDice.handleMove(request, state, state.currentPlayer, cap, Math.random, deck)) draw(action === 'roll');
  }

  function controls() {
    const { task, currentPlayer } = state;
    if (state.winner !== null) return local ? '<button data-again>再玩一局</button>' : '';
    const disabled = frozen ? ' disabled' : '';
    const active = local || me === currentPlayer;
    if (!task) return active ? `<button class="ps-primary" data-action="roll"${disabled}>摇四骰</button>` : '等待摇骰';
    const die = task.faces.indexOf(6);
    const skip = `<button data-action="skip"${disabled}>跳过</button>`;
    if (!active) return (die < 0 ? '等待双方确认' : '等待摇骰者选择') + (me === task.partner ? skip : '');
    if (die < 0) return skip + `<button class="ps-primary" data-action="complete"${disabled}>双方已完成</button>`;
    const options = deck[task.tier][die].slice(0, 5).map((word, i) =>
      `<button data-choice="${i + 1}"${disabled}>${escape(word)}</button>`).join('');
    return `<p>一起选一个${labels[die]}</p><div>${options}</div>${skip}`;
  }

  function roundStatus() {
    return '姿势骰 · ' + (state.winner !== null ? '谢谢参与' :
      (frozen ? '已暂停 · ' : '') + '第 ' + state.round + ' / ' + PoseDice.rounds + ' 轮');
  }

  function turnTitle() {
    if (state.winner !== null) {
      return !local && state.left.filter(left => !left).length < 2 ? '人数不足，本局结束' : '本局结束';
    }
    return (frozen ? '已暂停 · ' : '轮到 ') + name(state.currentPlayer);
  }

  function draw(rolling = false) {
    if (local) save();
    const { task, winner } = state;
    const done = winner !== null;
    if (local) document.getElementById('pdFreeze').hidden = done;
    let detail = currentMode() === 'couple' ? '每人三轮 · 与对方' : '每人三轮 · 与下一位搭档';
    if (task) {
      const words = Array.isArray(task.words) && task.words.length === 4
        ? task.words
        : deck[task.tier].map((column, i) => column[task.faces[i] - 1]);
      detail = `${tierNames[task.tier]} · 搭档 ${name(task.partner)}`;
      if (!task.faces.includes(6)) {
        if (typeof task.text === 'string' && task.text) {
          detail += `<p>${escape(task.text)}</p>`;
        } else {
          const [action, part, pose, time] = words.map(escape);
          const interaction = task.tier === 'light' ? `对着搭档的${part}${action}` : `${action}搭档的${part}`;
          detail += `<p>${pose} · ${interaction} · ${time}</p>`;
        }
      }
    }
    root.innerHTML = `<section class="ps-panel pd-panel">
      <small>${roundStatus()}</small>
      <h2>${turnTitle()}</h2>
      ${task ? dice(task.tier, task.faces, rolling, task.words) : ''}
      <div class="pd-detail" aria-live="polite">${done ? '' : detail}</div>
      <div class="pd-actions">${controls()}</div>${notice}${credit}</section>`;
    root.querySelectorAll('[data-action]').forEach(button => {
      button.onclick = () => move(button.dataset.action);
    });
    root.querySelectorAll('[data-choice]').forEach(button => {
      button.onclick = () => move('choose', { die: task.faces.indexOf(6), face: Number(button.dataset.choice) });
    });
    const again = root.querySelector('[data-again]');
    if (again) again.onclick = setup;
    setFrozen(frozen);
  }

  function setFrozen(value) {
    const changed = frozen !== !!value;
    frozen = !!value;
    root?.querySelector('.pd-tray')?.classList.toggle('pd-paused', frozen);
    // A room safety snapshot can arrive without a new game revision. Synchronize the
    // existing panel, including one initially drawn during a paused reconnect. Keep
    // the dice nodes in place so pausing/resuming does not restart their animation.
    if (!local && changed && state && deck) {
      const heading = root?.querySelector('.pd-panel > h2');
      const round = root?.querySelector('.pd-panel > small');
      if (heading && round) {
        heading.innerHTML = turnTitle();
        round.textContent = roundStatus();
        root.querySelectorAll('[data-action], [data-choice]').forEach(button => {
          button.disabled = frozen;
        });
      }
    }
  }

  async function load() {
    if (loading) return;
    loading = true;
    if (root) root.textContent = '正在加载词库…';
    try {
      const response = await fetch('/posedice.json');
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
      draw(pendingRoll);
      pendingRoll = false;
    }
  }

  if (local) {
    if (typeof PartyUI !== 'undefined') PartyUI.guardLocalLobbyExit?.(() => state?.winner === null, save);
    const pause = document.getElementById('pdPaused');
    document.getElementById('pdFreeze').onclick = () => {
      setFrozen(true);
      if (state && state.winner === null) {
        save();
        draw(false);
      }
      if (!pause.open && typeof pause.showModal === 'function') pause.showModal();
    };
    pause.oncancel = event => event.preventDefault();
    pause.onclose = () => {
      setFrozen(false);
      if (state && state.winner === null) {
        save();
        draw(false);
      }
    };
    load();
  } else {
    window.gameRenderers = window.gameRenderers || new Map();
    window.gameRenderers.set('posedice', {
      render(next, container, index) {
        const sameSnapshot = root === container && state && next &&
          state.revision === next.revision && state.currentPlayer === next.currentPlayer &&
          state.winner === next.winner && me === index &&
          JSON.stringify(state.task) === JSON.stringify(next.task);
        if (sameSnapshot && deck && root.querySelector?.('.pd-panel')) {
          state = next;
          setFrozen(window.roomCommon?.frozen);
          return;
        }
        const rolling = !!state && !state.task && !!next.task && next.revision !== state.revision;
        pendingRevision = null;
        state = next;
        root = container;
        me = index;
        frozen = !!window.roomCommon?.frozen;
        if (deck) draw(rolling);
        else {
          pendingRoll ||= rolling;
          load();
        }
      },
      onSafety(common) { setFrozen(common.frozen); },
      onError() { pendingRevision = null; },
      onReturnToLobby() { root = state = null; pendingRoll = false; pendingRevision = null; },
    });
  }
})();
