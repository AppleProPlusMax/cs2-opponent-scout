import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {spawn} from 'node:child_process';
import sharp from 'sharp';
import {recognizeNames,extractNames,cleanName,findColumns,inspectImage,columnWarning,orientedSize,clearOcrCache} from '../server/image-ocr.mjs';
import {resolveOne} from '../server/resolve.mjs';
import {normalizeSearch,rankCandidates,summarize,coreName} from '../server/search.mjs';
import samples from '../fixtures/search-samples.json' with {type:'json'};
const SAMPLE=fs.readFileSync(new URL('../fixtures/user-opponent-panel.png',import.meta.url));
const EXPECTED=['用户2764643','◢◤Avicii◥◣','我的大巴好基','小火龙YEYA','完美霸霸'];
function spawnDemo(t,port){
 const child=spawn(process.execPath,['server/index.mjs','--demo'],{env:{...process.env,SCOUT_PORT:String(port)},stdio:['ignore','pipe','pipe']});
 child.stderr.on('data',()=>{});
 t.after(()=>{try{child.kill('SIGKILL');}catch{}});
 return new Promise((res,rej)=>{
  const tm=setTimeout(()=>rej(Error('server listen timeout :'+port)),8000);
  child.stdout.on('data',d=>{if(String(d).includes('http://')){clearTimeout(tm);res(child);}});
  child.on('exit',(c,s)=>{clearTimeout(tm);rej(Error('server exited '+c+'/'+s));});
 });
}
test('OCR integration on the real panel sample: 5 names, order kept, decorated name tolerated',{timeout:60000},async()=>{
 clearOcrCache();
 const r=await recognizeNames(SAMPLE);
 assert.equal(r.names.length,5,JSON.stringify(r.names.map(n=>n.raw)));
 r.names.forEach((n,i)=>assert.equal(coreName(n.name).toLowerCase(),coreName(EXPECTED[i]).toLowerCase(),`#${i+1} ${n.raw}`));
 assert.ok(r.names[1].low&&r.names[1].decorated,'装饰昵称必须标为低置信度/带装饰');
 assert.ok(r.names.filter((_,i)=>i!==1).every(n=>!n.low));
 assert.ok(!r.names.some(n=>/队伍|de/.test(n.name)),'左侧无关文字不能混入');
 assert.equal(r.cached,false);assert.equal(r.warning,null);
 const hit=await recognizeNames(SAMPLE);
 assert.equal(hit.cached,true);assert.deepEqual(hit.names.map(n=>n.name),r.names.map(n=>n.name));
 assert.ok(hit.ms<=r.ms);
});
test('cleanName trims digits glued to decorated Latin names, keeps real digits',()=>{
 assert.deepEqual(cleanName('4Avicli47'),{name:'Avicli',trimmed:true});assert.deepEqual(cleanName('Avicii4'),{name:'Avicii',trimmed:true});
 assert.deepEqual(cleanName('用户2764643'),{name:'用户2764643',trimmed:false});assert.equal(cleanName('★小 火 龙').name,'小火龙');assert.equal(cleanName('ＹＥＹＡ').name,'YEYA');
});
test('extractNames drops UI noise, watermark, numbers, left-edge text; caps at 10; keeps low-confidence',()=>{
 const b=(text,cx,cy,conf=0.99,w=60)=>({text,conf,cx,cy,x0:cx-w/2,x1:cx+w/2,y0:cy-7,y1:cy+7,w,h:14});
 const n=extractNames([b('的队伍',20,350,0.99,40),b('PAA',145,460,0.78),b('12',145,10),b('完美霸霸',145,526),b('用户2764643',145,120),b('模糊名',145,300,0.5)],{width:210});
 assert.deepEqual(n.map(x=>x.name),['用户2764643','模糊名','完美霸霸']);assert.equal(n[1].low,true);
 assert.equal(extractNames(Array.from({length:15},(_,i)=>b('玩家名'+String.fromCharCode(65+i),145,i*30)),{width:210}).length,10);
});
test('findColumns finds the vertical card list and ignores wide merged boxes',()=>{
 const b=(cx,w=60)=>({cx,w,x0:cx-w/2,x1:cx+w/2});
 const cols=findColumns([b(145),b(146),b(144),b(100,190),b(25,40)],210);
 assert.equal(cols.length,1);assert.ok(cols[0].x0>80&&cols[0].x1<=210);
});
test('image validation: by content not extension; size and format limits',async()=>{
 await assert.rejects(inspectImage(Buffer.from('not an image')),/无法识别/);
 await assert.rejects(inspectImage(Buffer.alloc(9*1024*1024)),/8MB/);
 const svg=Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="10" height="10"/>');await assert.rejects(inspectImage(svg),/不支持/);
 assert.equal((await inspectImage(await sharp({create:{width:4,height:4,channels:3,background:'#000'}}).png().toBuffer())).format,'png');
});
test('decorated OCR name with many same-name accounts is excluded, never guessed',async()=>{
 const search=async k=>{const r=normalizeSearch(samples.responses[k]||{code:1,result:[]},k);const c=rankCandidates(r.candidates);return {...r,candidates:c,...summarize(k,c)};};
 const r=await resolveOne({name:'Avicii',decorated:true},{search,getStats:async id=>({status:'ready',matches:5,mapStats:[]})});
 assert.equal(r.status,'excluded');assert.match(r.reason,/装饰符号/);assert.ok(r.alternatives.length);
 const plain=await resolveOne('Avicii',{search,getStats:async()=>({status:'ready',matches:5,mapStats:[]})});
 assert.equal(plain.status,'excluded');assert.match(plain.reason,/同名账号过多/);
});
test('HTTP: /api/veto/image OCRs in memory; rejects wrong type; names flow resolves in demo',{timeout:90000},async t=>{
 await spawnDemo(t,33230);
 const url='http://127.0.0.1:33230';
 const r=await fetch(url+'/api/veto/image',{method:'POST',headers:{'Content-Type':'image/png','X-Scout-Local':'1'},body:SAMPLE});assert.equal(r.status,200);
 const d=await r.json();assert.equal(d.names.length,5);assert.equal(d.names[0].name,'用户2764643');
 assert.equal((await fetch(url+'/api/veto/image',{method:'POST',headers:{'Content-Type':'text/plain','X-Scout-Local':'1'},body:'x'})).status,415);
 assert.equal((await fetch(url+'/api/veto/image',{method:'POST',headers:{'Content-Type':'image/png','X-Scout-Local':'1'},body:Buffer.from('fake')})).status,415);
 // 损坏图的 415 不得让服务进程退出（opencv abort / 未处理拒绝）
 assert.equal((await fetch(url+'/api/state')).status,200);
 assert.equal((await fetch(url+'/api/veto/image',{method:'POST',headers:{'Content-Type':'image/png'},body:SAMPLE})).status,403);
 assert.equal((await fetch(url+'/api/state')).status,200);
 const n=await fetch(url+'/api/veto/names',{method:'POST',headers:{'Content-Type':'application/json','X-Scout-Local':'1'},body:JSON.stringify({opponents:['Aster','不存在的人',{name:'M1RAGE',decorated:false}]})});assert.equal(n.status,200);
 let s;for(let i=0;i<50;i++){s=await (await fetch(url+'/api/state')).json();if(['ready','partial'].includes(s.veto.status)&&s.veto.resolution.length===3)break;await new Promise(r=>setTimeout(r,100));}
 assert.deepEqual(s.veto.resolution.map(x=>x.status),['confirmed','excluded','confirmed']);assert.equal(s.veto.matrix.oppTotal,2);
});

