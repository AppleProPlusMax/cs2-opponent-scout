import {test} from 'node:test';
import assert from 'node:assert/strict';
import {isTypingTarget,formatHttpError,isImageFile,parseQuickNames,splitTwoTeamOcr,formatVetoSummary,formatTierSummary,sortMatrixMaps} from '../src/ui-utils.mjs';
import {createOcrQueue} from '../server/ocr-queue.mjs';
import {maybeGzip} from '../server/compress.mjs';
import {fingerprint} from '../server/image-ocr.mjs';
import {createHash} from 'node:crypto';

test('isTypingTarget: inputs yes, drop zone / document no',()=>{
 assert.equal(isTypingTarget({tagName:'INPUT'}),true);
 assert.equal(isTypingTarget({tagName:'TEXTAREA'}),true);
 assert.equal(isTypingTarget({tagName:'DIV',isContentEditable:true}),true);
 assert.equal(isTypingTarget({tagName:'DIV',closest:()=>null}),false);
 assert.equal(isTypingTarget(null),false);
});
test('isImageFile accepts type or extension; rejects text',()=>{
 assert.equal(isImageFile({type:'image/png',name:'a.png'}),true);
 assert.equal(isImageFile({type:'',name:'shot.JPEG'}),true);
 assert.equal(isImageFile({type:'text/plain',name:'a.txt'}),false);
 assert.equal(isImageFile(null),false);
});
test('formatHttpError annotates 429 / circuit breaker',()=>{
 assert.match(formatHttpError({status:429,retryAfter:5,message:'每5秒最多提交一次分析'}),/5 秒后再试/);
 assert.match(formatHttpError({message:'上游访问受限，冷却30分钟；不会自动重试。'}),/不会自动重试/);
 assert.equal(formatHttpError({message:'识别失败'}),'识别失败');
});
test('OCR queue: same buffer is deduped; overflow returns 429; order is serial',async()=>{
 const calls=[];let active=0,max=0;
 const q=createOcrQueue({
  fingerprint:b=>'k:'+b.toString(),
  maxPending:2,
  run:async b=>{active++;max=Math.max(max,active);calls.push(b.toString());await new Promise(r=>setTimeout(r,20));active--;return {ok:b.toString()};},
 });
 const a=Buffer.from('A'),a2=Buffer.from('A'),c=Buffer.from('C');
 const pa=q.enqueue(a),pb=q.enqueue(a2);
 assert.equal(pa,pb,'同一内容应复用 in-flight Promise');
 const pc=q.enqueue(c);
 const [ra,rc]=await Promise.all([pa,pc]);
 assert.equal(ra.ok,'A');assert.equal(rc.ok,'C');
 assert.deepEqual(calls,['A','C']);
 assert.equal(max,1);
 let release;const started=new Promise(ok=>{
  const q2=createOcrQueue({fingerprint:b=>b.toString(),maxPending:1,run:()=>new Promise(r=>{release=r;ok();})});
  q2.enqueue(Buffer.from('x'));
  assert.throws(()=>q2.enqueue(Buffer.from('y')),/排队已满/);
 });
 await started;
 release();
});
test('maybeGzip skips tiny / event-stream; gzips JSON when asked',async()=>{
 const headers={};
 const reply={getHeader:k=>headers[k],header:(k,v)=>{headers[k]=v;},removeHeader:k=>{delete headers[k];}};
 const small=await maybeGzip({headers:{'accept-encoding':'gzip'}},{...reply,getHeader:()=>'application/json'},'{"a":1}');
 assert.equal(typeof small,'string');
 headers['content-type']='application/json';
 const reply2={_h:{'content-type':'application/json'},getHeader(k){return this._h[k];},header(k,v){this._h[k]=v;},removeHeader(k){delete this._h[k];}};
 const body=JSON.stringify({x:'y'.repeat(800)});
 const out=await maybeGzip({headers:{'accept-encoding':'gzip, deflate'}},reply2,body);
 assert.ok(Buffer.isBuffer(out));assert.ok(out.length<body.length);assert.equal(reply2._h['Content-Encoding'],'gzip');
 const skip=await maybeGzip({headers:{'accept-encoding':'gzip'}},{getHeader:()=>'text/event-stream',header(){},removeHeader(){}}, 'data: '+ 'x'.repeat(800));
 assert.equal(typeof skip,'string');
});
test('fingerprint is stable for the same bytes',()=>{
 const b=Buffer.from('hello');
 assert.equal(fingerprint(b),fingerprint(Buffer.from('hello')));
 assert.notEqual(fingerprint(b),fingerprint(Buffer.from('hallo')));
 assert.match(fingerprint(b),new RegExp(createHash('sha256').update(b).digest('hex')));
});
test('OCR queue: rejected job does not become an unhandled rejection; queue continues',async()=>{
 let leaked=0;
 const on=()=>{leaked++;};
 process.on('unhandledRejection',on);
 const q=createOcrQueue({fingerprint:()=>'bad',run:async()=>{throw Object.assign(Error('无法识别的图片格式'),{statusCode:415});}});
 await assert.rejects(q.enqueue(Buffer.from('fake')),/无法识别/);
 await new Promise(r=>setImmediate(r));
 await new Promise(r=>setImmediate(r));
 process.off('unhandledRejection',on);
 assert.equal(leaked,0,'job.finally 必须消化拒绝，避免 opencv abort 退出进程');
 const q2=createOcrQueue({fingerprint:b=>b.toString(),run:async b=>{if(b.toString()==='bad')throw Error('no');return {ok:b.toString()};}});
 await assert.rejects(q2.enqueue(Buffer.from('bad')),/no/);
 assert.deepEqual(await q2.enqueue(Buffer.from('ok')),{ok:'ok'});
});

