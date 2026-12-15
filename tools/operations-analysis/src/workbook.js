import {createHash} from 'node:crypto';
import {posix} from 'node:path';
import {StringDecoder} from 'node:string_decoder';
import {Readable} from 'node:stream';
import JSZip from 'jszip';
import {SaxesParser} from 'saxes';
import Encryptor from 'xlsx-populate/lib/Encryptor.js';

export class InputError extends Error {
  constructor(message, password=false) { super(message); this.password=password; }
}
const fail = message => {throw new InputError(message)};
const labels={
  date:['日期','业务日期','统计日期'],owner:['四级经营者'],platform:['平台'],shop:['店铺','店铺名称'],
  name:['商品名称','型号','SPU名称'],spec:['规格','商品规格','规格名称'],sku:['编码','商品编码','SKU编码','SKU'],
  type:['订单标识'],q:['销量','销量(件)'],s:['销售额(元)','销售额'],profit:['部门毛利','部门毛利(元)']
};
const required=['date','owner','platform','name','sku','type','q','s'];
const clean=x=>String(x??'').trim();
const normalize=x=>clean(x).normalize('NFKC').replace(/\s/g,'').toUpperCase();
const day=86400000;
export function calendar(value, is1904=false) {
  const raw=clean(value);
  if (/^\d{4,5}(?:\.\d+)?$/.test(raw)){
    const iso=new Date((Math.floor(+raw)-(is1904?24107:25569))*day).toISOString().slice(0,10);
    return iso;
  }
  const m=raw.match(/^(\d{4})[-./年]?(\d{1,2})[-./月]?(\d{1,2})日?(?:[ T]\d{1,2}:\d{2}.*)?$/);
  if(!m)return null;
  const d=new Date(Date.UTC(+m[1],+m[2]-1,+m[3]));
  return d.getUTCFullYear()===+m[1] && d.getUTCMonth()+1===+m[2] && d.getUTCDate()===+m[3] ? d.toISOString().slice(0,10):null;
}

// The report records whole units. Retain four decimals in yuan until presentation.
function number(text,field,line) {
  const v=clean(text).normalize('NFKC');
  if(!v && field==='profit')return null;
  if(['—','-'].includes(v))return 0;
  const x=Number(v.replace(/,/g,''))*(field==='q'?1:10000);
  if(!/^[+-]?(?:\d+|\d{1,3}(?:,\d{3})+)(?:\.\d*)?(?:e[+-]?\d+)?$/i.test(v) ||
     !Number.isSafeInteger(Math.round(x)) || Math.abs(x-Math.round(x))>0.00001)
    fail('第 '+line+' 行「'+labels[field][0]+'」为空或数值格式异常，请检查源表。');
  return Math.round(x);
}

