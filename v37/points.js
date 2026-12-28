import * as THREE from './three.module.js';

const $ = id => document.getElementById(id);
const canvas = $('cloud'), video = $('movie'), panel = $('cloudPanel');
const scene = new THREE.Scene(), object = new THREE.Group();
const camera = new THREE.OrthographicCamera(-1,1,1,-1,1,2000);
camera.position.z = 800;
const light = new THREE.DirectionalLight(0xc2e4ff, 2.6);
light.position.set(-3,4,5);
scene.add(object,light,new THREE.AmbientLight(0xc6deea,1.7));
const gl = canvas.getContext('webgl2',{antialias:true, preserveDrawingBuffer:true});
const renderer = gl && new THREE.WebGLRenderer({canvas,context:gl});
const flat = !renderer && canvas.getContext('2d');
if (renderer) renderer.setClearColor(0x10232e);

const palette = ['#477adf','#31c6db','#6eecd1','#ffe480','#ff8843'];
const lut = Array.from({length:256},(_,i)=>{
  const a = 4*i/255, j = Math.min(3,Math.floor(a));
  return new THREE.Color(palette[j]).lerp(new THREE.Color(palette[j+1]),a-j);
});
let item, snapshots, step=-1, surface=-1, mode='accumulate', zoom=1;
let frame, merged, source='network';
const movieLayer=$('moviePoints').getContext('2d');
let latestRequest;
const base=new THREE.Quaternion(), spin=new THREE.Quaternion();
const cache = new Map();

function decode(encoded, Type){
  return new Type(Uint8Array.from(atob(encoded), c => c.charCodeAt(0)).buffer);
}
function coords(encoded){
  return Float32Array.from(decode(encoded, Int16Array), x=>x/100);
}
function parse(row){
  const xyz=coords(row.xyz), signal=decode(row.signal,Uint8Array);
  const rgb=new Float32Array(xyz.length);
  signal.forEach((v,i)=>lut[v].toArray(rgb,i*3));
  return {xyz,rgb,view:row.view,vertices:coords(row.vertices),faces:decode(row.triangles,Uint16Array)};
}
function rotation(a){
  return new THREE.Quaternion().setFromRotationMatrix(
    new THREE.Matrix4().set(a[0],a[1],a[2],0,a[3],a[4],a[5],0,a[6],a[7],a[8],0,0,0,0,1));
}
// Each step rebalances all earlier patches. Preserve input order and repeated rays.
function networkView(points, patch, encoded){
  const indices=decode(encoded,Uint16Array);
  const first=indices.findIndex(i=>i*3>=patch.start);
  if(indices.length!==1024 || first<0)throw Error('Invalid V37 input indices');
  const xyz=new Float32Array(indices.length*3);
  const rgb=new Float32Array((indices.length-first)*3);
  indices.forEach((index,i)=>{
    const pos=index*3;
    xyz.set(points.subarray(pos,pos+3),i*3);
    if(i>=first){
      const local=pos-patch.start;
      rgb.set(patch.rgb.subarray(local,local+3),(i-first)*3);
    }
  });
  return {xyz,start:first*3,rgb,unique:new Set(indices).size,
          latestUnique:new Set(indices.subarray(first)).size};
}
function register({camera,patches}){
  const steps=patches.map(parse);
  const points=new Float32Array(steps.reduce((n,p)=>n+p.xyz.length,0));
  const target=new THREE.Vector3().fromArray(camera.target);
  let offset=0;
  for(const [i,s] of steps.entries()){
    points.set(s.xyz,offset);
    s.start=offset;
    offset+=s.xyz.length;
    s.raw={xyz:points.subarray(0,offset),start:s.start,rgb:s.rgb};
    s.network=networkView(points,s,patches[i].input);
  }
  // One framing for the whole recording, independent of step and visible layers.
  return {steps,points,frame:{...camera,target,rotation:rotation(camera.axes)}};
}
function show(data){
  snapshots=data.steps; frame=data.frame; merged=data.points;
  sync(true);
}
function clear(){
  while(object.children.length){
    const child=object.children[0];
    object.remove(child);
    child.geometry.dispose();
    child.material.dispose();
  }
}
function loadObject(){
  const id=Number(video.dataset.objectId);
  item=window.V37_CASES.find(r=>r.index===id);
  if (!item) return;
  latestRequest=id;
  spin.identity(); zoom=1; savedSpin.identity(); savedZoom=1;
  step=surface=-1;
  snapshots=frame=merged=null;
  if(cache.has(id)){show(cache.get(id));return;}
  clear();
  overlay();
  draw();
  $('cloudStatus').hidden=false;
  $('cloudStatus').textContent='Loading points…';
  $('pointCount').textContent='';
  $('distinct').textContent='';
  const script=document.createElement('script');
  script.src='clouds/'+id+'.js?v=inputs';
  script.onerror=()=>{
    script.remove();
    if(latestRequest===id) $('cloudStatus').textContent='Could not load contact points.';
  };
  script.onload=()=>script.remove();
  document.head.appendChild(script);
}
window.V37Registered=(id,payload)=>{
  const data=register(payload);
  cache.set(id,data);
  if(cache.size>4) cache.delete(cache.keys().next().value);
  if(latestRequest===id)show(data);
};

