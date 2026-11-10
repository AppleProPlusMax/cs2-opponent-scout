// 本地合成演示数据：不是任何真实玩家。用于离线演示、测试与截图。
export const demoIds=Array.from({length:10},(_,i)=>String(76561198000000101n+BigInt(i)));
const names=['LOCAL','队友 02','队友 03','队友 04','队友 05','Aster','夜航 / NIGHT','M1RAGE','一杯冰美式','north.'];
export function makeRoster(){return {matchId:'fixture:match-001',timestamp:Date.now(),map:'de_mirage',players:demoIds.map((steamId,i)=>({steamId,teamId:i<5?'squad-alpha':'squad-bravo',side:i<5?'CT':'T',name:names[i]}))};}
const MAPS=['de_ancient','de_anubis','de_cache','de_dust2','de_inferno','de_mirage','de_nuke'];
const MAP_ZH={de_ancient:'远古遗迹',de_anubis:'阿努比斯',de_cache:'死城之谜',de_dust2:'炙热沙城Ⅱ',de_inferno:'炼狱小镇',de_mirage:'荒漠迷城',de_nuke:'核子危机'};
// [场次, 胜率, 场均Rating, 场均ADR]；null = 该图不在 hotMaps 中（0 场记录）
const T={
 0:{de_ancient:[64,.61,1.17,86],de_nuke:[41,.59,1.12,83],de_mirage:[70,.5,1.02,77],de_inferno:[22,.45,.96,72],de_dust2:[38,.47,.99,74]},
 1:{de_ancient:[30,.57,1.08,80],de_nuke:[52,.56,1.1,81],de_anubis:[18,.5,1,76],de_mirage:[61,.49,1,75],de_dust2:[40,.45,.95,71]},
 2:{de_ancient:[25,.6,1.12,84],de_nuke:[14,.5,1.02,78],de_mirage:[44,.52,1.03,76],de_inferno:[33,.48,.98,73],de_cache:[6,.5,1,74]},
 3:{de_ancient:[19,.53,1.03,79],de_mirage:[80,.51,1.01,76],de_dust2:[57,.49,.97,73],de_anubis:[12,.42,.92,68]},
 4:{de_nuke:[23,.57,1.08,82],de_mirage:[36,.47,.98,74],de_inferno:[27,.52,1.01,75]},
 5:{de_mirage:[61,.62,1.21,90],de_dust2:[44,.57,1.14,86],de_inferno:[17,.53,1.06,81],de_ancient:[6,.33,.91,70],de_nuke:[4,.25,.84,64]},
 6:{de_mirage:[92,.57,1.12,83],de_inferno:[66,.59,1.13,84],de_dust2:[51,.53,1.05,79],de_anubis:[9,.44,.95,72],de_cache:[3,.33,.9,69]},
 7:{de_mirage:[30,.5,1.01,76],de_dust2:[22,.45,.95,70],de_ancient:[3,.33,.86,66]},
 8:{de_dust2:[120,.58,1.15,85],de_mirage:[88,.55,1.09,81],de_inferno:[54,.52,1.03,78],de_nuke:[11,.36,.89,67],de_anubis:[7,.43,.93,71]},
 9:{},
};
export function demoMapStats(i){return Object.entries(T[i]||{}).map(([map,[n,wr,r,adr]])=>({map,name:MAP_ZH[map],matches:n,wins:Math.round(n*wr),ratingSum:+(n*r).toFixed(2),adrSum:+(n*adr).toFixed(1),rating:r,adr}));}
export const fixtureStats=(id)=>{
 const k=demoIds.indexOf(id),i=k-5;
 if(k<0)return {steamId:id,status:'missing',message:'演示：该账号没有合成数据。',mapStats:[],source:'本地合成演示数据',fetchedAt:new Date().toISOString(),cached:false};
 const hidden=k===9;
 const mapStats=demoMapStats(k);
 const tot=mapStats.reduce((a,m)=>a+m.matches,0),win=mapStats.reduce((a,m)=>a+m.wins,0);
 return {steamId:id,status:hidden?'hidden':'ready',message:hidden?'演示：此玩家资料未公开，已尊重隐私设置。':null,name:names[k],avatar:null,score:null,scoreNote:'未核验 · 不显示占位 0',matches:hidden?null:tot,kd:hidden?null:[1.08,1.02,1.05,.98,1.03,1.26,1.08,.92,1.15][k],adr:hidden?null:[79,77,78,75,76,88.4,79.2,68.7,82.6][k],winRate:hidden||!tot?null:win/tot,hs:hidden?null:.5,rating:hidden?null:[1.06,1.03,1.04,.99,1.02,1.18,1.06,.94,1.12][k],pwRating:null,mapStats:hidden?[]:mapStats,trend:[0.8,1.14,0.96,1.3,1.2,1.06,1.4,1.22,1.1,1.25].map((n,j)=>n+i*0.07+Math.sin(j+i)*0.12),trendType:'PW Rating',maps:[...mapStats].sort((a,b)=>b.matches-a.matches).slice(0,3).map(m=>({name:m.name,matches:m.matches,winRate:m.wins/m.matches})),source:'本地合成演示数据 · 不是真实玩家战绩',fetchedAt:new Date().toISOString(),cached:false,season:'演示赛季'};
};
export function fixtureSearch(keyword){
 const k=String(keyword).trim();
 const hits=names.map((name,i)=>({steamId:demoIds[i],name,avatar:null,pvpScore:1500+i*37,exact:name.toLowerCase()===k.toLowerCase(),level:name.toLowerCase()===k.toLowerCase()?'exact':null})).filter(c=>c.name.toLowerCase().includes(k.toLowerCase()));
 if(k==='夜航')hits.push({steamId:'76561198000000999',name:'夜航船',avatar:null,pvpScore:1320,exact:false,level:null});
 return {status:hits.length?'ready':'empty',keyword:k,candidates:hits.sort((a,b)=>Number(b.exact)-Number(a.exact)),message:hits.length?null:'没有找到匹配昵称；可改用 SteamID。',hint:hits.length>1?`找到 ${hits.length} 个候选，请核对后点选`:'请确认是否为此玩家',cached:false,demo:true};
}
