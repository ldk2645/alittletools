import fs from 'node:fs/promises';
import { createReadStream, createWriteStream } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createHash } from 'node:crypto';
import { pipeline } from 'node:stream/promises';
import JSZip from 'jszip';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const output = path.join(root, '.runtime/exe-build');
await fs.mkdir(output, { recursive: true });
const zip = new JSZip();
zip.file('node.exe', await fs.readFile(process.execPath));
zip.file('NODE-LICENSE.txt', await fs.readFile(path.join(path.dirname(process.execPath), 'LICENSE')));
const files = [];
async function collect(folder) {
  for (const entry of await fs.readdir(path.join(root, folder), { withFileTypes: true })) {
    const relative = path.join(folder, entry.name);
    if (entry.isSymbolicLink()) throw new Error('Do not package linked paths: ' + relative);
    if (entry.isDirectory()) await collect(relative);
    else if (entry.isFile()) files.push(relative);
  }
}
for (const folder of ['src', 'public', 'config', 'samples', 'node_modules']) await collect(folder);
files.push('server.js', 'package.json', 'package-lock.json', 'README.md');
console.log('Preparing bundled Node.js and ' + files.length + ' application files...');
for (let offset = 0; offset < files.length; offset += 32) {
  const buffers = await Promise.all(files.slice(offset, offset + 32).map(async name => ({ name, buffer: await fs.readFile(path.join(root, name)) })));
  for (const { name, buffer } of buffers) zip.file('app/' + name.replaceAll('\\', '/'), buffer);
}
const payload = path.join(output, 'payload.zip');
console.log('Compressing runtime payload...');
await pipeline(zip.generateNodeStream({ type: 'nodebuffer', streamFiles: true, compression: 'DEFLATE', compressionOptions: { level: 6 } }), createWriteStream(payload));
const sha = createHash('sha256'); for await (const chunk of createReadStream(payload)) sha.update(chunk);
const digest = sha.digest('hex');
await fs.writeFile(path.join(output, 'BuildInfo.cs'), 'internal static class BuildInfo { internal const string Id = "' + digest.slice(0, 12) + '"; internal const string Sha256 = "' + digest + '"; }\n');
const info = { version: '0.1.2', nodeVersion: process.version, architecture: process.arch, applicationFiles: files.length, payloadBytes: (await fs.stat(payload)).size, sha256: digest, buildId: digest.slice(0, 12) };
await fs.writeFile(path.join(output, 'build-info.json'), JSON.stringify(info, null, 2));
console.log(JSON.stringify(info));
