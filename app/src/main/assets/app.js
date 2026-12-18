import * as THREE from 'three';
import { OrbitControls } from 'https://cdn.jsdelivr.net/npm/three@0.170.0/examples/jsm/controls/OrbitControls.js';
import { GLTFLoader } from 'https://cdn.jsdelivr.net/npm/three@0.170.0/examples/jsm/loaders/GLTFLoader.js';
import { GLTFExporter } from 'https://cdn.jsdelivr.net/npm/three@0.170.0/examples/jsm/exporters/GLTFExporter.js';
import { TransformControls } from 'https://cdn.jsdelivr.net/npm/three@0.170.0/examples/jsm/controls/TransformControls.js';
import { mergeVertices } from 'https://cdn.jsdelivr.net/npm/three@0.170.0/examples/jsm/utils/BufferGeometryUtils.js';
import { RoundedBoxGeometry } from 'https://cdn.jsdelivr.net/npm/three@0.170.0/examples/jsm/geometries/RoundedBoxGeometry.js';
const $=s=>document.querySelector(s),stage=$('#stage'),scene=new THREE.Scene();scene.background=null;
const camera=new THREE.PerspectiveCamera(45,1,.1,100000);camera.position.set(24,18,24);
const renderer=new THREE.WebGLRenderer({antialias:true,alpha:true,preserveDrawingBuffer:true});renderer.setPixelRatio(Math.min(devicePixelRatio||1,innerWidth<650?1.25:1.6));renderer.outputColorSpace=THREE.SRGBColorSpace;renderer.toneMapping=THREE.ACESFilmicToneMapping;renderer.toneMappingExposure=1.15;stage.appendChild(renderer.domElement);
const controls=new OrbitControls(camera,renderer.domElement);controls.enableDamping=true;controls.target.set(0,.5,0);const transformControls=new TransformControls(camera,renderer.domElement);scene.add(transformControls.getHelper());let transformMode='translate';transformControls.addEventListener('dragging-changed',e=>{controls.enabled=!e.value});transformControls.addEventListener('mouseDown',pushHistory);
const hemi=new THREE.HemisphereLight(0xffffff,0x536078,1.8);scene.add(hemi);
const key=new THREE.DirectionalLight(0xffffff,2.3);key.position.set(5,8,5);scene.add(key);
const fill=new THREE.DirectionalLight(0x8e83ff,1.1);fill.position.set(-5,3,-4);scene.add(fill);
let workspaceSize=100;
let grid=new THREE.GridHelper(workspaceSize,200,0x626b82,0x353c4d);grid.position.y=-.01;scene.add(grid);
function setWorkspaceSize(size){
 workspaceSize=Number(size)||100;
 scene.remove(grid);grid.geometry.dispose();grid.material.dispose();
 const divisions=Math.max(100,Math.min(400,Math.round(workspaceSize/5)));
 grid=new THREE.GridHelper(workspaceSize,divisions,0x626b82,0x353c4d);
 grid.position.y=-.01;scene.add(grid);
 ['x','y','z'].forEach(k=>{const el=$('#pos'+k);if(el){el.min=-workspaceSize;el.max=workspaceSize}});
 camera.far=Math.max(100000,workspaceSize*100);camera.updateProjectionMatrix();
 controls.maxDistance=Math.max(5000,workspaceSize*30);
 if(selected)syncTransforms();
 toast('Рабочая область увеличена: '+workspaceSize+' × '+workspaceSize);
}
const raycaster=new THREE.Raycaster(),pointer=new THREE.Vector2();let gridStep=Number($('#gridDensity')?.value)||1,gridStartPositions=null,gridStartCenter=null;let textMode=false,whiteMode=false;let selected=null,objects=[],counter=0,toastTimer,paintMode=true,painting=false,lastPaint=null,lightIndex=0,gridMode=false,gridMesh=null,gridPoints=null,gridPlane=null,gridVertex=-1,gridDrag=false,gridOffset=new THREE.Vector3(),objectDragging=false,wireframeOn=false,sculptMode=false,sculpting=false,sculptType='inflate',sculptMesh=null,sculptPlane=new THREE.Plane(),sculptRadius=.35,mirrorSculpt=true,objectDragPlane=new THREE.Plane(),objectDragOffset=new THREE.Vector3();
const undoStack=[],redoStack=[];let restoringHistory=false,activeProjectId=null;
function captureState(){return {objects:[...objects],selected,states:objects.map(o=>({o,position:o.position.clone(),quaternion:o.quaternion.clone(),scale:o.scale.clone(),visible:o.visible,geometries:(()=>{const a=[];o.traverse(n=>{if(n.isMesh&&n.geometry?.attributes?.position)a.push({mesh:n,geometry:n.geometry.clone()})});return a})()}))}}
function pushHistory(){if(restoringHistory)return;undoStack.push(captureState());if(undoStack.length>40)undoStack.shift();redoStack.length=0;updateHistoryButtons()}
function applyState(s){restoringHistory=true;transformControls.detach();objects.forEach(o=>{if(!s.objects.includes(o))scene.remove(o)});objects=[...s.objects];objects.forEach(o=>{if(o.parent!==scene)scene.add(o)});s.states.forEach(st=>{st.o.position.copy(st.position);st.o.quaternion.copy(st.quaternion);st.o.scale.copy(st.scale);st.o.visible=st.visible;st.geometries.forEach(g=>{g.mesh.geometry.dispose();g.mesh.geometry=g.geometry.clone();g.mesh.geometry.computeVertexNormals();g.mesh.geometry.computeBoundingSphere()})});select(s.selected&&objects.includes(s.selected)?s.selected:(objects.at(-1)||null));refresh();restoringHistory=false;updateHistoryButtons()}
function undo(){if(!undoStack.length){toast('Нечего отменять');return}redoStack.push(captureState());applyState(undoStack.pop());toast('Действие отменено')}
function redo(){if(!redoStack.length){toast('Нечего повторять');return}undoStack.push(captureState());applyState(redoStack.pop());toast('Действие повторено')}
function updateHistoryButtons(){const u=$('#undoBtn'),r=$('#redoBtn');if(u)u.disabled=!undoStack.length;if(r)r.disabled=!redoStack.length}
function serializeProject(){const root=new THREE.Scene();root.name='3D Studio Project';objects.forEach(o=>root.add(o.clone(true)));return {format:'3d-studio-project',version:1,savedAt:new Date().toISOString(),scene:root.toJSON()}}
function saveProject(){try{if(!objects.length){toast('Добавь объект перед сохранением');return}const name=(prompt('Название проекта:',selected?.name||'Мой проект')||'').trim();if(!name)return;const data=serializeProject(),list=readSavedProjects(),idx=list.findIndex(p=>p.id===activeProjectId);const item={id:activeProjectId||('p'+Date.now()),name,data,updatedAt:new Date().toISOString()};if(idx>=0)list[idx]=item;else list.unshift(item);localStorage.setItem('3dstudio.projects',JSON.stringify(list));activeProjectId=item.id;refreshSavedProjects();toast('Проект «'+name+'» сохранён на устройстве')}catch(err){console.error('Project save failed',err);toast('Ошибка сохранения: '+(err.message||'неизвестно'))}}

