/** 输入框内粘贴文字时不要抢走剪贴板里的截图。 */
export function isTypingTarget(el){
  if(!el||typeof el!=='object')return false;
  const tag=String(el.tagName||'').toLowerCase();
  if(tag==='input'||tag==='textarea'||tag==='select')return true;
  if(el.isContentEditable)return true;
  return typeof el.closest==='function'&&!!el.closest('input,textarea,select,[contenteditable="true"]');
}
export function formatHttpError(e){
  const msg=String(e?.message||'本机助手请求失败');
  const n=Number(e?.retryAfter)||0;
  if(e?.status===429||n)return n?`${msg}（请 ${n} 秒后再试）`:msg;
  if(/冷却|暂停\s*30|上游访问受限/.test(msg))return msg+' 期间不会自动重试。';
  return msg;
}
export function isImageFile(file){
  if(!file)return false;
  if(/^image\/(png|jpeg|webp|bmp|gif)$/.test(file.type||''))return true;
  return /\.(png|jpe?g|webp|bmp|gif)$/i.test(file.name||'');
}
