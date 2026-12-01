import 'dotenv/config';
import crypto from 'node:crypto';
import express from 'express';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { WebSocketServer } from 'ws';
import {
  canUserSendChat,
  computeDeviceBinding,
  createSessionToken,
  hashPasscode,
  isUserBlocked,
  normalizeUsernameKey,
  parseSessionPayload,
  validateChatMessage,
  validateGameMutation,
  validateUsername,
  verifyEnvPasscode,
  verifyPasscodeHash,
  verifySessionToken,
} from './src/serverLogic.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT) || 3000;
const IS_PROD = process.env.NODE_ENV === 'production';
const SESSION_SECRET = process.env.SESSION_SECRET || crypto.randomBytes(32);

const DATA_DIR = path.resolve(__dirname, 'data');
const PUBLIC_GAMES_PATH = path.resolve(__dirname, 'public', 'games.json');
const DATA_GAMES_PATH = path.resolve(DATA_DIR, 'games.json');
const DATA_CHAT_PATH = path.resolve(DATA_DIR, 'chat.json');
const DATA_ADMIN_PATH = path.resolve(DATA_DIR, 'admin.json');
const DATA_MODERATION_PATH = path.resolve(DATA_DIR, 'moderation.json');

fs.mkdirSync(DATA_DIR, { recursive: true });

function readJsonSafe(filePath, fallback) {
  try {
    if (!fs.existsSync(filePath)) return fallback;
    return JSON.parse(fs.readFileSync(filePath, 'utf8'));
  } catch {
    return fallback;
  }
}

function writeJsonSafe(filePath, data) {
  fs.writeFileSync(filePath, JSON.stringify(data, null, 2) + '\n', 'utf8');
}

// Seed data/games.json from public/games.json on first boot
if (!fs.existsSync(DATA_GAMES_PATH)) {
  const initialGames = readJsonSafe(PUBLIC_GAMES_PATH, []);
  writeJsonSafe(DATA_GAMES_PATH, Array.isArray(initialGames) ? initialGames : []);
}

let gamesCache = readJsonSafe(DATA_GAMES_PATH, []);
let chatHistory = readJsonSafe(DATA_CHAT_PATH, []);
if (!Array.isArray(chatHistory)) chatHistory = [];
let moderationState = readJsonSafe(DATA_MODERATION_PATH, { chatLocked: false, blockedUsers: [] });
if (!moderationState || typeof moderationState !== 'object') {
  moderationState = { chatLocked: false, blockedUsers: [] };
}
moderationState = {
  chatLocked: Boolean(moderationState.chatLocked),
  blockedUsers: Array.isArray(moderationState.blockedUsers) ? moderationState.blockedUsers : [],
};

function persistModeration(nextState) {
  moderationState = {
    chatLocked: Boolean(nextState.chatLocked),
    blockedUsers: Array.isArray(nextState.blockedUsers) ? nextState.blockedUsers : [],
  };
  writeJsonSafe(DATA_MODERATION_PATH, moderationState);
}

function persistGames(nextGames) {
  gamesCache = nextGames;
  writeJsonSafe(DATA_GAMES_PATH, gamesCache);
  if (fs.existsSync(path.dirname(PUBLIC_GAMES_PATH))) {
    writeJsonSafe(PUBLIC_GAMES_PATH, gamesCache);
  }
}

const revokedNonces = new Set();

function getRequestDeviceBinding(req) {
  return computeDeviceBinding(req?.headers?.['x-device-id'], req?.headers?.['user-agent']);
}

function getBearerToken(req) {
  const authHeader = String(req?.headers?.authorization || '');
  return authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
}

function getAdminStatus(req) {
  const envPasscode = String(process.env.ADMIN_PASSCODE || '').trim();
  const adminRecord = readJsonSafe(DATA_ADMIN_PATH, null);

  let source = 'unclaimed';
  if (envPasscode) source = 'env';
  else if (adminRecord?.hash && adminRecord?.salt) source = 'claimed';

  const token = getBearerToken(req);
  const deviceBinding = getRequestDeviceBinding(req);
  const authenticated = Boolean(
    deviceBinding && verifySessionToken(token, SESSION_SECRET, deviceBinding, revokedNonces)
  );

  return {
    configured: source !== 'unclaimed',
    source,
    authenticated,
  };
}

function requireAdmin(req, res, next) {
  const token = getBearerToken(req);
  const deviceBinding = getRequestDeviceBinding(req);
  if (!deviceBinding || !verifySessionToken(token, SESSION_SECRET, deviceBinding, revokedNonces)) {
    return res.status(401).json({ error: 'Admin passcode authorization required on this device.' });
  }
  return next();
}

const app = express();
app.use(express.json({ limit: '64kb' }));

// Live JSON catalog routes (raw /games.json locked behind admin; /api/games powers the player library)
app.get('/games.json', requireAdmin, (_req, res) => {
  res.json(gamesCache);
});

app.get('/api/games', (_req, res) => {
  res.json(gamesCache);
});

