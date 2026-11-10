import fs from 'node:fs/promises';
import path from 'node:path';
import {StringDecoder} from 'node:string_decoder';
export function safeLogPath(file){
  if(typeof file!=='string'||!path.isAbsolute(file)||!/^.+\.log$/i.test(file)||/(cookie|token|session|credential|login|password|cache|leveldb|local storage)/i.test(file))throw Error('仅允许明确指定的普通 .log 文件，禁止会话、凭据和缓存路径');
  return path.resolve(file);
}
export class LogTail {
  constructor(onLine,onStatus){this.onLine=onLine;this.onStatus=onStatus;this.generation=0;}
  async start(file){
    this.stop(); const gen=this.generation;file=safeLogPath(file);
    const stat=await fs.lstat(file);if(!stat.isFile()||stat.isSymbolicLink())throw Error('只读取普通日志文件，不跟随符号链接');
    if(process.getuid&&stat.uid!==process.getuid())throw Error('只读取当前用户拥有的日志');
    this.file=file;this.offset=stat.size;this.inode=stat.ino;this.decoder=new StringDecoder('utf8');this.buffer='';
    this.onStatus('watching','已从文件尾监听新增日志；不会重放历史名单。');
    this.timer=setInterval(()=>this.tick(gen),1000);this.timer.unref();
  }
  stop(){clearInterval(this.timer);this.timer=null;this.generation++;this.file=null;}
  async tick(gen){
    if(this.busy||gen!==this.generation)return;this.busy=true;
    try{
      const st=await fs.lstat(this.file);if(!st.isFile()||st.isSymbolicLink())throw Error('日志已被替换成非普通文件');
      if(process.getuid&&st.uid!==process.getuid())throw Error('日志所有者已改变');
      if(st.ino!==this.inode||st.size<this.offset){this.offset=0;this.inode=st.ino;this.buffer='';this.decoder=new StringDecoder('utf8');this.onStatus('rotated','日志轮转/截断，已清理残片。');}
      const length=Math.min(65536,st.size-this.offset);if(length<=0)return;
      // Open without following symlinks where supported; lstat is rechecked each tick.
      const h=await fs.open(this.file,'r');
      try{const info=await h.stat();if(info.ino!==st.ino||!info.isFile())throw Error('日志在读取前已被替换');const b=Buffer.alloc(length);const {bytesRead}=await h.read(b,0,length,this.offset);if(gen!==this.generation)return;this.offset+=bytesRead;this.buffer+=this.decoder.write(b.subarray(0,bytesRead));}finally{await h.close();}
      const lines=this.buffer.split(/\r?\n/);this.buffer=lines.pop();
      if(this.buffer.length>65536)this.buffer='';
      for(const line of lines){if(line.length<=65536&&gen===this.generation)this.onLine(line);}
    }catch{if(gen===this.generation){this.onStatus('error','日志不可读或发生不安全替换；请重新选择。');this.stop();}}
    finally{this.busy=false;}
  }
}
export async function detectPaths(){
 const candidates=[];
 const add=async(file,kind,confidence)=>{try{const s=await fs.lstat(file);if(s.isFile()&&!s.isSymbolicLink())candidates.push({path:file,kind,confidence});}catch{}};
 if(process.platform==='win32'){
  const roots=[process.env['ProgramFiles(x86)'],process.env.ProgramFiles].filter(Boolean).map(p=>path.join(p,'Steam'));
  for(const root of [...roots]){
   try{const vdf=await fs.readFile(path.join(root,'steamapps','libraryfolders.vdf'),'utf8');for(const m of vdf.matchAll(/"path"\s*"([^"]+)"/g))roots.push(m[1].replace(/\\\\/g,'\\'));}catch{}
  }
  for(const root of new Set(roots))await add(path.join(root,'steamapps','common','Counter-Strike Global Offensive','game','csgo','console.log'),'CS2 console','已知路径；不保证含分队信息');
  // Metadata listing only. Never open client/session contents during discovery.
  if(process.env.APPDATA){for(const dir of ['Wmpvp','WMPVP'])for(const sub of ['logs','log']){
    const base=path.join(process.env.APPDATA,dir,sub);
    try{for(const d of (await fs.readdir(base,{withFileTypes:true})).slice(0,100))if(d.isFile()&&/\.log$/i.test(d.name)){const f=path.join(base,d.name);try{safeLogPath(f);await add(f,'Wmpvp 候选','目录猜测，未验证格式；需人工确认');}catch{}}}catch{}
  }}
 }
 return [...new Map(candidates.map(c=>[c.path,c])).values()];
}
