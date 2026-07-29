// TapScreen — server
// Rooms connect one "screen" (the TV/laptop display) with many "controllers" (phones).
// The screen hosts a room and gets a short code; phones join with that code.

import express from 'express';
import http from 'http';
import { Server } from 'socket.io';
import path from 'path';
import os from 'os';
import QRCode from 'qrcode';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

// ---------------------------------------------------------------------------
// Network host detection
// Phones join by loading the controller from this machine's LAN address, so we
// must advertise a phone-reachable IP (not localhost). Override with HOST_IP.
// ---------------------------------------------------------------------------
function detectLanIP() {
  if (process.env.HOST_IP) return process.env.HOST_IP;
  const addrs = [];
  for (const list of Object.values(os.networkInterfaces())) {
    for (const ni of list || []) {
      if (ni.family === 'IPv4' && !ni.internal) addrs.push(ni.address);
    }
  }
  return addrs.find(a => a.startsWith('192.168.')) ||
         addrs.find(a => a.startsWith('10.')) ||
         addrs.find(a => a.startsWith('172.')) ||
         addrs[0] || 'localhost';
}

const PORT = process.env.PORT || 3000;
const HOST_IP = detectLanIP();
const HOST = `${HOST_IP}:${PORT}`;

// Resolve the phone-reachable base URL used for QR codes and join links.
// Priority: explicit PUBLIC_HOST env → reverse-proxy forwarded host (Render, Railway,
// Heroku, …) → detected LAN IP (local Wi-Fi dev). This lets the same code serve a
// public HTTPS domain in the cloud and a `192.168.x.x:3000` address at home.
function resolvePublic(headers = {}) {
  if (process.env.PUBLIC_HOST) {
    const raw = process.env.PUBLIC_HOST.replace(/^https?:\/\//, '').replace(/\/$/, '');
    const proto = process.env.PUBLIC_HOST.startsWith('http://') ? 'http' : 'https';
    return { host: raw, proto, base: `${proto}://${raw}` };
  }
  const xfHost = headers['x-forwarded-host'];
  if (xfHost) {
    const host = String(xfHost).split(',')[0].trim();
    const proto = String(headers['x-forwarded-proto'] || 'https').split(',')[0].trim();
    return { host, proto, base: `${proto}://${host}` };
  }
  return { host: HOST, proto: 'http', base: `http://${HOST}` };
}

const app = express();
app.set('trust proxy', true); // honor X-Forwarded-* from Render's proxy
const server = http.createServer(app);
const io = new Server(server);

// Serve the app, but never let HTML/JS go stale in a browser cache — otherwise
// an old cached screen.js can render a blank QR against a newer server.
app.use(express.static(path.join(__dirname, 'public'), {
  etag: false,
  setHeaders(res, filePath) {
    if (/\.(html|js|css)$/.test(filePath)) res.setHeader('Cache-Control', 'no-store');
  },
}));

// Green-diamond favicon (inline SVG) so browsers stop 404-ing on /favicon.ico.
app.get('/favicon.ico', (_req, res) => {
  res.type('svg').setHeader('Cache-Control', 'public, max-age=86400');
  res.send('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32"><rect width="32" height="32" rx="7" fill="#0a0c08"/><path d="M16 6l10 10-10 10L6 16z" fill="#a3e635"/></svg>');
});

// Lets any page discover the phone-reachable host for QR / join links.
app.get('/api/host', (req, res) => {
  const { host, base } = resolvePublic(req.headers);
  res.json({ host, base, port: Number(PORT) });
});

// Create a room over plain HTTP so the screen can show its code + QR IMMEDIATELY,
// without waiting on (or depending on) a socket event that could be missed.
app.post('/api/room', (req, res) => {
  const code = makeCode();
  const room = new Room(code, null); // screen attaches its socket next
  rooms.set(code, room);
  // Reap the room if no screen socket attaches shortly (e.g. tab closed instantly).
  setTimeout(() => { const r = rooms.get(code); if (r && !r.screenId) rooms.delete(code); }, 60000);
  res.json({ code, host: resolvePublic(req.headers).host });
});

// QR code as a plain PNG image — the screen just points an <img> at this, so the
// QR never depends on socket timing or client-side libraries.
app.get('/qr/:code', async (req, res) => {
  const code = String(req.params.code).toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 4);
  const joinUrl = `${resolvePublic(req.headers).base}/play/?c=${code}`;
  try {
    const buf = await QRCode.toBuffer(joinUrl, {
      type: 'png', margin: 1, width: 320, color: { dark: '#0a0c08', light: '#ffffff' },
    });
    res.type('png').setHeader('Cache-Control', 'no-store');
    res.send(buf);
  } catch (err) {
    console.error('QR image failed:', err.message);
    res.status(500).end();
  }
});

// ---------------------------------------------------------------------------
// Room state
// ---------------------------------------------------------------------------
/** @type {Map<string, Room>} */
const rooms = new Map();

const PLAYER_COLORS = [
  '#a3e635', '#fb923c', '#f472b6', '#f87171',
  '#fbbf24', '#22d3ee', '#c084fc', '#4ade80',
];

function makeCode() {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; // no easily-confused chars
  let code;
  do {
    code = Array.from({ length: 4 }, () => chars[Math.floor(Math.random() * chars.length)]).join('');
  } while (rooms.has(code));
  return code;
}

