import {readFile,writeFile} from 'node:fs/promises';
const base=new URL('./',import.meta.url);
const css=(await Promise.all(['tokens','base','components','table','layout'].map(n=>readFile(new URL(n+'.css',base),'utf8')))).join('\n');
const js=await readFile(new URL('preferences.js',base),'utf8');
for(const tool of ['excel-pivot-workbench','order-review-tool','taobao-performance']){
  for(const [name,value] of [['journal.css',css],['journal.js',js]]){
    const file=new URL('../tools/'+tool+'/public/'+name,base);
    if(process.argv.includes('--check')){if(await readFile(file,'utf8')!==value)throw Error('Run node shared-ui/sync.mjs: '+name)}
    else await writeFile(file,value);
  }
}
const file=new URL('../tools/jst-stock-query/stock-query.user.js',base),script=await readFile(file,'utf8');
const tokens=(await readFile(new URL('tokens.css',base),'utf8')).replace(':root,:host',':host');
const updated=script.replace(/\/\* journal:start \*\/[\s\S]*?\/\* journal:end \*\//,'/* journal:start */'+tokens+'/* journal:end */');
if(process.argv.includes('--check')){if(updated!==script)throw Error('Update stock query tokens')}else await writeFile(file,updated);
