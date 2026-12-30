// public/js/renderers/truthdare.js
// Truth or Dare — shared party card picker
(function() {
  function t(key) { return typeof _t === 'function' ? _t(key) : key; }
  function tf(key) { var args = Array.prototype.slice.call(arguments, 1); return String(t(key)).replace(/%s/g, function() { return args.shift(); }); }

  window.gameRenderers = window.gameRenderers || new Map();

  window.gameRenderers.set('truthdare', {
    init: function(container) {
      container.innerHTML = '' +
        '<div class="td-shell">' +
          '<div class="td-hero">' +
            '<div class="td-kicker">' + t('td_kicker') + '</div>' +
            '<h2>' + t('td_title') + '</h2>' +
            '<p>' + t('td_desc') + '</p>' +
          '</div>' +
          '<div class="td-card" id="tdCard">' +
            '<div class="td-card-type" id="tdCardType">待翻牌</div>' +
            '<div class="td-card-text" id="tdCardText">' + t('td_card_prompt') + '</div>' +
            '<div class="td-card-deck" id="tdCardDeck">' + t('td_card_deck') + '</div>' +
          '</div>' +
          '<div class="td-choices" id="tdChoices" hidden></div>' +
          '<strong id="tdTurn" aria-live="polite"></strong>' +
          '<div class="td-actions" id="tdActions"></div>' +
          '<div class="td-hint" id="tdHint"></div>' +
          '<div class="td-history-wrap">' +
            '<div class="td-history-title">' + t('td_history_title') + '</div>' +
            '<div class="td-history" id="tdHistory"></div>' +
          '</div>' +
        '</div>';

      injectStylesOnce('truthdare-styles', '' +
          '.td-shell{width:100%;max-width:620px;margin:0 auto;display:flex;flex-direction:column;gap:14px;align-items:center;}' +
          '.td-hero{text-align:center;background:var(--surface);border:1px solid var(--border);border-radius:22px;padding:18px 18px 16px;box-shadow:var(--shadow-sm);width:100%;box-sizing:border-box;}' +
          '.td-kicker{display:inline-flex;padding:4px 10px;border-radius:999px;background:rgba(200,164,92,.12);color:var(--accent);font-size:12px;font-weight:800;letter-spacing:.08em;}' +
          '.td-hero h2{margin:10px 0 6px;font-size:26px;letter-spacing:.03em;}' +
          '.td-hero p{margin:0;color:var(--text-muted);font-size:14px;line-height:1.6;}' +
          '.td-card{width:100%;box-sizing:border-box;min-height:220px;border-radius:28px;padding:24px 22px;display:flex;flex-direction:column;align-items:center;justify-content:center;text-align:center;' +
            'background:linear-gradient(145deg,#1b1b1f,#2c2a30);color:#fff;box-shadow:0 18px 40px rgba(0,0,0,.24),inset 0 1px 0 rgba(255,255,255,.08);position:relative;overflow:hidden;}' +
          '.td-card:before{content:"";position:absolute;inset:-50% auto auto -20%;width:260px;height:260px;border-radius:50%;background:radial-gradient(circle,rgba(200,164,92,.32),transparent 65%);}' +
          '.td-card.truth{background:linear-gradient(145deg,#18213a,#262b45);}' +
          '.td-card.dare{background:linear-gradient(145deg,#351c20,#3a2a22);}' +
          '.td-card.pop{animation:tdPop .34s ease;}' +
          '.td-card-type{position:relative;font-size:13px;font-weight:900;letter-spacing:.18em;color:#d9bf7a;margin-bottom:14px;}' +
          '.td-card-text{position:relative;font-size:25px;font-weight:900;line-height:1.45;max-width:520px;}' +
          '.td-card-deck{position:relative;margin-top:16px;color:rgba(255,255,255,.68);font-size:13px;}' +
          '.td-actions{width:100%;display:grid;grid-template-columns:1fr 1fr 1fr;gap:10px;}' +
          '.td-choices{width:100%;display:grid;grid-template-columns:1fr 1fr;gap:12px;}' +
          '.td-choices[hidden]{display:none;}' +
          '.td-choice-card{border:1px solid var(--border);border-radius:20px;padding:16px 14px;background:var(--surface);color:var(--text);text-align:left;cursor:pointer;display:flex;flex-direction:column;gap:8px;box-shadow:var(--shadow-sm);transition:transform .14s,border-color .14s,box-shadow .14s;}' +
          '.td-choice-card:not(:disabled):hover{transform:translateY(-2px);border-color:var(--accent);box-shadow:0 10px 24px rgba(0,0,0,.22);}' +
          '.td-choice-card:disabled{opacity:.7;cursor:default;}' +
          '.td-choice-card.truth{border-top:3px solid #3b5b92;}' +
          '.td-choice-card.dare{border-top:3px solid #b85f4a;}' +
          '.td-choice-head{display:flex;justify-content:space-between;align-items:center;gap:6px;font-size:12px;color:var(--text-muted);}' +
          '.td-choice-badge{padding:2px 8px;border-radius:999px;font-size:12px;font-weight:800;color:#fff;}' +
          '.td-choice-badge.truth{background:#3b5b92;}.td-choice-badge.dare{background:#b85f4a;}' +
          '.td-choice-text{font-size:16px;font-weight:700;line-height:1.5;color:var(--text);flex:1;}' +
          '.td-choice-cta{font-size:13px;font-weight:800;color:var(--accent);}' +
          '.td-actions.single{grid-template-columns:1fr;}' +
          '.td-btn{border:0;border-radius:18px;padding:15px 8px;font-size:16px;font-weight:900;cursor:pointer;color:#fff;box-shadow:0 8px 20px rgba(0,0,0,.16);transition:transform .1s,filter .15s;}' +
          '.td-btn:disabled{opacity:.5;cursor:default;}.td-actions.finish{grid-template-columns:1fr 1fr;}' +
          '.td-btn:active{transform:scale(.96);filter:brightness(.94);}' +
          '.td-btn.truth{background:linear-gradient(135deg,#3b5b92,#253c68);}' +
          '.td-btn.random{background:linear-gradient(135deg,#c8a45c,#a9833a);}' +
          '.td-btn.dare{background:linear-gradient(135deg,#b85f4a,#8d3d31);}' +
          '.td-hint{min-height:20px;text-align:center;font-size:13px;color:var(--text-muted);}' +
          '.td-history-wrap{width:100%;background:var(--surface);border:1px solid var(--border);border-radius:18px;padding:12px;box-sizing:border-box;box-shadow:var(--shadow-sm);}' +
          '.td-history-title{font-size:13px;font-weight:800;margin-bottom:8px;color:var(--text-muted);}' +
          '.td-history{display:flex;flex-direction:column;gap:7px;max-height:190px;overflow:auto;}' +
          '.td-history-empty{text-align:center;color:var(--text-muted);font-size:13px;padding:10px 0;}' +
          '.td-history-row{display:grid;grid-template-columns:auto 1fr;gap:8px;align-items:start;padding:8px 10px;border-radius:12px;background:var(--bg);font-size:13px;line-height:1.45;}' +
          '.td-history-badge{font-size:12px;font-weight:900;color:#fff;border-radius:999px;padding:2px 8px;background:#1a1a1a;}' +
          '.td-history-badge.truth{background:#3b5b92;}.td-history-badge.dare{background:#b85f4a;}' +
          '.td-history-meta{color:var(--text-muted);font-size:12px;margin-top:2px;}' +
          '@keyframes tdPop{0%{transform:scale(.98);opacity:.85;}60%{transform:scale(1.015);}100%{transform:scale(1);opacity:1;}}' +
          '@media(orientation:landscape) and (max-height:540px){.td-hero{display:none;}.td-card{min-height:0;padding:14px 20px;}.td-card-type{margin-bottom:6px;}.td-card-text{font-size:19px;}.td-card-deck{margin-top:6px;}.td-btn{padding:11px 8px;}}' +
          '@media(max-width:520px){.td-actions,.td-choices{grid-template-columns:1fr;}.td-card-text{font-size:22px;}.td-hero h2{font-size:23px;}.td-card{min-height:200px;}}');
    },

    render: function(state, container, playerIndex) {
      var cardEl = document.getElementById('tdCard');
      var typeEl = document.getElementById('tdCardType');
      var textEl = document.getElementById('tdCardText');
      var deckEl = document.getElementById('tdCardDeck');
      var choicesEl = document.getElementById('tdChoices');
      var hintEl = document.getElementById('tdHint');
      var historyEl = document.getElementById('tdHistory');

      var turn = document.getElementById('tdTurn');
      var actions = document.getElementById('tdActions');
      var enabled = false, waitKey = null;
      if (state && turn && actions) {
        var absent = state._absentSeats || [];
        var paused = state.players - absent.length < 2;
        if (paused) {
          var rejoinable = state._rejoinableSeats || (window.gamePlayers || [])
            .filter(p => absent.includes(p.index) && !p.isBot).map(p => p.index);
          waitKey = state.players - absent.length + rejoinable.length >= 2
            ? 'td_wait_reconnect' : 'td_wait_insufficient';
        }
        turn.textContent = waitKey ? t(waitKey) : tf('td_turn', seatName(state.currentPlayer));
        enabled = !paused && state.currentPlayer === playerIndex && !absent.includes(playerIndex);
        renderActions(actions, state, enabled);
      }

      var pendingChoices = state && Array.isArray(state.pendingChoices) && state.pendingChoices.length ? state.pendingChoices : null;
      if (state && state.currentCard && cardEl && typeEl && textEl && deckEl) {
        var card = state.currentCard;
        cardEl.hidden = false;
        cardEl.className = 'td-card ' + card.kind + ' pop';
        setTimeout(function() { if (cardEl) cardEl.classList.remove('pop'); }, 360);
        typeEl.textContent = card.kind === 'truth' ? t('td_truth') : t('td_dare');
        textEl.textContent = pickCardText(card);
        var playerName = card.playerName || seatName(card.player);
        deckEl.textContent = playerName + ' ' + t('td_drawn_by') + ' · ' + pickDeckName(card);
        deckEl.insertAdjacentHTML('afterbegin', PartyUI.avatar(card.player, playerName));
      } else if (pendingChoices && cardEl && typeEl && textEl && deckEl) {
        cardEl.hidden = false;
        cardEl.className = 'td-card';
        typeEl.textContent = t('td_pick_title');
        textEl.textContent = waitKey ? t(waitKey) : enabled ? t('td_pick_prompt') : tf('td_pick_wait', seatName(state.currentPlayer));
        deckEl.textContent = t('td_card_deck');
      } else if (cardEl && typeEl && textEl && deckEl) {
        cardEl.hidden = false;
        cardEl.className = 'td-card';
        typeEl.textContent = '待翻牌';
        textEl.textContent = waitKey ? t(waitKey) : t('td_card_prompt');
        deckEl.textContent = t('td_card_deck');
      }

      if (choicesEl) {
        if (pendingChoices) {
          choicesEl.hidden = false;
          renderChoices(choicesEl, state, pendingChoices, enabled);
        } else {
          choicesEl.hidden = true;
          choicesEl.replaceChildren();
        }
      }

      if (hintEl) {
        var deckCount = state && state.enabledDecks ? state.enabledDecks.length : 0;
        hintEl.textContent = tf('td_decks_enabled', deckCount);
      }

      if (historyEl) {
        var history = state && Array.isArray(state.history) ? state.history : [];
        if (history.length === 0) {
          historyEl.innerHTML = '<div class="td-history-empty">' + t('td_history_empty') + '</div>';
        } else {
          historyEl.innerHTML = history.map(function(card) {
            var label = card.kind === 'truth' ? t('td_truth') : t('td_dare');
            var playerName = card.playerName || seatName(card.player);
            return '<div class="td-history-row">' + PartyUI.avatar(card.player, playerName) +
              '<span class="td-history-badge ' + card.kind + '">' + label + '</span>' +
              '<div><div>' + escapeHtml(pickCardText(card)) + '</div>' +
              '<div class="td-history-meta">' + escapeHtml(pickDeckName(card)) + ' · ' +
                escapeHtml(playerName) + '</div></div>' +
              '</div>';
          }).join('');
        }
      }
    }
  });

  function seatName(index) {
    var player = window.gamePlayers?.find(p => p.index === index);
    return player?.name || (window.getPlayerName ? window.getPlayerName(index) : t('player') + (index + 1));
  }

  function renderChoices(choicesEl, state, pendingChoices, enabled) {
    choicesEl.replaceChildren();
    var buttons = pendingChoices.map(function(card, index) {
      var button = document.createElement('button');
      button.type = 'button';
      button.className = 'td-choice-card ' + card.kind;
      button.disabled = !enabled;
      var kindLabel = card.kind === 'truth' ? t('td_truth') : t('td_dare');
      button.innerHTML =
        '<div class="td-choice-head">' +
          '<span class="td-choice-badge ' + card.kind + '">' + escapeHtml(kindLabel) + '</span>' +
          '<span>' + escapeHtml(pickDeckName(card)) + '</span>' +
        '</div>' +
        '<div class="td-choice-text">' + escapeHtml(pickCardText(card)) + '</div>' +
        '<div class="td-choice-cta">' + (enabled ? escapeHtml(t('td_pick_btn')) : escapeHtml('备选牌 ' + (index + 1))) + '</div>';
      button.onclick = function() {
        if (button.disabled) return;
        buttons.forEach(function(b) { b.disabled = true; });
        window.makeGameMove({ action: 'pick', index: index, drawCount: state.drawCount });
        setTimeout(function() { buttons.forEach(function(b) { b.disabled = false; }); }, 1500);
      };
      choicesEl.appendChild(button);
      return button;
    });
  }

  function renderActions(actions, state, enabled) {
    var finishing = !!state.currentCard;
    var picking = !finishing && Array.isArray(state.pendingChoices) && state.pendingChoices.length > 0;
    var choices = finishing ? ['complete', 'skip'] : (picking ? ['skip'] : ['truth', 'random', 'dare']);
    actions.classList.toggle('finish', finishing);
    actions.classList.toggle('single', picking);
    actions.replaceChildren();
    var buttons = choices.map(function(choice) {
      var button = document.createElement('button');
      var style = finishing ? (choice === 'complete' ? 'truth' : 'dare') : (picking ? 'dare' : choice);
      button.className = 'td-btn ' + style;
      button.textContent = t('td_' + choice);
      button.disabled = !enabled;
      button.onclick = function() {
        if (button.disabled) return;
        buttons.forEach(b => { b.disabled = true; });
        var move = (finishing || picking) ? { action: choice } : { action: 'deal', kind: choice };
        window.makeGameMove({ ...move, drawCount: state.drawCount });
        // Recover if a frozen room rejects the move without sending a new view.
        setTimeout(() => buttons.forEach(b => { b.disabled = false; }), 1500);
      };
      actions.appendChild(button);
      return button;
    });
  }

  function getViewerLang() {
    return (typeof localStorage !== 'undefined' && localStorage.getItem('lang')) || 'zh';
  }
  function pickCardText(card) {
    return getViewerLang() === 'en' ? (card.textEn || card.text || '') : (card.text || '');
  }
  function pickDeckName(card) {
    return getViewerLang() === 'en' ? (card.deckNameEn || card.deckName || card.deck || '') : (card.deckName || card.deck || '');
  }
  function escapeHtml(str) {
    return String(str || '').replace(/[&<>"']/g, function(ch) {
      return ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[ch];
    });
  }
})();
