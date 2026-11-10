<script setup>
import {onMounted,onUnmounted,ref,defineAsyncComponent} from 'vue';
import VetoView from './VetoView.vue';
import {formatHttpError} from './ui-utils.mjs';
const DashboardView=defineAsyncComponent(()=>import('./DashboardView.vue'));
const SetupView=defineAsyncComponent(()=>import('./SetupView.vue'));
const props=defineProps({initialState:Object,initialTab:String});
const state=ref(props.initialState||{cards:[],status:'waiting',log:{},game:{}}),connection=ref(false),tab=ref(props.initialTab||'veto'),error=ref(''),notice=ref('');
const busy=ref(false);
let events;
async function request(url,body,opts={}){
  const {signal,rawBody,contentType}=opts;
  const r=await fetch(url,{method:(body||rawBody)?'POST':'GET',headers:{'X-Scout-Local':'1',...((body||rawBody)?{'Content-Type':contentType||'application/json'}:{})},body:rawBody||(body?JSON.stringify(body):undefined),signal});
  let d={};try{d=await r.json();}catch{d={};}
  if(!r.ok){const err=Error(d.error||'本机助手请求失败');err.status=r.status;err.retryAfter=Number(r.headers.get('Retry-After')||d.retryAfter)||0;throw err;}
  return d;
}
async function action(task){error.value='';notice.value='';busy.value=true;try{await task();}catch(e){error.value=formatHttpError(e);}finally{busy.value=false;}}
function go(t){tab.value=t;}
onMounted(async()=>{try{state.value=await request('/api/state');}catch{error.value='无法连接本机助手，请先运行 npm start。';}if(new URLSearchParams(location.search).has('snapshot')){connection.value=true;let n=0;const poll=async()=>{try{state.value=await request('/api/state');}catch{}const st=state.value.veto?.status;if(++n<60&&!(n>8&&['ready','partial'].includes(st)))setTimeout(poll,500);};setTimeout(poll,500);return;}
 events=new EventSource('/api/events');events.onopen=()=>connection.value=true;events.onerror=()=>connection.value=false;events.onmessage=e=>{try{state.value=JSON.parse(e.data);}catch{}};});
onUnmounted(()=>events?.close());
</script>
<template>
  <div class="app-shell">
    <a class="skip-link" href="#main-content">跳到主要内容</a>
    <header class="topbar">
      <a href="#" class="brand" @click.prevent="tab='veto'"><span class="brand-mark">V<span>•</span></span><b>FIVE<span class="brand-slash">/</span></b><small>OPPONENT SCOUT</small></a>
      <nav aria-label="主导航">
        <button :class="{active:tab==='veto'}" :aria-current="tab==='veto'?'page':undefined" @click="tab='veto'">选图助手</button>
        <button :class="{active:tab==='dashboard'}" :aria-current="tab==='dashboard'?'page':undefined" @click="tab='dashboard'">对局内卡片</button>
        <button :class="{active:tab==='setup'}" :aria-current="tab==='setup'?'page':undefined" @click="tab='setup'">连接与设置<span v-if="!state.game?.connectedAt" class="nav-dot"></span></button>
      </nav>
      <div class="local-pill" :aria-live="'polite'"><i :class="{connected:connection}"></i><span class="pill-text">{{connection?'本机助手已连接':'助手未连接'}}</span><span>LOCAL ONLY</span></div>
    </header>
    <div v-if="state.demo" class="demo-banner"><b>离线演示 / FIXTURE</b> 所有玩家与地图数据均为本地合成，非真实战绩。此模式不会调用生产 API。<span>npm start 切换真实模式</span></div>
    <div v-else-if="tab!=='veto'" class="honesty-banner"><span class="warn-icon" aria-hidden="true">!</span><b>自动识别适配待验证</b> 已具备日志监听与 GSI 本机身份识别；尚缺真实 Wmpvp 分队日志样本，不会凭十个 ID 猜测敌我。</div>
    <div v-if="error" role="alert" class="error-banner">{{error}}</div>
    <div v-if="notice" role="status" class="notice-banner">{{notice}}</div>
    <div id="main-content">
      <VetoView v-if="tab==='veto'" :state="state" :request="request" :action="action" :busy="busy"/>
      <DashboardView v-else-if="tab==='dashboard'" :state="state" :request="request" :action="action" :busy="busy" @navigate="go" @notice="notice=$event"/>
      <SetupView v-else :state="state" :request="request" :action="action" :busy="busy" @notice="notice=$event"/>
    </div>
    <footer class="page-footer"><span>FIVE / PERSONAL MATCH COMPANION</span><span>历史数据参考 · 非完美世界 / Valve 官方产品</span><span>LOCAL FIRST <i></i> NO INJECTION</span></footer>
  </div>
</template>
