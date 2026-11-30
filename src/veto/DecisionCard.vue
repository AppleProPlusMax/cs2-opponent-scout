<script setup>
// 选图决策卡：一句话结论 + BAN / PICK 前三 + 查询进度。
import {computed,onUnmounted,ref} from 'vue';
import {formatVetoSummary} from '../ui-utils.mjs';
const props=defineProps({matrix:Object,veto:Object,fetching:Boolean});
const emit=defineEmits(['notice']);
const copied=ref(false);
let copyTimer=null;
onUnmounted(()=>clearTimeout(copyTimer));
const fmt=v=>typeof v==='number'?v.toFixed(1):'—';
const CONF={low:'样本少',medium:'中等样本',high:'样本充足'};
const STATUS={queued:'排队',fetching:'查询中',ready:'就绪',hidden:'未公开',missing:'无数据',error:'失败'};
const ban=computed(()=>props.matrix?.ban||[]);
const pick=computed(()=>props.matrix?.pick||[]);
const has=computed(()=>ban.value.length>0);
const players=computed(()=>props.veto?.players||[]);
const progress=computed(()=>props.veto?.progress||{done:0,total:0});
const pct=computed(()=>progress.value.total?Math.round(progress.value.done/progress.value.total*100):0);
const lowSample=computed(()=>has.value&&(props.matrix?.oppReady||0)<=2);
const headline=computed(()=>{
  if(has.value){const b=ban.value[0],p=pick.value[0];return `先禁 ${b.zh}${p?`，优先留 ${p.zh}`:''}`;}
  if(props.fetching)return '正在查询，结果会逐步出现…';
  return '等待阵容';
});
const basis=computed(()=>{
  const m=props.matrix||{};
  const res=props.veto?.resolution||[];
  const oppTotal=Math.max(m.oppTotal||0,res.filter(r=>(r.team||'opp')==='opp').length);
  const mineTotal=Math.max(m.mineTotal||0,res.filter(r=>r.team==='mine').length);
  return `基于 ${m.oppReady||0}/${oppTotal} 名对手${mineTotal?`、${m.mineReady||0}/${mineTotal} 名队友`:''}的历史地图数据`;
});
async function copy(){
  const text=formatVetoSummary(props.matrix);
  if(!text)return;
  try{
    await navigator.clipboard.writeText(text);
    copied.value=true;clearTimeout(copyTimer);copyTimer=setTimeout(()=>{copied.value=false;},2500);
    emit('notice','已复制选图建议，可在游戏内聊天框 Ctrl+V 发给队友。');
  }catch{emit('notice','浏览器不允许写剪贴板，请手动复制：'+text);}
}
</script>

<template>
  <section class="decision" :class="{empty:!has}" aria-label="选图决策">
    <header class="decision-head">
      <div>
        <div class="kicker">选图决策{{fetching&&has?' · 实时更新中':''}}</div>
        <b>{{headline}}</b>
      </div>
      <button v-if="has" type="button" class="secondary-button sm" @click="copy">{{copied?'✓ 已复制':'复制给队友'}}</button>
    </header>

    <template v-if="has">
      <p v-if="lowSample" class="decision-warn">只查到 ≤2 名对手的数据，结论置信度低，仅供参考。</p>
      <div class="decision-block ban">
        <div class="block-title"><span class="tag ban">BAN</span>优先禁掉 · 对手最舒服</div>
        <ol>
          <li v-for="(m,i) in ban" :key="m.id" :class="{top:i===0}">
            <span class="rank">{{i+1}}</span>
            <div class="map"><strong>{{m.zh}}</strong><small>{{m.en}}</small><span class="reason" :title="m.reason">{{m.reason}}</span></div>
            <div class="score"><em>{{fmt(m.score)}}</em><i :class="['conf',m.confidence]">{{CONF[m.confidence]}}</i></div>
          </li>
        </ol>
      </div>
      <div class="decision-block pick">
        <div class="block-title"><span class="tag pick">PICK</span>建议留图 · {{pick[0]?.basis||'50 − 对手舒适度'}}</div>
        <ol>
          <li v-for="(m,i) in pick" :key="m.id" :class="{top:i===0}">
            <span class="rank">{{i+1}}</span>
            <div class="map"><strong>{{m.zh}}</strong><small>{{m.en}}</small><span class="reason" :title="m.reason">{{m.reason}}</span></div>
            <div class="score"><em>{{m.score>0?'+':''}}{{fmt(m.score)}}</em><i :class="['conf',m.confidence]">{{CONF[m.confidence]}}</i></div>
          </li>
        </ol>
      </div>
      <p class="decision-note">{{basis}} · 已排除前 2 个 BAN · 仅为历史参考</p>
    </template>
    <div v-else-if="fetching" class="decision-skeleton" aria-busy="true"><i></i><i></i></div>
    <div v-else class="decision-empty">
      <p>粘贴截图或输入对手昵称后，这里会给出：</p>
      <ul>
        <li><span class="tag ban">BAN</span>对手最舒服的 3 张图</li>
        <li><span class="tag pick">PICK</span>我方相对优势最大的 3 张图</li>
        <li><span class="tag neutral">⧉</span>一键复制，发给队友</li>
      </ul>
    </div>

    <footer v-if="players.length||fetching" class="decision-progress" aria-live="polite">
      <div class="progress-line">
        <span>查询 {{progress.done}}/{{progress.total||'…'}}</span>
        <div class="progress-bar"><i :style="{width:pct+'%'}"></i></div>
      </div>
      <ul class="player-dots">
        <li v-for="p in players" :key="p.steamId" :class="['pdot',p.status,p.team]" :title="p.message||''">
          <i></i>{{p.team==='opp'?'敌':'我'}} · {{p.name||p.steamId.slice(-6)}}<small>{{STATUS[p.status]||p.status}}{{p.cached?' · 缓存':''}}</small>
        </li>
      </ul>
      <p v-if="veto?.message" class="decision-msg">{{veto.message}}</p>
    </footer>
  </section>
</template>
