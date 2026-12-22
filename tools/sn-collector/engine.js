'use strict';
const {DatabaseSync} = require('node:sqlite');
const {Worker} = require('node:worker_threads');
const path = require('node:path');
const readline = require('node:readline');
const pageSize = 100;

function timestamp(d = new Date()) {
  // Persist the local wall clock as seen at input, including milliseconds.
  return new Date(+d - d.getTimezoneOffset()*60000).toISOString().slice(0,23).replace('T',' ');
}
function validate(value) {
  if (typeof value !== 'string' || /[^\x20-\x7e]/.test(value) || !value.trim())
    throw Error('请一次录入一条 SN，仅支持半角英文字母、数字和符号。');
  if (value.trim().length > 512) throw Error('SN 超过 512 位，请检查扫码枪的结束符。');
  return value.trim();
}
class Store {
  constructor(file) {
    const db = this.db = new DatabaseSync(file);
    db.exec('PRAGMA busy_timeout=5000; PRAGMA journal_mode=WAL; PRAGMA synchronous=FULL; PRAGMA foreign_keys=ON;');
    db.exec('CREATE TABLE IF NOT EXISTS batches(id INTEGER PRIMARY KEY, created TEXT NOT NULL, active INTEGER NOT NULL);'+
      'CREATE TABLE IF NOT EXISTS scans(id INTEGER PRIMARY KEY AUTOINCREMENT, batch INTEGER NOT NULL REFERENCES batches(id), sn TEXT NOT NULL, stamp TEXT NOT NULL);'+
      'CREATE INDEX IF NOT EXISTS serial ON scans(batch,sn,id); CREATE INDEX IF NOT EXISTS chronology ON scans(batch,id);');
    this.batches = db.prepare('SELECT b.*,count(s.id) AS total,count(distinct s.sn) AS uniq FROM batches b LEFT JOIN scans s ON s.batch=b.id GROUP BY b.id ORDER BY b.id DESC').all();
    this.current = this.batches.find(b=>b.active);
    if (!this.current) this.create();
    this.seen = db.prepare('SELECT 1 FROM scans WHERE batch=? AND sn=? LIMIT 1');
    this.insert = db.prepare('INSERT INTO scans(batch,sn,stamp) VALUES(?,?,?)');
    this.list = db.prepare('SELECT id,sn,stamp, EXISTS(SELECT 1 FROM scans prev WHERE prev.batch=s.batch AND prev.sn=s.sn AND prev.id<s.id) AS repeat FROM scans s WHERE batch=? ORDER BY id DESC LIMIT ? OFFSET ?');
  }
  transaction(fn) {
    this.db.exec('BEGIN IMMEDIATE');
    try { const result=fn(); this.db.exec('COMMIT'); return result; }
    catch(e) { try { this.db.exec('ROLLBACK'); } catch {} throw e; }
  }
  create() {
    if (this.current?.total===0) throw Error('当前批次还是空的，可以直接扫码。');
    const created=timestamp();
    const id=this.transaction(()=>{
      this.db.exec('UPDATE batches SET active=0 WHERE active=1');
      return this.db.prepare('INSERT INTO batches(created,active) VALUES(?,1)').run(created).lastInsertRowid;
    });
    if (this.current) this.current.active=0;
    this.current={id,created,active:1,total:0,uniq:0};
    this.batches.unshift(this.current);
  }
  select(id) {
    const next=this.batches.find(b=>b.id===id);
    if(!next) throw Error('批次不存在。');
    this.db.prepare('UPDATE batches SET active=(id=?)').run(id);
    this.current.active=0;
    this.current=next;
    next.active=1;
  }
  scan(value, at=new Date()) {
    const sn=validate(value), b=this.current, stamp=timestamp(at);
    const repeat=!!this.seen.get(b.id,sn);
    const id=this.insert.run(b.id,sn,stamp).lastInsertRowid;
    b.total++;
    if(!repeat) b.uniq++;
    return {id,sn,stamp,repeat};
  }
  remove(id) {
    const b=this.current;
    const last=this.transaction(()=>{
      const row=this.db.prepare('DELETE FROM scans WHERE batch=? AND id=? RETURNING sn').get(b.id,id);
      if (!row) throw Error('记录不存在，请刷新。');
      return !this.seen.get(b.id,row.sn);
    });
    b.total--;
    if(last) b.uniq--;
  }
  page(n=1) {
    const pages=Math.max(1, Math.ceil(this.current.total/pageSize));
    const page=Math.min(pages, Math.max(1,Number.isSafeInteger(n)?n:1));
    return {type:'state',batches:this.batches,current:this.current,page,pages,pageSize,
      rows:this.list.all(this.current.id,pageSize,(page-1)*pageSize)};
  }
}
function run(file) {
  const send=obj=>process.stdout.write(JSON.stringify(obj)+'\n');
  let db, exporting=false;
  const lines=readline.createInterface({input:process.stdin,crlfDelay:Infinity});
  lines.on('line',line=>{
    let m;
    try {
      m=JSON.parse(line);
      if(!db) db=new Store(file);
      switch(m.action) {
        case 'status': break;
        case 'scan': {
          const row=db.scan(m.code,new Date(m.at));
          return send({type:'saved',row,current:db.current});
        }
        case 'new': db.create(); break;
        case 'select': db.select(m.id); break;
        case 'remove':
          if(exporting) throw Error('请等待导出完成。');
          db.remove(m.id); break;
        case 'export': {
          if(exporting) throw Error('正在导出。');
          const batch=m.all ? 0 : db.current.id;
          const last=db.db.prepare('SELECT max(id) AS id FROM scans').get().id;
          const worker=new Worker(path.join(__dirname,'export.js'),{workerData:{
            file,last,batch,folder:m.folder,name:m.name,staging:m.staging
          }});
          exporting=true;
          let result;
          worker.on('message',data=>{ result=data; });
          worker.on('error',()=>{ result=null; });
          worker.on('exit',code=>{
            exporting=false;
            send(code===0 && result ? result : {type:'exported',message:'导出未完成，请检查可用内存和磁盘空间。'});
          });
          return;
        }
        default: throw Error('未知操作。');
      }
      send(db.page(m.page));
    } catch (e) {
      const message=e.code ? '无法读写本地记录，请检查磁盘空间和文件权限。' : e.message;
      send({type:!db?'fatal':m?.action==='export'?'exported':'error',action:m?.action,message,code:m?.code});
    }
  });
  lines.on('close',()=>db?.db.close());
}
if(require.main===module) run(path.join(process.env.SN_DATA,'records.sqlite'));
module.exports={Store,timestamp,validate};
