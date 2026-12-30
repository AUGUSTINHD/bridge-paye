import http from 'node:http';
import https from 'node:https';
import tls from 'node:tls';

export interface PaymentHttpOptions {
  method?: string;
  headers?: Record<string, string>;
  body?: string;
  timeoutMs?: number;
}

export interface PaymentHttpResponse {
  ok: boolean;
  status: number;
  rawText: string;
}

const IP_LITERAL_REGEX = /^[0-9a-fA-F:.]{3,45}$/;

export function validateProxyUrl(raw: string): { valid: boolean; parsed?: URL } {
  const cleaned = (raw || '').trim().replace(/^["']+|["']+$/g, '').trim();
  if (!cleaned) return { valid: false };
  let parsed: URL;
  try {
    parsed = new URL(cleaned);
  } catch {
    return { valid: false };
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    return { valid: false };
  }
  const host = parsed.hostname.toLowerCase();
  if (
    !host ||
    host === 'localhost' ||
    host === '127.0.0.1' ||
    host === '::1' ||
    host === '0.0.0.0' ||
    host.startsWith('10.') ||
    host.startsWith('192.168.') ||
    host.startsWith('169.254.') ||
    /^172\.(1[6-9]|2\d|3[0-1])\./.test(host) ||
    host.endsWith('.internal')
  ) {
    return { valid: false };
  }
  return { valid: true, parsed };
}

function requestViaHttpConnectProxy(
  targetUrl: URL,
  proxyUrl: URL,
  options: PaymentHttpOptions,
): Promise<PaymentHttpResponse> {
  const timeoutMs = options.timeoutMs ?? 15_000;
  const targetPort = Number(targetUrl.port || (targetUrl.protocol === 'https:' ? 443 : 80));
  const proxyPort = Number(proxyUrl.port || (proxyUrl.protocol === 'https:' ? 443 : 80));
  const method = (options.method || 'GET').toUpperCase();

  const proxyHeaders: Record<string, string> = {
    Host: `${targetUrl.hostname}:${targetPort}`,
  };
  if (proxyUrl.username || proxyUrl.password) {
    const creds = `${decodeURIComponent(proxyUrl.username)}:${decodeURIComponent(proxyUrl.password)}`;
    proxyHeaders['Proxy-Authorization'] = `Basic ${Buffer.from(creds, 'utf8').toString('base64')}`;
  }

  return new Promise<PaymentHttpResponse>((resolve, reject) => {
    let settled = false;
    let activeSocket: import('node:net').Socket | null = null;

    const finishError = (err: Error) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      try {
        activeSocket?.destroy();
      } catch {
        // Ignore socket cleanup errors
      }
      reject(err);
    };

    const finishOk = (result: PaymentHttpResponse) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolve(result);
    };

    const timer = setTimeout(() => {
      const timeoutErr = new Error('Request timed out');
      timeoutErr.name = 'TimeoutError';
      finishError(timeoutErr);
    }, timeoutMs);

    const connectTransport = proxyUrl.protocol === 'https:' ? https : http;
    const connectReq = connectTransport.request({
      host: proxyUrl.hostname,
      port: proxyPort,
      method: 'CONNECT',
      path: `${targetUrl.hostname}:${targetPort}`,
      headers: proxyHeaders,
      ...(proxyUrl.protocol === 'https:' ? { servername: proxyUrl.hostname, rejectUnauthorized: true } : {}),
    });

    connectReq.on('error', (err) => {
      finishError(err instanceof Error ? err : new Error('Proxy connection error'));
    });

    connectReq.on('connect', (connectRes, socket) => {
      activeSocket = socket;
      if (connectRes.statusCode !== 200) {
        finishError(new Error(`Proxy tunnel rejected (${connectRes.statusCode || 0})`));
        return;
      }

      const headers: Record<string, string> = {
        ...(options.headers || {}),
      };
      if (options.body && !headers['Content-Length'] && !headers['content-length']) {
        headers['Content-Length'] = String(Buffer.byteLength(options.body, 'utf8'));
      }

      const isHttpsTarget = targetUrl.protocol === 'https:';
      const innerSocket = isHttpsTarget
        ? tls.connect({
            socket,
            servername: targetUrl.hostname,
            rejectUnauthorized: true,
          })
        : socket;
      activeSocket = innerSocket;

      innerSocket.on('error', (err) => {
        finishError(err instanceof Error ? err : new Error('TLS tunnel error'));
      });

      const innerTransport = isHttpsTarget ? https : http;
      const req = innerTransport.request(
        {
          host: targetUrl.hostname,
          port: targetPort,
          path: `${targetUrl.pathname}${targetUrl.search}`,
          method,
          headers,
          agent: false,
          createConnection: () => innerSocket,
        },
        (res) => {
          const chunks: Buffer[] = [];
          res.on('data', (chunk: Buffer | string) => {
            chunks.push(typeof chunk === 'string' ? Buffer.from(chunk, 'utf8') : chunk);
          });
          res.on('end', () => {
            const status = res.statusCode || 0;
            const rawText = Buffer.concat(chunks).toString('utf8');
            finishOk({
              ok: status >= 200 && status < 300,
              status,
              rawText,
            });
          });
          res.on('error', (err) => {
            finishError(err instanceof Error ? err : new Error('Proxy response error'));
          });
        },
      );

      req.on('error', (err) => {
        finishError(err instanceof Error ? err : new Error('Proxied request error'));
      });

      if (options.body) {
        req.write(options.body);
      }
      req.end();
    });

    connectReq.end();
  });
}