// The loaded contact and the post-withdrawal mesh have distinct video timestamps.
function sync(force=false){
  if(!snapshots)return;
  const t=$('play').hidden?video.currentTime:item.duration;
  const h=item.marks.filter(m=>t+0.0001>=m.press).length;
  const k=item.marks.filter(m=>t+0.0001>=m.time).length;
  if(force!==true && h===step && k===surface)return;
  if(h!==step && mode==='single'){spin.identity();zoom=1;}
  step=h; surface=k;
  build();
  overlay();
}
// Match the 480 x 270 orthographic viewport within the original 1440 x 810 video.
function overlay(){
  const ctx=movieLayer;
  ctx.clearRect(0,0,1440,810);
  if(!snapshots || surface<1 || !$('overlay').checked)return;
  const {axes:a,target:c,height}=frame, scale=270/height;
  const {xyz,start:split}=snapshots[surface-1][source];
  ctx.save();
  ctx.beginPath();ctx.rect(932,459,480,270);ctx.clip();
  ctx.translate(1172,594);
  for(const [start,end,ink] of [[0,split,'#106183'],[split,xyz.length,'#ff9d38']]){
    ctx.fillStyle=ink;
    for(let i=start;i<end;i+=3){
      const x=xyz[i]-c.x,y=xyz[i+1]-c.y,z=xyz[i+2]-c.z;
      ctx.fillRect(scale*(a[0]*x+a[1]*y+a[2]*z)-.75,-scale*(a[3]*x+a[4]*y+a[5]*z)-.75,1.5,1.5);
    }
  }
  ctx.restore();
}
function geometry(values){
  const geom=new THREE.BufferGeometry();
  geom.setAttribute('position',new THREE.BufferAttribute(values,3));
  return geom;
}
function build(){
  clear();
  const all=mode!=='single';
  $('allKey').hidden=!all; $('depthKey').hidden=all;
  $('pastKey').hidden=mode==='latest';
  for(const id of ['network','raw'])$(id).setAttribute('aria-pressed',String(source===id));
  for(const id of ['single','latest','accumulate'])$(id).setAttribute('aria-pressed',String(mode===id));
  $('mesh').disabled=surface<1;
  $('distinct').textContent='';
  if(!snapshots)return;
  $('cloudStatus').hidden=step>0;
  if(step<1){
    $('cloudStatus').textContent='Awaiting first valid touch';
    $('pointCount').textContent='0 / 8 touches';
    draw();return;
  }
  const current=snapshots[step-1];
  const selection=current[source];
  const {xyz,start:split,rgb}=selection;
  const total=(xyz.length-(mode==='accumulate'?0:split))/3;
  const unique=mode==='accumulate'?selection.unique:selection.latestUnique;
  if(unique<total)$('distinct').textContent=unique.toLocaleString('en-US')+' unique';
  function addCloud(start,end,active){
    const geom=geometry(xyz.subarray(start,end));
    if(!all)geom.setAttribute('color',new THREE.BufferAttribute(rgb,3));
    const material=new THREE.PointsMaterial({
      vertexColors:!all, color:!all?0xffffff:active?0xffac58:0x56dcd8,
      sizeAttenuation:false, transparent:all, opacity:active?1:.76, depthTest:!all
    });
    const points=new THREE.Points(geom,material);
    points.userData.active=active;
    points.renderOrder=active?3:2;
    object.add(points);
  }
  if(mode==='accumulate' && split)addCloud(0,split,false);
  addCloud(split,xyz.length,true);
  if(all && surface>0 && $('mesh').checked){
    const s=snapshots[surface-1], geom=geometry(s.vertices);
    geom.setIndex(new THREE.BufferAttribute(s.faces,1));
    geom.computeVertexNormals();
    const material=new THREE.MeshPhongMaterial({color:0xbdd8eb,side:THREE.DoubleSide,
      transparent:true,opacity:.28,depthWrite:false,shininess:12});
    const mesh=new THREE.Mesh(geom,material);
    mesh.renderOrder=1;
    object.add(mesh);
  }
  if(all){
    base.copy(frame.rotation);
  }else{
    base.setFromEuler(new THREE.Euler(-.54,.14,.12)).multiply(rotation(current.view));
  }
  $('pointCount').textContent=(mode==='accumulate' && step>1?'Touches 1–':'Touch ')+step+' · '+total.toLocaleString('en-US')+' points';
  draw();
}

