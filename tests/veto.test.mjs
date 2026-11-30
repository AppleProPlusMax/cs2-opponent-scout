import {test} from 'node:test';
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {MAP_POOL,K,playerMapScore,teamMap,buildMatrix,scorePlayer,buildTiers} from '../server/maps.mjs';
import {normalizeMaps,normalizeStats,StatsClient} from '../server/stats.mjs';
import {normalizeSearch,SearchClient,cleanKeyword,rankCandidates,summarize,matchLevel,coreName,defaultNameSuffix} from '../server/search.mjs';
import samples from '../fixtures/search-samples.json' with {type:'json'};
import {VetoSession,parseVetoBody} from '../server/veto.mjs';
import {Gate} from '../server/gate.mjs';
import {extractNameCandidates,runWindowsOcr} from '../server/ocr.mjs';
import {demoIds,fixtureStats} from '../fixtures/demo.mjs';
const id=demoIds[0];
const ready=(mapStats,extra={})=>({steamId:extra.steamId||id,status:'ready',name:extra.name||'p',mapStats,team:extra.team||'opp'});
test('map pool is the verified 2026 active duty seven (Cache in, Overpass out)',()=>{assert.deepEqual(MAP_POOL.map(m=>m.id),['de_ancient','de_anubis','de_cache','de_dust2','de_inferno','de_mirage','de_nuke']);});
test('hotMaps sums become per-match averages; live example de_dust2 shape',()=>{
 const [m]=normalizeMaps([{map:'de_dust2',mapName:'炙热沙城',totalMatch:327,winCount:143,ratingSum:341.73,totalAdr:24994}]);
 assert.equal(m.matches,327);assert.equal(m.wins,143);assert.ok(Math.abs(m.adr-76.43)<0.01);assert.ok(Math.abs(m.rating-1.045)<0.001);
 assert.equal(normalizeMaps([{map:'de_x',totalMatch:0,winCount:0}]).length,0);assert.equal(normalizeMaps([{map:'../evil',totalMatch:3,winCount:1}]).length,0);assert.equal(normalizeMaps([{map:'de_nuke',totalMatch:3,winCount:9}]).length,0);
});
test('shrinkage: tiny samples pulled to neutral, big samples keep signal',()=>{
 const small=playerMapScore(ready([{map:'de_nuke',matches:2,wins:2,ratingSum:3}]),'de_nuke');
 const big=playerMapScore(ready([{map:'de_nuke',matches:200,wins:130,ratingSum:240}]),'de_nuke');
 assert.equal(small.rawWin,1);assert.ok(Math.abs(small.shrunkWin-(2+K*.5)/(2+K))<1e-9);assert.ok(small.shrunkWin<0.65);
 assert.ok(big.shrunkWin>0.64);assert.ok(big.comfort>small.comfort);
 const none=playerMapScore(ready([]),'de_nuke');assert.equal(none.n,0);assert.equal(none.rawWin,null);assert.equal(none.comfort,40);
});
test('hidden / missing / error excluded from weighting and counted separately, never as zero',()=>{
 const t=teamMap([ready([{map:'de_mirage',matches:20,wins:12,ratingSum:22,adrSum:1600}]),{steamId:demoIds[1],status:'hidden'},{steamId:demoIds[2],status:'error'},{steamId:demoIds[3],status:'missing'},{steamId:demoIds[4],status:'queued'}],'de_mirage');
 assert.equal(t.available,1);assert.deepEqual(t.unavailable,{hidden:1,missing:1,error:1,pending:1});assert.equal(t.matches,20);assert.equal(t.rawWin,.6);assert.equal(t.adr,80);assert.equal(t.confidence,'low');
 const none=teamMap([{status:'hidden'}],'de_mirage');assert.equal(none.comfort,null);
});
test('matrix: BAN = opponent strongest, PICK uses my-minus-their delta when my team present',()=>{
 const players=[...demoIds.slice(5).map(fixtureStats).map(p=>({...p,team:'opp'})),...demoIds.slice(0,5).map(fixtureStats).map(p=>({...p,team:'mine'}))];
 const m=buildMatrix(players);
 assert.equal(m.ban[0].id,'de_mirage');assert.equal(m.pick[0].id,'de_ancient');assert.equal(m.pick[0].basis,'我方舒适度 − 对手舒适度');
 assert.ok(!m.pick.some(p=>m.ban.slice(0,2).some(b=>b.id===p.id)));assert.equal(m.oppReady,4);assert.equal(m.maps.length,7);
 const oppOnly=buildMatrix(players.filter(p=>p.team==='opp'));assert.equal(oppOnly.pick[0].basis,'50 − 对手舒适度');assert.equal(oppOnly.maps[0].mine,null);
 // 上/中/下等马实力分层：Aster / 一杯冰美式 = 上等马，夜航 = 中等马，M1RAGE = 下等马，hidden 不评马匹
 assert.deepEqual(m.tiers.opp.map(p=>[p.name,p.tier]),[
  ['Aster','upper'],
  ['一杯冰美式','upper'],
  ['夜航 / NIGHT','middle'],
  ['M1RAGE','lower'],
  ['north.','unknown'],
 ]);
 assert.equal(scorePlayer({status:'hidden'}),null);
 assert.equal(buildTiers([{steamId:id,team:'opp',status:'ready',name:'tiny',matches:3,rating:1.3,adr:95,kd:1.4,winRate:1,mapStats:[]}]).opp[0].lowSample,true);
});
test('veto body validation: string SteamID64, ≤5 each, no duplicates',()=>{
 assert.throws(()=>parseVetoBody({opponents:[]}));assert.throws(()=>parseVetoBody({opponents:[{steamId:Number(id)}]}));
 assert.throws(()=>parseVetoBody({opponents:[{steamId:id}],mine:[{steamId:id}]}));assert.throws(()=>parseVetoBody({opponents:demoIds.slice(0,6).map(steamId=>({steamId}))}));
 assert.equal(parseVetoBody({opponents:[{steamId:id,name:'x'.repeat(99)}]}).opponents[0].name.length,40);
});
test('veto session queries serially with per-player progress; new session cancels old',async()=>{
 const seen=[];const s=new VetoSession({get:async sid=>(await new Promise(r=>setImmediate(r)),fixtureStats(sid))},snap=>seen.push(snap.progress.done));
 await s.start({opponents:demoIds.slice(5).map(steamId=>({steamId})),mine:[]});
 assert.equal(s.status,'partial');assert.deepEqual([...new Set(seen)],[0,1,2,3,4,5]);
 let release;const slow=new VetoSession({get:()=>new Promise(r=>{release=r;})});const job=slow.start({opponents:[{steamId:id}],mine:[]});slow.clear(false);release(fixtureStats(id));await job;assert.equal(slow.players.length,0);
});
test('shared gate: stats + search never overlap and keep ≥ interval spacing',async()=>{
 const gate=new Gate(30);let active=0,max=0;const starts=[];
 const fetcher=async(url,o)=>{starts.push(Date.now());active++;max=Math.max(max,active);await new Promise(r=>setTimeout(r,5));active--;
  if(url.includes('search'))return new Response(JSON.stringify({code:1,result:[{steamId:demoIds[2],pvpNickName:'Aster'}]}));
  return new Response(JSON.stringify({statusCode:0,data:{steamId:JSON.parse(o.body).steamId64,cnt:3,hotMaps:[]}}));};
 const st=new StatsClient({fetcher,gate}),se=new SearchClient({fetcher,gate});
 await Promise.all([st.get(demoIds[0]),se.search('Aster'),st.get(demoIds[1])]);
 assert.equal(max,1);for(let i=1;i<starts.length;i++)assert.ok(starts[i]-starts[i-1]>=28);
 assert.equal((await se.search('Aster')).cached,true);
});
test('search: string IDs only, fuzzy results need confirmation, errors fail closed',()=>{
 const r=normalizeSearch({code:1,result:[{steamId:demoIds[1],pvpNickName:'Aster2'},{steamId:Number(demoIds[2]),pvpNickName:'num'},{steamId:demoIds[3],pvpNickName:'aster',pvpAvatar:'https://evil.example/x.png'}]},'Aster');
 const ranked=rankCandidates(r.candidates);assert.deepEqual(ranked.map(c=>c.steamId),[demoIds[3],demoIds[1]]);assert.equal(ranked[0].exact,true);assert.equal(ranked[0].avatar,null);
 assert.equal(normalizeSearch({code:90003},'a').status,'error');assert.equal(cleanKeyword(' a\u0000b '),'ab');
});
test('search breaker: 429 blocks the shared gate, no retry loop',async()=>{
 let calls=0;const gate=new Gate(1);const se=new SearchClient({gate,fetcher:async()=>(calls++,new Response('',{status:429}))});
 assert.equal((await se.search('x')).status,'error');assert.equal((await se.search('y')).status,'error');assert.equal(calls,1);assert.ok(gate.blocked);
});
test('OCR text cleanup: joins spaced CJK, drops UI and map words; non-Windows refuses, Windows parses ps1 cleanly',async()=>{
 const c=extractNameCandidates(['夜 航 船','准备','荒漠迷城','12','north.',{text:'一 杯 冰 美 式',x:10,y:20},'north.']);
 assert.deepEqual(c.map(x=>x.text),['夜航船','north.','一杯冰美式']);
 if(process.platform!=='win32')await assert.rejects(runWindowsOcr(),/仅支持 Windows/);
 else await assert.rejects(runWindowsOcr({titlePattern:'NonExistentWin_Test_999'}),/未找到标题包含 \[NonExistentWin_Test_999\] 的窗口/);
});