test('parseQuickNames: handles single name with space, multi-line paste, comma/pipe, and multiple SteamIDs',()=>{
 assert.deepEqual(parseQuickNames('Team Spirit'),['Team Spirit']);
 assert.deepEqual(parseQuickNames('Aster, 夜航\n冰美式；north.'),['Aster','夜航','冰美式','north.']);
 assert.deepEqual(parseQuickNames('76561198000000001 https://steamcommunity.com/profiles/76561198000000002/'),['76561198000000001','76561198000000002']);
 assert.equal(parseQuickNames('a,b,c,d,e,f,g',5).length,5);
});

test('splitTwoTeamOcr: splits >5 OCR names into primary (5) and secondary (up to 5)',()=>{
 const s1=splitTwoTeamOcr([1,2,3,4,5]);
 assert.equal(s1.split,false);assert.equal(s1.primary.length,5);assert.equal(s1.secondary.length,0);
 const s2=splitTwoTeamOcr([1,2,3,4,5,6,7,8]);
 assert.equal(s2.split,true);assert.deepEqual(s2.primary,[1,2,3,4,5]);assert.deepEqual(s2.secondary,[6,7,8]);
});

test('formatVetoSummary & sortMatrixMaps: formats chat copy text and sorts matrix rows',()=>{
 const summary=formatVetoSummary({
  ban:[{zh:'荒漠迷城',score:75.1},{zh:'炙热沙城Ⅱ',score:68.3}],
  pick:[{zh:'远古遗迹',score:29.2},{zh:'核子危机',score:-2.5}],
 });
 assert.match(summary,/优先BAN：1\.荒漠迷城\(75\.1\) 2\.炙热沙城Ⅱ\(68\.3\)/);
 assert.match(summary,/建议PICK：1\.远古遗迹\(\+29\.2\) 2\.核子危机\(-2\.5\)/);
 const maps=[
  {id:'a',opp:{comfort:50,matches:10},delta:5},
  {id:'b',opp:{comfort:80,matches:30},delta:-10},
  {id:'c',opp:{comfort:40,matches:20},delta:15},
 ];
 assert.deepEqual(sortMatrixMaps(maps,'threat').map(m=>m.id),['b','a','c']);
 assert.deepEqual(sortMatrixMaps(maps,'advantage').map(m=>m.id),['c','a','b']);
 assert.deepEqual(sortMatrixMaps(maps,'matches').map(m=>m.id),['b','c','a']);
 const tierText=formatTierSummary([
  {name:'Aster',tier:'upper',rating:1.18},
  {name:'夜航',tier:'middle',rating:1.06},
  {name:'M1RAGE',tier:'lower',rating:0.94},
  {name:'north.',tier:'unknown',rating:null},
 ]);
 assert.equal(tierText,'【对手实力分层】上等马：Aster(R1.18) ｜ 中等马：夜航(R1.06) ｜ 下等马：M1RAGE(R0.94)');
 assert.equal(formatTierSummary([{name:'x',tier:'unknown'}]),'');
});
