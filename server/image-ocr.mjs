// 截图识别：PaddleOCR v4（@gutenye/ocr-node，onnxruntime-node CPU，模型随 npm 包附带，离线可用）。
// 只在内存中处理，不落盘；不截屏、不读进程，只识别用户主动提供的图片。
import sharp from 'sharp';
import {createHash} from 'node:crypto';
import os from 'node:os';

let enginePromise=null;
export const MAX_BYTES=8*1024*1024;
export const MAX_SIDE=8000;
const PIXEL_LIMIT=MAX_SIDE*MAX_SIDE;
const FORMATS=new Set(['png','jpeg','webp','bmp','gif','tiff']);
const CACHE_VER=2;
const CACHE_TTL=600000;
const ocrCache=new Map();
export function clearOcrCache(){ocrCache.clear();}

/** opencv-js / Emscripten 会注册 unhandledRejection → abort()，把业务错误（如损坏图片）变成进程退出并在 stderr 倾倒数 MB 源码。 */
export function disarmEmscriptenProcessHooks(){
  for(const ev of ['unhandledRejection','uncaughtException']){
    for(const fn of process.listeners(ev)){
      let src='';try{src=Function.prototype.toString.call(fn);}catch{continue;}
      if(fn.name==='abort'||src.includes('ExitStatus')||src.includes('process["exit"]')||src.includes('process.exit')){
        process.removeListener(ev,fn);
      }
    }
  }
}

export async function getEngine(){
  if(!enginePromise){
    const threads=Math.max(1,Math.min(4,typeof os.availableParallelism==='function'?os.availableParallelism():os.cpus().length));
    enginePromise=import('@gutenye/ocr-node').then(async m=>{
      const engine=await m.default.create({
        onnxOptions:{executionProviders:['cpu'],intraOpNumThreads:threads,interOpNumThreads:1,graphOptimizationLevel:'all'},
      });
      disarmEmscriptenProcessHooks();
      return engine;
    }).catch(e=>{enginePromise=null;throw Object.assign(Error('OCR 引擎加载失败：'+String(e?.message||e).slice(0,160)),{statusCode:500});});
  }
  return enginePromise;
}

/** 已按 EXIF 方向校正后的宽高（metadata.width 在 rotate 之后仍可能是原始方向）。 */
export function orientedSize(m){
  return {width:m?.autoOrient?.width||m?.width||0,height:m?.autoOrient?.height||m?.height||0};
}

/** 校验图片（按实际内容而非扩展名），返回已校正方向的元数据。 */
export async function inspectImage(buf){
  if(!Buffer.isBuffer(buf)||!buf.length)throw Object.assign(Error('没有收到图片'),{statusCode:400});
  if(buf.length>MAX_BYTES)throw Object.assign(Error('图片超过 8MB'),{statusCode:413});
  let m;try{m=await sharp(buf,{limitInputPixels:PIXEL_LIMIT}).metadata();}
  catch(e){const msg=String(e?.message||e);throw Object.assign(Error(/pixel|limitInputPixels/i.test(msg)?'图片像素过多':'无法识别的图片格式'),{statusCode:415});}
  if(!FORMATS.has(m.format))throw Object.assign(Error(`不支持的图片格式：${m.format}`),{statusCode:415});
  const {width,height}=orientedSize(m);
  if(!width||!height||width>MAX_SIDE||height>MAX_SIDE)throw Object.assign(Error('图片尺寸异常'),{statusCode:415});
  if(width*height>PIXEL_LIMIT)throw Object.assign(Error('图片像素过多'),{statusCode:415});
  return {...m,width,height};
}

// UI 文案与噪声（完美客户端的队伍面板 / 选图页）
const NOISE=/^(的?队伍|我的队伍|对手|敌方|我方|队长|准备|已准备|确认|接受|禁用|选择|地图|投票|倒计时|服务器|天梯|匹配|取消|设置|好友|开始|进入游戏|VS|BAN|PICK|CT|T|PWA?|\d+[秒s]?|[\d:：.\s]+)$/i;
// PWA 默认头像水印常被识别成 PWA/PAA/PVA 等
const WATERMARK=/^(P[WVAMN]?A|PW|WA|PWA\w?)$/i;
const MAPS=/(远古遗迹|阿努比斯|死城之谜|炙热沙城|炼狱小镇|荒漠迷城|核子危机|Ancient|Anubis|Cache|Dust|Inferno|Mirage|Nuke|Overpass|Train|Vertigo)/i;
const core=s=>s.normalize('NFKC').replace(/[^\p{L}\p{N}]/gu,'');

