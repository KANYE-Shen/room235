"use strict";
let position={level:0,cell:209,shape:0};
const grid=$("grid"),g=grid.getContext("2d");
function gridPosition(level,cell,shape) {
  position={level,cell,shape};renderGrid();
}
function sizeBtn(label,click) {
  const el=document.createElement("button");
  el.textContent=label;el.onclick=click;return el;
}
for(const [idx,item] of SPEC.layout.entries()){
  $("sizes").append(sizeBtn(item.n+"×"+item.n,()=>{
    const a=anchor(position.level,position.cell,0);
    gridPosition(idx,Math.floor(a.y*item.n)*item.n+Math.floor(a.x*item.n),position.shape);
  }));
}
function heatmap(n,offset){
  const act=photo.det.activation.slice(offset/6,offset/6+n*n);
  const min=Math.min(...act),max=Math.max(...act);
  for(let i=0;i<act.length;i++){
    const rel=max===min?.5:(act[i]-min)/(max-min);
    const color=SPEC.zmap[Math.round(255*(1-rel))];
    g.fillStyle="rgba("+color.join(",")+",.80)";
    g.fillRect(i%n*800/n,Math.floor(i/n)*800/n,800/n,800/n);
  }
}
function renderGrid(){
  if(!photo)return;
  const {level,cell,shape}=position,{n,offset,channels,wh}=SPEC.layout[level];
  const step=800/n;
  const a=anchor(level,cell,shape);
  const item=photo.det?.raw[a.id];
  g.drawImage(photo.fit.pad,0,0,800,800);
  g.fillStyle="rgba(12,29,35,.32)";g.fillRect(0,0,800,800);
  if(photo.det&&$("heat").checked)heatmap(n,offset);
  g.strokeStyle="rgba(255,255,255,.57)";g.lineWidth=1.4;
  g.beginPath();
  for(let i=1;i<n;i++){
    g.moveTo(i*step,0);g.lineTo(i*step,800);
    g.moveTo(0,i*step);g.lineTo(800,i*step);
  }
  g.stroke();
  function box(x,y,w,h,color,width,dashes=[]){
    g.save();g.setLineDash(dashes);g.lineWidth=width+2;g.strokeStyle="#13282788";
    g.strokeRect(x*800,y*800,w*800,h*800);
    g.strokeStyle=color;g.lineWidth=width;g.strokeRect(x*800,y*800,w*800,h*800);g.restore();
  }
  for(const [i,[w,h]] of wh.entries())if(i!==shape)box(a.x-w/2,a.y-h/2,w,h,"#ffffffcc",2,[10,5]);
  box(a.x-a.w/2,a.y-a.h/2,a.w,a.h,"#49fbe0",5);
  if(item){
    const [x,y,r,b]=item.rect;
    box(x,y,r-x,b-y,"#ffcb59",5);
  }
  g.beginPath();g.arc(a.x*800,a.y*800,8,0,2*Math.PI);g.fillStyle="#fff";g.fill();g.strokeStyle="#00685d";g.lineWidth=4;g.stroke();
  [...$("sizes").children].forEach((el,i)=>setActive(el,i===level));
  $("scaleInfo").innerHTML="<strong>"+channels+" × "+n+" × "+n+"</strong>　格点间距 "+(320/n).toFixed(1)+" px<br>"+(n*n)+" 个位置 × 6 = <strong>"+(n*n*6).toLocaleString("en-US")+" 个锚框</strong>";
  $("shapes").replaceChildren();
  for(const [i,[w,h]] of wh.entries()){
    const el=sizeBtn(Math.round(320*w)+" × "+Math.round(320*h),()=>gridPosition(level,cell,i));
    setActive(el,i===shape);$("shapes").append(el);
  }
  $("strongest").disabled=!photo.det;
  if(!item)return;
  const c=item.prob.indexOf(item.best,1);
  const pred=item.rect.map(v=>Math.round(v*320));
  $("anchorInfo").innerHTML="<strong>第 "+(Math.floor(cell/n)+1)+" 行 · 第 "+(cell%n+1)+" 列</strong>　中心 ("+Math.round(a.x*320)+", "+Math.round(a.y*320)+")<br>候选框　("+pred[0]+", "+pred[1]+") → ("+pred[2]+", "+pred[3]+")<br>前景最高　"+SPEC.labels[SPEC.det[c]]+" "+pc(item.best)+"　背景 "+pc(item.prob[0]);
}
grid.onclick=e=>{
  const rect=grid.getBoundingClientRect(),n=SPEC.layout[position.level].n;
  const x=Math.floor(clamp((e.clientX-rect.left)/rect.width,0,.99999)*n);
  const y=Math.floor(clamp((e.clientY-rect.top)/rect.height,0,.99999)*n);
  gridPosition(position.level,y*n+x,position.shape);
};
grid.onkeydown=e=>{
  const {level,cell,shape}=position,n=SPEC.layout[level].n;
  const delta={ArrowLeft:-1,ArrowRight:1,ArrowUp:-n,ArrowDown:n}[e.key];
  if(delta){e.preventDefault();gridPosition(level,clamp(cell+delta,0,n*n-1),shape)}
};
$("heat").onchange=renderGrid;
$("strongest").onclick=()=>{
  if(!photo?.det)return;
  const {level,cell,shape}=photo.det.raw.reduce((x,y)=>x.best>=y.best?x:y).a;
  gridPosition(level,cell,shape);
};
