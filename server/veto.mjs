import {isSteamId} from './parser.mjs';
import {buildMatrix} from './maps.mjs';
import {resolveOne} from './resolve.mjs';
const keep=p=>({steamId:p.steamId,team:p.team,name:p.name||null,avatar:p.avatar||null,status:p.status,message:p.message||null,matches:p.matches??null,winRate:p.winRate??null,rating:p.rating??null,pwRating:p.pwRating??null,kd:p.kd??null,adr:p.adr??null,mapStats:p.mapStats||[],cached:!!p.cached,fetchedAt:p.fetchedAt||null});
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
  snapshot(){
    const players=this.players.map(keep);
    const done=this.status==='resolving'?this.resolution.length:players.filter(p=>!['queued','fetching'].includes(p.status)).length;
    const total=this.status==='resolving'?(this.expectedTotal||players.length):players.length;
    return {status:this.status,message:this.message,startedAt:this.startedAt,resolution:this.resolution,progress:{done,total},players,matrix:buildMatrix(players)};
  }
  emit(){this.onChange(this.snapshot());}
  clear(emit=true){this.version++;this.players=[];this.expectedTotal=0;this.status='idle';this.message='输入对手昵称或 SteamID，确认后开始分析。';this.startedAt=null;this.resolution=[];if(emit)this.emit();}
  /** 截图/昵称流程：逐个解析并同步写入 players（边查边出矩阵与建议，无需等全部查完再二次拉取）。 */
  async startFromNames({opponents,mine},search){
    const version=++this.version;this.startedAt=new Date().toISOString();this.players=[];this.resolution=[];
    this.expectedTotal=(opponents?.length||0)+(mine?.length||0);
    this.status='resolving';this.message='正在解析昵称并同步计算（单并发、≥1秒间隔，边查边出结果）…';this.emit();
    const deps={search,getStats:id=>this.client.get(id)};
    for(const [team,list] of [['opp',opponents],['mine',mine]])for(const item of list){
      if(this.version!==version)return;
      const r=await resolveOne(item,deps);if(this.version!==version)return;
      const dup=r.steamId&&this.resolution.some(x=>x.steamId===r.steamId);
      const st=dup?'excluded':r.status;
      this.resolution.push({team,input:r.input,status:st,steamId:dup?null:r.steamId||null,name:r.name||null,avatar:dup?null:r.avatar||null,reason:dup?'与前面的名字解析到同一账号':r.reason,alternatives:r.alternatives||[]});
      if(st!=='excluded'&&r.steamId){
        const stats=r.stats||await this.client.get(r.steamId);
        if(this.version!==version)return;
        this.players.push({...stats,steamId:r.steamId,team,name:r.name||stats.name,avatar:r.avatar||stats.avatar||null});
      }
      this.emit();
    }
    this.expectedTotal=this.players.length;
    if(!this.players.some(p=>p.team==='opp')){this.status='partial';this.message='一个对手都没查到，无法给出选图建议。请编辑昵称、点选备选或填 SteamID 后重试。';this.emit();return;}
    const bad=this.players.filter(p=>p.status!=='ready').length;
    const excluded=this.resolution.filter(r=>r.status==='excluded').length;
    const missingTotal=bad+excluded;
    this.status=missingTotal?'partial':'ready';
    this.message=missingTotal?`${missingTotal} 人未查到或资料不可用，已从加权中排除（不是 0）；可修改昵称或点选备选。`:'全部资料已就绪。推荐仅基于历史地图数据，不代表比赛结果。';
    this.emit();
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
