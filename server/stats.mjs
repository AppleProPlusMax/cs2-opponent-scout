import {isSteamId} from './parser.mjs';
import {Gate} from './gate.mjs';
export const SOURCE='完美电竞内部接口 · 社区资料 / 非官方开放 API';
const number=v=>typeof v==='number'&&Number.isFinite(v)?v:null;
const fraction=v=>number(v)!==null&&v>=0&&v<=1?v:null;
const text=(v,n)=>typeof v==='string'?v.slice(0,n):null;
/** hotMaps → 选图所需的累计值。totalAdr / ratingSum 是“总和”，除以 totalMatch 才是场均。 */
export function normalizeMaps(hotMaps){
  if(!Array.isArray(hotMaps))return [];
  return hotMaps.filter(m=>typeof m?.map==='string'&&/^de_[a-z0-9_]{2,30}$/.test(m.map)&&number(m.totalMatch)>0).map(m=>{
    const n=m.totalMatch,w=number(m.winCount);
    return {map:m.map,name:text(m.mapName,40),matches:n,wins:w!==null&&w>=0&&w<=n?w:null,ratingSum:number(m.ratingSum),adrSum:number(m.totalAdr),rating:number(m.ratingSum)!==null?m.ratingSum/n:null,adr:number(m.totalAdr)!==null?m.totalAdr/n:null};
  }).filter(m=>m.wins!==null);
}
export function normalizeStats(payload,id) {
  if(payload?.statusCode!==0) return {status:'error',message:'上游业务错误；可能需要授权或接口已变更。未尝试绕过。'};
  const d=payload.data;
  if(d?.dataPublic===false||d?.isPrivate===true||payload.dataPublic===false)return {status:'hidden',message:'资料未公开，停止查询。'};
  if(!d||typeof d.steamId!=='string'||d.steamId!==id)return {status:'missing',message:'数据缺失或身份不匹配'};
  if(!(number(d.cnt)>0))return {status:'missing',message:'无可用比赛数据：可能未注册、未公开或赛季范围不受支持，不显示为零分。'};
  const mapStats=normalizeMaps(d.hotMaps);
  return {status:'ready',name:text(d.name,80),avatar:typeof d.avatar==='string'&&/^https:\/\/([^/]+\.)?(wmpvp\.com|steamstatic\.com|steamcdn-a\.akamaihd\.net)\//.test(d.avatar)?d.avatar:null,score:null,scoreNote:'当前段位分未核验（此接口可能返回占位 0）',matches:number(d.cnt),kd:number(d.kd),adr:number(d.adr),winRate:fraction(d.winRate),hs:fraction(d.headShotRatio),rating:number(d.rating),pwRating:number(d.pwRating),mapStats,maps:[...mapStats].sort((a,b)=>b.matches-a.matches).slice(0,3).map(m=>({name:m.name||m.map,matches:m.matches,winRate:m.wins/m.matches})),trend:(Array.isArray(d.historyPwRatings)?d.historyPwRatings:[]).slice(0,10).map(number).reverse(),trendType:'PW Rating',season:'默认范围（接口未公开定义）'};
}
export class StatsClient {
  constructor({fetcher=fetch,interval=1000,ttl=600000,gate}={}){this.allowed=true;this.fetcher=fetcher;this.gate=gate||new Gate(interval);this.ttl=ttl;this.cache=new Map();this.pending=new Map();}
  get blockedUntil(){return this.gate.blockedUntil;}
  get(id){
    if(!isSteamId(id))return Promise.reject(Error('无效 SteamID64'));
    const hit=this.cache.get(id);if(hit&&hit.expiry>Date.now())return Promise.resolve({...hit.value,cached:true});
    if(this.pending.has(id))return this.pending.get(id);
    const job=(async()=>{
      if(!this.allowed)return {steamId:id,status:'error',message:'本次会话查询已关闭',source:SOURCE};
      let value;
      try {
        value=await this.gate.run(async()=>{
          if(!this.allowed)throw Error('本次会话查询已关闭');
          const res=await this.fetcher('https://api.wmpvp.com/api/v2/csgo/pvpDetailStats',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({steamId64:id,csgoSeasonId:''}),signal:AbortSignal.timeout(12000),redirect:'error'});
          if([401,403,429].includes(res.status)){this.gate.block();throw Error(`上游 HTTP ${res.status}，暂停访问30分钟；不绕过、不自动重试。`);}
          if(!res.ok)throw Error(`上游 HTTP ${res.status}`);
          const body=await res.text();if(body.length>1500000)throw Error('上游响应过大');
          let p;try{p=JSON.parse(body);}catch{throw Error('上游返回格式异常');}
          if(p.statusCode!==0){this.gate.block();throw Error('上游业务拒绝或接口变更，暂停30分钟。');}
          return normalizeStats(p,id);
        });
      } catch(e){value={status:'error',message:e.name==='TimeoutError'?'上游超时，未自动重试。':e.message};}
      value={...value,steamId:id,source:SOURCE,fetchedAt:new Date().toISOString(),cached:false};
      if(value.message!=='本次会话查询已关闭'){this.cache.set(id,{expiry:Date.now()+(value.status==='ready'?this.ttl:60000),value});while(this.cache.size>200)this.cache.delete(this.cache.keys().next().value);}
      return value;
    })();
    this.pending.set(id,job);job.finally(()=>this.pending.delete(id));return job;
  }
}
