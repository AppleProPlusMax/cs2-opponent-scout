<script setup>
// 选图助手：截图 / 输入 → 名单 → /api/veto/names（边查边出）→ 决策卡 + 地图明细。
import {computed,onMounted,onUnmounted,reactive,ref,watch} from 'vue';
import {isTypingTarget,formatHttpError,isImageFile,splitTwoTeamOcr} from './ui-utils.mjs';
import RosterBox from './veto/RosterBox.vue';
import DecisionCard from './veto/DecisionCard.vue';
import TierCard from './veto/TierCard.vue';
import MapMatrix from './veto/MapMatrix.vue';
import AdvancedSearch from './veto/AdvancedSearch.vue';

const props=defineProps({state:Object,request:Function,action:Function,busy:Boolean,remote:Boolean});
const emit=defineEmits(['notice']);
const oppBox=ref(null),mineBox=ref(null),oppDraft=ref(false);
const isId=v=>/^\d{17}$/.test(String(v||'').trim());
const EMPTY={players:[],resolution:[],matrix:{maps:[],ban:[],pick:[]},progress:{done:0,total:0}};
const veto=computed(()=>props.state.veto||EMPTY);
const matrix=computed(()=>veto.value.matrix||EMPTY.matrix);
const fetching=computed(()=>['fetching','resolving'].includes(veto.value.status));
const hasResult=computed(()=>!!matrix.value.ban?.length);
const online=computed(()=>!!props.state.online||!!props.state.demo);

let chipSeq=0;
const chip=(name,extra={})=>({_k:++chipSeq,name,edited:name,steamId:isId(name)?name:null,avatar:null,confidence:null,low:false,...extra});
const shot=reactive({busy:false,over:false,error:'',warning:'',opp:[],mine:[],team:'opp',auto:true,ms:null,preview:null,cached:false,savedMine:false,cooldown:0,sending:false});
const showMine=ref(false);
const filled=list=>list.filter(n=>n.edited?.trim());
const oppCount=computed(()=>filled(shot.opp).length);
const mineCount=computed(()=>filled(shot.mine).length);

// ---- 我方常用阵容（浏览器本地） ----
const MINE_KEY='scout_saved_mine_v1';
function loadSavedMine(){
  try{
    const arr=JSON.parse(localStorage.getItem(MINE_KEY)||'null');
    if(Array.isArray(arr)&&arr.length&&!shot.mine.length){
      shot.mine=arr.slice(0,5).map(x=>chip(x.name||'',{steamId:isId(x.steamId)?x.steamId:null,avatar:typeof x.avatar==='string'?x.avatar:null}));
      shot.savedMine=true;showMine.value=true;
    }
  }catch{}
}
function saveMine(){
  try{
    const clean=filled(shot.mine).slice(0,5).map(n=>({name:n.edited.trim(),steamId:n.steamId||null,avatar:n.avatar||null}));
    if(!clean.length){localStorage.removeItem(MINE_KEY);shot.savedMine=false;emit('notice','已清除保存的我方阵容。');return;}
    localStorage.setItem(MINE_KEY,JSON.stringify(clean));shot.savedMine=true;
    emit('notice',`已记住我方 ${clean.length} 人，下次打开自动带入。`);
  }catch{}
}

