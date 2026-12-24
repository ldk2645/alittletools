'use strict';
const {Worker,parentPort}=require('node:worker_threads');
// Split the table by complete normalized SN, independently of which scanner sends it.
// FIFO commit in engine.js keeps the visible order deterministic across partitions.
if(parentPort){
 let index=new Map();
 parentPort.on('message',({id,entries,code})=>{
  if(entries){index=entries;parentPort.postMessage({id});}
  else parentPort.postMessage({id,source:index.get(code)||''});
 });
}
class Lookup {
 constructor(station){
  this.station=station;
  this.next=0;
  this.lanes=[];
 }
 bucket(k){
  let n=0;
  for(let i=0;i<k.length;i++)n=(Math.imul(n,31)+k.charCodeAt(i))|0;
  return (n>>>0)%this.lanes.length;
 }
 create(){
  const worker=new Worker(__filename), jobs=new Map();
  const lane={worker,failed:false};
  const fail=()=>{
   lane.failed=true;
   for(const f of jobs.values())f(undefined);
   jobs.clear();
  };
  worker.on('error',fail);worker.on('exit',fail);
  worker.on('message',({id,source})=>{jobs.get(id)?.(source);jobs.delete(id);});
  lane.ask=data=>new Promise(resolve=>{
   if(lane.failed)return resolve(undefined);
   const id=++this.next;
   jobs.set(id,resolve);
   try{worker.postMessage({id,...data});}catch{fail();}
  });
  return lane;
 }
 async sync(){
  if(!this.station.index.size){this.close();return;}
  if(!this.lanes.length){
   const count=Math.max(2,Math.min(4,require('node:os').availableParallelism()-1));
   for(let i=0;i<count;i++)this.lanes.push(this.create());
  }
  const partitions=this.lanes.map(()=>new Map());
  for(const [k,v] of this.station.index)partitions[this.bucket(k)].set(k,v);
  await Promise.all(this.lanes.map((lane,i)=>lane.ask({entries:partitions[i]})));
 }
 async find(code){
  return this.lanes[this.bucket(code)]?.ask({code});
 }
 close(){
  for(const x of this.lanes)x.worker.terminate();
  this.lanes=[];
 }
}
module.exports={Lookup};
