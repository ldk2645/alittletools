import {fmt,short,show} from './model.js';

const el=id=>document.getElementById(id);
const colors=['#09815d','#4f70cf','#db8a32','#8a65bc','#069da8'];
const font='"Segoe UI","Microsoft YaHei UI",sans-serif';
const text='#546970';
const base={
  color:colors,textStyle:{fontFamily:font,color:text,fontSize:12},animation:false,
  tooltip:{trigger:'axis',renderMode:'richText',confine:true,backgroundColor:'#ffffff',axisPointer:{type:'shadow',shadowStyle:{color:'#54987c0c'}}},
  legend:{type:'scroll',top:4,left:'center',itemGap:17,itemWidth:12,itemHeight:9,textStyle:{color:text,fontFamily:font,fontSize:12},icon:'roundRect'}
};
const grid={show:true,lineStyle:{color:'#e6ece9',type:'dashed'}};
const valAxis={type:'value',axisLabel:{color:text,formatter:n=>Math.abs(n)>=10000?Number((n/10000).toFixed(2))+'万':fmt(n,Number.isInteger(n)?0:1)},splitLine:grid};
const catAxis={type:'category',axisTick:{show:false},axisLine:{show:false},axisLabel:{color:text,margin:13}};
let orderMode=false;
const label=k=>orderMode?(k==='s'?'商品金额':'订单销量'):k==='s'?'净销售额':'净销量';
const unit=k=>k==='s'?'元':'件';
const scale=(x,k)=>x==null?null:x/(k==='s'?10000:1);
const styles=k=>({valueFormatter:n=>n==null?'未覆盖':fmt(n,k==='s'?2:0)+' '+unit(k)});
const wrap=(s,n)=>s.length>n?s.slice(0,n-1)+'…':s;
function compact(r,dim){
  const name=r.name.replace(/^米家/,'').replace('小米全效空气净化器','净化器');
  if(dim==='spu')return name;
  return name+' / '+(r.spec?r.spec.replace(/-\d+(-\d+)?$/,''):r.sku.slice(-6));
}
function names(rows,dim){
  const vals=rows.map(r=>compact(r,dim));
  return vals.map((s,i)=>vals.indexOf(s)===vals.lastIndexOf(s)?s:s+' '+rows[i].key.slice(-6));
}
function instance(id) {
  const dom=el(id);
  let chart=echarts.getInstanceByDom(dom);
  if(!chart){
    chart=echarts.init(dom,null,{renderer:'svg'});
    const resize=new ResizeObserver(()=>{if(dom.clientWidth&&dom.clientHeight)chart.resize()});
    resize.observe(dom);
    chart.on('dispose',()=>resize.disconnect());
    chart.disconnectObserver=()=>resize.disconnect();
  }
  return chart;
}
export function dispose(id){
  const chart=el(id)&&echarts.getInstanceByDom(el(id));
  if(chart){chart.disconnectObserver();chart.dispose()}
}
function plot(id,ds,series,k,type){
  const more=ds.length>25;
  const chart=instance(id);
  const small=ds.length<=5&&(series.length===1||ds.length<=3&&series.length<=3&&chart.getWidth()>=465);
  const decimal=k==='s'?2:0;
  const labelWidth=Math.max(85,Math.min(230,Math.floor(chart.getWidth()/Math.min(series.length,3))-35));
  chart.setOption({...base,
    grid:{left:15,right:26,top:52,bottom:more?56:14,containLabel:true},
    legend:{...base.legend,formatter:s=>wrap(s,Math.floor(labelWidth/11))},
    tooltip:{...base.tooltip,...styles(k)},
    xAxis:{...catAxis,data:ds,axisLabel:{...catAxis.axisLabel,formatter:d=>ds[0].slice(0,4)===ds.at(-1).slice(0,4)?short(d):d,hideOverlap:true}},
    yAxis:{...valAxis,minInterval:k==='q'?1:0.01},
    dataZoom:more?[{type:'slider',height:17,bottom:6,brushSelect:false,borderColor:'#dbe7e1',fillerColor:'#09815d21'}]:[],
    series:series.map(({name,values},i)=>({
      name,type,data:values.map(x=>scale(x,k)),barMaxWidth:50,connectNulls:false,
      lineStyle:{width:2.6},symbol:'circle',symbolSize:ds.length>28?5:8,
      areaStyle:type==='line'&&series.length===1?{color:new echarts.graphic.LinearGradient(0,0,0,1,[{offset:0,color:'#09815d39'},{offset:1,color:'#09815d01'}])}:undefined,
      itemStyle:type==='bar'?{borderRadius:[4,4,0,0]}:{borderColor:'white',borderWidth:1.5},
      label:{show:small,position:'top',distance:7,color:'#304f50',fontWeight:600,backgroundColor:'#ffffffed',borderRadius:3,padding:[1,3],formatter:p=>fmt(p.value,decimal)},labelLayout:{hideOverlap:true},
      emphasis:{focus:'series'}
    }))
  },true);
  chart.off('click');
  return chart;
}