// ---- 截图识别 ----
const fileInput=ref(null);
let shotGen=0,shotAbort=null,cooldownTimer=null;
async function makePreview(blob,maxSide=480){
  if(typeof createImageBitmap!=='function')return URL.createObjectURL(blob);
  try{
    const bmp=await createImageBitmap(blob);
    const scale=Math.min(1,maxSide/Math.max(bmp.width,bmp.height));
    const c=document.createElement('canvas');c.width=Math.max(1,Math.round(bmp.width*scale));c.height=Math.max(1,Math.round(bmp.height*scale));
    c.getContext('2d').drawImage(bmp,0,0,c.width,c.height);bmp.close?.();
    const out=await new Promise(res=>c.toBlob(res,'image/webp',0.82));
    return URL.createObjectURL(out||blob);
  }catch{return URL.createObjectURL(blob);}
}
async function recognize(blob){
  shot.error='';shot.warning='';
  if(!blob)return;
  if(!isImageFile(blob)){shot.error='请提供 PNG / JPEG / WebP / BMP 截图（粘贴或拖入的不是图片）';return;}
  if(blob.size>8*1024*1024){shot.error='图片超过 8MB';return;}
  const gen=++shotGen;
  shotAbort?.abort();shotAbort=typeof AbortController==='function'?new AbortController():null;
  if(shot.preview){URL.revokeObjectURL(shot.preview);shot.preview=null;}
  const prev=await makePreview(blob);
  if(gen!==shotGen){URL.revokeObjectURL(prev);return;}
  shot.preview=prev;
  shot.busy=true;shot.cached=false;
  let shouldRun=false;
  try{
    const type=/^image\//.test(blob.type)?blob.type:'image/png';
    const r=await props.request('/api/veto/image',null,{rawBody:blob,contentType:type,signal:shotAbort?.signal});
    if(gen!==shotGen)return;
    const chips=(r.names||[]).map(n=>chip(n.name,{...n,edited:n.name,steamId:isId(n.name)?n.name:null}));
    shot.ms=r.ms;shot.cached=!!r.cached;shot.warning=r.warning||'';
    if(!chips.length){shot.error='没有识别到昵称，请直接在名单里输入。';return;}
    const {primary,secondary,split}=splitTwoTeamOcr(chips);
    if(split){
      if(shot.team==='mine'){
        shot.mine=primary;shot.opp=secondary;showMine.value=true;
        shot.warning=`识别到 ${chips.length} 人：前 ${primary.length} 人归为我方、后 ${secondary.length} 人归为对手；若相反请点“⇄ 敌我互换”。`;
      }else{
        shot.opp=primary;shot.mine=secondary;showMine.value=true;
        shot.warning=`识别到 ${chips.length} 人：前 ${primary.length} 人归为对手、后 ${secondary.length} 人归为我方；若相反请点“⇄ 敌我互换”。`;
      }
    }else if(shot.team==='mine'){shot.mine=primary;showMine.value=true;}
    else shot.opp=primary;
    shouldRun=shot.auto&&oppCount.value>0;
  }catch(e){
    if(gen!==shotGen)return;
    shot.error=e.name==='AbortError'?'已取消识别':formatHttpError(e);
  }finally{if(gen===shotGen)shot.busy=false;}
  if(shouldRun&&gen===shotGen)await runNames();
}
function cancelRecognize(){shotGen++;shotAbort?.abort();shot.busy=false;shot.error='已取消识别';}
function onDrop(e){shot.over=false;const f=e.dataTransfer?.files?.[0];if(f)recognize(f);else shot.error='没有检测到文件';}
function onPick(e){recognize(e.target.files?.[0]);e.target.value='';}
function onPaste(e){
  if(isTypingTarget(e.target))return;
  const it=[...(e.clipboardData?.items||[])].find(i=>i.type.startsWith('image/'));
  if(it){e.preventDefault();recognize(it.getAsFile());}
}

// ---- 分析 ----
const serialize=list=>filled(list).slice(0,5).map(n=>{
  const text=n.edited.trim();
  const sid=isId(text)?text:(isId(n.steamId)?n.steamId:undefined);
  const avatar=sid&&n.avatar?n.avatar:undefined;
  return {name:text,decorated:!!n.decorated&&text===n.name,...(sid?{steamId:sid}:{}),...(avatar?{avatar}:{})};
});
function scheduleRetry(sec){
  clearInterval(cooldownTimer);
  shot.cooldown=Math.max(1,Math.ceil(sec));
  cooldownTimer=setInterval(()=>{if(--shot.cooldown<=0){clearInterval(cooldownTimer);cooldownTimer=null;runNames();}},1000);
}
async function runNames(){
  oppBox.value?.commit?.();mineBox.value?.commit?.();
  if(shot.sending)return;
  clearInterval(cooldownTimer);shot.cooldown=0;
  const opponents=serialize(shot.opp);
  if(!opponents.length){shot.error='请至少添加 1 名对手：粘贴截图，或在对手名单里输入昵称后回车。';return;}
  shot.error='';shot.sending=true;
  try{
    await props.request('/api/veto/names',{allow:true,opponents,mine:showMine.value?serialize(shot.mine):[]});
    for(const n of [...shot.opp,...shot.mine])n.statusHint=null;
  }catch(e){
    if(e?.status===429&&e?.retryAfter){scheduleRetry(e.retryAfter);return;}
    shot.error=formatHttpError(e);
  }finally{shot.sending=false;}
}
const ctaLabel=computed(()=>{
  if(shot.sending)return '提交中…';
  if(shot.cooldown>0)return `${shot.cooldown} 秒后自动开始分析`;
  if(!oppCount.value&&!oppDraft.value)return '先添加至少 1 名对手';
  if(!oppCount.value&&oppDraft.value)return `${online.value?'':'开启查询并'}开始分析`;
  const m=showMine.value?mineCount.value:0;
  const who=`${oppCount.value} 名对手${m?` + ${m} 名队友`:''}`;
  if(fetching.value)return `重新分析 ${who}`;
  return `${online.value?'':'开启查询并'}分析 ${who}`;
});

