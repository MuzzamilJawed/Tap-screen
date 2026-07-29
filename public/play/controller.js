import { GAME_BY_ID } from '/shared/games.js';

const socket = (typeof io === 'function') ? io() : (() => {
  console.warn('[TapScreen] Socket.IO unavailable — this controller needs a running server to join a room.');
  return { on() {}, once() {}, emit() {}, connected: false };
})();
const el = (id) => document.getElementById(id);

let me = null;
let currentGameId = null;
let activeController = null;

// ---------------------------------------------------------------------------
// Join flow
// ---------------------------------------------------------------------------
const codeInput = el('codeInput');
const nameInput = el('nameInput');

// Prefill code from ?c= (QR link)
const params = new URLSearchParams(location.search);
if (params.get('c')) codeInput.value = params.get('c').toUpperCase().slice(0, 4);

codeInput.addEventListener('input', () => {
  codeInput.value = codeInput.value.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 4);
});

function tryJoin() {
  const code = codeInput.value.trim().toUpperCase();
  const name = nameInput.value.trim();
  if (code.length !== 4) { el('joinMsg').textContent = 'Enter the 4-letter code.'; return; }
  el('joinBtn').disabled = true;
  el('joinMsg').textContent = '';
  socket.emit('player:join', { code, name });
}
el('joinBtn').addEventListener('click', tryJoin);
nameInput.addEventListener('keydown', (e) => { if (e.key === 'Enter') tryJoin(); });

socket.on('player:joinError', ({ message }) => {
  el('joinBtn').disabled = false;
  el('joinMsg').textContent = message || 'Could not join.';
});

socket.on('player:joined', ({ you, gameId }) => {
  me = you;
  el('joinView').classList.add('hidden');
  el('playView').classList.remove('hidden');
  el('meDot').style.background = you.color;
  el('meName').textContent = you.name;
  switchTo(gameId);
});

socket.on('room:closed', () => {
  showMessage('Screen disconnected', 'Ask the host to reopen the room, then rejoin.');
  el('statusPill').textContent = 'Offline';
});

// ---------------------------------------------------------------------------
// Game switching
// ---------------------------------------------------------------------------
socket.on('game:changed', ({ gameId }) => switchTo(gameId));

async function switchTo(gameId) {
  if (gameId === currentGameId && activeController) return;
  currentGameId = gameId;
  if (activeController && activeController.destroy) activeController.destroy();
  activeController = null;
  const root = el('controllerRoot');
  root.innerHTML = '';
  controllerAPI._msgHandler = null;

  if (!gameId) {
    el('statusPill').textContent = 'Lobby';
    activeController = createMenuController(controllerAPI);
  } else {
    const game = GAME_BY_ID[gameId];
    el('statusPill').textContent = game ? game.title : 'Playing';
    try {
      const mod = await import(`/play/games/${gameId}.js`);
      activeController = mod.createController(controllerAPI);
    } catch (err) {
      console.error(err);
      showMessage('Game not available', 'This game has no phone controller yet.');
      return;
    }
  }
  if (activeController && activeController.start) activeController.start();
}

// Messages from the screen to this controller
socket.on('screen:message', (payload) => {
  if (controllerAPI._msgHandler) controllerAPI._msgHandler(payload);
});

// ---------------------------------------------------------------------------
// Controller API given to each game module
// ---------------------------------------------------------------------------
const controllerAPI = {
  socket,
  get me() { return me; },
  root: el('controllerRoot'),
  send(payload) { socket.emit('player:input', payload); },
  onMessage(handler) { controllerAPI._msgHandler = handler; },
  vibrate(ms = 20) { if (navigator.vibrate) navigator.vibrate(ms); },
  showMessage,
};

function showMessage(big, sub) {
  const root = el('controllerRoot');
  root.innerHTML = `<div class="msg-center"><div class="big">${esc(big)}</div><div class="sub">${esc(sub || '')}</div></div>`;
}
function esc(s) { return String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c])); }

// ---------------------------------------------------------------------------
// Lobby menu controller (browse the 3D carousel from the phone)
// ---------------------------------------------------------------------------
function createMenuController(api) {
  const root = api.root;
  root.innerHTML = `
    <div class="menu-pad">
      <div class="msg-center" style="flex:0; padding:8px 0 0;">
        <div class="big" style="font-size:22px;">Pick a game</div>
        <div class="sub">Browse on the big screen</div>
      </div>
      <div>
        <div class="menu-arrows">
          <button class="arrow-btn" data-a="left">◀</button>
          <button class="arrow-btn" data-a="right">▶</button>
        </div>
        <button class="btn play-btn" data-a="select" style="width:100%; margin-top:14px;">▶ PLAY</button>
      </div>
    </div>`;
  const handler = (e) => {
    const b = e.target.closest('[data-a]');
    if (!b) return;
    api.vibrate(15);
    api.send({ type: 'menu', action: b.dataset.a });
  };
  root.addEventListener('click', handler);
  return { destroy() { root.removeEventListener('click', handler); } };
}
