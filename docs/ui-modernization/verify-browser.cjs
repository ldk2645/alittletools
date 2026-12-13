// Run from repo root. JOURNAL_PLAYWRIGHT points to playwright-core; CHROME_PATH is an installed Chromium executable.
const {chromium}=require(process.env.JOURNAL_PLAYWRIGHT||'playwright-core');
const path=require('node:path'),fs=require('node:fs/promises'),os=require('node:os'),assert=require('node:assert/strict');
const {spawn}=require('node:child_process');
const Excel=require('../../tools/taobao-performance/node_modules/exceljs');
const {pathToFileURL}=require('node:url');
(async()=>{
 const temp=await fs.mkdtemp(path.join(os.tmpdir(),'journal-ui-')),children=[],shots=path.join(__dirname,'screenshots');
 const browser=await chromium.launch({executablePath:process.env.CHROME_PATH,headless:true});await fs.mkdir(shots,{recursive:true});
 async function launch(tool){
  const child=spawn(process.execPath,['server.js'],{cwd:path.resolve('tools',tool),windowsHide:true,env:{...process.env,PORT:'42886',JOURNAL_DATA_DIR:temp,JOURNAL_SAMPLE_DIR:temp,ORDER_REVIEW_DATA_DIR:temp,TAOBAO_UI_DIR:temp},stdio:['ignore','pipe','pipe']});children.push(child);child.stderr.on('data',b=>process.stderr.write(b));
  return new Promise((ok,no)=>{const timer=setTimeout(()=>no(Error(tool+' timeout')),20000);child.stdout.on('data',b=>{const url=b.toString().match(/http:\/\/127\.0\.0\.1:\d+/);if(url){clearTimeout(timer);ok(url[0])}});child.once('exit',code=>{clearTimeout(timer);no(Error('exit '+code))})});
 }
 try{
  const page=await browser.newPage({viewport:{width:1280,height:800}}),errors=[];page.on('pageerror',e=>errors.push(e.message));
  const shot=async name=>page.screenshot({path:path.join(shots,name+'.png')});
  const taobao=await launch('taobao-performance');await page.goto(taobao);await shot('taobao-import');
  await page.locator('input[type=file]').setInputFiles({name:'模拟损坏.xlsx',mimeType:'application/octet-stream',buffer:Buffer.from('synthetic invalid input')});
  await page.locator('#import-button').click();await page.locator('#message.error').waitFor();await shot('taobao-error');
  const b=new Excel.Workbook(),s=b.addWorksheet('模拟业务');s.addRow(['四级经营者','平台','商品名称','订单标识','销量','销售额(元)','履约毛利','部门毛利','平台扣罚','物流费用(元)','仓储服务费','原始订单号','商品成本','进销毛利(元)']);
  for(let i=0;i<5;i++)s.addRow(['模拟经营者','模拟平台','演示电器 '+(i+1),'正向订单',1,100+i,8*i-10,7*i-12,0,10,3,'00000000000000000'+i,110,-10+i]);
  await page.locator('input[type=file]').setInputFiles({name:'模拟.xlsx',mimeType:'application/octet-stream',buffer:await b.xlsx.writeBuffer()});await page.locator('#import-button').click();await page.locator('#models tr').first().waitFor();
  assert.equal(await page.locator('#models tr').count(),5);
  await page.context().grantPermissions(['clipboard-read','clipboard-write'],{origin:taobao});
  await page.locator('#models tr').first().locator('td').nth(1).click();await page.keyboard.press('Shift+ArrowRight');await page.keyboard.press('Control+c');assert.equal(await page.evaluate(()=>navigator.clipboard.readText()),'1\t100');
  const grid=page.locator('#models'),cell=(r,c)=>grid.locator('tr').nth(r).locator(':scope > *').nth(c);
  const readClip=()=>page.evaluate(()=>navigator.clipboard.readText());
  await cell(0,4).click();await page.keyboard.press('Control+c');assert.equal(await readClip(),'-10');
  await cell(1,5).click({modifiers:['Shift']});await page.keyboard.press('Control+c');assert.deepEqual((await readClip()).split(/\r?\n/),['-10\t-12','-2\t-5']);
  const options=page.locator('#model-copy');await options.locator('select').selectOption({label:'整列'});
  await options.locator('button').click();assert.equal((await readClip()).split(/\r?\n/).length,5);
  await options.locator('select').selectOption({label:'整行'});await cell(0,2).click();await options.locator('button').click();assert.equal((await readClip()).split('\t').length,13);
  await options.locator('select').selectOption({label:'选区'});await cell(0,10).click();await page.keyboard.press('Control+c');assert.equal(await readClip(),'-0.1');
  await options.locator('input').first().check();await options.locator('button').click();assert((await readClip()).includes('%'));await options.locator('input').first().uncheck();
  await page.locator('.model-link').first().click();await page.locator('#manual').fill('模拟人工核查');await page.locator('#copy-all').click();assert.equal(await page.evaluate(()=>navigator.clipboard.readText()),'000000000000000000');await shot('taobao-detail');await page.locator('#close-detail').click();
  await page.locator('#model-search').fill('演示电器 1');assert.equal(await page.locator('#models tr').count(),1);
  const dl=page.waitForEvent('download');await page.locator('#export').click();const file=await dl;const csv=await fs.readFile(await file.path(),'utf8');assert(csv.includes('演示电器 5')&&csv.includes('模拟人工核查')&&!csv.includes('000000000000000000'));
  // Same owner, platform and model in a second workbook must start with fresh notes.
  s.getCell('I2').value=-2;
  s.getCell('C6').value='=DEMO()';
  await page.locator('input[type=file]').setInputFiles({name:'模拟二.xlsx',mimeType:'application/octet-stream',buffer:await b.xlsx.writeBuffer()});
  await page.locator('#import-button').click();
  await page.waitForFunction(()=>document.querySelector('#message').textContent.includes('已导入 模拟二.xlsx'));
  await page.locator('.model-link').first().click();
  assert.equal(await page.locator('#manual').inputValue(),'');
  await page.locator('#close-detail').click();
  const note=page.locator('#models input').first();
  await note.fill('=SUM(1,2)');
  await note.press('Control+a');await note.press('Control+c');
  assert.equal(await readClip(),'=SUM(1,2)');
  await cell(0,7).click({position:{x:2,y:2}});
  await page.keyboard.press('Control+c');
  assert.equal(await readClip(),"'=SUM(1,2)");
  const nextDownload=page.waitForEvent('download');
  await page.locator('#export').click();
  const csv2=await fs.readFile(await (await nextDownload).path(),'utf8');
  assert(csv2.startsWith('\uFEFF')&&csv2.includes("'=DEMO()")&&csv2.includes("'=SUM(1,2)")&&!csv2.includes('模拟人工核查'));
  await page.locator('.jw-settings').click();await page.locator('[data-pref=theme]').selectOption('dark');await shot('taobao-dark-settings');await page.locator('[data-pref=zoom]').selectOption('125');await page.keyboard.press('Escape');
  await page.locator('.jw-settings').click();await page.locator('[data-pref=zoom]').selectOption('150');await page.keyboard.press('Escape');await shot('taobao-dark-150');
  const contrast=await page.locator('.metric').first().evaluate(card=>{
    const luminance=color=>{const rgb=color.match(/[0-9.]+/g).slice(0,3).map(v=>Number(v)/255).map(v=>v<=0.04045?v/12.92:((v+0.055)/1.055)**2.4);return rgb[0]*0.2126+rgb[1]*0.7152+rgb[2]*0.0722};
    const bg=luminance(getComputedStyle(card).backgroundColor),fg=luminance(getComputedStyle(card.querySelector('strong')).color);
    return (Math.max(bg,fg)+0.05)/(Math.min(bg,fg)+0.05);
  });assert(contrast>=4.5,'Primary KPI text contrast should reach 4.5:1');
  const review=await launch('order-review-tool');await page.goto(review);await page.locator('#sample').click();await page.waitForFunction(()=>document.querySelector('#fileName').textContent.includes('去重'));await page.locator('#view-mode').selectOption('columns');await page.locator('#branches button').first().waitFor();
  await page.setViewportSize({width:1920,height:1080});await shot('review-columns');await page.setViewportSize({width:800,height:600});await page.locator('#zoom').selectOption('175');await shot('review-narrow');await page.locator('#view-mode').selectOption('tree');assert(await page.locator('#tree').isVisible());
  const {syntheticFiles}=await import(pathToFileURL(path.resolve('tools/excel-pivot-workbench/test/fixtures.mjs')));for(const f of await syntheticFiles())await fs.writeFile(path.join(temp,f.name),f.buffer);
  const pivot=await launch('excel-pivot-workbench');await page.goto(pivot);await page.setViewportSize({width:1280,height:800});await page.locator('#sampleBtn').click();await page.locator('.file-card').first().waitFor();await shot('pivot-results');
  const marks=page.locator('button[aria-label^="未登记，点击登记"]');await marks.first().click();
  await page.locator('#migration summary').click();const down=page.waitForEvent('download');await page.locator('#migration [data-export]').click();const saved=JSON.parse(await fs.readFile(await (await down).path(),'utf8'));assert.equal(saved.version,1);assert(Object.keys(saved.values).length>0);
  const fresh=await browser.newContext();const dest=await fresh.newPage();await dest.goto(pivot);await dest.locator('#migration summary').click();
  const restore=async()=>dest.locator('#migration input').setInputFiles({name:'模拟备份.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(saved))});
  dest.on('dialog',d=>d.accept());await restore();await dest.waitForFunction(()=>document.querySelector('#migration output').textContent.includes('已新增'));
  await restore();await dest.waitForFunction(()=>document.querySelector('#migration output').textContent.includes('没有写入'));
  await dest.locator('[data-undo]').click();assert.equal(await dest.evaluate(()=>Object.keys(localStorage).filter(k=>k.startsWith('journal-file-marks')).length),0);await fresh.close();
  const stock='https://src.erp321.com/erp-web-group/erp-scm-goods/stockWmsInventoryManagement';
  await page.route('https://**/*',route=>route.fulfill({contentType:'text/html',body:'<html lang="zh"><body><h1>模拟仓储页面</h1></body></html>'}));
  await page.goto(stock);await page.addScriptTag({path:path.resolve('tools/jst-stock-query/stock-query.user.js')});await page.locator('.launcher').click();await page.locator('#jst-stock-codes').fill('0001\n0001\n0002');assert((await page.locator('small').innerText()).includes('重复 1'));await shot('stock-mock');
  assert.deepEqual(errors,[]);console.log('PASS synthetic four-tool browser workflow');
 }finally{await browser.close();for(const child of children)child.kill()}
})().catch(e=>{console.error(e);process.exitCode=1});
