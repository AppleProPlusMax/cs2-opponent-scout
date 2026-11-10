<script setup>
import {computed,onMounted,onUnmounted,reactive,ref,watch} from 'vue';
const props=defineProps({state:Object,request:Function,action:Function,busy:Boolean});
const isId=v=>/^\d{17}$/.test(String(v||'').trim());
const slot=()=>({input:'',candidates:[],chosen:null,loading:false,msg:'',page:1,keyword:''});
const teams=reactive({opp:Array.from({length:5},slot),mine:Array.from({length:5},slot)});
const batch=reactive({opp:'',mine:''}),showMine=ref(true),allow=ref(false),titlePattern=ref('完美'),ocrTarget=ref('opp');
const veto=computed(()=>props.state.veto||{players:[],matrix:{maps:[],ban:[],pick:[]},progress:{done:0,total:0}});
const matrix=computed(()=>veto.value.matrix||{maps:[],ban:[],pick:[]});
const pool=computed(()=>matrix.value.pool||props.state.pool||{});
const playerName=id=>veto.value.players.find(p=>p.steamId===id)?.name||`…${String(id).slice(-4)}`;
const oppPlayers=computed(()=>veto.value.players.filter(p=>p.team==='opp'));
const minePlayers=computed(()=>veto.value.players.filter(p=>p.team==='mine'));
const confirmed=t=>teams[t].filter(s=>s.chosen).map(s=>({steamId:s.chosen.steamId,name:s.chosen.name||null}));
const pct=v=>typeof v==='number'?`${Math.round(v*100)}%`:'—';
const fmt=(v,d=2)=>typeof v==='number'?v.toFixed(d):'—';
const heat=v=>typeof v!=='number'?'transparent':`hsl(${Math.round(Math.min(100,Math.max(0,v))*1.2)} 55% ${18+Math.abs(v-50)*0.22}%)`;
const conf={low:'样本少',medium:'中等样本',high:'样本充足'};
const statusText={queued:'排队',fetching:'查询中',ready:'就绪',hidden:'未公开',missing:'无数据',error:'失败'};
async function resolve(s,page=1){
  s.msg='';if(page===1)s.candidates=[];const v=s.input.trim();if(!v){s.chosen=null;return;}
  if(isId(v)){s.chosen={steamId:v,name:null};return;}
  s.loading=true;
  try{
    const r=await props.request('/api/search',{keyword:v,page});
    const seen=new Set(s.candidates.map(c=>c.steamId));s.candidates=[...s.candidates,...(r.candidates||[]).filter(c=>!seen.has(c.steamId))];
    s.page=page;s.keyword=v;
    s.msg=r.status==='error'?r.message:(r.hint||r.message||'')+(r.fallback?` 已用去装饰关键词“${r.fallback.keyword}”补搜一次。`:'');
    return r;
  }catch(e){s.msg=e.message;}finally{s.loading=false;}
}
const levelText={exact:'完全同名',normalized:'同名(忽略全角/空格)',core:'去装饰后相同'};
function choose(s,c){s.chosen={steamId:c.steamId,name:c.name};s.input=c.name||c.steamId;s.candidates=[];s.msg='';}
function reset(s){Object.assign(s,slot());}
async function fillBatch(t){
  const items=batch[t].split(/[\n,，;；\t]+/).map(x=>x.trim()).filter(Boolean).slice(0,5);
  items.forEach((v,i)=>{reset(teams[t][i]);teams[t][i].input=v;});
  for(let i=0;i<items.length;i++)await resolve(teams[t][i]); // 逐个串行，服务端还会再限速
}
function useOcr(c){const s=teams[ocrTarget.value].find(x=>!x.chosen&&!x.input)||teams[ocrTarget.value].find(x=>!x.chosen);if(s){s.input=c.text;resolve(s);}}
const analyze=()=>props.action(async()=>{await props.request('/api/veto',{opponents:confirmed('opp'),mine:showMine.value?confirmed('mine'):[]});});
const consent=()=>props.action(async()=>{await props.request('/api/settings',{online:allow.value});});
// ===== 截图识别 =====
const shot=reactive({busy:false,error:'',warning:'',names:[],team:'opp',auto:true,ms:null,preview:null});
const fileInput=ref(null);
async function recognize(blob){
  shot.error='';if(!blob)return;
  if(!/^image\/(png|jpeg|webp|bmp|gif)$/.test(blob.type)){shot.error='请提供 PNG / JPEG / WebP / BMP 截图';return;}
  if(blob.size>8*1024*1024){shot.error='图片超过 8MB';return;}
  if(shot.preview)URL.revokeObjectURL(shot.preview);shot.preview=URL.createObjectURL(blob);
  shot.busy=true;
  try{
    const r=await fetch('/api/veto/image',{method:'POST',headers:{'Content-Type':blob.type,'X-Scout-Local':'1'},body:blob});const d=await r.json();
    if(!r.ok)throw Error(d.error||'识别失败');
    shot.names=d.names.map(n=>({...n,edited:n.name}));shot.ms=d.ms;shot.warning=d.warning||'';
    if(!shot.names.length)shot.error='没有识别到昵称，可手动添加。';
    else if(shot.auto&&(allow.value||props.state.demo))await runNames();
  }catch(e){shot.error=e.message;}finally{shot.busy=false;}
}
const onDrop=e=>recognize(e.dataTransfer?.files?.[0]);
const onPick=e=>{recognize(e.target.files?.[0]);e.target.value='';};
const onPaste=e=>{const it=[...(e.clipboardData?.items||[])].find(i=>i.type.startsWith('image/'));if(it){e.preventDefault();recognize(it.getAsFile());}};
const addName=()=>shot.names.push({edited:'',confidence:null,low:true,manual:true});
const runNames=()=>props.action(async()=>{
  const list=shot.names.filter(n=>n.edited.trim()).slice(0,5).map(n=>({name:n.edited.trim(),decorated:!!n.decorated&&n.edited===n.name}));
  await props.request('/api/veto/names',shot.team==='opp'?{opponents:list}:{opponents:confirmed('opp'),mine:list});
});
const resolutionText={confirmed:'已确认',auto:'自动选择·待确认',excluded:'未查到'};
onMounted(()=>{if(typeof window!=='undefined')window.addEventListener('paste',onPaste);
  if(typeof location!=='undefined'&&location.hash==='#demo-image')fetch('/api/demo/sample-image').then(r=>r.blob()).then(recognize);});
