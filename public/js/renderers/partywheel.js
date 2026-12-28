// The server chooses the landing sector. The browser only presents the result.
(() => {
  const local = document.getElementById('pwLocal');
  const tierNames = { light: '轻松', medium: '进阶', heavy: '挑战' };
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
  function currentMode() {
    const online = !local && window.roomCommon?.mode;
    if (online === 'couple' || online === 'swap') return online;
    return typeof PartyMode !== 'undefined' ? PartyMode.readMode() : 'swap';
  }
  const saveKey = currentMode() === 'couple' ? 'partywheel.local.couple.v1' : 'partywheel.local.v1';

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
      localStorage.setItem(saveKey, JSON.stringify({ count: roles.length, cap, state, skips: localSkips }));
    } catch {
      // Storage can be disabled in private browsing.
    }
  }

  function validGame(game, skips, count) {
    const seat = index => Number.isInteger(index) && index >= 0 && index < count;
    if (!Array.isArray(game?.turns) || game.turns.length !== count ||
        !game.turns.every(turn => Number.isInteger(turn) && turn >= 0 && turn <= PartyWheel.rounds) ||
        !Array.isArray(game.left) || game.left.length !== count || !game.left.every(left => left === false) ||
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
    let saved;
    try {
      saved = JSON.parse(localStorage.getItem(saveKey));
    } catch {
      return setup();
    }
    if (![2, 3, 4].includes(saved?.count) || !PartyWheel.tiers.includes(saved.cap)) return setup();
    roles = localRoles(saved.count);
    cap = saved.cap;
    if (!validGame(saved.state, saved.skips, saved.count)) return setup();
    state = saved.state;
    localSkips = saved.skips;
    document.getElementById('pwFreeze').hidden = false;
    draw(false);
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
    const labels = deck.sectors.map(({ label, weight, id }, i) => {
      const angle = i * Math.PI / 6;
      return `<span class="pw-label ${effects[id] ? 'pw-special' : ''}"
        style="--x:${50 + Math.sin(angle) * 35}%;--y:${50 - Math.cos(angle) * 35}%">${label}<small>${weight}</small></span>`;
    }).join('');
    return `<div class="pw-stage ${spinning ? 'pw-spin' : ''}" aria-hidden="true">
      <div class="pw-dial" style="--from:${fromAngle}deg;--to:${toAngle}deg">${labels}</div>
      <span class="pw-pointer"></span><span class="pw-hub">✦</span>
    </div>`;
  }

  function setup() {
    state = null;
    localSkips = null;
    const selectedCount = roles?.length || (currentMode() === 'couple' ? 2 : 3);
    document.getElementById('pwFreeze').hidden = true;
    root.innerHTML = `<section class="ps-panel pw-panel">
      <h1>情趣转盘</h1>${notice}${wheel()}
      <label>同屏人数 <select id="pwCount">${[2, 3, 4].map(n =>
        `<option value="${n}"${n === selectedCount ? ' selected' : ''}>${n}</option>`).join('')}</select></label>
      <p id="pwRoles"></p>
      <label>共同上限 <select id="pwCap"><option value="light">轻松 · 口头与手势</option>
        <option value="medium">进阶 · 轻触</option><option value="heavy">挑战 · 亲密互动</option></select></label>
      <p>按全员最低边界选档。每人三轮，扇区数字是相对抽取权重。</p>
      <button class="ps-primary">开始轮玩</button>${credit}</section>`;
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
    root.querySelector('button').onclick = () => {
      cap = intensity.value;
      state = PartyWheel.createState();
      state._mode = currentMode();
      PartyWheel.initGame(state, roles.length);
      localSkips = roles.map(() => 0);
      document.getElementById('pwFreeze').hidden = false;
      draw();
    };
  }

  function seatToAct() {
    return state.task?.actor ?? state.currentPlayer;
  }

  function move(action, seat = seatToAct()) {
    if (frozen) return;
    const request = { action, revision: state.revision };
    if (!local) return window.makeGameMove(request);
    const countSkip = action === 'skip' && state.task?.special !== 'pass';
    if (PartyWheel.handleMove(request, state, seat, deck, cap)) return;
    if (countSkip) localSkips[seat]++;
    draw(action === 'spin');
  }

  function controls() {
    const { task, currentPlayer, canChain } = state;
    if (state.winner !== null) return local ? '<button data-again>再玩一局</button>' : '';
    if (!task) {
      if (!local && me !== currentPlayer) return '等待转盘';
      return (canChain ? '<button data-action="pass_bonus">结束本轮</button>' : '') +
        `<button class="ps-primary" data-action="spin">${canChain ? '连锁加转' : '转动转盘'}</button>`;
    }
    const skipLabel = task.special === 'pass' ? '跳过（免记）' : '跳过';
    const skip = local
      ? [task.actor, task.partner].map(seat => `<button data-action="skip" data-skip-seat="${seat}">${name(seat)} ${skipLabel}</button>`).join('')
      : `<button data-action="skip">${skipLabel}</button>`;
    if (task.pendingTransfer && (local || me === currentPlayer)) {
      return skip + '<button data-action="cancel_transfer">取消互换</button>' +
        '<button class="ps-primary" data-action="confirm_transfer">确认互换</button>';
    }
    if (local || me === task.actor) return skip + '<button class="ps-primary" data-action="complete">双方已完成</button>';
    return '等待执行者确认' + (PartyWheel.canSkip(state, me) ? skip : '');
  }

  function draw(spinning = false) {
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
    const taskText = task ? `<small>${selected.label} · ${tierNames[task.tier]}</small>
      <p>${escape(task.text)}</p>
      <small>执行者 ${name(task.actor)} · 搭档 ${name(task.partner)}</small>
      ${task.special ? `<small class="pw-effect">${effect}</small>` : ''}` :
      (canChain ? '<p>连锁已生效。双方可商量是否加转。</p>' : '');
    root.innerHTML = `<section class="ps-panel pw-panel">
      <small>情趣转盘 · ${done ? '谢谢参与' : '第 ' + (turns[currentPlayer] + 1) + ' / ' + PartyWheel.rounds + ' 轮'}</small>
      <h2>${title}</h2>
      ${done ? '' : wheel(sector ?? 0, fromAngle, toAngle, spinning)}
      <div class="pw-result ${spinning ? 'pw-reveal' : ''}" aria-live="polite">
        ${taskText}${controls()}
      </div>
      ${local ? `<small>跳过次数 · ${roles.map((role, i) => role + ' ' + localSkips[i]).join(' / ')}</small>` : ''}
      ${notice}${credit}</section>`;
    root.querySelectorAll('[data-action]').forEach(button => {
      button.onclick = () => {
        if (button.dataset.action === 'confirm_transfer') {
          PartyUI.dialog('确认互换任务角色', root.querySelector('.pw-effect').textContent, () => {
            if (button.isConnected) move('confirm_transfer');
          });
          return;
        }
        move(button.dataset.action, button.dataset.skipSeat === undefined ? seatToAct() : Number(button.dataset.skipSeat));
      };
    });
    const again = root.querySelector('[data-again]');
    if (again) again.onclick = setup;
    setFrozen(frozen);
  }

  function setFrozen(value) {
    frozen = value;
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
    load();
  } else {
    window.gameRenderers = window.gameRenderers || new Map();
    window.gameRenderers.set('partywheel', {
      render(next, container, index) {
        const spinning = !!state && next.spins > state.spins;
        state = next;
        root = container;
        me = index;
        frozen = !!window.roomCommon?.frozen;
        if (deck) draw(spinning);
        else {
          pendingSpin ||= spinning;
          load();
        }
      },
      onSafety(common) { setFrozen(common.frozen); },
      onReturnToLobby() { root = state = null; pendingSpin = false; },
    });
  }
})();