/** OCR 常把装饰符号读成粘连的数字/字母（◢◤Avicii◥◣ → 4Avicli47 / Avicii4）。只对“纯拉丁字母主体 + 两端 ≤2 位数字”做修剪，保留原文供用户编辑。 */
export function cleanName(text){
  let t=text.normalize('NFKC').replace(/[\p{Cc}\p{Cf}]/gu,'').replace(/(?<=[\u3400-\u9fff])\s+(?=[\u3400-\u9fff])/g,'').trim();
  t=t.replace(/^[★☆✪⭐\s]+/u,'');
  const m=/^[^\p{L}\p{N}]*(\d{1,2})?([A-Za-z][A-Za-z.\-_]{2,})(\d{1,2})?[^\p{L}\p{N}]*$/u.exec(t);
  if(m&&(m[1]||m[3]))return {name:m[2],trimmed:true};
  return {name:t.replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu,'')||t,trimmed:false};
}

const toBoxes=(texts,scale,ox=0,oy=0)=>texts.map(t=>{const xs=t.box.map(p=>p[0]),ys=t.box.map(p=>p[1]);const x0=Math.min(...xs)/scale+ox,x1=Math.max(...xs)/scale+ox,y0=Math.min(...ys)/scale+oy,y1=Math.max(...ys)/scale+oy;return {text:t.text,conf:t.mean,x0,x1,y0,y1,cx:(x0+x1)/2,cy:(y0+y1)/2,w:x1-x0,h:y1-y0};});

// 注意：sharp 在 extract()/rotate() 之后，metadata().width 仍可能是原图尺寸（见测试）。
// 调用方必须传入已校正、已裁剪后的宽高，不能再读 metadata。
async function detect(engine,img,scale,size){
  const width=Math.max(1,Math.round(size.width*scale)),height=Math.max(1,Math.round(size.height*scale));
  const {data:g,info}=await img.clone().resize(width,height,{kernel:'lanczos3'}).grayscale().normalise().raw().toBuffer({resolveWithObject:true});
  const n=info.width*info.height,ch=info.channels||1,data=Buffer.alloc(n*4);
  for(let i=0;i<n;i++){const v=g[i*ch];data[i*4]=v;data[i*4+1]=v;data[i*4+2]=v;data[i*4+3]=255;}
  const r=await engine.detect({data,width:info.width,height:info.height});return r.texts||[];
}

/** 把文字框按 x 中心聚成列；一列里有 ≥3 个框才认为是“竖排的队伍列表”。 */
export function findColumns(boxes,width,height=0){
  const tol=Math.max(24,width*0.08);const cols=[];
  for(const b of [...boxes].sort((a,b)=>a.cx-b.cx)){const c=cols.find(c=>Math.abs(c.cx-b.cx)<=tol&&b.w<width*0.6);if(c){c.items.push(b);c.cx=c.items.reduce((s,x)=>s+x.cx,0)/c.items.length;}else if(b.w<width*0.6)cols.push({cx:b.cx,items:[b]});}
  return cols.filter(c=>c.items.length>=3).map(c=>{
    const x0=Math.min(...c.items.map(b=>b.x0)),x1=Math.max(...c.items.map(b=>b.x1));
    const pad=Math.max(12,(x1-x0)*0.25);
    const hasY=height>0&&c.items.every(b=>Number.isFinite(b.y0)&&Number.isFinite(b.y1));
    const rawY0=hasY?Math.min(...c.items.map(b=>b.y0)):0;
    const rawY1=hasY?Math.max(...c.items.map(b=>b.y1)):height;
    const yPad=hasY?Math.max(48,(rawY1-rawY0)*0.2):0;
    return {
      cx:c.cx,x0:Math.max(0,x0-pad),x1:Math.min(width,x1+pad),
      y0:hasY?Math.max(0,rawY0-yPad):0,y1:hasY?Math.min(height,rawY1+yPad):height,
      count:c.items.length,
    };
  });
}

