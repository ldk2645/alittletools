import {mkdir,readFile,rename,writeFile,unlink} from 'node:fs/promises';
import {join} from 'node:path';
import {homedir} from 'node:os';
import {randomUUID} from 'node:crypto';
const dir=process.env.TAOBAO_UI_DIR||join(process.env.LOCALAPPDATA||homedir(),'TbPerf');
const path=join(dir,'appearance-v1.json');
const options={theme:['light','dark','system'],density:['compact','standard','comfortable'],zoom:['auto','100','125','150','175']};
function valid(v){return v?.version===1&&Object.entries(options).every(([k,list])=>list.includes(v[k]))}
export async function preferences(req){
 if(req.method==='GET'){try{const v=JSON.parse(await readFile(path,'utf8'));return valid(v)?v:null}catch{return null}}
 let body='';for await(const chunk of req){body+=chunk;if(body.length>512)throw Error('设置过长')}
 const v=JSON.parse(body);if(!valid(v))throw Error('无效的显示设置');
 const safe={version:1,theme:v.theme,density:v.density,zoom:v.zoom},tmp=path+'.'+randomUUID()+'.tmp';
 await mkdir(dir,{recursive:true});
 try{await writeFile(tmp,JSON.stringify(safe));await rename(tmp,path)}finally{await unlink(tmp).catch(()=>{})}
 return safe;
}
