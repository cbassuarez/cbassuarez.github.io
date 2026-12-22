// Exercise the downloaded launcher under a real terminal, while replacing SSH
// and the OS opener with harmless fixtures. No browser, credentials or network.
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const launcher = fileURLToPath(new URL('../public/ssh-portfolio', import.meta.url));
assert.ok(process.platform !== 'darwin' || process.stdin.isTTY, 'On macOS run this terminal integration test with a PTY (exec_command tty:true).');
const root = await fs.mkdtemp(path.join(os.tmpdir(), 'ssh-portfolio-test-'));
const token = 'a'.repeat(64);
const valid = `https://cbassuarez-cli.fly.dev/tenney/#080079df09dd38.${token}`;
const stringLobby = 'https://cbassuarez.com/labs/string/';
const event = (url) => `CBASSUAREZ_OPEN_URL\t${url}\n`;
const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const results = [];

async function readIfPresent(file) {
  try { return await fs.readFile(file, 'utf8'); } catch (error) { if (error.code === 'ENOENT') return ''; throw error; }
}

async function run(name, stderr, options = {}) {
  const dir = path.join(root, name);
  const bin = path.join(dir, 'bin');
  await fs.mkdir(bin, { recursive: true });
  const fixture = path.join(dir, 'stderr');
  const opened = path.join(dir, 'opened');
  const argumentsFile = path.join(dir, 'arguments');
  const statusFile = path.join(dir, 'status');
  await fs.writeFile(fixture, stderr);
  await fs.writeFile(path.join(bin, 'ssh'), `#!/bin/bash
printf '%s\\n' "$@" > "$SSH_ARGUMENTS"
[ -t 0 ] || exit 99
printf '%s\\n' 'fixture: terminal content'
cat "$SSH_FIXTURE" >&2
exit "\${SSH_STATUS:-0}"
`, { mode: 0o755 });
  await fs.writeFile(path.join(bin, 'open'), `#!/bin/bash
printf '%s\\n' "$@" >> "$OPENED_URLS"
exit "\${OPENER_STATUS:-0}"
`, { mode: 0o755 });
  await fs.copyFile(path.join(bin, 'open'), path.join(bin, 'xdg-open'));
  const command = 'cat "$1" | /bin/bash -s -- "$3"; result=$?; printf "%s" "$result" > "$2"; exit "$result"';
  const shellArgs = ['/bin/bash', '-c', command, 'launcher-test', launcher, statusFile, options.mode || 'portfolio'];
  const scriptArgs = process.platform === 'darwin'
    ? ['-q', '/dev/null', ...shellArgs]
    : ['-q', '-c', shellArgs.map((arg) => `'${arg.replaceAll("'", "'\\''")}'`).join(' '), '/dev/null'];
  const child = spawn('script', scriptArgs, {
    env: {
      ...process.env, PATH: `${bin}:${process.env.PATH}`, SSH_FIXTURE: fixture,
      SSH_ARGUMENTS: argumentsFile, OPENED_URLS: opened,
      SSH_STATUS: String(options.status || 0), OPENER_STATUS: String(options.openerStatus || 0),
    },
    stdio: ['inherit', 'pipe', 'pipe'],
  });
  let output = '';
  child.stdout.on('data', (data) => { output += data; });
  child.stderr.on('data', (data) => { output += data; });
  const timeout = setTimeout(() => child.kill('SIGKILL'), 5000);
  await new Promise((resolve, reject) => { child.once('error', reject); child.once('exit', resolve); });
  clearTimeout(timeout);
  // Opener invocation is deliberately asynchronous so a Linux desktop launcher
  // which stays with its browser cannot hold the terminal visit open.
  await pause(50);
  const status = Number(await readIfPresent(statusFile));
  assert.ok(await readIfPresent(statusFile), `${name}: launcher completed (output: ${output})`);
  const urls = (await readIfPresent(opened)).trim().split('\n').filter(Boolean);
  const args = (await readIfPresent(argumentsFile)).trim().split('\n').filter(Boolean);
  results.push({ name, status, opened: urls.length });
  return { status, urls, args, output };
}

