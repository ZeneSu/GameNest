(() => {
  const root = document.getElementById('turn');
  let rules, state;

  async function setup() {
    root.textContent = '正在加载题库…';
    try {
      const response = await fetch('/truthdare.json');
      if (!response.ok) throw new Error();
      rules = createTruthDare(await response.json());
      const { minPlayers, maxPlayers } = window.partyLimits.truthdare;
      root.innerHTML = `<h2>房间设置</h2>
        <label>同屏人数 <select id="count"></select></label>
        <label>强度 <select id="level"><option value="light">轻松</option>
          <option value="medium">进阶</option><option value="heavy">挑战</option></select></label>
        <button>开始轮玩</button>`;
      const count = root.querySelector('#count');
      for (let n = minPlayers; n <= maxPlayers; n++) count.add(new Option(n, n));
      root.querySelector('button').onclick = () => {
        state = rules.createState();
        state._options = { intensity: root.querySelector('#level').value };
        rules.initGame(state, Number(count.value));
        pass();
      };
    } catch {
      PartyUI.notice('题库加载失败');
      root.innerHTML = '<button>重新加载</button>';
      root.querySelector('button').onclick = setup;
    }
  }

  function pass() {
    const name = '玩家 ' + (state.currentPlayer + 1);
    root.innerHTML = `<h2 class="party-handoff">${PartyUI.avatar(state.currentPlayer, name)}<span>请传给 ${name}</span></h2>
      <button>本人已接手</button>`;
    root.querySelector('button').onclick = choose;
  }

  function choose() {
    root.innerHTML = '<button data-kind="truth">真心话</button><button data-kind="dare">大冒险</button><button data-kind="random">随机</button>';
    for (const button of root.querySelectorAll('button')) {
      button.onclick = () => {
        const error = rules.handleMove({ action: 'draw', kind: button.dataset.kind }, state, state.currentPlayer);
        if (error) return PartyUI.notice('暂无可抽题目，请换一种类型');
        root.innerHTML = '<h2></h2><p></p><button>完成</button><button>跳过</button>';
        root.querySelector('h2').textContent = state.currentCard.deckName;
        root.querySelector('p').textContent = state.currentCard.text;
        for (const next of root.querySelectorAll('button')) {
          next.onclick = () => {
            rules.advance(state);
            pass();
          };
        }
      };
    }
  }
  setup();
})();