function triad(){
  const icon=$('triad');
  icon.hidden=mode==='single' || !object.children.length;
  if(icon.hidden)return;
  const ctx=icon.getContext('2d');
  ctx.clearRect(0,0,164,164);
  ctx.lineWidth=3;ctx.textAlign='center';ctx.textBaseline='middle';ctx.font='bold 21px Arial';
  const v=new THREE.Vector3();
  ['#ff997e','#7bdec4','#89bafc'].forEach((color,i)=>{
    v.set(0,0,0).setComponent(i,1).applyQuaternion(object.quaternion);
    if(Math.hypot(v.x,v.y)<.28)return;
    ctx.fillStyle=ctx.strokeStyle=color;
    ctx.beginPath();ctx.moveTo(82,82);ctx.lineTo(82+47*v.x,82-47*v.y);ctx.stroke();
    const r=47+16/Math.hypot(v.x,v.y);
    ctx.fillText('XYZ'[i],82+r*v.x,82-r*v.y);
  });
}
function draw(){
  const w=canvas.clientWidth,h=canvas.clientHeight;
  if(!w||!h)return;
  const dpr=Math.min(2,devicePixelRatio);
  const all=mode!=='single';
  object.quaternion.copy(spin).multiply(base);
  const center=new THREE.Vector3();
  let x=.1,y=.1;
  if(object.children.length){
    if(all)center.copy(frame.target);
    else new THREE.Box3().setFromArray(snapshots[step-1].xyz).getCenter(center);
    // Move the camera pivot, never transform one patch independently of the others.
    object.position.copy(center).negate().applyQuaternion(object.quaternion);
    const point=new THREE.Vector3();
    function fit(array){
      for(let i=0;i<array.length;i+=3){
        point.fromArray(array,i).sub(center).applyQuaternion(object.quaternion);
        x=Math.max(x,Math.abs(point.x));y=Math.max(y,Math.abs(point.y));
      }
    }
    if(all){
      fit(merged);
      for(const s of snapshots)fit(s.vertices);
    }else fit(snapshots[step-1].xyz);
  }
  object.updateMatrixWorld();
  const s=Math.min((w-34)/(2*x),(h-35)/(2*y))*zoom;
  camera.left=-w/(2*s); camera.right=-camera.left;
  camera.top=h/(2*s); camera.bottom=-camera.top;
  camera.updateProjectionMatrix();
  object.children.forEach(o=>{
    if(!o.isPoints)return;
    const baseSize=all?(o.userData.active?2.7:1.75):Math.max(1.6,Math.min(3.5,Math.min(h,w)*.34/Math.sqrt(o.geometry.attributes.position.count)));
    o.material.size=baseSize*Math.min(2.6,Math.sqrt(zoom))*Math.max(1,h/(all?380:640));
  });
  if(renderer){
    if(canvas.width!==Math.floor(w*dpr)||canvas.height!==Math.floor(h*dpr)){
      renderer.setPixelRatio(dpr); renderer.setSize(w,h,false);
    }
    renderer.render(scene,camera);
  }else drawFlat(w,h,s,dpr);
  triad();
  const unit=60/s, mag=10**Math.floor(Math.log10(unit));
  const length=[1,2,5,10].reduce((a,b)=>Math.abs(a-unit/mag)<Math.abs(b-unit/mag)?a:b)*mag;
  $('scale').hidden=!object.children.length;
  $('scale').style.width=(s*length)+'px';
  $('scale').textContent=Number(length.toPrecision(2))+' mm';
}

