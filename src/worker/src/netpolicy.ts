import ipaddr from 'ipaddr.js';
import { lookup } from 'node:dns/promises';
import type { NetPolicy } from './types.js';

export class PolicyError extends Error {}
const METADATA = new Set(['169.254.169.254', '100.100.100.200', 'fd00:ec2::254']);

export function classifyIp(address: string): 'public' | 'loopback' | 'private' | 'forbidden' {
  let ip = ipaddr.parse(address.replace(/^\[|\]$/g, ''));
  if (ip.kind() === 'ipv6' && (ip as ipaddr.IPv6).isIPv4MappedAddress()) ip = (ip as ipaddr.IPv6).toIPv4Address();
  if (METADATA.has(ip.toString())) return 'forbidden';
  const range = ip.range();
  if (range === 'unicast') return 'public';
  if (range === 'loopback') return 'loopback';
  if (range === 'private' || range === 'uniqueLocal') return 'private';
  return 'forbidden';
}

export function originOf(url: string): string {
  const u = new URL(url);
  if (!['http:', 'https:', 'ws:', 'wss:'].includes(u.protocol)) throw new PolicyError(`不支援的 URL 協定：${u.protocol}`);
  const port = u.port || (u.protocol === 'https:' || u.protocol === 'wss:' ? '443' : '80');
  return `${u.hostname.toLowerCase()}:${port}`;
}

export type Resolver = (host: string) => Promise<string[]>;
const systemResolver: Resolver = async host => (await lookup(host, { all: true, verbatim: true })).map(a => a.address);

/** Resolves once and returns the address to connect to, so a rebinding DNS answer cannot be used afterwards. */
export async function resolveAllowed(host: string, port: number, policy: NetPolicy, resolve: Resolver = systemResolver): Promise<string> {
  const bare = host.replace(/^\[|\]$/g, '').toLowerCase();
  const key = `${bare.includes(':') ? `[${bare}]` : bare}:${port}`;
  if (!policy.allowedOrigins.includes(key)) throw new PolicyError(`目標不在允許清單：${key}`);
  const addresses = ipaddr.isValid(bare) ? [bare] : await resolve(bare);
  if (!addresses.length) throw new PolicyError(`無法解析主機：${bare}`);
  for (const address of addresses) {
    const kind = classifyIp(address);
    if (kind === 'forbidden' || (kind === 'loopback' && !policy.allowLoopback && !policy.loopbackOrigins?.includes(key)) || (kind === 'private' && !policy.allowPrivate))
      throw new PolicyError(`封鎖的位址（${kind}）：${bare} → ${address}`);
  }
  return addresses[0];
}
