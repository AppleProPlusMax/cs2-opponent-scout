<script setup>
import {onMounted,onUnmounted,ref,defineAsyncComponent} from 'vue';
import VetoView from './VetoView.vue';
import {formatHttpError} from './ui-utils.mjs';
const DashboardView=defineAsyncComponent(()=>import('./DashboardView.vue'));
const SetupView=defineAsyncComponent(()=>import('./SetupView.vue'));
const props=defineProps({initialState:Object,initialTab:String});
const state=ref(props.initialState||{cards:[],status:'waiting',log:{},game:{}}),connection=ref(false),tab=ref(props.initialTab||'veto'),error=ref(''),notice=ref('');
const busy=ref(false),isRemote=ref(false);
let events,noticeTimer;
const CONN_ERR='无法连接本机助手，请先运行 npm start。';
const STATUS_MSG={401:'需要访问口令或鉴权失败，请刷新页面重新登录',403:'请求被拒绝（域名白名单或权限限制）',413:'上传的图片超过服务器大小限制（最大 8MB）',502:'服务暂时不可用或正在重启，请稍后重试',503:'服务繁忙或正在重启，请稍后重试',504:'服务响应超时，请稍后重试'};
function showNotice(msg){
  notice.value=msg;
  clearTimeout(noticeTimer);
  if(msg)noticeTimer=setTimeout(()=>{if(notice.value===msg)notice.value='';},4000);
}
async function request(url,body,opts={}){
  const {signal,rawBody,contentType}=opts;
  const target=url.startsWith('/')?url.slice(1):url;
  const r=await fetch(target,{method:(body||rawBody)?'POST':'GET',headers:{'X-Scout-Local':'1',...((body||rawBody)?{'Content-Type':contentType||'application/json'}:{})},body:rawBody||(body?JSON.stringify(body):undefined),signal});
  let d={};try{d=await r.json();}catch{d={};}
  if(!r.ok){const err=Error(d.error||STATUS_MSG[r.status]||(isRemote.value?'服务请求失败':'本机助手请求失败'));err.status=r.status;err.retryAfter=Number(r.headers.get('Retry-After')||d.retryAfter)||0;throw err;}
  return d;
}
async function action(task){error.value='';notice.value='';busy.value=true;try{await task();}catch(e){error.value=formatHttpError(e);}finally{busy.value=false;}}
async function toggleOnline(){
  if(state.value.demo||busy.value)return;
  const next=!state.value.online;
  await action(async()=>{
    await request('/api/settings',{online:next});
    state.value.online=next;
    showNotice(next?'已开启本次会话查询，可直接粘贴截图或输入昵称分析。':'已暂停新查询。');
  });
}
function go(t){tab.value=t;}
onMounted(async()=>{isRemote.value=!/^(127\.0\.0\.1|localhost)$/i.test(location.hostname);try{state.value=await request('/api/state');}catch(e){error.value=e?.status?formatHttpError(e):(isRemote.value?'无法连接服务端，请稍后刷新重试。':CONN_ERR);}if(new URLSearchParams(location.search).has('snapshot')){connection.value=true;let n=0;const poll=async()=>{try{state.value=await request('/api/state');}catch{}const st=state.value.veto?.status;if(++n<60&&!(n>8&&['ready','partial'].includes(st)))setTimeout(poll,500);};setTimeout(poll,500);return;}
 events=new EventSource('api/events');events.onopen=()=>{connection.value=true;if(error.value===CONN_ERR||error.value==='无法连接服务端，请稍后刷新重试。')error.value='';};events.onerror=()=>connection.value=false;events.onmessage=e=>{try{state.value=JSON.parse(e.data);}catch{}};});
onUnmounted(()=>{events?.close();clearTimeout(noticeTimer);});
</script>
<template>
  <div class="app-shell">
    <a class="skip-link" href="#main-content">跳到主要内容</a>
    <header :class="['topbar',{solo:isRemote}]">
      <a href="#" class="brand" @click.prevent="tab='veto'"><span class="brand-mark">V<span>•</span></span><b>FIVE<span class="brand-slash">/</span></b><small>OPPONENT SCOUT</small></a>
      <nav v-if="!isRemote" aria-label="主导航">
        <button :class="{active:tab==='veto'}" :aria-current="tab==='veto'?'page':undefined" @click="tab='veto'">选图助手</button>
        <button :class="{active:tab==='dashboard'}" :aria-current="tab==='dashboard'?'page':undefined" @click="tab='dashboard'">对局内卡片</button>
        <button :class="{active:tab==='setup'}" :aria-current="tab==='setup'?'page':undefined" @click="tab='setup'">连接与设置<span v-if="!state.game?.connectedAt" class="nav-dot"></span></button>
      </nav>
      <div class="topbar-right">
        <button v-if="!state.demo" type="button" class="online-toggle" :class="{on:state.online}" :disabled="busy" @click="toggleOnline" :title="state.online?'点击暂停上游接口查询':'点击允许本次会话查询完美统计/搜索接口'">
          <i></i><span>{{state.online?'查询已开启':'点击开启查询'}}</span>
        </button>
        <div class="local-pill" :aria-live="'polite'"><i :class="{connected:connection}"></i><span class="pill-text">{{connection?(isRemote?'服务已连接':'本机助手已连接'):(isRemote?'连接断开':'助手未连接')}}</span><span>{{isRemote?'ONLINE':'LOCAL ONLY'}}</span></div>
      </div>
    </header>
    <div v-if="state.demo" class="demo-banner"><b>离线演示 / FIXTURE</b> 所有玩家与地图数据均为本地合成，非真实战绩。此模式不会调用生产 API。<span>npm start 切换真实模式</span></div>
    <div v-else-if="!isRemote&&tab!=='veto'" class="honesty-banner"><span class="warn-icon" aria-hidden="true">!</span><b>自动识别适配待验证</b> 已具备日志监听与 GSI 本机身份识别；尚缺真实 Wmpvp 分队日志样本，不会凭十个 ID 猜测敌我。</div>
    <div v-if="error" role="alert" class="error-banner"><span>{{error}}</span><button type="button" class="banner-close" @click="error=''" aria-label="关闭错误提示">×</button></div>
    <div v-if="notice" role="status" class="notice-banner"><span>{{notice}}</span><button type="button" class="banner-close" @click="notice=''" aria-label="关闭通知">×</button></div>
    <div id="main-content">
      <VetoView v-if="isRemote||tab==='veto'" :state="state" :request="request" :action="action" :busy="busy" :remote="isRemote" @notice="showNotice($event)"/>
      <DashboardView v-else-if="tab==='dashboard'" :state="state" :request="request" :action="action" :busy="busy" @navigate="go" @notice="showNotice($event)"/>
      <SetupView v-else :state="state" :request="request" :action="action" :busy="busy" @notice="showNotice($event)"/>
    </div>
    <footer class="page-footer"><span>FIVE / PERSONAL MATCH COMPANION</span><span>历史数据参考 · 非完美世界 / Valve 官方产品</span><span>{{isRemote?'IN-MEMORY OCR':'LOCAL FIRST'}} <i></i> NO INJECTION</span></footer>
  </div>
</template>
