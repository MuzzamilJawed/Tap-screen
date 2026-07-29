import { GAMES, GAME_BY_ID } from '/shared/games.js';

// ---------------------------------------------------------------------------
// Socket + shared screen API for games
// ---------------------------------------------------------------------------
// If the Socket.IO server isn't reachable (e.g. deployed to a static host with no
// running server), `io` won't exist. Fall back to a no-op stub so the rest of the
// menu — the game grid, keyboard nav — still renders instead of hard-crashing.
const socket = (typeof io === 'function') ? io() : (() => {
  console.warn('[TapScreen] Socket.IO unavailable — realtime rooms are disabled. Run `node server.js` (or deploy to a host that does) to host rooms.');
  return { on() {}, once() {}, emit() {}, connected: false };
})();
let roomCode = null;
let hostAddr = location.host; // phone-reachable "ip:port", replaced by server value
const players = new Map();     // playerId -> {id,name,color,connected}

const el = (id) => document.getElementById(id);
const gameRoot = el('gameRoot');

function toast(msg, ms = 1600) {
  const t = el('toast');
  t.textContent = msg;
  t.classList.remove('hidden');
  clearTimeout(toast._t);
  if (ms) toast._t = setTimeout(() => t.classList.add('hidden'), ms);
}

// The object each game module receives.
const screenAPI = {
  socket,
  get players() { return [...players.values()]; },
  root: gameRoot,
  toPlayers(payload) { socket.emit('screen:toPlayers', payload); },
  onInput(handler) { screenAPI._inputHandler = handler; },
  onPlayers(handler) { screenAPI._playersHandler = handler; },
  toast,
  exit() { returnToMenu(); },
};

socket.on('player:input', (data) => {
  if (!activeGame && data.type === 'menu') { handleMenuInput(data); return; }
  if (screenAPI._inputHandler) screenAPI._inputHandler(data);
});

socket.on('room:players', ({ players: list }) => setPlayers(list));
socket.on('player:left', () => { /* handled by room:players */ });
socket.on('room:closed', () => toast('Room closed', 0));

// ---------------------------------------------------------------------------
// Room setup + join info
// ---------------------------------------------------------------------------
// Create the room over HTTP first so the code + QR are on screen instantly,
// then bind this socket to it. Re-attach automatically on reconnect.
async function initRoom() {
  try {
    const res = await fetch('/api/room', { method: 'POST' });
    if (!res.ok) throw new Error('HTTP ' + res.status);
    const { code, host } = await res.json();
    applyRoom(code, host);
    if (socket.connected) socket.emit('screen:attach', { code });
  } catch (err) {
    // Fallback for an older/legacy server without /api/room: create over the socket.
    console.warn('HTTP room create failed, falling back to socket:', err);
    if (socket.connected) socket.emit('screen:create');
    else socket.once('connect', () => socket.emit('screen:create'));
  }
}

socket.on('connect', () => { if (roomCode) socket.emit('screen:attach', { code: roomCode }); });

// Server confirms attach / legacy create (and includes any players already joined).
socket.on('screen:created', ({ code, host, players: list }) => {
  applyRoom(code, host);
  if (Array.isArray(list)) setPlayers(list);
});

// The menu no longer shows a code/QR — only the lobby does — so just store the
// room and refresh the lobby if it happens to be open.
function applyRoom(code, host) {
  if (!code) return;
  roomCode = code;
  if (host) hostAddr = host;
  if (!el('lobby').classList.contains('hidden')) renderLobbyJoin();
}

initRoom();

// Point an <img> at the server's QR endpoint; mark loaded so the placeholder hides.
function setQR(img, code) {
  if (!img || !code) return;
  const wrap = img.parentElement;
  img.classList.remove('loaded');
  wrap && wrap.classList.remove('qr-error');
  img.onload = () => img.classList.add('loaded');
  img.onerror = () => { img.classList.remove('loaded'); wrap && wrap.classList.add('qr-error'); };
  img.src = `/qr/${code}?t=${Date.now()}`;
}

