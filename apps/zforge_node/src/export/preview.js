// ZFORGE 3D — Preview HTML (ZGK/export/preview)
// Gera uma página auto-contida (GLB embutido em base64) com three.js via CDN.
// Abre com duplo clique — sem servidor, sem build, sem dependência local.

export function generatePreviewHTML({ title = 'ZFORGE 3D Preview', glb, baseDir = '.' } = {}) {
  const b64 = Buffer.isBuffer(glb) ? glb.toString('base64') : String(glb);
  return `<!doctype html>
<html lang="pt-BR">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${title}</title>
<style>
  html, body { margin: 0; height: 100%; background: #0d1117; overflow: hidden; }
  #app { width: 100%; height: 100%; }
  #hud { position: fixed; top: 12px; left: 12px; color: #8b949e; font: 12px/1.5 monospace;
         background: rgba(13,17,23,.72); padding: 8px 12px; border-radius: 8px;
         border: 1px solid #21262d; user-select: none; }
  #hud b { color: #58a6ff; }
</style>
<script type="importmap">
{ "imports": {
  "three": "https://unpkg.com/three@0.160.0/build/three.module.js",
  "three/addons/": "https://unpkg.com/three@0.160.0/examples/jsm/"
} }
</script>
</head>
<body>
<div id="hud">ZFORGE 3D · <b>${title}</b> · glTF 2.0 · arraste p/ orbitar</div>
<div id="app"></div>
<script type="module">
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';

const B64 = "${b64}";
const bin = Uint8Array.from(atob(B64), c => c.charCodeAt(0));

const app = document.getElementById('app');
const renderer = new THREE.WebGLRenderer({ antialias: true });
renderer.setSize(innerWidth, innerHeight);
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
renderer.outputColorSpace = THREE.SRGBColorSpace;
app.appendChild(renderer.domElement);

const scene = new THREE.Scene();
scene.background = new THREE.Color(0x0d1117);
const grid = new THREE.GridHelper(10, 20, 0x1f6feb, 0x161b22);
grid.position.y = -0.001;
scene.add(grid);

const camera = new THREE.PerspectiveCamera(45, innerWidth / innerHeight, 0.01, 100);
camera.position.set(2.2, 1.6, 2.6);

scene.add(new THREE.HemisphereLight(0xbfd9ff, 0x1a2b1a, 1.1));
const sun = new THREE.DirectionalLight(0xffffff, 1.8);
sun.position.set(3, 6, 4);
scene.add(sun);
const rim = new THREE.DirectionalLight(0x58a6ff, 0.6);
rim.position.set(-4, 2, -3);
scene.add(rim);

const controls = new OrbitControls(camera, renderer.domElement);
controls.enableDamping = true;
controls.autoRotate = true;
controls.autoRotateSpeed = 1.2;

new GLTFLoader().parse(bin.buffer, '', (gltf) => {
  const model = gltf.scene;
  const box = new THREE.Box3().setFromObject(model);
  const center = box.getCenter(new THREE.Vector3());
  const size = box.getSize(new THREE.Vector3()).length();
  model.position.sub(center);
  controls.target.set(0, 0, 0);
  camera.position.set(2.2, 1.6, 2.6).multiplyScalar(Math.max(0.4, size / 3.2));
  scene.add(model);
  const mixer = gltf.animations.length ? new THREE.AnimationMixer(model) : null;
  if (mixer) gltf.animations.forEach((a) => mixer.clipAction(a).play());
  const clock = new THREE.Clock();
  (function tick() {
    requestAnimationFrame(tick);
    const dt = clock.getDelta();
    if (mixer) mixer.update(dt);
    controls.update();
    renderer.render(scene, camera);
  })();
}, undefined, (err) => {
  document.getElementById('hud').innerHTML = 'erro ao carregar GLB: ' + err;
});

addEventListener('resize', () => {
  camera.aspect = innerWidth / innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(innerWidth, innerHeight);
});
</script>
</body>
</html>`;
}
