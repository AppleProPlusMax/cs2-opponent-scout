<script setup>
import {computed,onMounted,onUnmounted,reactive,ref,watch} from 'vue';
import {isTypingTarget,formatHttpError,isImageFile,parseQuickNames,splitTwoTeamOcr,formatVetoSummary,sortMatrixMaps} from './ui-utils.mjs';
const props=defineProps({state:Object,request:Function,action:Function,busy:Boolean});
const emit=defineEmits(['notice']);
const isId=v=>/^\d{17}$/.test(String(v||'').trim());
const slot=()=>({input:'',candidates:[],chosen:null,loading:false,msg:'',page:1,keyword:''});
const teams=reactive({opp:Array.from({length:5},slot),mine:Array.from({length:5},slot)});
const batch=reactive({opp:'',mine:''}),showMine=ref(false),allow=ref(false),titlePattern=ref('完美'),ocrTarget=ref('opp');
const advancedOpen=ref(false),sortMode=ref('default'),copied=ref(false);
const veto=computed(()=>props.state.veto||{players:[],matrix:{maps:[],ban:[],pick:[]},progress:{done:0,total:0}});
const matrix=computed(()=>veto.value.matrix||{maps:[],ban:[],pick:[]});
const sortedMaps=computed(()=>sortMatrixMaps(matrix.value.maps||[],sortMode.value));
const pool=computed(()=>matrix.value.pool||props.state.pool||{});
const oppPlayers=computed(()=>veto.value.players.filter(p=>p.team==='opp'));
const confirmed=t=>teams[t].filter(s=>s.chosen).map(s=>({steamId:s.chosen.steamId,name:s.chosen.name||null}));
const pct=v=>typeof v==='number'?`${Math.round(v*100)}%`:'—';
const fmt=(v,d=2)=>typeof v==='number'?v.toFixed(d):'—';
const heat=v=>typeof v!=='number'?'transparent':`hsl(${Math.round(Math.min(100,Math.max(0,v))*1.2)} 55% ${18+Math.abs(v-50)*0.22}%)`;
const conf={low:'样本少',medium:'中等样本',high:'样本充足'};
const statusText={queued:'排队',fetching:'查询中',ready:'就绪',hidden:'未公开',missing:'无数据',error:'失败'};

const MINE_STORAGE_KEY='scout_saved_mine_v1';
const shot=reactive({
  busy:false,over:false,error:'',warning:'',
  opp:[],mine:[],
  team:'opp',auto:true,ms:null,preview:null,cached:false,
  quickOpp:'',quickMine:'',savedMine:false,cooldown:0,
});
const activeList=computed(()=>shot.team==='mine'?shot.mine:shot.opp);
const hasOppNames=computed(()=>shot.opp.some(n=>n.edited?.trim()));
const hasMineNames=computed(()=>shot.mine.some(n=>n.edited?.trim()));

function loadSavedMine(){
  if(typeof localStorage==='undefined')return;
  try{
    const raw=localStorage.getItem(MINE_STORAGE_KEY);
    if(!raw)return;
    const arr=JSON.parse(raw);
    if(Array.isArray(arr)&&arr.length){
      shot.mine=arr.slice(0,5).map(x=>({name:x.name||'',edited:x.edited||x.name||'',steamId:isId(x.steamId)?x.steamId:null,confidence:null,low:false,manual:true}));
      shot.savedMine=true;
      showMine.value=true;
    }
  }catch{}
}
function saveMineRoster(){
  if(typeof localStorage==='undefined')return;
  try{
    const clean=shot.mine.filter(n=>n.edited?.trim()).slice(0,5).map(n=>({name:n.edited.trim(),edited:n.edited.trim(),steamId:n.steamId||null}));
    if(!clean.length){localStorage.removeItem(MINE_STORAGE_KEY);shot.savedMine=false;emit('notice','已清除保存的我方固定阵容。');return;}
    localStorage.setItem(MINE_STORAGE_KEY,JSON.stringify(clean));
    shot.savedMine=true;
    emit('notice',`已记住我方 ${clean.length} 人阵容，下次打开将自动带入。`);
  }catch{}
}

async function resolve(s,page=1){
  s.msg='';if(page===1)s.candidates=[];const v=s.input.trim();if(!v){s.chosen=null;return;}
  if(isId(v)){s.chosen={steamId:v,name:null};return;}
  s.loading=true;
  try{
    const r=await props.request('/api/search',{allow:true,keyword:v,page});
    allow.value=true;
    const seen=new Set(s.candidates.map(c=>c.steamId));s.candidates=[...s.candidates,...(r.candidates||[]).filter(c=>!seen.has(c.steamId))];
    s.page=page;s.keyword=v;
    s.msg=r.status==='error'?r.message:(r.hint||r.message||'')+(r.fallback?` 已用去装饰关键词“${r.fallback.keyword}”补搜一次。`:'');
    return r;
  }catch(e){s.msg=formatHttpError(e);}finally{s.loading=false;}
}
const levelText={exact:'完全同名',normalized:'同名(忽略全角/空格)',core:'去装饰后相同'};
function choose(s,c){s.chosen={steamId:c.steamId,name:c.name};s.input=c.name||c.steamId;s.candidates=[];s.msg='';}
function reset(s){Object.assign(s,slot());}
async function fillBatch(t){
  const items=batch[t].split(/[\n,，;；\t]+/).map(x=>x.trim()).filter(Boolean).slice(0,5);
  items.forEach((v,i)=>{reset(teams[t][i]);teams[t][i].input=v;});
  for(let i=0;i<items.length;i++)await resolve(teams[t][i]);
}
function useOcr(c){
  const list=ocrTarget.value==='mine'?shot.mine:shot.opp;
  if(list.length<5)list.push({name:c.text,edited:c.text,confidence:null,low:false,manual:true});
  const s=teams[ocrTarget.value].find(x=>!x.chosen&&!x.input)||teams[ocrTarget.value].find(x=>!x.chosen);
  if(s){s.input=c.text;resolve(s);}
}
const analyze=()=>props.action(async()=>{
  await props.request('/api/veto',{allow:true,opponents:confirmed('opp'),mine:showMine.value?confirmed('mine'):[]});
  allow.value=true;
});
const consent=()=>props.action(async()=>{await props.request('/api/settings',{online:allow.value});});

