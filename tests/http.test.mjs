import {test} from 'node:test';
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {demoIds,makeRoster} from '../fixtures/demo.mjs';
import fs from 'node:fs/promises';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
const headers={'Content-Type':'application/json','X-Scout-Local':'1'};
async function runServer(t,port,demo=false,extraEnv={}){
 const child=spawn(process.execPath,['server/index.mjs',...(demo?['--demo']:[])],{env:{...process.env,SCOUT_PORT:String(port),...extraEnv},stdio:['ignore','pipe','pipe']});
 t.after(()=>child.kill('SIGTERM'));
 await new Promise((resolve,reject)=>{const timer=setTimeout(()=>reject(Error('助手启动超时')),8000);child.stdout.on('data',chunk=>{if(chunk.toString().includes('http://')){clearTimeout(timer);resolve();}});child.on('exit',c=>{clearTimeout(timer);if(c)reject(Error('助手退出 '+c));});});
 return {url:`http://127.0.0.1:${port}`,child};
}
test('demo HTTP returns five synthetic cards and refuses real stats queries',async t=>{
 const {url}=await runServer(t,33210,true);
 const s=await (await fetch(url+'/api/state')).json();assert.equal(s.demo,true);assert.equal(s.cards.length,5);assert.equal(s.cards.filter(c=>c.status==='ready').length,4);assert.equal(s.cards[4].status,'hidden');
 assert.equal((await fetch(url+'/api/manual',{method:'POST',headers,body:JSON.stringify({text:demoIds.slice(0,5).join(' ')})})).status,400);
 const page=await fetch(url);assert.equal(page.status,200);assert.match(page.headers.get('content-security-policy'),/frame-ancestors 'none'/);
 const es=await fetch(url+'/api/events');const reader=es.body.getReader();const data=await reader.read();assert.match(new TextDecoder().decode(data.value),/"demo":true/);await reader.cancel();
});
test('production defaults offline, enforces same-origin, GSI pairing and local identity',async t=>{
 const {url}=await runServer(t,33211);
 let s=await (await fetch(url+'/api/state')).json();assert.equal(s.online,false);assert.equal(s.cards.length,0);
 assert.equal((await fetch(url+'/api/reset',{method:'POST',headers:{...headers,Origin:'https://evil.example'},body:'{}'})).status,403);
 assert.equal((await fetch(url+'/api/reset',{method:'POST',headers:{'Content-Type':'application/json'},body:'{}'})).status,403);
 assert.equal((await fetch(url+'/gsi',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({provider:{appid:730,steamid:demoIds[0]}})})).status,403);
 const cfg=await (await fetch(url+'/api/gsi-config')).text();const token=cfg.match(/"token" "([a-f0-9]+)"/)[1];
 const dir=await fs.mkdtemp(path.join(os.tmpdir(),'scout-http-'));const file=path.join(dir,'client.log');await fs.writeFile(file,'old\n');t.after(()=>fs.rm(dir,{recursive:true,force:true}));
 const watched=await fetch(url+'/api/watch',{method:'POST',headers,body:JSON.stringify({path:file})});assert.equal(watched.status,200);
 await fs.appendFile(file,'SCOUT_FIXTURE '+JSON.stringify(makeRoster())+'\n');
 const gsi={auth:{token},provider:{appid:730,steamid:demoIds[0]},player:{steamid:demoIds[5],state:{health:100}},map:{name:'de_mirage',phase:'live'},allplayers:{secret:{state:{health:5},position:'secret-location'}}};
 const r=await fetch(url+'/gsi',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(gsi)});assert.equal(r.status,200);
 s=await (await fetch(url+'/api/state')).json();assert.equal(s.localId,demoIds[0]);assert.equal(s.game.map,'de_mirage');assert.equal(s.cards.length,0);assert.equal(JSON.stringify(s).includes('secret-location'),false);assert.equal(JSON.stringify(s).includes('health'),false);
 assert.equal((await fetch(url+'/api/manual',{method:'POST',headers,body:JSON.stringify({text:demoIds.slice(0,5).join(' ')})})).status,400);
});

