import * as THREE from 'three';
import { OrbitControls } from 'https://cdn.jsdelivr.net/npm/three@0.170.0/examples/jsm/controls/OrbitControls.js';
import { GLTFLoader } from 'https://cdn.jsdelivr.net/npm/three@0.170.0/examples/jsm/loaders/GLTFLoader.js';
import { GLTFExporter } from 'https://cdn.jsdelivr.net/npm/three@0.170.0/examples/jsm/exporters/GLTFExporter.js';

const stage=document.querySelector('#stage'), scene=new THREE.Scene();scene.background=null;
const camera=new THREE.PerspectiveCamera(45,1,.1,1000);camera.position.set(5,4,7);
const renderer=new THREE.WebGLRenderer({antialias:true,alpha:true,preserveDrawingBuffer:true});renderer.setPixelRatio(Math.min(devicePixelRatio,2));renderer.outputColorSpace=THREE.SRGBColorSpace;renderer.toneMapping=THREE.ACESFilmicToneMapping;renderer.toneMappingExposure=1.15;stage.appendChild(renderer.domElement);
const controls=new OrbitControls(camera,renderer.domElement);controls.enableDamping=true;controls.target.set(0,0.5,0);
scene.add(new THREE.HemisphereLight(0xffffff,0x536078,2));const key=new THREE.DirectionalLight(0xffffff,2.5);key.position.set(5,8,5);scene.add(key);const fill=new THREE.DirectionalLight(0x8e83ff,1.2);fill.position.set(-5,3,-4);scene.add(fill);
const grid=new THREE.GridHelper(20,20,0x626b82,0x353c4d);grid.position.y=-.01;scene.add(grid);
const raycaster=new THREE.Raycaster(),pointer=new THREE.Vector2();let selected=null,objects=[],counter=0;
const mat=()=>new THREE.MeshStandardMaterial({color:0x7c6cff,roughness:.48,metalness:.08});
function toast(t){const el=document.querySelector('#toast');el.textContent=t;el.classList.add('show');setTimeout(()=>el.classList.remove('show'),2100)}
function addShape(type){let geo,name;switch(type){case'box':geo=new THREE.BoxGeometry(1.5,1.5,1.5);name='Куб';break;case'sphere':geo=new THREE.SphereGeometry(.85,48,32);name='Сфера';break;case'cylinder':geo=new THREE.CylinderGeometry(.7,.7,1.6,48);name='Цилиндр';break;default:geo=new THREE.ConeGeometry(.85,1.7,48);name='Конус'}const mesh=new THREE.Mesh(geo,mat());mesh.position.set((Math.random()-.5)*1.2,.85,(Math.random()-.5)*1.2);mesh.name=name+' '+(++counter);mesh.castShadow=true;mesh.userData.editable=true;scene.add(mesh);objects.push(mesh);select(mesh);refresh();toast(name+' добавлен')}
function select(obj){selected=obj;document.querySelector('#emptyState').hidden=!!obj;document.querySelector('#properties').hidden=!obj;if(obj){document.querySelector('#objectName').textContent=obj.name||'Импортированная модель';const m=Array.isArray(obj.material)?obj.material[0]:obj.material;if(m?.color)document.querySelector('#color').value='#'+m.color.getHexString()}refresh()}
function refresh(){document.querySelector('#objectCount').textContent=objects.length+' объектов';const list=document.querySelector('#objectList');list.innerHTML='';objects.forEach(o=>{const b=document.createElement('button');b.textContent='◇ '+o.name;b.className=o===selected?'active':'';b.onclick=()=>select(o);list.appendChild(b)})}
function resize(){const w=stage.clientWidth,h=stage.clientHeight;camera.aspect=w/h;camera.updateProjectionMatrix();renderer.setSize(w,h)}
new ResizeObserver(resize).observe(stage);resize();
renderer.domElement.addEventListener('pointerdown',e=>{const r=renderer.domElement.getBoundingClientRect();pointer.x=((e.clientX-r.left)/r.width)*2-1;pointer.y=-((e.clientY-r.top)/r.height)*2+1;raycaster.setFromCamera(pointer,camera);const hits=raycaster.intersectObjects(objects,true);if(hits.length){let o=hits[0].object;while(o.parent&&o.parent!==scene)o=o.parent;select(o)}});
document.querySelectorAll('[data-shape]').forEach(b=>b.onclick=()=>addShape(b.dataset.shape));
document.querySelector('#color').oninput=e=>{if(!selected)return;selected.traverse(o=>{if(o.isMesh){const mats=Array.isArray(o.material)?o.material:[o.material];mats.forEach(m=>{if(m.color)m.color.set(e.target.value)})}})};
document.querySelectorAll('[data-color]').forEach(b=>b.onclick=()=>{document.querySelector('#color').value=b.dataset.color;document.querySelector('#color').dispatchEvent(new Event('input'))});
document.querySelector('#deleteBtn').onclick=()=>{if(!selected)return;scene.remove(selected);objects=objects.filter(o=>o!==selected);select(null);refresh();toast('Объект удалён')};
document.querySelector('#resetView').onclick=()=>{camera.position.set(5,4,7);controls.target.set(0,.5,0);controls.update()};
const loader=new GLTFLoader();document.querySelector('#importBtn').onclick=()=>document.querySelector('#fileInput').click();
document.querySelector('#fileInput').onchange=async e=>{const f=e.target.files[0];if(!f)return;try{const url=URL.createObjectURL(f);loader.load(url,g=>{const root=g.scene;root.name=f.name.replace(/\.(glb|gltf)$/i,'');scene.add(root);objects.push(root);select(root);refresh();URL.revokeObjectURL(url);toast('Модель импортирована')},undefined,err=>{console.error(err);toast('Не удалось открыть модель')})}catch(err){toast('Ошибка импорта')}e.target.value=''};
function exportScene(){const exporter=new GLTFExporter();const exportRoot=new THREE.Scene();objects.forEach(o=>exportRoot.add(o.clone(true)));exporter.parse(exportRoot,result=>{if(result instanceof ArrayBuffer && window.AndroidBridge){const bytes=new Uint8Array(result);let binary='';for(let i=0;i<bytes.length;i++)binary+=String.fromCharCode(bytes[i]);window.AndroidBridge.saveFile('3d-studio-model.glb',btoa(binary));toast('Модель сохранена в Загрузки')}else{const blob=result instanceof ArrayBuffer?new Blob([result],{type:'model/gltf-binary'}):new Blob([JSON.stringify(result)],{type:'model/gltf+json'});const a=document.createElement('a');a.href=URL.createObjectURL(blob);a.download='3d-studio-model.glb';a.click();setTimeout(()=>URL.revokeObjectURL(a.href),1000);toast('Экспорт начат')}},err=>{console.error(err);toast('Ошибка экспорта')},{binary:true})}
document.querySelector('#exportBtn').onclick=exportScene;
function animate(){requestAnimationFrame(animate);controls.update();renderer.render(scene,camera)}animate();
addShape('box');
