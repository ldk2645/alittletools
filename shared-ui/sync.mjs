import {readFile,writeFile} from 'node:fs/promises';
const readText=async file=>(await readFile(file,'utf8')).replace(/\r\n/g,'\n');
const base=new URL('./',import.meta.url);
const css=(await Promise.all(['tokens','base','components','table','layout'].map(n=>readText(new URL(n+'.css',base))))).join('\n');
const js=await readText(new URL('preferences.js',base));
for(const tool of ['excel-pivot-workbench','order-review-tool','taobao-performance']){
  for(const [name,value] of [['journal.css',css],['journal.js',js]]){
    const file=new URL('../tools/'+tool+'/public/'+name,base);
    if(process.argv.includes('--check')){if(await readText(file)!==value)throw Error('Run node shared-ui/sync.mjs: '+name)}
    else await writeFile(file,value);
  }
}
const file=new URL('../tools/jst-stock-query/stock-query.user.js',base),script=await readText(file);
const tokens=(await readText(new URL('tokens.css',base))).replace(':root,:host',':host');
const updated=script.replace(/\/\* journal:start \*\/[\s\S]*?\/\* journal:end \*\//,'/* journal:start */'+tokens+'/* journal:end */');
if(process.argv.includes('--check')){if(updated!==script)throw Error('Update stock query tokens')}else await writeFile(file,updated);
