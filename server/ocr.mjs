import {execFile} from 'node:child_process';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
// 可选 Windows OCR：只截取用户自己的完美客户端窗口，交给 Windows.Media.Ocr 识别，返回候选文本行。
// TODO(未在真实 Windows + 完美客户端上测试)：窗口标题、选图界面布局、昵称区域裁剪都需要用户实机校准。
const script=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..','ocr','pw-ocr.ps1');
const UI_WORDS=/^(准备|确认|接受|拒绝|禁用|选择|地图|投票|倒计时|服务器|天梯|匹配|取消|完美|设置|好友|商城|开始|进入游戏|对局|队伍|CT|T|VS|BAN|PICK|\d+[秒s]?|[\d:：]+)$/i;
const MAP_WORDS=/(远古遗迹|阿努比斯|死城之谜|炙热沙城|炼狱小镇|荒漠迷城|核子危机|Ancient|Anubis|Cache|Dust|Inferno|Mirage|Nuke|Overpass|Train|Vertigo)/i;
/** Windows 中文 OCR 常在汉字之间插空格；去掉 CJK 间空格，过滤 UI 文案，只保留可能是昵称的短行。 */
export function extractNameCandidates(lines){
  const out=[];const seen=new Set();
  for(const raw of Array.isArray(lines)?lines.slice(0,200):[]){
    const text=String(typeof raw==='string'?raw:raw?.text??'').normalize('NFKC').replace(/^[★☆✪⭐\s]+/u,'').replace(/(?<=[\u3400-\u9fff])\s+(?=[\u3400-\u9fff])/g,'').replace(/[\u0000-\u001f]/g,'').trim();
    if(text.length<2||text.length>24||UI_WORDS.test(text)||MAP_WORDS.test(text)||seen.has(text))continue;
    seen.add(text);out.push({text,x:typeof raw?.x==='number'?raw.x:null,y:typeof raw?.y==='number'?raw.y:null});
  }
  // 完美队伍面板是“头像 + 昵称”的竖排列表：按 x 分列（每 160px 一列），列内按 y 从上到下。
  out.sort((a,b)=>(a.x===null||b.x===null)?0:(Math.floor(a.x/160)-Math.floor(b.x/160))||(a.y-b.y));
  return out.slice(0,20);
}
export function runWindowsOcr({titlePattern='完美'}={}){
  if(process.platform!=='win32')return Promise.reject(Object.assign(Error('OCR 仅支持 Windows（Windows.Media.Ocr）；当前助手不在 Windows 上运行。'),{statusCode:501}));
  if(!/^[\p{L}\p{N} _.\-]{1,40}$/u.test(titlePattern))return Promise.reject(Error('窗口标题关键字无效'));
  return new Promise((resolve,reject)=>{
    execFile('powershell.exe',['-NoProfile','-NonInteractive','-ExecutionPolicy','Bypass','-File',script,'-TitlePattern',titlePattern],{timeout:20000,windowsHide:true,maxBuffer:1<<20,encoding:'utf8'},(err,stdout)=>{
      if(err)return reject(Error('OCR 脚本失败：'+String(err.message).slice(0,160)));
      try{const r=JSON.parse(stdout.trim().split(/\r?\n/).pop());if(r.error)return reject(Error(String(r.error).slice(0,200)));resolve({width:r.width,height:r.height,lines:r.lines,candidates:extractNameCandidates(r.lines)});}
      catch{reject(Error('OCR 输出无法解析'));}
    });
  });
}
