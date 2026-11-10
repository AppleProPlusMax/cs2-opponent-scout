// No official Wmpvp log grammar has been documented in the reviewed READMEs.
// The explicit fixture envelope below is NOT a claimed official client format.
export const isSteamId = value => typeof value === 'string' && /^\d{17}$/.test(value) && BigInt(value)>76561197960265728n && BigInt(value)<=76561202255233023n;
export function parseIds(text) {
  const matches = text.match(/(?<!\d)(?:https?:\/\/steamcommunity\.com\/profiles\/)?\d{17}(?!\d)/g)||[];
  const ids=[...new Set(matches.map(x=>x.match(/\d{17}$/)?.[0]).filter(isSteamId))];
  if(ids.length!==5) throw Error('请提供恰好五个不同的 SteamID64 / profiles 数字主页链接；自定义 /id/ 链接暂不支持。');
  return ids;
}
export function parseFixtureLine(line) {
  if(!line.startsWith('SCOUT_FIXTURE ')) return null;
  const r=JSON.parse(line.slice(14));
  if(typeof r.matchId!=='string'||r.matchId.length>100||!r.matchId||!Array.isArray(r.players)||r.players.length!==10) throw Error('测试名单必须含字符串 matchId 与十名玩家');
  if(!Number.isFinite(r.timestamp)||Math.abs(Date.now()-r.timestamp)>120000) throw Error('测试名单时间戳过期或来自未来');
  if(!r.players.every(p=>isSteamId(p.steamId)&&typeof p.teamId==='string'&&/^[a-zA-Z0-9_-]{1,40}$/.test(p.teamId))) throw Error('名单必须含字符串 SteamID64 与稳定 teamId');
  if(new Set(r.players.map(p=>p.steamId)).size!==10) throw Error('名单玩家重复');
  const groups=new Map(); for(const p of r.players) groups.set(p.teamId,(groups.get(p.teamId)||0)+1);
  if(groups.size!==2||[...groups.values()].some(n=>n!==5)) throw Error('名单不是稳定的两队各五人');
  return {matchId:r.matchId,timestamp:r.timestamp,map:typeof r.map==='string'?r.map.slice(0,50):null,players:r.players.map(p=>({steamId:p.steamId,teamId:p.teamId,name:typeof p.name==='string'?p.name.slice(0,60):null}))};
}
export function opponents(roster,localId) {
  const me=roster.players.find(p=>p.steamId===localId);
  if(!me)return null;
  return roster.players.filter(p=>p.teamId!==me.teamId);
}
export function parseOfficialLine(line) {
  // Reject sensitive lines before any parsing. Never export or retain original lines.
  if(/token|cookie|authorization|password|access.?key|session|登录|验证码/i.test(line))return {kind:'ignored'};
  // Diagnostic IDs only, not roster. Bare IDs cannot prove team assignment or freshness.
  const ids=[...new Set(line.match(/\b\d{17}\b/g)||[])].filter(isSteamId);
  return ids.length?{kind:'ids-only',count:ids.length}:{kind:'unrecognized'};
}
