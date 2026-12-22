'use strict';
// The Mandarin lexicon accepts Han characters. Spell Latin identifiers and
// numeric suffixes explicitly so that Sheet1, Sheet2 and different batch IDs
// are not pronounced identically or skipped.
const letters = '诶 比 西 迪 伊 艾弗 基 艾尺 爱 杰 开 艾勒 艾姆 恩 欧 批 丘 阿尔 艾斯 踢 优 维 达不溜 艾克斯 歪 贼德'.split(' ');
const digit = '零一二三四五六七八九';
function spokenForm(value) {
  return String(value).normalize('NFKC')
    .replace(/\bsheet(?=\s*\d+\b)/ig,'工作表')
    .replace(/([0-9])\.(?=[0-9])/g,'$1点')
    .replace(/[0-9]/g,c=>digit[+c])
    .replace(/[a-z]/ig,c=>letters[c.toUpperCase().charCodeAt(0)-65])
    .replace(/\+/g,'加').replace(/&/g,'和')
    .replace(/[\s_-]+/g,' ')
    .replace(/[^\p{Script=Han} ]+/gu,'，')
    .replace(/ +/g,'').replace(/，+/g,'，').replace(/^，|，$/g,'');
}
function toWave(samples, rate) {
  const buf=Buffer.alloc(44+samples.length*2);
  buf.write('RIFF'); buf.writeUInt32LE(buf.length-8,4);
  buf.write('WAVEfmt ',8); buf.writeUInt32LE(16,16);
  buf.writeUInt16LE(1,20); buf.writeUInt16LE(1,22);
  buf.writeUInt32LE(rate,24); buf.writeUInt32LE(rate*2,28);
  buf.writeUInt16LE(2,32); buf.writeUInt16LE(16,34);
  buf.write('data',36); buf.writeUInt32LE(buf.length-44,40);
  let peak=0;
  for(const x of samples) peak=Math.max(peak,Math.abs(x));
  if (!(peak>0.003)) throw new Error('No audible speech');
  const gain = Math.min(2,0.95/peak)*32767;
  for(let i=0; i<samples.length; i++) buf.writeInt16LE(Math.round(samples[i]*gain),44+2*i);
  return buf;
}
async function run() {
  process.chdir(__dirname);
  const addon=require('./vendor/voice/sherpa-onnx.node');
  const dir='vendor/voice/';
  const vits={model:dir+'zh_CN-chaowen-medium.onnx',lexicon:dir+'lexicon.txt',tokens:dir+'tokens.txt'};
  const handle=addon.createOfflineTts({model:{vits,numThreads:2,provider:'cpu',debug:0}});
  const cache = new Map();
  function render(phrase) {
    if(cache.has(phrase)) return cache.get(phrase);
    const {samples,sampleRate} = addon.offlineTtsGenerate(handle,{text:phrase+'。',sid:0,speed:1.18});
    const wave = toWave(samples,sampleRate);
    if(cache.size>=32) cache.delete(cache.keys().next().value);
    cache.set(phrase,wave);
    return wave;
  }
  // Each line is a JSON string. Reply with length-prefixed PCM WAV chunks,
  // then a zero length. Keep model work out of the Excel process.
  const input = require('node:readline').createInterface({input:process.stdin,crlfDelay:Infinity});
  for await (const line of input) {
    const text=spokenForm(JSON.parse(line));
    if(!text) throw new Error('Empty announcement');
    let rest=text;
    while(rest) {
      let n=Math.min(64,rest.length);
      if(n<rest.length) {
        const comma=rest.lastIndexOf('，',n);
        if(comma>18) n=comma;
      }
      const wav=render(rest.slice(0,n));
      const len=Buffer.alloc(4); len.writeUInt32LE(wav.length);
      process.stdout.write(len);
      if(!process.stdout.write(wav)) await require('node:events').once(process.stdout,'drain');
      rest=rest.slice(n).replace(/^，/,'');
    }
    process.stdout.write(Buffer.alloc(4));
  }
}
if(require.main===module) run().catch(()=>{process.exitCode=1;process.stdin.destroy();});
module.exports={spokenForm,toWave};