// ---------------------------------------------------------------------------
// Players (header chips + lobby list)
// ---------------------------------------------------------------------------
function setPlayers(list) {
  players.clear();
  list.forEach(p => players.set(p.id, p));
  const box = el('players');
  box.innerHTML = '';
  list.forEach(p => {
    const chip = document.createElement('div');
    chip.className = 'player-chip';
    chip.innerHTML = `<span class="dot" style="background:${p.color}"></span>${escapeHtml(p.name)}`;
    box.appendChild(chip);
  });
  if (!el('lobby').classList.contains('hidden')) renderLobbyPlayers();
  if (screenAPI._playersHandler) screenAPI._playersHandler(screenAPI.players);
  if (activeGame && activeGame.onPlayers) activeGame.onPlayers(screenAPI.players);
}

function escapeHtml(s) {
  return String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
}

// ---------------------------------------------------------------------------
// Game grid ("Pick your chaos")
// ---------------------------------------------------------------------------
const grid = el('gameGrid');
let selectedIndex = 0;

el('pickerMeta').textContent = `${GAMES.length} games · ${GAMES.length} live`;

GAMES.forEach((game, i) => {
  const card = document.createElement('button');
  card.className = 'game-card';
  card.dataset.index = i;
  card.style.setProperty('--card', game.color);
  card.innerHTML = `
    <div class="gc-art">
      <span class="gc-emoji">${game.emoji}</span>
    </div>
    <div class="gc-body">
      <div class="gc-text">
        <h3>${escapeHtml(game.title)}</h3>
        <p>${escapeHtml(game.tagline)}</p>
      </div>
      <span class="gc-play">PLAY <b>▸</b></span>
    </div>`;
  card.addEventListener('click', () => { selectCard(i); openLobby(game); });
  card.addEventListener('mouseenter', () => selectCard(i));
  grid.appendChild(card);
});

const cards = [...grid.querySelectorAll('.game-card')];

function selectCard(i) {
  selectedIndex = ((i % GAMES.length) + GAMES.length) % GAMES.length;
  cards.forEach((c, idx) => c.classList.toggle('selected', idx === selectedIndex));
}
selectCard(0);

function step(dir) {
  selectCard(selectedIndex + dir);
  cards[selectedIndex].scrollIntoView({ block: 'nearest', behavior: 'smooth' });
}

// ---------------------------------------------------------------------------
// Input: keyboard on screen + phone in lobby menu
// ---------------------------------------------------------------------------
window.addEventListener('keydown', (e) => {
  if (activeGame) { if (e.key === 'Escape') returnToMenu(); return; }
  if (lobbyGame) {
    if (e.key === 'Escape') closeLobby();
    else if (e.key === 'Enter' || e.key === ' ') startFromLobby();
    return;
  }
  const cols = columnsInGrid();
  if (e.key === 'ArrowLeft') step(-1);
  else if (e.key === 'ArrowRight') step(1);
  else if (e.key === 'ArrowUp') step(-cols);
  else if (e.key === 'ArrowDown') step(cols);
  else if (e.key === 'Enter' || e.key === ' ') openLobby(GAMES[selectedIndex]);
});

function columnsInGrid() {
  const cols = getComputedStyle(grid).gridTemplateColumns.split(' ').length;
  return Math.max(1, cols);
}

let menuCooldown = 0;
function handleMenuInput(data) {
  const now = performance.now();
  if (data.action === 'left' && now > menuCooldown) { step(-1); menuCooldown = now + 220; }
  else if (data.action === 'right' && now > menuCooldown) { step(1); menuCooldown = now + 220; }
  else if (data.action === 'select') openLobby(GAMES[selectedIndex]);
}

// ---------------------------------------------------------------------------
// Lobby
// ---------------------------------------------------------------------------
let lobbyGame = null;
const MAX_PLAYERS = 8;

