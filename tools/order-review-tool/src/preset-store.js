import {validView} from './view-preferences.js';
export const validPresets=list=>Array.isArray(list)&&list.every(p=>p&&typeof p.id==='string'&&typeof p.name==='string'&&p.name.trim()&&validView(p.view))&&new Set(list.map(p=>p.id)).size===list.length;
