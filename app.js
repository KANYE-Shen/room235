"use strict";
const $=id=>document.getElementById(id);
const all=s=>Array.from(document.querySelectorAll(s));
const view=$("view"), frame=$("frame"), ctx=view.getContext("2d");
let photo=null, layer="seg", learning=false, focused=null, selectedBox=null, point=null;
let split=.37, selection=0;
const colors=SPEC.colors.map(c=>c.slice(1).match(/../g).map(v=>parseInt(v,16)));
const pc=x=>x>0&&x<.001?"<0.1%":(100*x).toFixed(1)+"%";
const tick=()=>new Promise(resolve=>requestAnimationFrame(()=>setTimeout(resolve,0)));
const setActive=(node,v)=>node.setAttribute("aria-pressed",String(v));
function message(text) {
  $("load").hidden=!text;
  $("loading").textContent=text||"";
  if(learning)$("anchorInfo").textContent=text||"";
}
function error(text){$("error").hidden=!text;$("error").textContent=text||""}
function fail(e){
  console.error(e);
  message("");
  $("engineError").hidden=false;
  $("engineError").querySelector("span").textContent="模型未加载成功。请检查网络或使用最新版 Chrome、Edge。"+(e.message||"").slice(0,110);
}
function mode(name){
  learning=name==="learn";
  $("studio").hidden=learning;$("learn").hidden=!learning;$("save").hidden=learning;
  setActive($("learnTab"),learning);setActive($("studioTab"),!learning);
  $("title").textContent=learning?"模型怎样读图":"室内场景理解";
  $("subtitle").textContent=learning?"一张输入，三个任务。沿每条路径看模型如何生成预测。":"拖入一张室内照片，查看每个像素的类别与估计深度。";
  if(!learning){
    layer=name;
    all("[data-layer]").forEach(el=>setActive(el,el.dataset.layer===name));
    for (const key in titles)$(key+"Panel").hidden=name!==key;
    $("layerTitle").textContent=titles[name];
  }
  refresh();
}
function taskList(){
  if(learning)return ["det"];
  if(layer==="seg")return point?["seg","dep"]:["seg"];
  return layer==="det"?["det","seg","dep"]:["dep","seg"];
}
// Each request belongs to one photo. Switching files discards stale results.
let updating=false;
async function refresh(){
  if(!photo)return;
  $("engineError").hidden=true;
  draw();
  if(updating)return;
  updating=true;
  try{
    let task;
    while((task=taskList().find(t=>!photo[t]))){
      const p=photo;
      const status=t=>{if(photo===p&&taskList().includes(task))message(t)};
      status("准备"+titles[task]+"模型");
      await tick();
      try{p[task]=await forward(p,task,status)}
      catch(e){if(p!==photo||!taskList().includes(task))continue;throw e}
      message("");
      if(p===photo)draw();
    }
    message("");draw();
  }catch(e){fail(e)}
  finally{updating=false}
}
async function usePhoto(src,name,sample=null){
  const id=++selection;
  error();
  const img=new Image();
  img.src=src;
  try{
    await img.decode();
    if(id!==selection)return;
    if(img.naturalWidth*img.naturalHeight>24000000)throw Error("请使用 2400 万像素以内的图片。");
    const fit=prepare(img);
    photo={img,fit,name,sample,ms:{}};
    if(sample===null){learning=false;layer="seg"}
    $("mini").src=src;
    if(src.startsWith("blob:"))await $("mini").decode().catch(()=>{});
    if(id!==selection)return;
    all("[data-sample]").forEach(btn=>setActive(btn,btn.dataset.sample===sample));
    const scale=Math.min(1,1800/Math.max(img.naturalWidth,img.naturalHeight));
    view.width=Math.round(img.naturalWidth*scale);
    view.height=Math.round(img.naturalHeight*scale);
    frame.style.maxWidth=610*view.width/view.height+"px";
    frame.style.aspectRatio=view.width+"/"+view.height;
    point=focused=selectedBox=null;split=.37;
    $("pin").hidden=true;
    $("legend").replaceChildren();$("found").replaceChildren();
    $("count").textContent=$("boxCount").textContent="";
    $("depths").replaceChildren();$("clear").hidden=true;
    $("grid").getContext("2d").clearRect(0,0,800,800);
    $("shapes").replaceChildren();
    $("z").textContent="—";$("where").textContent="在图中选一点，读取沿相机光轴的估计深度。";
    position={level:0,cell:209,shape:0};
    mode(learning?"learn":layer);
  }catch(e){error(e.name==="EncodingError"?"无法解码图片，请选择有效的 JPG、PNG 或 WebP。":e.message)}
  finally{if(src.startsWith("blob:"))URL.revokeObjectURL(src)}
}
function incoming(f){
  if(!f)return;
  if(!["image/jpeg","image/png","image/webp"].includes(f.type))return error("请选择 JPG、PNG 或 WebP 图片。");
  if(!f.size||f.size>12*1024*1024)return error("图片为空或超过 12 MB。");
  usePhoto(URL.createObjectURL(f),f.name);
}
function makeMap(indices,palette,visible=null){
  const {w,h}=photo.fit, c=document.createElement("canvas");
  c.width=w;c.height=h;
  const g=c.getContext("2d"), raster=g.createImageData(w,h);
  for(let i=0;i<w*h;i++){
    const v=indices[i], [r,g,b]=palette[v],k=i*4;
    raster.data[k]=r;raster.data[k+1]=g;raster.data[k+2]=b;
    raster.data[k+3]=visible===null||v===visible?255:0;
  }
  g.putImageData(raster,0,0);
  return c;
}
function visibleBoxes(){
  return photo.det.boxes.filter(b=>b.score>=$("cut").value/100);
}
function paintBoxes(g,w,h) {
  const font=Math.max(12,Math.min(w,h)*.031);
  g.font="bold "+font+"px 'Microsoft YaHei',sans-serif";
  const p=font*.3;
  for(const b of visibleBoxes()){
    if(selectedBox!==null&&b.id!==selectedBox)continue;
    const [x,y,r,d]=b.box.map((v,i)=>v*(i%2?h:w));
    const text=SPEC.labels[b.c]+"  "+(100*b.score).toFixed(0)+"%";
    g.strokeStyle="#ffda79";g.lineWidth=Math.max(2,font*.12);
    g.strokeRect(x,y,r-x,d-y);
    const tw=g.measureText(text).width+2*p,tx=clamp(x,0,w-tw),ty=Math.max(0,y-1.65*font);
    g.fillStyle="#ffda79";g.fillRect(tx,ty,tw,1.65*font);
    g.fillStyle="#202720";g.fillText(text,tx+p,ty+1.18*font);
  }
}
function paint(g,compare){
  const w=g.canvas.width,h=g.canvas.height;
  g.fillStyle="#7f7f7f";g.fillRect(0,0,w,h);
  g.drawImage(photo.img,0,0,w,h);
  if(!photo[layer])return;
  g.save();
  if(compare){
    g.beginPath();g.rect(w*split,0,w*(1-split),h);g.clip();
  }
  if(layer==="det")paintBoxes(g,w,h);
  else{
    if(layer==="seg"){
      if(!photo.segMap||photo.focus!==focused){
        photo.segMap=makeMap(photo.seg,colors,focused);photo.focus=focused;
      }
      g.globalAlpha=$("alpha").value/100;
      g.imageSmoothingEnabled=false;
    }else if(!photo.depMap){
      const idx=Uint8Array.from(photo.dep,z=>clamp(Math.floor((z-.1)/9.9*256),0,255));
      photo.depMap=makeMap(idx,SPEC.zmap);
    }
    g.drawImage(photo[layer+"Map"],0,0,w,h);
  }
  g.restore();
}
function repaint(){
  if(!photo)return;
  const compare=$("compare").checked&&!!photo[layer];
  $("divider").hidden=!compare;
  $("badges").hidden=!compare;
  $("divider").style.left=split*100+"%";
  $("divider").setAttribute("aria-valuenow",Math.round(split*100));
  $("badges").firstElementChild.style.visibility=split<.17?"hidden":"visible";
  $("badges").lastElementChild.style.visibility=split>.73?"hidden":"visible";
  paint(ctx,compare);
}
function renderLegend(){
  if(!photo.counts){
    const counts=Array(13).fill(0);
    for(const v of photo.seg)counts[v]++;
    photo.counts=counts.map((n,id)=>({id,n})).filter(o=>o.n).sort((a,b)=>b.n-a.n);
  }
  $("count").textContent=photo.counts.length+" / 13 类";
  $("legend").replaceChildren();
  for(const {id,n} of photo.counts){
    const b=document.createElement("button");
    b.innerHTML="<i></i><span>"+SPEC.labels[id]+"</span><b><em></em></b><strong>"+pc(n/photo.seg.length)+"</strong>";
    b.style.setProperty("--color",SPEC.colors[id]);
    b.querySelector("em").style.width=100*n/photo.counts[0].n+"%";
    b.title=SPEC.labels[id]+" · "+n+" 像素";
    b.dataset.id=id;
    b.onclick=()=>{
      focused=focused===id?null:id;
      if(focused!==null)$("compare").checked=false;
      markLegend();repaint();
    };
    $("legend").append(b);
  }
  markLegend();
}
function markLegend(){
  all("#legend button").forEach(el=>setActive(el,+el.dataset.id===focused));
  $("clear").hidden=focused===null;
}
function renderBoxes(){
  const boxes=visibleBoxes();
  $("boxCount").textContent=boxes.length+" 个目标";
  $("found").replaceChildren();
  if(!boxes.length)$("found").textContent="暂无目标通过阈值，可尝试调低置信度。";
  for(const b of boxes){
    const row=document.createElement("button");
    const ready=photo.seg&&photo.dep;
    const dist=ready?objectDepth(b,photo.seg,photo.dep,photo.fit):null;
    row.innerHTML="<span>"+SPEC.labels[b.c]+"　"+pc(b.score)+"</span><strong>"+(!ready?"待计算":dist===null?"不足":dist.toFixed(2)+" m")+"</strong>";
    setActive(row,b.id===selectedBox);
    row.onclick=()=>{
      selectedBox=selectedBox===b.id?null:b.id;
      if(selectedBox!==null)$("compare").checked=false;
      renderBoxes();repaint();
    };
    $("found").append(row);
  }
}
function inspect(){
  if(!point){
    $("inspect").textContent="点击图像查看像素";
    return;
  }
  const {w,h}=photo.fit, x=Math.floor(point.x*w),y=Math.floor(point.y*h),i=y*w+x;
  const name=photo.seg?SPEC.labels[photo.seg[i]]:"计算中";
  const z=photo.dep?photo.dep[i].toFixed(2)+" m":"深度待计算";
  $("inspect").textContent=name+" · "+z+"　("+x+", "+y+")";
  $("pin").style.left=point.x*100+"%";$("pin").style.top=point.y*100+"%";
  $("pin").hidden=false;
  $("z").textContent=z;$("where").textContent=name+" · 像素 ("+x+", "+y+")";
}
function draw(){
  if(!photo)return;
  $("save").disabled=!photo[layer];
  if(learning){renderGrid();return}
  if(layer==="seg"&&photo.seg&&!$("legend").childElementCount)renderLegend();
  if(layer==="det"&&photo.det)renderBoxes();
  if(layer==="dep"&&photo.dep){
    if(!photo.sorted)photo.sorted=photo.dep.slice().sort();
    const z=photo.sorted;
    $("depths").innerHTML=[["近端 · 第 10 百分位",.1],["全图中位数",.5],["远端 · 第 90 百分位",.9]].map(([name,f])=>'<div class="row"><span>'+name+'</span><strong>'+z[Math.floor(z.length*f)].toFixed(2)+' m</strong></div>').join("");
  }
  const time=photo.ms[layer];
  $("meta").textContent=photo.name+" · "+photo.fit.w+" × "+photo.fit.h+(time===undefined?"":" · "+time+" ms");
  inspect();repaint();
}
function pick(x,y){
  point={x:clamp(x,0,.999999),y:clamp(y,0,.999999)};
  refresh();
}
view.onclick=e=>{
  const r=view.getBoundingClientRect();
  pick((e.clientX-r.left)/r.width,(e.clientY-r.top)/r.height);
};
view.onkeydown=e=>{if(e.key==="Enter")pick(.5,.5)};
function slide(e){
  const r=frame.getBoundingClientRect();
  split=clamp((e.clientX-r.left)/r.width);repaint();
}
$("divider").onpointerdown=e=>{$("divider").setPointerCapture(e.pointerId);slide(e)};
$("divider").onpointermove=e=>{if($("divider").hasPointerCapture(e.pointerId))slide(e)};
$("divider").onkeydown=e=>{
  if(!["ArrowLeft","ArrowRight"].includes(e.key))return;
  e.preventDefault();split=clamp(split+(e.key==="ArrowLeft"?-.05:.05));repaint();
};
$("compare").onchange=repaint;
$("alpha").oninput=()=>{$("alphaText").textContent=$("alpha").value+"%";repaint()};
$("cut").value=Math.round(100*SPEC.cut);
$("cut").oninput=()=>{selectedBox=null;$("cutText").textContent=($("cut").value/100).toFixed(2);draw()};
$("clear").onclick=()=>{focused=null;markLegend();repaint()};
$("save").onclick=()=>{
  const exported=document.createElement("canvas");
  exported.width=view.width;exported.height=view.height;
  paint(exported.getContext("2d"),false);
  exported.toBlob(blob=>{
    const a=document.createElement("a");a.href=URL.createObjectURL(blob);
    a.download="Room235-"+layer+".png";a.click();
    setTimeout(()=>URL.revokeObjectURL(a.href),30000);
  });
};
$("save").title="保存整张预测图，不包含原图对比分界线";
$("choose").onclick=()=>$("file").click();
$("file").onchange=e=>{incoming(e.target.files[0]);e.target.value=""};
document.addEventListener("dragover",e=>{e.preventDefault();$("drop").hidden=false});
document.addEventListener("dragleave",e=>{if(!e.relatedTarget)$("drop").hidden=true});
document.addEventListener("drop",e=>{e.preventDefault();$("drop").hidden=true;incoming(e.dataTransfer.files[0])});
$("retry").onclick=refresh;
$("studioTab").onclick=()=>mode(layer);
$("learnTab").onclick=$("guide").onclick=()=>{mode("learn");window.scrollTo(0,0)};
all("[data-go]").forEach(el=>el.onclick=()=>{mode(el.dataset.go);window.scrollTo(0,0)});
all("[data-layer]").forEach(el=>el.onclick=()=>{
  if(el.dataset.layer==="det"&&layer!=="det")$("compare").checked=false;
  mode(el.dataset.layer);
});
all("[data-sample]").forEach(el=>el.onclick=()=>usePhoto(el.querySelector("img").src,el.innerText,el.dataset.sample));
window.addEventListener("DOMContentLoaded",()=>all("[data-sample]")[0].click());
