import {isSteamId,opponents} from './parser.mjs';
export class ScoutState {
 constructor(client,onChange=()=>{}){this.client=client;this.onChange=onChange;this.version=0;this.online=false;this.localId=null;this.roster=null;this.cards=[];this.status='waiting';this.message='等待比赛。真实 Wmpvp 分队格式尚待脱敏样本验证。';this.mode='auto';this.game={};this.log={status:'idle',message:'尚未选择日志',lines:0,idsOnly:0};}
 snapshot(){return {status:this.status,message:this.message,localId:this.localId,mode:this.mode,online:this.online,matchId:this.roster?.matchId||null,cards:this.cards,game:this.game,log:this.log,capability:'needs-real-log-adapter',updatedAt:new Date().toISOString()};}
 emit(){this.onChange(this.snapshot());}
 clear(message='等待下一场比赛'){this.version++;this.activeKey=null;this.roster=null;this.cards=[];this.status='waiting';this.message=message;this.emit();}
 setLocal(id){if(!isSteamId(id))return;const changed=this.localId!==id;this.localId=id;if(changed&&this.mode==='auto'){this.version++;this.cards=[];this.resolveRoster();}this.emit();}
 setRoster(roster){this.mode='auto';this.roster=roster;this.resolveRoster();}
 resolveRoster(){
  if(!this.roster){this.status='waiting';return;}
  const enemies=opponents(this.roster,this.localId);
  if(!enemies){this.status='reading';this.message='发现十人稳定分队名单；等待 GSI 确认本机 SteamID。';this.emit();return;}
  if(!this.online){this.status='reading';this.message='已识别五名对手；请先允许本次会话查询非官方统计接口。';this.cards=enemies.map(p=>({...p,status:'pending'}));this.emit();return;}
  this.load(enemies).catch(err=>console.error('[state/load]',err?.message||err));
 }
 async load(players){
  const key=players.map(p=>p.steamId).join(',');if(this.activeKey===key&&this.cards.length===5)return;
  const version=++this.version;this.activeKey=key;this.cards=players.map(p=>({...p,status:'fetching'}));this.status='fetching';this.message='以单并发、每1秒最多一次请求查询；无自动重试。';this.emit();
  await Promise.all(players.map(async(p,i)=>{const data=await this.client.get(p.steamId);if(this.version!==version)return;this.cards[i]={...p,...data,name:data.name||p.name};this.emit();}));
  if(this.version!==version)return;this.status=this.cards.some(c=>c.status==='error')?'error':'ready';this.message=this.status==='error'?'部分来源不可用：请查看卡片错误，不会绕过授权。':'五名对手历史资料已处理。缺失与隐藏不是零。';this.emit();
 }
 manual(ids){this.mode='manual';this.roster=null;this.activeKey=null;this.load(ids.map(steamId=>({steamId}))).catch(err=>console.error('[state/manual]',err?.message||err));}
}
