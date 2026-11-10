import {gzip} from 'node:zlib';
import {promisify} from 'node:util';
const gzipAsync=promisify(gzip);
const MIN=512;
/** 对 JSON/文本响应做 gzip；跳过 SSE、图片和流。fetch 会自动解压，不影响现有测试。 */
export async function maybeGzip(req,reply,payload){
  try{
    if(payload==null||reply.sent||reply.raw?.headersSent)return payload;
    const type=String(reply.getHeader('content-type')||'');
    if(/event-stream|octet-stream|image\/|audio\/|video\/|font\//.test(type))return payload;
    if(typeof payload!=='string'&&!Buffer.isBuffer(payload))return payload;
    const accept=String(req.headers['accept-encoding']||'');
    if(!/\bgzip\b/.test(accept))return payload;
    const buf=Buffer.isBuffer(payload)?payload:Buffer.from(payload);
    if(buf.length<MIN)return payload;
    const out=await gzipAsync(buf);
    reply.header('Content-Encoding','gzip');
    reply.header('Vary','Accept-Encoding');
    reply.header('Content-Length',String(out.length));
    return out;
  }catch{return payload;}
}
