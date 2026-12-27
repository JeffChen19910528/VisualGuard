// Linux/macOS counterpart of netwatch.ps1: samples TCP connections of a process tree and records every non-loopback peer.
import { execFileSync } from 'node:child_process';
import { writeFileSync } from 'node:fs';

const [root, out] = [Number(process.argv[2]), process.argv[3]];
const run = (command, args) => {
  try { return execFileSync(command, args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }); }
  catch (error) { return String(error.stdout ?? ''); } // lsof exits 1 when nothing matches
};
const seen = new Set(), names = new Set();
let samples = 0, most = 0;
while (true) {
  try { process.kill(root, 0); } catch { break; }
  const rows = run('ps', ['-A', '-o', 'pid=,ppid=,comm=']).split('\n').map(line => line.trim().match(/^(\d+)\s+(\d+)\s+(.*)$/)).filter(Boolean)
    .map(m => ({ pid: Number(m[1]), ppid: Number(m[2]), name: m[3] }));
  const ids = new Set([root]);
  for (let added = true; added;) { added = false; for (const p of rows) if (ids.has(p.ppid) && !ids.has(p.pid)) { ids.add(p.pid); added = true; } }
  most = Math.max(most, ids.size);
  for (const p of rows) if (ids.has(p.pid)) names.add(p.name.split('/').pop());
  // -a: both filters must hold. Field output: "p<pid>" then one "n<local>-><remote>" per connection.
  const list = run('lsof', ['-a', '-nP', '-iTCP', '-p', [...ids].join(','), '-Fpn']);
  for (const line of list.split('\n')) {
    const remote = line.startsWith('n') ? line.split('->')[1] : undefined;
    if (remote && !/^(127\.|\[::1\]|\[::ffff:127\.)/.test(remote)) seen.add(remote);
  }
  writeFileSync(out, JSON.stringify({ samples: ++samples, maxProcesses: most, processes: [...names], external: [...seen] }));
  await new Promise(resolve => setTimeout(resolve, 300));
}