const orderFields={id:'内部订单号',shop:'店铺名称',platform:'平台站点',date:'付款日期',status:'状态',sku:'商品编码',name:'商品名称',spec:'颜色及规格',q:'数量',s:'商品金额',gift:'是否赠品'};
export function excludeOrder(status,gift,paid){
  if(/取消|作废|关闭|退货|退款/.test(status))return '取消或关闭';
  if(/^(是|1|true|赠品)$/i.test(gift))return '赠品';
  if(!paid||/未付款|待付款|待支付|未支付/.test(status))return '未付款或缺付款日期';
  if(!['已付款待审核','已付款','待审核','已审核','待发货','发货中','已发货','已完成','交易成功','已签收'].includes(status))return '异常或未识别状态';
  if(!['否','0','false',''].includes(gift.toLowerCase()))return '赠品标识不明';
  return '';
}
function makeCollector(is1904) {
  let orders=false;
  const skipped={};
  const head=new Map(), groups=new Map(), warnings=new Set();
  let fields={}, columns, count=0;
  function row(data,n) {
    if (!data.size) return;
    if(!columns && n<=24){
      const header=new Map([...data].map(([k,v])=>[normalize(v),k]));
      if(Object.values(orderFields).every(v=>header.has(v))){
        orders=true;
        fields=Object.fromEntries(Object.entries(orderFields).map(([k,v])=>[k,header.get(v)]));
        columns=new Set(Object.values(fields));
        return;
      }
    }
    if(!columns){
      if(n>24)return;
      const looksLikeData=fields.date && (calendar(data.get(fields.date),is1904) ||
        (fields.q && /^[+-]?\d/.test(clean(data.get(fields.q)))) ||
        (fields.type && /订单|调整列/.test(clean(data.get(fields.type))) && clean(data.get(fields.type))!=='订单标识'));
      if(!looksLikeData){
        for(const [col,v] of data) {
          const t=normalize(v);
          if(t && !head.has(t))head.set(t,col);
        }
        for(const [key,options] of Object.entries(labels))
          fields[key]=options.map(x=>head.get(x)).find(Boolean);
        return;
      }
      if(!required.every(k=>fields[k]))return;
      columns=new Set(Object.values(fields).filter(Boolean));
    }
    const val=k=>clean(data.get(fields[k]));
    if(![...data.values()].some(clean))return;
    if(orders){
      if(!val('id')&&!val('sku'))return;
      const reason=excludeOrder(val('status'),val('gift'),val('date'));
      if(reason){skipped[reason]=(skipped[reason]||0)+1;return}
    }
    if(['小计','合计','总计'].includes(val('date'))){warnings.add('已排除日期列标为合计或小计的行');return;}
    const date=calendar(val('date'),is1904);
    if(!date)fail('第 '+n+' 行日期缺失或无效，无法分配到具体日期。');
    const owner=orders?'订单明细':val('owner'),type=orders?'正向订单':val('type');
    const [platform,shop,name,spec,sku]=['platform','shop','name','spec','sku'].map(val);
    if(!sku || !name)fail('第 '+n+' 行缺少商品编码或名称，请补齐后重试。');
    if(!owner||!platform)warnings.add('缺少经营者或平台的行归到“未标注”');
    if(!shop)warnings.add('缺少店铺的行归到“未标注”');
    const q=number(val('q'),'q',n),s=number(val('s'),'s',n),profit=orders?null:number(val('profit'),'profit',n);
    if(orders&&(q<=0||s<0))fail('第 '+n+' 行数量或商品金额异常，请核对订单。');
    if(!orders&&profit===null)warnings.add('部门毛利有缺失，涉及的合计显示为 —');
    if(!['正向订单','逆向订单','调整列'].includes(type))warnings.add('未识别的订单标识归到其他调整，仍计入净额');
    const key=JSON.stringify([date,owner,platform,shop]);
    if(!groups.has(key))groups.set(key,{key,date,owner:owner||'未标注',platform:platform||'未标注',shop:shop||'未标注',rows:new Map(),count:0});
    const g=groups.get(key);
    const k=JSON.stringify([sku,name,spec]);
    if(!g.rows.has(k))g.rows.set(k,{sku,name,spec,q:0,s:0,fq:0,fs:0,rq:0,rs:0,returns:0,profit:0,lines:0});
    const item=g.rows.get(k);
    item.q+=q;item.s+=s;item.lines++;
    if(type==='正向订单'){item.fq+=q;item.fs+=s;}
    if(type==='逆向订单'){item.returns+=Math.abs(q);item.rq+=q;item.rs+=s;}
    item.profit=profit===null||item.profit===null?null:item.profit+profit;
    count++;g.count++;
  }
  function finish(){
    if(orders&&!count)fail('订单表没有可统计的已付款商品，请检查订单状态、付款日期和赠品标识。');
    if(!count)return null;
    for(const g of groups.values()){
      g.rows=[...g.rows.values()];
      const sorted=g.rows.map(r=>JSON.stringify(r)).sort();
      g.hash=createHash('sha256').update(JSON.stringify(sorted)).digest('hex');
    }
    return {orders,skipped,groups:[...groups.values()],count,warnings:[...warnings]};
  }
  return {row,finish,get columns(){return columns}};
}

