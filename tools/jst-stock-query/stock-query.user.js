// ==UserScript==
// @name         聚水潭库存查询
// @namespace    https://github.com/ldk2645/alittletools
// @version      1.3.0
// @description  批量查询商品库存（分仓），按商品名称和仓库筛选可用数，支持商品折叠、前两仓、标记与导出
// @match        https://src.erp321.com/erp-web-group/erp-scm-goods/stockWmsInventoryManagement*
// @match        https://dailisrc.jushuitan.com/erp-web-group/erp-scm-goods/stockWmsInventoryManagement*
// @run-at       document-idle
// @grant        none
// ==/UserScript==
(function () {
  'use strict';

  const stockPath = '/erp-web-group/erp-scm-goods/stockWmsInventoryManagement';
  const stockOrigins = new Set(['https://src.erp321.com', 'https://dailisrc.jushuitan.com']);
  const pause = ms => new Promise(resolve => setTimeout(resolve, ms));
  const clean = text => String(text ?? '').replace(/\s+/g, '');
  const visible = element => element?.getClientRects().length && getComputedStyle(element).visibility !== 'hidden';

  function parseCodes(text) {
    return [...new Set(text.split(/[\s,，;；、]+/u).filter(Boolean))];
  }

  function availableNumber(value) {
    if (typeof value === 'string') {
      const text = value.trim();
      if (!/^[+-]?(?:\d+|\d{1,3}(?:,\d{3})+)(?:\.\d+)?$/.test(text)) return null;
      value = Number(text.replace(/,/g, ''));
    }
    return typeof value === 'number' && Number.isFinite(value) ? value : null;
  }

  function resultsFor(codes, rows) {
    const groups = new Map(codes.map(code => [code, { code, rows: [], matched: 0 }]));
    for (const row of rows) {
      const group = groups.get(row.code);
      if (!group) continue;
      group.matched++;
      const available = availableNumber(row.available);
      const warehouse = String(row.warehouse ?? '').trim();
      if (available === null || (available !== 0 && !warehouse)) throw new Error('库存结果缺少有效的可用数或仓储方。');
      const name = String(row.name || '').trim();
      if (name && !group.name) group.name = name;
      if (available !== 0) group.rows.push({ available, warehouse, ...(name && { name }) });
    }
    return [...groups.values()];
  }

  function stockBatches(codes, limit) {
    const batches = [];
    let current = [];
    let length = 0;
    for (const code of codes) {
      if (code.length > limit) throw new Error('存在超过聚水潭商品编码输入限制的内容。');
      if (current.length === 25 || length + code.length + 1 > limit) {
        if (current.length) batches.push(current);
        current = [];
        length = 0;
      }
      length += code.length + (current.length ? 1 : 0);
      current.push(code);
    }
    if (current.length) batches.push(current);
    return batches;
  }

  function stockControls(doc) {
    const sku = doc.getElementById('sku_id');
    if (!visible(sku)) return null;
    let scope = sku.parentElement;
    while (scope) {
      const buttons = [...scope.querySelectorAll('button')].filter(visible);
      const search = buttons.filter(button => clean(button.textContent) === '搜索');
      const reset = buttons.filter(button => clean(button.textContent) === '重置');
      if (search.length === 1 && reset.length === 1) return { sku, search: search[0], reset: reset[0] };
      scope = scope.parentElement;
    }
    return null;
  }

  function pager(doc) {
    const next = [...doc.querySelectorAll('[title="下一页"], [aria-label="下一页"]')].find(visible);
    const list = next?.closest('ul') || next?.parentElement;
    let region = list;
    let total;
    let size;
    for (let depth = 0; region && depth < 6; depth++, region = region.parentElement) {
      const text = clean(region.textContent);
      const count = text.match(/共([\d,]+)条/);
      if (!count) continue;
      total = Number(count[1].replace(/,/g, ''));
      size = Number(text.match(/每页(\d+)条/)?.[1]) || null;
      break;
    }
    const pageLabel = list && [...list.querySelectorAll('[title]')].map(el => el.title).find(title => /^\d+\/\d+$/.test(title));
    const page = Number(pageLabel?.split('/')[0] ?? list?.querySelector('input')?.value) || 1;
    const button = next?.matches('button') ? next : next?.querySelector('button');
    const canAdvance = Boolean(next && !button?.disabled && next.getAttribute('aria-disabled') !== 'true' && !String(next.className).includes('disabled'));
    return { total, size, page, advance: canAdvance ? (button || next) : null };
  }

  function stockTable(doc) {
    for (const header of doc.querySelectorAll('thead tr')) {
      if (!visible(header)) continue;
      const labels = [...header.cells].map(cell => clean(cell.innerText).replace(/[ⓘ↑↓⇅]+$/u, ''));
      const column = (...names) => names.map(name => labels.indexOf(name)).find(i => i >= 0) ?? -1;
      const name = column('商品名称', '商品名', '商品全称', '商品简称', '品名', '款式名称');
      const fields = [column('序号'), column('商品编码'), column('可用数'), column('仓库名称', '仓储方', '仓库', '仓储方名称')];
      if (fields.some(index => index === -1)) continue;
      const [number, code, available, warehouse] = fields;
      const headerTable = header.closest('table');
      let container = headerTable;
      let body;
      while (container && !body && container !== doc.body) {
        body = [...container.querySelectorAll('tbody')].find(tbody =>
          visible(tbody) && [...tbody.rows].some(row => row.cells.length === labels.length &&
          /^\d+$/.test(clean(row.cells[number].textContent))));
        if (!body) container = container.parentElement;
      }
      if (!body) return { rows: new Map(), scroll: null };
      const rows = new Map();
      for (const row of body.rows) {
        if (row.cells.length !== labels.length || !visible(row)) continue;
        const id = clean(row.cells[number].textContent);
        if (!/^\d+$/.test(id)) continue;
        rows.set(id, {
          name: name < 0 ? '' : (row.cells[name].innerText.trim() || row.cells[name].title),
          code: row.cells[code].textContent.trim(),
          available: row.cells[available].textContent.trim(),
          warehouse: row.cells[warehouse].textContent.trim()
        });
      }
      let scroll = body.parentElement;
      while (scroll && scroll !== doc.body) {
        const overflow = getComputedStyle(scroll).overflowY;
        if (scroll.clientHeight > 0 && scroll.scrollHeight > scroll.clientHeight + 2 && /auto|scroll/.test(overflow)) break;
        scroll = scroll.parentElement;
      }
      return { rows, scroll: scroll === doc.body ? null : scroll };
    }
    return null;
  }

  function snapshot(doc) {
    const paging = pager(doc);
    const table = stockTable(doc);
    const busy = [...doc.querySelectorAll('[aria-busy="true"], [class*="spin-spinning"], [class*="loading-mask"]')].some(visible);
    const signature = JSON.stringify([paging.total, paging.page, table && [...table.rows]]);
    return { paging, table, signature, busy };
  }

  async function waitForRefresh(doc, action, transition) {
    const before = snapshot(doc);
    const started = performance.now();
    let stableSince = started;
    let currentSignature = before.signature;
    let activity = false;
    action();
    while (performance.now() - started < 18000) {
      await pause(90);
      const current = snapshot(doc);
      const now = performance.now();
      if (current.busy || current.signature !== currentSignature) {
        currentSignature = current.signature;
        stableSince = now;
        activity = true;
      }
      if (!current.busy && now - stableSince >= 280 && current.table && Number.isInteger(current.paging.total)
          && (current.paging.total === 0 ? current.table.rows.size === 0 : current.table.rows.size > 0)
          && transition(before, current, activity) && (activity || now - started >= 650)) return current;
    }
    throw new Error('聚水潭库存结果未刷新或缺少所需列，请检查连接及表格列设置后重试。');
  }

  async function collectPage(doc, state) {
    const rows = new Map();
    const { scroll } = state.table;
    const { total, size, page } = state.paging;
    const expected = size ? Math.min(size, Math.max(0, total - (page - 1) * size)) : state.paging.advance ? null : total;
    if (expected === 0) return [];
    if (scroll && scroll.scrollTop > 0) {
      scroll.scrollTop = 0;
      await pause(100);
    }
    for (let step = 0; step < 1000; step++) {
      const current = stockTable(doc);
      if (!current) break;
      for (const record of current.rows) rows.set(...record);
      if (rows.size === expected || !scroll) break;
      const top = scroll.scrollTop;
      scroll.scrollTop += Math.max(1, Math.floor(scroll.clientHeight * 0.65));
      if (top === scroll.scrollTop) break;
      await pause(90);
    }
    if (scroll) scroll.scrollTop = 0;
    if (expected !== null && rows.size !== expected) {
      throw new Error('聚水潭表格未能读取该页的全部仓储记录，请重试。');
    }
    return [...rows.values()];
  }

  async function nativeQuery(doc, codes, progress) {
    const controls = stockControls(doc);
    if (!controls) throw new Error('请先展开商品库存（分仓）的查询条件。');
    if (!stockTable(doc)) {
      throw new Error('请在库存页左侧打开仓储选择器，搜索并选择「所有仓储」。如果已在所有仓储，请检查表格是否显示「序号」「商品编码」「可用数」「仓储方」。');
    }
    const batches = stockBatches(codes, controls.sku.maxLength > 0 ? Math.min(850, controls.sku.maxLength) : 850);
    const errors = new Map();
    const rows = [];
    progress('正在重置聚水潭库存筛选条件…');
    await waitForRefresh(doc, () => controls.reset.click(), (_, current) => current.paging.page === 1);
    for (const [index, batch] of batches.entries()) {
      progress(`正在查询第 ${index + 1} / ${batches.length} 批商品编码…`);
      try {
        const active = stockControls(doc);
        if (!active || active.search.disabled) throw new Error('聚水潭查询控件暂不可用。');
        const input = active.sku;
        const scope = input.parentElement.parentElement;
        const fuzzy = [...scope.querySelectorAll('button')].find(button =>
          [button.title, button.getAttribute('aria-label')].some(label => label?.startsWith('匹配方式：模糊匹配')));
        if (fuzzy) fuzzy.click();
        const valueSetter = Object.getOwnPropertyDescriptor(doc.defaultView.HTMLInputElement.prototype, 'value').set;
        valueSetter.call(input, batch.join(','));
        input.dispatchEvent(new Event('input', { bubbles: true }));
        input.dispatchEvent(new Event('change', { bubbles: true }));
        await pause(80);
        if (stockControls(doc)?.sku?.value !== batch.join(',')) throw new Error('聚水潭商品编码输入未保留完整内容。');
        const wanted = new Set(batch);
        const matching = state => [...state.table.rows.values()].every(row => wanted.has(row.code));
        let state = await waitForRefresh(doc, () => active.search.click(), (_, current, activity) =>
          activity && current.paging.page === 1 && matching(current));
        const found = [];
        const total = state.paging.total;
        while (true) {
          found.push(...await collectPage(doc, state));
          if (!state.paging.advance) break;
          const previous = state.paging.page;
          state = await waitForRefresh(doc, () => state.paging.advance.click(), (_, current) =>
            current.paging.page === previous + 1 && current.paging.total === total && matching(current));
        }
        if (found.length !== total || found.some(row => !wanted.has(row.code))) {
          throw new Error('读取的结果与聚水潭显示的总数或商品编码不一致，请重试。');
        }
        if (found.some(row => availableNumber(row.available) === null || (availableNumber(row.available) !== 0 && !row.warehouse))) {
          throw new Error('聚水潭返回的可用数或仓储方字段不完整。');
        }
        rows.push(...found);
      } catch (error) {
        for (const code of batch) errors.set(code, error.message);
      }
    }
    return { rows, errors };
  }

  const uiStyle = `/* journal:start */:host{--jw-primary:#217346;--jw-hover:#185c37;--jw-accent:#107c41;--jw-selected:#e7f2ea;--jw-bg:#f5f7f6;--jw-surface:#fff;--jw-text:#172e3d;--jw-muted:#536678;--jw-border:#dce6e1;--jw-danger:#b42318;--jw-warning:#965900;--jw-row:40px}
[data-jw-density=compact]{--jw-row:32px}
[data-jw-density=comfortable]{--jw-row:48px}
[data-jw-dark=true]{color-scheme:dark;--jw-bg:#141e1a;--jw-surface:#213129;--jw-text:#eef5ef;--jw-muted:#bfcec4;--jw-border:#4a6153;--jw-selected:#274e37;--jw-danger:#ffada7;--jw-warning:#ffce86}
/* journal:end */

    :host { all: initial; color: #172e2a; font: 14px/1.5 "Segoe UI", "Microsoft YaHei", sans-serif; }
    * { box-sizing: border-box; }
    button, textarea { font: inherit; }
    button { border: 0; border-radius: 8px; padding: 8px 14px; cursor: pointer; color: #173b32; background: #eaf3ee; }
    button:hover { filter: brightness(.95); }
    button:disabled { cursor: wait; opacity: .62; }
    button:focus-visible, textarea:focus-visible { outline: 2px solid #1b8067; outline-offset: 2px; }
    [hidden] { display: none !important; }
    .launcher { position: fixed; right: 24px; bottom: 24px; z-index: 2147483646; background: #11634f; color: white; box-shadow: 0 4px 20px #11392e42; }
    .panel { position: fixed; z-index: 2147483647; right: 24px; bottom: 24px; width: min(690px, calc(100vw - 36px)); max-height: calc(100vh - 48px); overflow: auto; padding: 22px; border-radius: 16px; border: 1px solid #c8dad0; background: #fbfdfb; box-shadow: 0 18px 64px #173d3350; }
    header, .actions { display: flex; justify-content: space-between; gap: 10px; align-items: center; }
    h1 { margin: 0; font-size: 22px; line-height: 1.4; }
    label { display: block; font-weight: 650; margin: 16px 0 5px; }
    textarea { display: block; color: #16312a; border: 1px solid #a8c3b6; border-radius: 8px; width: 100%; min-height: 96px; max-height: 34vh; resize: vertical; padding: 9px 11px; background: white; }
    .actions { margin-top: 10px; }
    .actions .query { background: #11634f; color: #fff; }
    .status { margin: 12px 0 0; color: #355c50; overflow-wrap: anywhere; }
    .status[data-error] { color: #8d332e; }
    table { table-layout: fixed; width: 100%; border-collapse: collapse; margin-top: 12px; }
    th, td { text-align: left; vertical-align: top; padding: 9px 8px; border-bottom: 1px solid #dde9e2; overflow-wrap: anywhere; }
    th { background: #eaf3ee; color: #244c40; }
    th:last-child, td.qty { width: 108px; text-align: right; font-variant-numeric: tabular-nums; }
    td.qty { color: #11634f; font-size: 16px; font-weight: 700; }
    td.qty.negative { color: #8d332e; }
    th:first-child { width: 42%; }
    .bar,.tools {display:flex;align-items:center;flex-wrap:wrap;gap:8px;margin-top:12px}
    .tools button,.bar button {padding:6px 10px;font-size:13px}
    .bar label,.panel .warehouses label {display:flex;align-items:center;margin:0;font-weight:400;gap:6px}
    .warehouses {border:1px solid #9ab6a966;padding:10px;border-radius:9px}
    summary {cursor:pointer;font-weight:600}
    .list {display:grid;grid-template-columns:repeat(auto-fit,minmax(min(210px,100%),1fr));gap:6px;max-height:155px;overflow:auto;margin-top:10px;overflow-wrap:anywhere}
    input {accent-color:#167353}
    input[type=search] {flex:1;min-width:110px;width:140px;padding:7px;border:1px solid #b3ccc3;border-radius:6px;font:inherit}
    .star {float:left;padding:0 5px;margin-right:5px;font-size:18px;line-height:24px;color:#457466;background:transparent}
    tr.marked td {background:#fff5d6}
    .star[aria-pressed=true]{color:#a76100}
    :host([data-dark=true]) tr.marked td{background:#564621}
    :host([data-dark=true]) .star[aria-pressed=true]{color:#ffdc77}
    .modes {display:flex;flex-wrap:wrap;gap:4px;margin-top:12px}
    .modes button,.product select {font:inherit;font-size:13px;padding:6px 9px;border-radius:6px}
    .product select {max-width:100%;border:1px solid #94b8aa;background:white;color:#185c37}
    .product td {vertical-align:middle;background:#f1f7f4;border-top:2px solid #c2dbce}
    .product small {display:block;font-size:12px;margin-top:3px}
    .panel .modes button[aria-pressed=true] {background:#11634f;color:white}
    :host([data-dark=true]) .product td {background:#30493e}
    .feedback {font-size:13px;color:#457466}
    .list label {cursor:pointer}
    .panel .warehouses label {padding:3px}
    .panel .warehouses label:hover {background:#99c9ae33}
    td.note { color: #52645c; }
    @media (max-width: 540px) {
      .launcher { right: 12px; bottom: 12px; }
      .panel { right: 8px; bottom: 8px; width: calc(100vw - 16px); max-height: calc(100vh - 16px); padding: 12px; }
      h1 { font-size: 19px; }
      th:last-child, td.qty { width: 64px; }
    }
  `;

  function formatRows(rows, separator) {
    return rows.map(row => row.map(value => {
      if (typeof value === 'number') return String(value);
      const text = /^\s*[=+@-]/.test(value) ? "'" + value : String(value);
      return /[,\t\r\n"]/.test(text) ? '"' + text.replaceAll('"', '""') + '"' : text;
    }).join(separator)).join('\r\n');
  }

  function stockView(groups, hidden, marked, onlyMarked) {
    return groups.flatMap(group => group.rows.flatMap(row => {
      const key = JSON.stringify([group.code, row.warehouse]);
      if (hidden.has(row.warehouse) || (onlyMarked && !marked.has(key))) return [];
      return [{ ...row, code: group.code, name: row.name || group.name || group.code, key, marked: marked.has(key) }];
    }));
  }

  function productViews(rows, mode, overrides = new Map()) {
    const products = new Map();
    for (const item of rows) {
      if (!products.has(item.code)) products.set(item.code, []);
      products.get(item.code).push(item);
    }
    return [...products].map(([code, items]) => {
      const selected = overrides.get(code) || mode;
      const warehouses = new Map();
      for (const item of items) {
        const prior = warehouses.get(item.warehouse);
        if (prior) prior.available += item.available;
        else warehouses.set(item.warehouse, { ...item });
      }
      const ranked = [...warehouses.values()];
      const total = ranked.reduce((sum, row) => sum + row.available, 0);
      const details = selected === 'total' ? [] : selected === 'top'
        ? ranked.sort((a,b) => b.available - a.available).slice(0, 2) : items;
      return { code, name: items[0].name, selected, total, count: ranked.length, details,
        stars: ranked.filter(r => r.marked).length };
    });
  }

  function mount(query, desktop) {
    if (document.getElementById('littletools-jst-stock')) return;
    const host = document.createElement('div');
    host.id = 'littletools-jst-stock';
    const root = host.attachShadow({ mode: 'open' });
    root.innerHTML = `<style>${uiStyle}\n.panel{resize:both;top:12px;bottom:auto;max-width:calc(100vw - 24px);max-height:calc(100vh - 24px);background:var(--jw-surface);border-radius:12px;box-shadow:0 3px 14px #20362b20}.actions{flex-wrap:wrap}small{color:var(--jw-muted)}:host([data-dark=true]) :is(.panel,textarea,button,header,th,td,select){background:#213129;color:#eef5ef;border-color:#4a6153}:host([data-dark=true]) :is(h1,p,label,summary,small){color:#eef5ef}.panel details{margin:8px 0}.panel details label{display:inline-flex;gap:4px;margin:4px}</style>
      <button class="launcher" type="button" aria-expanded="false" aria-controls="jst-stock-panel">库存查询</button>
      <section class="panel" id="jst-stock-panel" aria-labelledby="jst-stock-title" hidden>
        <header><h1 id="jst-stock-title">聚水潭分仓库存</h1><button class="close" type="button">收起</button></header>
        <form>
          <label for="jst-stock-codes">商品编码</label>
          <textarea id="jst-stock-codes" placeholder="可从 Excel 粘贴多行，也可用逗号或空格分隔" spellcheck="false" required></textarea>
          <div class="actions"><button class="query" type="submit">查询库存</button></div>
        </form>
        <p class="status" role="status" aria-live="polite"></p>
        <div class="results" hidden>
          <details class="warehouses"><summary>仓库筛选</summary>
            <div class="tools"><input type="search" placeholder="搜索仓库名称" aria-label="搜索仓库名称"><button class="show">全选匹配</button><button class="hide">隐藏匹配</button><button class="reset">恢复全部</button></div>
            <div class="list"></div>
          </details>
          <div class="modes" role="group" aria-label="统一设置所有商品">
            <button data-mode="all">全部展开</button><button data-mode="total">全部折叠 · 总量</button><button data-mode="top">部分折叠 · 前两仓</button>
          </div>
          <div class="bar"><label><input type="checkbox" class="only">只看标记</label><button class="download">导出 CSV</button><small class="count"></small></div>
          <p class="feedback" role="status"></p>
        </div>
        <table hidden><thead><tr><th scope="col">商品名称</th><th scope="col">仓库名称</th><th scope="col">可用数</th></tr></thead><tbody></tbody></table>
      </section>`;
    const settings=document.createElement('details'),summary=document.createElement('summary');summary.textContent='显示设置';settings.append(summary);
    const scheme=matchMedia('(prefers-color-scheme:dark)'),key='journal.stock.ui.v1';
    const choices={theme:['浅色','深色','跟随系统'],density:['标准','紧凑','宽松'],zoom:['自适应','100%','125%','150%','175%']};
    let preferences={};try{preferences=JSON.parse(localStorage.getItem(key)||'{}')||{}}catch{}
    const apply=()=>{host.dataset.dark=String(preferences.theme==='深色'||preferences.theme==='跟随系统'&&scheme.matches);panel.style.fontSize=({宽松:'16px',紧凑:'13px'})[preferences.density]||'14px';panel.style.zoom=choices.zoom.includes(preferences.zoom)&&preferences.zoom.endsWith('%')?parseInt(preferences.zoom,10)/100:1;};
    for(const [k,list] of Object.entries(choices)){const label=document.createElement('label'),select=document.createElement('select');label.textContent={theme:'主题',density:'密度',zoom:'缩放'}[k];for(const v of list)select.add(new Option(v,v));if(list.includes(preferences[k]))select.value=preferences[k];select.onchange=()=>{preferences[k]=select.value;apply();try{localStorage.setItem(key,JSON.stringify(preferences))}catch{}};label.append(select);settings.append(label)}
    root.querySelector('header').after(settings);
    const counter=document.createElement('small'), copy=document.createElement('button');
    counter.textContent='已识别 0 个编码';copy.type='button';copy.textContent='复制当前结果 TSV';copy.hidden=true;
    root.querySelector('textarea').after(counter);root.querySelector('.download').before(copy);
    const launcher = root.querySelector('.launcher');
    const panel = root.querySelector('.panel');
    apply();scheme.addEventListener('change',apply);
    const form = root.querySelector('form');
    const input = root.querySelector('textarea');
    const submit = root.querySelector('.query');
    const status = root.querySelector('.status');
    const table = root.querySelector('table');
    const body = root.querySelector('tbody');
    let exportRows=[];
    input.addEventListener('input',()=>{const raw=input.value.split(/[\s,，;；、]+/u).filter(Boolean);counter.textContent='已识别 '+parseCodes(input.value).length+' 个编码，重复 '+(raw.length-parseCodes(input.value).length)+' 个';});
    root.addEventListener('keydown',e=>{if(e.key==='Escape'&&!panel.hidden){e.preventDefault();open(false)}else if(e.ctrlKey&&e.key==='f'){e.preventDefault();open(true)}});
    const el = selector => root.querySelector(selector);
    const results = el('.results'), only = el('.only'), search = el('input[type=search]');
    const feedback = text => { el('.feedback').textContent = text; };
    const storageKey = 'journal.stock.rows.v1';
    let mode = 'all';
    const overrides = new Map();
    const modes = {all:'展开',total:'只看总量',top:'前两仓'};
    for (const button of root.querySelectorAll('[data-mode]')) button.onclick = () => {
      mode = button.dataset.mode;
      overrides.clear();
      save(); draw();
    };
    let hidden = new Set(), marked = new Set(), groups = [], warehouses = [], matches = [];
    try {
      const saved = JSON.parse(localStorage.getItem(storageKey) || '{}');
      if (Object.hasOwn(modes, saved.mode)) mode = saved.mode;
      hidden = new Set(saved.hidden);
      marked = new Set(saved.marked);
    } catch { feedback('无法读取本机筛选和标记。'); }
    function save() {
      try {
        localStorage.setItem(storageKey, JSON.stringify({mode, hidden:[...hidden], marked:[...marked]}));
        feedback('');
      } catch { feedback('本机存储不可用，更改仅本页有效。'); }
    }
    copy.onclick = async () => {
      try { await navigator.clipboard.writeText(formatRows(exportRows, '\t')); feedback('已复制当前显示的库存。'); }
      catch { feedback('复制失败，请使用导出 CSV。'); }
    };
    el('.download').onclick = () => {
      const link = document.createElement('a');
      link.href = URL.createObjectURL(new Blob(['\uFEFF', formatRows(exportRows, ',')], {type:'text/csv;charset=utf-8'}));
      link.download = '分仓库存-' + Date.now() + '.csv';
      root.append(link); link.click(); link.remove();
      setTimeout(() => URL.revokeObjectURL(link.href), 30000);
    };
    function open(show) {
      panel.hidden = !show;
      launcher.hidden = show;
      launcher.setAttribute('aria-expanded', String(show));
      (show ? input : launcher).focus();
    }
    launcher.addEventListener('click', () => open(true));
    root.querySelector('.close').addEventListener('click', () => open(false));
    input.addEventListener('keydown', event => {
      if ((event.ctrlKey || event.metaKey) && event.key === 'Enter') form.requestSubmit();
    });
    function setStatus(message, error = false) {
      status.textContent = message;
      status.toggleAttribute('data-error', error);
    }
    function listWarehouses() {
      const list = el('.list');
      list.replaceChildren();
      matches = [...new Set([...warehouses, ...hidden])].filter(w => w.toLowerCase().includes(search.value.trim().toLowerCase()));
      for (const warehouse of matches) {
        const label = document.createElement('label'), box = document.createElement('input');
        box.type = 'checkbox'; box.checked = !hidden.has(warehouse);
        box.onchange = () => {
          if (box.checked) hidden.delete(warehouse); else hidden.add(warehouse);
          save(); draw();
        };
        label.append(box, warehouse); list.append(label);
      }
      if (!matches.length) list.textContent = '没有匹配的仓库';
    }
    search.oninput = listWarehouses;
    for (const action of ['show','hide','reset']) el('.' + action).onclick = () => {
      if (action === 'reset') { hidden.clear(); search.value = ''; }
      else for (const w of matches) action === 'hide' ? hidden.add(w) : hidden.delete(w);
      save(); listWarehouses(); draw();
    };
    only.onchange = () => { feedback(''); draw(); };
    function draw(focusKey) {
      const rows = stockView(groups, hidden, marked, only.checked);
      body.replaceChildren();
      exportRows = [['商品名称','仓库名称','可用数','标记']];
      let focus;
      const products = productViews(rows, mode, overrides);
      for (const button of root.querySelectorAll('[data-mode]')) {
        button.setAttribute('aria-pressed', String(!overrides.size && mode === button.dataset.mode));
      }
      for (const product of products) {
        const {code, name, selected, count, stars, total, details} = product;
        const head = body.insertRow();
        head.className = 'product';
        const title = head.insertCell(), info = document.createElement('small');
        info.textContent = code + ' · ' + count + ' 仓' + (stars ? ' · ★ ' + stars : '');
        const strong = document.createElement('strong');
        strong.textContent = name;
        title.append(strong, info);
        const picker = document.createElement('select');
        picker.setAttribute('aria-label', name + ' ' + code + ' 折叠方式');
        for (const [value,label] of Object.entries(modes)) picker.add(new Option(label,value));
        picker.value = selected;
        picker.onchange = () => {
          if (picker.value === mode) overrides.delete(code);
          else overrides.set(code,picker.value);
          feedback(''); draw('product:' + code);
        };
        head.insertCell().append(picker);
        if (focusKey === 'product:' + code) focus = picker;
        const sum = head.insertCell();
        sum.className = total < 0 ? 'qty negative' : 'qty';
        sum.textContent = total.toLocaleString('zh-CN', {maximumFractionDigits:20});
        const caption = document.createElement('small');
        caption.textContent = '仓库合计';
        sum.prepend(caption);
        if (selected === 'total') exportRows.push([name,'合计（' + count + ' 仓）',total,stars ? stars + ' 仓已标记' : '']);
        for (const item of details) appendDetail(item);
      }
      function appendDetail(item) {
        const row = body.insertRow(), cell = row.insertCell(), star = document.createElement('button');
        row.classList.toggle('marked', item.marked);
        star.className = 'star'; star.textContent = item.marked ? '★' : '☆';
        star.setAttribute('aria-pressed', String(item.marked));
        star.title = (item.marked ? '取消标记' : '标记') + ' · ' + item.code + ' · ' + item.warehouse;
        star.setAttribute('aria-label', star.title);
        star.onclick = () => {
          if (item.marked) marked.delete(item.key); else marked.add(item.key);
          save(); draw(item.key);
        };
        if (item.key === focusKey) focus = star;
        cell.title = '商品编码 ' + item.code;
        cell.append(star, item.name);
        row.insertCell().textContent = item.warehouse;
        const qty = row.insertCell();
        qty.className = item.available < 0 ? 'qty negative' : 'qty';
        qty.textContent = item.available.toLocaleString('zh-CN', {maximumFractionDigits:20});
        exportRows.push([item.name, item.warehouse, item.available, item.marked ? '已标记' : '']);
      }
      const excluded = warehouses.filter(w => hidden.has(w)).length;
      el('.warehouses summary').textContent = '仓库筛选 · 已显示 ' + (warehouses.length-excluded) + ' / ' + warehouses.length;
      el('.count').textContent = products.length + ' 个商品 · 导出 ' + (exportRows.length-1) + ' 行';
      copy.disabled = el('.download').disabled = !rows.length;
      if (!rows.length) {
        const note = body.insertRow().insertCell();
        note.colSpan = 3; note.textContent = only.checked ? '当前仓库没有已标记记录' : '当前筛选下没有非零库存';
      }
      focus?.focus({preventScroll:true});
    }
    function render(data, errors) {
      overrides.clear();
      groups = data;
      warehouses = [...new Set(groups.flatMap(g => g.rows.map(r => r.warehouse)))].sort((a,b) => a.localeCompare(b,'zh-CN'));
      const notes = groups.filter(g => !g.rows.length).map(g => g.code + '：' + (errors.get(g.code) || (g.matched ? '各仓可用数均为 0' : '未查到商品库存记录')));
      if (groups.some(g => g.rows.length && !g.name)) notes.unshift('部分商品缺少名称，暂显示编码。请在聚水潭表头勾选「商品名称」。');
      setStatus(notes.join('；') || '已查询 ' + groups.length + ' 个商品编码', errors.size > 0);
      search.value = ''; only.checked = false;
      results.hidden = table.hidden = copy.hidden = false;
      listWarehouses(); draw();
    }
    form.addEventListener('submit', async event => {
      event.preventDefault();
      if (submit.disabled) return;
      results.hidden = table.hidden = true; feedback('');
      const codes = parseCodes(input.value);
      if (!codes.length) return setStatus('请输入商品编码。', true);
      submit.disabled = true;
      form.setAttribute('aria-busy', 'true');
      try {
        const { rows, errors } = await query(codes, setStatus);
        render(resultsFor(codes, rows), errors);
      } catch (error) {
        setStatus(error.message, true);
      } finally {
        submit.disabled = false;
        form.removeAttribute('aria-busy');
      }
    });
    document.body.append(host);
    if (desktop) open(true);
  }

  if (typeof module === 'object' && module.exports) {
    module.exports = { productViews, stockView, formatRows, availableNumber, parseCodes, resultsFor, stockBatches };
  } else if (stockOrigins.has(location.origin) && location.pathname.replace(/\/$/, '') === stockPath) {
    const ready = () => {
      if (!document.body) return false;
      mount((codes, progress) => nativeQuery(document, codes, progress), Boolean(window.__jstStockDesktop));
      return true;
    };
    if (!ready()) document.addEventListener('DOMContentLoaded', ready, { once: true });
  }
}());