function loadProject(data){if(data?.format!=='3d-studio-project'||!data.scene)throw new Error('Это не проект 3D Studio');const parsed=new THREE.ObjectLoader().parse(data.scene);pushHistory();transformControls.detach();objects.forEach(o=>scene.remove(o));objects=parsed.children.filter(o=>o.isObject3D);objects.forEach(o=>{scene.add(o)});counter=Math.max(counter,objects.length);select(objects.at(-1)||null);refresh();toast('Проект открыт')}
const lightPresets=[{name:'Студийный свет',hemi:1.8,key:2.3,fill:1.1,bg:'#1b1f2a'},{name:'Тёплый свет',hemi:1.25,key:2.8,fill:.35,bg:'#292019'},{name:'Контрастный',hemi:.55,key:3.6,fill:.12,bg:'#10131d'},{name:'Мягкий свет',hemi:2.6,key:1.15,fill:1.8,bg:'#252b38'},{name:'Выключить лампы',hemi:.18,key:0,fill:0,bg:'#080a10'}];
function toast(m){const t=$('#toast');t.textContent=m;t.classList.add('show');clearTimeout(toastTimer);toastTimer=setTimeout(()=>t.classList.remove('show'),2500)}

function readSavedProjects(){try{return JSON.parse(localStorage.getItem('3dstudio.projects')||'[]')}catch(e){return[]}}
function refreshSavedProjects(){const list=readSavedProjects(),grid=$('#savedProjectsGrid');if(!grid)return;grid.innerHTML='';$('#savedProjectCount').textContent=list.length+' проектов';$('#noProjects').hidden=list.length>0;list.forEach(p=>{const card=document.createElement('article');card.className='project-card';const preview=document.createElement('div');preview.className='project-preview';preview.textContent='◇';const title=document.createElement('b');title.textContent=p.name;const date=document.createElement('small');date.textContent='Изменён: '+new Date(p.updatedAt||Date.now()).toLocaleString('ru-RU');const open=document.createElement('button');open.className='primary';open.textContent='Открыть';open.addEventListener('click',()=>openSavedProject(p.id));const rename=document.createElement('button');rename.textContent='Переименовать';rename.addEventListener('click',()=>{const n=prompt('Новое название:',p.name);if(!n?.trim())return;const a=readSavedProjects(),x=a.find(v=>v.id===p.id);if(x){x.name=n.trim();localStorage.setItem('3dstudio.projects',JSON.stringify(a));refreshSavedProjects()}});const del=document.createElement('button');del.className='danger';del.textContent='Удалить';del.addEventListener('click',()=>{if(!confirm('Удалить проект «'+p.name+'»?'))return;localStorage.setItem('3dstudio.projects',JSON.stringify(readSavedProjects().filter(x=>x.id!==p.id)));refreshSavedProjects()});const actions=document.createElement('div');actions.className='project-actions';actions.append(open,rename,del);card.append(preview,title,date,actions);grid.append(card)})}
function showHomeTab(tab){document.querySelectorAll('[data-home-tab]').forEach(b=>b.classList.toggle('active',b.dataset.homeTab===tab));$('#homeProjects').hidden=tab!=='projects';$('#homeSettings').hidden=tab!=='settings'}
function enterEditor(){
 $('#homeScreen').hidden=true;$('#editorShell').hidden=false;
 // Wait until the editor has been painted and its viewport has a real size.
 requestAnimationFrame(()=>requestAnimationFrame(()=>{
  resize();
  const active=selected||objects.at(-1)||null;
  if(active)frameObject(active,false);
  else{
   controls.target.set(0,0,0);
   camera.position.set(28,22,28);
   camera.near=.1;camera.far=Math.max(2000,workspaceSize*30);
   camera.updateProjectionMatrix();camera.lookAt(controls.target);controls.update();
  }
  renderer.render(scene,camera);
 }));
}
function openSavedProject(id){const p=readSavedProjects().find(x=>x.id===id);if(!p)return;try{loadProject(p.data);activeProjectId=p.id;enterEditor()}catch(e){toast('Не удалось открыть проект: '+e.message)}}
function newProject(){if(objects.length&& !confirm('Начать новый проект? Несохранённые изменения будут потеряны.'))return;transformControls.detach();objects.forEach(o=>scene.remove(o));objects=[];select(null);refresh();undoStack.length=0;redoStack.length=0;activeProjectId=null;if($('#startWithSphere').checked)addShape('sphere');updateHistoryButtons();enterEditor();toast('Новый проект создан')}
document.querySelectorAll('[data-home-tab]').forEach(b=>b.addEventListener('click',()=>showHomeTab(b.dataset.homeTab)));
$('#homeNewProject').addEventListener('click',newProject);$('#emptyNewProject').addEventListener('click',newProject);
$('#saveSettings').addEventListener('click',()=>{const s={workspace:$('#defaultWorkspace').value,sphere:$('#startWithSphere').checked,autosave:$('#autoSaveLocal').checked};localStorage.setItem('3dstudio.settings',JSON.stringify(s));toast('Настройки сохранены')});
try{const s=JSON.parse(localStorage.getItem('3dstudio.settings')||'{}');if(s.workspace)$('#defaultWorkspace').value=s.workspace;if(s.sphere!==undefined)$('#startWithSphere').checked=s.sphere;if(s.autosave!==undefined)$('#autoSaveLocal').checked=s.autosave;$('#workspaceSize').value=$('#defaultWorkspace').value;setWorkspaceSize($('#defaultWorkspace').value)}catch(e){}
refreshSavedProjects();showHomeTab('projects');
// Always start with the regular editor layout; focus mode is temporary only.
document.body.classList.remove('focus-mode');
$('#focusView').textContent='⛶ Большой экран';

function subdivideGeometry(source,levels=1){
 let geom=source.index?source.toNonIndexed():source.clone();
 for(let level=0;level<levels;level++){
  const names=Object.keys(geom.attributes),attrs=Object.fromEntries(names.map(n=>[n,geom.attributes[n]])),buckets=new Map();
  const vertex=(arr,i)=>Object.fromEntries(names.map(n=>{const a=attrs[n],v=[];for(let k=0;k<a.itemSize;k++)v.push(a.array[i*a.itemSize+k]);return[n,v]}));
  const mid=(a,b)=>Object.fromEntries(names.map(n=>[n,a[n].map((v,k)=>(v+b[n][k])*.5)]));
  const push=(bucket,v)=>{names.forEach(n=>bucket[n].push(...v[n]))};
  const groups=geom.groups.length?geom.groups:[{start:0,count:geom.attributes.position.count,materialIndex:0}];
  for(const g of groups){let bucket=buckets.get(g.materialIndex);if(!bucket){bucket={};names.forEach(n=>bucket[n]=[]);buckets.set(g.materialIndex,bucket)}
   for(let i=g.start;i<g.start+g.count;i+=3){const a=vertex(null,i),b=vertex(null,i+1),c=vertex(null,i+2),ab=mid(a,b),bc=mid(b,c),ca=mid(c,a);[[a,ab,ca],[ab,b,bc],[ca,bc,c],[ab,bc,ca]].forEach(t=>t.forEach(v=>push(bucket,v)))}
  }
  const out=new THREE.BufferGeometry();const combined={};names.forEach(n=>combined[n]=[]);
  let offset=0;for(const [mi,b] of buckets){const count=b.position.length/(attrs.position.itemSize);names.forEach(n=>combined[n].push(...b[n]));out.addGroup(offset, count, mi);offset+=count}
  names.forEach(n=>out.setAttribute(n,new THREE.Float32BufferAttribute(combined[n],attrs[n].itemSize,attrs[n].normalized)));
  out.computeVertexNormals();out.computeBoundingSphere();geom.dispose();geom=out;
 }
 return geom;
}
function setMeshDensity(level){if(!selected){toast('Сначала выбери модель');return}pushHistory();let count=0;selected.traverse(m=>{if(!m.isMesh)return;if(!m.userData.densityBase)m.userData.densityBase=m.geometry.clone();m.geometry.dispose();m.geometry=subdivideGeometry(m.userData.densityBase,level);count++});$('#gridDensity').value='1';gridStep=1;if(gridMode)setupGridEdit();toast(level===0?'Исходная сетка':level===1?'Средняя плотность: в 4 раза больше полигонов':'Высокая плотность: в 16 раз больше полигонов');}


