import {isSteamId} from './parser.mjs';
// 昵称 → SteamID：完美 App 公开搜索（匿名可用，模糊匹配，常有重名/装饰符号变体）。必须由用户确认，不自动选人。
export const SEARCH_URL='https://appengine.wmpvp.com/steamcn/app/search/user';
const AVATAR_HOSTS=/^https:\/\/([^/]+\.)?(wmpvp\.com|steamstatic\.com|steamcdn-a\.akamaihd\.net)\//;
const okAvatar=v=>typeof v==='string'&&AVATAR_HOSTS.test(v)?v:null;
export const cleanKeyword=v=>String(v??'').normalize('NFC').replace(/[\p{Cc}\p{Cf}]/gu,'').trim().slice(0,32);
/** 宽松比较：NFKC（全角→半角）、去掉不可见/格式字符与所有空白、小写。 */
export const normalizeName=v=>String(v??'').normalize('NFKC').replace(/[\p{Cc}\p{Cf}\s\u3000]/gu,'').toLowerCase();
/** 核心比较：只保留字母/数字/汉字，去掉 ◢◤◥◣ ★ ♡ 等装饰符号与 emoji。 */
export const coreName=v=>normalizeName(v).replace(/[^\p{L}\p{N}]/gu,'');
/** 完美默认昵称 = “用户” + SteamID64 后 7 位（实测两个同名账号都满足）。 */
export const defaultNameSuffix=v=>{const m=/^用户(\d{7})$/.exec(cleanKeyword(v));return m?m[1]:null;};
const LEVEL={exact:3,normalized:2,core:1};
export function matchLevel(name,keyword){
  if(!name)return null;
  if(name.trim()===keyword)return 'exact';
  if(normalizeName(name)===normalizeName(keyword))return 'normalized';
  const c=coreName(keyword);if(c.length>=2&&coreName(name)===c)return 'core';
  return null;
}
export function normalizeSearch(payload,keyword,via='original'){
  if(payload?.code!==1||!Array.isArray(payload.result))return {status:'error',message:'搜索接口返回异常或需要授权；未尝试绕过。',candidates:[]};
  const suffix=defaultNameSuffix(keyword);const seen=new Set();const candidates=[];
  for(const r of payload.result){
    const steamId=typeof r?.steamId==='string'?r.steamId:null; // 数字类型会丢精度，直接丢弃
    if(!isSteamId(steamId)||seen.has(steamId))continue;seen.add(steamId);
    const name=typeof r.pvpNickName==='string'&&r.pvpNickName?r.pvpNickName.slice(0,40):typeof r.appNickName==='string'?r.appNickName.slice(0,40):null;
    const level=matchLevel(name,keyword);
    candidates.push({steamId,name,avatar:okAvatar(r.pvpAvatar),pvpScore:typeof r.pvpScore==='number'&&r.pvpScore>0?r.pvpScore:null,level,exact:level==='exact'||level==='normalized',idSuffixMatch:suffix?steamId.endsWith(suffix):null,via});
    if(candidates.length>=10)break;
  }
  return {status:candidates.length?'ready':'empty',message:candidates.length?null:'没有找到匹配昵称；可改用 SteamID。',candidates};
}
export function rankCandidates(list){
  return [...list].sort((a,b)=>(LEVEL[b.level]||0)-(LEVEL[a.level]||0)||Number(!!b.idSuffixMatch)-Number(!!a.idSuffixMatch)||Number(!!b.pvpScore)-Number(!!a.pvpScore));
}
export function summarize(keyword,candidates){
  const exact=candidates.filter(c=>c.exact),core=candidates.filter(c=>c.level==='core');
  const suffix=defaultNameSuffix(keyword);
  let hint;
  if(exact.length===1)hint='唯一同名账号；仍请核对头像后确认。';
  else if(exact.length>1)hint=`${exact.length} 个账号同名${suffix?'（默认昵称“用户+SteamID后7位”会撞名）':''}；优先看有天梯分的，并核对头像。`;
  else if(core.length)hint=`没有完全同名；去掉装饰符号后有 ${core.length} 个相近账号，无法确定是谁。建议在完美客户端点开该玩家主页取 SteamID。`;
  else hint='没有同名账号；可点“更多结果”或直接填 SteamID。';
  return {exactCount:exact.length,coreCount:core.length,unique:exact.length===1?exact[0].steamId:null,hint};
}
export class SearchClient{
  constructor({fetcher=fetch,gate,ttl=600000}={}){this.fetcher=fetcher;this.gate=gate;this.ttl=ttl;this.cache=new Map();this.allowed=true;}
  async fetchPage(keyword,page,via){
    const key=`${page}:${keyword}`;const hit=this.cache.get(key);if(hit&&hit.expiry>Date.now())return {...hit.value,cached:true};
    let value;
    try{
      if(!this.allowed)return {status:'error',message:'请先允许本次会话查询',candidates:[],cached:false};
      value=await this.gate.run(async()=>{
        if(!this.allowed)throw Error('请先允许本次会话查询');
        const res=await this.fetcher(SEARCH_URL,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({keyword,page}),signal:AbortSignal.timeout(10000),redirect:'error'});
        if([401,403,429].includes(res.status)){this.gate.block();throw Error(`搜索接口 HTTP ${res.status}，暂停30分钟；不绕过。`);}
        if(!res.ok)throw Error(`搜索接口 HTTP ${res.status}`);
        const body=await res.text();if(body.length>500000)throw Error('搜索响应过大');
        let p;try{p=JSON.parse(body);}catch{throw Error('搜索接口返回格式异常');}
        return normalizeSearch(p,keyword,via);
      });
    }catch(e){value={status:'error',message:e.name==='TimeoutError'?'搜索超时，未自动重试。':e.message,candidates:[]};}
    if(value.message!=='请先允许本次会话查询'){
      this.cache.set(key,{expiry:Date.now()+(value.status==='error'?60000:this.ttl),value});while(this.cache.size>300)this.cache.delete(this.cache.keys().next().value);
    }
    return {...value,cached:false};
  }
  /** page 1：原词；若无同名且去装饰后不同，再用“去装饰”词搜一次（最多 2 次请求，无循环）。page 2–3 仅在用户点“更多结果”时请求。 */
  async search(raw,{page=1}={}){
    const keyword=cleanKeyword(raw);if(!keyword)throw Error('请输入昵称');
    if(isSteamId(keyword))return {status:'ready',keyword,page:1,candidates:[{steamId:keyword,name:null,avatar:null,pvpScore:null,level:'exact',exact:true,via:'id'}],...summarize(keyword,[{exact:true,steamId:keyword}]),cached:true};
    if(!this.allowed)throw Error('请先允许本次会话查询');
    page=Math.min(3,Math.max(1,Math.trunc(Number(page))||1));
    const first=await this.fetchPage(keyword,page,'original');
    if(first.status==='error')return {...first,keyword,page,...summarize(keyword,[])};
    let candidates=first.candidates.map(c=>({...c,level:matchLevel(c.name,keyword),exact:['exact','normalized'].includes(matchLevel(c.name,keyword))}));
    let fallback=null;const stripped=coreName(keyword);
    if(page===1&&!candidates.some(c=>c.exact)&&stripped.length>=2&&stripped!==normalizeName(keyword)){
      const second=await this.fetchPage(stripped,1,'stripped');fallback={keyword:stripped,status:second.status};
      const seen=new Set(candidates.map(c=>c.steamId));
      for(const c of second.candidates||[])if(!seen.has(c.steamId)){const level=matchLevel(c.name,keyword);candidates.push({...c,level,exact:level==='exact'||level==='normalized'});}
    }
    candidates=rankCandidates(candidates).slice(0,12);
    return {status:candidates.length?'ready':'empty',keyword,page,fallback,candidates,...summarize(keyword,candidates),message:candidates.length?null:'没有找到匹配昵称；可改用 SteamID。',cached:!!first.cached};
  }
}
