// 截图 → 昵称 → 账号：非阻塞自动解析（CLI 用）。不会静默猜测：自动选择的会标“待确认”并列出备选。
import {isSteamId} from './parser.mjs';
import {defaultNameSuffix,cleanKeyword} from './search.mjs';
const ID_RE=/^(?:https?:\/\/steamcommunity\.com\/profiles\/)?(\d{17})\/?$/;
export function parseArg(raw){
  const full=String(raw??'').trim().slice(0,200);const m=ID_RE.exec(full);
  if(m&&isSteamId(m[1]))return {kind:'id',input:full,steamId:m[1]};
  if(/steamcommunity\.com\/id\//.test(full))return {kind:'invalid',input:full,reason:'自定义 /id/ 链接无法离线换算 SteamID64，请改用 /profiles/ 数字链接'};
  const s=cleanKeyword(raw);
  return s?{kind:'name',input:s}:{kind:'invalid',input:String(raw),reason:'空昵称'};
}
const brief=c=>({steamId:c.steamId,name:c.name,avatar:c.avatar||null,pvpScore:c.pvpScore??null,level:c.level||null});
/** 多个同名时的排序：默认昵称尾号一致 > 有天梯分（高者优先） > 原顺序。 */
export function pickAmong(cands,keyword){
  const suffix=defaultNameSuffix(keyword);
  return [...cands].sort((a,b)=>(suffix?Number(b.steamId.endsWith(suffix))-Number(a.steamId.endsWith(suffix)):0)||((b.pvpScore||0)-(a.pvpScore||0)));
}
/**
 * 解析一个参数。search(keyword) 返回 SearchClient.search 结果；getStats(id) 返回 normalizeStats 结果。
 * 返回 {status:'confirmed'|'auto'|'excluded', input, steamId?, name?, stats?, alternatives:[], reason}
 */
export const MAX_AUTO_SAME_NAME=3;
export async function resolveOne(input,{search,getStats,maxTries=3}){
  // input 可以是字符串，或 OCR/交互结果 {name, decorated, steamId}：decorated = 截图里有装饰符号但 OCR 读不出来
  const raw=typeof input==='string'?input:input?.name;const decorated=typeof input==='object'&&!!input?.decorated;
  const lockedId=typeof input==='object'&&isSteamId(input?.steamId)?input.steamId:null;
  if(lockedId){
    const label=cleanKeyword(raw)||lockedId;
    const stats=await getStats(lockedId);
    if(stats.status!=='ready'){
      const why={hidden:'资料未公开',missing:'无比赛数据',error:'查询失败'}[stats?.status]||'不可用';
      return {status:'excluded',input:label,reason:`${why}${stats?.message?'：'+stats.message:''}`,alternatives:[]};
    }
    return {status:'confirmed',input:label,steamId:lockedId,name:stats.name||cleanKeyword(raw)||lockedId,avatar:stats.avatar||input?.avatar||null,stats,alternatives:[],reason:'手动选定账号'};
  }
  const a=parseArg(raw);
  if(a.kind==='invalid')return {status:'excluded',input:a.input,reason:a.reason,alternatives:[]};
  let pool,status,reason,alternatives=[];
  if(a.kind==='id'){pool=[{steamId:a.steamId,name:null}];status='confirmed';reason='直接给出 SteamID64';}
  else{
    let r;try{r=await search(a.input);}catch(e){return {status:'excluded',input:a.input,reason:'搜索失败：'+e.message,alternatives:[]};}
    if(r.status==='error')return {status:'excluded',input:a.input,reason:'搜索失败：'+(r.message||'未知错误'),alternatives:[]};
    const cands=r.candidates||[];const exact=cands.filter(c=>c.exact);const core=cands.filter(c=>c.level==='core');
    if(exact.length===1&&!decorated){pool=exact;status='confirmed';reason=exact[0].level==='exact'?'唯一完全同名':'唯一同名（忽略全角/空格/不可见字符）';}
    else if(exact.length>1&&decorated)return {status:'excluded',input:a.input,reason:`截图中的昵称带装饰符号（OCR 无法还原），“${a.input}”有 ${exact.length} 个同名账号，无法确定（请改名或填 SteamID）`,alternatives:pickAmong(exact,a.input).slice(0,8).map(brief)};
    else if(exact.length>MAX_AUTO_SAME_NAME&&!defaultNameSuffix(a.input))return {status:'excluded',input:a.input,reason:`同名账号过多（${exact.length} 个），无法可靠自动选择（请点选下方头像匹配或填 SteamID）`,alternatives:pickAmong(exact,a.input).slice(0,8).map(brief)};
    else if(exact.length>1){pool=pickAmong(exact,a.input);status='auto';reason=`${exact.length} 个同名账号，按${defaultNameSuffix(a.input)?'SteamID 尾号、':''}天梯分/场次自动选择`;}
    else if(exact.length===1&&decorated){pool=exact;status='auto';reason='OCR 去掉了装饰符号；唯一同名账号';}
    else if(core.length===1){pool=core;status='auto';reason='无完全同名；去装饰后唯一相近账号';}
    else return {status:'excluded',input:a.input,reason:core.length?`无完全同名；去装饰后有 ${core.length} 个相近账号，无法确定（需 SteamID）`:'没有找到该昵称',alternatives:(core.length?core:cands).slice(0,8).map(brief)};
  }
  // 依次取数据：被选中者隐藏/无数据/失败时，最多再试同名备选（不重试同一个账号）。
  const tried=[];
  // 多个同名且都没有天梯分时，按场次选：先把前 maxTries 个都查一遍。
  const tieOnMatches=status==='auto'&&pool.length>1&&!pool.slice(0,2).some(c=>c.pvpScore)&&!(defaultNameSuffix(a.input)&&pool.filter(c=>c.steamId.endsWith(defaultNameSuffix(a.input))).length===1);
  let chosen=null;
  for(const c of pool.slice(0,maxTries)){
    const stats=await getStats(c.steamId);tried.push({...brief(c),stats});
    if(stats.status==='ready'&&!tieOnMatches){chosen=tried.at(-1);break;}
  }
  if(tieOnMatches){const ok=tried.filter(t=>t.stats.status==='ready').sort((x,y)=>(y.stats.matches||0)-(x.stats.matches||0));chosen=ok[0]||null;if(chosen)reason+='（按场次最多）';}
  alternatives=pool.filter(c=>c.steamId!==chosen?.steamId).slice(0,8).map(brief);
  if(!chosen){
    const last=tried.at(-1)?.stats;const why={hidden:'资料未公开',missing:'无比赛数据',error:'查询失败'}[last?.status]||'不可用';
    return {status:'excluded',input:a.input,reason:`${why}${last?.message?'：'+last.message:''}`,alternatives};
  }
  if(status==='confirmed'&&chosen!==tried[0])status='auto';
  return {status,input:a.input,steamId:chosen.steamId,name:chosen.name||chosen.stats.name||a.input,avatar:chosen.avatar||chosen.stats.avatar||null,stats:chosen.stats,alternatives,reason};
}
export async function resolveAll(args,deps){const out=[];for(const a of args)out.push(await resolveOne(a,deps));return out;} // 串行