// Sculpting uses indexed mesh adjacency for efficient smoothing on dense meshes.
function applySculpt(hit){
 if(!sculptMesh||!hit?.point)return;
 const mesh=sculptMesh,geom=mesh.geometry,pos=geom.attributes.position;
 const localHit=mesh.worldToLocal(hit.point.clone()),normal=mesh.worldToLocal(hit.point.clone().add(hit.face.normal.clone().transformDirection(mesh.matrixWorld))).sub(localHit).normalize();
 const radius=Number($('#sculptSize').value)||.35,strength=(Number($('#sculptStrength').value)||35)/1000;
 const count=pos.count,neighbors=Array.from({length:count},()=>[]),idx=geom.index?.array;if(idx){for(let t=0;t<idx.length;t+=3){const a=idx[t],b=idx[t+1],c=idx[t+2];neighbors[a].push(b,c);neighbors[b].push(a,c);neighbors[c].push(a,b)}}
 const applyAt=(center,sign=1)=>{for(let i=0;i<count;i++){const p=new THREE.Vector3().fromBufferAttribute(pos,i),d=p.distanceTo(center);if(d>radius)continue;const fall=Math.pow(1-d/radius,2);if(sculptType==='smooth'){let sum=new THREE.Vector3(),n=0;for(const j of neighbors[i]){const q=new THREE.Vector3().fromBufferAttribute(pos,j);sum.add(q);n++}if(n){sum.multiplyScalar(1/n);p.lerp(sum,Math.min(.45,fall*.3))}}else if(sculptType==='flatten'){const planePoint=new THREE.Vector3().fromBufferAttribute(pos,i);const dist=planePoint.clone().sub(center).dot(normal);p.addScaledVector(normal,-dist*fall*.18)}else p.addScaledVector(normal,strength*fall*sign);pos.setXYZ(i,p.x,p.y,p.z)}};
 applyAt(localHit,sculptType==='deflate'?-1:1);
 if(mirrorSculpt){const mirrored=localHit.clone();mirrored.x=-mirrored.x;applyAt(mirrored,sculptType==='deflate'?-1:1)}
 pos.needsUpdate=true;geom.computeVertexNormals();geom.computeBoundingSphere();
}
function setWireframe(on){wireframeOn=on;objects.forEach(o=>o.traverse(m=>{if(!m.isMesh)return;const mats=Array.isArray(m.material)?m.material:[m.material];mats.forEach(mat=>{mat.wireframe=on;mat.needsUpdate=true})}));$('#wireframeBtn').classList.toggle('active',on);$('#wireframeBtn').textContent=on?'▦ Каркас включён':'▦ Показать каркас';}

