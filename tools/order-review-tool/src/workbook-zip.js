import JSZip from 'jszip';
export function fail(message, status = 400) { return Object.assign(new Error(message), { status }); }

export async function normalizeCdata(buffer) {
  // Certain ERP exports put inline string text inside CDATA. Normalize it in
  // memory because ExcelJS's string parser does not retain those text events.
  const zip = await JSZip.loadAsync(buffer); let changed = false;
  for (const name of Object.keys(zip.files).filter(n => /^xl\/(worksheets\/[^/]+|sharedStrings)\.xml$/.test(n))) {
    const xml = await zip.file(name).async('string');
    if (!xml.includes('<![CDATA[')) continue;
    const normalized = xml.replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, (_, text) => text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;'));
    zip.file(name, normalized); changed = true;
  }
  return changed ? zip.generateAsync({ type: 'nodebuffer' }) : buffer;
}

export function checkZip(buffer) {
  // Check declared expanded size before passing an untrusted workbook to ExcelJS.
  let end = -1;
  for (let i = buffer.length - 22; i >= Math.max(0, buffer.length - 65557); i--) {
    if (buffer.readUInt32LE(i) === 0x06054b50) { end = i; break; }
  }
  if (end < 0) throw fail('文件不是有效的 .xlsx 工作簿，请用 Excel 另存为 .xlsx 后重试。');
  const count = buffer.readUInt16LE(end + 10);
  let pos = buffer.readUInt32LE(end + 16), size = 0;
  if (count === 65535 || count > 20000) throw fail('工作簿包含过多内部文件，请拆分后上传。');
  for (let i = 0; i < count; i++) {
    if (pos + 46 > buffer.length || buffer.readUInt32LE(pos) !== 0x02014b50) throw fail('工作簿压缩结构损坏。');
    const nameLength = buffer.readUInt16LE(pos + 28), extraLength = buffer.readUInt16LE(pos + 30), commentLength = buffer.readUInt16LE(pos + 32);
    let expanded = buffer.readUInt32LE(pos + 24);
    if (expanded === 0xFFFFFFFF) {
      // Some Excel exporters use ZIP64 size fields even for small workbooks.
      const extraEnd = pos + 46 + nameLength + extraLength; let found = false;
      if (extraEnd > buffer.length) throw fail('工作簿压缩结构损坏。');
      for (let offset = pos + 46 + nameLength; offset + 4 <= extraEnd;) {
        const tag = buffer.readUInt16LE(offset), length = buffer.readUInt16LE(offset + 2);
        if (offset + 4 + length > extraEnd) throw fail('工作簿压缩结构损坏。');
        if (tag === 1 && length >= 8) {
          const value = buffer.readBigUInt64LE(offset + 4);
          if (value > 100n * 1024n * 1024n) throw fail('工作簿解压后超过 100 MB，请减少图片或拆分数据。');
          expanded = Number(value); found = true; break;
        }
        offset += 4 + length;
      }
      if (!found) throw fail('工作簿 ZIP64 大小字段缺失。');
    }
    size += expanded;
    if (size > 100 * 1024 * 1024) throw fail('工作簿解压后超过 100 MB，请减少图片或拆分数据。');
    pos += 46 + nameLength + extraLength + commentLength;
  }
}
