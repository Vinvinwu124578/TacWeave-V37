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
let item, snapshots, step=-1, surface=-1, all=false, zoom=1, span=1;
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
  spin.identity(); zoom=1;
  step=surface=-1;
  snapshots=cache.get(id);
  if(snapshots){ sync(true);return; }
  clear();
  draw();
  $('cloudStatus').hidden=false;
  $('cloudStatus').textContent='Loading points…';
  $('pointCount').textContent='';
  const script=document.createElement('script');
  script.src='clouds/'+id+'.js';
  script.onerror=()=>{
    script.remove();
    if(latestRequest===id) $('cloudStatus').textContent='Could not load contact points.';
  };
  script.onload=()=>script.remove();
  document.head.appendChild(script);
}
window.V37PatchData=(id,rows)=>{
  const patches=rows.map(parse);
  cache.set(id,patches);
  if(cache.size>4) cache.delete(cache.keys().next().value);
  if(latestRequest===id){ snapshots=patches; sync(true); }
};

// The loaded contact and the post-withdrawal mesh have distinct video timestamps.
function sync(force=false){
  if(!snapshots)return;
  const t=$('play').hidden?video.currentTime:item.duration;
  const h=item.marks.filter(m=>t+0.0001>=m.press).length;
  const k=item.marks.filter(m=>t+0.0001>=m.time).length;
  if(force!==true && h===step && k===surface)return;
  if(h!==step && !all){spin.identity();zoom=1;}
  step=h; surface=k;
  build();
}
function geometry(values){
  const geom=new THREE.BufferGeometry();
  geom.setAttribute('position',new THREE.BufferAttribute(values,3));
  return geom;
}
function build(){
  clear();
  $('allKey').hidden=!all; $('depthKey').hidden=all;
  $('single').setAttribute('aria-pressed',String(!all));
  $('accumulate').setAttribute('aria-pressed',String(all));
  $('mesh').disabled=surface<1;
  if(!snapshots)return;
  $('cloudStatus').hidden=step>0;
  if(step<1){
    $('cloudStatus').textContent='Awaiting first valid touch';
    $('pointCount').textContent='0 / 8 touches';
    draw();return;
  }
  const current=snapshots[step-1];
  let total=0;
  const bounds=new THREE.Box3();
  for(let i=all?0:step-1;i<step;i++){
    const patch=snapshots[i], active=i===step-1;
    const geom=geometry(patch.xyz);
    if(!all)geom.setAttribute('color',new THREE.BufferAttribute(patch.rgb,3));
    const material=new THREE.PointsMaterial({
      vertexColors:!all, color:!all?0xffffff:active?0xffac58:0x56dcd8,
      sizeAttenuation:false, transparent:all, opacity:active?1:.76, depthTest:!all
    });
    const points=new THREE.Points(geom,material);
    points.userData.active=active;
    points.renderOrder=active?3:2;
    object.add(points);
    total+=patch.xyz.length/3;
    geom.computeBoundingBox(); bounds.union(geom.boundingBox);
  }
  if(all && surface>0 && $('mesh').checked){
    const s=snapshots[surface-1], geom=geometry(s.vertices);
    geom.setIndex(new THREE.BufferAttribute(s.faces,1));
    geom.computeVertexNormals(); geom.computeBoundingBox();
    bounds.union(geom.boundingBox);
    const material=new THREE.MeshPhongMaterial({color:0xbdd8eb,side:THREE.DoubleSide,
      transparent:true,opacity:.28,depthWrite:false,shininess:12});
    const mesh=new THREE.Mesh(geom,material);
    mesh.renderOrder=1;
    object.add(mesh);
  }
  const center=bounds.getCenter(new THREE.Vector3());
  let r2=0;
  const v=new THREE.Vector3();
  for(const obj of object.children){
    obj.position.copy(center).negate();
    const a=obj.geometry.attributes.position;
    for(let i=0;i<a.count;i++)r2=Math.max(r2,v.fromBufferAttribute(a,i).distanceToSquared(center));
  }
  span=Math.max(.2,2*Math.sqrt(r2));
  if(all){
    base.setFromEuler(new THREE.Euler(-1.13,0,-.55,'XYZ'));
  }else{
    const a=current.view;
    const frame=new THREE.Matrix4().set(a[0],a[1],a[2],0,a[3],a[4],a[5],0,a[6],a[7],a[8],0,0,0,0,1);
    base.setFromEuler(new THREE.Euler(-.54,.14,.12)).multiply(new THREE.Quaternion().setFromRotationMatrix(frame));
  }
  $('pointCount').textContent=(all && step>1?'Touches 1–':'Touch ')+step+' · '+total.toLocaleString('en-US')+' points';
  draw();
}

function draw(){
  const w=canvas.clientWidth,h=canvas.clientHeight;
  if(!w||!h)return;
  const dpr=Math.min(2,devicePixelRatio);
  object.quaternion.copy(spin).multiply(base);
  object.updateMatrixWorld();
  // Size the projected footprint instead of leaving the corners of a 3D bounding sphere empty.
  let x=0,y=0;
  const point=new THREE.Vector3();
  for(const o of object.children){
    const pos=o.geometry.attributes.position;
    for(let i=0;i<pos.count;i++){
      point.fromBufferAttribute(pos,i).applyMatrix4(o.matrixWorld);
      x=Math.max(x,Math.abs(point.x));y=Math.max(y,Math.abs(point.y));
    }
  }
  const s=Math.min((w-34)/Math.max(.1,2*x),(h-35)/Math.max(.1,2*y),1.85*Math.min(w-34,h-25)/span)*zoom;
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
function toggleMode(accumulated){
  if(all===accumulated)return;
  all=accumulated;spin.identity();zoom=1;build();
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
$('single').onclick=()=>toggleMode(false);
$('accumulate').onclick=()=>toggleMode(true);
$('mesh').onchange=build;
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
