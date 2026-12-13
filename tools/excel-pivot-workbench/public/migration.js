// Only explicit mark keys are portable. Cookies, local storage of other apps and server JSON are outside this format.
const box=document.querySelector('#migration'), status=box.querySelector('output');
const supported=k=>typeof k==='string'&&k.length<65536&&/^(journal-file-marks-v2|journal-marks-v1):/.test(k);
function snapshot(){return Object.fromEntries(Object.keys(localStorage).filter(supported).map(k=>[k,localStorage.getItem(k)]))}
function download(values){const a=document.createElement('a'),u=URL.createObjectURL(new Blob([JSON.stringify({format:'journal.pivot.marks',version:1,values})],{type:'application/json'}));a.href=u;a.download='透视登记-'+Date.now()+'.json';a.click();setTimeout(()=>URL.revokeObjectURL(u),1000)}
function validate(data){
  if(data?.format!=='journal.pivot.marks'||data.version!==1||!data.values||Array.isArray(data.values)||typeof data.values!=='object')throw Error('不支持的备份格式');
  for(const [key,value] of Object.entries(data.values)){
    if(!supported(key)||typeof value!=='string')throw Error('不支持的存储键');
    const marks=JSON.parse(value);if(!marks||typeof marks!=='object'||Array.isArray(marks))throw Error('登记结构无效');
    for(const mark of Object.values(marks))if(!mark||typeof mark!=='object'||Object.keys(mark).some(k=>!['status','note'].includes(k))||!['registered','none',undefined].includes(mark.status)||typeof (mark.note??'')!=='string')throw Error('无效的登记状态或备注');
  }return data.values;
}
let added=new Map();
box.querySelector('[data-export]').onclick=()=>{try{download(snapshot());status.textContent='已生成登记备份'}catch{status.textContent='无法读取登记数据'}};
box.querySelector('input').onchange=async e=>{
 const f=e.target.files[0];e.target.value='';if(!f)return;
 const batch=new Map();
 try{if(f.size>10*1024*1024)throw Error('备份超过 10 MB');const entries=Object.entries(validate(JSON.parse(await f.text())));
 const fresh=entries.filter(([k])=>localStorage.getItem(k)===null);
 if(!fresh.length){status.textContent='所有键均已存在，本次没有写入';return}
 if(!confirm('将新增 '+fresh.length+' 个登记集合；跳过 '+(entries.length-fresh.length)+' 个已有集合。继续前将下载本地备份。'))return;
 download(snapshot());for(const [k,v] of fresh){if(localStorage.getItem(k)!==null)continue;localStorage.setItem(k,v);batch.set(k,v)}added=batch;
 status.textContent='已新增 '+batch.size+' 个集合。请重新导入业务文件查看。';
 }catch(err){for(const [k,v] of batch)if(localStorage.getItem(k)===v)localStorage.removeItem(k);status.textContent='导入失败：'+err.message}
};
box.querySelector('[data-undo]').onclick=()=>{let n=0;for(const [k,v] of added)if(localStorage.getItem(k)===v){localStorage.removeItem(k);n++}added.clear();status.textContent='已撤回 '+n+' 个未被编辑的新增集合。'};