// ---- 名单操作 ----
function swapTeams(){
  [shot.opp,shot.mine]=[shot.mine,shot.opp];
  showMine.value=true;
  if(oppCount.value&&(shot.auto||hasResult.value||fetching.value))runNames();
}
function clearAll(){
  shotGen++;shotAbort?.abort();shot.busy=false;
  clearInterval(cooldownTimer);cooldownTimer=null;shot.cooldown=0;
  if(shot.preview){URL.revokeObjectURL(shot.preview);shot.preview=null;}
  shot.opp=[];shot.error='';shot.warning='';shot.ms=null;shot.cached=false;
  props.action(()=>props.request('/api/veto',{clear:true}));
}
const RES_TEXT={confirmed:'已确认',auto:'待确认',excluded:'未查到'};
const resCount=computed(()=>{const c={confirmed:0,auto:0,excluded:0};for(const r of veto.value.resolution||[])c[r.status]=(c[r.status]||0)+1;return c;});
const resIssues=computed(()=>(veto.value.resolution||[]).filter(r=>r.status!=='confirmed'));
function chooseAlternative(r,alt){
  const list=r.team==='mine'?shot.mine:shot.opp;
  const target=list.find(n=>n.edited?.trim()===r.input||n.name===r.input||n.raw===r.input);
  const name=alt.name||r.input;
  const avatar=alt.avatar||null;
  if(target)Object.assign(target,{name,edited:name,steamId:alt.steamId,avatar,low:false,statusHint:'confirmed'});
  else if(list.length<5)list.push(chip(name,{steamId:alt.steamId,avatar,statusHint:'confirmed'}));
  runNames();
}
function addAccount({team,steamId,name,avatar}){
  const list=shot[team];
  if(list.some(x=>x.steamId===steamId)){emit('notice','该账号已在名单中。');return;}
  const entry=chip(name,{steamId,avatar:avatar||null,statusHint:'confirmed'});
  const empty=list.find(x=>!x.edited?.trim());
  if(empty)Object.assign(empty,entry);
  else if(list.length<5)list.push(entry);
  else{emit('notice',`${team==='mine'?'我方':'对手'}名单已满 5 人，请先删除一个。`);return;}
  if(team==='mine')showMine.value=true;
  emit('notice',`已加入${team==='mine'?'我方':'对手'}：${name}`);
}
function useWinOcr({team,names,append}){
  const list=names.slice(0,5).map(n=>chip(n));
  if(team==='mine')showMine.value=true;
  if(append){for(const c of list)if(shot[team].length<5&&!shot[team].some(x=>x.edited===c.edited))shot[team].push(c);}
  else{shot[team]=list;if(shot.auto&&team==='opp'&&oppCount.value)runNames();}
}

// ---- 刷新后恢复当前分析的名单 / 链接预填 ----
let hydrated=false;
function hydrate(){
  for(const t of ['opp','mine']){
    if(shot[t].length)continue;
    const res=(veto.value.resolution||[]).filter(r=>(r.team||'opp')===t);
    const ps=veto.value.players.filter(p=>p.team===t);
    if(res.length)shot[t]=res.slice(0,5).map(r=>chip(r.input,{steamId:r.status==='confirmed'?r.steamId:null,avatar:r.avatar||null}));
    else if(ps.length)shot[t]=ps.slice(0,5).map(p=>chip(p.name||p.steamId,{steamId:p.steamId,avatar:p.avatar||null,statusHint:p.status==='ready'?'confirmed':'pending'}));
    if(t==='mine'&&shot.mine.length)showMine.value=true;
  }
}
watch(()=>!!props.state.veto,v=>{if(v&&!hydrated){hydrated=true;hydrate();}},{immediate:true});

