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

  function escape(text) {
    return String(text).replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');
  }

  function name(index) {
    if (local) return PartyUI.avatarLabel(index, roles[index], roles[index]);
    const seat = window.roomCommon?.seats.find(s => s.index === index);
    const label = seat ? escape(seat.nickname) + ' · ' + escape(seat.label) : escape(window.getPlayerName(index));
    return PartyUI.avatarLabel(index, seat?.nickname, label);
  }

  function dice(tier, faces, rolling) {
    return `<div class="pd-tray ${rolling ? 'pd-roll' : ''}">${labels.map((label, die) => {
      const face = faces[die];
      const [x, y] = angles[face - 1];
      const sides = deck[tier][die].map((word, i) => {
        const [a, b] = angles[i];
        return `<span class="pd-side" aria-hidden="${face !== i + 1}"
          style="--a:${a}deg;--b:${b}deg">${escape(word)}</span>`;
      }).join('');
      return `<div class="pd-die"><small>${label}</small>
        <div class="pd-cube" style="--x:${-x}deg;--y:${-y}deg;--delay:${die * 75}ms">${sides}</div></div>`;
    }).join('')}</div>`;
  }

  function setup() {
    state = null;
    document.getElementById('pdFreeze').hidden = true;
    root.innerHTML = `<section class="ps-panel pd-panel">
      <h1>姿势骰</h1>${notice}
      ${dice('light', [2, 1, 3, 4], false)}
      <label>同屏人数 <select id="pdCount"><option>2</option><option selected>3</option><option>4</option></select></label>
      <p id="pdRoles"></p>
      <label>共同上限 <select id="pdCap"><option value="light">轻松 · 隔空互动</option>
        <option value="medium">进阶 · 轻触</option><option value="heavy">挑战 · 亲吻</option></select></label>
      <p>按全员最低边界选档。每人三轮，与下一位搭档。遇到自选面，一起商量再选。</p>
      <button class="ps-primary">开始轮玩</button>${credit}</section>`;
    const count = root.querySelector('#pdCount');
    count.onchange = () => {
      const preset = count.value === '4' ? '4p_swap' : '3p_hwb';
      roles = Object.values(ROLE_PRESETS[preset]).slice(0, Number(count.value));
      root.querySelector('#pdRoles').textContent = roles.join(' · ');
    };
    count.onchange();
    root.querySelector('button').onclick = () => {
      cap = root.querySelector('#pdCap').value;
      state = PoseDice.createState();
      PoseDice.initGame(state, roles.length);
      document.getElementById('pdFreeze').hidden = false;
      draw();
    };
  }

  function move(action, extra = {}) {
    if (frozen) return;
    const request = { action, revision: state.revision, ...extra };
    if (!local) return window.makeGameMove(request);
    if (!PoseDice.handleMove(request, state, state.currentPlayer, cap)) draw(action === 'roll');
  }

  function controls() {
    const { task, currentPlayer } = state;
    if (state.winner !== null) return local ? '<button data-again>再玩一局</button>' : '';
    const active = local || me === currentPlayer;
    if (!task) return active ? '<button class="ps-primary" data-action="roll">摇四骰</button>' : '等待摇骰';
    const die = task.faces.indexOf(6);
    const skip = '<button data-action="skip">跳过</button>';
    if (!active) return (die < 0 ? '等待双方确认' : '等待摇骰者选择') + (me === task.partner ? skip : '');
    if (die < 0) return skip + '<button class="ps-primary" data-action="complete">双方已完成</button>';
    const options = deck[task.tier][die].slice(0, 5).map((word, i) =>
      `<button data-choice="${i + 1}">${escape(word)}</button>`).join('');
    return `<p>一起选一个${labels[die]}</p><div>${options}</div>${skip}`;
  }

  function draw(rolling = false) {
    const { task, currentPlayer, round, winner } = state;
    const done = winner !== null;
    const title = done ? '本局结束' : '轮到 ' + name(currentPlayer);
    let detail = '每人三轮 · 与下一位搭档';
    if (task) {
      const words = deck[task.tier].map((column, i) => column[task.faces[i] - 1]);
      detail = `${tierNames[task.tier]} · 搭档 ${name(task.partner)}`;
      if (!task.faces.includes(6)) {
        const [action, part, pose, time] = words.map(escape);
        const interaction = task.tier === 'light' ? `对着搭档的${part}${action}` : `${action}搭档的${part}`;
        detail += `<p>${pose} · ${interaction} · ${time}</p>`;
      }
    }
    root.innerHTML = `<section class="ps-panel pd-panel">
      <small>姿势骰 · ${done ? '谢谢参与' : '第 ' + round + ' / ' + PoseDice.rounds + ' 轮'}</small>
      <h2>${title}</h2>
      ${task ? dice(task.tier, task.faces, rolling) : ''}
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
    frozen = value;
    root?.querySelector('.pd-tray')?.classList.toggle('pd-paused', frozen);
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
    if (local) setup();
    else if (root) draw();
  }

  if (local) {
    const pause = document.getElementById('pdPaused');
    document.getElementById('pdFreeze').onclick = () => {
      setFrozen(true);
      pause.showModal();
    };
    pause.oncancel = event => event.preventDefault();
    pause.onclose = () => setFrozen(false);
    load();
  } else {
    window.gameRenderers = window.gameRenderers || new Map();
    window.gameRenderers.set('posedice', {
      render(next, container, index) {
        const rolling = !!state && !state.task && !!next.task;
        state = next;
        root = container;
        me = index;
        frozen = !!window.roomCommon?.frozen;
        if (deck) draw(rolling);
        else load();
      },
      onSafety(common) { setFrozen(common.frozen); },
      onReturnToLobby() { root = state = null; },
    });
  }
})();