function rankChart(id,rows,v,k,mode,compare,onProduct,vertical=false){
  const chart=instance(id);
  const data=r=>v.canNow?r.now:r.cum;
  const dateTitle=ds=>ds.length===1?short(ds[0]):short(ds[0])+'–'+short(ds.at(-1));
  const desc=mode!=='size'&&compare;
  const weight=r=>desc?(mode==='up'?1:-1)*r.delta[k]:Math.max(Math.abs(data(r)[k]),compare?Math.abs(r.prev[k]):0);
  const order=[...rows].sort((a,b)=>weight(b)-weight(a));
  const take=order.slice(0,vertical?6:5);
  const labels=names(take,v.f.dim);
  const info=take.map(r=>r.label);
  const scaleWidth=Math.min(159,chart.getWidth()*.36);
  const axisLabel={...catAxis.axisLabel,interval:0,formatter:(_,i)=>{
    const s=labels[i];
    if(!vertical)return s.split(' / ').map(t=>wrap(t,Math.floor(scaleWidth/11))).join('\n');
    const len=Math.max(3,Math.floor(chart.getWidth()/take.length/12)-1);
    if(s.includes(' / '))return s.split(' / ').map(t=>wrap(t,len+1)).join('\n');
    return s.length>len+2?s.slice(0,len)+'\n'+wrap(s.slice(len),len):s;
  }};
  const category={...catAxis,inverse:!vertical,data:info,axisLabel};
  const value={...valAxis,minInterval:k==='q'?1:0.01};
  const make=(title,color,get)=>({type:'bar',name:title,barMaxWidth:vertical?40:17,barGap:'20%',
    data:take.map(r=>scale(get(r),k)),itemStyle:{color,borderRadius:3},
    label:{show:!compare&&(!vertical||chart.getWidth()>520),formatter:p=>fmt(p.value,k==='q'?0:2),position:vertical?'top':'right',color:text},
    labelLayout:{hideOverlap:true}});
  const items=[make(v.canNow?dateTitle(v.currentDates):'已覆盖日期',colors[0],r=>data(r)[k])];
  if(compare)items.push(make(dateTitle(v.baseDates),'#a9bcdc',r=>r.prev[k]));
  chart.setOption({...base,tooltip:{...base.tooltip,...styles(k)},
    grid:{left:7,right:compare||vertical?25:82,top:43,bottom:14,containLabel:true},
    xAxis:vertical?category:value,yAxis:vertical?value:category,series:items
  },true);
  chart.off('click');
  chart.on('click',e=>onProduct(take[e.dataIndex]));
}
export function draw(v,onProduct){
  orderMode=v.f.orders;
  const k=v.f.metric, single=v.dates.length===1&&!v.canCompare;
  const compare=v.canCompare;
  const dual=v.dates.length===1&&compare;
  const other=single?(k==='s'?'q':'s'):k;
  el('series').hidden=el('chartType').hidden=single;
  el('rank').disabled=!compare;
  el('rank').value=compare?v.f.rank:'size';
  el('rankingTitle').textContent=label(other)+(compare?'对比':'排行')+'（'+unit(other)+'）';
  el('trendTitle').textContent=label(k)+(single?'排行':'趋势')+'（'+unit(k)+'）';
  if(single){
    rankChart('trend',v.rows,v,k,'size',false,onProduct,true);
    el('trendNote').textContent='仅有一天数据，按绝对值展示前 6 款。追加日期可看走势。';
  }else{
    const ds=dual?[...v.baseDates,...v.dates]:v.dates;
    const overall=v.f.series==='all';
    const top=v.f.series==='top5'?5:3;
    const main=[...v.rows].sort((a,b)=>b.cum[k]-a.cum[k]).slice(0,top);
    const captions=names(main,v.f.dim);
    const data=overall?[{name:'合计',values:dual?[v.overall.prev[k],v.overall.now[k]]:v.daily.map(a=>a?.[k]??null)}]:
      main.map((r,i)=>({name:captions[i],values:ds.map(d=>r.at(d)?.[k]??null)}));
    const chart=plot('trend',ds,data,k,v.f.type);
    if(!overall)chart.on('click',e=>onProduct(main[e.seriesIndex]));
    el('trendNote').textContent=(overall?'当前所选商品合计':v.rows.length>top?'按区间累计'+label(k)+'展示前 '+top+' 款':'当前范围全部商品')+'。悬停查看数值，点击图例可隐藏系列。';
  }
  rankChart('ranking',v.rows,v,other,v.f.rank,compare,onProduct);
  el('rankNote').textContent=(compare&&v.f.rank!=='size'?'按本期减基期的差额'+(v.f.rank==='up'?'降序':'升序'):'按'+(compare?'两期中较大的':'')+'绝对值排序')+'，最多 5 款。点击柱条查看明细。';
}
export function zoomChart(v,r){
  const ds=v.dates.length===1&&v.canCompare?[...v.baseDates,...v.dates]:v.dates;
  const k=v.f.metric;
  plot('zoomPlot',ds,[{name:label(k)+'（'+unit(k)+'）',values:ds.map(d=>r.at(d)?.[k]??null)}],k,ds.length===1?'bar':v.f.type);
}