onMounted(()=>{
  window.addEventListener('paste',onPaste);
  const hash=location.hash;
  if(/^#(opp|mine)=/.test(hash)){
    const p=new URLSearchParams(hash.slice(1));hydrated=true;
    for(const t of ['opp','mine']){const names=(p.get(t)||'').split('|').map(x=>x.trim()).filter(Boolean).slice(0,5);if(names.length)shot[t]=names.map(n=>chip(n));}
    if(shot.mine.length)showMine.value=true;
  }else if(hash==='#demo-image'){
    fetch('api/demo/sample-image').then(r=>r.blob()).then(recognize).catch(()=>{});
  }
  loadSavedMine();
});
onUnmounted(()=>{
  window.removeEventListener('paste',onPaste);
  clearInterval(cooldownTimer);shotAbort?.abort();
  if(shot.preview)URL.revokeObjectURL(shot.preview);
});
</script>

<template>
<main class="veto-page">
  <header class="veto-head">
    <div>
      <div class="eyebrow"><span></span>MAP VETO / 选图助手</div>
      <h1>粘贴截图或输入昵称，<em>秒出 BAN / PICK</em></h1>
    </div>
    <ol class="veto-steps" aria-label="操作步骤">
      <li><b>1</b>Ctrl+V 粘贴截图 / 输入昵称</li>
      <li><b>2</b>自动匹配账号，可点选备选</li>
      <li><b>3</b>边查边出建议</li>
    </ol>
  </header>

  <div class="veto-layout" :class="{'has-result':hasResult||fetching}">
    <section class="workbench" aria-label="阵容输入" @dragover.prevent="shot.over=true" @dragleave.self="shot.over=false" @drop.prevent="onDrop">
      <div :class="['drop',{over:shot.over,busy:shot.busy}]" role="button" tabindex="0"
        :aria-busy="shot.busy" aria-label="拖入、点击选择或 Ctrl+V 粘贴截图"
        @click="fileInput?.click()" @keydown.enter.prevent="fileInput?.click()" @keydown.space.prevent="fileInput?.click()">
        <img v-if="shot.preview" :src="shot.preview" class="drop-thumb" alt="截图预览">
        <span v-else class="drop-icon" aria-hidden="true">⧉</span>
        <div class="drop-text">
          <b>{{shot.busy?'正在识别截图昵称…':shot.preview?'Ctrl+V 粘贴新截图，或点击更换':'Ctrl+V 粘贴截图 / 拖入 / 点击选择'}}</b>
          <span v-if="shot.ms!=null&&!shot.busy">上次识别 {{shot.cached?'（缓存）':''}}{{shot.ms}} ms · {{remote?'图片仅在服务端内存处理，不落盘':'图片只在本机内存处理，不上传'}}</span>
          <span v-else>完美对手面板或双队房间截图均可 · {{remote?'内存识别，不保存图片':'离线识别，不上传图片'}}</span>
        </div>
        <div class="drop-side" @click.stop @keydown.stop>
          <span class="drop-label">识别结果填入</span>
          <div class="seg-group" role="group" aria-label="识别结果归属">
            <button type="button" :class="{active:shot.team==='opp'}" @click="shot.team='opp'">对手</button>
            <button type="button" :class="{active:shot.team==='mine'}" @click="shot.team='mine';showMine=true">我方</button>
          </div>
          <button v-if="shot.busy" type="button" class="text-button" @click="cancelRecognize">取消识别</button>
        </div>
        <input ref="fileInput" type="file" accept="image/png,image/jpeg,image/webp,image/bmp,image/gif" hidden @change="onPick">
      </div>

      <RosterBox ref="oppBox" team="opp" title="对手阵容" :list="shot.opp" :resolution="veto.resolution||[]" :players="veto.players||[]" @draft="oppDraft=$event" @submit="runNames"/>
      <RosterBox v-if="showMine" ref="mineBox" team="mine" title="我方阵容" hint="可选 · 用于计算“我方 − 对手”净胜差" :list="shot.mine" :resolution="veto.resolution||[]" :players="veto.players||[]" @submit="runNames">
        <template #tools>
          <button type="button" class="tool-btn" @click="saveMine" title="保存在浏览器本地，下次打开自动带入">{{shot.savedMine?'更新常用阵容':'记住我方阵容'}}</button>
        </template>
      </RosterBox>

      <div class="wb-options">
        <label class="checkbox-row"><input type="checkbox" v-model="showMine">对比我方阵容</label>
        <label class="checkbox-row"><input type="checkbox" v-model="shot.auto">识别后自动分析</label>
        <span class="wb-spacer"></span>
        <button type="button" class="tool-btn" :disabled="!shot.opp.length&&!shot.mine.length" @click="swapTeams" title="对手与我方名单对调">⇄ 敌我互换</button>
        <button v-if="shot.opp.length||veto.players.length||veto.resolution?.length||shot.preview" type="button" class="tool-btn" @click="clearAll">清空</button>
      </div>

      <p v-if="shot.warning" class="wb-msg" role="status">{{shot.warning}}</p>
      <p v-if="shot.error" class="wb-msg error" role="alert">{{shot.error}}</p>

      <div class="wb-actions">
        <button type="button" class="primary-button cta" :disabled="busy||shot.busy||shot.sending||shot.cooldown>0||(!oppCount&&!oppDraft)" @click="runNames">{{ctaLabel}} <span aria-hidden="true">↗</span></button>
        <small class="muted">单并发 · 请求间隔 ≥1 秒 · 结果缓存 10 分钟</small>
      </div>

      <div v-if="veto.resolution?.length" class="res-box">
        <div class="res-summary">
          <span>账号匹配</span>
          <span v-if="resCount.confirmed" class="lg confirmed">{{resCount.confirmed}} 已确认</span>
          <span v-if="resCount.auto" class="lg auto">{{resCount.auto}} 待确认</span>
          <span v-if="resCount.excluded" class="lg excluded">{{resCount.excluded}} 未查到</span>
        </div>
        <ul v-if="resIssues.length" class="res-list">
          <li v-for="(r,i) in resIssues" :key="i" :class="r.status">
            <div class="res-line">
              <span :class="['res-team',r.team||'opp']">{{r.team==='mine'?'我':'敌'}}</span>
              <span :class="['lg',r.status]">{{RES_TEXT[r.status]||r.status}}</span>
              <img v-if="r.avatar" :src="r.avatar" class="alt-avatar" alt="" referrerpolicy="no-referrer" @error="$event.target.style.display='none'">
              <strong>{{r.input}}</strong>
              <code v-if="r.steamId">…{{r.steamId.slice(-6)}}</code>
            </div>
            <p class="res-reason">{{r.reason}}</p>
            <div v-if="r.alternatives?.length" class="alt-row">
              <small>换成：</small>
              <button v-for="a in r.alternatives" :key="a.steamId" type="button" class="alt-btn" :title="`${a.name||r.input} · ${a.steamId}`" @click="chooseAlternative(r,a)">
                <img v-if="a.avatar" :src="a.avatar" class="alt-avatar" alt="" referrerpolicy="no-referrer" @error="$event.target.style.display='none'">
                <span v-else class="alt-avatar ph" aria-hidden="true">{{(a.name||r.input||'?').slice(0,1)}}</span>
                <span>{{a.name||r.input}}</span><span v-if="a.pvpScore" class="alt-score">· {{a.pvpScore}}分</span> <code>…{{a.steamId.slice(-4)}}</code>
              </button>
            </div>
          </li>
        </ul>
      </div>
    </section>

    <aside class="veto-side">
      <DecisionCard :matrix="matrix" :veto="veto" :fetching="fetching" @notice="emit('notice',$event)"/>
    </aside>
  </div>

  <TierCard v-if="veto.players.length&&matrix.tiers" :tiers="matrix.tiers" @notice="emit('notice',$event)"/>
  <MapMatrix v-if="matrix.maps?.length&&veto.players.length" :matrix="matrix" :players="veto.players"/>
  <AdvancedSearch :request="request" :action="action" :busy="busy" :state="state" :remote="remote" @add="addAccount" @ocr="useWinOcr"/>
</main>
</template>