export async function paymentHttpRequest(
  url: string,
  options: PaymentHttpOptions,
  rawProxyUrl?: string,
): Promise<PaymentHttpResponse> {
  const timeoutMs = options.timeoutMs ?? 15_000;
  const proxyCheck = rawProxyUrl ? validateProxyUrl(rawProxyUrl) : { valid: false };

  if (proxyCheck.valid && proxyCheck.parsed) {
    const targetUrl = new URL(url);
    return requestViaHttpConnectProxy(targetUrl, proxyCheck.parsed, {
      ...options,
      timeoutMs,
    });
  }

  const response = await fetch(url, {
    method: options.method || 'GET',
    headers: options.headers,
    body: options.body,
    signal: AbortSignal.timeout(timeoutMs),
  });
  const rawText = await response.text();
  return {
    ok: response.ok,
    status: response.status,
    rawText,
  };
}

export async function detectOutboundIp(
  rawProxyUrl?: string,
): Promise<{ ip: string | null; viaProxy: boolean; error?: string }> {
  const proxyCheck = rawProxyUrl ? validateProxyUrl(rawProxyUrl) : { valid: false };
  const viaProxy = Boolean(proxyCheck.valid && proxyCheck.parsed);

  try {
    const res = await paymentHttpRequest(
      'https://api.ipify.org?format=json',
      {
        method: 'GET',
        headers: { Accept: 'application/json' },
        timeoutMs: 8_000,
      },
      viaProxy ? rawProxyUrl : undefined,
    );
    if (!res.ok) {
      return {
        ip: null,
        viaProxy,
        error: 'Service de détection IP momentanément indisponible.',
      };
    }
    const parsed = JSON.parse(res.rawText) as { ip?: unknown };
    const candidate = typeof parsed.ip === 'string' ? parsed.ip.trim() : '';
    if (!candidate || !IP_LITERAL_REGEX.test(candidate)) {
      return {
        ip: null,
        viaProxy,
        error: 'Format d’adresse IP invalide retourné.',
      };
    }
    return { ip: candidate, viaProxy };
  } catch {
    return {
      ip: null,
      viaProxy,
      error: viaProxy
        ? 'Impossible de joindre le proxy IP fixe configuré. Vérifiez BRIDGE_PAY_PROXY_URL.'
        : 'Impossible de détecter l’adresse IP sortante pour le moment.',
    };
  }
}
