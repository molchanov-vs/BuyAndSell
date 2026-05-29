import { execFileSync } from 'node:child_process';
import path from 'node:path';

const port = Number(process.argv[2] || process.env.PORT || 3000);

function run(command, args) {
  try {
    return execFileSync(command, args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
  } catch {
    return '';
  }
}

function commandForPid(pid) {
  const command = run('ps', ['-p', pid, '-o', 'comm=']);
  return path.basename(command);
}

function listenerPids() {
  const output = run('lsof', ['-nP', `-tiTCP:${port}`, '-sTCP:LISTEN']);
  return output ? [...new Set(output.split(/\s+/).filter(Boolean))] : [];
}

if (!Number.isInteger(port) || port < 1 || port > 65535) {
  console.error(`Некорректный порт: ${process.argv[2] || process.env.PORT}`);
  process.exit(1);
}

const pids = listenerPids();
const nodePids = pids.filter((pid) => commandForPid(pid) === 'node');
const otherPids = pids.filter((pid) => !nodePids.includes(pid));

for (const pid of nodePids) {
  try {
    process.kill(Number(pid), 'SIGTERM');
    console.log(`Остановлен старый Node-процесс на порте ${port}: PID ${pid}`);
  } catch (error) {
    console.warn(`Не удалось остановить PID ${pid} на порте ${port}: ${error.message}`);
  }
}

if (nodePids.length) {
  const deadline = Date.now() + 3000;
  while (Date.now() < deadline) {
    const remainingNodePids = listenerPids().filter((pid) => commandForPid(pid) === 'node');
    if (!remainingNodePids.length) break;
    Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 100);
  }
}

if (otherPids.length) {
  console.warn(`Порт ${port} также занят не-Node процессом: PID ${otherPids.join(', ')}. Его нужно остановить вручную, если localhost или запуск мешают работе.`);
}