app.get('/api/chat', (_req, res) => {
  res.json(chatHistory);
});

app.get('/api/admin/status', (req, res) => {
  res.json(getAdminStatus(req));
});

app.post('/api/admin/setup', (req, res) => {
  const envPasscode = String(process.env.ADMIN_PASSCODE || '').trim();
  const existingRecord = readJsonSafe(DATA_ADMIN_PATH, null);
  if (envPasscode || (existingRecord?.hash && existingRecord?.salt)) {
    return res.status(409).json({ error: 'Admin passcode is already configured.' });
  }

  const deviceBinding = getRequestDeviceBinding(req);
  if (!deviceBinding) {
    return res.status(400).json({ error: 'Missing device identifier.' });
  }

  const passcode = String(req.body?.passcode || '');
  if (passcode.trim().length < 4 || passcode.length > 128) {
    return res.status(400).json({ error: 'Choose a passcode of at least 4 characters.' });
  }

  const record = hashPasscode(passcode);
  writeJsonSafe(DATA_ADMIN_PATH, { ...record, createdAt: Date.now() });
  const token = createSessionToken(SESSION_SECRET, undefined, deviceBinding);
  return res.status(201).json({ token, source: 'claimed' });
});

app.post('/api/admin/login', (req, res) => {
  const deviceBinding = getRequestDeviceBinding(req);
  if (!deviceBinding) {
    return res.status(400).json({ error: 'Missing device identifier.' });
  }

  const passcode = String(req.body?.passcode || '');
  if (!passcode) {
    return res.status(400).json({ error: 'Enter the admin passcode.' });
  }

  const envPasscode = String(process.env.ADMIN_PASSCODE || '').trim();
  let ok = false;
  if (envPasscode) {
    ok = verifyEnvPasscode(passcode, envPasscode);
  } else {
    const adminRecord = readJsonSafe(DATA_ADMIN_PATH, null);
    if (!adminRecord?.hash) {
      return res.status(409).json({ error: 'Admin passcode has not been set up yet.' });
    }
    ok = verifyPasscodeHash(passcode, adminRecord);
  }

  if (!ok) {
    return res.status(401).json({ error: 'Incorrect passcode.' });
  }

  const token = createSessionToken(SESSION_SECRET, undefined, deviceBinding);
  return res.json({ token });
});

app.post('/api/admin/logout', (req, res) => {
  const token = getBearerToken(req);
  const deviceBinding = getRequestDeviceBinding(req);
  if (deviceBinding && verifySessionToken(token, SESSION_SECRET, deviceBinding, revokedNonces)) {
    const payload = parseSessionPayload(token);
    if (payload?.nonce) {
      revokedNonces.add(payload.nonce);
    }
  }
  return res.json({ ok: true });
});

app.post('/api/games', requireAdmin, (req, res) => {
  const validation = validateGameMutation(req.body);
  if (!validation.valid) {
    return res.status(400).json({ error: validation.error });
  }

  const next = [...gamesCache, validation.entry];
  persistGames(next);
  broadcastWs({ type: 'games:updated', games: gamesCache });
  return res.status(201).json(validation.entry);
});

app.put('/api/games/:id', requireAdmin, (req, res) => {
  const idx = gamesCache.findIndex((g) => g.id === req.params.id);
  if (idx === -1) {
    return res.status(404).json({ error: 'Game not found.' });
  }

  const existing = gamesCache[idx];
  const validation = validateGameMutation(
    {
      ...existing,
      ...req.body,
      thumbnail: req.body?.thumbnail || existing.thumbnail,
      featured: req.body?.featured !== undefined ? req.body.featured : existing.featured,
    },
    existing.id
  );
  if (!validation.valid) {
    return res.status(400).json({ error: validation.error });
  }

  const next = [...gamesCache];
  next[idx] = validation.entry;
  persistGames(next);
  broadcastWs({ type: 'games:updated', games: gamesCache });
  return res.json(validation.entry);
});

app.delete('/api/games/:id', requireAdmin, (req, res) => {
  const exists = gamesCache.some((g) => g.id === req.params.id);
  if (!exists) {
    return res.status(404).json({ error: 'Game not found.' });
  }

  const next = gamesCache.filter((g) => g.id !== req.params.id);
  persistGames(next);
  broadcastWs({ type: 'games:updated', games: gamesCache });
  return res.json({ ok: true });
});

app.get('/api/admin/chat-moderation', requireAdmin, (_req, res) => {
  return res.json({
    chatLocked: moderationState.chatLocked,
    blockedUsers: moderationState.blockedUsers,
    onlineUsers: getOnlineUsers(),
  });
});

app.post('/api/admin/chat-moderation/lock', requireAdmin, (req, res) => {
  persistModeration({
    ...moderationState,
    chatLocked: Boolean(req.body?.locked),
  });
  broadcastChatStatus();
  return res.json({
    chatLocked: moderationState.chatLocked,
    blockedUsers: moderationState.blockedUsers,
    onlineUsers: getOnlineUsers(),
  });
});

