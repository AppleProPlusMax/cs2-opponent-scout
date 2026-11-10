#!/usr/bin/env node
// 截图 → 分析：node scripts/veto-cli.mjs "名1" "名2" … [--mine "我方1" …] [--json] [--no-cache]
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {pathToFileURL} from 'node:url';
import {Gate} from '../server/gate.mjs';
import {StatsClient} from '../server/stats.mjs';
import {SearchClient} from '../server/search.mjs';
import {resolveAll} from '../server/resolve.mjs';
import {buildReport,renderMarkdown} from '../server/report.mjs';

export const CACHE_FILE=path.join(os.tmpdir(),'cs2-veto-cache.json');
export const LAST_JSON=path.join(os.tmpdir(),'cs2-veto-last.json');
const TTL=600000;

export function isCliEntry(metaUrl,argv1){
  if(!argv1)return false;
  try{
    const a=pathToFileURL(path.resolve(argv1)).href;
    return process.platform==='win32'?a.toLowerCase()===String(metaUrl).toLowerCase():a===metaUrl;
  }catch{return false;}
}

export function parseCli(argv){
  const opp=[],mine=[],images=[],mineImages=[];let target=opp,json=false,cache=true;
  for(let i=0;i<argv.length;i++){const a=argv[i];
    if(a==='--image'||a==='--mine-image'){const f=argv[++i];if(!f||f.startsWith('-'))throw Error(a+' 需要图片路径');(a==='--image'?images:mineImages).push(f);continue;}
    if(a==='--mine'){target=mine;continue;}if(a==='--opp'){target=opp;continue;}if(a==='--json'){json=true;continue;}if(a==='--no-cache'){cache=false;continue;}if(a==='-h'||a==='--help')return {help:true};target.push(a);}
  if(opp.length>5||mine.length>5)throw Error('每队最多 5 人');
  return {opp,mine,images,mineImages,json,cache};
}

/** 跨次运行的磁盘缓存（10 分钟）与熔断状态：只缓存成功响应，不缓存错误。路径用 os.tmpdir()，Windows / Linux 都可用。 */
function diskFetcher(enabled,gate){
  let store={entries:{},blockedUntil:0};
  try{if(enabled)store=JSON.parse(fs.readFileSync(CACHE_FILE,'utf8'));}catch{}
  store.entries||={};
  const save=()=>{if(!enabled)return;try{fs.writeFileSync(CACHE_FILE,JSON.stringify(store),{mode:0o600});}catch{}};
  const fetcher=async(url,opts)=>{
    const key=url+' '+opts.body;const hit=store.entries[key];
    if(hit&&Date.now()-hit.at<TTL){gate.refund();return new Response(hit.body,{status:200});}
    const res=await fetch(url,opts);const body=await res.text();
    let good=false;try{const j=JSON.parse(body);good=j.statusCode===0||j.code===1;}catch{}
    if(res.ok&&good){store.entries[key]={at:Date.now(),body};for(const k of Object.keys(store.entries))if(Date.now()-store.entries[k].at>TTL)delete store.entries[k];save();}
    return new Response(body,{status:res.status});
  };
  return {fetcher,store,save};
}

async function main(){
  let cli;try{cli=parseCli(process.argv.slice(2));}catch(e){console.error(e.message);process.exit(2);}
  if(cli.help||(!cli.opp.length&&!cli.images.length)){console.log('用法：node scripts/veto-cli.mjs "对手1" … [--mine "我方1" …] [--image 截图.png …] [--mine-image 我方截图.png] [--json]\n  参数可为昵称（照截图原样）、SteamID64 或 steamcommunity.com/profiles/ 链接。');process.exit(cli.help?0:2);}
  console.error('ℹ️ 个人使用的低频查询：单并发、≥1秒间隔、无重试、缓存10分钟；遇到限流/拒绝会暂停30分钟。');
  const gate=new Gate(1000);const disk=diskFetcher(cli.cache,gate);
  if(disk.store.blockedUntil>Date.now())gate.blockedUntil=disk.store.blockedUntil;
  const stats=new StatsClient({gate,fetcher:disk.fetcher}),search=new SearchClient({gate,fetcher:disk.fetcher});
  const deps={search:k=>search.search(k),getStats:id=>stats.get(id)};
  const fromImages=async(files,label)=>{
    if(!files.length)return [];
    const {recognizeNames}=await import('../server/image-ocr.mjs');const out=[];
    for(const f of files){
      let r;try{r=await recognizeNames(fs.readFileSync(f));}catch(e){console.log(`> 截图 ${f}：识别失败 — ${e.message}`);continue;}
      console.log(`> 截图识别（${label}）${f}：${r.names.length} 个昵称，${r.ms} ms${r.cached?'（缓存）':''}${r.warning?'\n> ⚠ '+r.warning:''}`);
      r.names.forEach((n,i)=>console.log(`>  ${i+1}. ${n.name}  ${Math.round(n.confidence*100)}%${n.low?(n.trimmed?' ⚠ 装饰符号已去掉':' ⚠ 低置信度'):''}${n.raw!==n.name?`（原文 ${n.raw}）`:''}`));
      for(const n of r.names)if(!out.some(o=>o.name===n.name))out.push({name:n.name,decorated:n.decorated});
    }
    if(out.length>5)console.log(`> ⚠ ${label}识别到 ${out.length} 个名字，只用前 5 个：${out.slice(5).map(o=>o.name).join('、')} 未使用`);
    if(files.length)console.log('');
    return out.slice(0,5);
  };
  const oppIn=[...cli.opp,...await fromImages(cli.images,'对手')].slice(0,5),mineIn=[...cli.mine,...await fromImages(cli.mineImages,'我方')].slice(0,5);
  if(!oppIn.length){console.log('一个对手昵称都没识别到，无法分析。');process.exit(0);}
  const opp=await resolveAll(oppIn,deps),mine=await resolveAll(mineIn,deps);
  if(gate.blockedUntil>Date.now()){disk.store.blockedUntil=gate.blockedUntil;disk.save();}
  const rep=buildReport(opp,mine);
  console.log(renderMarkdown(rep));
  if(cli.json){fs.writeFileSync(LAST_JSON,JSON.stringify(rep,null,1));console.error('完整 JSON：'+LAST_JSON);}
  process.exit(0);
}
if(isCliEntry(import.meta.url,process.argv[1]))main();
