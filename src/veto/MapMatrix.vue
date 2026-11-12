<script setup>
// 地图明细：默认折叠（展开状态记在本地）。桌面为表格，窄屏为卡片；附对手 × 地图热力图与公式。
import {computed,ref,watch} from 'vue';
import {sortMatrixMaps} from '../ui-utils.mjs';
const props=defineProps({matrix:Object,players:Array});
const KEY='scout_matrix_open';
const open=ref(typeof localStorage!=='undefined'&&localStorage.getItem(KEY)==='1');
watch(open,v=>{try{localStorage.setItem(KEY,v?'1':'0');}catch{}});
const sortMode=ref('default');
const SORTS=[['default','默认'],['threat','对手威胁'],['advantage','我方优势'],['matches','对手场次']];
const maps=computed(()=>sortMatrixMaps(props.matrix?.maps||[],sortMode.value));
const poolMaps=computed(()=>props.matrix?.maps||[]);
const oppPlayers=computed(()=>(props.players||[]).filter(p=>p.team==='opp'));
const banIds=computed(()=>new Set((props.matrix?.ban||[]).slice(0,2).map(b=>b.id)));
const pickId=computed(()=>props.matrix?.pick?.[0]?.id);
const pool=computed(()=>props.matrix?.pool||{});
const pct=v=>typeof v==='number'?`${Math.round(v*100)}%`:'—';
const fmt=(v,d=2)=>typeof v==='number'?v.toFixed(d):'—';
const heat=v=>typeof v!=='number'?'transparent':`hsl(${Math.round(Math.min(100,Math.max(0,v))*1.2)} 55% ${18+Math.abs(v-50)*0.22}%)`;
const CONF={low:'样本少',medium:'中等样本',high:'样本充足'};
const STATUS={queued:'排队',fetching:'查询中',ready:'就绪',hidden:'未公开',missing:'无数据',error:'失败'};
const cell=(m,p)=>m.opp.perPlayer?.find(x=>x.steamId===p.steamId);
</script>