const fileInput=ref(null);
let shotGen=0,shotAbort=null,runLock=false,cooldownTimer=null;

function scheduleRetry(sec){
  clearInterval(cooldownTimer);
  shot.cooldown=Math.max(1,Math.ceil(sec));
  cooldownTimer=setInterval(()=>{
    shot.cooldown--;
    if(shot.cooldown<=0){
      clearInterval(cooldownTimer);cooldownTimer=null;
      runNames();
    }
  },1000);
}

async function makePreview(blob,maxSide=720){
  if(typeof createImageBitmap!=='function')return URL.createObjectURL(blob);
  try{
    const bmp=await createImageBitmap(blob);
    const scale=Math.min(1,maxSide/Math.max(bmp.width,bmp.height));
    const w=Math.max(1,Math.round(bmp.width*scale)),h=Math.max(1,Math.round(bmp.height*scale));
    const c=document.createElement('canvas');c.width=w;c.height=h;
    c.getContext('2d').drawImage(bmp,0,0,w,h);bmp.close?.();
    const out=await new Promise(res=>c.toBlob(res,'image/webp',0.82));
    return URL.createObjectURL(out||blob);
  }catch{return URL.createObjectURL(blob);}
}

const toChip=n=>({...n,edited:n.name,steamId:isId(n.name)?n.name:null});

async function recognize(blob){
  shot.error='';shot.warning='';
  if(!blob)return;
  if(!isImageFile(blob)){shot.error='请提供 PNG / JPEG / WebP / BMP 截图（粘贴或拖入的不是图片）';return;}
  if(blob.size>8*1024*1024){shot.error='图片超过 8MB';return;}
  const gen=++shotGen;
  shotAbort?.abort();
  shotAbort=typeof AbortController==='function'?new AbortController():null;
  if(shot.preview)URL.revokeObjectURL(shot.preview);shot.preview=await makePreview(blob);
  if(gen!==shotGen)return;
  shot.busy=true;shot.cached=false;
  try{
    const type=/^image\//.test(blob.type)?blob.type:'image/png';
    const r=await props.request('/api/veto/image',null,{rawBody:blob,contentType:type,signal:shotAbort?.signal});
    if(gen!==shotGen)return;
    const chips=(r.names||[]).map(toChip);
    shot.ms=r.ms;shot.warning=r.warning||'';shot.cached=!!r.cached;
    if(!chips.length){shot.error='没有识别到昵称，请在右侧直接输入或点击添加。';return;}
    const {primary,secondary,split}=splitTwoTeamOcr(chips);
    if(split){
      shot.opp=primary;shot.mine=secondary;showMine.value=true;
      shot.warning=(shot.warning?shot.warning+' ':'')+`已将前 ${primary.length} 人归为对手、后 ${secondary.length} 人归为我方；若左右相反可点“⇄ 敌我互换”。`;
    }else if(shot.team==='mine'){
      shot.mine=primary;showMine.value=true;
    }else{
      shot.opp=primary;
    }
    if(shot.auto&&shot.opp.some(n=>n.edited?.trim()))await runNames({autoGrant:true});
  }catch(e){
    if(e.name==='AbortError'||e.message==='The user aborted a request.'){if(gen===shotGen)shot.error='已取消识别';return;}
    if(gen===shotGen)shot.error=formatHttpError(e);
  }finally{if(gen===shotGen)shot.busy=false;}
}
function cancelRecognize(){shotGen++;shotAbort?.abort();shot.busy=false;shot.error='已取消识别';}
const onDrop=e=>{shot.over=false;const f=e.dataTransfer?.files?.[0];if(!f){shot.error='没有检测到文件';return;}recognize(f);};
const onPick=e=>{recognize(e.target.files?.[0]);e.target.value='';};
const onPaste=e=>{
  if(isTypingTarget(e.target))return;
  const it=[...(e.clipboardData?.items||[])].find(i=>i.type.startsWith('image/'));
  if(it){e.preventDefault();recognize(it.getAsFile());}
};

function quickAdd(team){
  const key=team==='mine'?'quickMine':'quickOpp';
  const items=parseQuickNames(shot[key],5);
  if(!items.length)return;
  const list=team==='mine'?shot.mine:shot.opp;
  for(const text of items){
    const empty=list.find(x=>!x.edited?.trim());
    if(empty){empty.name=text;empty.edited=text;empty.steamId=isId(text)?text:null;empty.low=false;}
    else if(list.length<5)list.push({name:text,edited:text,steamId:isId(text)?text:null,confidence:null,low:false,manual:true});
  }
  shot[key]='';
  shot.error='';
}
function onQuickPaste(team,e){
  const text=e.clipboardData?.getData('text/plain')||'';
  if(/[\r\n,，;；\t|]/.test(text)){
    e.preventDefault();
    const key=team==='mine'?'quickMine':'quickOpp';
    shot[key]=text;
    quickAdd(team);
  }
}
function addName(team='opp'){
  const list=team==='mine'?shot.mine:shot.opp;
  if(list.length<5)list.push({name:'',edited:'',steamId:null,confidence:null,low:false,manual:true});
}
function swapTeams(){
  const tmp=[...shot.opp];
  shot.opp=[...shot.mine];
  shot.mine=tmp;
  showMine.value=true;
  if(shot.opp.some(n=>n.edited?.trim()))runNames({autoGrant:true});
}
function clearAll(){
  shot.opp=[];shot.error='';shot.warning='';
  props.action(()=>props.request('/api/veto',{clear:true}));
}
function onEditChip(n){
  if(n.steamId&&n.edited.trim()!==n.name){n.steamId=null;}
  n.statusHint=null;
}

