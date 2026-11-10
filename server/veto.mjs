import {isSteamId} from './parser.mjs';
import {buildMatrix} from './maps.mjs';
import {resolveOne} from './resolve.mjs';
const keep=p=>({steamId:p.steamId,team:p.team,name:p.name||null,avatar:p.avatar||null,status:p.status,message:p.message||null,matches:p.matches??null,winRate:p.winRate??null,rating:p.rating??null,adr:p.adr??null,mapStats:p.mapStats||[],cached:!!p.cached,fetchedAt:p.fetchedAt||null});
export function parseVetoBody(body){
  const take=(list,label,min)=>{
    if(list==null)list=[];if(!Array.isArray(list)||list.length>5)throw Error(`${label}最多 5 人`);
    const out=list.map(p=>({steamId:typeof p?.steamId==='string'?p.steamId:'',name:typeof p?.name==='string'?p.name.slice(0,40):null}));
    if(out.length<min)throw Error(`${label}至少 ${min} 人`);
    for(const p of out)if(!isSteamId(p.steamId))throw Error(`${label}含无效 SteamID64（必须是17位字符串）`);
    return out;
  };
  const opponents=take(body?.opponents,'对手',1),mine=take(body?.mine,'我方',0);
  const ids=[...opponents,...mine].map(p=>p.steamId);if(new Set(ids).size!==ids.length)throw Error('同一 SteamID 不能重复出现');
  return {opponents,mine};
}
export class VetoSession{
  constructor(client,onChange=()=>{}){this.client=client;this.onChange=onChange;this.version=0;this.clear(false);}
  snapshot(){const players=this.players.map(keep);return {status:this.status,message:this.message,startedAt:this.startedAt,resolution:this.resolution,progress:{done:players.filter(p=>!['queued','fetching'].includes(p.status)).length,total:players.length},players,matrix:buildMatrix(players)};}
  emit(){this.onChange(this.snapshot());}
  clear(emit=true){this.version++;this.players=[];this.status='idle';this.message='输入对手昵称或 SteamID，确认后开始分析。';this.startedAt=null;this.resolution=[];if(emit)this.emit();}
  /** 截图/昵称流程：逐个解析（唯一同名=已确认；多个同名=自动选择待确认；查不到=排除），再用查到的人分析。 */
  async startFromNames({opponents,mine},search){
    const version=++this.version;this.startedAt=new Date().toISOString();this.players=[];this.resolution=[];
    this.status='resolving';this.message='正在解析昵称（单并发、≥1秒间隔）…';this.emit();
    const deps={search,getStats:id=>this.client.get(id)};
    for(const [team,list] of [['opp',opponents],['mine',mine]])for(const item of list){
      if(this.version!==version)return;
      const r=await resolveOne(item,deps);if(this.version!==version)return;
      const dup=r.steamId&&this.resolution.some(x=>x.steamId===r.steamId);
      this.resolution.push({team,input:r.input,status:dup?'excluded':r.status,steamId:dup?null:r.steamId||null,name:r.name||null,reason:dup?'与前面的名字解析到同一账号':r.reason,alternatives:r.alternatives||[]});this.emit();
    }
    const ok=this.resolution.filter(r=>r.status!=='excluded');
    if(!ok.some(r=>r.team==='opp')){this.status='partial';this.message='一个对手都没查到，无法给出选图建议。请编辑昵称或填 SteamID 后重试。';this.emit();return;}
    this.version--; // 交给 start 使用同一版本号
    return this.start({opponents:ok.filter(r=>r.team==='opp').map(r=>({steamId:r.steamId,name:r.name})),mine:ok.filter(r=>r.team==='mine').map(r=>({steamId:r.steamId,name:r.name})),keepResolution:true});
  }
  async start({opponents,mine,keepResolution=false}){
    const version=++this.version;if(!keepResolution)this.resolution=[];this.startedAt=new Date().toISOString();
    this.players=[...opponents.map(p=>({...p,team:'opp',status:'queued'})),...mine.map(p=>({...p,team:'mine',status:'queued'}))];
    this.status='fetching';this.message='单并发查询中：对手优先，每次请求间隔≥1秒，无自动重试。';this.emit();
    for(let i=0;i<this.players.length;i++){
      if(this.version!==version)return;
      this.players[i]={...this.players[i],status:'fetching'};this.emit();
      const data=await this.client.get(this.players[i].steamId);
      if(this.version!==version)return;
      this.players[i]={...this.players[i],...data,team:this.players[i].team,name:data.name||this.players[i].name};this.emit();
    }
    const bad=this.players.filter(p=>p.status!=='ready').length;
    this.status=bad?'partial':'ready';this.message=bad?`${bad} 人资料不可用（隐藏/缺失/错误），已从加权中排除，并单独计数；不是 0。`:'全部资料已就绪。推荐仅基于历史地图数据，不代表比赛结果。';this.emit();
  }
}