export function extractNames(boxes,{width}={}){
  const out=[];const seen=new Set();
  for(const b of [...boxes].sort((a,b)=>(a.column??0)-(b.column??0)||a.cy-b.cy)){
    const raw=b.text.trim();const {name,trimmed}=cleanName(raw);const c=core(name);
    if(c.length<2||c.length>24||NOISE.test(name)||NOISE.test(c)||WATERMARK.test(c)||MAPS.test(name))continue;
    if(width&&b.x1<width*0.12)continue; // 左边缘的零碎文字
    const key=c.toLowerCase();if(seen.has(key))continue;seen.add(key);
    const conf=Number.isFinite(b.conf)?Math.round(b.conf*1000)/1000:0;
    const decorated=trimmed||/[^\p{L}\p{N}\s]/u.test(raw);
    out.push({name,raw,confidence:conf,low:conf<0.9||trimmed,trimmed,decorated,y:Math.round(b.cy),x:Math.round(b.cx),column:b.column??0});
    if(out.length>=10)break;
  }
  return out;
}

export function columnWarning(columnCount){
  if(columnCount>=2)return `识别到 ${columnCount} 列队伍，无法判断哪边是对手；请裁成只含一队的截图，或在上方选择“识别为”。`;
  return null;
}

function mergeRows(variants,column){
  const rows=[];
  for(const b of variants.flat()){const r=rows.find(r=>Math.abs(r.cy-b.cy)<Math.max(8,b.h*0.6));if(!r)rows.push({...b,column});else if((b.conf||0)>(r.conf||0))Object.assign(r,{...b,column});}
  return rows;
}

export function fingerprint(buf){return CACHE_VER+':'+buf.length+':'+createHash('sha256').update(buf).digest('hex');}
const yieldLoop=()=>new Promise(r=>setImmediate(r));

/**
 * 识别一张截图里的昵称。返回 {names, columns, warning, width, height, ms, cached}
 * 流程：窄图直接当一列；否则先用较小尺度找竖排列 → 每列裁剪后再 OCR（避免与左侧无关文字粘连）→ 2 倍不够时再 3 倍 → 清洗/去噪/排序。
 */
export async function recognizeNames(buf,{cache=true}={}){
  const t0=Date.now();
  const meta=await inspectImage(buf);
  const key=cache?fingerprint(buf):null;
  if(key){const hit=ocrCache.get(key);if(hit&&hit.expiry>Date.now())return {...hit.value,ms:Date.now()-t0,cached:true};}
  const engine=await getEngine();
  const img=sharp(buf,{limitInputPixels:PIXEL_LIMIT}).rotate().flatten({background:'#000'});
  const W=meta.width,H=meta.height;
  // 小图（如 210×557 面板）最多放到 3 倍；大图才缩小，最长边约 1800px，避免 4K 原分辨率跑 OCR。
  const layoutScale=Math.min(3,Math.max(0.5,1800/Math.max(W,H)));
  const pass1=toBoxes(await detect(engine,img,layoutScale,{width:W,height:H}),layoutScale);
  await yieldLoop();
  const columns=findColumns(pass1,W,H);
  let boxes=[];
  if(columns.length){
    for(const [ci,col] of columns.entries()){
      const left=Math.floor(col.x0),cw=Math.max(8,Math.ceil(col.x1-col.x0));
      // 仅对高分辨率大图（如 2K/4K 全屏）按列纵向裁剪，避免影响小面板截图的灰度归一化基线
      const cropVert=H>1200&&col.y1>col.y0;
      const top=cropVert?Math.floor(col.y0):0;
      const ch=cropVert?Math.max(8,Math.ceil(col.y1-top)):H;
      const cropW=Math.min(cw,Math.max(1,W-left));
      const cropH=Math.min(ch,Math.max(1,H-top));
      const crop=img.clone().extract({left,top,width:cropW,height:cropH});
      // 限制放大后最长边 ≤ 2400px，避免大图被 3x 放大到数千万像素拖垮 CPU/内存
      const maxScale=Math.max(1,2400/Math.max(cropW,cropH));
      const scales=[...new Set([Math.min(2,maxScale),Math.min(3,maxScale)].map(v=>Math.round(v*100)/100))];
      const variants=[];
      for(const s of scales){variants.push(toBoxes(await detect(engine,crop,s,{width:cropW,height:cropH}),s,left,top));await yieldLoop();}
      boxes.push(...mergeRows(variants,ci));
    }
  }else boxes=pass1;
  const names=extractNames(boxes,{width:W});
  const value={names,columns:columns.length,warning:columnWarning(columns.length),width:W,height:H,engine:'PaddleOCR v4 (@gutenye/ocr-node, onnxruntime CPU)'};
  if(key){ocrCache.set(key,{expiry:Date.now()+CACHE_TTL,value});while(ocrCache.size>16)ocrCache.delete(ocrCache.keys().next().value);}
  return {...value,ms:Date.now()-t0,cached:false};
}
