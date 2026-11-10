import fs from 'node:fs/promises';
import {createServer} from 'vite';
import vue from '@vitejs/plugin-vue';
import {createSSRApp} from 'vue';
import {renderToString} from 'vue/server-renderer';
import {demoIds,makeRoster,fixtureStats} from '../fixtures/demo.mjs';
const vite=await createServer({configFile:false,plugins:[vue()],optimizeDeps:{noDiscovery:true,include:[],entries:[]},server:{middlewareMode:true,watch:null},appType:'custom'});
try{
 const {default:App}=await vite.ssrLoadModule('/src/App.vue');
 const css=await fs.readFile('src/style.css','utf8');
 const initialState={cards:demoIds.slice(5).map(fixtureStats),localId:demoIds[0],demo:true,status:'ready',mode:'auto',online:false,message:'离线合成演示：五人卡片、稳定队伍与隐私状态。并非真实自动识别验收。',log:{status:'idle',lines:0,idsOnly:0},game:{map:'de_mirage',phase:'live'},matchId:makeRoster().matchId};
 for(const [file,initialTab] of [['dashboard-fixture.html','dashboard'],['setup-fixture.html','setup']]){
  const html=await renderToString(createSSRApp(App,{initialState,initialTab}));
  await fs.writeFile('proof/'+file,`<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>FIVE / 静态界面证明 · 合成数据</title><style>${css}</style></head><body><div style="padding:8px 44px;background:#293120;color:#c0d9a5;font:11px system-ui">静态SSR界面快照 / 合成数据 / 控件不可交互 / 不是实机自动识别证明</div>${html}</body></html>`);
  console.log(`Saved proof/${file}; cards=${(html.match(/<article /g)||[]).length}`);
 }
}finally{await vite.close();}