test('search disabling does not poison cache and startFromNames streams incremental matrix updates',async()=>{
 let calls=0;const gate=new Gate(1);
 const se=new SearchClient({gate,fetcher:async()=>(calls++,new Response(JSON.stringify({code:1,result:[{steamId:demoIds[5],pvpNickName:'Aster'}]}),{status:200}))});
 se.allowed=false;
 await assert.rejects(se.search('Aster'),/允许本次会话查询/);
 assert.equal(calls,0);
 const f1=await se.fetchPage('Aster',1,'original');
 assert.equal(f1.status,'error');assert.equal(calls,0);
 se.allowed=true;
 const ok=await se.search('Aster');
 assert.equal(ok.status,'ready');assert.equal(calls,1);

 const snapshots=[];
 const vs=new VetoSession({get:async sid=>fixtureStats(sid)},snap=>snapshots.push({status:snap.status,done:snap.progress.done,oppReady:snap.matrix.oppReady}));
 await vs.startFromNames({opponents:[{name:'Aster'},{name:'任意备注名',steamId:demoIds[6]}],mine:[]},k=>se.search(k));
 assert.equal(vs.status,'ready');
 assert.ok(snapshots.some(s=>s.status==='resolving'&&s.done===1&&s.oppReady===1),'第1人解析完应立即产出初步矩阵');
 assert.equal(vs.players.length,2);
 assert.equal(vs.resolution[1].reason,'手动选定账号');

 // 部分昵称未查到时状态必须为 partial，不能误报“全部资料已就绪”
 await vs.startFromNames({opponents:[{name:'Aster'},{name:'不存在的玩家'}],mine:[]},async k=>k==='Aster'?se.search(k):{status:'empty',candidates:[]});
 assert.equal(vs.status,'partial');
 assert.match(vs.message,/1 人未查到/);

 // 上游返回非 JSON（如网关 502 HTML）时返回可读中文错误
 const badStats=new StatsClient({interval:0,fetcher:async()=>new Response('<html>bad gateway</html>',{status:200})});
 const bs=await badStats.get(demoIds[0]);assert.equal(bs.status,'error');assert.match(bs.message,/格式异常/);
 const badSearch=new SearchClient({gate:new Gate(0),fetcher:async()=>new Response('<html>err</html>',{status:200})});
 const bsr=await badSearch.search('test');assert.equal(bsr.status,'error');assert.match(bsr.message,/格式异常/);
});
test('demo HTTP: veto view data + search + OCR 501 on Linux',async t=>{
 const child=spawn(process.execPath,['server/index.mjs','--demo'],{env:{...process.env,SCOUT_PORT:'33220'},stdio:['ignore','pipe','pipe']});t.after(()=>child.kill('SIGTERM'));
 await new Promise((res,rej)=>{const tm=setTimeout(()=>rej(Error('timeout')),8000);child.stdout.on('data',d=>{if(String(d).includes('http://')){clearTimeout(tm);res();}});});
 const url='http://127.0.0.1:33220',headers={'Content-Type':'application/json','X-Scout-Local':'1'};
 let s;for(let i=0;i<40;i++){s=await (await fetch(url+'/api/state')).json();if(s.veto.status!=='fetching')break;await new Promise(r=>setTimeout(r,100));}
 assert.equal(s.veto.progress.done,10);assert.equal(s.veto.matrix.ban[0].id,'de_mirage');assert.equal(s.pool.asOf,'2026-11-10');
 const r=await (await fetch(url+'/api/search',{method:'POST',headers,body:JSON.stringify({keyword:'夜航'})})).json();assert.equal(r.candidates.length,2);
 if(process.platform!=='win32')assert.equal((await fetch(url+'/api/ocr/run',{method:'POST',headers,body:'{}'})).status,501);
 assert.equal((await fetch(url+'/api/veto',{method:'POST',headers,body:JSON.stringify({opponents:[{steamId:'1'}]})})).status,400);
});

