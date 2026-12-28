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

  function escape(text) {
    return String(text).replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');
  }

  function name(index) {
    if (local) return PartyUI.avatarLabel(index, roles[index], roles[index]);
    const seat = window.roomCommon?.seats.find(s => s.index === index);
    const label = seat ? escape(seat.nickname) + ' · ' + escape(seat.label) : escape(window.getPlayerName(index));
    return PartyUI.avatarLabel(index, seat?.nickname, label);
  }

  function wheel(sector = 0, previous = sector, spinning = false) {
    const labels = deck.sectors.map(({ label, weight, id }, i) => {
      const angle = i * Math.PI / 6;
      return `<span class="pw-label ${effects[id] ? 'pw-special' : ''}"
        style="--x:${50 + Math.sin(angle) * 35}%;--y:${50 - Math.cos(angle) * 35}%">${label}<small>${weight}</small></span>`;
    }).join('');
    return `<div class="pw-stage ${spinning ? 'pw-spin' : ''}" aria-hidden="true">
      <div class="pw-dial" style="--from:${-previous * 30}deg;--to:${1080 - sector * 30}deg">${labels}</div>
      <span class="pw-pointer"></span><span class="pw-hub">✦</span>
    </div>`;
  }

  function setup() {
    state = null;
    document.getElementById('pwFreeze').hidden = true;
    root.innerHTML = `<section class="ps-panel pw-panel">
      <h1>情趣转盘</h1>${notice}${wheel()}
      <label>同屏人数 <select id="pwCount"><option>2</option><option selected>3</option><option>4</option></select></label>
      <p id="pwRoles"></p>
      <label>共同上限 <select id="pwCap"><option value="light">轻松 · 口头与手势</option>
        <option value="medium">进阶 · 轻触</option><option value="heavy">挑战 · 亲密互动</option></select></label>
      <p>按全员最低边界选档。每人三轮，扇区数字是相对抽取权重。</p>
      <button class="ps-primary">开始轮玩</button>${credit}</section>`;
    const count = root.querySelector('#pwCount');
    count.onchange = () => {
      const preset = count.value === '4' ? '4p_swap' : '3p_hwb';
      roles = Object.values(ROLE_PRESETS[preset]).slice(0, Number(count.value));
      root.querySelector('#pwRoles').textContent = roles.join(' · ');
    };
    count.onchange();
    root.querySelector('button').onclick = () => {
      cap = root.querySelector('#pwCap').value;
      state = PartyWheel.createState();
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
    const previous = state.sector ?? 0;
    const countSkip = action === 'skip' && state.task?.special !== 'pass';
    if (PartyWheel.handleMove(request, state, seat, deck, cap)) return;
    if (countSkip) localSkips[seat]++;
    draw(action === 'spin', previous);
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
      return skip + '<button data-action="confirm_transfer">确认互换</button>';
    }
    if (local || me === task.actor) return skip + '<button class="ps-primary" data-action="complete">双方已完成</button>';
    return '等待执行者确认' + (PartyWheel.canSkip(state, me) ? skip : '');
  }

  function draw(spinning = false, previous) {
    const { task, sector, currentPlayer, turns, winner, canChain } = state;
    const done = winner !== null;
    const title = done ? '本局结束' : '轮到 ' + name(currentPlayer);
    const selected = sector !== null && deck.sectors[sector];
    const effect = task?.pendingTransfer
      ? `待确认：将上方任务交给 ${name(task.partner)} 执行，${name(task.actor)} 改为搭档。`
      : task?.special === 'chain' && state.bonus ? '本轮的加转机会已用完。' : effects[task?.special];
    const taskText = task ? `<small>${selected.label} · ${tierNames[task.tier]}</small>
      <p>${escape(task.text)}</p>
      <small>执行者 ${name(task.actor)} · 搭档 ${name(task.partner)}</small>
      ${task.special ? `<small class="pw-effect">${effect}</small>` : ''}` :
      (canChain ? '<p>连锁已生效。双方可商量是否加转。</p>' : '');
    root.innerHTML = `<section class="ps-panel pw-panel">
      <small>情趣转盘 · ${done ? '谢谢参与' : '第 ' + (turns[currentPlayer] + 1) + ' / ' + PartyWheel.rounds + ' 轮'}</small>
      <h2>${title}</h2>
      ${done ? '' : wheel(sector ?? 0, previous, spinning)}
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
    if (local) setup();
    else if (root) draw();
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
        const previous = state?.sector ?? 0;
        state = next;
        root = container;
        me = index;
        frozen = !!window.roomCommon?.frozen;
        if (deck) draw(spinning, previous);
        else load();
      },
      onSafety(common) { setFrozen(common.frozen); },
      onReturnToLobby() { root = state = null; },
    });
  }
})();
