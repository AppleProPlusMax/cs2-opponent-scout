/** 输入框内粘贴文字时不要抢走剪贴板里的截图。 */
export function isTypingTarget(el){
  if(!el||typeof el!=='object')return false;
  const tag=String(el.tagName||'').toLowerCase();
  if(tag==='input'||tag==='textarea'||tag==='select')return true;
  if(el.isContentEditable)return true;
  return typeof el.closest==='function'&&!!el.closest('input,textarea,select,[contenteditable="true"]');
}
export function formatHttpError(e){
  const msg=String(e?.message||'本机助手请求失败');
  const n=Number(e?.retryAfter)||0;
  if(e?.status===429||n)return n?`${msg}（请 ${n} 秒后再试）`:msg;
  if(/冷却|暂停\s*30|上游访问受限/.test(msg))return msg+' 期间不会自动重试。';
  return msg;
}
export function isImageFile(file){
  if(!file)return false;
  if(/^image\/(png|jpeg|webp|bmp|gif)$/.test(file.type||''))return true;
  return /\.(png|jpe?g|webp|bmp|gif)$/i.test(file.name||'');
}
/** 快速输入/粘贴拆分：支持换行、逗号、分号、制表符、竖线，或空格分隔的多个 SteamID/链接。 */
export function parseQuickNames(raw,max=5){
  const text=String(raw??'').trim();
  if(!text)return [];
  const hasDelim=/[\r\n,，;；\t|]/.test(text);
  const parts=hasDelim?text.split(/[\r\n,，;；\t|]+/):text.split(/\s+/);
  // 若单行不含分隔符且不像是多个 SteamID/主页链接，则保留整行作为单个昵称（允许昵称内含空格）
  const tokens=(!hasDelim&&parts.length>1&&!parts.every(p=>/^(?:https?:\/\/steamcommunity\.com\/profiles\/)?\d{17}\/?$/.test(p)))?[text]:parts;
  const out=[];
  for(const t of tokens){
    const s=t.trim().replace(/^https?:\/\/steamcommunity\.com\/profiles\/(\d{17})\/?$/,'$1');
    if(s)out.push(s.slice(0,64));
    if(out.length>=max)break;
  }
  return out;
}
/** 当双列截图识别出 >5 个名字时，自动前 5 个归入当前队、其余归入另一队。 */
export function splitTwoTeamOcr(names){
  const list=Array.isArray(names)?names:[];
  return {primary:list.slice(0,5),secondary:list.slice(5,10),split:list.length>5};
}
/** 生成可一键复制到游戏聊天框的精简选图建议。 */
export function formatVetoSummary(matrix){
  if(!matrix?.ban?.length)return '';
  const fmt=v=>typeof v==='number'?v.toFixed(1):'—';
  const ban=matrix.ban.slice(0,3).map((m,i)=>`${i+1}.${m.zh}(${fmt(m.score)})`).join(' ');
  const pick=(matrix.pick||[]).slice(0,3).map((m,i)=>`${i+1}.${m.zh}(${m.score>0?'+':''}${fmt(m.score)})`).join(' ');
  return `【CS2选图建议】优先BAN：${ban}${pick?` ｜ 建议PICK：${pick}`:''}`;
}
/** 生成可复制到队内聊天的实力分层摘要（上/中/下等马）。 */
export function formatTierSummary(list,teamLabel='对手'){
  const rows=(Array.isArray(list)?list:[]).filter(p=>p.tier&&p.tier!=='unknown');
  if(!rows.length)return '';
  const group=(t,label)=>{
    const names=rows.filter(p=>p.tier===t).map(p=>`${p.name}(R${typeof p.rating==='number'?p.rating.toFixed(2):'—'})`);
    return names.length?`${label}：${names.join('、')}`:'';
  };
  const parts=[group('upper','上等马'),group('middle','中等马'),group('lower','下等马')].filter(Boolean);
  return parts.length?`【${teamLabel}实力分层】${parts.join(' ｜ ')}`:'';
}
/** 地图矩阵排序：默认图池序 / 对手威胁度降序 / 我方优势降序 / 对手场次降序。 */
export function sortMatrixMaps(maps,mode='default'){
  const list=Array.isArray(maps)?[...maps]:[];
  if(mode==='threat')return list.sort((a,b)=>(b.opp?.comfort??-1)-(a.opp?.comfort??-1));
  if(mode==='advantage'){
    const adv=m=>m.delta!=null?m.delta:(m.opp?.comfort!=null?50-m.opp.comfort:-999);
    return list.sort((a,b)=>adv(b)-adv(a));
  }
  if(mode==='matches')return list.sort((a,b)=>(b.opp?.matches??-1)-(a.opp?.matches??-1));
  return list;
}
