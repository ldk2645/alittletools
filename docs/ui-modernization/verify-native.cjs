// node docs/ui-modernization/verify-native.cjs <standalone Windows EXE> [--default-data | --data-dir <isolated directory>]
const { spawn } = require('node:child_process');
const { mkdtemp, readFile, mkdir } = require('node:fs/promises');
const { tmpdir } = require('node:os');
const path = require('node:path');
const assert = require('node:assert/strict');

async function main() {
  const [exe, ...args] = process.argv.slice(2);
  if (!exe) throw new Error('Supply a Pivot, Order Review or Taobao Windows EXE.');
  const root = process.env.JOURNAL_QA_DIR || tmpdir();
  await mkdir(root, {recursive: true});
  const dir = await mkdtemp(path.join(root, 'journal-window-'));
  const data = args.length === 2 && args[0] === '--data-dir' ? path.resolve(args[1]) : path.join(dir, 'data');
  const launchArgs = args.includes('--default-data') ? [] : ['--data-dir', data];
  if (launchArgs.length) await mkdir(data, {recursive: true});
  const result = path.join(dir, 'stages.txt');
  const child = spawn(path.resolve(exe), [...launchArgs, '--native-result', result], {windowsHide: true, stdio: 'ignore'});
  const code = await new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      const stop = spawn('taskkill.exe', ['/PID', String(child.pid), '/T', '/F'], {windowsHide: true, stdio: 'ignore'});
      stop.on('error', () => child.kill());
      reject(new Error('Native window timed out. Diagnostic directory: ' + dir));
    }, 90000);
    child.once('error', err => { clearTimeout(timer); reject(err); });
    child.once('exit', value => { clearTimeout(timer); resolve(value); });
  });
  const stages = (await readFile(result, 'utf8')).trim().split(/\r?\n/);
  assert.equal(code, 0);
  assert(stages.includes('visible-forms 1'), stages.join(', '));
  assert(stages.includes('webview-initialized') && stages.includes('PASS business DOM "complete"'), stages.join(', '));
  console.log('PASS', path.basename(exe), 'WebView2 DOM loaded, maximize/restore requested and launcher exited.');
}
main().catch(err => { console.error(err.message); process.exitCode = 1; });
