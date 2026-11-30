<script setup>
// 备用工具（默认折叠）：按昵称精确搜索候选并加入名单；Windows 窗口截取 OCR。
import {reactive,ref} from 'vue';
import {formatHttpError} from '../ui-utils.mjs';
const props=defineProps({request:Function,action:Function,busy:Boolean,state:Object,remote:Boolean});
const emit=defineEmits(['add','ocr']);
const open=ref(false);
const q=reactive({keyword:'',team:'opp',loading:false,msg:'',candidates:[],page:1,searched:'',hasMore:false});
const LEVEL={exact:'完全同名',normalized:'同名（忽略全角/空格）',core:'去装饰后相同'};

async function search(page=1){
  const k=(page===1?q.keyword:q.searched).trim();if(!k)return;
  if(page===1){q.candidates=[];q.hasMore=false;}
  q.loading=true;q.msg='';
  try{
    const r=await props.request('/api/search',{allow:true,keyword:k,page});
    const seen=new Set(q.candidates.map(c=>c.steamId));
    const fresh=(r.candidates||[]).filter(c=>!seen.has(c.steamId));
    q.candidates=[...q.candidates,...fresh];
    q.page=page;q.searched=k;
    q.hasMore=page<3&&fresh.length>=10&&r.candidates?.[0]?.via!=='id';
    q.msg=r.status==='error'?r.message:(r.hint||r.message||'')+(r.fallback?` 已用去装饰关键词“${r.fallback.keyword}”补搜一次。`:'');
  }catch(e){q.msg=formatHttpError(e);}finally{q.loading=false;}
}
const pick=c=>emit('add',{team:q.team,steamId:c.steamId,name:c.name||c.steamId,avatar:c.avatar||null});

const ocr=reactive({title:'完美',team:'opp'});
const runOcr=()=>props.action(async()=>{
  const r=await props.request('/api/ocr/run',{titlePattern:ocr.title});
  if(r?.candidates?.length)emit('ocr',{team:ocr.team,names:r.candidates.map(c=>c.text)});
});
const useOne=c=>emit('ocr',{team:ocr.team,names:[c.text],append:true});
const useAll=()=>emit('ocr',{team:ocr.team,names:(props.state?.ocr?.candidates||[]).map(c=>c.text)});
</script>

<template>
  <details class="fold" :open="open" @toggle="open=$event.target.open">
    <summary class="fold-summary">
      <span><b>备用工具</b><small>{{remote?'按昵称精确搜索（核对头像 / 天梯分，手动加入名单）':'按昵称精确搜索（核对头像 / 天梯分）· Windows 窗口截取识别'}}</small></span>
      <span class="fold-caret">{{open?'收起':'展开'}}</span>
    </summary>
    <div :class="['fold-body','tools-grid',{single:remote}]">
      <section class="tool-card">
        <div class="kicker">精确搜索</div>
        <form class="search-row" @submit.prevent="search(1)">
          <input v-model="q.keyword" placeholder="昵称或 SteamID64" aria-label="搜索昵称" autocomplete="off" spellcheck="false">
          <div class="seg-group" role="group" aria-label="加入哪一队">
            <button type="button" :class="{active:q.team==='opp'}" @click="q.team='opp'">对手</button>
            <button type="button" :class="{active:q.team==='mine'}" @click="q.team='mine'">我方</button>
          </div>
          <button type="submit" class="secondary-button" :disabled="q.loading||!q.keyword.trim()">{{q.loading?'搜索中…':'搜索'}}</button>
        </form>
        <p v-if="q.msg" class="tool-msg">{{q.msg}}</p>
        <ul v-if="q.candidates.length" class="cand-list">
          <li v-for="c in q.candidates" :key="c.steamId">
            <button type="button" :class="['cand',{exact:c.exact}]" @click="pick(c)">
              <img v-if="c.avatar" :src="c.avatar" alt="" referrerpolicy="no-referrer">
              <span v-else class="cand-avatar">{{(c.name||'?').slice(0,1)}}</span>
              <span class="cand-main">
                <b>{{c.name||'无昵称'}}</b>
                <code>{{c.steamId}}</code>
              </span>
              <span class="cand-tags">
                <small>{{c.pvpScore?`天梯分 ${c.pvpScore}`:'无天梯分'}}</small>
                <small v-if="c.idSuffixMatch" class="suffix">ID 尾号一致</small>
                <em v-if="c.level" :class="c.level">{{LEVEL[c.level]}}</em>
              </span>
              <span class="cand-add">加入{{q.team==='mine'?'我方':'对手'}}</span>
            </button>
          </li>
          <li v-if="q.hasMore&&q.searched"><button type="button" class="cand more" :disabled="q.loading" @click="search(q.page+1)">更多结果（第 {{q.page+1}} 页）</button></li>
        </ul>
      </section>

      <section v-if="!remote" class="tool-card">
        <div class="kicker">Windows 窗口截取（仅 Windows）</div>
        <p class="tool-msg">截取标题含关键字的窗口并用系统 OCR 识别；也可运行 <code>ocr\hotkey.ps1</code> 用 Ctrl+Shift+F9。</p>
        <div class="search-row">
          <input v-model="ocr.title" aria-label="窗口标题关键字">
          <div class="seg-group" role="group" aria-label="填入哪一队">
            <button type="button" :class="{active:ocr.team==='opp'}" @click="ocr.team='opp'">对手</button>
            <button type="button" :class="{active:ocr.team==='mine'}" @click="ocr.team='mine'">我方</button>
          </div>
          <button type="button" class="secondary-button" :disabled="busy" @click="runOcr">截取并识别</button>
        </div>
        <div v-if="state?.ocr" class="ocr-result">
          <small>{{state.ocr.error||`${state.ocr.lineCount} 行文本 → ${state.ocr.candidates.length} 个候选`}}</small>
          <button v-for="c in state.ocr.candidates||[]" :key="c.text" type="button" class="alt-btn" @click="useOne(c)">{{c.text}}</button>
          <button v-if="state.ocr.candidates?.length" type="button" class="text-button" @click="useAll">全部填入</button>
        </div>
      </section>
    </div>
  </details>
</template>