const serializeList=list=>list.filter(n=>n.edited?.trim()).slice(0,5).map(n=>{
  const text=n.edited.trim();
  const sid=isId(text)?text:(isId(n.steamId)?n.steamId:undefined);
  return {name:text,decorated:!!n.decorated&&text===n.name,...(sid?{steamId:sid}:{})};
});

async function runNames({autoGrant=true}={}){
  if(runLock)return;
  clearInterval(cooldownTimer);shot.cooldown=0;
  let oppList=serializeList(shot.opp);
  if(!oppList.length&&confirmed('opp').length){
    oppList=confirmed('opp').map(c=>({name:c.name||c.steamId,steamId:c.steamId,decorated:false}));
  }
  if(!oppList.length){shot.error='请至少提供 1 名对手（可粘贴截图、在输入框回车添加，或展开下方高级搜索）';return;}
  const mineList=showMine.value?serializeList(shot.mine):[];
  shot.error='';
  runLock=true;
  try{
    await props.request('/api/veto/names',{
      allow:autoGrant?true:undefined,
      opponents:oppList,
      mine:mineList,
    });
    if(autoGrant)allow.value=true;
  }catch(e){
    if(e?.status===429&&e?.retryAfter){
      scheduleRetry(e.retryAfter);
      return;
    }
    shot.error=formatHttpError(e);
  }finally{runLock=false;}
}

function chooseAlternative(resItem,alt){
  const team=resItem.team==='mine'?'mine':'opp';
  const list=team==='mine'?shot.mine:shot.opp;
  const target=list.find(n=>n.edited?.trim()===resItem.input||n.name===resItem.input||n.raw===resItem.input);
  if(target){
    target.edited=alt.name||resItem.input;
    target.name=target.edited;
    target.steamId=alt.steamId;
    target.low=false;
    target.statusHint='confirmed';
  }else if(list.length<5){
    list.push({name:alt.name||alt.steamId,edited:alt.name||alt.steamId,steamId:alt.steamId,confidence:1,low:false,statusHint:'confirmed'});
  }
  runNames({autoGrant:true});
}

async function copySummary(){
  const text=formatVetoSummary(matrix.value);
  if(!text)return;
  try{
    await navigator.clipboard.writeText(text);
    copied.value=true;
    emit('notice','已复制选图建议，可在游戏内聊天框直接 Ctrl+V 粘贴给队友！');
    setTimeout(()=>{copied.value=false;},2500);
  }catch{
    shot.warning=text;
  }
}

const resolutionText={confirmed:'已确认',auto:'待确认',excluded:'未查到',pending:'待分析',low:'低置信度'};
function chipStatus(n,team='opp'){
  const r=(veto.value.resolution||[]).find(x=>(!x.team||x.team===team)&&(x.input===n.edited?.trim()||x.input===n.name||x.input===n.raw));
  if(r)return r.status;
  if(n.statusHint)return n.statusHint;
  if(n.steamId)return 'confirmed';
  if(n.low)return 'low';
  return 'pending';
}

