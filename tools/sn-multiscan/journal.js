'use strict';
const fs=require('node:fs'),path=require('node:path');
const time=(d=new Date())=>new Date(+d-d.getTimezoneOffset()*60000).toISOString().replace('T',' ').slice(0,23);
class Journal {
 constructor(folders){
  this.folders=folders; this.index=0;this.dir='';this.failed=false;
 }
 write(event){
  const now=time(), line=JSON.stringify({written:now,...event})+'\r\n';
  for(let n=0;n<this.folders.length;n++){
   const i=(this.index+n)%this.folders.length, dir=this.folders[i];
   try{
    fs.mkdirSync(dir,{recursive:true});
    fs.appendFileSync(path.join(dir,now.slice(0,10)+'.jsonl'),line,{encoding:'utf8',flush:true});
    this.index=i;this.dir=dir;this.failed=false;return;
   }catch(e){this.reason=e.code||'IO';}
  }
  this.failed=true;this.dir='';
 }
 status(){return {dir:this.dir,backup:this.index!==0,failed:this.failed};}
}
module.exports={Journal,time};
