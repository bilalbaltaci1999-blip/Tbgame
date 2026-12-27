import crypto from 'crypto';
import dotenv from 'dotenv';
import express from 'express';
import http from 'http';
import path from 'path';
import { fileURLToPath } from 'url';
import { WebSocket, WebSocketServer } from 'ws';
import {
  ONLINE_MAX_MSG_BYTES,
  ONLINE_SNAPSHOT_INTERVAL_MS,
  parseClientMessage,
  PROTOCOL_VERSION,
  ServerMessage,
} from '../src/game/online/protocol';
import { OnlineCoreConfig, OnlineGameCore } from './onlineCore';

dotenv.config();

export interface OnlineServerOptions extends OnlineCoreConfig {
  port?: number;
  host?: string;
  wsPath?: string;
  allowedOrigins?: string[];
  heartbeatIntervalMs?: number;
}

export interface RunningOnlineServer {
  app: express.Express;
  httpServer: http.Server;
  wss: WebSocketServer;
  core: OnlineGameCore;
  port: number;
  wsPath: string;
  close: () => Promise<void>;
}

/**
 * Creates and starts the standalone Express + WebSocket authoritative server
 * for Turkish BATTLEGROUNDS online multiplayer rooms.
 * Zero secrets are exposed; CORS and origin checks are configurable via env vars.
 */