function openLobby(game) {
  if (!game || activeGame) return;
  lobbyGame = game;
  el('lobbyEmoji').textContent = game.emoji;
  el('lobbyEmoji').style.background = `linear-gradient(140deg, ${game.color}, ${game.color}88)`;
  el('lobbyTitle').textContent = game.title;
  renderLobbyJoin();
  renderLobbyPlayers();
  el('lobby').classList.remove('hidden');
  el('menu').classList.add('hidden');
  // Tell already-joined (and future) phones which game this is, so they show that
  // game's controller/template right away instead of the generic lobby menu.
  socket.emit('screen:selectGame', { gameId: game.id });
}

function closeLobby() {
  lobbyGame = null;
  el('lobby').classList.add('hidden');
  if (!activeGame) {
    el('menu').classList.remove('hidden');
    socket.emit('screen:toLobby'); // phones drop back to the game-picker menu
  }
}

function renderLobbyJoin() {
  el('lobbyHost').textContent = hostAddr;
  el('codeTiles').innerHTML = (roomCode || '····').split('')
    .map(ch => `<div class="code-tile">${ch}</div>`).join('');
  setQR(el('lobbyQR'), roomCode);
}

function renderLobbyPlayers() {
  const list = screenAPI.players;
  el('playerCount').textContent = `${list.length}/${MAX_PLAYERS}`;
  const box = el('lobbyPlayers');
  box.innerHTML = list.length
    ? list.map(p => `<div class="lobby-player"><span class="dot" style="background:${p.color}"></span>${escapeHtml(p.name)}</div>`).join('')
    : '<div class="lobby-waiting">waiting for friends to join…</div>';
  const btn = el('lobbyStart');
  const ready = list.length >= (lobbyGame ? lobbyGame.minPlayers : 1);
  btn.disabled = !ready;
  btn.classList.toggle('ready', ready);
  btn.textContent = ready ? 'Start Game →' : 'Waiting for a phone to join…';
}

function startFromLobby() {
  if (!lobbyGame || screenAPI.players.length < lobbyGame.minPlayers) return;
  const id = lobbyGame.id;
  lobbyGame = null;
  el('lobby').classList.add('hidden'); // hide without bouncing phones back to the menu
  launchGame(id);
}

el('lobbyClose').addEventListener('click', closeLobby);
el('lobbyStart').addEventListener('click', startFromLobby);

// ---------------------------------------------------------------------------
// Game host framework
// ---------------------------------------------------------------------------
let activeGame = null;
let currentGameId = null;

async function launchGame(gameId) {
  const game = GAME_BY_ID[gameId];
  if (!game) return;
  // Tear down any running game first so a restart doesn't leak loops/listeners.
  if (activeGame && activeGame.destroy) activeGame.destroy();
  activeGame = null;

  toast(`Starting ${game.title}…`, 1200);
  socket.emit('screen:selectGame', { gameId });

  let mod;
  try {
    mod = await import(`/screen/games/${gameId}.js`);
  } catch (err) {
    console.error(err);
    toast('Could not load game', 2000);
    el('menu').classList.remove('hidden');
    return;
  }

  currentGameId = gameId;
  el('menu').classList.add('hidden');
  gameRoot.classList.remove('hidden');
  gameRoot.innerHTML = '';
  screenAPI._inputHandler = null;
  screenAPI._playersHandler = null;
  el('gameControls').classList.remove('hidden');

  activeGame = mod.createGame(screenAPI);
  if (activeGame.start) activeGame.start();
}

function restartGame() {
  if (currentGameId) launchGame(currentGameId);
}

function returnToMenu() {
  if (activeGame && activeGame.destroy) activeGame.destroy();
  activeGame = null;
  currentGameId = null;
  gameRoot.classList.add('hidden');
  gameRoot.innerHTML = '';
  screenAPI._inputHandler = null;
  screenAPI._playersHandler = null;
  el('gameControls').classList.add('hidden');
  el('menu').classList.remove('hidden');
  socket.emit('screen:toLobby');
}

el('btnRestart').addEventListener('click', (e) => { e.stopPropagation(); restartGame(); });
el('btnExit').addEventListener('click', (e) => { e.stopPropagation(); returnToMenu(); });
