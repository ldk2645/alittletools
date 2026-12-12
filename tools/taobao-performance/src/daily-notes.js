import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';

// A local annotation cannot follow a model into a different file, owner or platform.
export function noteId(workbookId, owner, platform, model) {
  return createHash('sha256').update(JSON.stringify([workbookId, owner, platform, model])).digest('hex');
}

export async function applyDailyNotes(workbook, directory) {
  if (!directory) return;
  let data;
  try {
    data = JSON.parse(await readFile(join(directory, '日报批注.json'), 'utf8'));
    if (data?.version !== 1 || !data.notes || typeof data.notes !== 'object') {
      throw new Error('Invalid daily notes');
    }
  } catch (error) {
    if (error.code !== 'ENOENT') workbook.notesWarning = '本地日报批注读取失败，已使用自动分析。';
    return;
  }
  for (const scope of workbook.reports) {
    const {owner, platform, rows} = scope;
    const id = noteId(workbook.workbookId, owner, platform, null);
    if (data.preferredScopes?.[id] === true) scope.preferred = true;
    for (const row of rows) {
      const note = data.notes[noteId(workbook.workbookId, owner, platform, row.model)];
      if (!note) continue;
      for (const key of ['reason', 'penalty']) {
        const value = note[key];
        if (typeof value !== 'string' || !value.trim() || value.length > 200) continue;
        if (key === 'penalty' && (row.penaltyNote || !row.penalty)) continue;
        row.daily[key] = value.trim();
      }
    }
  }
}
