import { execFileSync, spawn, type ChildProcess } from 'node:child_process';
import { fileURLToPath } from 'node:url';

// Inherit the operator's sourced ROS workspace, domain, and middleware settings.
for (const packageName of ['rosbridge_server', 'rosapi', 'farol2_interfaces']) {
  try {
    execFileSync('ros2', ['pkg', 'prefix', packageName], { stdio: 'pipe' });
  } catch {
    console.error(`Cannot find ROS package ${packageName}. Source ROS and your Farol2 workspace before running npm run dev:ros.`);
    process.exit(1);
  }
}

const children: ChildProcess[] = [];
let stopping = false;

function signalGroup(child: ChildProcess, signal: NodeJS.Signals): void {
  if (child.pid === undefined) return;
  try {
    // Each child owns a process group, including rosbridge/rosapi descendants.
    process.kill(-child.pid, signal);
  } catch (error) {
    if (!(error instanceof Error && 'code' in error && error.code === 'ESRCH')) {
      console.error(`Could not send ${signal} to process ${child.pid}:`, error);
      process.exitCode = 1;
    }
  }
}

function stop(exitCode: number): void {
  if (stopping) return;
  stopping = true;
  process.exitCode = exitCode;
  for (const child of children) signalGroup(child, 'SIGINT');
  // Give ROS launch time to shut down its nodes, then stop any stuck processes.
  const timeout = setTimeout(() => {
    for (const child of children) signalGroup(child, 'SIGKILL');
  }, 8000);
  timeout.unref();
}

function start(name: string, command: string, args: string[]): void {
  console.log(`Starting ${name}…`);
  const child = spawn(command, args, { stdio: 'inherit', detached: true });
  children.push(child);
  child.once('error', (error) => {
    console.error(`Could not start ${name}:`, error.message);
    stop(1);
  });
  child.once('exit', (code, signal) => {
    if (!stopping) {
      console.error(`${name} stopped (${signal ?? `exit ${code}`}); stopping Polar development services.`);
      stop(code ?? 1);
    }
  });
}

process.once('SIGINT', () => stop(130));
process.once('SIGTERM', () => stop(143));

start('rosbridge + rosapi', 'ros2', ['launch', 'rosbridge_server', 'rosbridge_websocket_launch.xml']);
start('Polar', process.execPath, [
  fileURLToPath(new URL('../node_modules/vite/bin/vite.js', import.meta.url)),
  '--host', '127.0.0.1',
  ...process.argv.slice(2),
]);