test('real roster samples: unique exact, default-name collision, decorated name unresolved',()=>{
 const R=k=>{const r=normalizeSearch(samples.responses[k],k);const c=rankCandidates(r.candidates);return {c,s:summarize(k,c)};};
 for(const [k,id] of [['我的大巴好基','76561199204459818'],['小火龙YEYA','76561199586842224'],['完美霸霸','76561199850054221']]){const {s}=R(k);assert.equal(s.exactCount,1);assert.equal(s.unique,id);}
 const u=R('用户2764643');assert.equal(u.s.exactCount,2);assert.equal(u.s.unique,null);assert.ok(u.c.slice(0,2).every(c=>c.idSuffixMatch));assert.equal(u.c[0].steamId,'76561199782764643');
 const a=R('◢◤Avicii◥◣');assert.equal(a.s.exactCount,0);assert.ok(a.s.coreCount>=3);assert.equal(a.s.unique,null);
});
test('name normalisation: fullwidth, ideographic space, invisible chars, decorations',()=>{
 assert.equal(matchLevel('\u3000小火龙\u3000','小火龙'),'exact');assert.equal(matchLevel('ＡＶＩＣＩＩ','avicii'),'normalized');assert.equal(matchLevel('\u2067Avicii','Avicii'),'normalized');
 assert.equal(matchLevel('◢  Avicii  ◤','◢◤Avicii◥◣'),'core');assert.equal(matchLevel('大巴基的我','我的大巴好基'),null);
 assert.equal(coreName('🔥小火龙🔥'),'小火龙');assert.equal(defaultNameSuffix('用户2764643'),'2764643');assert.equal(defaultNameSuffix('用户276'),null);
});
test('stripped fallback fires once when no exact hit; never loops',async()=>{
 const kws=[];const gate=new Gate(1);
 const se=new SearchClient({gate,fetcher:async(u,o)=>{const b=JSON.parse(o.body);kws.push(b.keyword);return new Response(JSON.stringify(samples.responses[b.keyword==='avicii'?'Avicii':'◢◤Avicii◥◣']));}});
 const r=await se.search('◢◤Avicii◥◣');assert.deepEqual(kws,['◢◤Avicii◥◣','avicii']);assert.equal(r.fallback.keyword,'avicii');assert.equal(r.unique,null);
 await se.search('◢◤Avicii◥◣');assert.equal(kws.length,2);
 await se.search('◢◤Avicii◥◣',{page:9});assert.deepEqual(kws.slice(2),['◢◤Avicii◥◣']); // page 被限制到 3，只请求一次
});
test('OCR cleanup strips captain star and fullwidth, keeps panel order',()=>{
 const c=extractNameCandidates([{text:'★用户2764643',x:60,y:10},{text:'Avicii',x:60,y:66},{text:'我 的 大 巴 好 基',x:60,y:122},{text:'小火龙ＹＥＹＡ',x:60,y:178},{text:'完美霸霸',x:60,y:234}]);
 assert.deepEqual(c.map(x=>x.text),['用户2764643','Avicii','我的大巴好基','小火龙YEYA','完美霸霸']);
});
