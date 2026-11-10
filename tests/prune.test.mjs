import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {pruneOnnxRuntime,dirSize,isCliEntry} from '../scripts/prune-native.mjs';
import {fileURLToPath} from 'node:url';

function touch(p,bytes=16){fs.mkdirSync(path.dirname(p),{recursive:true});fs.writeFileSync(p,Buffer.alloc(bytes));}

test('pruneOnnxRuntime keeps only the current platform/arch and drops CUDA, not DirectML',()=>{
 const root=fs.mkdtempSync(path.join(os.tmpdir(),'ort-prune-'));
 const base=path.join(root,'bin','napi-v6');
 touch(path.join(base,'linux','x64','libonnxruntime.so.1'),100);
 touch(path.join(base,'linux','x64','libonnxruntime_providers_cuda.so'),1000);
 touch(path.join(base,'linux','x64','onnxruntime_binding.node'),20);
 touch(path.join(base,'linux','arm64','libonnxruntime.so.1'),50);
 touch(path.join(base,'win32','x64','onnxruntime.dll'),80);
 touch(path.join(base,'win32','x64','DirectML.dll'),70);
 touch(path.join(base,'win32','arm64','onnxruntime.dll'),60);
 touch(path.join(base,'darwin','arm64','libonnxruntime.1.dylib'),40);
 const r=pruneOnnxRuntime(root,{platform:'win32',arch:'x64'});
 assert.ok(fs.existsSync(path.join(base,'win32','x64','onnxruntime.dll')));
 assert.ok(fs.existsSync(path.join(base,'win32','x64','DirectML.dll')),'Windows DirectML 必须保留');
 assert.equal(fs.existsSync(path.join(base,'win32','arm64')),false);
 assert.equal(fs.existsSync(path.join(base,'linux')),false);
 assert.equal(fs.existsSync(path.join(base,'darwin')),false);
 assert.deepEqual(r.kept,['bin/napi-v6/win32/x64']);
 assert.ok(r.bytes>0);
 const linux=fs.mkdtempSync(path.join(os.tmpdir(),'ort-prune-'));
 const lb=path.join(linux,'bin','napi-v6');
 touch(path.join(lb,'linux','x64','libonnxruntime.so.1'),100);
 touch(path.join(lb,'linux','x64','libonnxruntime_providers_cuda.so'),1000);
 touch(path.join(lb,'linux','x64','libonnxruntime_providers_tensorrt.so'),30);
 touch(path.join(lb,'win32','x64','onnxruntime.dll'),80);
 const r2=pruneOnnxRuntime(linux,{platform:'linux',arch:'x64'});
 assert.ok(fs.existsSync(path.join(lb,'linux','x64','libonnxruntime.so.1')));
 assert.equal(fs.existsSync(path.join(lb,'linux','x64','libonnxruntime_providers_cuda.so')),false);
 assert.equal(fs.existsSync(path.join(lb,'linux','x64','libonnxruntime_providers_tensorrt.so')),false);
 assert.equal(fs.existsSync(path.join(lb,'win32')),false);
 assert.ok(dirSize(path.join(lb,'linux','x64'))>=100);
 fs.rmSync(root,{recursive:true,force:true});fs.rmSync(linux,{recursive:true,force:true});
});

test('isCliEntry in prune script matches resolved argv path',()=>{
 const self=import.meta.url;
 assert.equal(isCliEntry(self,fileURLToPath(self)),true);
 assert.equal(isCliEntry(self,''),false);
});