test('inspectImage uses EXIF-oriented size; rejects oversized sides',async()=>{
 const jpeg=await sharp({create:{width:40,height:20,channels:3,background:'#f00'}}).jpeg().withMetadata({orientation:6}).toBuffer();
 const m=await inspectImage(jpeg);assert.equal(m.width,20);assert.equal(m.height,40);
 assert.equal(orientedSize({width:40,height:20,autoOrient:{width:20,height:40}}).width,20);
 const huge=await sharp({create:{width:8001,height:8,channels:3,background:'#000'}}).png().toBuffer();
 await assert.rejects(inspectImage(huge),/尺寸异常/);
});
test('columnWarning flags two-team screenshots; extractNames keeps column order and treats missing conf as low',()=>{
 assert.equal(columnWarning(1),null);assert.match(columnWarning(2),/2 列/);
 const n=extractNames([{text:'某某玩家',conf:undefined,cx:145,cy:40,x0:120,x1:170,y0:30,y1:50,w:50,h:20}],{width:210});
 assert.equal(n[0].low,true);assert.equal(n[0].confidence,0);
 const twoCols=extractNames([
  {text:'左队一号',conf:0.98,cx:120,cy:100,x0:90,x1:150,y0:90,y1:110,w:60,h:20,column:0},
  {text:'右队一号',conf:0.98,cx:420,cy:98,x0:390,x1:450,y0:88,y1:108,w:60,h:20,column:1},
  {text:'左队二号',conf:0.98,cx:120,cy:160,x0:90,x1:150,y0:150,y1:170,w:60,h:20,column:0},
  {text:'右队二号',conf:0.98,cx:420,cy:158,x0:390,x1:450,y0:148,y1:168,w:60,h:20,column:1},
 ],{width:600});
 assert.deepEqual(twoCols.map(x=>x.name),['左队一号','左队二号','右队一号','右队二号']);
});

test('HTTP: Cache-Control on OCR hit, Retry-After on burst analysis, same image is queued not 429',{timeout:90000},async t=>{
 await spawnDemo(t,33231);
 const url='http://127.0.0.1:33231',h={'Content-Type':'image/png','X-Scout-Local':'1'};
 const a=await fetch(url+'/api/veto/image',{method:'POST',headers:h,body:SAMPLE});assert.equal(a.status,200);
 const b=await fetch(url+'/api/veto/image',{method:'POST',headers:h,body:SAMPLE});assert.equal(b.status,200);
 assert.equal((await b.json()).cached,true);assert.match(b.headers.get('cache-control')||'',/max-age/);assert.equal(b.headers.get('x-ocr-cache'),'HIT');
 const names={method:'POST',headers:{'Content-Type':'application/json','X-Scout-Local':'1'},body:JSON.stringify({opponents:['Aster']})};
 assert.equal((await fetch(url+'/api/veto/names',names)).status,200);
 const burst=await fetch(url+'/api/veto/names',names);assert.equal(burst.status,429);
 assert.ok(Number(burst.headers.get('retry-after'))>=1);
 const body=await burst.json();assert.ok(body.retryAfter>=1);assert.match(body.error,/每5秒/);
});
