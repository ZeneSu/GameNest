(() => {
  const root = document.getElementById('turn');
  const restart = document.getElementById('restart');
  const mode = typeof PartyMode !== 'undefined' ? PartyMode.readMode() : 'swap';
  const isCouple = mode === 'couple';
  const saveKey = isCouple ? 'truthdare.local.couple.v1' : 'truthdare.local.v1';
  const { minPlayers, maxPlayers } = window.partyLimits.truthdare;
  let rules, state;

  function restore() {
    try {
      const saved = JSON.parse(localStorage.getItem(saveKey));
      if (!saved) return false;
      const { players, intensity, currentPlayer, history, drawCount, screen } = saved;
      if (!Number.isInteger(players) || players < minPlayers || players > maxPlayers ||
          !Number.isInteger(currentPlayer) || currentPlayer < 0 || currentPlayer >= players ||
          !['light', 'medium', 'heavy'].includes(intensity) ||
          !['pass', 'choose', 'card'].includes(screen) ||
          !Number.isInteger(drawCount) || drawCount < 0 ||
          !Array.isArray(history) || history.length !== Math.min(drawCount, 12) ||
          !history.every(card => typeof card?.text === 'string' && ['truth', 'dare'].includes(card.kind)) ||
          (screen === 'card' && history[0]?.player !== currentPlayer)) return false;
      state = rules.createState();
      state._mode = mode;
      state._options = { intensity, mode };
      rules.initGame(state, players);
      Object.assign(state, { currentPlayer, history, drawCount });
      if (screen === 'card') state.currentCard = history[0];
      render(screen);
      return true;
    } catch {
      return false;
    }
  }

  function show(screen) {
    const { players, currentPlayer, history, drawCount } = state;
    try {
      localStorage.setItem(saveKey, JSON.stringify({
        players, intensity: state._options.intensity, currentPlayer, history, drawCount, screen
      }));
    } catch {
      PartyUI.notice('无法保存进度，刷新后可能丢失本局');
    }
    render(screen);
  }

  function render(screen) {
    restart.hidden = false;
    const name = isCouple && typeof PartyMode !== 'undefined'
      ? PartyMode.coupleRoleLabel(state.currentPlayer)
      : '玩家 ' + (state.currentPlayer + 1);
    if (screen === 'pass') pass(name);
    else if (screen === 'choose') choose(name);
    else question(name);
  }

  async function setup() {
    root.textContent = '正在加载题库…';
    try {
      const response = await fetch('/truthdare.json');
      if (!response.ok) throw new Error();
      rules = createTruthDare(await response.json());
      if (!restore()) settings();
    } catch {
      PartyUI.notice('题库加载失败');
      root.innerHTML = '<button>重新加载</button>';
      root.querySelector('button').onclick = setup;
    }
  }

  restart.onclick = () => {
    try {
      localStorage.removeItem(saveKey);
    } catch {
      PartyUI.notice('无法清除存档');
    }
    state = null;
    settings();
  };

  function settings() {
    restart.hidden = true;
    root.innerHTML = `<h2>房间设置</h2>
      <label>同屏人数 <select id="count"></select></label>
      <label>强度 <select id="level"><option value="light">轻松</option>
        <option value="medium">进阶</option><option value="heavy">挑战</option></select></label>
      <button>开始轮玩</button>`;
    const count = root.querySelector('#count');
    for (let n = minPlayers; n <= maxPlayers; n++) count.add(new Option(n, n));
    root.querySelector('button').onclick = () => {
      state = rules.createState();
      state._mode = mode;
      state._options = { intensity: root.querySelector('#level').value, mode };
      rules.initGame(state, Number(count.value));
      show('pass');
    };
  }

  function pass(name) {
    root.innerHTML = `<h2 class="party-handoff">${PartyUI.avatar(state.currentPlayer, name)}<span>请传给 ${name}</span></h2>
      <button>本人已接手</button>`;
    root.querySelector('button').onclick = () => show('choose');
  }

  function choose(name) {
    root.innerHTML = `<h2>轮到 ${name} 抽牌</h2>
      <button data-kind="truth">真心话</button><button data-kind="dare">大冒险</button><button data-kind="random">随机</button>`;
    for (const button of root.querySelectorAll('button')) {
      button.onclick = () => {
        const error = rules.handleMove({ action: 'draw', kind: button.dataset.kind }, state, state.currentPlayer);
        if (error) return PartyUI.notice('暂无可抽题目，请换一种类型');
        show('card');
      };
    }
  }

  function question(name) {
    const card = state.currentCard;
    const kind = card.kind === 'truth' ? '真心话' : '大冒险';
    root.innerHTML = '<h2></h2><p></p><button>完成</button><button>跳过</button>';
    root.querySelector('h2').textContent = [name, kind, card.deckName].join(' · ');
    root.querySelector('p').textContent = card.text;
    for (const next of root.querySelectorAll('button')) {
      next.onclick = () => {
        rules.advance(state);
        show('pass');
      };
    }
  }
  // Restore other tabs' changes without writing them back.
  window.addEventListener('storage', event => {
    if (!rules || (event.key !== saveKey && event.key !== null)) return;
    if (!restore()) settings();
  });
  setup();
})();