class Room {
  constructor(code, screenId) {
    this.code = code;
    this.screenId = screenId;
    this.players = new Map(); // socketId -> { id, name, color, connected }
    this.currentGame = null;   // gameId or null (in lobby)
    this.usedColors = new Set();
  }

  nextColor() {
    for (const c of PLAYER_COLORS) {
      if (!this.usedColors.has(c)) {
        this.usedColors.add(c);
        return c;
      }
    }
    return PLAYER_COLORS[this.players.size % PLAYER_COLORS.length];
  }

  playerList() {
    return [...this.players.values()].map(p => ({
      id: p.id, name: p.name, color: p.color, connected: p.connected,
    }));
  }
}

function roomOfSocket(socket) {
  const code = socket.data.roomCode;
  return code ? rooms.get(code) : null;
}

// ---------------------------------------------------------------------------
// Socket handling
// ---------------------------------------------------------------------------
io.on('connection', (socket) => {
  // --- Screen creates a room -------------------------------------------------
  // New flow: screen already created the room via POST /api/room, now binds its socket.
  socket.on('screen:attach', ({ code }) => {
    code = (code || '').toUpperCase().trim();
    const room = rooms.get(code);
    if (!room) { socket.emit('screen:attachError', { code }); return; }
    room.screenId = socket.id;
    socket.data.roomCode = code;
    socket.data.role = 'screen';
    socket.join(code);
    socket.emit('screen:created', { code, host: resolvePublic(socket.handshake.headers).host, players: room.playerList() });
  });

  // Legacy flow: create room over the socket (kept so older cached clients still work).
  socket.on('screen:create', () => {
    const code = makeCode();
    const room = new Room(code, socket.id);
    rooms.set(code, room);
    socket.data.roomCode = code;
    socket.data.role = 'screen';
    socket.join(code);
    socket.emit('screen:created', { code, host: resolvePublic(socket.handshake.headers).host });
  });

  // --- Screen picks a game / returns to lobby --------------------------------
  socket.on('screen:selectGame', ({ gameId }) => {
    const room = roomOfSocket(socket);
    if (!room || room.screenId !== socket.id) return;
    room.currentGame = gameId;
    io.to(room.code).emit('game:changed', { gameId, players: room.playerList() });
  });

  socket.on('screen:toLobby', () => {
    const room = roomOfSocket(socket);
    if (!room || room.screenId !== socket.id) return;
    room.currentGame = null;
    io.to(room.code).emit('game:changed', { gameId: null, players: room.playerList() });
  });

  // Screen -> controllers: game-specific state (e.g. "your turn", scores)
  socket.on('screen:toPlayers', (payload) => {
    const room = roomOfSocket(socket);
    if (!room || room.screenId !== socket.id) return;
    if (payload && payload.playerId && room.players.has(findSocketByPlayerId(room, payload.playerId))) {
      const sid = findSocketByPlayerId(room, payload.playerId);
      io.to(sid).emit('screen:message', payload);
    } else {
      socket.to(room.code).emit('screen:message', payload); // broadcast to controllers
    }
  });

  // --- Controller joins a room -----------------------------------------------
  socket.on('player:join', ({ code, name }) => {
    code = (code || '').toUpperCase().trim();
    const room = rooms.get(code);
    if (!room) {
      socket.emit('player:joinError', { message: 'Room not found. Check the code.' });
      return;
    }
    const id = socket.id;
    const player = {
      id,
      name: (name || 'Player').slice(0, 12).trim() || 'Player',
      color: room.nextColor(),
      connected: true,
    };
    room.players.set(id, player);
    socket.data.roomCode = code;
    socket.data.role = 'controller';
    socket.join(code);

    socket.emit('player:joined', { you: player, gameId: room.currentGame });
    io.to(room.code).emit('room:players', { players: room.playerList() });
  });

  // Controller -> screen: an input event during a game
  socket.on('player:input', (payload) => {
    const room = roomOfSocket(socket);
    if (!room) return;
    const player = room.players.get(socket.id);
    if (!player) return;
    io.to(room.screenId).emit('player:input', {
      playerId: player.id,
      name: player.name,
      color: player.color,
      ...payload,
    });
  });

  // --- Disconnect ------------------------------------------------------------
  socket.on('disconnect', () => {
    const room = roomOfSocket(socket);
    if (!room) return;

    if (socket.data.role === 'screen' && room.screenId === socket.id) {
      // Screen left: tear the room down.
      io.to(room.code).emit('room:closed');
      rooms.delete(room.code);
      return;
    }

    if (socket.data.role === 'controller' && room.players.has(socket.id)) {
      const player = room.players.get(socket.id);
      room.usedColors.delete(player.color);
      room.players.delete(socket.id);
      io.to(room.code).emit('room:players', { players: room.playerList() });
      io.to(room.screenId).emit('player:left', { playerId: player.id });
    }
  });
});

function findSocketByPlayerId(room, playerId) {
  // player.id === socketId in this implementation
  return room.players.has(playerId) ? playerId : null;
}

server.listen(PORT, '0.0.0.0', () => {
  console.log(`\n  TapScreen running`);
  console.log(`  Screen (this device):  http://localhost:${PORT}/`);
  console.log(`  Phones on your Wi-Fi:  http://${HOST}/`);
  console.log(`  (override the advertised IP with HOST_IP=192.168.100.11)\n`);
});
