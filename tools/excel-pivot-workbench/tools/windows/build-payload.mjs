import fs from 'node:fs/promises';
import { createReadStream, createWriteStream } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createHash } from 'node:crypto';
import { pipeline } from 'node:stream/promises';
import JSZip from 'jszip';
import ExcelJS from 'exceljs';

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
for (const folder of ['src', 'public', 'node_modules']) await collect(folder);
files.push('server.js', 'package.json', 'package-lock.json', '使用说明.txt');
console.log('Preparing bundled Node.js and ' + files.length + ' application files...');
for (let offset = 0; offset < files.length; offset += 32) {
  const buffers = await Promise.all(files.slice(offset, offset + 32).map(async name => ({ name, buffer: await fs.readFile(path.join(root, name)) })));
  for (const { name, buffer } of buffers) zip.file('app/' + name.replaceAll('\\', '/'), buffer);
}
// Demonstration files are synthetic. Business samples in journal are not bundled.
for (const [index, channel] of ['渠道A', '渠道B', '渠道C'].entries()) {
  const wb = new ExcelJS.Workbook(); const sheet = wb.addWorksheet('订单明细');
  sheet.addRow(['内部订单号', '线上订单号', '店铺名称', '商品名称', '颜色及规格', '数量', '状态', '发货仓', '下单时间', '付款日期']);
  sheet.addRows([
    ['DEMO-' + index + '-001', 'DEMO-ONLINE-' + index + '-001', '演示' + channel, '演示商品A', '白色', index + 1, '已发货', '演示仓库', '2026-06-01 23:59:59', '2026-06-02 00:02:00'],
    ['DEMO-' + index + '-002', 'DEMO-ONLINE-' + index + '-002', '演示' + channel, '演示商品A', '黑色', 1, '已付款待审核', '演示仓库', '2026-06-05 23:59:59', '2026-06-06 00:02:00'],
    ['DEMO-' + index + '-003', 'DEMO-ONLINE-' + index + '-003', '演示' + channel, '演示商品B', '标准款', 2, '已发货', '演示仓库', '2026-06-10 23:59:59', '2026-06-11 00:02:00'],
  ]);
  sheet.columns.forEach(c => { c.width = 22; });
  zip.file('examples/演示_' + channel + '.xlsx', await wb.xlsx.writeBuffer());
}
zip.file('PORTABLE-README.txt', 'Excel 透视工作台 v1.5.0\r\n自带 Node.js，Windows 10/11 64 位。无需安装 Node.js 或 npm。\r\n工作台关闭时会停止本机服务。\r\n内置示例是合成演示数据，不含用户业务文件。\r\nNode.js 和依赖的许可文件随运行包保留。\r\n');
const payload = path.join(output, 'payload.zip');
console.log('Compressing runtime payload...');
await pipeline(zip.generateNodeStream({ type: 'nodebuffer', streamFiles: true, compression: 'DEFLATE', compressionOptions: { level: 6 } }), createWriteStream(payload));
const sha = createHash('sha256'); for await (const chunk of createReadStream(payload)) sha.update(chunk);
const digest = sha.digest('hex');
await fs.writeFile(path.join(output, 'BuildInfo.cs'), 'internal static class BuildInfo { internal const string Id = "' + digest.slice(0, 12) + '"; internal const string Sha256 = "' + digest + '"; }\n');
const info = { version: '1.5.0', nodeVersion: process.version, architecture: process.arch, applicationFiles: files.length, payloadBytes: (await fs.stat(payload)).size, sha256: digest, buildId: digest.slice(0, 12) };
await fs.writeFile(path.join(output, 'build-info.json'), JSON.stringify(info, null, 2));
console.log(JSON.stringify(info));
