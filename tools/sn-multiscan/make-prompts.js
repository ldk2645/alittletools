// Regenerate the two embedded prompts using the existing NL offline voice.
const fs=require('node:fs'), path=require('node:path'), cp=require('node:child_process');
const engine=path.resolve(__dirname,'../excel-sn-workbench/offline-voice.js');
const prompts={missing:'表中未找到', repeat:'重复扫码'};
const raw=cp.execFileSync(process.execPath,[engine],{
 input:Object.values(prompts).map(x=>JSON.stringify(x)+'\n').join(''),maxBuffer:2000000
});
let pos=0;
for(const name of Object.keys(prompts)){
 const length=raw.readUInt32LE(pos);pos+=4;
 const wav=raw.subarray(pos,pos+length);pos+=length;
 if(wav.toString('ascii',0,4)!=='RIFF'||raw.readUInt32LE(pos)!==0)throw Error('Invalid audio');
 pos+=4;
 fs.writeFileSync(path.join(__dirname,name+'.wav'),wav);
 console.log(name,wav.length,(wav.length-44)/wav.readUInt32LE(28));
}
