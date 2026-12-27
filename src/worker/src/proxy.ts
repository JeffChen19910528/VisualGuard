import http from 'node:http';
import net from 'node:net';
import { resolveAllowed, originOf } from './netpolicy.js';
import type { NetPolicy } from './types.js';

export interface GuardProxy { url: string; blocked: Map<string, string>; close(): Promise<void> }

/** Every browser connection goes through here; anything outside the policy is refused. */
export async function startProxy(policy: NetPolicy): Promise<GuardProxy> {
  const blocked = new Map<string, string>();
  const sockets = new Set<net.Socket>();
  const note = (key: string, error: unknown) => { if (blocked.size < 200) blocked.set(key, error instanceof Error ? error.message : String(error)); };

  const server = http.createServer(async (req, res) => {
    try {
      const url = new URL(req.url ?? '');
      if (url.protocol !== 'http:') throw new Error('unsupported proxy request');
      originOf(url.href);
      const port = Number(url.port || 80);
      const address = await resolveAllowed(url.hostname, port, policy);
      const headers: Record<string, unknown> = { ...req.headers, host: url.host };
      delete headers['proxy-connection'];
      const upstream = http.request({ host: address, port, method: req.method, path: url.pathname + url.search, headers: headers as http.OutgoingHttpHeaders }, r => {
        res.writeHead(r.statusCode ?? 502, r.headers);
        r.pipe(res);
      });
      upstream.on('error', () => { if (!res.headersSent) res.writeHead(502); res.end(); });
      req.pipe(upstream);
    } catch (error) {
      note(safeKey(req.url), error);
      res.writeHead(403, { 'content-type': 'text/plain; charset=utf-8', 'x-visualguard-blocked': '1' });
      res.end('Blocked by VisualGuard network policy');
    }
  });

  server.on('connect', async (req, client: net.Socket, head) => {
    client.on('error', () => client.destroy());
    try {
      const target = new URL(`http://${req.url}`);
      const port = Number(target.port || 80);
      const address = await resolveAllowed(target.hostname, port, policy);
      const upstream = net.connect(port, address, () => {
        client.write('HTTP/1.1 200 Connection Established\r\n\r\n');
        if (head.length) upstream.write(head);
        upstream.pipe(client);
        client.pipe(upstream);
      });
      sockets.add(upstream);
      upstream.on('error', () => client.destroy());
      upstream.on('close', () => sockets.delete(upstream));
    } catch (error) {
      note(req.url ?? '?', error);
      client.end('HTTP/1.1 403 Forbidden\r\nContent-Length: 0\r\nConnection: close\r\n\r\n');
    }
  });
  server.on('connection', s => { sockets.add(s); s.on('close', () => sockets.delete(s)); });

  await new Promise<void>(done => server.listen(0, '127.0.0.1', done));
  const { port } = server.address() as net.AddressInfo;
  return {
    url: `http://127.0.0.1:${port}`,
    blocked,
    close: () => new Promise<void>(done => { sockets.forEach(s => s.destroy()); server.close(() => done()); }),
  };
}

/** Block log keys never carry query strings, which may hold secrets. */
function safeKey(raw: string | undefined): string {
  try { const u = new URL(raw ?? ''); return u.origin + u.pathname; } catch { return '?'; }
}
