import {object,strings,string} from './json-store.js';
import {modes} from './group-engine.js';
function filter(f){return object(f)&&Object.entries(f).every(([k,v])=>['platform','productCode'].includes(k)?strings(v):k==='subsidy'?strings(v)&&v.every(s=>['国补','非国补'].includes(s)):['tags','productName','orderId'].includes(k)&&string(v));}
function scopeKey(key) {
  try {
    const p = JSON.parse(key);
    return Array.isArray(p) && JSON.stringify(p) === key && ['国补','非国补'].includes(p[0]) &&
      (p.length === 1 || p.length === 3 && ['platform','family'].includes(p[1]) && string(p[2]));
  } catch { return false; }
}
const codeList = list => strings(list) && new Set(list).size === list.length;
export function validView(v){
  if(!object(v)||!filter(v.global)||!object(v.local)||!object(v.modes)||!object(v.expanded))return false;
  if(v.collection!==undefined && !codeList(v.collection)) return false;
  if(v.collections!==undefined && (!object(v.collections) ||
    !Object.entries(v.collections).every(([key,list])=>scopeKey(key) && codeList(list)))) return false;
  return ['国补','非国补'].every(s=>Object.hasOwn(modes,v.modes[s])) &&
  Object.entries(v.local).every(([key,f])=>scopeKey(key) && filter(f)) &&
  Object.values(v.expanded).every(x=>typeof x==='boolean');
}