const material=()=>new THREE.MeshStandardMaterial({color:0xffffff,roughness:.62,metalness:.02});
function generateAutoUV(mesh){const source=mesh.geometry;if(source.attributes.uv)return false;let geom=source.index?source.toNonIndexed():source.clone();const count=geom.attributes.position.count,triangles=Math.floor(count/3);if(!triangles)return false;const side=Math.ceil(Math.sqrt(triangles)),uv=new Float32Array(count*2);for(let t=0;t<triangles;t++){const col=t%side,row=Math.floor(t/side),u0=col/side,v0=row/side,u1=(col+1)/side,v1=(row+1)/side,i=t*6;uv[i]=u0;uv[i+1]=v0;uv[i+2]=u1;uv[i+3]=v0;uv[i+4]=u0;uv[i+5]=v1;}geom.setAttribute('uv',new THREE.BufferAttribute(uv,2));geom.computeVertexNormals();geom.computeBoundingSphere();mesh.geometry=geom;mesh.userData.autoUV=true;mesh.userData.paintUnsupported=false;return true;}
function makePaintable(root){const targets=[];if(root?.isMesh)targets.push(root);else root?.traverse(o=>{if(o.isMesh)targets.push(o)});targets.forEach(o=>{if(o.userData.paintMaps)return;const source=Array.isArray(o.material)?o.material:[o.material];if(!source.length)return;if(!o.geometry?.attributes?.uv){o.userData.paintUnsupported=true;return}const data=[];const mats=source.map(old=>{const mat=old.clone();const canvas=document.createElement('canvas');canvas.width=innerWidth<650?512:1024;canvas.height=innerWidth<650?512:1024;const ctx=canvas.getContext('2d',{willReadFrequently:false});ctx.fillStyle='#'+(old.color?.getHexString?.()||'ffffff');ctx.fillRect(0,0,canvas.width,canvas.height);try{const image=old.map?.image;if(image&&image.width&&image.height)ctx.drawImage(image,0,0,canvas.width,canvas.height)}catch(e){console.warn('Texture source copy skipped',e)}const tex=new THREE.CanvasTexture(canvas);tex.colorSpace=THREE.SRGBColorSpace;tex.flipY=true;tex.anisotropy=renderer.capabilities.getMaxAnisotropy();if(old.map){tex.wrapS=old.map.wrapS;tex.wrapT=old.map.wrapT;tex.offset.copy(old.map.offset);tex.repeat.copy(old.map.repeat);tex.center.copy(old.map.center);tex.rotation=old.map.rotation;tex.channel=old.map.channel}mat.map=tex;if(mat.color)mat.color.set(0xffffff);mat.needsUpdate=true;data.push({canvas,ctx,texture:tex}) ;return mat});o.material=Array.isArray(o.material)?mats:mats[0];o.userData.paintMaps=data;});}
function setModelWhite(on){if(!selected){toast('Сначала выбери модель');return}selected.traverse(m=>{if(!m.isMesh)return;if(on){if(!m.userData.whiteOriginalMaterial)m.userData.whiteOriginalMaterial=m.material;const src=m.userData.whiteOriginalMaterial;m.material=(Array.isArray(src)?src:[src]).map(old=>{const mat=old.clone();mat.map=null;if(mat.color)mat.color.set(0xffffff);mat.needsUpdate=true;return mat});if(!Array.isArray(src))m.material=m.material[0]}else if(m.userData.whiteOriginalMaterial){m.material=m.userData.whiteOriginalMaterial;delete m.userData.whiteOriginalMaterial}});whiteMode=on;$('#whiteModelBtn').textContent=on?'◐ Вернуть исходные цвета':'□ Сделать всю модель белой';toast(on?'Модель стала белой':'Исходные материалы восстановлены')}
function placeModelText(hit){
 const value=$('#modelText').value.trim();
 if(!value){toast('Сначала введи надпись');return}
 if(!hit?.point||!hit?.object){toast('Не удалось определить место для надписи');return}
 const canvas=document.createElement('canvas');canvas.width=1200;canvas.height=320;
 const ctx=canvas.getContext('2d');ctx.clearRect(0,0,canvas.width,canvas.height);
 ctx.fillStyle='rgba(12,16,27,.82)';ctx.beginPath();ctx.roundRect(18,18,1164,284,48);ctx.fill();
 ctx.font='bold 150px Arial';ctx.textAlign='center';ctx.textBaseline='middle';ctx.lineJoin='round';
 ctx.strokeStyle='rgba(0,0,0,.95)';ctx.lineWidth=18;ctx.strokeText(value,600,160,1080);
 ctx.fillStyle=$('#textColor').value;ctx.fillText(value,600,160,1080);
 const texture=new THREE.CanvasTexture(canvas);texture.colorSpace=THREE.SRGBColorSpace;texture.needsUpdate=true;
 const bounds=new THREE.Box3().setFromObject(hit.object),sphere=bounds.getBoundingSphere(new THREE.Sphere());
 const radius=Math.max(.1,sphere.radius||.1),width=Math.max(radius*.38,Math.min(radius*1.15,value.length*radius*.12)),height=width*(320/1200);
 const material=new THREE.SpriteMaterial({map:texture,transparent:true,depthTest:false,depthWrite:false,sizeAttenuation:true});
 const label=new THREE.Sprite(material);label.scale.set(width,height,1);
 const towardCamera=camera.getWorldDirection(new THREE.Vector3()).negate();
 const initialTextScale=(Number($('#textSize')?.value)||100)/100;
 label.scale.set(width*initialTextScale,height*initialTextScale,1);
 label.userData.baseTextScale={x:width,y:height};label.userData.textScale=initialTextScale;
 label.position.copy(hit.point).addScaledVector(towardCamera,Math.max(.015,radius*.025));
 label.renderOrder=999;label.frustumCulled=false;label.name='Надпись: '+value;label.userData.isTextOverlay=true;
 scene.add(label);objects.push(label);select(label);refresh();
 textMode=false;$('#textModeBtn').classList.remove('active');$('#textModeBtn').textContent='Текст на модели';
 toast('Надпись добавлена — она видна поверх модели');
}
function addShape(type){
 pushHistory();let geo,name,m;
 const extrude=(shape,depth=.28)=>new THREE.ExtrudeGeometry(shape,{depth,bevelEnabled:true,bevelSegments:3,steps:1,bevelSize:.06,bevelThickness:.06,curveSegments:16});
 switch(type){
 case'box':geo=new THREE.BoxGeometry(1.5,1.5,1.5,8,8,8);name='Куб';break;
 case'parallelepiped':geo=new THREE.BoxGeometry(1.9,1.25,1.1,8,6,6);name='Параллелепипед';break;
 case'roundedBox':geo=new RoundedBoxGeometry(1.5,1.5,1.5,5,.16);name='Скруглённый куб';break;
 case'sphere':geo=new THREE.SphereGeometry(.85,64,48);name='Сфера';break;
 case'hemisphere':geo=new THREE.SphereGeometry(.9,48,24,0,Math.PI*2,0,Math.PI/2);name='Полусфера';break;
 case'cylinder':geo=new THREE.CylinderGeometry(.7,.7,1.6,48,12);name='Цилиндр';break;
 case'cone':geo=new THREE.ConeGeometry(.85,1.7,48,12);name='Конус';break;
 case'pyramid':geo=new THREE.ConeGeometry(.95,1.6,4,1);name='Пирамида';break;
 case'triPrism':geo=new THREE.CylinderGeometry(.9,.9,1.5,3,1);name='Треугольная призма';break;
 case'torus':geo=new THREE.TorusGeometry(.7,.22,24,64);name='Кольцо';break;
 case'ring':geo=new THREE.TorusGeometry(.78,.09,20,80);name='Тонкое кольцо';break;
 case'torusKnot':geo=new THREE.TorusKnotGeometry(.55,.18,128,20);name='Узел';break;
 case'icosahedron':geo=new THREE.IcosahedronGeometry(.9,3);name='Многогранник';break;
 case'plane':geo=new THREE.PlaneGeometry(1.8,1.8,12,12);name='Плоскость';break;
 case'capsule':geo=new THREE.CapsuleGeometry(.48,.8,8,24);name='Капсула';break;
 case'tetrahedron':geo=new THREE.TetrahedronGeometry(.95,2);name='Тетраэдр';break;
 case'octahedron':geo=new THREE.OctahedronGeometry(.95,2);name='Октаэдр';break;
 case'dodecahedron':geo=new THREE.DodecahedronGeometry(.85,2);name='Додекаэдр';break;
 case'disk':geo=new THREE.CircleGeometry(.9,64);name='Диск';break;
 case'star':{const s=new THREE.Shape();for(let i=0;i<10;i++){const a=-Math.PI/2+i*Math.PI/5,r=i%2?.38:.95,x=Math.cos(a)*r,y=Math.sin(a)*r;i?s.lineTo(x,y):s.moveTo(x,y)}s.closePath();geo=extrude(s,.22);name='Звезда';break}
 case'heart':{const s=new THREE.Shape();s.moveTo(0,-.78);s.bezierCurveTo(-1.25,-.05,-.8,1.05,0,.55);s.bezierCurveTo(.8,1.05,1.25,-.05,0,-.78);geo=extrude(s,.22);name='Сердце';break}
 case'gear':{const s=new THREE.Shape();for(let i=0;i<48;i++){const a=i*Math.PI/24,r=i%4<2?1:.78,x=Math.cos(a)*r,y=Math.sin(a)*r;i?s.lineTo(x,y):s.moveTo(x,y)}s.closePath();const h=new THREE.Path();h.absarc(0,0,.28,0,Math.PI*2,true);s.holes.push(h);geo=extrude(s,.2);name='Шестерёнка';break}
 case'vase':geo=new THREE.LatheGeometry([new THREE.Vector2(.15,-.85),new THREE.Vector2(.48,-.7),new THREE.Vector2(.72,-.2),new THREE.Vector2(.58,.25),new THREE.Vector2(.3,.58),new THREE.Vector2(.34,.85)],48);name='Ваза';break;
 case'tube':{const c=new THREE.CatmullRomCurve3([new THREE.Vector3(-.8,-.5,0),new THREE.Vector3(-.4,.6,0),new THREE.Vector3(.3,.6,0),new THREE.Vector3(.8,-.5,.2)]);geo=new THREE.TubeGeometry(c,64,.14,16,false);name='Изогнутая труба';break}
 case'spring':{const pts=[];for(let i=0;i<=160;i++){const t=i/160*Math.PI*6;pts.push(new THREE.Vector3(Math.cos(t)*.48,(i/160-.5)*1.6,Math.sin(t)*.48))}geo=new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts),240,.075,10,false);name='Пружина';break}
 case'stairs':{m=new THREE.Group();for(let i=0;i<5;i++){const h=.28*(i+1),step=new THREE.Mesh(new THREE.BoxGeometry(1.5,h,.42),material());step.position.set(0,-.7+h/2,-.82+i*.4);m.add(step)}name='Лестница';break}
 default:geo=new THREE.BoxGeometry(1.5,1.5,1.5,8,8,8);name='Куб';
 }
 if(!m)m=new THREE.Mesh(geo,material());
 m.position.set(0,objects.length*.15,0);m.name=name+' '+(++counter);m.userData.editable=true;scene.add(m);objects.push(m);select(m);refresh();toast(name+' добавлен — можно рисовать')
}
function select(o){selected=o;if($('#textSize')&&o?.userData?.isTextOverlay){$('#textSize').value=Math.round((o.userData.textScale||1)*100);$('#textSizeValue').textContent=$('#textSize').value+'%'}$('#emptyState').hidden=!!o;$('#properties').hidden=!o;if(o){$('#objectName').textContent=o.name||'Модель';syncTransforms();if(!gridMode){transformControls.attach(o);transformControls.setMode(transformMode)}}else transformControls.detach();clearGridEdit();refresh()}
function setTransformMode(mode){transformMode=mode;if(gridMode){gridMode=false;$('#gridToggle').classList.remove('active');$('#gridToggle').textContent='▦ Редактировать сетку';clearGridEdit()}paintMode=false;$('#paintToggle').classList.remove('active');$('#paintToggle').textContent='✎ Включить кисть';$('#hint').textContent='ПЕРЕТАСКИВАЙ ЦВЕТНЫЕ ОСИ ДЛЯ ИЗМЕНЕНИЯ ОБЪЕКТА';document.querySelectorAll('[data-transform]').forEach(b=>b.classList.toggle('active',b.dataset.transform===mode));if(selected){transformControls.attach(selected);transformControls.setMode(mode)}toast(mode==='translate'?'Перемещение: тяни оси X, Y, Z':mode==='rotate'?'Вращение: тяни цветные дуги':'Масштаб: тяни оси или центр')}
function syncTransforms(){if(!selected)return;['x','y','z'].forEach(k=>{const el=$('#pos'+k);if(el)el.value=selected.position[k].toFixed(2)});const s=$('#scaleAll');if(s)s.value=selected.scale.x.toFixed(2);const sv=$('#scaleValue');if(sv)sv.textContent=selected.scale.x.toFixed(2)+'×'}
function refresh(){$('#objectCount').textContent=objects.length+' объектов';const l=$('#objectList');l.replaceChildren();objects.forEach(o=>{const b=document.createElement('button');b.textContent='◇ '+(o.name||'Модель');b.className=o===selected?'active':'';b.addEventListener('click',()=>select(o));l.appendChild(b)})}
function resize(){const w=Math.max(1,stage.clientWidth),h=Math.max(1,stage.clientHeight);camera.aspect=w/h;camera.updateProjectionMatrix();renderer.setSize(w,h)}new ResizeObserver(resize).observe(stage);resize();
function frameObject(o,showToast=true){if(!o){if(showToast)toast('Сначала загрузи или выбери модель');return}o.updateWorldMatrix(true,true);const box=new THREE.Box3().setFromObject(o);if(box.isEmpty()){if(showToast)toast('Не удалось определить размеры модели');return}const sphere=box.getBoundingSphere(new THREE.Sphere());const radius=Math.max(sphere.radius,.05);controls.target.copy(sphere.center);const vFov=THREE.MathUtils.degToRad(camera.fov),hFov=2*Math.atan(Math.tan(vFov/2)*Math.max(camera.aspect,.15));const limitingFov=Math.max(.12,Math.min(vFov,hFov));const distance=(radius/Math.sin(limitingFov/2))*4.0;const direction=new THREE.Vector3(1,.62,1).normalize();camera.position.copy(sphere.center).addScaledVector(direction,distance);camera.near=Math.max(.001,distance/2000);camera.far=Math.max(2000,distance*30);camera.updateProjectionMatrix();controls.minDistance=Math.max(.05,radius*.08);controls.maxDistance=Math.max(1000,distance*12);controls.update();if(showToast)toast('Вся модель помещена в рабочую область')}
function hitAt(e,paintAll=false){const r=renderer.domElement.getBoundingClientRect();if(!r.width||!r.height)return null;pointer.x=((e.clientX-r.left)/r.width)*2-1;pointer.y=-((e.clientY-r.top)/r.height)*2+1;raycaster.setFromCamera(pointer,camera);const targets=paintAll?objects:(selected?[selected]:objects);const hits=raycaster.intersectObjects(targets,true);return hits.find(h=>h.object?.isMesh&&h.object.visible)||null}
function paintHit(hit,first=false){if(!hit?.uv)return;const mesh=hit.object;if(!mesh.userData.paintMaps)makePaintable(mesh);if(!mesh.userData.paintMaps){toast('Эта часть модели не имеет UV-развёртки для раскраски');return;}const idx=hit.face?.materialIndex||0,entry=mesh.userData.paintMaps[idx]||mesh.userData.paintMaps[0];if(!entry)return;const x=hit.uv.x*entry.canvas.width,y=(1-hit.uv.y)*entry.canvas.height,ctx=entry.ctx;ctx.lineCap='round';ctx.lineJoin='round';ctx.strokeStyle=$('#color').value;ctx.fillStyle=$('#color').value;const size=Number($('#brushSize').value)*2.2,mode=$('#paintMethod').value;if(mode==='fill'){if(first){ctx.save();ctx.globalCompositeOperation='source-over';ctx.fillStyle=$('#color').value;ctx.fillRect(0,0,entry.canvas.width,entry.canvas.height);ctx.restore()}entry.texture.needsUpdate=true;lastPaint={entry,x,y};return}if(mode==='eraser'){ctx.save();ctx.globalCompositeOperation='destination-out'}if(mode==='spray'){ctx.fillStyle=$('#color').value;const radius=size*1.8;for(let i=0;i<30;i++){const a=Math.random()*Math.PI*2,r=Math.random()*radius;ctx.globalAlpha=.25+Math.random()*.65;ctx.beginPath();ctx.arc(x+Math.cos(a)*r,y+Math.sin(a)*r,Math.max(1,size*.045),0,Math.PI*2);ctx.fill()}ctx.globalAlpha=1}else if(first||!lastPaint||lastPaint.entry!==entry){ctx.beginPath();ctx.arc(x,y,size/2,0,Math.PI*2);ctx.fill()}else{ctx.beginPath();ctx.moveTo(lastPaint.x,lastPaint.y);ctx.lineTo(x,y);ctx.lineWidth=size;ctx.stroke()}if(mode==='eraser')ctx.restore();entry.texture.needsUpdate=true;lastPaint={entry,x,y};}
renderer.domElement.addEventListener('pointerdown',e=>{if(transformControls.dragging)return;if(gridMode&&selected){if(beginGridDrag(e)){e.preventDefault();controls.enabled=false;renderer.domElement.setPointerCapture(e.pointerId);return}}if(sculptMode&&selected){const h=hitAt(e);if(h){let m=h.object;if(!m.isMesh)return;pushHistory();sculptMesh=m.geometry.index?m:(m);if(!m.geometry.index)m.geometry=mergeVertices(m.geometry);sculptPlane.setFromNormalAndCoplanarPoint(camera.getWorldDirection(new THREE.Vector3()),h.point);sculpting=true;controls.enabled=false;renderer.domElement.setPointerCapture(e.pointerId);applySculpt(h);return}}if(textMode){const h=hitAt(e,true);if(h){placeModelText(h);e.preventDefault()}else toast('Коснись поверхности модели, чтобы поставить надпись');return}if(paintMode){let h=hitAt(e,true);if(!h){toast('Коснись поверхности модели');return}if(!selected||!selected.getObjectById(h.object.id)){let root=h.object;while(root.parent&&root.parent!==scene)root=root.parent;select(root)}if(!h.object.geometry?.attributes?.uv){generateAutoUV(h.object);h=hitAt(e,true)||h}makePaintable(h.object);if(!h.uv){toast('Не удалось получить UV-координаты этой детали');return}if(!h.object.userData.paintMaps){toast('Не удалось подготовить поверхность для рисования');return}painting=true;controls.enabled=false;renderer.domElement.setPointerCapture(e.pointerId);lastPaint=null;paintHit(h,true);return}const h=hitAt(e);if(h){let o=h.object;while(o.parent&&o.parent!==scene)o=o.parent;pushHistory();select(o);const normal=camera.getWorldDirection(new THREE.Vector3());objectDragPlane.setFromNormalAndCoplanarPoint(normal,h.point);objectDragOffset.copy(o.position).sub(h.point);objectDragging=true;controls.enabled=false;renderer.domElement.setPointerCapture(e.pointerId)}});
renderer.domElement.addEventListener('pointermove',e=>{if(gridDrag){moveGridVertex(e);return}if(sculpting){const h=hitAt(e);if(h)applySculpt(h);return}if(objectDragging){const r=renderer.domElement.getBoundingClientRect();pointer.x=((e.clientX-r.left)/r.width)*2-1;pointer.y=-((e.clientY-r.top)/r.height)*2+1;raycaster.setFromCamera(pointer,camera);const p=new THREE.Vector3();if(selected&&raycaster.ray.intersectPlane(objectDragPlane,p)){selected.position.copy(p.add(objectDragOffset));syncTransforms()}return}if(!painting)return;const h=hitAt(e,true);if(h)paintHit(h,false);else lastPaint=null});
function stopPaint(){painting=false;lastPaint=null;gridDrag=false;objectDragging=false;sculpting=false;controls.enabled=true}renderer.domElement.addEventListener('pointerup',stopPaint);renderer.domElement.addEventListener('pointercancel',stopPaint);renderer.domElement.addEventListener('lostpointercapture',stopPaint);
$('#whiteModelBtn').addEventListener('click',()=>setModelWhite(!whiteMode));
// Material editor: live preview and reusable physical material presets.
function eachSelectedMaterial(fn){if(!selected){toast('Сначала выбери модель');return false}let n=0;selected.traverse(o=>{if(!o.isMesh)return;const arr=Array.isArray(o.material)?o.material:[o.material];arr.forEach((m,i)=>{if(!m)return;const next=fn(m,o,i)||m;if(Array.isArray(o.material))o.material[i]=next;else o.material=next;n++})});if(!n)toast('В выбранном объекте нет поверхности для материала');return n>0}
function applyMaterialSettings(showToast=true){
 const color=$('#materialColor').value,rough=Number($('#roughness').value),metal=Number($('#metalness').value),opacity=Number($('#materialOpacity').value)/100,wire=$('#materialWireframe').checked;
 const emissive=$('#emissiveColor').value,glow=Number($('#emissiveIntensity').value),coat=Number($('#clearcoat').value),trans=Number($('#transmission').value);
 const ok=eachSelectedMaterial(m=>{const p=m.isMeshPhysicalMaterial?m:new THREE.MeshPhysicalMaterial().copy(m);p.color.set(color);p.roughness=rough;p.metalness=metal;p.transparent=opacity<1||trans>0;p.opacity=opacity;p.depthWrite=opacity>=1&&trans===0;p.wireframe=wire;p.emissive.set(emissive);p.emissiveIntensity=glow;p.clearcoat=coat;p.transmission=trans;p.thickness=trans>0?.6:0;p.needsUpdate=true;return p});
 if(ok&&showToast)toast('Настройки материала применены');
}
const materialPresets={plastic:{color:'#4f8cff',rough:.28,metal:.05,opacity:100,emissive:'#000000',glow:0,coat:.35,trans:0},metal:{color:'#c5ced8',rough:.18,metal:1,opacity:100,emissive:'#000000',glow:0,coat:.15,trans:0},matte:{color:'#d7d7d7',rough:.92,metal:0,opacity:100,emissive:'#000000',glow:0,coat:0,trans:0},glass:{color:'#b9eaff',rough:.06,metal:0,opacity:100,emissive:'#000000',glow:0,coat:.8,trans:.92},wood:{color:'#9b6337',rough:.78,metal:0,opacity:100,emissive:'#000000',glow:0,coat:0,trans:0},rubber:{color:'#292b30',rough:1,metal:0,opacity:100,emissive:'#000000',glow:0,coat:0,trans:0},gold:{color:'#ffd15a',rough:.2,metal:1,opacity:100,emissive:'#000000',glow:0,coat:.6,trans:0},glow:{color:'#ffffff',rough:.35,metal:0,opacity:100,emissive:'#42dfff',glow:2.2,coat:.15,trans:0}};
function syncMaterialLabels(){$('#roughnessValue').textContent=Number($('#roughness').value).toFixed(2);$('#metalnessValue').textContent=Number($('#metalness').value).toFixed(2);$('#opacityValue').textContent=$('#materialOpacity').value+'%';$('#emissiveIntensityValue').textContent=Number($('#emissiveIntensity').value).toFixed(1);$('#clearcoatValue').textContent=Number($('#clearcoat').value).toFixed(2);$('#transmissionValue').textContent=Math.round(Number($('#transmission').value)*100)+'%'}
function readMaterialControls(){const p={color:$('#materialColor').value,rough:Number($('#roughness').value),metal:Number($('#metalness').value),opacity:Number($('#materialOpacity').value),emissive:$('#emissiveColor').value,glow:Number($('#emissiveIntensity').value),coat:Number($('#clearcoat').value),trans:Number($('#transmission').value)};return p}
function updateMaterialLive(){syncMaterialLabels();$('#materialPreset').value='custom';if(selected)applyMaterialSettings(false)}
$('#materialPreset').addEventListener('change',e=>{const p=materialPresets[e.target.value];if(!p)return;$('#materialColor').value=p.color;$('#roughness').value=p.rough;$('#metalness').value=p.metal;$('#materialOpacity').value=p.opacity;$('#emissiveColor').value=p.emissive;$('#emissiveIntensity').value=p.glow;$('#clearcoat').value=p.coat;$('#transmission').value=p.trans;syncMaterialLabels();applyMaterialSettings()});
['materialColor','roughness','metalness','materialOpacity','materialWireframe','emissiveColor','emissiveIntensity','clearcoat','transmission'].forEach(id=>$('#'+id).addEventListener('input',updateMaterialLive));
$('#applyMaterial').addEventListener('click',()=>applyMaterialSettings());
syncMaterialLabels();

