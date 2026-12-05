'use strict';

const http = require('http');
const express = require('express');
const cors = require('cors');
const { Server } = require('socket.io');

const PORT = Number(process.env.REALTIME_PORT || 8893);
const DRUPAL_URL = (process.env.DRUPAL_URL || 'http://127.0.0.1:8890').replace(/\/+$/, '');
const INTERNAL_SECRET = process.env.REALTIME_INTERNAL_SECRET || 'engage-realtime-secret-v1';

function originAllowed(origin) {
  if (!origin) return true;
  if (
    /^https?:\/\/(localhost|127\.0\.0\.1):(8889|8890)$/i.test(origin) ||
    /^https?:\/\/(10(?:\.\d{1,3}){3}|192\.168(?:\.\d{1,3}){2}|172(?:\.\d{1,3}){3}):(8889|8890)$/i.test(origin)
  ) {
    return true;
  }
  return false;
}

const app = express();
app.use(express.json({ limit: '256kb' }));
app.use(
  cors({
    origin(origin, cb) {
      cb(null, originAllowed(origin));
    },
    credentials: true,
  })
);

const server = http.createServer(app);
const io = new Server(server, {
  cors: {
    origin(origin, cb) {
      cb(null, originAllowed(origin));
    },
    credentials: true,
  },
  path: '/socket.io',
});

async function resolveUsernameFromCookie(cookieHeader) {
  if (!cookieHeader) return null;
  try {
    const res = await fetch(`${DRUPAL_URL}/current_user_proxy.php`, {
      headers: { Cookie: cookieHeader, Accept: 'application/json' },
    });
    if (!res.ok) return null;
    const json = await res.json();
    if (!json?.authenticated && json?.authenticated !== undefined && !json?.uid) {
      // Some proxies omit authenticated but still return name
    }
    const name = json?.username || json?.name || json?.data?.name || null;
    if (!name || name === 'anonymous') return null;
    return String(name);
  } catch (_) {
    return null;
  }
}

io.on('connection', async (socket) => {
  const cookie = socket.handshake.headers.cookie || '';
  let username =
    (socket.handshake.auth && socket.handshake.auth.username) ||
    (await resolveUsernameFromCookie(cookie));

  if (username) {
    username = String(username);
    socket.data.username = username;
    socket.join(`user:${username}`);
    socket.join(`user:${username.toLowerCase()}`);
  }

  socket.on('join', (payload = {}) => {
    const u = payload.username || socket.data.username;
    if (u) {
      socket.data.username = String(u);
      socket.join(`user:${u}`);
      socket.join(`user:${String(u).toLowerCase()}`);
    }
    const threadIds = Array.isArray(payload.threadIds) ? payload.threadIds : [];
    threadIds.forEach((id) => {
      if (id) socket.join(`thread:${id}`);
    });
  });

  socket.on('join_thread', (threadId) => {
    if (threadId) socket.join(`thread:${threadId}`);
  });
});

app.get('/health', (_req, res) => {
  res.json({ ok: true, port: PORT });
});

app.post('/internal/emit', (req, res) => {
  const secret = req.headers['x-realtime-secret'] || req.body?.secret;
  if (secret !== INTERNAL_SECRET) {
    return res.status(401).json({ error: 'unauthorized' });
  }

  const {
    threadId,
    messageId,
    text,
    fromUsername,
    memberUsernames = [],
    created,
  } = req.body || {};

  const payload = {
    threadId: threadId || null,
    messageId: messageId != null ? String(messageId) : null,
    text: text || '',
    fromUsername: fromUsername || '',
    created: created || new Date().toISOString(),
  };

  if (threadId) {
    io.to(`thread:${threadId}`).emit('dm:new', payload);
  }

  const members = Array.isArray(memberUsernames) ? memberUsernames : [];
  members.forEach((name) => {
    if (!name) return;
    const n = String(name);
    io.to(`user:${n}`).emit('dm:new', payload);
    io.to(`user:${n.toLowerCase()}`).emit('dm:new', payload);
  });

  return res.json({ ok: true, deliveredTo: members.length });
});

server.listen(PORT, '0.0.0.0', () => {
  console.log(`[social-media-realtime] listening on :${PORT}`);
});
