'use strict';
const fs = require('node:fs'), path = require('node:path'), zlib = require('node:zlib');
const crypto = require('node:crypto'), cp = require('node:child_process');
process.chdir(__dirname);
fs.mkdirSync('build',{recursive:true});
const out = process.argv.includes('--stage') ? path.resolve('build','release') : path.resolve('..','串码核验工作台_EXE交付');
fs.mkdirSync(out,{recursive:true});
const program = path.join(out,'Excel串码核验工作台.exe');
if (process.platform !== 'win32' || process.arch !== 'x64') throw Error('Use Windows x64 Node.js');
const read = file => fs.readFileSync(file,'utf8');
const hash = bytes => crypto.createHash('sha256').update(bytes).digest('hex').toUpperCase();
const args = ['/nologo','/target:winexe','/platform:x64','/optimize+','/codepage:65001','/win32manifest:app.manifest','/win32icon:build/scan.ico','/out:'+program,
  ...['System.Windows.Forms','System.Drawing','System.Web.Extensions','System.IO.Compression',
    'vendor/Microsoft.Web.WebView2.Core','vendor/Microsoft.Web.WebView2.WinForms'].map(r=>'/reference:'+r+'.dll')];
const install = [];
function component(name,file) {
  const bytes = fs.readFileSync(file);
  const sha = hash(bytes);
  const compressed = 'build/'+sha+'.gz';
  if (!fs.existsSync(compressed)) fs.writeFileSync(compressed,zlib.gzipSync(bytes,{level:6}));
  args.push('/resource:'+path.normalize(compressed)+','+name);
  install.push('Unpack("'+name+'","'+sha+'");');
}
const compiler=path.join(process.env.SystemRoot,'Microsoft.NET/Framework64/v4.0.30319/csc.exe');
cp.execFileSync(compiler,['/nologo','/utf8output','/target:exe','/platform:x64','/codepage:65001','/optimize+',
  '/reference:System.Web.Extensions.dll','/reference:System.IO.Compression.dll','/reference:System.Xml.Linq.dll',
  '/out:build\\AppendSN.exe','AppendSN.cs'],{stdio:'inherit'});
component('AppendSN.exe','build/AppendSN.exe');
component('export.js','export.js');
component('node.exe',process.execPath);
component('Node-LICENSE.txt',path.join(path.dirname(process.execPath),'LICENSE'));
component('engine.js','engine.js');
component('offline-voice.js','offline-voice.js');
for (const name of ['sherpa-onnx.node','sherpa-onnx-c-api.dll','onnxruntime.dll','onnxruntime_providers_shared.dll',
  'lexicon.txt','tokens.txt','zh_CN-chaowen-medium.onnx','MODEL_CARD','sherpa-LICENSE.txt','onnx-LICENSE.txt',
  'onnx-third-party-LICENSE.txt','NOTICE.txt']) component('vendor/voice/'+name,'vendor/voice/'+name);
for (const file of ['Microsoft.Web.WebView2.Core.dll','Microsoft.Web.WebView2.WinForms.dll',
  'WebView2Loader.dll','exceljs.min.js','WebView2-LICENSE.txt','ExcelJS-LICENSE.txt']) component('vendor/'+file,'vendor/'+file);
const version = hash(install.join('\n')).slice(0,14);
fs.writeFileSync('build/Install.cs','internal static partial class Startup {static void Install(){ Runtime=System.IO.Path.Combine(Root,"runtime-'+version+'");\n'+install.join('\n')+'}}');
fs.writeFileSync('build/index.html',read('index.html').replace('/*CSS*/',()=>read('style.css')).replace('/*JS*/',()=>read('app.js')));
args.push('/resource:build/index.html,index.html','/resource:test-ui.js,test-ui','Desktop.cs','VoiceQueue.cs','build/Install.cs');
// 32-bit Windows icon, drawn in the same green as the scan control.
const size=64, ico=Buffer.alloc(62+size*size*4+size*size/8);
ico.writeUInt16LE(1,2);ico.writeUInt16LE(1,4);ico[6]=ico[7]=size;
ico.writeUInt16LE(1,10);ico.writeUInt16LE(32,12);ico.writeUInt32LE(ico.length-22,14);ico.writeUInt32LE(22,18);
ico.writeUInt32LE(40,22);ico.writeUInt32LE(size,26);ico.writeUInt32LE(2*size,30);ico.writeUInt16LE(1,34);ico.writeUInt16LE(32,36);
for(let y=0;y<size;y++) for(let x=0;x<size;x++){
  const u=Math.min(63-x,x), v=Math.min(63-y,y);
  if(Math.hypot(Math.max(0,12-u),Math.max(0,12-v))>12)continue;
  const white=u>=10&&v>=10&&u<23&&v<23&&(u<14||v<14)||v>=21&&((u>=19&&u<22)||(u>=25&&u<30));
  ico.writeUInt32LE(white ? 0xffffffff : 0xff217346,62+4*((63-y)*64+x));
}
fs.writeFileSync('build/scan.ico',ico);
const options = args.map(x => x.startsWith('/resource:') ? x : x[0]+x.slice(1).replaceAll('/','\\'));
cp.execFileSync(compiler,['/utf8output',...options],{stdio:'inherit'});
fs.writeFileSync(path.join(out,'SHA256.txt'),hash(fs.readFileSync(program))+'  '+path.basename(program)+'\r\n');
console.log(program,fs.statSync(program).size,'runtime-'+version);
