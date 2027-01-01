import { syncProjectEnvIfChanged } from './server/config/loadEnv.ts';
import dns from 'node:dns';
import express, { type Request, type Response, type NextFunction } from 'express';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createServer as createViteServer } from 'vite';
import {
  apiRouter,
  webhookRouter,
  startPaymentLinkAutoSettlementWorker,
  type RawBodyRequest,
} from './server/routes/api.ts';
import { verifyFirebaseAdminConnection } from './server/config/firebaseAdmin.ts';
import { telegramBotService } from './server/services/telegram/TelegramBotService.ts';
import { telegramDirectoryStore } from './server/services/telegram/TelegramDirectoryStore.ts';

dns.setDefaultResultOrder('ipv4first');

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

function normalizeHostHeader(rawHost: string | undefined): string {
  if (!rawHost) return '';
  const first = rawHost.split(',')[0]?.trim().toLowerCase() || '';
  return first.replace(/:(443|80)$/, '');
}

function buildAllowedOrigins(isProd: boolean): Set<string> {
  syncProjectEnvIfChanged();
  const origins = new Set<string>([
    'https://bridge-paye.com',
    'https://www.bridge-paye.com',
  ]);
  if (!isProd) {
    origins.add('http://localhost:3000');
    origins.add('http://127.0.0.1:3000');
  }
  const appUrl = (process.env.APP_URL || '').trim().replace(/\/+$/, '');
  if (appUrl) {
    try {
      origins.add(new URL(appUrl).origin.toLowerCase());
    } catch {
      // Ignore malformed APP_URL
    }
  }
  const extra = (process.env.CORS_ALLOWED_ORIGINS || '').split(',');
  for (const item of extra) {
    const cleaned = item.trim().replace(/\/+$/, '');
    if (!cleaned) continue;
    try {
      origins.add(new URL(cleaned).origin.toLowerCase());
    } catch {
      // Ignore malformed origin
    }
  }
  return origins;
}

function isOriginAllowed(origin: string, reqHost: string | undefined, allowedOrigins: Set<string>): boolean {
  let parsed: URL;
  try {
    parsed = new URL(origin);
  } catch {
    return false;
  }
  const normalizedOrigin = parsed.origin.toLowerCase();
  if (allowedOrigins.has(normalizedOrigin)) return true;

  const cleanReqHost = normalizeHostHeader(reqHost);
  if (!cleanReqHost) return false;
  const parsedHost = parsed.host.toLowerCase().replace(/:(443|80)$/, '');
  return parsedHost === cleanReqHost;
}