onMounted(()=>{
  loadSavedMine();
  if(typeof window!=='undefined')window.addEventListener('paste',onPaste);
  const snap=typeof location!=='undefined'&&new URLSearchParams(location.search).has('snapshot');
  if(typeof location!=='undefined'&&location.hash==='#demo-image')fetch('/api/demo/sample-image').then(r=>r.blob()).then(recognize);
  else if(props.state.demo&&snap){
    shot.opp=[
      {name:'Aster',edited:'Aster',confidence:0.99,low:false,statusHint:'confirmed'},
      {name:'夜航',edited:'夜航',confidence:0.94,low:false,statusHint:'auto'},
      {name:'Avicii',edited:'Avicii',raw:'Avicii47',confidence:0.82,low:true,trimmed:true,decorated:true,statusHint:'excluded'},
      {name:'冰美式',edited:'冰美式',confidence:0.97,low:false,statusHint:'confirmed'},
      {name:'north.',edited:'north.',confidence:0.91,low:false,statusHint:'pending'},
    ];
    fetch('/api/demo/sample-image').then(r=>r.ok?r.blob():null).then(b=>{if(b)return makePreview(b).then(u=>{if(shot.preview)URL.revokeObjectURL(shot.preview);shot.preview=u;});}).catch(()=>{});
  }
});
onUnmounted(()=>{
  if(typeof window!=='undefined')window.removeEventListener('paste',onPaste);
  clearInterval(cooldownTimer);
  shotAbort?.abort();
  if(shot.preview)URL.revokeObjectURL(shot.preview);
});
const runOcr=()=>props.action(async()=>{
  const r=await props.request('/api/ocr/run',{titlePattern:titlePattern.value});
  if(r?.candidates?.length){
    const chips=r.candidates.slice(0,5).map(c=>({name:c.text,edited:c.text,confidence:null,low:false}));
    if(ocrTarget.value==='mine'){shot.mine=chips;showMine.value=true;}
    else shot.opp=chips;
    if(shot.auto&&shot.opp.length)await runNames({autoGrant:true});
  }
});
watch(()=>props.state.online,v=>{allow.value=!!v;},{immediate:true});
function hydrate(){
  const snap=typeof location!=='undefined'&&new URLSearchParams(location.search).has('snapshot');
  for(const t of ['opp','mine']){
    const ps=veto.value.players.filter(p=>p.team===t);
    if(ps.length&&teams[t].every(s=>!s.chosen&&!s.input)){
      ps.slice(0,5).forEach((p,i)=>{teams[t][i].chosen={steamId:p.steamId,name:p.name};teams[t][i].input=p.name||p.steamId;});
    }
    const res=(veto.value.resolution||[]).filter(r=>(r.team||'opp')===t);
    if(!snap&&res.length&&!shot[t].length){
      shot[t]=res.slice(0,5).map(r=>({name:r.input,edited:r.name||r.input,steamId:r.status==='confirmed'?r.steamId:null,confidence:null,low:r.status==='excluded',statusHint:r.status}));
      if(t==='mine')showMine.value=true;
    }
  }
}
const prefill=typeof location!=='undefined'&&/^#(opp|mine)=/.test(location.hash)?new URLSearchParams(location.hash.slice(1)):null;
let prefillDone=false;
async function runPrefill(){
  if(!prefill||prefillDone||!props.state.online&&!props.state.demo)return;prefillDone=true;
  advancedOpen.value=true;
  for(const t of ['opp','mine']){
    const names=(prefill.get(t)||'').split('|').map(x=>x.trim()).filter(Boolean).slice(0,5);
    if(names.length)shot[t]=names.map(n=>({name:n,edited:n,steamId:isId(n)?n:null,confidence:null,low:false}));
    names.forEach((n,i)=>{reset(teams[t][i]);teams[t][i].input=n;});
    for(let i=0;i<names.length;i++){const sl=teams[t][i];const r=await resolve(sl);const known=r?.candidates?.find(c=>veto.value.players.some(p=>p.steamId===c.steamId&&p.team===t));if(known){sl.chosen={steamId:known.steamId,name:known.name};sl.msg=(sl.msg?sl.msg+' ':'')+'（已在本次分析中确认）';}}
  }
}
if(!prefill)hydrate();
watch(()=>veto.value.players.length,()=>{if(!prefill)hydrate();});
watch(()=>[props.state.online,veto.value.players.length],runPrefill);
onMounted(runPrefill);
let demoDone=false;
async function demoConfirm(){
  if(demoDone||!props.state.demo||typeof location==='undefined'||location.hash!=='#demo-confirm'||!veto.value.players.length)return;demoDone=true;
  advancedOpen.value=true;
  await Promise.all([[1,'夜航'],[3,'冰美式']].map(([i,name])=>{teams.opp[i].chosen=null;teams.opp[i].input=name;return resolve(teams.opp[i]);}));
}
onMounted(demoConfirm);watch(()=>[props.state.demo,veto.value.players.length],demoConfirm);
const fetching=computed(()=>['fetching','resolving'].includes(veto.value.status));
</script>
<template>
<main class="veto-page">
  <section class="veto-compact-bar">
    <div class="compact-title">
      <div class="eyebrow"><span></span> MAP VETO / 选图助手</div>
      <h1>粘贴截图或输入昵称，<em>秒出 BAN / PICK 建议</em></h1>
    </div>
    <div class="compact-steps" aria-label="三步操作流程">
      <span><b>1</b> Ctrl+V 粘贴截图 / 输入昵称</span>
      <i>→</i>
      <span><b>2</b> 自动解析同名 / 一键点选备选</span>
      <i>→</i>
      <span><b>3</b> 边查边出 BAN / PICK 推荐</span>
    </div>
  </section>

  <section class="shot-panel" :class="{'is-over':shot.over}" @dragover.prevent="shot.over=true" @dragleave="shot.over=false" @drop.prevent="onDrop">
    <div class="shot-left">
      <div class="shot-drop" role="button" tabindex="0"
        :aria-busy="shot.busy"
        :aria-label="shot.busy?'正在识别截图':'拖入、点击选择或粘贴截图'"
        @click="fileInput?.click()"
        @keydown.enter.prevent="fileInput?.click()"
        @keydown.space.prevent="fileInput?.click()">
        <img v-if="shot.preview" :src="shot.preview" alt="已选择的截图预览（已缩小）">
        <div class="shot-cta">
          <span class="shot-icon" aria-hidden="true">⧉</span>
          <b>{{shot.busy?'正在本机识别昵称…':(shot.preview?'点击更换截图 / 直接 Ctrl+V 粘贴新图':'拖入截图 / 点击选图 / 直接 Ctrl+V 粘贴')}}</b>
          <span>支持对手面板或双队房间截图（离线识别，不上传图片）</span>
        </div>
        <input ref="fileInput" type="file" accept="image/png,image/jpeg,image/webp,image/bmp,image/gif" hidden @change="onPick">
      </div>
      <div class="shot-target-bar">
        <span>截图填入：</span>
        <div class="seg-group" role="group" aria-label="截图识别结果归属">
          <button type="button" :class="{active:shot.team==='opp'}" @click="shot.team='opp'">对手阵容</button>
          <button type="button" :class="{active:shot.team==='mine'}" @click="shot.team='mine';showMine=true">我方阵容</button>
        </div>
        <button v-if="shot.busy" type="button" class="text-button" @click.stop="cancelRecognize">取消识别</button>
      </div>
    </div>

    <div class="shot-names">
      <div class="workbench-head">
        <div class="panel-kicker">
          阵容名单工作台（点击标签直接改名，按 Enter 立即重算）
          <span v-if="shot.ms!=null"> · OCR {{shot.cached?'缓存 ':''}}{{shot.ms}} ms</span>
        </div>
        <div class="workbench-tools">
          <label class="checkbox-row tight"><input type="checkbox" v-model="shot.auto">识别后自动分析</label>
          <button type="button" class="tool-btn" @click="swapTeams" :disabled="!shot.opp.length&&!shot.mine.length" title="将对手名单与我方名单对调">⇄ 敌我互换</button>
          <button type="button" class="tool-btn" @click="clearAll" v-if="shot.opp.length||veto.players.length">清空</button>
        </div>
      </div>

      <!-- 对手名单区 -->
      <div class="roster-box opp-box">
        <div class="roster-header">
          <b>对手阵容 <small>({{shot.opp.filter(n=>n.edited?.trim()).length}}/5)</small></b>
          <div class="chip-legend" aria-label="昵称状态图例">
            <span class="lg confirmed">已确认</span>
            <span class="lg auto">待确认</span>
            <span class="lg excluded">未查到</span>
            <span class="lg low">低置信度</span>
          </div>
        </div>
        <div class="name-chips" role="list" aria-live="polite">
          <span v-for="(n,i) in shot.opp" :key="'o'+i" role="listitem" :class="['name-chip',chipStatus(n,'opp')]">
            <b class="chip-idx">{{i+1}}</b>
            <input v-model="n.edited" @input="onEditChip(n)" @keydown.enter.prevent="runNames({autoGrant:true})" placeholder="输入昵称或SteamID" :aria-label="`对手 ${i+1}，状态 ${resolutionText[chipStatus(n,'opp')]||chipStatus(n,'opp')}`">
            <small v-if="n.steamId" class="locked-id" :title="'已指定 SteamID: '+n.steamId">ID:{{n.steamId.slice(-4)}}</small>
            <small v-else-if="n.confidence!=null" class="conf" title="OCR 识别置信度">{{Math.round(n.confidence*100)}}%</small>
            <small class="st">{{resolutionText[chipStatus(n,'opp')]||''}}</small>
            <small v-if="n.raw&&n.raw!==n.name" class="raw">原:{{n.raw}}</small>
            <button type="button" class="chip-del" @click="shot.opp.splice(i,1)" :aria-label="`删除对手 ${n.edited||i+1}`">×</button>
          </span>
          <div v-if="shot.opp.length<5" class="quick-add">
            <input v-model="shot.quickOpp" @keydown.enter.prevent="quickAdd('opp')" @paste="onQuickPaste('opp',$event)" placeholder="＋ 输入或粘贴对手昵称 / SteamID 回车添加…" aria-label="快速添加对手昵称或SteamID">
            <button v-if="shot.quickOpp.trim()" type="button" class="secondary-button sm" @click="quickAdd('opp')">添加</button>
          </div>
        </div>
      </div>

      <!-- 我方名单区（可选，支持保存固定车队） -->
      <div class="roster-box mine-box" :class="{collapsed:!showMine}">
        <div class="roster-header">
          <label class="checkbox-row tight">
            <input type="checkbox" v-model="showMine">
            <b>对比我方阵容 <small>({{shot.mine.filter(n=>n.edited?.trim()).length}}/5 · 可选，计算“我方 − 对手”净胜差值)</small></b>
          </label>
          <div class="mine-tools" v-if="showMine">
            <button type="button" class="tool-btn" @click="saveMineRoster" title="将我方名单保存在浏览器本地，下次打开自动填入">
              {{shot.savedMine?'💾 更新常用车队':'💾 记住我方阵容'}}
            </button>
          </div>
        </div>
        <div v-if="showMine" class="name-chips" role="list">
          <span v-for="(n,i) in shot.mine" :key="'m'+i" role="listitem" :class="['name-chip',chipStatus(n,'mine')]">
            <b class="chip-idx mine">{{i+1}}</b>
            <input v-model="n.edited" @input="onEditChip(n)" @keydown.enter.prevent="runNames({autoGrant:true})" placeholder="我方昵称或SteamID" :aria-label="`我方 ${i+1}`">
            <small v-if="n.steamId" class="locked-id">ID:{{n.steamId.slice(-4)}}</small>
            <small class="st">{{resolutionText[chipStatus(n,'mine')]||''}}</small>
            <button type="button" class="chip-del" @click="shot.mine.splice(i,1)" :aria-label="`删除我方 ${n.edited||i+1}`">×</button>
          </span>
          <div v-if="shot.mine.length<5" class="quick-add">
            <input v-model="shot.quickMine" @keydown.enter.prevent="quickAdd('mine')" @paste="onQuickPaste('mine',$event)" placeholder="＋ 输入或粘贴我方昵称 / SteamID 回车添加…" aria-label="快速添加我方昵称或SteamID">
            <button v-if="shot.quickMine.trim()" type="button" class="secondary-button sm" @click="quickAdd('mine')">添加</button>
          </div>
        </div>
      </div>

      <div v-if="shot.warning" class="slot-msg" role="status">{{shot.warning}}</div>
      <div v-if="shot.error" class="slot-msg error" role="alert">{{shot.error}}</div>

      <!-- 主操作栏：一键授权并分析 + 冷却自动重算提示 -->
      <div class="shot-actions">
        <button class="primary-button cta-analyze" :disabled="busy||shot.busy||runLock||(!hasOppNames&&!confirmed('opp').length)" @click="runNames({autoGrant:true})">
          <template v-if="fetching||runLock">正在分析 ({{veto.progress.done}}/{{veto.progress.total||'…'}})…</template>
          <template v-else-if="shot.cooldown>0">冷却排队中，{{shot.cooldown}} 秒后自动开始分析…</template>
          <template v-else-if="!allow&&!state.demo">⚡ 开启查询并分析 {{shot.opp.filter(n=>n.edited?.trim()).length||confirmed('opp').length}} 名对手{{showMine&&hasMineNames?` + ${shot.mine.filter(n=>n.edited?.trim()).length} 名队友`:''}} ↗</template>
          <template v-else>开始分析 {{shot.opp.filter(n=>n.edited?.trim()).length||confirmed('opp').length}} 名对手{{showMine&&hasMineNames?` + ${shot.mine.filter(n=>n.edited?.trim()).length} 名队友`:''}}（边查边出结果） ↗</template>
        </button>
        <label class="checkbox-row tight consent-inline">
          <input type="checkbox" v-model="allow" @change="consent" :disabled="state.demo">
          <span>允许会话查询（单并发 · ≥1s间隔 · 10分钟缓存）</span>
        </label>
      </div>

      <!-- 解析详情 & 备选账号一键选用 -->
      <ul v-if="veto.resolution?.length" class="resolution" aria-label="昵称解析明细">
        <li v-for="(r,i) in veto.resolution" :key="i" :class="r.status">
          <span class="res-team" :class="r.team||'opp'">{{r.team==='mine'?'我':'敌'}}</span>
          <b>{{resolutionText[r.status]||r.status}}</b>
          <strong>{{r.input}}</strong>
          <code v-if="r.steamId">{{r.steamId}}</code>
          <span>{{r.reason}}</span>
          <div v-if="r.alternatives?.length" class="alt-picks">
            <small>点选备选直接替换重算：</small>
            <button type="button" v-for="a in r.alternatives" :key="a.steamId" class="alt-btn" @click="chooseAlternative(r,a)" :title="`选用 ${a.name||r.input} (${a.steamId})`">
              选用 {{a.name||r.input}} <span v-if="a.pvpScore">· {{a.pvpScore}}分</span> <code>…{{a.steamId.slice(-4)}}</code>
            </button>
          </div>
        </li>
      </ul>
    </div>
  </section>

  <!-- 查询进度条 -->
  <section class="veto-progress" v-if="veto.players.length||fetching" aria-live="polite">
    <span class="panel-kicker">实时进度 {{veto.progress.done}}/{{veto.progress.total}}</span>
    <span v-for="p in veto.players" :key="p.steamId" :class="['chip',p.status,p.team]" :title="p.message||''"><i></i>{{p.team==='opp'?'敌':'我'}} · {{p.name||p.steamId.slice(-6)}} · {{statusText[p.status]||p.status}}<small v-if="p.cached"> 缓存</small></span>
    <p>{{veto.message}}</p>
  </section>

  <!-- BAN / PICK 推荐面板 -->
  <section class="veto-reco" v-if="matrix.ban?.length" aria-label="选图建议">
    <div class="reco-toolbar">
      <div class="reco-legend" role="note">
        <span class="lg ban">BAN</span> 对手最强图，优先禁掉
        <span class="lg pick">PICK</span> 我方优势图 / 建议留图（已排除前 2 个 BAN）
        <span v-if="fetching" class="live-badge">◌ 实时更新中 ({{matrix.oppReady}}/{{matrix.oppTotal}}人已就绪)</span>
      </div>
      <button type="button" class="secondary-button copy-btn" @click="copySummary">
        {{copied?'✓ 已复制选图建议':'📋 复制 BP 建议发给队友'}}
      </button>
    </div>
    <div class="reco-col ban">
      <div class="panel-kicker">BAN 优先（对手最舒服）</div>
      <ol><li v-for="(m,i) in matrix.ban" :key="m.id"><b>{{i+1}}</b><div><strong>{{m.zh}} <small>{{m.en}}</small></strong><span>{{m.reason}}</span></div><em>{{fmt(m.score,1)}}</em><i :class="m.confidence">{{conf[m.confidence]}}</i></li></ol>
    </div>
    <div class="reco-col pick">
      <div class="panel-kicker">PICK / 留图优先（{{matrix.pick?.[0]?.basis}}）</div>
      <ol><li v-for="(m,i) in matrix.pick" :key="m.id"><b>{{i+1}}</b><div><strong>{{m.zh}} <small>{{m.en}}</small></strong><span>{{m.reason}}</span></div><em>{{m.score>0?'+':''}}{{fmt(m.score,1)}}</em><i :class="m.confidence">{{conf[m.confidence]}}</i></li></ol>
    </div>
  </section>
  <div v-else-if="fetching" class="reco-skeleton" aria-busy="true" aria-label="正在生成选图建议">
    <div></div><div></div>
  </div>

  <!-- 地图对比矩阵 -->
  <section class="veto-matrix" v-if="matrix.maps?.length&&veto.players.length">
    <div class="matrix-header">
      <div class="matrix-legend" aria-label="地图矩阵图例">
        <span class="tag ban">BAN</span> 前 2 个优先禁用
        <span class="tag pick">PICK</span> 首选留图
        <span class="muted">色块越亮代表对手越舒服</span>
      </div>
      <div class="matrix-sort" role="group" aria-label="地图排序方式">
        <small>排序：</small>
        <button type="button" :class="{active:sortMode==='default'}" @click="sortMode='default'">默认</button>
        <button type="button" :class="{active:sortMode==='threat'}" @click="sortMode='threat'">对手威胁 ↓</button>
        <button type="button" :class="{active:sortMode==='advantage'}" @click="sortMode='advantage'">我方优势 ↓</button>
        <button type="button" :class="{active:sortMode==='matches'}" @click="sortMode='matches'">对手场次 ↓</button>
      </div>
    </div>
    <div class="matrix-cards" aria-label="按地图查看（窄屏）">
      <article v-for="m in sortedMaps" :key="'c'+m.id" :class="['map-card',{isBan:matrix.ban.slice(0,2).some(b=>b.id===m.id),isPick:matrix.pick[0]?.id===m.id}]">
        <header>
          <b>{{m.zh}}</b> <small>{{m.en}}</small>
          <span v-if="matrix.ban.slice(0,2).some(b=>b.id===m.id)" class="tag ban">BAN</span>
          <span v-if="matrix.pick[0]?.id===m.id" class="tag pick">PICK</span>
        </header>
        <template v-if="m.opp.comfort!==null">
          <p><b>{{m.opp.matches}}</b> 场 · 胜率 {{pct(m.opp.rawWin)}} / 收缩 {{pct(m.opp.shrunkWin)}}</p>
          <p>Rating {{fmt(m.opp.rating)}} · ADR {{fmt(m.opp.adr,1)}} · {{conf[m.opp.confidence]}}</p>
          <p v-if="m.opp.best" class="up">▲ {{m.opp.best.name}} {{m.opp.best.matches}}场 {{pct(m.opp.best.winRate)}}</p>
          <p v-if="m.opp.worst" class="down">▼ {{m.opp.worst.name}} {{m.opp.worst.matches}}场 {{pct(m.opp.worst.winRate)}}</p>
          <div class="bar"><i :style="{width:m.opp.comfort+'%',background:heat(m.opp.comfort)}"></i><b>{{fmt(m.opp.comfort,1)}}</b></div>
        </template>
        <p v-else class="muted">对手资料全部不可用——不是 0</p>
      </article>
    </div>
    <div class="matrix-table-wrap">
    <table class="matrix-table"><thead><tr><th>地图</th><th>对手总场次</th><th>对手胜率<small>原始 / 收缩</small></th><th>场均 Rating</th><th>ADR</th><th>对手最强 / 最弱</th><th>对手舒适度</th><th v-if="matrix.mineTotal">我方舒适度</th><th v-if="matrix.mineTotal">差值</th></tr></thead>
    <tbody><tr v-for="m in sortedMaps" :key="m.id" :class="{isBan:matrix.ban.slice(0,2).some(b=>b.id===m.id),isPick:matrix.pick[0]?.id===m.id}">
      <td><b>{{m.zh}}</b><small>{{m.en}}</small><span v-if="matrix.ban.slice(0,2).some(b=>b.id===m.id)" class="tag ban">BAN</span><span v-if="matrix.pick[0]?.id===m.id" class="tag pick">PICK</span></td>
      <template v-if="m.opp.comfort!==null">
        <td><b>{{m.opp.matches}}</b><small>{{m.opp.available}}/{{m.opp.total}} 人有数据 · {{conf[m.opp.confidence]}}</small></td>
        <td><b>{{pct(m.opp.rawWin)}}</b><small>收缩 {{pct(m.opp.shrunkWin)}}</small></td>
        <td>{{fmt(m.opp.rating)}}</td><td>{{fmt(m.opp.adr,1)}}</td>
        <td><span v-if="m.opp.best" class="up">▲ {{m.opp.best.name}} <small>{{m.opp.best.matches}}场 {{pct(m.opp.best.winRate)}}</small></span><span v-if="m.opp.worst" class="down">▼ {{m.opp.worst.name}} <small>{{m.opp.worst.matches}}场 {{pct(m.opp.worst.winRate)}}</small></span><span v-if="!m.opp.best" class="muted">无人打过（0 场）</span></td>
        <td><div class="bar"><i :style="{width:m.opp.comfort+'%',background:heat(m.opp.comfort)}"></i><b>{{fmt(m.opp.comfort,1)}}</b></div></td>
      </template>
      <td v-else colspan="6" class="muted">对手资料全部不可用（隐藏 {{m.opp.unavailable.hidden}} · 缺失 {{m.opp.unavailable.missing}} · 失败 {{m.opp.unavailable.error}} · 排队 {{m.opp.unavailable.pending}}）——不是 0</td>
      <td v-if="matrix.mineTotal"><div class="bar mine" v-if="m.mine?.comfort!=null"><i :style="{width:m.mine.comfort+'%'}"></i><b>{{fmt(m.mine.comfort,1)}}</b></div><span v-else class="muted">—</span></td>
      <td v-if="matrix.mineTotal" :class="['delta',m.delta>0?'pos':m.delta<0?'neg':'']">{{m.delta===null?'—':(m.delta>0?'+':'')+fmt(m.delta,1)}}</td>
    </tr></tbody></table>
    </div>
    <div class="heatmap"><div class="panel-kicker">对手 × 地图（场次 · 原始胜率；空白 = hotMaps 无记录 = 0 场）</div>
      <div class="heatmap-wrap">
      <table><thead><tr><th>对手</th><th v-for="m in matrix.maps" :key="m.id">{{m.en}}</th></tr></thead>
      <tbody><tr v-for="p in oppPlayers" :key="p.steamId"><td>{{p.name||p.steamId}}</td>
        <template v-if="p.status==='ready'"><td v-for="m in matrix.maps" :key="m.id" :style="{background:m.opp.perPlayer?.find(x=>x.steamId===p.steamId)?.n?heat(m.opp.perPlayer.find(x=>x.steamId===p.steamId).comfort):'transparent'}"><template v-for="c in [m.opp.perPlayer?.find(x=>x.steamId===p.steamId)]" :key="m.id+'c'"><span v-if="c?.n">{{c.n}} · {{pct(c.rawWin)}}</span><span v-else class="muted">0</span></template></td></template>
        <td v-else :colspan="matrix.maps.length" class="muted">{{statusText[p.status]||p.status}}：{{p.message||'等待查询'}}（排除在加权外）</td></tr></tbody></table>
      </div>
    </div>
    <p class="formula">舒适度 = 50 + 15·(收缩胜率−50%)/10% + 15·(收缩Rating−1.00)/0.15 + 10·(2·n/(n+{{matrix.k}})−1)，限制在 0–100。收缩：胜率 (胜+{{matrix.k}}×0.5)/(场+{{matrix.k}})，Rating (Rating总和+{{matrix.k}}×1.00)/(场+{{matrix.k}})。队伍舒适度 = 有数据成员的平均。0 场 ≈ 40 分。当前图池：{{pool.label||'CS2 现役 7 图'}}（{{pool.asOf||'—'}}）。</p>
  </section>

  <!-- 高级折叠面板：逐格精确查找候选 / Windows 窗口 OCR -->
  <details class="advanced-drawer" :open="advancedOpen" @toggle="advancedOpen=$event.target.open">
    <summary class="advanced-summary">
      <span>🔍 高级模式：逐人精确搜索候选（核对头像/天梯分）&amp; Windows 窗口截取</span>
      <small>{{advancedOpen?'收起 ▲':'展开 ▼'}}</small>
    </summary>
    <div class="advanced-body">
      <section class="veto-input">
        <div class="team-grid">
          <div v-for="t in (showMine?['opp','mine']:['opp'])" :key="t" class="team-card"><div class="panel-kicker">{{t==='opp'?'对手 5 人（精确搜索并点选头像确认）':'我方 5 人（可选，用于计算差值）'}}</div>
            <div v-for="(s,i) in teams[t]" :key="i" :class="['slot',{ok:s.chosen}]">
              <span class="slot-no">{{i+1}}</span>
              <input v-model="s.input" :placeholder="'昵称或 SteamID64'" :aria-label="(t==='opp'?'对手':'我方')+' 第 '+(i+1)+' 人'" @keydown.enter.prevent="resolve(s)" @input="s.chosen=null" autocomplete="off">
              <button type="button" class="secondary-button" :disabled="s.loading||!s.input" @click="resolve(s)">{{s.loading?'…':'查找'}}</button>
              <button type="button" class="text-button" v-if="s.input" @click="reset(s)">清</button>
              <div class="slot-id" v-if="s.chosen">✓ {{s.chosen.name||'（按 ID）'}} <code>{{s.chosen.steamId}}</code></div>
              <div class="cands" v-if="s.candidates.length"><button type="button" v-for="c in s.candidates" :key="c.steamId" :class="{exact:c.exact}" @click="choose(s,c)"><img v-if="c.avatar" :src="c.avatar" alt=""><b>{{c.name||'无昵称'}}</b><code>{{c.steamId}}</code><small v-if="c.pvpScore">天梯分 {{c.pvpScore}}</small><small v-else>无天梯分</small><small v-if="c.idSuffixMatch" class="suffix">ID尾号一致</small><em v-if="c.level" :class="c.level">{{levelText[c.level]}}</em></button>
                <button type="button" v-if="s.page<3&&s.keyword" class="more" :disabled="s.loading" @click="resolve(s,s.page+1)">更多结果（第 {{s.page+1}} 页）</button></div>
              <div class="slot-msg" v-if="s.msg">{{s.msg}}</div>
            </div>
            <textarea v-model="batch[t]" rows="2" :placeholder="'批量粘贴：每行一个昵称或 SteamID'" :aria-label="t==='opp'?'批量对手名单':'批量我方名单'"></textarea>
            <button type="button" class="secondary-button" @click="fillBatch(t)" :disabled="!batch[t]">批量查找（逐个串行）</button>
          </div>
        </div>
        <div class="veto-actions"><label class="checkbox-row tight"><input type="checkbox" v-model="showMine">同时分析我方</label>
          <button type="button" class="primary-button" :disabled="busy||!confirmed('opp').length" @click="analyze">分析已确认的 {{confirmed('opp').length}} 名对手{{showMine&&confirmed('mine').length?` + ${confirmed('mine').length} 名队友`:''}} ↗</button>
          <button type="button" class="text-button" @click="clearAll">清空结果</button></div>
      </section>

      <section class="veto-ocr"><div class="panel-kicker">Windows 窗口自动截取（备用方案 · 仅 Windows）</div>
        <p>自动查找标题含关键字的窗口并调用 Windows.Media.Ocr 识别，或运行 <code>ocr\hotkey.ps1</code> 使用 Ctrl+Shift+F9 快捷键。</p>
        <div class="button-row"><input v-model="titlePattern" class="title-input" aria-label="窗口标题关键字"><select v-model="ocrTarget" aria-label="候选填入哪一队"><option value="opp">填入对手</option><option value="mine">填入我方</option></select><button type="button" class="secondary-button" :disabled="busy" @click="runOcr">截取窗口并识别</button></div>
        <div v-if="state.ocr" class="ocr-result"><small>{{state.ocr.error||`${state.ocr.lineCount} 行文本 → ${state.ocr.candidates.length} 个候选`}}</small><button type="button" v-for="c in state.ocr.candidates||[]" :key="c.text" class="chip" @click="useOcr(c)">{{c.text}}</button></div>
      </section>
    </div>
  </details>
</main>
</template>
