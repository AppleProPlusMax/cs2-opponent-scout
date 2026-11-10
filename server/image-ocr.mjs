// 截图识别：PaddleOCR v4（@gutenye/ocr-node，onnxruntime-node CPU，模型随 npm 包附带，离线可用）。
// 只在内存中处理，不落盘；不截屏、不读进程，只识别用户主动提供的图片。
import sharp from 'sharp';
let enginePromise=null;
export async function getEngine(){
  if(!enginePromise)enginePromise=import('@gutenye/ocr-node').then(m=>m.default.create()).catch(e=>{enginePromise=null;throw Object.assign(Error('OCR 引擎加载失败：'+String(e?.message||e).slice(0,160)),{statusCode:500});});
  return enginePromise;
}
export const MAX_BYTES=8*1024*1024;
const FORMATS=new Set(['png','jpeg','webp','bmp','gif','tiff']);
/** 校验图片（按实际内容而非扩展名），返回元数据。 */
export async function inspectImage(buf){
  if(!Buffer.isBuffer(buf)||!buf.length)throw Object.assign(Error('没有收到图片'),{statusCode:400});
  if(buf.length>MAX_BYTES)throw Object.assign(Error('图片超过 8MB'),{statusCode:413});
  let m;try{m=await sharp(buf,{limitInputPixels:40e6}).metadata();}catch{throw Object.assign(Error('无法识别的图片格式'),{statusCode:415});}
  if(!FORMATS.has(m.format))throw Object.assign(Error(`不支持的图片格式：${m.format}`),{statusCode:415});
  if(!m.width||!m.height||m.width>8000||m.height>8000)throw Object.assign(Error('图片尺寸异常'),{statusCode:415});
  return m;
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
async function detect(engine,img,scale){
  const m=await img.clone().metadata();
  // 引擎的非路径输入需要 RGBA 原始像素 {data,width,height}；全程在内存中。
  const {data:g,info}=await img.clone().resize(Math.round(m.width*scale),Math.round(m.height*scale),{kernel:'lanczos3'}).grayscale().normalise().raw().toBuffer({resolveWithObject:true});
  const n=info.width*info.height,ch=info.channels,data=Buffer.alloc(n*4);
  for(let i=0;i<n;i++){const v=g[i*ch];data[i*4]=v;data[i*4+1]=v;data[i*4+2]=v;data[i*4+3]=255;}
  const r=await engine.detect({data,width:info.width,height:info.height});return r.texts||[];
}
/** 把文字框按 x 中心聚成列；一列里有 ≥3 个框才认为是“竖排的队伍列表”。 */
export function findColumns(boxes,width){
  const tol=Math.max(24,width*0.08);const cols=[];
  for(const b of [...boxes].sort((a,b)=>a.cx-b.cx)){const c=cols.find(c=>Math.abs(c.cx-b.cx)<=tol&&b.w<width*0.6);if(c){c.items.push(b);c.cx=c.items.reduce((s,x)=>s+x.cx,0)/c.items.length;}else if(b.w<width*0.6)cols.push({cx:b.cx,items:[b]});}
  return cols.filter(c=>c.items.length>=3).map(c=>{const x0=Math.min(...c.items.map(b=>b.x0)),x1=Math.max(...c.items.map(b=>b.x1));const pad=Math.max(12,(x1-x0)*0.25);return {cx:c.cx,x0:Math.max(0,x0-pad),x1:Math.min(width,x1+pad),count:c.items.length};});
}
export function extractNames(boxes,{width}={}){
  const out=[];const seen=new Set();
  for(const b of [...boxes].sort((a,b)=>a.cy-b.cy)){
    const raw=b.text.trim();const {name,trimmed}=cleanName(raw);const c=core(name);
    if(c.length<2||c.length>24||NOISE.test(name)||NOISE.test(c)||WATERMARK.test(c)||MAPS.test(name))continue;
    if(width&&b.x1<width*0.12)continue; // 左边缘的零碎文字
    const key=c.toLowerCase();if(seen.has(key))continue;seen.add(key);
    const conf=Math.round(b.conf*1000)/1000;
    const decorated=trimmed||/[^\p{L}\p{N}\s]/u.test(raw);
    out.push({name,raw,confidence:conf,low:conf<0.9||trimmed,trimmed,decorated,y:Math.round(b.cy),x:Math.round(b.cx),column:b.column??0});
    if(out.length>=10)break;
  }
  return out;
}
/**
 * 识别一张截图里的昵称。返回 {names:[{name,raw,confidence,low,...}], columns, width, height, ms}
 * 流程：整图 OCR → 找竖排列 → 每列单独裁剪再 OCR（避免与左侧无关文字粘连）→ 两种放大倍数取置信度高者 → 清洗/去噪/排序。
 */
export async function recognizeNames(buf){
  const t0=Date.now();const meta=await inspectImage(buf);const engine=await getEngine();
  const img=sharp(buf,{limitInputPixels:40e6}).rotate().flatten({background:'#000'});
  const W=meta.width,H=meta.height;
  const baseScale=Math.max(1,Math.min(3,900/Math.max(W,H)*2));
  const pass1=toBoxes(await detect(engine,img,baseScale),baseScale);
  const columns=findColumns(pass1,W);
  let boxes=[];
  if(columns.length){
    for(const [ci,col] of columns.entries()){
      const left=Math.floor(col.x0),cw=Math.max(8,Math.ceil(col.x1-col.x0));
      const crop=img.clone().extract({left,top:0,width:Math.min(cw,W-left),height:H});
      const variants=[];
      for(const s of [2,3]){variants.push(toBoxes(await detect(engine,sharp(await crop.png().toBuffer()),s),s,left,0));}
      // 同一行（y 接近）取置信度最高的版本
      const rows=[];
      for(const b of variants.flat()){const r=rows.find(r=>Math.abs(r.cy-b.cy)<Math.max(8,b.h*0.6));if(!r)rows.push({...b,column:ci});else if(b.conf>r.conf)Object.assign(r,{...b,column:ci});}
      boxes.push(...rows);
    }
  } else boxes=pass1;
  const names=extractNames(boxes,{width:W});
  return {names,columns:columns.length,width:W,height:H,ms:Date.now()-t0,engine:'PaddleOCR v4 (@gutenye/ocr-node, onnxruntime CPU)'};
}