async function startServer() {
  const app = express();
  const PORT = Number(process.env.PORT || 3000);
  const isProd = process.env.NODE_ENV === 'production';

  app.disable('x-powered-by');
  app.set('trust proxy', 1);

  // Enforce HTTPS redirect behind reverse proxy in production and attach security headers
  app.use((req: Request, res: Response, next: NextFunction) => {
    const forwardedProto = String(req.headers['x-forwarded-proto'] || '').toLowerCase();
    const isLocal = req.hostname === 'localhost' || req.hostname === '127.0.0.1';

    if (isProd && forwardedProto === 'http' && !isLocal && req.path !== '/api/health') {
      res.redirect(301, `https://${req.headers.host}${req.originalUrl}`);
      return;
    }

    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
    res.setHeader('X-Permitted-Cross-Domain-Policies', 'none');
    res.setHeader('Cross-Origin-Opener-Policy', 'same-origin-allow-popups');
    res.setHeader(
      'Content-Security-Policy',
      [
        "default-src 'self'",
        "script-src 'self' 'unsafe-inline' 'unsafe-eval' https://apis.google.com https://www.gstatic.com",
        "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
        "font-src 'self' data: https://fonts.gstatic.com",
        "img-src 'self' data: blob: https:",
        "connect-src 'self' https://*.googleapis.com https://*.firebaseio.com https://*.firebaseapp.com https://identitytoolkit.googleapis.com https://securetoken.googleapis.com https://api.qrserver.com wss://*.firebaseio.com",
        "frame-src 'self' https://*.firebaseapp.com https://accounts.google.com",
        "object-src 'none'",
        "base-uri 'self'",
      ].join('; '),
    );
    if (isProd && (req.secure || forwardedProto === 'https')) {
      res.setHeader('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
    }
    next();
  });

  // Strict CORS allowlist for /api routes (webhooks stay server-to-server)
  app.use('/api', (req: Request, res: Response, next: NextFunction) => {
    const origin = req.headers.origin;
    if (typeof origin === 'string' && origin.trim()) {
      const cleanOrigin = origin.trim();
      const reqHost = String(req.headers['x-forwarded-host'] || req.headers.host || '');
      const allowedOrigins = buildAllowedOrigins(isProd);
      if (isOriginAllowed(cleanOrigin, reqHost, allowedOrigins)) {
        res.setHeader('Access-Control-Allow-Origin', cleanOrigin);
        res.setHeader('Vary', 'Origin');
        res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PUT, PATCH, DELETE, OPTIONS');
        res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization, X-Requested-With, Idempotency-Key');
        res.setHeader('Access-Control-Allow-Credentials', 'true');
        res.setHeader('Access-Control-Max-Age', '600');
      } else {
        console.warn(
          '[BRIDGE CORS] Blocked origin on /api:',
          JSON.stringify({
            method: req.method,
            path: req.path,
            origin: cleanOrigin,
            reqHost: normalizeHostHeader(reqHost),
          }),
        );
        if (req.method === 'OPTIONS') {
          res.status(403).json({ error: 'Origine non autorisée.' });
          return;
        }
      }
    }
    if (req.method === 'OPTIONS') {
      res.status(204).end();
      return;
    }
    next();
  });

  app.use(
    express.json({
      limit: '1mb',
      verify: (req, _res, buf) => {
        (req as RawBodyRequest).rawBody = buf.toString('utf8');
      },
    }),
  );

  app.use(
    express.urlencoded({
      extended: true,
      limit: '1mb',
      verify: (req, _res, buf) => {
        if (!(req as RawBodyRequest).rawBody) {
          (req as RawBodyRequest).rawBody = buf.toString('utf8');
        }
      },
    }),
  );

  app.use('/api', apiRouter);
  app.use('/webhooks', webhookRouter);

  if (!isProd) {
    const vite = await createViteServer({
      server: { middlewareMode: true, hmr: false, ws: false },
      appType: 'spa',
    });

    // HMR is disabled in the preview container; prevent /@vite/client from opening a failing WebSocket to port 24678
    app.get('/@vite/client', async (_req, res, next) => {
      try {
        const result = await vite.transformRequest('/@vite/client');
        if (!result?.code) {
          next();
          return;
        }
        const safeCode = result.code.replace(
          'transport.connect(createHMRHandler(handleMessage));',
          '/* HMR WebSocket disabled */',
        );
        res.setHeader('Content-Type', 'application/javascript; charset=utf-8');
        res.setHeader('Cache-Control', 'no-cache');
        res.send(safeCode);
      } catch (err) {
        next(err);
      }
    });

    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    const noCacheFiles = new Set(['/index.html', '/sw.js', '/registerSW.js', '/manifest.webmanifest']);
    app.use((req: Request, res: Response, next: NextFunction) => {
      if (noCacheFiles.has(req.path) || req.path === '/' || req.path.startsWith('/pay/')) {
        res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate');
        res.setHeader('Pragma', 'no-cache');
        res.setHeader('Expires', '0');
      }
      next();
    });
    app.use(
      express.static(distDir, {
        index: false,
        setHeaders: (res, filePath) => {
          const base = path.basename(filePath);
          if (
            base === 'index.html' ||
            base === 'sw.js' ||
            base === 'registerSW.js' ||
            base === 'manifest.webmanifest'
          ) {
            res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate');
            res.setHeader('Pragma', 'no-cache');
            res.setHeader('Expires', '0');
          } else if (filePath.includes(`${path.sep}assets${path.sep}`)) {
            res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
          }
        },
      }),
    );
    app.use((req: Request, res: Response, next: NextFunction) => {
      if (
        (req.method !== 'GET' && req.method !== 'HEAD') ||
        req.path === '/api' ||
        req.path.startsWith('/api/') ||
        req.path === '/webhooks' ||
        req.path.startsWith('/webhooks/') ||
        req.path.startsWith('/assets/')
      ) {
        next();
        return;
      }
      res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate');
      res.setHeader('Pragma', 'no-cache');
      res.setHeader('Expires', '0');
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  // Centralized error handler — never expose internal stack traces in responses
  app.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
    if (err instanceof SyntaxError && 'status' in err && (err as { status?: number }).status === 400) {
      res.status(400).json({ error: 'Corps de requête JSON invalide.' });
      return;
    }
    console.error('Unhandled server error:', err);
    res.status(500).json({ error: 'Erreur interne du serveur. Veuillez réessayer.' });
  });

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`BRIDGE server listening on http://0.0.0.0:${PORT} (${isProd ? 'production' : 'development'})`);
    // Hydrate durable Telegram links from Firestore on boot (never resets existing links)
    setTimeout(() => {
      void verifyFirebaseAdminConnection()
        .then((probe) => {
          if (probe.ok) {
            void telegramDirectoryStore.hydrateLinksFromDb().catch(() => {});
          }
        })
        .catch(() => {});
      void telegramBotService.ensureCallbackQueriesEnabled().catch(() => {});
      startPaymentLinkAutoSettlementWorker();
    }, 2000).unref();
  });
}

startServer().catch((err) => {
  console.error('Failed to start BRIDGE server:', err);
  process.exit(1);
});