$('#textSize').addEventListener('input',e=>{const value=Number(e.target.value)||100;$('#textSizeValue').textContent=value+'%';if(selected?.userData?.isTextOverlay&&selected.userData.baseTextScale){const k=value/100;selected.userData.textScale=k;selected.scale.set(selected.userData.baseTextScale.x*k,selected.userData.baseTextScale.y*k,1)}});$('#textModeBtn').addEventListener('click',()=>{textMode=!textMode;paintMode=false;$('#paintToggle').classList.remove('active');$('#paintToggle').textContent='✎ Включить кисть';$('#textModeBtn').classList.toggle('active',textMode);$('#hint').textContent=textMode?'КОСНИСЬ МОДЕЛИ, ЧТОБЫ РАЗМЕСТИТЬ НАДПИСЬ':'РЕЖИМ ТЕКСТА ВЫКЛЮЧЕН';toast(textMode?'Режим надписей: коснись поверхности':'Режим надписей выключен')});$('#paintToggle').addEventListener('click',()=>{textMode=false;$('#textModeBtn').classList.remove('active');paintMode=!paintMode;$('#paintToggle').classList.toggle('active',paintMode);$('#paintToggle').textContent=paintMode?'✎ Кисть включена':'✎ Включить кисть';$('#hint').textContent=paintMode?'РИСУЙ ПРЯМО СЕЙЧАС · ДЖОЙСТИК ПОВОРАЧИВАЕТ ВИД':'ПОВОРАЧИВАЙ МОДЕЛЬ ИЛИ ВКЛЮЧИ КИСТЬ';toast(paintMode?'Режим рисования включён':'Режим рисования выключен')});
$('#brushSize').addEventListener('input',e=>$('#brushValue').textContent=e.target.value+' px');
document.querySelectorAll('[data-shape]').forEach(b=>b.addEventListener('click',()=>addShape(b.dataset.shape)));document.querySelectorAll('[data-transform]').forEach(b=>b.addEventListener('click',()=>setTransformMode(b.dataset.transform)));
const palette=['#ff3b30','#ff6b35','#ff9500','#ffcc00','#d4e157','#7ed957','#34c759','#00c7a7','#00b8d9','#32ade6','#0a84ff','#4263eb','#5856d6','#7c6cff','#af52de','#ff2d9a','#ff5c8a','#a2845e','#8e8e93','#ffffff','#c7c7cc','#636366','#303036','#111111'];const pal=$('#colorPalette');const expandedPalette=[];for(let h=0;h<360;h+=15){for(const l of [38,50,62,74]){const c='hsl('+h+' 88% '+l+'%)';expandedPalette.push(c)}}for(const l of [8,18,28,42,58,72,84,94])expandedPalette.push('hsl(0 0% '+l+'%)');[...palette,...expandedPalette].forEach(c=>{const b=document.createElement('button');b.style.background=c;b.title=c;b.setAttribute('aria-label','Цвет '+c);b.addEventListener('click',()=>{const cv=document.createElement('canvas'),ctx=cv.getContext('2d');ctx.fillStyle=c;ctx.fillRect(0,0,1,1);const d=ctx.getImageData(0,0,1,1).data;$('#color').value='#'+[...d].slice(0,3).map(v=>v.toString(16).padStart(2,'0')).join('')});pal.appendChild(b)});
$('#lightMode').addEventListener('click',()=>{lightIndex=(lightIndex+1)%lightPresets.length;const p=lightPresets[lightIndex];hemi.intensity=p.hemi;key.intensity=p.key;fill.intensity=p.fill;document.querySelector('.viewport').style.background='radial-gradient(ellipse at 50% 43%,'+p.bg+' 0,#171b25 75%)';$('#lightMode').textContent='☀ '+p.name;toast('Освещение: '+p.name)});
['x','y','z'].forEach(k=>{const el=$('#pos'+k);el.addEventListener('pointerdown',pushHistory);el.addEventListener('input',e=>{if(selected){selected.position[k]=Number(e.target.value);}})});$('#scaleAll').addEventListener('pointerdown',pushHistory);$('#scaleAll').addEventListener('input',e=>{if(selected){const v=Number(e.target.value);selected.scale.setScalar(v);$('#scaleValue').textContent=v.toFixed(2)+'×'}});
$('#gridToggle').addEventListener('click',()=>{if(!selected){toast('Сначала выбери фигуру');return}gridMode=!gridMode;paintMode=false;$('#paintToggle').classList.remove('active');$('#paintToggle').textContent='✎ Включить кисть';$('#gridToggle').classList.toggle('active',gridMode);$('#gridToggle').textContent=gridMode?'▦ Сетка включена':'▦ Редактировать сетку';if(gridMode)setupGridEdit();else clearGridEdit();toast(gridMode?'Сетка включена: перетаскивай точки':'Редактирование сетки выключено')});
function setupGridEdit(){clearGridEdit();transformControls.detach();let mesh=null;selected.traverse(o=>{if(!mesh&&o.isMesh&&o.geometry?.attributes?.position)mesh=o});if(!mesh){toast('У этой модели нет редактируемой сетки');gridMode=false;return}gridMesh=mesh;mesh.geometry=mergeVertices(mesh.geometry);mesh.geometry.computeVertexNormals();const pos=mesh.geometry.attributes.position;const pts=new THREE.BufferGeometry();const visible=[];for(let i=0;i<pos.count;i+=gridStep)visible.push(pos.getX(i),pos.getY(i),pos.getZ(i));pts.setAttribute('position',new THREE.Float32BufferAttribute(visible,3));const mat=new THREE.PointsMaterial({color:0xffdf62,size:9,sizeAttenuation:false,depthTest:false});gridPoints=new THREE.Points(pts,mat);gridPoints.renderOrder=10;mesh.add(gridPoints);gridPlane=new THREE.Plane();gridStartPositions=null;gridStartCenter=null;}
function clearGridEdit(){if(gridPoints&&gridMesh)gridMesh.remove(gridPoints);gridPoints=null;gridMesh=null;gridVertex=-1;gridDrag=false;if(selected&&!gridMode&&transformControls)transformControls.attach(selected);}
function beginGridDrag(e){if(!gridMesh)setupGridEdit();if(!gridMesh)return false;const pos=gridMesh.geometry.attributes.position;let best=-1,bestD=26;const r=renderer.domElement.getBoundingClientRect();for(let i=0;i<pos.count;i+=gridStep){const p=new THREE.Vector3().fromBufferAttribute(pos,i);gridMesh.localToWorld(p);p.project(camera);const sx=(p.x+1)*.5*r.width+r.left,sy=(1-p.y)*.5*r.height+r.top,d=Math.hypot(sx-e.clientX,sy-e.clientY);if(d<bestD){bestD=d;best=i}}if(best<0)return false;pushHistory();gridVertex=best;gridStartPositions=pos.array.slice();gridStartCenter=new THREE.Vector3().fromBufferAttribute(pos,best);const local=gridStartCenter.clone();const world=gridMesh.localToWorld(local.clone());const normal=camera.getWorldDirection(new THREE.Vector3());gridPlane.setFromNormalAndCoplanarPoint(normal,world);gridDrag=true;return true;}
function moveGridVertex(e){if(!gridMesh||gridVertex<0)return;const r=renderer.domElement.getBoundingClientRect();pointer.x=((e.clientX-r.left)/r.width)*2-1;pointer.y=-((e.clientY-r.top)/r.height)*2+1;raycaster.setFromCamera(pointer,camera);const hit=new THREE.Vector3();if(!raycaster.ray.intersectPlane(gridPlane,hit))return;const local=gridMesh.worldToLocal(hit);const pos=gridMesh.geometry.attributes.position;
const dx=local.x-gridStartCenter.x,dy=local.y-gridStartCenter.y,dz=local.z-gridStartCenter.z;
const soft=$('#proportionalEdit').checked,radius=Number($('#proportionalRadius').value)||1;
for(let i=0;i<pos.count;i++){
 const ox=gridStartPositions[i*3],oy=gridStartPositions[i*3+1],oz=gridStartPositions[i*3+2];
 let weight=0;
 if(i===gridVertex)weight=1;
 else if(soft){const d=Math.hypot(ox-gridStartCenter.x,oy-gridStartCenter.y,oz-gridStartCenter.z);if(d<radius){const t=Math.max(0,1-d/radius);weight=t*t*(3-2*t)}}
 if(weight>0)pos.setXYZ(i,ox+dx*weight,oy+dy*weight,oz+dz*weight);
}
pos.needsUpdate=true;gridMesh.geometry.computeVertexNormals();gridMesh.geometry.computeBoundingSphere();if(gridPoints){const visible=[];for(let i=0;i<pos.count;i+=gridStep)visible.push(pos.getX(i),pos.getY(i),pos.getZ(i));gridPoints.geometry.setAttribute('position',new THREE.Float32BufferAttribute(visible,3))}}

