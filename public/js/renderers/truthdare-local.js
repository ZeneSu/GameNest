(() => {
  const root = document.getElementById('turn');
  const restart = document.getElementById('restart');
  const pause = document.getElementById('tdFreeze');
  const back = document.querySelector('body > nav a');
  const mode = typeof PartyMode !== 'undefined' ? PartyMode.readMode() : 'swap';
  const isCouple = mode === 'couple';
  const consent = document.getElementById('truthdareConsent');
  if (isCouple && consent) consent.textContent = '18+ · 请先确认双方意愿，任何题目均可跳过。';
  const saveKey = isCouple ? 'truthdare.local.couple.v1' : 'truthdare.local.v1';
  const { minPlayers, maxPlayers } = isCouple ? { minPlayers: 2, maxPlayers: 2 } : window.partyLimits.truthdare;
  let rules, state, screen;
  let frozen = false;

  function restore() {
    try {
      const saved = JSON.parse(localStorage.getItem(saveKey));
      if (!saved) return false;
      const { players, intensity, currentPlayer, history, drawCount, screen: savedScreen, pendingChoices } = saved;
      const validCard = card => typeof card?.text === 'string' && ['truth', 'dare'].includes(card.kind);
      if ((saved.version !== undefined && saved.version !== 1) ||
          (saved.mode !== undefined && saved.mode !== mode) ||
          (saved.pause != null && (saved.pause.frozen !== true || saved.pause.condition !== 'explicit_resume')) ||
          !Number.isInteger(players) || players < minPlayers || players > maxPlayers ||
          !Number.isInteger(currentPlayer) || currentPlayer < 0 || currentPlayer >= players ||
          !['light', 'medium', 'heavy'].includes(intensity) ||
          !['pass', 'choose', 'pick', 'card'].includes(savedScreen) ||
          !Number.isInteger(drawCount) || drawCount < 0 ||
          !Array.isArray(history) || history.length > 12 ||
          !history.every(validCard) ||
          (savedScreen === 'card' && history[0]?.player !== currentPlayer) ||
          (savedScreen === 'pick' && (!Array.isArray(pendingChoices) || !pendingChoices.length || pendingChoices.length > 2 ||
            !pendingChoices.every(card => validCard(card) && card.player === currentPlayer)))) return false;
      state = rules.createState();
      state._mode = mode;
      state._options = { intensity, mode };
      rules.initGame(state, players);
      Object.assign(state, { currentPlayer, history, drawCount });
      if (savedScreen === 'card') state.currentCard = history[0];
      if (savedScreen === 'pick') state.pendingChoices = pendingChoices;
      frozen = saved.pause?.frozen === true;
      screen = savedScreen;
      render(screen);
      return true;
    } catch {
      return false;
    }
  }

  function save() {
    const { players, currentPlayer, history, drawCount, pendingChoices } = state;
    try {
      localStorage.setItem(saveKey, JSON.stringify({
        version: 1, mode, players, intensity: state._options.intensity, currentPlayer, history, drawCount, pendingChoices, screen,
        pause: frozen ? { frozen: true, condition: 'explicit_resume' } : null
      }));
      return true;
    } catch {
      PartyUI.notice('无法保存进度，刷新后可能丢失本局');
      return false;
    }
  }

  function show(next) {
    screen = next;
    save();
    render(screen);
  }

  function render(screen) {
    restart.hidden = false;
    pause.hidden = false;
    pause.textContent = frozen ? '继续游戏' : '暂停游戏';
    if (frozen) {
      root.innerHTML = `<h2>已暂停</h2><p>${isCouple ? '双方' : '全员'}都愿意后再继续。</p><button>继续游戏</button>`;
      root.querySelector('button').onclick = pause.onclick;
      return;
    }
    const name = isCouple && typeof PartyMode !== 'undefined'
      ? PartyMode.coupleRoleLabel(state.currentPlayer)
      : '玩家 ' + (state.currentPlayer + 1);
    if (screen === 'pass') pass(name);
    else if (screen === 'choose') choose(name);
    else if (screen === 'pick') pick(name);
    else question(name);
  }

  async function setup() {
    root.textContent = '正在加载题库…';
    const freshEntry = typeof PartyUI !== 'undefined' && typeof PartyUI.consumeFreshLocal === 'function' && PartyUI.consumeFreshLocal();
    try {
      const response = await fetch('/truthdare.json');
      if (!response.ok) throw new Error();
      rules = createTruthDare(await response.json());
      if (freshEntry) {
        try { localStorage.removeItem(saveKey); } catch {}
        settings();
      } else if (!restore()) settings();
    } catch {
      PartyUI.notice('题库加载失败');
      root.innerHTML = '<button>重新加载</button>';
      root.querySelector('button').onclick = setup;
    }
  }

  restart.onclick = () => {
    if (!state) return;
    PartyUI.dialog('重新开局', '确定重新开局吗？当前对局进度和战绩将清零。', () => {
      try {
        localStorage.removeItem(saveKey);
      } catch {
        return PartyUI.notice('无法清除存档');
      }
      settings();
    });
  };

  pause.onclick = () => {
    if (!state) return;
    frozen = !frozen;
    show(screen);
  };

  if (back) {
    back.href = PartyMode.withMode('/', mode);
    back.onclick = event => {
      if (!state) return;
      event.preventDefault();
      PartyUI.dialog('返回大厅', '当前对局将保留，下次进入可继续。确定返回大厅吗？', () => {
        if (save()) location.assign(back.href);
      });
    };
  }

  function settings() {
    state = null;
    screen = null;
    frozen = false;
    restart.hidden = true;
    pause.hidden = true;
    root.innerHTML = `<h2>${isCouple ? '情侣设置' : '房间设置'}</h2>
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
    root.querySelector('button').onclick = () => { if (!frozen) show('choose'); };
  }

  function escapeHtml(text) {
    return String(text || '').replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');
  }

  function choose(name) {
    root.innerHTML = `<h2>轮到 ${name} 抽牌</h2><small>抽牌将发出两张备选卡，二选一决定本轮题目。</small>
      <button data-kind="truth">真心话</button><button data-kind="dare">大冒险</button><button data-kind="random">随机</button>`;
    for (const button of root.querySelectorAll('button')) {
      button.onclick = () => {
        if (frozen) return;
        const error = rules.handleMove({ action: 'deal', kind: button.dataset.kind }, state, state.currentPlayer);
        if (error) return PartyUI.notice('暂无可抽题目，请换一种类型');
        show('pick');
      };
    }
  }

  function pick(name) {
    const choices = state.pendingChoices || [];
    root.innerHTML = `<h2>${name} · 二选一翻牌</h2><small>从两张牌中选一张执行</small>
      <div class="td-local-choices">${choices.map((card, i) => {
        const kind = card.kind === 'truth' ? '真心话' : '大冒险';
        return `<button class="td-choice-card ${card.kind}" data-pick="${i}">
          <span class="td-choice-badge ${card.kind}">${kind} · ${escapeHtml(card.deckName)}</span>
          <span class="td-choice-text">${escapeHtml(card.text)}</span>
          <span class="td-choice-cta">选择这张牌</span>
        </button>`;
      }).join('')}</div>
      <button data-skip="1">跳过本轮</button>`;
    for (const button of root.querySelectorAll('button')) {
      button.onclick = () => {
        if (frozen) return;
        if (button.dataset.skip) {
          rules.handleMove({ action: 'skip' }, state, state.currentPlayer);
          return show('pass');
        }
        const index = Number(button.dataset.pick);
        if (rules.handleMove({ action: 'pick', index }, state, state.currentPlayer)) return;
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
        if (frozen) return;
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