app.post('/api/admin/chat-moderation/block', requireAdmin, (req, res) => {
  const check = validateUsername(req.body?.username);
  if (!check.valid) {
    return res.status(400).json({ error: check.error });
  }
  const key = normalizeUsernameKey(check.username);
  const exists = moderationState.blockedUsers.some(
    (u) => normalizeUsernameKey(u?.key || u?.username) === key
  );
  const nextBlocked = exists
    ? moderationState.blockedUsers
    : [...moderationState.blockedUsers, { username: check.username, key, blockedAt: Date.now() }];

  persistModeration({
    ...moderationState,
    blockedUsers: nextBlocked,
  });
  broadcastChatStatus();
  return res.json({
    chatLocked: moderationState.chatLocked,
    blockedUsers: moderationState.blockedUsers,
    onlineUsers: getOnlineUsers(),
  });
});

app.delete('/api/admin/chat-moderation/block/:username', requireAdmin, (req, res) => {
  const targetKey = normalizeUsernameKey(req.params.username);
  if (!targetKey) {
    return res.status(400).json({ error: 'Username is required.' });
  }
  const nextBlocked = moderationState.blockedUsers.filter(
    (u) => normalizeUsernameKey(u?.key || u?.username) !== targetKey
  );
  persistModeration({
    ...moderationState,
    blockedUsers: nextBlocked,
  });
  broadcastChatStatus();
  return res.json({
    chatLocked: moderationState.chatLocked,
    blockedUsers: moderationState.blockedUsers,
    onlineUsers: getOnlineUsers(),
  });
});

app.delete('/api/chat', requireAdmin, (_req, res) => {
  chatHistory = [];
  writeJsonSafe(DATA_CHAT_PATH, chatHistory);
  broadcastWs({ type: 'chat:cleared' });
  return res.json({ ok: true });
});

const server = http.createServer(app);
const wss = new WebSocketServer({ noServer: true });

function broadcastWs(payload) {
  const raw = JSON.stringify(payload);
  for (const client of wss.clients) {
    if (client.readyState === 1) {
      client.send(raw);
    }
  }
}

function sendChatStatus(ws) {
  if (ws.readyState !== 1) return;
  ws.send(
    JSON.stringify({
      type: 'chat:status',
      chatLocked: moderationState.chatLocked,
      isBlocked: isUserBlocked(ws.username, moderationState),
    })
  );
}

function broadcastChatStatus() {
  for (const client of wss.clients) {
    sendChatStatus(client);
  }
}

function getOnlineUsers() {
  const names = [];
  for (const client of wss.clients) {
    if (client.readyState === 1 && client.username) {
      names.push(client.username);
    }
  }
  return [...new Set(names)];
}

wss.on('connection', (ws) => {
  ws.username = null;
  ws.on('error', () => {});
  ws.send(JSON.stringify({ type: 'chat:history', messages: chatHistory }));
  ws.send(JSON.stringify({ type: 'presence:update', users: getOnlineUsers() }));
  sendChatStatus(ws);

  ws.on('message', (rawBuf) => {
    let msg;
    try {
      msg = JSON.parse(rawBuf.toString('utf8'));
    } catch {
      return;
    }

    if (msg?.type === 'user:identify') {
      const check = validateUsername(msg.username);
      if (!check.valid) {
        ws.send(JSON.stringify({ type: 'chat:error', error: check.error }));
        return;
      }
      ws.username = check.username;
      sendChatStatus(ws);
      broadcastWs({ type: 'presence:update', users: getOnlineUsers() });
    } else if (msg?.type === 'chat:send') {
      const modCheck = canUserSendChat({ username: ws.username, moderationState });
      if (!modCheck.allowed) {
        ws.send(JSON.stringify({ type: 'chat:error', error: modCheck.error }));
        return;
      }
      const check = validateChatMessage(msg.text);
      if (!check.valid) {
        ws.send(JSON.stringify({ type: 'chat:error', error: check.error }));
        return;
      }
      const entry = {
        id: crypto.randomUUID(),
        username: ws.username,
        text: check.text,
        createdAt: Date.now(),
      };
      chatHistory = [...chatHistory.slice(-149), entry];
      writeJsonSafe(DATA_CHAT_PATH, chatHistory);
      broadcastWs({ type: 'chat:message', message: entry });
    }
  });

  ws.on('close', () => {
    broadcastWs({ type: 'presence:update', users: getOnlineUsers() });
  });
});

server.on('upgrade', (req, socket, head) => {
  const reqUrl = new URL(req.url || '/', `http://${req.headers.host || 'localhost'}`);
  if (reqUrl.pathname === '/ws') {
    wss.handleUpgrade(req, socket, head, (ws) => {
      wss.emit('connection', ws, req);
    });
  }
});

async function startServer() {
  if (IS_PROD) {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  } else {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  }

  server.listen(PORT, '0.0.0.0', () => {
    console.log(`SAS server running on http://0.0.0.0:${PORT}`);
  });
}

startServer();
