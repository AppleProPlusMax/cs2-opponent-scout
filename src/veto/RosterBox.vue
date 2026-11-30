<script setup>
// 单队名单：可编辑昵称标签 + 快速添加。直接修改父组件传入的数组（与 VetoView 共享状态）。
import {computed,ref,watch} from 'vue';
import {parseQuickNames} from '../ui-utils.mjs';
const props=defineProps({
  team:{type:String,default:'opp'},
  title:{type:String,default:''},
  hint:{type:String,default:''},
  list:{type:Array,required:true},
  resolution:{type:Array,default:()=>[]},
  players:{type:Array,default:()=>[]},
  max:{type:Number,default:5},
});
const emit=defineEmits(['submit','draft']);
const draft=ref('');
watch(draft,v=>emit('draft',!!v.trim()));
const isId=v=>/^\d{17}$/.test(String(v||'').trim());
const count=computed(()=>props.list.filter(n=>n.edited?.trim()).length);
const TEXT={confirmed:'已确认',auto:'待确认',excluded:'未查到',pending:'待分析',low:'低置信度'};

let localSeq=0;
function matchRes(n){
  const key=(n.edited||'').trim();
  const unchanged=key===(n.name||'').trim();
  return props.resolution.find(x=>(x.team||'opp')===props.team&&(x.input===key||(unchanged&&(x.input===n.name||x.input===n.raw))));
}
function status(n){
  if(n.steamId&&n.statusHint==='confirmed')return 'confirmed';
  const key=(n.edited||'').trim();
  const unchanged=key===(n.name||'').trim();
  const r=matchRes(n);
  if(r)return r.status;
  if(n.statusHint)return n.statusHint;
  if(n.steamId)return 'confirmed';
  if(unchanged&&n.low)return 'low';
  return 'pending';
}
function avatarOf(n){
  const key=(n.edited||'').trim();
  const unchanged=key===(n.name||'').trim();
  if(unchanged&&n.avatar)return n.avatar;
  const r=matchRes(n);
  if(r?.avatar)return r.avatar;
  const sid=n.steamId||r?.steamId;
  if(sid){const p=props.players.find(x=>x.steamId===sid);if(p?.avatar)return p.avatar;}
  return null;
}
function onEdit(n){
  if(n.edited.trim()!==n.name){if(n.steamId)n.steamId=null;n.avatar=null;}
  n.statusHint=null;
}
function commit(){
  const items=parseQuickNames(draft.value,props.max);
  if(!items.length)return false;
  for(const text of items){
    if(props.list.some(x=>x.edited?.trim()===text||(isId(text)&&x.steamId===text)))continue;
    const entry={_k:`r${++localSeq}`,name:text,edited:text,steamId:isId(text)?text:null,confidence:null,low:false};
    const empty=props.list.find(x=>!x.edited?.trim());
    if(empty)Object.assign(empty,entry);
    else if(props.list.length<props.max)props.list.push(entry);
  }
  draft.value='';
  return true;
}
function add(){if(!commit())emit('submit');}
defineExpose({commit});
function onPaste(e){
  const text=e.clipboardData?.getData('text/plain')||'';
  if(/[\r\n,，;；\t|]/.test(text)){e.preventDefault();draft.value=text;add();}
}
const tip=n=>[
  n.steamId?`SteamID ${n.steamId}`:'',
  n.raw&&n.raw!==n.name?`OCR 原文 ${n.raw}`:'',
  n.confidence!=null?`识别置信度 ${Math.round(n.confidence*100)}%`:'',
].filter(Boolean).join(' · ');
</script>

<template>
  <div :class="['roster',team]">
    <div class="roster-head">
      <b>{{title}}</b>
      <span class="roster-count">{{count}}/{{max}}</span>
      <small v-if="hint" class="roster-hint">{{hint}}</small>
      <div class="roster-tools"><slot name="tools"/></div>
    </div>
    <ul class="chip-grid" role="list">
      <li v-for="(n,i) in list" :key="n._k||i" :class="['chip-item',status(n)]" :title="tip(n)||undefined">
        <span class="chip-no">{{i+1}}</span>
        <img v-if="avatarOf(n)" :key="avatarOf(n)" :src="avatarOf(n)" class="chip-avatar" alt="" referrerpolicy="no-referrer" @error="$event.target.style.display='none'">
        <input v-model="n.edited" @input="onEdit(n)" @keydown.enter.prevent="emit('submit')"
          placeholder="昵称或 SteamID" autocomplete="off" spellcheck="false"
          :aria-label="`${title} 第 ${i+1} 人，${TEXT[status(n)]}`">
        <small v-if="n.steamId" class="chip-id">…{{n.steamId.slice(-4)}}</small>
        <small v-else-if="n.confidence!=null" class="chip-conf">{{Math.round(n.confidence*100)}}%</small>
        <span class="chip-st">{{TEXT[status(n)]}}</span>
        <button type="button" class="chip-del" @click="list.splice(i,1)" :aria-label="`删除 ${n.edited||'第 '+(i+1)+' 人'}`">×</button>
      </li>
      <li v-if="list.length<max" class="chip-add">
        <input v-model="draft" @keydown.enter.prevent="add" @blur="commit" @paste="onPaste" autocomplete="off" spellcheck="false"
          :placeholder="list.length?'＋ 继续添加，回车确认（空输入回车 = 开始分析）':'＋ 输入或粘贴昵称 / SteamID，多个用换行或逗号分隔'"
          :aria-label="`添加${title}`">
        <button v-if="draft.trim()" type="button" class="secondary-button sm" @mousedown.prevent @click="commit">添加</button>
      </li>
    </ul>
  </div>
</template>
