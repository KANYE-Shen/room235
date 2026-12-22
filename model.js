"use strict";
// Only the three public model files travel over the network. The image stays in memory.
const titles = {seg:"语义分割", det:"目标检测", dep:"单目深度"};
const sessions = new Map();
let engine;
async function loadNet(task,progress) {
  if (!engine) {
    engine = (async()=>{
      if (!window.ort) {
        await new Promise((resolve,reject)=>{
          const script=document.createElement("script");
          script.onload=resolve;script.onerror=()=>reject(new Error("推理引擎加载失败"));
          script.src="ort/ort.wasm.min.js";document.head.append(script);
        });
      }
      ort.env.wasm.numThreads=1;
      ort.env.wasm.proxy=false;
      if (window.packed) {
        const mjs=URL.createObjectURL(new Blob([packed("mjs")],{type:"text/javascript"}));
        ort.env.wasm.wasmPaths={mjs};
        ort.env.wasm.wasmBinary=packed("wasm");
      } else ort.env.wasm.wasmPaths = {
        mjs:new URL("ort/ort-wasm-simd-threaded.js",document.baseURI).href,
        wasm:new URL("ort/ort-wasm-simd-threaded.wasm",document.baseURI).href
      };
    })().catch(err=>{engine=null;throw err});
  }
  await engine;
  if (!sessions.has(task)) {
    sessions.set(task,(async()=>{
      let bytes;
      if(window.packed) bytes=packed(task);
      else {
        const res=await fetch("models/"+task+".onnx");
        if(!res.ok)throw Error("模型下载失败（HTTP "+res.status+"）");
        const size=Number(res.headers.get("Content-Length"));
        if(!size || !res.body) bytes=new Uint8Array(await res.arrayBuffer());
        else {
          const chunks=[],reader=res.body.getReader();
          let loaded=0;
          while(true){
            const {value,done}=await reader.read();
            if(done)break;
            chunks.push(value);loaded+=value.byteLength;
            progress("加载"+titles[task]+"模型 · "+(loaded/1e6).toFixed(1)+" MB");
          }
          bytes=new Uint8Array(loaded);
          let start=0;
          for(const chunk of chunks){bytes.set(chunk,start);start+=chunk.length}
        }
      }
      progress("初始化"+titles[task]+"模型");
      return ort.InferenceSession.create(bytes,{executionProviders:["wasm"]});
    })().catch(err=>{sessions.delete(task);throw err}));
  }
  return sessions.get(task);
}
const tensorSize=320*240;
const clamp=(v,a=0,b=1)=>Math.min(b,Math.max(a,v));
function prepare(img) {
  const factor=Math.min(320/img.naturalWidth,240/img.naturalHeight);
  const w=Math.round(img.naturalWidth*factor), h=Math.round(img.naturalHeight*factor);
  if(Math.min(w,h)<16)throw Error("画面过窄，请先裁剪图片。");
  const l=Math.floor((320-w)/2), t=Math.floor((240-h)/2);
  const pad=document.createElement("canvas");
  pad.width=320;pad.height=240;
  const ctx=pad.getContext("2d");
  ctx.fillStyle="#7f7f7f";ctx.fillRect(0,0,320,240);
  ctx.imageSmoothingQuality="high";ctx.drawImage(img,l,t,w,h);
  const rgb=ctx.getImageData(0,0,320,240).data, data=new Float32Array(3*tensorSize);
  for(let i=0;i<tensorSize;i++)for(let c=0;c<3;c++)data[i+c*tensorSize]=rgb[4*i+c]/255;
  return {pad,data,l,t,w,h};
}
function crop(data,fit) {
  const {l,t,w,h}=fit, result=new data.constructor(w*h);
  for(let i=0;i<h;i++){
    const start=(t+i)*320+l;
    result.set(data.subarray(start,start+w),i*w);
  }
  return result;
}
function labels(logits,fit) {
  const map=new Uint8Array(tensorSize);
  for(let i=0;i<tensorSize;i++){
    let best=0;
    for(let j=1;j<13;j++)if(logits[i+j*tensorSize]>logits[i+best*tensorSize])best=j;
    map[i]=best;
  }
  return crop(map,fit);
}
// Row-major order and shapes are from the notebook's DefaultBoxGenerator.
function anchor(level,cell,shape) {
  const {n,wh,offset}=SPEC.layout[level], [w,h]=wh[shape];
  return {x:(cell%n+.5)/n,y:(Math.floor(cell/n)+.5)/n,w,h,id:offset+cell*6+shape,level,cell,shape};
}
function decode(a,d) {
  const j=a.id*4;
  const x=a.x+d[j]*a.w/10, y=a.y+d[j+1]*a.h/10;
  const w=a.w*Math.exp(Math.min(4.14,d[j+2]/5))/2;
  const h=a.h*Math.exp(Math.min(4.14,d[j+3]/5))/2;
  return [clamp(x-w),clamp(y-h),clamp(x+w),clamp(y+h)];
}
function iou(a,b) {
  const area=r=>(r[2]-r[0])*(r[3]-r[1]);
  const overlap=(x,y)=>Math.max(0,Math.min(a[y],b[y])-Math.max(a[x],b[x]));
  const both=overlap(0,2)*overlap(1,3);
  return both/(area(a)+area(b)-both);
}
function detect(res,fit) {
  const scores=res.scores.data, deltas=res.deltas.data;
  const {w,h,l,t}=fit, raw=[], boxes=[];
  for(const [level,{n}] of SPEC.layout.entries()){
    for(let cell=0;cell<n*n;cell++)for(let shape=0;shape<6;shape++){
      const a=anchor(level,cell,shape);
      const v=scores.slice(a.id*6,a.id*6+6),max=Math.max(...v);
      const exps=v.map(x=>Math.exp(x-max)),sum=exps.reduce((s,x)=>s+x,0);
      const prob=exps.map(x=>x/sum),best=Math.max(...prob.slice(1));
      raw.push({a,prob,best,rect:decode(a,deltas)});
    }
  }
  for(let c=1;c<=5;c++){
    const order=raw.filter(x=>x.prob[c]>=.05).sort((a,b)=>b.prob[c]-a.prob[c]).slice(0,200);
    const kept=[];
    for(const {rect,prob,a} of order) {
      if (rect[2]<=rect[0]||rect[3]<=rect[1]||kept.some(k=>iou(k,rect)>.5)) continue;
      kept.push(rect);
      const box=rect.map((v,i)=>clamp(i%2?(v*240-t)/h:(v*320-l)/w));
      if(box[2]>box[0] && box[3]>box[1])
        boxes.push({c:SPEC.det[c],score:prob[c],box,id:a.id});
      if(kept.length===100)break;
    }
  }
  boxes.sort((a,b)=>b.score-a.score);
  return {boxes,raw,activation:res.activation.data,deltas};
}
const median=sorted=>(sorted[sorted.length>>1]+sorted[(sorted.length-1)>>1])/2;
function objectDepth({c,box},mask,depth,{w,h}) {
  const [x,y,r,b]=box.map((v,i)=>Math[i<2?"floor":"ceil"](v*(i%2?h:w)));
  const z=[];
  for(let row=y;row<b;row++)for(let col=x;col<r;col++){
    const k=row*w+col;if(mask[k]===c)z.push(depth[k]);
  }
  return z.length<20||z.length<.08*(r-x)*(b-y)?null:median(z.sort((a,b)=>a-b));
}
async function forward(photo,task,progress) {
  const net=await loadNet(task,progress);
  progress("正在计算"+titles[task]);
  const x=new ort.Tensor("float32",photo.fit.data,[1,3,240,320]);
  const start=performance.now();
  const out=await net.run({rgb:x});
  const result=task==="seg"?labels(out.logits.data,photo.fit):
               task==="dep"?crop(out.meters.data,photo.fit):detect(out,photo.fit);
  photo.ms[task]=Math.round(performance.now()-start);
  return result;
}
