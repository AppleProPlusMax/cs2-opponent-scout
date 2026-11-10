#!/usr/bin/env node
// 安装后按当前平台/架构裁剪 onnxruntime-node 的多余二进制，并去掉仅 GPU 用的 CUDA/TensorRT。
// 在 Windows 上会保留 win32/<当前 arch>（含 DirectML.dll），不会预删其它平台；每台机器各自 npm ci 后执行。
import fs from 'node:fs';
import path from 'node:path';
import {createRequire} from 'node:module';
import {pathToFileURL} from 'node:url';

const GPU_RE=/providers_(cuda|tensorrt|openvino|cann|coreml|dnnl|tvm|migraphx)/i;

export function dirSize(p){
  try{
    const st=fs.lstatSync(p);
    if(st.isSymbolicLink()||st.isFile())return st.size;
    if(!st.isDirectory())return 0;
    let n=0;for(const e of fs.readdirSync(p))n+=dirSize(path.join(p,e));return n;
  }catch{return 0;}
}

function rm(p){fs.rmSync(p,{recursive:true,force:true});}

const rel=(root,p)=>path.relative(root,p).replace(/\\/g,'/');

/**
 * 删除 root/bin 下不属于 platform/arch 的目录，以及已保留目录里的 GPU provider 库。
 * DirectML.dll / dxcompiler.dll / onnxruntime.dll 会保留（Windows CPU 与可选 DirectML 都可能用到）。
 */
export function pruneOnnxRuntime(root,{platform=process.platform,arch=process.arch}={}){
  const bin=path.join(root,'bin');
  if(!fs.existsSync(bin))return {removed:[],bytes:0,kept:[]};
  const removed=[],kept=[];let bytes=0;
  for(const napi of fs.readdirSync(bin)){
    const napiDir=path.join(bin,napi);
    if(!fs.statSync(napiDir).isDirectory())continue;
    for(const plat of fs.readdirSync(napiDir)){
      const platDir=path.join(napiDir,plat);
      if(!fs.statSync(platDir).isDirectory())continue;
      if(plat!==platform){bytes+=dirSize(platDir);rm(platDir);removed.push(rel(root,platDir));continue;}
      for(const name of fs.readdirSync(platDir)){
        const p=path.join(platDir,name);const st=fs.lstatSync(p);
        if(st.isDirectory()){
          if(name!==arch){bytes+=dirSize(p);rm(p);removed.push(rel(root,p));continue;}
          for(const f of fs.readdirSync(p)){
            if(GPU_RE.test(f)){const fp=path.join(p,f);bytes+=dirSize(fp);rm(fp);removed.push(rel(root,fp));}
          }
          kept.push(rel(root,p));
        }else if(GPU_RE.test(name)){bytes+=dirSize(p);rm(p);removed.push(rel(root,p));}
      }
    }
  }
  return {removed,bytes,kept};
}

export function resolveOnnxRoot(from=import.meta.url){
  try{return path.dirname(createRequire(from).resolve('onnxruntime-node/package.json'));}catch{return null;}
}

export function isCliEntry(metaUrl,argv1){
  if(!argv1)return false;
  try{
    const a=pathToFileURL(path.resolve(argv1)).href;
    return process.platform==='win32'?a.toLowerCase()===String(metaUrl).toLowerCase():a===metaUrl;
  }catch{return false;}
}

function main(){
  const root=resolveOnnxRoot();
  if(!root){console.log('prune-native: 未安装 onnxruntime-node，跳过。');return;}
  const r=pruneOnnxRuntime(root);
  const mb=(r.bytes/1048576).toFixed(1);
  console.log(`prune-native: 保留 ${process.platform}-${process.arch}，删除 ${r.removed.length} 项（约 ${mb} MB）`);
  for(const k of r.kept)console.log('  keep',k);
}

if(isCliEntry(import.meta.url,process.argv[1])){
  try{main();}catch(e){console.warn('prune-native: 裁剪失败（安装仍可用）：',e.message);process.exit(0);}
}
