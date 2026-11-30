import {test} from 'node:test';
import assert from 'node:assert/strict';
import {parseArg,resolveOne,resolveAll,pickAmong} from '../server/resolve.mjs';
import {buildReport,renderMarkdown} from '../server/report.mjs';
import {normalizeSearch,rankCandidates,summarize} from '../server/search.mjs';
import {parseCli,isCliEntry,CACHE_FILE,LAST_JSON} from '../scripts/veto-cli.mjs';
import os from 'node:os';
import path from 'node:path';
import {pathToFileURL,fileURLToPath} from 'node:url';
import samples from '../fixtures/search-samples.json' with {type:'json'};
import {demoMapStats} from '../fixtures/demo.mjs';
// 离线：用真实搜索样本 + 合成战绩
const search=async k=>{const raw=samples.responses[k];if(!raw)return {status:'empty',candidates:[]};const r=normalizeSearch(raw,k);const c=rankCandidates(r.candidates);return {...r,candidates:c,...summarize(k,c)};};
const statsOf=(over={})=>async id=>over[id]||{status:'ready',steamId:id,name:null,matches:50,mapStats:demoMapStats(Number(id.slice(-1))%9)};
const five=['用户2764643','◢◤Avicii◥◣','我的大巴好基','小火龙YEYA','完美霸霸'];
test('parseArg: SteamID64, profiles link, /id/ link, names kept verbatim',()=>{
 assert.deepEqual(parseArg('https://steamcommunity.com/profiles/76561199204459818/'),{kind:'id',input:'https://steamcommunity.com/profiles/76561199204459818/',steamId:'76561199204459818'});
 assert.equal(parseArg('76561199204459818').kind,'id');assert.equal(parseArg('https://steamcommunity.com/id/foo').kind,'invalid');
 assert.deepEqual(parseArg(' ◢◤Avicii◥◣ '),{kind:'name',input:'◢◤Avicii◥◣'});
});
test('five real names: 3 confirmed, default name auto-picked by suffix+score, decorated excluded',async()=>{
 const r=await resolveAll(five,{search,getStats:statsOf()});
 assert.deepEqual(r.map(x=>x.status),['auto','excluded','confirmed','confirmed','confirmed']);
 assert.equal(r[0].steamId,'76561199782764643');assert.match(r[0].avatar||'',/^https:\/\/img\.wmpvp\.com\//);assert.deepEqual(r[0].alternatives.map(a=>a.steamId).slice(0,1),['76561199732764643']);assert.match(r[0].alternatives[0].avatar||'',/^https:\/\/img\.wmpvp\.com\//);
 assert.match(r[1].reason,/去装饰后有 \d+ 个相近账号/);assert.ok(r[1].alternatives.length>0);
});
test('picked account hidden → falls back to next same-name; all hidden → excluded with reason',async()=>{
 let r=await resolveOne('用户2764643',{search,getStats:statsOf({'76561199782764643':{status:'hidden',message:'资料未公开'}})});
 assert.equal(r.status,'auto');assert.equal(r.steamId,'76561199732764643');
 r=await resolveOne('我的大巴好基',{search,getStats:statsOf({'76561199204459818':{status:'hidden',message:'x'}})});
 assert.equal(r.status,'excluded');assert.match(r.reason,/资料未公开/);
 r=await resolveOne('完全不存在',{search,getStats:statsOf()});assert.equal(r.status,'excluded');assert.match(r.reason,/没有找到/);
 r=await resolveOne('x',{search:async()=>({status:'error',message:'搜索接口 HTTP 429'}),getStats:statsOf()});assert.equal(r.status,'excluded');assert.match(r.reason,/429/);
});
test('same-name tie without ladder score picks most matches',async()=>{
 const s=async()=>({status:'ready',candidates:[{steamId:'76561198000000201',name:'a',exact:true,level:'exact'},{steamId:'76561198000000202',name:'a',exact:true,level:'exact'}]});
 const r=await resolveOne('a',{search:s,getStats:async id=>({status:'ready',matches:id.endsWith('2')?90:3,mapStats:[]})});
 assert.equal(r.steamId,'76561198000000202');assert.equal(r.status,'auto');assert.match(r.reason,/场次最多/);
 assert.equal(pickAmong([{steamId:'76561199732764643'},{steamId:'76561199000000000',pvpScore:2000}],'用户2764643')[0].steamId,'76561199732764643');
});
test('report degrades: N=0 says nothing, N<=2 warns, dedupes same account, lists pending',async()=>{
 let md=renderMarkdown(buildReport([{status:'excluded',input:'x',reason:'没有找到该昵称',alternatives:[]}]));
 assert.match(md,/已用 0\/1/);assert.match(md,/无法给出选图建议/);assert.doesNotMatch(md,/\*\*BAN/);
 const r=await resolveAll(['我的大巴好基','76561199204459818'],{search,getStats:statsOf()});
 const rep=buildReport(r);md=renderMarkdown(rep);assert.equal(rep.used.opp,1);assert.match(md,/同一账号，已去重/);assert.match(md,/置信度低/);
 const full=renderMarkdown(buildReport(await resolveAll(five,{search,getStats:statsOf()})));
 assert.match(full,/已用 4\/5/);assert.match(full,/\*\*BAN\*\*/);assert.match(full,/用户2764643 → 自动选 76561199782764643，待确认/);assert.match(full,/◢◤Avicii◥◣：未使用/);assert.match(full,/\| 地图 \| 总场次/);
});
test('CLI args: --mine switches team, flags parsed, >5 rejected, missing image path before flag rejected',()=>{
 assert.deepEqual(parseCli(['a','b','--mine','c','--json']),{opp:['a','b'],mine:['c'],images:[],mineImages:[],json:true,cache:true});assert.deepEqual(parseCli(['--image','x.png','--mine-image','y.png']).images,['x.png']);assert.throws(()=>parseCli(['--image']));assert.throws(()=>parseCli(['--image','--json']));
 assert.throws(()=>parseCli(['1','2','3','4','5','6']));
 const cross=buildReport([{status:'confirmed',input:'a',steamId:'76561199204459818',name:'a',stats:{status:'ready',mapStats:[]}}],[{status:'confirmed',input:'a',steamId:'76561199204459818',name:'a',stats:{status:'ready',mapStats:[]}}]);
 assert.equal(cross.used.opp,1);assert.equal(cross.used.mine,0);assert.equal(cross.mine[0].status,'excluded');
});
test('gate.refund: cache hits do not consume the 1s spacing; network calls still do',async()=>{
 const {Gate}=await import('../server/gate.mjs');const g=new Gate(200);const t0=Date.now();
 await g.run(async()=>g.refund());await g.run(async()=>g.refund());assert.ok(Date.now()-t0<100);
 await g.run(async()=>1);const t1=Date.now();await g.run(async()=>1);assert.ok(Date.now()-t1>=190);
});

test('CLI cache/json paths use os.tmpdir (Windows-safe); isCliEntry uses pathToFileURL',()=>{
 assert.equal(CACHE_FILE,path.join(os.tmpdir(),'cs2-veto-cache.json'));
 assert.equal(LAST_JSON,path.join(os.tmpdir(),'cs2-veto-last.json'));
 const cli=new URL('../scripts/veto-cli.mjs',import.meta.url);
 assert.equal(isCliEntry(cli.href,fileURLToPath(cli)),true);
 assert.equal(isCliEntry(cli.href,'/tmp/not-the-cli.mjs'),false);
 assert.equal(isCliEntry(cli.href,''),false);
 assert.notEqual(isCliEntry('file:///D:/app/scripts/veto-cli.mjs','file://D:\\app\\scripts\\veto-cli.mjs'),true); // 旧写法 file://+argv 不能当相等依据
});
