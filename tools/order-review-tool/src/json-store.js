import {readFile,mkdir,writeFile,rename,rm} from 'node:fs/promises';
import path from 'node:path';
import {randomUUID} from 'node:crypto';
import {fail} from './workbook-zip.js';
export const object=v=>v!==null&&typeof v==='object'&&!Array.isArray(v);
export const string=v=>typeof v==='string';
export const strings=v=>Array.isArray(v)&&v.every(string);
export function store(file,initial,validate) {
  let queue=Promise.resolve();
  async function read(){
    try {
      const doc=JSON.parse(await readFile(file,'utf8'));
      if(doc.version!==1 || !Number.isSafeInteger(doc.revision)||!validate(doc.value)) throw Error();
      return doc;
    } catch(e){if(e.code==='ENOENT') return {version:1,revision:0,value:initial()}; throw fail('本地配置读取失败，请检查 '+path.basename(file)+' 后重试。',409);}
  }
  return {async get(){await queue;return read();}, put(revision,value){
    const job=queue.then(async()=>{
      if(!validate(value)) throw fail('配置格式或内容无效，请检查输入。');
      const old=await read();
      if(old.revision!==revision) throw fail('配置已在其他窗口修改，请刷新页面后再操作。',409);
      const next={version:1,revision:revision+1,value},temp=file+'.'+randomUUID()+'.tmp';
      try{await mkdir(path.dirname(file),{recursive:true});await writeFile(temp,JSON.stringify(next,null,2));await rename(temp,file);}
      catch{await rm(temp,{force:true}).catch(()=>{});throw fail('保存失败，请检查目录写权限。',409);}
      return next;
    });
    queue=job.catch(()=>{});return job;
  }};
}