onUnmounted(()=>{if(typeof window!=='undefined')window.removeEventListener('paste',onPaste);if(shot.preview)URL.revokeObjectURL(shot.preview);});
const runOcr=()=>props.action(async()=>{await props.request('/api/ocr/run',{titlePattern:titlePattern.value});});
watch(()=>props.state.online,v=>{allow.value=!!v;},{immediate:true});
function hydrate(){
  for(const t of ['opp','mine']){const ps=veto.value.players.filter(p=>p.team===t);if(ps.length&&teams[t].every(s=>!s.chosen&&!s.input))ps.slice(0,5).forEach((p,i)=>{teams[t][i].chosen={steamId:p.steamId,name:p.name};teams[t][i].input=p.name||p.steamId;});}
}
// #opp=昵称1|昵称2…（可选 &mine=…）：预填并逐个串行查找。已在本次分析中确认过的账号会显示为已确认。
const prefill=typeof location!=='undefined'&&/^#(opp|mine)=/.test(location.hash)?new URLSearchParams(location.hash.slice(1)):null;
let prefillDone=false;
async function runPrefill(){
  if(!prefill||prefillDone||!props.state.online&&!props.state.demo)return;prefillDone=true;
  for(const t of ['opp','mine']){
    const names=(prefill.get(t)||'').split('|').map(x=>x.trim()).filter(Boolean).slice(0,5);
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
  // 仅离线演示：#demo-confirm 时展示“昵称重名 → 用户点选确认”的界面状态（用于截图）。
  if(demoDone||!props.state.demo||typeof location==='undefined'||location.hash!=='#demo-confirm'||!veto.value.players.length)return;demoDone=true;
  await Promise.all([[1,'夜航'],[3,'冰美式']].map(([i,name])=>{teams.opp[i].chosen=null;teams.opp[i].input=name;return resolve(teams.opp[i]);}));
}
onMounted(demoConfirm);watch(()=>[props.state.demo,veto.value.players.length],demoConfirm);
</script>
<template>
<main class="veto-page">
  <section class="hero veto-hero"><div><div class="eyebrow"><span></span> MAP VETO / 选图助手</div><h1>BAN 掉他们的<em>主场。</em></h1><p>匹配成功、选图倒计时内：拖入/粘贴对手面板截图 → 自动识别昵称 → 查到几个用几个 → 按地图对比历史数据。</p></div>
    <div class="veto-pool"><small>当前图池 · {{pool.asOf}}</small><b>{{pool.label}}</b><span>{{pool.note}}</span></div></section>

  <section class="shot-panel" @dragover.prevent @drop.prevent="onDrop">
    <div class="shot-drop" role="button" tabindex="0" @click="fileInput?.click()" @keydown.enter="fileInput?.click()">
      <img v-if="shot.preview" :src="shot.preview" alt="截图预览">
      <div><b>{{shot.busy?'识别中…':'拖入 / 点击选择 / Ctrl+V 粘贴截图'}}</b><span>完美客户端的对手队伍面板或选图页截图。图片只在本机内存中识别，不保存、不上传。</span></div>
      <input ref="fileInput" type="file" accept="image/png,image/jpeg,image/webp,image/bmp,image/gif" hidden @change="onPick">
    </div>
    <div class="shot-names">
      <div class="panel-kicker">识别结果（可编辑；低置信度已标出）<span v-if="shot.ms"> · {{shot.ms}} ms</span></div>
      <div class="shot-opts"><label>识别为 <select v-model="shot.team"><option value="opp">对手</option><option value="mine">我方</option></select></label><label class="checkbox-row"><input type="checkbox" v-model="shot.auto">识别后自动分析</label></div>
      <div class="name-chips"><span v-for="(n,i) in shot.names" :key="i" :class="['name-chip',{low:n.low}]"><input v-model="n.edited" :aria-label="`昵称 ${i+1}`"><small v-if="n.confidence!=null">{{Math.round(n.confidence*100)}}%</small><small v-if="n.low" class="warn">{{n.trimmed?'装饰符号已去掉':'低置信度'}}</small><small v-if="n.raw&&n.raw!==n.name" class="raw">原文 {{n.raw}}</small><button class="text-button" @click="shot.names.splice(i,1)" aria-label="删除">×</button></span>
        <button class="secondary-button" @click="addName">＋ 添加</button></div>
      <div v-if="shot.warning" class="slot-msg">{{shot.warning}}</div>
      <div v-if="shot.error" class="slot-msg">{{shot.error}}</div>
      <button class="primary-button" :disabled="busy||shot.busy||!shot.names.some(n=>n.edited.trim())" @click="runNames">用这些名字分析（查到几个用几个） ↗</button>
      <ul v-if="veto.resolution?.length" class="resolution"><li v-for="(r,i) in veto.resolution" :key="i" :class="r.status"><b>{{resolutionText[r.status]}}</b> {{r.input}}<code v-if="r.steamId">{{r.steamId}}</code><span>{{r.reason}}</span><small v-if="r.alternatives?.length">备选：{{r.alternatives.map(a=>`${a.name||'?'}(${a.steamId})`).join('；')}}</small></li></ul>
    </div>
  </section>

  <section class="veto-reco" v-if="matrix.ban?.length">
    <div class="reco-col ban"><div class="panel-kicker">BAN 优先（对手最舒服）</div>
      <ol><li v-for="(m,i) in matrix.ban" :key="m.id"><b>{{i+1}}</b><div><strong>{{m.zh}} <small>{{m.en}}</small></strong><span>{{m.reason}}</span></div><em>{{fmt(m.score,1)}}</em><i :class="m.confidence">{{conf[m.confidence]}}</i></li></ol></div>
    <div class="reco-col pick"><div class="panel-kicker">PICK / 留图优先（{{matrix.pick?.[0]?.basis}}）</div>
      <ol><li v-for="(m,i) in matrix.pick" :key="m.id"><b>{{i+1}}</b><div><strong>{{m.zh}} <small>{{m.en}}</small></strong><span>{{m.reason}}</span></div><em>{{m.score>0?'+':''}}{{fmt(m.score,1)}}</em><i :class="m.confidence">{{conf[m.confidence]}}</i></li></ol></div>
  </section>

  <section class="veto-progress" v-if="veto.players.length">
    <span class="panel-kicker">查询进度 {{veto.progress.done}}/{{veto.progress.total}}</span>
    <span v-for="p in veto.players" :key="p.steamId" :class="['chip',p.status,p.team]" :title="p.message||''"><i></i>{{p.team==='opp'?'敌':'我'}} · {{p.name||p.steamId.slice(-6)}} · {{statusText[p.status]||p.status}}<small v-if="p.cached"> 缓存</small></span>
    <p>{{veto.message}}</p>
  </section>

  <section class="veto-matrix" v-if="matrix.maps?.length&&veto.players.length">
    <table><thead><tr><th>地图</th><th>对手总场次</th><th>对手胜率<small>原始 / 收缩</small></th><th>场均 Rating</th><th>ADR</th><th>对手最强 / 最弱</th><th>对手舒适度</th><th v-if="matrix.mineTotal">我方舒适度</th><th v-if="matrix.mineTotal">差值</th></tr></thead>
    <tbody><tr v-for="m in matrix.maps" :key="m.id" :class="{isBan:matrix.ban.slice(0,2).some(b=>b.id===m.id),isPick:matrix.pick[0]?.id===m.id}">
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
    <div class="heatmap"><div class="panel-kicker">对手 × 地图（场次 · 原始胜率；空白 = hotMaps 无记录 = 0 场）</div>
      <table><thead><tr><th>对手</th><th v-for="m in matrix.maps" :key="m.id">{{m.en}}</th></tr></thead>
      <tbody><tr v-for="p in oppPlayers" :key="p.steamId"><td>{{p.name||p.steamId}}</td>
        <template v-if="p.status==='ready'"><td v-for="m in matrix.maps" :key="m.id" :style="{background:m.opp.perPlayer?.find(x=>x.steamId===p.steamId)?.n?heat(m.opp.perPlayer.find(x=>x.steamId===p.steamId).comfort):'transparent'}"><template v-for="c in [m.opp.perPlayer?.find(x=>x.steamId===p.steamId)]" :key="m.id+'c'"><span v-if="c?.n">{{c.n}} · {{pct(c.rawWin)}}</span><span v-else class="muted">0</span></template></td></template>
        <td v-else :colspan="matrix.maps.length" class="muted">{{statusText[p.status]||p.status}}：{{p.message||'等待查询'}}（排除在加权外）</td></tr></tbody></table></div>
    <p class="formula">舒适度 = 50 + 15·(收缩胜率−50%)/10% + 15·(收缩Rating−1.00)/0.15 + 10·(2·n/(n+{{matrix.k}})−1)，限制在 0–100。收缩：胜率 (胜+{{matrix.k}}×0.5)/(场+{{matrix.k}})，Rating (Rating总和+{{matrix.k}}×1.00)/(场+{{matrix.k}})。队伍舒适度 = 有数据成员的平均。0 场 ≈ 40 分。数据：完美 pvpDetailStats.hotMaps（默认统计范围，非官方开放 API）。</p>
  </section>

  <section class="veto-input">
    <div class="consent"><label class="checkbox-row"><input type="checkbox" v-model="allow" @change="consent" :disabled="state.demo">允许本次会话查询完美统计/搜索接口（单并发、≥1秒间隔、无重试、有缓存）</label></div>
    <div class="team-grid">
      <div v-for="t in (showMine?['opp','mine']:['opp'])" :key="t" class="team-card"><div class="panel-kicker">{{t==='opp'?'对手 5 人（必填至少 1 人）':'我方 5 人（可选，用于计算差值）'}}</div>
        <div v-for="(s,i) in teams[t]" :key="i" :class="['slot',{ok:s.chosen}]">
          <span class="slot-no">{{i+1}}</span>
          <input v-model="s.input" :placeholder="'昵称或 SteamID64'" @keydown.enter.prevent="resolve(s)" @input="s.chosen=null" autocomplete="off">
          <button class="secondary-button" :disabled="s.loading||!s.input" @click="resolve(s)">{{s.loading?'…':'查找'}}</button>
          <button class="text-button" v-if="s.input" @click="reset(s)">清</button>
          <div class="slot-id" v-if="s.chosen">✓ {{s.chosen.name||'（按 ID）'}} <code>{{s.chosen.steamId}}</code></div>
          <div class="cands" v-if="s.candidates.length"><button v-for="c in s.candidates" :key="c.steamId" :class="{exact:c.exact}" @click="choose(s,c)"><img v-if="c.avatar" :src="c.avatar" alt=""><b>{{c.name||'无昵称'}}</b><code>{{c.steamId}}</code><small v-if="c.pvpScore">天梯分 {{c.pvpScore}}</small><small v-else>无天梯分</small><small v-if="c.idSuffixMatch" class="suffix">ID尾号一致</small><em v-if="c.level" :class="c.level">{{levelText[c.level]}}</em></button>
            <button v-if="s.page<3&&s.keyword" class="more" :disabled="s.loading" @click="resolve(s,s.page+1)">更多结果（第 {{s.page+1}} 页）</button></div>
          <div class="slot-msg" v-if="s.msg">{{s.msg}}</div>
        </div>
        <textarea v-model="batch[t]" rows="2" placeholder="批量粘贴：每行一个昵称或 SteamID"></textarea>
        <button class="secondary-button" @click="fillBatch(t)" :disabled="!batch[t]">批量查找（逐个串行）</button>
      </div>
    </div>
    <div class="veto-actions"><label class="checkbox-row"><input type="checkbox" v-model="showMine">同时分析我方</label>
      <button class="primary-button" :disabled="busy||!confirmed('opp').length" @click="analyze">分析 {{confirmed('opp').length}} 名对手{{showMine&&confirmed('mine').length?` + ${confirmed('mine').length} 名队友`:''}} ↗</button>
      <button class="text-button" @click="props.action(()=>props.request('/api/veto',{clear:true}))">清空结果</button></div>
  </section>

  <section class="veto-ocr"><div class="panel-kicker">OCR 识别（可选 · 仅 Windows · 未实机测试）</div>
    <p>截取你自己的完美平台窗口，用 Windows 自带 OCR 识别昵称；只生成候选，点选后仍需“查找 + 确认”。也可运行 <code>ocr\hotkey.ps1</code> 使用 Ctrl+Shift+F9 热键。</p>
    <div class="button-row"><input v-model="titlePattern" class="title-input" aria-label="窗口标题关键字"><select v-model="ocrTarget"><option value="opp">填入对手</option><option value="mine">填入我方</option></select><button class="secondary-button" :disabled="busy" @click="runOcr">截取并识别</button></div>
    <div v-if="state.ocr" class="ocr-result"><small>{{state.ocr.error||`${state.ocr.lineCount} 行文本 → ${state.ocr.candidates.length} 个候选`}}</small><button v-for="c in state.ocr.candidates||[]" :key="c.text" class="chip" @click="useOcr(c)">{{c.text}}</button></div>
  </section>
</main>
</template>