$('#workspaceSize').addEventListener('change',e=>setWorkspaceSize(e.target.value));
$('#proportionalRadius').addEventListener('input',e=>{$('#proportionalRadiusValue').textContent=Number(e.target.value).toFixed(1)});
$('#gridDensity').addEventListener('change',e=>{gridStep=Number(e.target.value)||1;if(gridMode&&selected){setupGridEdit();toast(gridStep===1?'Мелкая сетка: все вершины':gridStep===2?'Средняя сетка: через одну вершину':'Крупная сетка: редкие вершины')}});
$('#wireframeBtn').addEventListener('click',()=>setWireframe(!wireframeOn));$('#sculptToggle').addEventListener('click',()=>{sculptMode=!sculptMode;paintMode=false;gridMode=false;clearGridEdit();transformControls.detach();$('#paintToggle').classList.remove('active');$('#gridToggle').classList.remove('active');$('#sculptToggle').classList.toggle('active',sculptMode);$('#sculptToggle').textContent=sculptMode?'✥ Скульптинг включён':'✥ Скульптинг';toast(sculptMode?'Касайся модели и веди пальцем':'Скульптинг выключен')});$('#sculptType').addEventListener('change',e=>{sculptType=e.target.value});$('#mirrorSculpt').addEventListener('change',e=>{mirrorSculpt=e.target.checked});$('#meshDensity').addEventListener('change',e=>setMeshDensity(Number(e.target.value)||0));
$('#autoUVBtn').addEventListener('click',()=>{if(!selected){toast('Сначала выбери модель');return}let total=0,created=0;selected.traverse(m=>{if(!m.isMesh)return;total++;if(!m.geometry?.attributes?.uv&&generateAutoUV(m))created++;m.userData.paintMaps=null;m.userData.paintUnsupported=false;});makePaintable(selected);const ready=[];selected.traverse(m=>{if(m.isMesh&&m.userData.paintMaps)ready.push(m)});toast(created?'Авто UV создано для '+created+' деталей. Можно раскрашивать':'UV проверена: готово деталей '+ready.length+' из '+total);});
$('#duplicateBtn').addEventListener('click',()=>{if(!selected){toast('Сначала выбери объект');return}pushHistory();const copy=selected.clone(true);copy.name=(selected.name||'Объект')+' копия';copy.position.x+=.5;scene.add(copy);objects.push(copy);select(copy);refresh();toast('Объект дублирован')});
$('#visibilityBtn').addEventListener('click',()=>{if(!selected){toast('Сначала выбери объект');return}pushHistory();selected.visible=!selected.visible;$('#visibilityBtn').textContent=selected.visible?'◉ Скрыть объект':'◎ Показать объект';toast(selected.visible?'Объект показан':'Объект скрыт')});