// Stream worksheet parts. Ignore drawings, external links, embedded code and formulas without cached values.
async function xml(entry,handlers,budget) {
  if(!entry)fail('工作簿缺少必要的数据文件。');
  const parser=new SaxesParser();
  parser.on('doctype',()=>fail('工作簿包含不支持的 XML 声明。'));
  for(const [k,handler] of Object.entries(handlers))parser.on(k,handler);
  const decoder=new StringDecoder('utf8');
  for await(const bytes of new Readable().wrap(entry.nodeStream('nodebuffer'))){
    budget.left-=bytes.length;
    if(budget.left<0)fail('解压数据超过 512 MB，请按日期拆分导入。');
    parser.write(decoder.write(bytes));
  }
  parser.write(decoder.end()).close();
}
function tag(node){const n=node.name;return n.includes(':')?n.split(':').at(-1):n}
async function strings(entry,budget) {
  const items=[];
  let inText=false,value='';
  if(entry)await xml(entry,{
    opentag(n){if(tag(n)==='si')value='';if(tag(n)==='t')inText=true},
    text(t){if(inText)value+=t},
    cdata(t){if(inText)value+=t},
    closetag(n){if(tag(n)==='t')inText=false;if(tag(n)==='si')items.push(value)}
  },budget);
  return items;
}

async function sheet(entry,sst,mode,budget){
  const collector=makeCollector(mode);
  let row,idx=0,key='',kind='',value='',capturing=false;
  await xml(entry,{
    opentag(n){
      const t=tag(n);
      if(t==='row'){row=new Map();idx=Number(n.attributes.r)||idx+1}
      if(!row)return;
      if(t==='c'){
        key=(n.attributes.r||'').replace(/\d+$/,'');
        if(collector.columns && !collector.columns.has(key))key='';
        kind=n.attributes.t;value='';
      }
      if(key && (t==='t'||t==='v'))capturing=true;
    },
    text(t){if(capturing)value+=t},
    cdata(t){if(capturing)value+=t},
    closetag(n){
      const t=tag(n);
      if(t==='t'||t==='v')capturing=false;
      if(t==='c'&&key){
        if(kind==='s'&&value!=='')value=sst[Number(value)]??'';
        if(value!=='')row.set(key,value);
        key='';
      }
      if(t==='row'){collector.row(row,idx);row=null}
    }
  },budget);
  return collector.finish();
}

export async function readWorkbook(bytes,password='') {
  const locked=bytes.subarray(0,8).toString('hex')==='d0cf11e0a1b11ae1';
  if(locked){
    if(!password)throw new InputError('需要工作簿打开密码。',true);
    try{
      bytes=await new Encryptor().decryptAsync(bytes,password);
      if(bytes.readUInt32LE(0)!==0x04034b50)throw new Error();
    }catch{throw new InputError('打开失败，请核对密码及 .xlsx 加密格式。',true)}
  }
  try{
    const zip=await JSZip.loadAsync(bytes);
    const budget={left:512*1024*1024};
    const ids=[],targets=new Map();
    let mode=false;
    await xml(zip.file('xl/workbook.xml'),{opentag(n){
      if(tag(n)==='workbookPr')mode=['1','true'].includes(n.attributes.date1904);
      if(tag(n)==='sheet')ids.push(n.attributes['r:id']);
    }},budget);
    await xml(zip.file('xl/_rels/workbook.xml.rels'),{opentag(n){
      const {Id,Target,Type}=n.attributes;
      if(Type?.endsWith('/worksheet'))targets.set(Id,posix.resolve('/xl',Target).slice(1));
    }},budget);
    const sst=await strings(zip.file('xl/sharedStrings.xml'),budget);
    let report;
    for(const id of ids){
      if(!targets.has(id))continue;
      const part=await sheet(zip.file(targets.get(id)),sst,mode,budget);
      if(!part)continue;
      if(report)fail('同一文件有多个明细页，请拆成独立文件后导入，以便核查重复范围。');
      report=part;
    }
    if(!report)fail('未识别绩效明细或订单表。订单表需含内部订单号、店铺名称、平台站点、付款日期、状态、商品编码、商品名称、颜色及规格、数量、商品金额和是否赠品。');
    return report;
  }catch(e){
    if(e instanceof InputError)throw e; if(process.env.DEBUG_IMPORT)console.error(e);
    throw new InputError('无法读取工作簿，请检查 .xlsx 文件是否完整。');
  }
}