export async function startOnlineServer(
  options: OnlineServerOptions = {},
): Promise<RunningOnlineServer> {
  const port = options.port ?? Number(process.env.PORT || 8080);
  const host = options.host ?? process.env.HOST ?? '0.0.0.0';
  const wsPath = options.wsPath ?? '/ws';
  const heartbeatIntervalMs = options.heartbeatIntervalMs ?? 15_000;

  const envOrigins = (process.env.ONLINE_CORS_ORIGINS ?? '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
  const allowedOrigins = options.allowedOrigins ?? envOrigins;

  const isOriginAllowed = (origin: string | undefined): boolean => {
    if (allowedOrigins.length === 0) return true;
    if (!origin) return true; // Allows CLI / native test clients
    return allowedOrigins.includes(origin);
  };

  const app = express();
  app.disable('x-powered-by');

  app.use((req, res, next) => {
    const origin = typeof req.headers.origin === 'string' ? req.headers.origin : undefined;
    if (origin && isOriginAllowed(origin)) {
      res.setHeader('Access-Control-Allow-Origin', origin);
      res.setHeader('Vary', 'Origin');
    }
    res.setHeader('Access-Control-Allow-Methods', 'GET,OPTIONS');
    if (req.method === 'OPTIONS') {
      res.status(204).end();
      return;
    }
    next();
  });

  const sockets = new Map<string, WebSocket & { isAlive?: boolean }>();

  const sendToSocket = (socketId: string, msg: ServerMessage): void => {
    const ws = sockets.get(socketId);
    if (!ws || ws.readyState !== WebSocket.OPEN) return;
    try {
      ws.send(JSON.stringify(msg));
    } catch {
      // Closed sockets are cleaned up by the close handler
    }
  };

  const core = new OnlineGameCore(sendToSocket, {
    maxRooms: options.maxRooms ?? Number(process.env.ONLINE_MAX_ROOMS || 24),
    maxPlayersPerRoom:
      options.maxPlayersPerRoom ?? Number(process.env.ONLINE_MAX_PLAYERS_PER_ROOM || 10),
    reconnectGraceMs:
      options.reconnectGraceMs ?? Number(process.env.ONLINE_RECONNECT_GRACE_MS || 20_000),
    dataFilePath: options.dataFilePath ?? (process.env.ONLINE_DATA_PATH || null),
    roundsToWin: options.roundsToWin,
    maxMessagesPerSecond: options.maxMessagesPerSecond,
    roundDurationSec: options.roundDurationSec,
    roundEndDelaySec: options.roundEndDelaySec,
    now: options.now,
  });

  app.get('/health', (_req, res) => {
    const stats = core.getStats();
    res.json({
      ok: true,
      service: 'turkish-battlegrounds-online',
      protocolVersion: PROTOCOL_VERSION,
      activeRooms: stats.activeRooms,
      activePlayers: stats.activePlayers,
      onlineAccounts: stats.onlineAccounts,
      customRooms: stats.customRooms,
      queuedPlayers: stats.queuedPlayers,
    });
  });

  const httpServer = http.createServer(app);
  const wss = new WebSocketServer({
    server: httpServer,
    path: wsPath,
    maxPayload: ONLINE_MAX_MSG_BYTES,
    verifyClient: (info, done) => {
      const origin = info.origin;
      if (!isOriginAllowed(origin)) {
        done(false, 403, 'Origin not allowed');
        return;
      }
      done(true);
    },
  });

  wss.on('connection', (rawWs) => {
    const ws = rawWs as WebSocket & { isAlive?: boolean };
    const socketId = crypto.randomBytes(8).toString('hex');
    ws.isAlive = true;
    sockets.set(socketId, ws);
    core.registerSocket(socketId);

    ws.on('pong', () => {
      ws.isAlive = true;
    });

    ws.on('message', (data, isBinary) => {
      if (isBinary) {
        sendToSocket(socketId, {
          type: 'error',
          code: 'bad_message',
          message: 'Yalnızca JSON metin mesajları desteklenir.',
        });
        return;
      }
      const text = typeof data === 'string' ? data : data.toString('utf8');
      if (Buffer.byteLength(text, 'utf8') > ONLINE_MAX_MSG_BYTES) {
        sendToSocket(socketId, {
          type: 'error',
          code: 'payload_too_large',
          message: 'Mesaj boyutu sınırı aşıldı.',
        });
        return;
      }
      const parsed = parseClientMessage(text);
      if (!parsed) {
        sendToSocket(socketId, {
          type: 'error',
          code: 'bad_message',
          message: 'Geçersiz mesaj formatı.',
        });
        return;
      }
      core.handleMessage(socketId, parsed);
    });

    ws.on('close', () => {
      sockets.delete(socketId);
      core.handleSocketDisconnect(socketId, false);
    });

    ws.on('error', () => {
      sockets.delete(socketId);
      core.handleSocketDisconnect(socketId, false);
    });
  });

  // Authoritative 20 Hz simulation + snapshot broadcast loop
  let lastTickMs = Date.now();
  const simTimer = setInterval(() => {
    const now = Date.now();
    const dtSec = Math.min(0.25, Math.max(0.01, (now - lastTickMs) / 1000));
    lastTickMs = now;
    core.tick(dtSec);
  }, ONLINE_SNAPSHOT_INTERVAL_MS);

  // Heartbeat loop to terminate dead TCP connections cleanly
  const heartbeatTimer = setInterval(() => {
    for (const [id, ws] of sockets.entries()) {
      if (ws.isAlive === false) {
        sockets.delete(id);
        core.handleSocketDisconnect(id, false);
        try {
          ws.terminate();
        } catch {
          // Ignore close errors
        }
        continue;
      }
      ws.isAlive = false;
      try {
        ws.ping();
      } catch {
        // Handled by close/error
      }
    }
  }, heartbeatIntervalMs);

  await new Promise<void>((resolve, reject) => {
    httpServer.once('error', reject);
    httpServer.listen(port, host, () => {
      httpServer.off('error', reject);
      resolve();
    });
  });

  const addr = httpServer.address();
  const actualPort = typeof addr === 'object' && addr ? addr.port : port;

  const close = async (): Promise<void> => {
    clearInterval(simTimer);
    clearInterval(heartbeatTimer);
    for (const ws of sockets.values()) {
      try {
        ws.close(1001, 'Server shutting down');
      } catch {
        // Ignore close errors
      }
    }
    sockets.clear();
    await new Promise<void>((resolve) => wss.close(() => resolve()));
    await new Promise<void>((resolve) => httpServer.close(() => resolve()));
  };

  return {
    app,
    httpServer,
    wss,
    core,
    port: actualPort,
    wsPath,
    close,
  };
}

// Run standalone when invoked directly via `tsx server/onlineServer.ts`
const currentFile = fileURLToPath(import.meta.url);
if (process.argv[1] && path.resolve(process.argv[1]) === path.resolve(currentFile)) {
  startOnlineServer()
    .then((srv) => {
      console.log(
        `[OnlineServer] Turkish BATTLEGROUNDS sunucusu calisiyor: http://localhost:${srv.port}/health | ws://localhost:${srv.port}${srv.wsPath}`,
      );
      const shutdown = () => {
        void srv.close().finally(() => process.exit(0));
      };
      process.once('SIGINT', shutdown);
      process.once('SIGTERM', shutdown);
    })
    .catch((err) => {
      console.error('[OnlineServer] Baslatilamadi:', err);
      process.exit(1);
    });
}