// Keep the same Three.js transforms when hardware WebGL is unavailable.
function drawFlat(w,h,s,dpr){
  if(!flat)return;
  canvas.width=w*dpr;canvas.height=h*dpr;
  flat.setTransform(dpr,0,0,dpr,w*dpr/2,h*dpr/2);
  object.updateMatrixWorld();
  const p=new THREE.Vector3(), c=new THREE.Color();
  for(const o of object.children.slice().sort((a,b)=>a.renderOrder-b.renderOrder)){
    const {position,color}=o.geometry.attributes;
    const xy=new Float32Array(position.count*2);
    for(let i=0;i<position.count;i++){
      p.fromBufferAttribute(position,i).applyMatrix4(o.matrixWorld);
      xy[2*i]=p.x*s;xy[2*i+1]=-p.y*s;
    }
    if(o.isMesh){
      const ix=o.geometry.index.array;
      flat.fillStyle='rgba(172,197,220,.16)';
      for(let j=0;j<ix.length;j+=3){
        const a=2*ix[j],b=2*ix[j+1],k=2*ix[j+2];
        flat.beginPath(); flat.moveTo(xy[a],xy[a+1]); flat.lineTo(xy[b],xy[b+1]);
        flat.lineTo(xy[k],xy[k+1]); flat.closePath();flat.fill();
      }
    }else{
      const size=o.material.size;
      flat.fillStyle=o.material.color.getStyle();
      for(let j=0;j<position.count;j++){
        if(color)flat.fillStyle=c.fromBufferAttribute(color,j).getStyle();
        flat.fillRect(xy[2*j]-size/2,xy[2*j+1]-size/2,size,size);
      }
    }
  }
}
function reset(){
  spin.identity();zoom=1;draw();
}
function rotate(dx,dy){
  spin.premultiply(new THREE.Quaternion().setFromEuler(new THREE.Euler(dy,dx,0))).normalize();draw();
}
function magnify(scale){
  zoom=Math.max(.42,Math.min(7,zoom*scale));draw();
}
const savedSpin=new THREE.Quaternion();
let savedZoom=1;
function toggleMode(next){
  if(mode===next)return;
  if(next==='single'){
    savedSpin.copy(spin);savedZoom=zoom;spin.identity();zoom=1;
  }else if(mode==='single'){
    spin.copy(savedSpin);zoom=savedZoom;
  }
  mode=next;build();
}
const pointers=new Map();
function distance(){
  const [a,b]=[...pointers.values()];
  return Math.max(1,Math.hypot(a.x-b.x,a.y-b.y));
}
canvas.addEventListener('pointerdown',e=>{
  canvas.setPointerCapture(e.pointerId);
  pointers.set(e.pointerId,{x:e.clientX,y:e.clientY});
});
canvas.addEventListener('pointermove',e=>{
  const p=pointers.get(e.pointerId);
  if(!p)return;
  const dx=e.clientX-p.x, dy=e.clientY-p.y, gap=pointers.size===2?distance():0;
  p.x=e.clientX;p.y=e.clientY;
  if(gap)magnify(distance()/gap);
  else rotate(dx*.011,dy*.011);
});
canvas.addEventListener('lostpointercapture',e=>pointers.delete(e.pointerId));
canvas.addEventListener('wheel',e=>{
  if(e.ctrlKey)return;
  e.preventDefault();magnify(Math.exp(-.0016*e.deltaY));
},{passive:false});
canvas.addEventListener('dblclick',reset);
canvas.addEventListener('keydown',e=>{
  const actions={ArrowLeft:()=>rotate(-.12,0),ArrowRight:()=>rotate(.12,0),
    ArrowUp:()=>rotate(0,-.12),ArrowDown:()=>rotate(0,.12),
    '+':()=>magnify(1.2),'-':()=>magnify(1/1.2),Home:reset};
  if(actions[e.key]){e.preventDefault();actions[e.key]();}
});
for(const id of ['single','latest','accumulate'])$(id).onclick=()=>toggleMode(id);
for(const id of ['network','raw'])$(id).onclick=()=>{
  if(source===id)return;
  source=id;
  build();
  overlay();
};
$('mesh').onchange=build;
$('overlay').onchange=overlay;
$('resetCamera').onclick=reset;
function expanded(){
  const on=panel.matches(':fullscreen,.expanded');
  $('expandCloud').title=on?'Exit expanded view':'Expand point cloud';
  $('expandCloud').setAttribute('aria-label',$('expandCloud').title);
  draw();
}
$('expandCloud').onclick=async()=>{
  if(document.fullscreenElement===panel)return document.exitFullscreen();
  if(!panel.classList.contains('expanded') && panel.requestFullscreen){
    try{await panel.requestFullscreen();return;}catch{}
  }
  panel.classList.toggle('expanded');expanded();
};
document.addEventListener('keydown',e=>{
  if(e.key==='Escape'){panel.classList.remove('expanded');expanded();}
});
document.addEventListener('fullscreenchange',expanded);
new ResizeObserver(draw).observe($('viewport'));
video.addEventListener('replaychange',loadObject);
for(const k of ['seeked','seeking','play','timeupdate','loadedmetadata','ended'])video.addEventListener(k,sync);
if(video.requestVideoFrameCallback){
  const frame=()=>{sync();video.requestVideoFrameCallback(frame);};
  video.requestVideoFrameCallback(frame);
}
loadObject();
