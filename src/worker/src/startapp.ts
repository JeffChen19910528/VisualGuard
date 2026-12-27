import { spawn, spawnSync, type ChildProcess } from 'node:child_process';
import net from 'node:net';
import type { Job } from './types.js';

/** Runs a reviewed package.json script without a shell, and waits for its port. */
export async function startApp(app: NonNullable<Job['startApp']>, timeoutMs: number): Promise<() => void> {
  if (!/^[A-Za-z0-9:_-]{1,64}$/.test(app.script)) throw new Error('啟動腳本名稱不合法');
  const url = new URL(app.url);
  const port = Number(url.port || 80);
  if (await isOpen(url.hostname, port)) throw new Error(`連接埠 ${port} 已被占用，為避免測到其他程式，不啟動專案`);
  const child: ChildProcess = spawn(process.execPath, [app.npmCli, 'run', app.script], { cwd: app.cwd, stdio: 'ignore', shell: false, windowsHide: true, detached: process.platform !== 'win32' });
  const stop = () => {
    if (!child.pid || child.exitCode !== null) return;
    if (process.platform === 'win32') spawnSync('taskkill', ['/pid', String(child.pid), '/T', '/F'], { windowsHide: true });
    // Negative pid: the whole process group, so the server npm started does not survive.
    else { try { process.kill(-child.pid, 'SIGKILL'); } catch { child.kill('SIGKILL'); } }
  };
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (child.exitCode !== null) throw new Error(`啟動指令提早結束（exit ${child.exitCode}）`);
    if (await isOpen(url.hostname, port)) return stop;
    await new Promise(r => setTimeout(r, 300));
  }
  stop();
  throw new Error('等待專案啟動逾時');
}

function isOpen(host: string, port: number): Promise<boolean> {
  return new Promise(done => {
    const socket = net.connect({ host: host.replace(/^\[|\]$/g, ''), port });
    socket.setTimeout(500);
    const end = (value: boolean) => { socket.destroy(); done(value); };
    socket.on('connect', () => end(true)).on('error', () => end(false)).on('timeout', () => end(false));
  });
}
