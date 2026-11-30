<script setup>
// 实力分层卡：按综合战力（Rating / ADR / K/D / 胜率，按场次向中性收缩）自动划分 上等马 / 中等马 / 下等马。
import {computed,onUnmounted,ref,watch} from 'vue';
import {formatTierSummary} from '../ui-utils.mjs';

const props=defineProps({tiers:Object});
const emit=defineEmits(['notice']);
const team=ref('opp');
const copied=ref(false);
let copyTimer=null;
onUnmounted(()=>clearTimeout(copyTimer));

const oppList=computed(()=>props.tiers?.opp||[]);
const mineList=computed(()=>props.tiers?.mine||[]);
const hasMine=computed(()=>mineList.value.length>0);
watch(hasMine,v=>{if(!v)team.value='opp';});

const activeList=computed(()=>team.value==='mine'&&hasMine.value?mineList.value:oppList.value);
const counts=computed(()=>{
  const c={upper:0,middle:0,lower:0,unknown:0};
  for(const p of activeList.value)c[p.tier]=(c[p.tier]||0)+1;
  return c;
});
const fmt=(v,d=2)=>typeof v==='number'?v.toFixed(d):'—';
const pct=v=>typeof v==='number'?`${Math.round(v*100)}%`:'—';

async function copy(){
  const text=formatTierSummary(activeList.value,team.value==='mine'?'我方':'对手');
  if(!text)return;
  try{
    await navigator.clipboard.writeText(text);
    copied.value=true;clearTimeout(copyTimer);copyTimer=setTimeout(()=>{copied.value=false;},2500);
    emit('notice','已复制实力分层，可在队内聊天框 Ctrl+V 发给队友。');
  }catch{emit('notice','浏览器不允许写剪贴板，请手动复制：'+text);}
}
</script>

<template>
  <section v-if="oppList.length||mineList.length" class="tier-panel" aria-label="玩家实力分层">
    <header class="tier-head">
      <div class="tier-title">
        <div class="kicker">HORSE TIER / 实力分层</div>
        <div class="tier-summary">
          <b>{{team==='mine'?'我方':'对手'}}上中下等马分析</b>
          <span v-if="counts.upper" class="tier-pill upper">{{counts.upper}} 上等马</span>
          <span v-if="counts.middle" class="tier-pill middle">{{counts.middle}} 中等马</span>
          <span v-if="counts.lower" class="tier-pill lower">{{counts.lower}} 下等马</span>
          <span v-if="counts.unknown" class="tier-pill unknown">{{counts.unknown}} 未知</span>
        </div>
      </div>
      <div class="tier-actions">
        <div v-if="hasMine" class="seg-group" role="group" aria-label="查看哪一队分层">
          <button type="button" :class="{active:team==='opp'}" @click="team='opp'">对手 ({{oppList.length}})</button>
          <button type="button" :class="{active:team==='mine'}" @click="team='mine'">我方 ({{mineList.length}})</button>
        </div>
        <button v-if="activeList.some(p=>p.tier!=='unknown')" type="button" class="secondary-button sm" @click="copy">{{copied?'✓ 已复制':'复制分层'}}</button>
      </div>
    </header>

    <ul class="tier-grid" role="list">
      <li v-for="p in activeList" :key="p.steamId" :class="['tier-card',p.tier]">
        <div class="tier-top">
          <span :class="['tier-badge',p.tier]">{{p.label}}</span>
          <span v-if="p.lowSample" class="tier-flag">样本少</span>
          <em v-if="p.power!=null" class="tier-power" title="综合战力分（0–100，中性 50）">{{fmt(p.power,1)}}</em>
        </div>

        <div class="tier-user">
          <img v-if="p.avatar" :src="p.avatar" class="tier-avatar" alt="" referrerpolicy="no-referrer" @error="$event.target.style.display='none'">
          <span v-else class="tier-avatar ph" aria-hidden="true">{{(p.name||'?').slice(0,1)}}</span>
          <div class="tier-name">
            <strong :title="p.name">{{p.name}}</strong>
            <small>{{p.hint}}</small>
          </div>
        </div>

        <template v-if="p.tier!=='unknown'">
          <div class="tier-meter" aria-hidden="true"><i :style="{width:Math.min(100,Math.max(4,p.power||0))+'%'}"></i></div>
          <div class="tier-stats">
            <div><span>Rating</span><b>{{fmt(p.rating)}}</b></div>
            <div><span>ADR</span><b>{{fmt(p.adr,1)}}</b></div>
            <div><span>K/D</span><b>{{fmt(p.kd)}}</b></div>
            <div><span>胜率</span><b>{{pct(p.winRate)}}</b></div>
          </div>
          <div class="tier-foot">
            <span>{{p.matches}} 场</span>
            <span v-if="p.bestMap" class="tier-map" :title="`擅长 ${p.bestMap.zh}（${p.bestMap.matches} 场 ${pct(p.bestMap.winRate)}）`">擅长 {{p.bestMap.zh}} {{pct(p.bestMap.winRate)}}</span>
          </div>
        </template>
        <p v-else class="tier-empty">资料隐藏或无记录，不参与评级（不是下等马）。</p>
      </li>
    </ul>

    <p class="tier-note">战力分 = 50 + Rating / ADR / K/D / 胜率加权偏移（按场次以 K=15 向中性值收缩）；≥65 上等马、≤44 下等马（队内 ≥3 人且分差明显时自动标出头号大腿/突破口）。</p>
  </section>
</template>