<template>
  <details class="fold" :open="open" @toggle="open=$event.target.open">
    <summary class="fold-summary">
      <span><b>地图明细</b><small>{{poolMaps.length}} 张图逐项对比 · 对手 × 地图热力图 · 推荐依据</small></span>
      <span class="fold-caret">{{open?'收起':'展开'}}</span>
    </summary>
    <div class="fold-body">
      <div class="matrix-toolbar">
        <div class="legend">
          <span class="tag ban">BAN</span>前 2 个优先禁
          <span class="tag pick">PICK</span>首选留图
          <span class="muted">色块越亮 = 对手越舒服</span>
        </div>
        <div class="seg-group" role="group" aria-label="地图排序">
          <button v-for="[k,label] in SORTS" :key="k" type="button" :class="{active:sortMode===k}" @click="sortMode=k">{{label}}</button>
        </div>
      </div>

      <div class="matrix-cards">
        <article v-for="m in maps" :key="'c'+m.id" :class="['map-card',{isBan:banIds.has(m.id),isPick:pickId===m.id}]">
          <header>
            <b>{{m.zh}}</b><small>{{m.en}}</small>
            <span v-if="banIds.has(m.id)" class="tag ban">BAN</span>
            <span v-if="pickId===m.id" class="tag pick">PICK</span>
            <span v-if="m.delta!=null" :class="['delta',m.delta>0?'pos':m.delta<0?'neg':'']">{{m.delta>0?'+':''}}{{fmt(m.delta,1)}}</span>
          </header>
          <template v-if="m.opp.comfort!==null">
            <p><b>{{m.opp.matches}}</b> 场 · 胜率 {{pct(m.opp.rawWin)}}（收缩 {{pct(m.opp.shrunkWin)}}）· {{CONF[m.opp.confidence]}}</p>
            <p>Rating {{fmt(m.opp.rating)}} · ADR {{fmt(m.opp.adr,1)}}</p>
            <p v-if="m.opp.best" class="up">▲ {{m.opp.best.name}} {{m.opp.best.matches}}场 {{pct(m.opp.best.winRate)}}</p>
            <p v-if="m.opp.worst" class="down">▼ {{m.opp.worst.name}} {{m.opp.worst.matches}}场 {{pct(m.opp.worst.winRate)}}</p>
            <div class="bar"><i :style="{width:m.opp.comfort+'%',background:heat(m.opp.comfort)}"></i><b>对手 {{fmt(m.opp.comfort,1)}}</b></div>
          </template>
          <p v-else class="muted">对手资料全部不可用（不是 0）</p>
        </article>
      </div>

      <div class="matrix-table-wrap">
        <table class="matrix-table">
          <thead><tr>
            <th>地图</th><th>对手总场次</th><th>对手胜率<small>原始 / 收缩</small></th><th>场均 Rating</th><th>ADR</th><th>对手最强 / 最弱</th><th>对手舒适度</th>
            <th v-if="matrix.mineTotal">我方舒适度</th><th v-if="matrix.mineTotal">差值</th>
          </tr></thead>
          <tbody>
            <tr v-for="m in maps" :key="m.id" :class="{isBan:banIds.has(m.id),isPick:pickId===m.id}">
              <td><b>{{m.zh}}</b><small>{{m.en}}</small><span v-if="banIds.has(m.id)" class="tag ban">BAN</span><span v-if="pickId===m.id" class="tag pick">PICK</span></td>
              <template v-if="m.opp.comfort!==null">
                <td><b>{{m.opp.matches}}</b><small>{{m.opp.available}}/{{m.opp.total}} 人有数据 · {{CONF[m.opp.confidence]}}</small></td>
                <td><b>{{pct(m.opp.rawWin)}}</b><small>收缩 {{pct(m.opp.shrunkWin)}}</small></td>
                <td>{{fmt(m.opp.rating)}}</td>
                <td>{{fmt(m.opp.adr,1)}}</td>
                <td>
                  <span v-if="m.opp.best" class="up">▲ {{m.opp.best.name}} <small>{{m.opp.best.matches}}场 {{pct(m.opp.best.winRate)}}</small></span>
                  <span v-if="m.opp.worst" class="down">▼ {{m.opp.worst.name}} <small>{{m.opp.worst.matches}}场 {{pct(m.opp.worst.winRate)}}</small></span>
                  <span v-if="!m.opp.best" class="muted">无人打过（0 场）</span>
                </td>
                <td><div class="bar"><i :style="{width:m.opp.comfort+'%',background:heat(m.opp.comfort)}"></i><b>{{fmt(m.opp.comfort,1)}}</b></div></td>
              </template>
              <td v-else colspan="6" class="muted">对手资料全部不可用（隐藏 {{m.opp.unavailable.hidden}} · 缺失 {{m.opp.unavailable.missing}} · 失败 {{m.opp.unavailable.error}} · 排队 {{m.opp.unavailable.pending}}）——不是 0</td>
              <td v-if="matrix.mineTotal"><div v-if="m.mine?.comfort!=null" class="bar mine"><i :style="{width:m.mine.comfort+'%'}"></i><b>{{fmt(m.mine.comfort,1)}}</b></div><span v-else class="muted">—</span></td>
              <td v-if="matrix.mineTotal" :class="['delta',m.delta>0?'pos':m.delta<0?'neg':'']">{{m.delta===null?'—':(m.delta>0?'+':'')+fmt(m.delta,1)}}</td>
            </tr>
          </tbody>
        </table>
      </div>

      <div v-if="oppPlayers.length" class="heatmap">
        <div class="kicker">对手 × 地图（场次 · 原始胜率；空白 = 0 场）</div>
        <div class="heatmap-wrap">
          <table>
            <thead><tr><th>对手</th><th v-for="m in poolMaps" :key="m.id">{{m.en}}</th></tr></thead>
            <tbody>
              <tr v-for="p in oppPlayers" :key="p.steamId">
                <td>{{p.name||p.steamId}}</td>
                <template v-if="p.status==='ready'">
                  <td v-for="m in poolMaps" :key="m.id" :style="{background:cell(m,p)?.n?heat(cell(m,p).comfort):'transparent'}">
                    <span v-if="cell(m,p)?.n">{{cell(m,p).n}} · {{pct(cell(m,p).rawWin)}}</span><span v-else class="muted">0</span>
                  </td>
                </template>
                <td v-else :colspan="poolMaps.length" class="muted">{{STATUS[p.status]||p.status}}：{{p.message||'等待查询'}}（排除在加权外）</td>
              </tr>
            </tbody>
          </table>
        </div>
      </div>

      <p class="formula">舒适度 = 50 + 15·(收缩胜率−50%)/10% + 15·(收缩Rating−1.00)/0.15 + 10·(2·n/(n+{{matrix.k}})−1)，限制在 0–100；收缩相当于先加 {{matrix.k}} 场“50% 胜率、Rating 1.00”的虚拟比赛。队伍舒适度 = 有数据成员的平均，0 场 ≈ 40 分。图池：{{pool.label||'CS2 现役 7 图'}}（{{pool.asOf||'—'}}）。{{pool.note}}</p>
    </div>
  </details>
</template>
