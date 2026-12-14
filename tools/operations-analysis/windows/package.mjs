import { createWriteStream } from 'node:fs';
import { mkdir, readFile, readdir, stat, writeFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { pipeline } from 'node:stream/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import JSZip from 'jszip';

if (process.platform !== 'win32' || process.arch !== 'x64') throw new Error('Use Windows x64 Node.js to build this EXE.');
const root = fileURLToPath(new URL('../', import.meta.url));
const build = path.join(root, '.runtime');
await mkdir(build, { recursive: true });
const zip = new JSZip();
zip.file('node/node.exe', await readFile(process.execPath));
zip.file('node/LICENSE', await readFile(path.join(path.dirname(process.execPath), 'LICENSE')));

async function add(relative) {
  if (relative === 'node_modules/echarts') {
    for (const dep of ['dist/echarts.min.js','LICENSE','NOTICE','licenses']) await add(relative+'/'+dep);
    return;
  }
  if (relative === 'node_modules/zrender') {
    await add(relative+'/LICENSE');
    return;
  }
  const absolute = path.join(root, relative);
  if ((await stat(absolute)).isDirectory()) {
    for (const name of await readdir(absolute)) {
      if (name.startsWith('.') || ['test', 'tests', 'examples'].includes(name)) continue;
      await add(path.posix.join(relative, name));
    }
  } else {
    zip.file('app/' + relative, await readFile(absolute));
  }
}

for (const relative of ['package.json', 'server.js', 'src', 'public', 'node_modules']) await add(relative);
const payload = path.join(build, 'payload.zip');
await pipeline(zip.generateNodeStream({ type: 'nodebuffer', compression: 'DEFLATE', compressionOptions: { level: 6 } }), createWriteStream(payload));
const digest = createHash('sha256').update(await readFile(payload)).digest('hex');
await writeFile(
  path.join(build, 'BuildInfo.cs'),
  `internal static class BuildInfo { internal const string Sha256 = "${digest}"; }\n`,
);

