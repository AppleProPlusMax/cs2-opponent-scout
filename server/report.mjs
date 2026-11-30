import {buildMatrix,POOL_META,K} from './maps.mjs';
const pct=v=>typeof v==='number'?`${Math.round(v*100)}%`:'—';
const f=(v,d=2)=>typeof v==='number'?v.toFixed(d):'—';
const CONF={low:'样本少',medium:'中等',high:'充足'};
const md=s=>String(s??'').replace(/\|/g,'\\|');
export function buildReport(opp,mine=[]){
  const seen=new Set();
  const dedupe=list=>list.map(r=>{if(r.steamId&&seen.has(r.steamId))return {...r,status:'excluded',reason:'与前面的名字解析到同一账号，已去重',stats:null};if(r.steamId)seen.add(r.steamId);return r;});
  opp=dedupe(opp);mine=dedupe(mine);
  const used=t=>(t==='opp'?opp:mine).filter(r=>r.status!=='excluded');
  const players=[...used('opp').map(r=>({...r.stats,steamId:r.steamId,name:r.name,team:'opp'})),...used('mine').map(r=>({...r.stats,steamId:r.steamId,name:r.name,team:'mine'}))];
  const matrix=buildMatrix(players);
  return {generatedAt:new Date().toISOString(),pool:POOL_META,k:K,opponents:opp,mine,used:{opp:used('opp').length,oppTotal:opp.length,mine:used('mine').length,mineTotal:mine.length},matrix};
}
export function renderMarkdown(rep){
  const {matrix:m,used}=rep;const L=[];
  const oppUsed=rep.opponents.filter(r=>r.status!=='excluded');
  const tag=r=>r.status==='auto'?`${r.name}（自动选择）`:r.name;
  L.push(`**选图分析：已用 ${used.opp}/${used.oppTotal} 名对手**${oppUsed.length?' — '+oppUsed.map(tag).join('、'):''}${used.mineTotal?`；我方 ${used.mine}/${used.mineTotal}`:''}`);
  if(used.opp===0){
    L.push('','⚠️ 一个对手都没查到，无法给出选图建议。');
  } else {
    if(used.opp<=2)L.push('','⚠️ 只查到 ≤2 人，结论置信度低，仅供参考。');
    L.push('','| 地图 | 总场次 | 收缩胜率 | 场均Rating | 舒适度 | 样本 | 最强 / 最弱 |','|---|---|---|---|---|---|---|');
    for(const x of [...m.maps].sort((a,b)=>(b.opp.comfort??-1)-(a.opp.comfort??-1))){
      const o=x.opp;
      if(o.comfort===null){L.push(`| ${x.zh} | — | — | — | — | 无数据 | — |`);continue;}
      const bw=o.best?`${md(o.best.name)} ${o.best.matches}场${pct(o.best.winRate)}${o.worst?` / ${md(o.worst.name)} ${o.worst.matches}场${pct(o.worst.winRate)}`:''}`:'无人打过';
      L.push(`| ${x.zh} | ${o.matches} | ${o.matches?pct(o.shrunkWin):"—"} | ${f(o.rating)} | ${f(o.comfort,1)}${x.delta!=null?`（我方${x.delta>0?'+':''}${f(x.delta,1)}）`:''} | ${CONF[o.confidence]} | ${bw} |`);
    }
    L.push('','**BAN**（对手最舒服）');m.ban.forEach((b,i)=>L.push(`${i+1}. ${b.zh} ${f(b.score,1)} · ${b.reason}${b.confidence==='low'?' · 样本少':''}`));
    L.push('',`**PICK / 留图**（${m.pick[0]?.basis||''}，已排除前 2 个 BAN）`);m.pick.forEach((p,i)=>L.push(`${i+1}. ${p.zh} ${p.score>0?'+':''}${f(p.score,1)} · ${p.reason}${p.confidence==='low'?' · 样本少':''}`));
    const oppTiers=(m.tiers?.opp||[]).filter(p=>p.tier!=='unknown');
    if(oppTiers.length){
      L.push('','**对手实力分层**（综合 Rating / ADR / K/D / 胜率，按场次收缩）');
      oppTiers.forEach(p=>L.push(`- [${p.label}] ${md(p.name)}（战力 ${f(p.power,1)} · R ${f(p.rating)} · ADR ${f(p.adr,1)} · ${p.matches}场${p.lowSample?' · 样本少':''}）`));
    }
  }
  const pend=[...rep.opponents,...rep.mine].filter(r=>r.status!=='confirmed');
  if(pend.length){
    L.push('','**未查到 / 待确认**');
    for(const r of pend){
      const alt=r.alternatives?.length?' 备选：'+r.alternatives.map(a=>`${a.name||'?'}(${a.steamId}${a.pvpScore?`, ${a.pvpScore}分`:''})`).join('；'):'';
      L.push(r.status==='auto'?`- ${r.input} → 自动选 ${r.steamId}，待确认（${r.reason}）。${alt}`:`- ${r.input}：未使用 — ${r.reason}。${alt}`);
    }
  }
  L.push('',`_说明：数据来自完美电竞非官方接口（hotMaps 默认统计范围，K=${rep.k} 收缩）；图池按 ${rep.pool.asOf} CS2 现役图池，完美天梯实际图池/BP 规则未核实。仅为历史数据参考。_`);
  return L.join('\n');
}
