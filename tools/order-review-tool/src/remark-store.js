import {object,string,strings} from './json-store.js';
export function validRules(list){
  return Array.isArray(list)&&list.every(r=>object(r)&&string(r.id)&&r.id&&string(r.name)&&r.name.trim()&&string(r.remark)&&r.remark.trim()&&!/[\r\n]/.test(r.remark)&&typeof r.enabled==='boolean'&&object(r.conditions)&&
    strings(r.conditions.productCodes)&&strings(r.conditions.platforms)&&[...r.conditions.platforms,...r.conditions.productCodes].every(x=>x.trim())&&(r.conditions.platforms.length+r.conditions.productCodes.length)>0)&&new Set(list.map(r=>r.id)).size===list.length;
}