try {
  const quiet = await run('connection-does-not-open', 'SSH diagnostic\n');
  assert.deepEqual(quiet.urls, []);
  assert.ok(quiet.output.includes('fixture: terminal content'));
  assert.ok(quiet.output.includes('SSH diagnostic'));
  assert.deepEqual(quiet.args, ['-t', 'portfolio@ssh.cbassuarez.com', 'portfolio', '--browser-opener']);

  const one = await run('explicit-configure', event(valid));
  assert.deepEqual(one.urls, [valid], `Configure sends the entire fragment to the default opener exactly once: ${JSON.stringify(one)}`);
  const duplicate = await run('held-enter', event(valid) + event(valid));
  assert.deepEqual(duplicate.urls, [valid], 'A burst of repeated Configure events must not flood tabs');
  const shared = await run('string-configure', event(stringLobby) + event(stringLobby), { mode: 'string' });
  assert.deepEqual(shared.urls, [stringLobby], 'String Configure opens the actual shared lobby once');
  assert.deepEqual(shared.args, ['-t', 'portfolio@ssh.cbassuarez.com', 'string', '--browser-opener']);

  const marker = path.join(root, 'must-not-exist');
  const invalid = [
    `https://cbassuarez-cli.fly.dev.evil.example/tenney/#080079df09dd38.${token}`,
    `https://evil.example/tenney/#080079df09dd38.${token}`,
    `http://cbassuarez-cli.fly.dev/tenney/#080079df09dd38.${token}`,
    `${valid}; touch ${marker}`,
    `${valid}$(touch ${marker})`,
    `${valid}\r`,
    `${valid}?redirect=evil`,
    `${valid}${'b'.repeat(300)}`,
    `https://cbassuarez-cli.fly.dev/tenney/#080079df09dd38.\n${token}`,
    'file:///etc/passwd',
    'https://cbassuarez.com.evil.example/labs/string/',
    'http://cbassuarez.com/labs/string/',
    `${stringLobby}?redirect=evil`,
    `${stringLobby}#token`,
    `${stringLobby}../tenney/`,
  ];
  const rejected = await run('invalid-browser-requests', invalid.map(event).join(''));
  assert.deepEqual(rejected.urls, []);
  assert.ok(rejected.output.includes('refused an invalid browser request'));
  const markerExists = await fs.stat(marker).then(() => true, (error) => {
    if (error.code === 'ENOENT') return false;
    throw error;
  });
  assert.equal(markerExists, false, 'No event text is executed by a shell');

  const failure = await run('ssh-status-preserved', event(valid) + 'connection ended\n', { status: 17 });
  assert.equal(failure.status, 17);
  assert.deepEqual(failure.urls, [valid]);
  assert.ok(failure.output.includes('connection ended'));

  const direct = await run('direct-tenney-mode', '', { mode: 'tenney' });
  assert.deepEqual(direct.args, ['-t', 'portfolio@ssh.cbassuarez.com', 'tenney', '--browser-opener']);
  const continuo = await run('direct-continuonet-mode', '', { mode: 'continuonet' });
  assert.deepEqual(continuo.args, ['-t', 'portfolio@ssh.cbassuarez.com', 'continuonet', '--browser-opener']);
  assert.deepEqual(direct.urls, []);

  const cannotOpen = await run('opener-failure', event(valid), { status: 23, openerStatus: 1 });
  assert.equal(cannotOpen.status, 23, 'An opener failure must not mask SSH exit status');
  assert.deepEqual(cannotOpen.urls, [valid]);
  assert.ok(cannotOpen.output.includes('browser could not be opened'));
  console.log(JSON.stringify({ ok: true, tests: results, realBrowserLaunched: false }, null, 2));
} finally {
  await fs.rm(root, { recursive: true, force: true });
}
