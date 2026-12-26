function bindPartyFreeze(button, pause, setFrozen) {
  button.onclick = () => {
    setFrozen(true);
    pause.showModal();
  };
  pause.oncancel = event => event.preventDefault();
  pause.onclose = () => setFrozen(false);
}
