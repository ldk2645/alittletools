import {modes} from '/engine/group-engine.js';
import {select,label,safe} from './dom.js';
export function groupControl(value,change){const s=select(Object.entries(modes),value);s.onchange=()=>safe(()=>change(s.value));return label('分组 ',s);}