$('#deleteBtn').addEventListener('click',()=>{if(!selected){toast('Сначала выбери объект');return}pushHistory();scene.remove(selected);objects=objects.filter(o=>o!==selected);select(null);refresh();toast('Объект удалён')});
$('#resetView').addEventListener('click',()=>frameObject(selected||objects.at(-1)));$('#fitView').addEventListener('click',()=>frameObject(selected||objects.at(-1)));$('#fitViewFloating').addEventListener('click',()=>frameObject(selected||objects.at(-1)));$('#focusView').addEventListener('click',()=>{
 const focused=document.body.classList.toggle('focus-mode');
 $('#focusView').textContent=focused?'↙ Панели':'⛶ Большой экран';
 // Let CSS grid settle before measuring the canvas. Do not reframe the
 // camera on exit: changing layout must not change the user's view.
 requestAnimationFrame(()=>requestAnimationFrame(()=>{
  resize();
  controls.update();
  renderer.setSize(Math.max(1,stage.clientWidth),Math.max(1,stage.clientHeight),false);
  renderer.domElement.style.pointerEvents='auto';
  renderer.render(scene,camera);
 }));
});$('#paintMethod').addEventListener('change',e=>toast('Способ раскраски: '+e.target.selectedOptions[0].text));
const loader=new GLTFLoader();$('#importBtn').addEventListener('click',()=>$('#fileInput').click());$('#saveProjectBtn').addEventListener('click',saveProject);$('#undoBtn').addEventListener('click',undo);$('#redoBtn').addEventListener('click',redo);
$('#fileInput').addEventListener('change',e=>{const f=e.target.files?.[0];if(!f)return;if(!/\.(glb|gltf|json)$/i.test(f.name)){toast('Выбери файл .glb, .gltf или .json');e.target.value='';return}if(/\.json$/i.test(f.name)){f.text().then(t=>loadProject(JSON.parse(t))).catch(err=>{console.error(err);toast('Не удалось открыть проект: '+(err.message||''))});e.target.value='';return}const u=URL.createObjectURL(f);loader.load(u,g=>{const root=g.scene;root.name=f.name.replace(/\.(glb|gltf)$/i,'');scene.add(root);makePaintable(root);pushHistory();objects.push(root);select(root);refresh();URL.revokeObjectURL(u);frameObject(root);toast('Модель загружена и вписана в окно')},undefined,err=>{console.error(err);URL.revokeObjectURL(u);toast('Не удалось открыть модель. Проверь, что файл GLB исправен.')});e.target.value=''});
function exportScene(){if(!objects.length){toast('Сцена пустая');return}const ex=new GLTFExporter(),root=new THREE.Scene();objects.forEach(o=>root.add(o.clone(true)));ex.parse(root,result=>{if(result instanceof ArrayBuffer&&window.AndroidBridge){const bytes=new Uint8Array(result);let bin='';for(let i=0;i<bytes.length;i+=0x8000)bin+=String.fromCharCode(...bytes.subarray(i,i+0x8000));window.AndroidBridge.saveFile('3d-studio-model.glb',btoa(bin))}else{const blob=result instanceof ArrayBuffer?new Blob([result],{type:'model/gltf-binary'}):new Blob([JSON.stringify(result)],{type:'model/gltf+json'});const a=document.createElement('a');a.href=URL.createObjectURL(blob);a.download='3d-studio-model.glb';a.click();setTimeout(()=>URL.revokeObjectURL(a.href),1500);toast('Экспорт начат')}},err=>{console.error(err);toast('Ошибка экспорта')},{binary:true})}
$('#exportBtn').addEventListener('click',exportScene);$('#updateBtn').addEventListener('click',()=>window.AndroidBridge?window.AndroidBridge.checkForUpdates():toast('Обновление доступно в приложении'));
window.exportFinished=ok=>toast(ok?'Файл сохранён в Загрузки':'Ошибка сохранения');window.onUpdateResult=(ok,m)=>toast(m);
// Virtual joystick rotates the camera around the model without interrupting painting.
const joy=$('#joystick'),knob=$('#joyKnob');let joyPointer=null;
function moveJoy(e){const r=joy.getBoundingClientRect(),cx=r.left+r.width/2,cy=r.top+r.height/2,dx=e.clientX-cx,dy=e.clientY-cy,lim=r.width*.31,len=Math.hypot(dx,dy)||1,k=Math.min(1,lim/len),x=dx*k,y=dy*k;knob.style.transform='translate('+x+'px,'+y+'px)';const sph=new THREE.Spherical().setFromVector3(camera.position.clone().sub(controls.target));sph.theta-=x/lim*.075;sph.phi+=y/lim*.06;sph.phi=THREE.MathUtils.clamp(sph.phi,.12,Math.PI-.12);camera.position.copy(controls.target).add(new THREE.Vector3().setFromSpherical(sph));camera.lookAt(controls.target);controls.update()}
joy.addEventListener('pointerdown',e=>{e.preventDefault();e.stopPropagation();joyPointer=e.pointerId;joy.setPointerCapture(e.pointerId);controls.enabled=false;moveJoy(e)});
joy.addEventListener('pointermove',e=>{if(e.pointerId===joyPointer){e.preventDefault();moveJoy(e)}});
function endJoy(e){if(e.pointerId===joyPointer){joyPointer=null;knob.style.transform='translate(0,0)';controls.enabled=true}}
joy.addEventListener('pointerup',endJoy);joy.addEventListener('pointercancel',endJoy);joy.addEventListener('lostpointercapture',endJoy);
let lastFrame=0;function animate(t=0){requestAnimationFrame(animate);const interval=innerWidth<650?33:16;if(t-lastFrame<interval)return;lastFrame=t;controls.update();renderer.render(scene,camera)}animate();undoStack.length=0;redoStack.length=0;updateHistoryButtons();$('#paintToggle').classList.add('active');$('#paintToggle').textContent='✎ Кисть включена';$('#hint').textContent='РИСУЙ СРАЗУ · ДЖОЙСТИК СЛЕВА ПОВОРАЧИВАЕТ ВИД';toast('Редактор готов — выбери фигуру слева');window.__appBooted=true;