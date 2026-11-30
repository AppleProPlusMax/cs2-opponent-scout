import Fastify from 'fastify';
import fastifyStatic from '@fastify/static';
import {existsSync} from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {createHash,randomBytes,timingSafeEqual} from 'node:crypto';
import {StatsClient} from './stats.mjs';
import {Gate} from './gate.mjs';
import {SearchClient} from './search.mjs';
import {VetoSession,parseVetoBody} from './veto.mjs';
import {runWindowsOcr,extractNameCandidates} from './ocr.mjs';
import {POOL_META} from './maps.mjs';
const MAX_BYTES=8*1024*1024; // 与 server/image-ocr.mjs 保持一致；此处不静态导入以免启动时加载 sharp/OCR
import {ScoutState} from './state.mjs';
import {LogTail,detectPaths} from './watcher.mjs';
import {parseOfficialLine,parseFixtureLine,parseIds,isSteamId} from './parser.mjs';
import {makeRoster,demoIds,fixtureStats,fixtureSearch} from '../fixtures/demo.mjs';
import {createOcrQueue} from './ocr-queue.mjs';
import {maybeGzip} from './compress.mjs';
const retryAfter=(reply,ms,error)=>{const sec=Math.max(1,Math.ceil(ms/1000));return reply.code(429).header('Retry-After',String(sec)).send({error,retryAfter:sec});};
const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');
const demo=process.argv.includes('--demo');
const port=Number(process.env.SCOUT_PORT||3210);
if(!Number.isInteger(port)||port<1024||port>65535)throw Error('SCOUT_PORT 必须在1024–65535');
const listenHost=process.env.SCOUT_HOST||'127.0.0.1';
const parseList=v=>String(v||'').split(',').map(s=>s.trim()).filter(Boolean);
const localHosts=new Set([`127.0.0.1:${port}`,`localhost:${port}`,'127.0.0.1:5173','localhost:5173']);
const validHosts=new Set(localHosts);
const validOrigins=new Set([`http://127.0.0.1:${port}`,`http://localhost:${port}`,'http://127.0.0.1:5173','http://localhost:5173']);
for(const h of parseList(process.env.SCOUT_ALLOWED_HOSTS)){const lh=h.toLowerCase();validHosts.add(lh);validOrigins.add(`https://${lh}`);validOrigins.add(`http://${lh}`);}
for(const o of parseList(process.env.SCOUT_PUBLIC_ORIGIN)){try{const u=new URL(o);validOrigins.add(u.origin.toLowerCase());validHosts.add(u.host.toLowerCase());}catch{}}
const hasProxyHeaders=req=>Boolean(req.headers['x-forwarded-for']||req.headers['x-real-ip']||req.headers['x-forwarded-host']||req.headers['x-forwarded-proto']||req.headers.forwarded);
const isLocalReq=req=>localHosts.has(String(req.headers.host||'').toLowerCase())&&!hasProxyHeaders(req);
const accessToken=String(process.env.SCOUT_ACCESS_TOKEN||'');
const sha256=v=>createHash('sha256').update(String(v)).digest();
const accessDigest=accessToken?sha256(accessToken):null;
function hasValidAccess(req){
 if(!accessDigest)return true;
 const auth=String(req.headers.authorization||'');
 let candidate='';
 if(auth.startsWith('Basic ')){
  const decoded=Buffer.from(auth.slice(6),'base64').toString('utf8');
  const idx=decoded.indexOf(':');
  candidate=idx>=0?decoded.slice(idx+1):decoded;
 }else if(auth.startsWith('Bearer '))candidate=auth.slice(7).trim();
 else if(typeof req.headers['x-scout-token']==='string')candidate=req.headers['x-scout-token'];
 return Boolean(candidate)&&timingSafeEqual(sha256(candidate),accessDigest);
}
const MAX_SSE_PEERS=50;
const app=Fastify({logger:false,bodyLimit:65536});
const secret=randomBytes(24).toString('hex');
const peers=new Set();
let ocrResult=null;
const full=()=>({...state.snapshot(),veto:veto.snapshot(),ocr:ocrResult,demo,pool:POOL_META});
const send=()=>{
 if(!peers.size)return;
 const message=`data: ${JSON.stringify(full())}\n\n`;
 for(const res of [...peers]){
  if(res.destroyed||res.writableEnded){peers.delete(res);continue;}
  try{res.write(message);}catch{peers.delete(res);}
 }
};
const gate=new Gate(1000);
const statsClient=demo?{allowed:true,get:async id=>{await new Promise(r=>setTimeout(r,120));return fixtureStats(id);}}:new StatsClient({gate});
const searchClient=demo?{allowed:true,search:async k=>fixtureSearch(k)}:new SearchClient({gate});
const state=new ScoutState(demo?{allowed:true,get:async id=>fixtureStats(id)}:statsClient,send);
const veto=new VetoSession(statsClient,send); // 演示模式每人延迟120ms，以展示逐人进度
if(!demo){state.client.allowed=false;searchClient.allowed=false;}
if(demo){state.online=true;state.localId=demoIds[0];state.setRoster(makeRoster());veto.start({opponents:demoIds.slice(5).map(steamId=>({steamId})),mine:demoIds.slice(0,5).map(steamId=>({steamId}))});}
const watcher=new LogTail(line=>{
 state.log.lines++;
 if(demo){try{const roster=parseFixtureLine(line);if(roster)state.setRoster(roster);}catch{state.log.message='测试名单格式无效或过期';}}
 else {if(state.status==='waiting')state.status='reading';const result=parseOfficialLine(line);if(result.kind==='ids-only')state.log.idsOnly+=result.count;state.log.message='正在读取新增日志；真实分队解析器待样本适配，不会凭ID猜敌我。';}
 state.emit();
},(status,message)=>{state.log={...state.log,status,message};if(status==='rotated'&&state.mode==='auto')state.clear('日志已轮转；等待新的完整分队名单。');state.emit();});
app.addHook('onRequest',async(req,reply)=>{
 const host=String(req.headers.host||'').toLowerCase();
 if(!validHosts.has(host))return reply.code(403).send({error:'仅允许本机或白名单域名访问'});
 const origin=req.headers.origin;
 if(origin&&!validOrigins.has(String(origin).toLowerCase()))return reply.code(403).send({error:'拒绝跨站请求'});
 if(req.url!=='/gsi'&&!hasValidAccess(req))return reply.code(401).header('WWW-Authenticate','Basic realm="FIVE Scout"').send({error:'需要访问口令'});
 if(req.method==='POST'&&req.url!=='/gsi'&&req.headers['x-scout-local']!=='1')return reply.code(403).send({error:'缺少本机应用请求标识'});
});
app.addHook('onSend',async(req,reply,payload)=>{
 reply.header('X-Content-Type-Options','nosniff');reply.header('X-Frame-Options','DENY');reply.header('Referrer-Policy','no-referrer');
 reply.header('Permissions-Policy','camera=(), microphone=(), geolocation=()');
 if(req.url.startsWith('/api/')&&!reply.hasHeader('Cache-Control'))reply.header('Cache-Control','no-store');
 reply.header('Content-Security-Policy',"default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob: https://*.wmpvp.com https://*.steamstatic.com https://steamcdn-a.akamaihd.net; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'");
 return maybeGzip(req,reply,payload);
});
app.setErrorHandler((error,req,reply)=>{const code=Number(error.statusCode)||400;const msg=code===500?'本地处理失败':String(error.message||'请求无效').slice(0,180);return reply.code(code).send({error:msg});});
app.get('/api/state',async()=>full());
app.get('/api/events',async(req,reply)=>{
 if(peers.size>=MAX_SSE_PEERS)return reply.code(503).send({error:'实时连接数已达上限，请稍后再试'});
 reply.hijack();const res=reply.raw;
 res.writeHead(200,{
  'Content-Type':'text/event-stream','Cache-Control':'no-cache','Connection':'keep-alive','X-Accel-Buffering':'no',
  'X-Content-Type-Options':'nosniff','X-Frame-Options':'DENY','Referrer-Policy':'no-referrer',
 });
 peers.add(res);
 const cleanup=()=>{clearInterval(timer);peers.delete(res);};
 const timer=setInterval(()=>{if(res.destroyed||res.writableEnded){cleanup();return;}try{res.write(': heartbeat\n\n');}catch{cleanup();}},15000);
 timer.unref();
 req.raw.on('close',cleanup);res.on('close',cleanup);res.on('error',cleanup);
 try{res.write(`data: ${JSON.stringify(full())}\n\n`);}catch{cleanup();}
});
app.get('/api/setup',async req=>{
 if(!isLocalReq(req))return {port,paths:[],parserVerified:false,platform:process.platform,publicAccess:true,guide:'当前通过外部域名访问：仅开放选图助手、截图识别与精确搜索；服务器本地日志监听与 GSI 仅限本机访问。'};
 return {port,paths:await detectPaths(),parserVerified:false,platform:process.platform,publicAccess:false,guide:'真实 Wmpvp 分队格式尚未公开验证；候选路径不等于已支持自动识别。'};
});
app.get('/api/gsi-config',async(req,reply)=>{
 if(!isLocalReq(req))return reply.code(403).send({error:'域名访问模式下已禁用 GSI 配置下载'});
 return reply.header('Content-Disposition','attachment; filename="gamestate_integration_scout.cfg"').type('text/plain').send(`"Scout Local GSI"\n{\n "uri" "http://127.0.0.1:${port}/gsi"\n "timeout" "5.0"\n "buffer" "0.2"\n "throttle" "1.0"\n "heartbeat" "15.0"\n "auth" { "token" "${secret}" }\n "data" { "provider" "1" "map" "1" "round" "1" "player_id" "1" }\n}\n`);
});
let lastSettings=0;
app.post('/api/settings',async(req,reply)=>{
 if(Date.now()-lastSettings<1000)return retryAfter(reply,1000-(Date.now()-lastSettings),'操作太快');lastSettings=Date.now();
 const b=req.body||{};
 if(b.localId&&!isSteamId(b.localId))throw Error('本机 SteamID 格式无效');
 if(typeof b.online==='boolean'&&!demo){state.online=b.online;state.client.allowed=b.online;searchClient.allowed=b.online;if(!b.online)veto.clear(false);state.version++;state.activeKey=null;if(!b.online)state.clear('已停止新查询；正在进行的单次请求不会重试。');else if(state.roster)state.resolveRoster();}
 if(b.localId)state.setLocal(b.localId);
 else if(typeof b.online!=='boolean'||demo||b.online)state.emit();
 return {ok:true};
});
const enableOnline=()=>{if(!demo&&!state.online){state.online=true;state.client.allowed=true;searchClient.allowed=true;if(state.roster)state.resolveRoster();}};
let lastQuery=0;
app.post('/api/manual',async(req,reply)=>{
 if(demo)return reply.code(400).send({error:'演示模式禁止真实查询，请使用 npm start'});
 if(req.body?.allow===true)enableOnline();
 if(!state.online)return reply.code(400).send({error:'请先在连接设置中允许本次会话查询'});
 if(Date.now()-lastQuery<15000)return retryAfter(reply,15000-(Date.now()-lastQuery),'每15秒最多提交一次名单，避免滥用上游');
 const ids=parseIds(String(req.body?.text||''));lastQuery=Date.now();state.manual(ids);return {ok:true};
});
app.post('/api/watch',async(req,reply)=>{
 if(!isLocalReq(req))return reply.code(403).send({error:'域名访问模式下已禁用服务器本地日志监听'});
 if(req.body?.stop){watcher.stop();state.log.status='idle';state.clear('日志监听已停止');return {ok:true};}
 await watcher.start(req.body?.path);state.mode='auto';state.activeKey=null;state.clear('监听已开启；等待已验证的分队格式。目前需要真实样本适配。');return {ok:true};
});
app.addContentTypeParser(/^image\/(png|jpeg|webp|bmp|gif)$/,{parseAs:'buffer',bodyLimit:MAX_BYTES},(req,body,done)=>done(null,body));
const ocrMod=()=>import('./image-ocr.mjs');
let _ocr=null,_ocrPromise=null;
const getOcr=async()=>_ocr||(_ocrPromise||=(ocrMod().then(m=>_ocr=m).finally(()=>{_ocrPromise=null;})));
const imageQueue=createOcrQueue({
  fingerprint:buf=>{if(!_ocr)throw Object.assign(Error('OCR 正在启动'),{statusCode:503});return _ocr.fingerprint(buf);},
  run:buf=>_ocr.recognizeNames(buf),
  maxPending:2,
});
if(demo||process.env.SCOUT_PROOF==='1'){const {readFile}=await import('node:fs/promises');app.get('/api/demo/sample-image',async(req,reply)=>reply.header('Cache-Control','private, max-age=3600').type('image/png').send(await readFile(path.join(root,'fixtures','user-opponent-panel.png'))));}
// 截图识别：图片只在内存中处理，不保存；OCR 在本机运行，不访问网络。同图去重，不同图排队。
app.post('/api/veto/image',{bodyLimit:MAX_BYTES},async(req,reply)=>{
 if(!Buffer.isBuffer(req.body))return reply.code(415).send({error:'请上传 PNG / JPEG / WebP / BMP 截图'});
 await getOcr();
 try{
  const r=await imageQueue.enqueue(req.body);
  reply.header('Cache-Control',r.cached?'private, max-age=60':'no-store');
  if(r.cached)reply.header('X-OCR-Cache','HIT');
  return r;
 }catch(e){
  if(e.statusCode===429)return retryAfter(reply,2000,e.message);
  throw e;
 }
});
let lastAnalyze=0,lastClear=0;
app.post('/api/veto/names',async(req,reply)=>{
 if(req.body?.allow===true)enableOnline();
 if(!demo&&!state.online)return reply.code(400).send({error:'请先勾选“允许本次会话查询”'});
 if(Date.now()-lastAnalyze<5000)return retryAfter(reply,5000-(Date.now()-lastAnalyze),'每5秒最多提交一次分析');
 const AVATAR_RE=/^https:\/\/([^/]+\.)?(wmpvp\.com|steamstatic\.com|steamcdn-a\.akamaihd\.net)\//;
 const take=(l,label)=>{if(l==null)return [];if(!Array.isArray(l)||l.length>5)throw Error(label+'最多 5 个名字');return l.map(x=>typeof x==='string'?{name:x.slice(0,64),decorated:false}:{name:String(typeof x?.name==='string'?x.name:typeof x?.steamId==='string'?x.steamId:'').slice(0,64),decorated:!!x?.decorated,...(isSteamId(x?.steamId)?{steamId:x.steamId}:{}),...(typeof x?.avatar==='string'&&AVATAR_RE.test(x.avatar)?{avatar:x.avatar.slice(0,300)}:{})}).filter(x=>x.name.trim());};
 const opponents=take(req.body?.opponents,'对手'),mine=take(req.body?.mine,'我方');
 if(!opponents.length)return reply.code(400).send({error:'至少需要 1 个对手昵称'});
 lastAnalyze=Date.now();
 veto.startFromNames({opponents,mine},k=>searchClient.search(k)).catch(err=>console.error('[veto/names]',err?.message||err));
 return {ok:true};
});
app.post('/api/veto',async(req,reply)=>{
 if(req.body?.clear){if(Date.now()-lastClear<1000)return retryAfter(reply,1000-(Date.now()-lastClear),'操作太快');lastClear=Date.now();veto.clear();return {ok:true};}
 if(req.body?.allow===true)enableOnline();
 if(!demo&&!state.online)return reply.code(400).send({error:'请先勾选“允许本次会话查询”'});
 if(Date.now()-lastAnalyze<5000)return retryAfter(reply,5000-(Date.now()-lastAnalyze),'每5秒最多提交一次分析');
 const body=parseVetoBody(req.body);lastAnalyze=Date.now();
 veto.start(body).catch(err=>console.error('[veto]',err?.message||err));
 return {ok:true};
});
let searchBusy=0;
app.post('/api/search',async(req,reply)=>{
 if(req.body?.allow===true)enableOnline();
 if(!demo&&!state.online)return reply.code(400).send({error:'请先勾选“允许本次会话查询”'});
 if(searchBusy>=3)return retryAfter(reply,2000,'搜索排队过多，请稍后');
 searchBusy++;try{return await searchClient.search(req.body?.keyword,{page:req.body?.page});}finally{searchBusy--;}
});
let lastOcr=0;
app.post('/api/ocr/run',async(req,reply)=>{
 if(!isLocalReq(req))return reply.code(403).send({error:'域名访问模式下已禁用服务器窗口截取'});
 if(Date.now()-lastOcr<3000)return retryAfter(reply,3000-(Date.now()-lastOcr),'OCR 每3秒最多一次');lastOcr=Date.now();
 const r=await runWindowsOcr({titlePattern:typeof req.body?.titlePattern==='string'&&req.body.titlePattern?req.body.titlePattern:'完美'});
 ocrResult={at:new Date().toISOString(),candidates:r.candidates,lineCount:r.lines?.length||0};send();return ocrResult;
});
app.post('/api/ocr/result',async(req,reply)=>{
 if(!isLocalReq(req))return reply.code(403).send({error:'域名访问模式下已禁用此接口'});
 const lines=Array.isArray(req.body?.lines)?req.body.lines.slice(0,200):[];
 if(req.body?.error){ocrResult={at:new Date().toISOString(),error:String(req.body.error).slice(0,200),candidates:[]};}
 else ocrResult={at:new Date().toISOString(),candidates:extractNameCandidates(lines),lineCount:lines.length};
 send();return {ok:true};
});
let lastReset=0;
app.post('/api/reset',async(req,reply)=>{if(Date.now()-lastReset<2000)return retryAfter(reply,2000-(Date.now()-lastReset),'操作太快');lastReset=Date.now();state.activeKey=null;state.clear();return {ok:true};});
let lastGsi=0;
app.post('/gsi',async(req,reply)=>{
 if(!isLocalReq(req))return reply.code(403).send({error:'GSI 仅允许本机回环地址推送'});
 const p=req.body;const supplied=p?.auth?.token;
 if(typeof supplied!=='string'||!(/^[a-f0-9]{48}$/).test(supplied)||!timingSafeEqual(Buffer.from(supplied),Buffer.from(secret)))return reply.code(403).send({error:'GSI 本机配对码不匹配；重启助手后需重新下载配置'});
 if(demo)return {ok:true};
 if(p?.provider?.appid!==730||!isSteamId(p.provider.steamid))return reply.code(400).send({error:'不是有效的 CS2 GSI 来源'});
 if(Date.now()-lastGsi<500)return {ok:true};lastGsi=Date.now();
 state.setLocal(p.provider.steamid);
 // Deliberately ignore allplayers, player.state, weapons, positions and all raw payload.
 const phase=typeof p.map?.phase==='string'?p.map.phase.slice(0,24):null;
 const map=typeof p.map?.name==='string'?p.map.name.slice(0,50):null;
 if(state.game.map&&map!==state.game.map&&state.mode==='auto'){state.activeKey=null;state.clear('地图已改变；等待本场新名单。');}
 state.game={map,phase,connectedAt:new Date().toISOString()};
 if(phase==='gameover'&&state.mode==='auto'){state.activeKey=null;state.clear('比赛已结束；等待下一场。');}
 state.emit();return {ok:true};
});
const heartbeat=setInterval(()=>{
 if(state.mode==='auto'&&state.roster&&Date.now()-state.roster.timestamp>15*60000){state.activeKey=null;state.clear('名单15分钟未更新，已过期；不继续展示旧对手。');}
 if(state.game.connectedAt&&Date.now()-Date.parse(state.game.connectedAt)>90000){state.game={};if(state.mode==='auto'){state.activeKey=null;state.clear('GSI 超过90秒没有心跳；当前名单已清除。');}}
},15000);heartbeat.unref();
if(existsSync(path.join(root,'dist')))await app.register(fastifyStatic,{root:path.join(root,'dist'),setHeaders(res,filePath){const v=/[/\\]assets[/\\]/.test(String(filePath))?'public, max-age=31536000, immutable':'no-cache';if(typeof res.setHeader==='function')res.setHeader('Cache-Control',v);else if(typeof res.header==='function')res.header('Cache-Control',v);}});
else app.get('/',async(req,reply)=>reply.type('text/plain').send('先运行 npm run build，或开发模式打开 http://127.0.0.1:5173'));
await app.listen({host:listenHost,port});
const publicMode=Boolean(process.env.SCOUT_ALLOWED_HOSTS||process.env.SCOUT_PUBLIC_ORIGIN||listenHost!=='127.0.0.1');
console.log(`FIVE ${publicMode?'助手服务':'本机助手'} http://${listenHost}:${port} | ${demo?'离线演示，无上游请求':'真实日志适配待验证；查询默认关闭'}\n${publicMode?'已启用自定义域名/监听白名单':'仅监听 localhost'}${accessDigest?' · 已启用访问口令保护':publicMode?' · 警告：未设置 SCOUT_ACCESS_TOKEN，建议配合反向代理鉴权':''}；不读取会话、不注入游戏。`);
async function close(){watcher.stop();for(const p of peers)p.end();await app.close();process.exit(0);}
process.on('SIGINT',close);process.on('SIGTERM',close);