test('offline fixture watcher drives five cards through stable halftime roster',async t=>{
 const {url}=await runServer(t,33212,true);
 const dir=await fs.mkdtemp(path.join(os.tmpdir(),'scout-replay-'));const file=path.join(dir,'client.log');await fs.writeFile(file,'');t.after(()=>fs.rm(dir,{recursive:true,force:true}));
 const watched=await fetch(url+'/api/watch',{method:'POST',headers,body:JSON.stringify({path:file})});assert.equal(watched.status,200);
 const roster=makeRoster();await fs.appendFile(file,'SCOUT_FIXTURE '+JSON.stringify(roster)+'\n');
 async function until(predicate){const deadline=Date.now()+4000;let s;while(Date.now()<deadline){s=await (await fetch(url+'/api/state')).json();if(predicate(s))return s;await new Promise(r=>setTimeout(r,100));}throw Error('本机fixture链路超时');}
 let s=await until(s=>s.cards.length===5&&s.status==='ready');const before=s.cards.map(c=>c.steamId);assert.deepEqual(before,demoIds.slice(5));
 roster.players.forEach(p=>p.side=p.side==='CT'?'T':'CT');roster.timestamp=Date.now();await fs.appendFile(file,'SCOUT_FIXTURE '+JSON.stringify(roster)+'\n');
 s=await until(s=>s.log.lines>=2);assert.deepEqual(s.cards.map(c=>c.steamId),before);assert.equal(s.demo,true);
});

test('custom domain allowlist accepts configured Host and Origin while blocking others and local-only endpoints',async t=>{
 const port=33213;
 await runServer(t,port,true,{SCOUT_ALLOWED_HOSTS:'Scout.Example.com',SCOUT_PUBLIC_ORIGIN:'https://portal.example.com:8443'});
 const req=(method,reqPath,reqHeaders,body)=>new Promise((resolve,reject)=>{
  const r=http.request({host:'127.0.0.1',port,path:reqPath,method,headers:reqHeaders},res=>{const chunks=[];res.on('data',c=>chunks.push(c));res.on('end',()=>resolve({status:res.statusCode,body:Buffer.concat(chunks).toString()}));});
  r.on('error',reject);if(body)r.write(body);r.end();
 });
 assert.equal((await req('POST','/api/reset',{...headers,Host:'scout.example.com',Origin:'https://scout.example.com','Content-Length':2},'{}')).status,200);
 assert.equal((await req('GET','/api/state',{Host:'portal.example.com:8443',Origin:'https://portal.example.com:8443'})).status,200);
 assert.equal((await req('POST','/api/reset',{...headers,Host:'evil.example',Origin:'https://evil.example','Content-Length':2},'{}')).status,403);
 assert.equal((await req('POST','/api/reset',{...headers,Host:'scout.example.com',Origin:'https://evil.example','Content-Length':2},'{}')).status,403);
 // Local-only server endpoints are blocked or sanitized when accessed via external domain
 assert.equal((await req('POST','/api/watch',{...headers,Host:'scout.example.com','Content-Length':2},'{}')).status,403);
 assert.equal((await req('POST','/api/ocr/run',{...headers,Host:'scout.example.com','Content-Length':2},'{}')).status,403);
 assert.equal((await req('POST','/api/ocr/result',{...headers,Host:'scout.example.com','Content-Length':2},'{}')).status,403);
 assert.equal((await req('POST','/gsi',{'Content-Type':'application/json',Host:'scout.example.com','Content-Length':2},'{}')).status,403);
 assert.equal((await req('GET','/api/gsi-config',{Host:'scout.example.com'})).status,403);
 const setupRes=await req('GET','/api/setup',{Host:'scout.example.com'});
 assert.equal(setupRes.status,200);assert.deepEqual(JSON.parse(setupRes.body).paths,[]);assert.equal(JSON.parse(setupRes.body).publicAccess,true);
 // Even if reverse proxy passes Host: 127.0.0.1:port, X-Forwarded-For / X-Real-IP marks request non-local
 assert.equal((await req('POST','/api/watch',{...headers,'X-Real-IP':'1.2.3.4','Content-Length':2},'{}')).status,403);
 assert.equal((await req('POST','/api/ocr/run',{...headers,'X-Forwarded-For':'1.2.3.4','Content-Length':2},'{}')).status,403);
 assert.equal((await req('GET','/api/gsi-config',{'X-Real-IP':'1.2.3.4'})).status,403);
});

test('SCOUT_ACCESS_TOKEN enforces auth and security headers are set',async t=>{
 const {url}=await runServer(t,33214,true,{SCOUT_ACCESS_TOKEN:'s3cr3t-pass'});
 const unauth=await fetch(url+'/api/state');
 assert.equal(unauth.status,401);
 assert.match(unauth.headers.get('www-authenticate')||'',/Basic/);
 assert.equal((await fetch(url+'/api/state',{headers:{Authorization:'Basic '+Buffer.from('u:wrong').toString('base64')}})).status,401);
 const ok=await fetch(url+'/api/state',{headers:{Authorization:'Basic '+Buffer.from('u:s3cr3t-pass').toString('base64')}});
 assert.equal(ok.status,200);
 assert.equal(ok.headers.get('x-frame-options'),'DENY');
 assert.equal(ok.headers.get('cache-control'),'no-store');
 assert.equal((await fetch(url+'/api/state',{headers:{Authorization:'Bearer s3cr3t-pass'}})).status,200);
});
