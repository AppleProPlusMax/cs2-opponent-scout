#!/usr/bin/env node
// 截图 → 分析：node scripts/veto-cli.mjs "名1" "名2" … [--mine "我方1" …] [--json] [--no-cache]
import fs from 'node:fs';
import {Gate} from '../server/gate.mjs';
import {StatsClient} from '../server/stats.mjs';
import {SearchClient} from '../server/search.mjs';
import {resolveAll} from '../server/resolve.mjs';
import {buildReport,renderMarkdown} from '../server/report.mjs';
const CACHE_FILE='/tmp/veto-cache.json',TTL=600000;
export function parseCli(argv){
  const opp=[],mine=[];let target=opp,json=false,cache=true;
  for(const a of argv){if(a==='--mine'){target=mine;continue;}if(a==='--opp'){target=opp;continue;}if(a==='--json'){json=true;continue;}if(a==='--no-cache'){cache=false;continue;}if(a==='-h'||a==='--help')return {help:true};target.push(a);}
  if(opp.length>5||mine.length>5)throw Error('每队最多 5 人');
  return {opp,mine,json,cache};
}
/** 跨次运行的磁盘缓存（10 分钟）与熔断状态：只缓存成功响应，不缓存错误。 */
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
  if(cli.help||!cli.opp.length){console.log('用法：node scripts/veto-cli.mjs "对手1" … [--mine "我方1" …] [--json]\n  参数可为昵称（照截图原样）、SteamID64 或 steamcommunity.com/profiles/ 链接。');process.exit(cli.help?0:2);}
  console.error('ℹ️ 个人使用的低频查询：单并发、≥1秒间隔、无重试、缓存10分钟；遇到限流/拒绝会暂停30分钟。');
  const gate=new Gate(1000);const disk=diskFetcher(cli.cache,gate);
  if(disk.store.blockedUntil>Date.now())gate.blockedUntil=disk.store.blockedUntil;
  const stats=new StatsClient({gate,fetcher:disk.fetcher}),search=new SearchClient({gate,fetcher:disk.fetcher});
  const deps={search:k=>search.search(k),getStats:id=>stats.get(id)};
  const opp=await resolveAll(cli.opp,deps),mine=await resolveAll(cli.mine,deps);
  if(gate.blockedUntil>Date.now()){disk.store.blockedUntil=gate.blockedUntil;disk.save();}
  const rep=buildReport(opp,mine);
  console.log(renderMarkdown(rep));
  if(cli.json){fs.writeFileSync('/tmp/veto-last.json',JSON.stringify(rep,null,1));console.error('完整 JSON：/tmp/veto-last.json');}
  process.exit(0);
}
if(import.meta.url===`file://${process.argv[1]}`)main();
