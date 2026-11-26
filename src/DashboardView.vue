<script setup>
import {computed,ref} from 'vue';
const props=defineProps({state:Object,request:Function,action:Function,busy:Boolean});
const emit=defineEmits(['navigate','notice']);
const labels={waiting:'等待比赛',reading:'正在读取名单',fetching:'正在查询历史数据',ready:'资料已就绪',error:'部分数据不可用'};
const cards=computed(()=>Array.from({length:5},(_,i)=>props.state.cards[i]||{status:'empty',name:`等待对手 ${String(i+1).padStart(2,'0')}`}));
const ready=computed(()=>(props.state.cards||[]).filter(c=>c.status==='ready').length);
const fmt=(v,d=2)=>typeof v==='number'?v.toFixed(d):'—';
const pct=v=>typeof v==='number'?`${Math.round(v*100)}%`:'—';
const time=v=>v?new Date(v).toLocaleTimeString('zh-CN',{timeZone:'Asia/Singapore',hour12:false}):'—';
const chart=c=>(c.trend||[]).map((v,i,a)=>typeof v==='number'?`${10+i*(220/Math.max(1,a.length-1))},${72-Math.min(2,Math.max(0,v))*30}`:null).filter(Boolean).join(' ');
const statusText=c=>({ready:'历史资料',fetching:'排队查询',pending:'等待允许',hidden:'资料未公开',missing:'数据不足',error:'来源不可用',empty:'等待识别'})[c.status]||'等待';
const manual=ref('');
const paste=()=>props.action(async()=>{await props.request('/api/manual',{allow:true,text:manual.value});emit('notice','已开启本次查询并提交五人名单。');});
</script>
<template>
<main>
      <section class="hero"><div><div class="eyebrow"><span></span> PERSONAL INTELLIGENCE / CS2</div><h1>先了解对手，<em>再进入状态。</em></h1><p>五个人，一眼掌握。仅历史表现，不触碰对局边界。</p></div><div class="session-state"><span class="status-orbit" :class="state.status"></span><div><small>SESSION STATUS</small><b>{{labels[state.status]||'等待比赛'}}</b><span>{{state.mode==='manual'?'手动备用名单':state.demo?'离线演示名单':'自动名单 / 等待真实日志适配'}}</span></div></div></section>
      <section class="match-bar"><div class="map-symbol">⌖</div><div><small>CURRENT SESSION</small><strong>{{state.game.map|| (state.demo?'荒漠迷城 / MIRAGE':'等待进入比赛')}}</strong></div><div class="match-meta"><span><i></i> {{state.demo?'本地合成测试':state.game.connectedAt?'GSI 已连接':'GSI 等待推送'}}</span><span>本机身份 {{state.localId?`…${state.localId.slice(-6)}`:'自动读取中'}}</span></div><div class="match-count"><b>{{String(state.cards.length).padStart(2,'0')}}</b><span>/ 05 已识别</span><small>{{ready}} 份历史资料可用</small></div></section>
      <div class="section-title"><h2>对手档案 <span>OPPONENT PROFILES</span></h2><div><span class="mini-line"></span> 按名单排序 · 不作作弊判定</div></div>
      <section class="cards-grid" aria-label="五名对手历史数据">
        <article v-for="(c,i) in cards" :key="c.steamId||i" class="player-card" :class="[c.status,`card-${i}`]" :aria-label="`对手 ${i+1} ${c.name||''}`">
          <div class="card-top"><span class="player-index">PLAYER / {{String(i+1).padStart(2,'0')}}</span><span class="card-state"><i></i>{{statusText(c)}}</span></div>
          <div class="identity"><div class="avatar" :class="`avatar-${i}`"><img v-if="c.avatar" :src="c.avatar" alt="" referrerpolicy="no-referrer" @error="c.avatar=null"><span v-else>{{c.status==='empty'?'?':(c.name||'P').slice(0,1)}}</span><i></i></div><h3>{{c.name||'正在识别…'}}</h3><a v-if="c.steamId" :href="`https://steamcommunity.com/profiles/${c.steamId}`" target="_blank" rel="noopener noreferrer" class="steam-id">{{c.steamId}} ↗</a><span v-else class="steam-id">SteamID64 / 等待名单</span></div>
          <div class="rank-row"><span>平台段位分</span><b>{{c.score??'未核验'}}<small v-if="c.score==null">—</small></b></div>
          <template v-if="c.status==='ready'">
            <div class="metrics"><div><span>K / D</span><b :class="{positive:c.kd>=1.1}">{{fmt(c.kd)}}</b></div><div><span>ADR</span><b>{{fmt(c.adr,1)}}</b></div><div><span>胜率</span><b>{{pct(c.winRate)}}</b></div><div><span>爆头率</span><b>{{pct(c.hs)}}</b></div></div>
            <div class="trend-block"><div><span>近期 PW RATING</span><b>{{fmt(c.pwRating)}}<small> / {{c.matches??'—'}} 场</small></b></div><svg viewBox="0 0 240 90" role="img" :aria-label="`近期 PW Rating 趋势，${c.trend?.length||0} 个点，旧到新`"><defs><linearGradient :id="`fill-${i}`" x1="0" y1="0" x2="0" y2="1"><stop stop-color="var(--accent)" stop-opacity=".18"/><stop offset="1" stop-color="var(--accent)" stop-opacity="0"/></linearGradient></defs><path d="M0 24H240 M0 52H240 M0 80H240" stroke="#263039" stroke-dasharray="3 5" fill="none"/><polygon v-if="c.trend?.length" :points="`10,90 ${chart(c)} 230,90`" :fill="`url(#fill-${i})`"/><polyline :points="chart(c)" fill="none" stroke="var(--accent)" stroke-width="2.4" stroke-linejoin="round" stroke-linecap="round"/></svg><div class="trend-axis"><span>较早</span><span>最近 {{c.trend?.length||0}} 场 →</span></div></div>
            <div class="map-list"><div class="small-label">常用地图 <span>WIN RATE</span></div><div v-for="(m,j) in c.maps" :key="j" class="map-row"><span class="map-tile">{{(m.name||'?').slice(0,1)}}</span><span>{{m.name}}<small>{{m.matches??'—'}} 场</small></span><b>{{pct(m.winRate)}}</b></div><p v-if="!c.maps?.length" class="muted">暂无地图数据</p></div>
          </template>
          <div v-else class="unavailable"><div class="unavailable-icon">{{c.status==='hidden'?'⌑':c.status==='error'?'!':c.status==='fetching'?'◌':'＋'}}</div><b>{{statusText(c)}}</b><p>{{c.message||(c.status==='empty'?'进入比赛后等待可信分队名单。无法确认敌我时不展示猜测结果。':c.status==='fetching'?'单并发查询中，稍等片刻。':'允许查询后逐张补齐历史数据。')}}</p><span>缺失信息 ≠ 0</span></div>
          <footer class="card-source"><span>{{state.demo?'本地合成演示数据':'完美电竞内部统计 · 非开放 API'}}</span><small>{{c.fetchedAt?`${time(c.fetchedAt)} SGT · ${c.cached?'缓存':'本次获取'}`:'尚未获取'}}<span v-if="c.status==='ready'"> · 默认统计范围未定义</span></small></footer>
        </article>
      </section>
      <section class="bottom-panels"><div class="pipeline"><div class="panel-kicker">OBSERVATION PIPELINE</div><h3>看见信息，不越过边界。</h3><div class="pipeline-steps"><span :class="{done:state.log.status==='watching'}"><i>01</i>本地日志</span><b>→</b><span :class="{done:!!state.localId}"><i>02</i>身份与分队</span><b>→</b><span :class="{done:ready>0}"><i>03</i>历史资料</span></div><p>{{state.message}}</p><button class="text-button" @click="emit('navigate','setup')">配置本机连接 ↗</button></div><form class="paste-panel" @submit.prevent="action(paste)"><div class="panel-kicker">MANUAL FALLBACK / 备用入口</div><label for="paste">暂未发现日志？先粘贴五个 SteamID。</label><textarea id="paste" v-model="manual" placeholder="7656119… 或 https://steamcommunity.com/profiles/…&#10;支持空格、逗号、换行分隔；仅数字主页链接" rows="2" :disabled="state.demo"></textarea><div><small>手动名单不算自动识别成功</small><button class="primary-button"  :disabled="busy||state.demo" type="submit">查询五人 <span>↗</span></button></div></form></section>
    </main>
</template>
