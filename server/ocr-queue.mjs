/** OCR 单飞队列：同一内容去重，不同图片排队（最多 2 个等待），避免直接 429 打断后一张。 */
export function createOcrQueue({run,fingerprint,maxPending=2}={}){
  const inflight=new Map();
  let tail=Promise.resolve();
  let pending=0,running=0;
  return {
    get running(){return running;},
    get pending(){return pending;},
    enqueue(buf){
      const key=fingerprint(buf);
      const hit=inflight.get(key);if(hit)return hit;
      if(pending>=maxPending)throw Object.assign(Error('识别排队已满，请稍后再试'),{statusCode:429});
      pending++;
      const job=tail.then(async()=>{
        running++;
        try{return await run(buf);}finally{running--;}
      });
      inflight.set(key,job);
      tail=job.catch(()=>{});
      job.finally(()=>{inflight.delete(key);pending=Math.max(0,pending-1);}).catch(()=>{});
      return job;
    },
  };
}
