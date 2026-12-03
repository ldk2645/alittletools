import path from 'node:path';
import { readFile, writeFile, rename, mkdir, rm } from 'node:fs/promises';
import { randomUUID } from 'node:crypto';
import { fail, toNumber } from './workbooks.js';

export function emptyPreferences() {
  return { version: 1, hidden: [], files: {}, conditions: [], view: { searchInput: '', markFilter: 'all', sortField: 'desc', heatToggle: true } };
}

const fileKey = name => name.normalize('NFC').toLowerCase();
const ruleFor = (prefs, name) => prefs.files[fileKey(name)] || {};
export const savedConditions = (prefs, name) => ruleFor(prefs, name).conditions ?? prefs.conditions;

export function productFilter(data, prefs, fileName) {
  const field = ['商品名称', '商品', '商品名', '产品名称', '产品名', '品名', '商品标题'].find(h => data.headers.includes(h));
  if (!field) return { field: '', values: [], hidden: [], records: data.records };
  const exceptions = ruleFor(prefs, fileName);
  const hidden = new Set([...prefs.hidden, ...(exceptions.hide || [])]);
  for (const name of exceptions.show || []) hidden.delete(name);
  const values = new Set();
  const records = data.records.filter(r => {
    const name = String(r[field] ?? '').trim();
    values.add(name);
    return !hidden.has(name);
  });
  return { field, values: [...values], hidden: [...hidden], records };
}

function checkConditions(conditions) {
  if (!Array.isArray(conditions) || conditions.length > 8 || conditions.some(f =>
    !f || typeof f.field !== 'string' || !f.field || !['eq', 'ne', 'contains', 'gte', 'lte', 'empty', 'notempty'].includes(f.op) ||
    typeof f.value !== 'string' || (['gte', 'lte'].includes(f.op) && toNumber(f.value) === null))) throw fail('请输入有效的数据筛选条件。');
}

function applyPatch(prefs, patch) {
  if (patch.type === 'view') {
    const { key, value } = patch;
    const valid = { searchInput: typeof value === 'string', markFilter: ['all', 'none', 'registered'].includes(value),
      sortField: ['desc', 'asc', 'name'].includes(value), heatToggle: typeof value === 'boolean' };
    if (valid[key] !== true) throw fail('视图筛选值无效。');
    prefs.view[key] = value;
    return;
  }
  const global = patch.files === 'all';
  if (!global && (!Array.isArray(patch.files) || !patch.files.length || patch.files.length > 8 ||
    patch.files.some(name => typeof name !== 'string' || !/\.xlsx$/i.test(name)))) throw fail('请选择要筛选的文件。');
  const targets = global ? Object.values(prefs.files) : [...new Set(patch.files.map(fileKey))].map(key => prefs.files[key] ??= {});
  if (patch.type === 'conditions') {
    checkConditions(patch.conditions);
    if (global) prefs.conditions = patch.conditions;
    for (const rule of targets) {
      if (global) delete rule.conditions;
      else rule.conditions = patch.conditions;
    }
  } else if (patch.type === 'products') {
    if (!Array.isArray(patch.changes) || patch.changes.some(c => !c || typeof c.name !== 'string' || typeof c.visible !== 'boolean')) throw fail('商品筛选值无效。');
    const hidden = new Set(prefs.hidden);
    if (global) {
      for (const { name, visible } of patch.changes) visible ? hidden.delete(name) : hidden.add(name);
      prefs.hidden = [...hidden];
    }
    for (const rule of targets) {
      const hide = new Set(rule.hide), show = new Set(rule.show);
      for (const { name, visible } of patch.changes) {
        hide.delete(name); show.delete(name);
        if (!global && visible === hidden.has(name)) (visible ? show : hide).add(name);
      }
      rule.hide = [...hide]; rule.show = [...show];
    }
  } else throw fail('未知的筛选操作。');
  for (const [key, rule] of Object.entries(prefs.files)) {
    if (!rule.hide?.length && !rule.show?.length && !rule.conditions) delete prefs.files[key];
  }
}

export function createPreferenceStore(filename) {
  let pending = Promise.resolve();
  async function read() {
    try {
      const prefs = JSON.parse(await readFile(filename, 'utf8'));
      if (prefs.version !== 1 || !Array.isArray(prefs.hidden) || !prefs.files || !prefs.view || !Array.isArray(prefs.conditions)) throw Error();
      return prefs;
    } catch (error) {
      if (error.code === 'ENOENT') return emptyPreferences();
      throw fail('无法读取本机筛选设置，请检查设置文件及其访问权限。', 409);
    }
  }
  return {
    async read() { await pending; return read(); },
    update(patch) {
      const write = pending.then(async () => {
        const prefs = await read();
        applyPatch(prefs, patch);
        const temp = filename + '.' + randomUUID() + '.tmp';
        try {
          await mkdir(path.dirname(filename), { recursive: true });
          await writeFile(temp, JSON.stringify(prefs), 'utf8');
          await rename(temp, filename);
        } catch {
          await rm(temp, { force: true }).catch(() => {});
          throw fail('未能保存本机筛选设置，请检查存储目录是否可写。', 409);
        }
        return prefs;
      });
      pending = write.catch(() => {});
      return write;
    }
  };
}
