import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import type { RunnerState } from '@/lib/runner';

export function createRunnerScene(host: HTMLDivElement, reducedMotion: boolean) {
  const scene = new THREE.Scene();
  scene.background = new THREE.Color('#d9a27c');
  scene.fog = new THREE.Fog('#bcbfa8', 22, 78);
  const camera = new THREE.PerspectiveCamera(38, 1, 0.1, 150);
  const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: false, powerPreference: 'low-power' });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.5));
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap;
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.25;
  host.appendChild(renderer.domElement);
  renderer.domElement.setAttribute('aria-hidden', 'true');
  const materials: THREE.Material[] = [];
  const geometries = new Set<THREE.BufferGeometry>();
  function material(color: string, roughness = 0.8) {
    const result = new THREE.MeshStandardMaterial({ color, roughness, metalness: 0 });
    materials.push(result);
    return result;
  }
  const jade = material('#429f88', 0.55);
  const darkJade = material('#286e66', 0.65);
  const cream = material('#f2dfaa', 0.65);
  const black = material('#18293a');
  const coral = material('#e6a06d');
  const stone = material('#866c70');
  const soil = material('#3e6f62');
  const foliage = material('#2b7969');
  function mesh(geometry: THREE.BufferGeometry, mat: THREE.Material, parent: THREE.Object3D, x = 0, y = 0, z = 0) {
    geometries.add(geometry);
    const result = new THREE.Mesh(geometry, mat);
    result.position.set(x, y, z);
    result.castShadow = true;
    result.receiveShadow = true;
    parent.add(result);
    return result;
  }
  function box(parent: THREE.Object3D, dimensions: [number, number, number], position: [number, number, number], mat: THREE.Material) {
    return mesh(new THREE.BoxGeometry(...dimensions), mat, parent, ...position);
  }
  function ball(parent: THREE.Object3D, scale: [number, number, number], position: [number, number, number], mat: THREE.Material) {
    const result = mesh(sphereGeometry, mat, parent, ...position);
    result.scale.set(...scale);
    return result;
  }
  const sphereGeometry = new THREE.SphereGeometry(1, 20, 14);
  function rounded(parent: THREE.Object3D, dimensions: [number, number, number], position: [number, number, number], mat: THREE.Material, radius = 0.1) {
    return mesh(new RoundedBoxGeometry(...dimensions, 3, radius), mat, parent, ...position);
  }
  scene.add(new THREE.HemisphereLight('#bce9ef', '#70515e', 2.3));
  const sun = new THREE.DirectionalLight('#ffcf9a', 4.5);
  sun.position.set(-8, 12, 7);
  sun.castShadow = true;
  sun.shadow.mapSize.set(1024, 1024);
  sun.shadow.camera.left = -10;
  sun.shadow.camera.right = 20;
  sun.shadow.camera.top = 12;
  sun.shadow.camera.bottom = -12;
  sun.shadow.normalBias = 0.035;
  scene.add(sun);
  const rim = new THREE.DirectionalLight('#81c5e4', 2);
  rim.position.set(2, 6, -8);
  scene.add(rim);
  const skyMaterial = new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    uniforms: {},
    vertexShader: 'varying vec3 vPosition; void main(){vPosition=position;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.0);}',
    fragmentShader: 'varying vec3 vPosition; void main(){float h=clamp(normalize(vPosition).y*2.5+0.18,0.0,1.0);vec3 low=vec3(1.0,0.73,0.48);vec3 high=vec3(0.10,0.29,0.37);gl_FragColor=vec4(mix(low,high,smoothstep(0.0,1.0,h)),1.0);}',
    toneMapped: false,
  });
  materials.push(skyMaterial);
  const skyGeometry = new THREE.SphereGeometry(95, 24, 16);
  geometries.add(skyGeometry);
  scene.add(new THREE.Mesh(skyGeometry, skyMaterial));
  box(scene, [160, 0.25, 70], [30, -0.18, -10], soil);
  box(scene, [160, 0.035, 3.2], [30, -0.035, 0], material('#b4b08a'));
  const dino = new THREE.Group();
  scene.add(dino);
  const torso = new THREE.Group();
  dino.add(torso);
  ball(torso, [0.64, 0.62, 0.43], [-0.16, 1.0, 0], jade);
  ball(torso, [0.38, 0.51, 0.35], [0.22, 1.36, 0], jade).rotation.z = -0.25;
  ball(torso, [0.43, 0.48, 0.38], [0.12, 0.99, 0.06], cream);
  const head = new THREE.Group();
  head.position.set(0.28, 1.65, 0);
  torso.add(head);
  rounded(head, [0.8, 0.74, 0.74], [0.05, 0.2, 0], jade, 0.22);
  rounded(head, [0.91, 0.45, 0.8], [0.44, 0.03, 0], jade, 0.19);
  rounded(head, [0.82, 0.17, 0.7], [0.42, -0.22, 0], cream, 0.075);
  const eyeWhite = material('#fff5dc', 0.3);
  const eyeShine = material('#ffffff', 0.2);
  const blush = material('#8cc8a3', 0.7);
  const eyes: Array<{ mesh: THREE.Mesh; height: number }> = [];
  for (const side of [-1, 1]) {
    const z = side * 0.365;
    eyes.push({ mesh: ball(head, [0.17, 0.19, 0.065], [0.06, 0.32, z], eyeWhite), height: 0.19 });
    eyes.push({ mesh: ball(head, [0.085, 0.12, 0.045], [0.105, 0.31, z + side * 0.054], black), height: 0.12 });
    eyes.push({ mesh: ball(head, [0.029, 0.038, 0.018], [0.12, 0.36, z + side * 0.093], eyeShine), height: 0.038 });
    const brow = rounded(head, [0.29, 0.075, 0.12], [0.035, 0.52, z], darkJade, 0.035);
    brow.rotation.z = 0.13;
    ball(head, [0.04, 0.028, 0.018], [0.71, 0.16, side * 0.38], darkJade);
    ball(head, [0.12, 0.07, 0.018], [-0.06, 0.04, side * 0.39], blush);
    const smile = new THREE.CatmullRomCurve3([
      new THREE.Vector3(0.0, -0.095, side * 0.38),
      new THREE.Vector3(0.22, -0.15, side * 0.405),
      new THREE.Vector3(0.55, -0.15, side * 0.405),
      new THREE.Vector3(0.83, -0.095, side * 0.345),
    ]);
    mesh(new THREE.TubeGeometry(smile, 12, 0.017, 5, false), black, head);
    for (const x of [0.33, 0.59]) {
      const tooth = mesh(new THREE.ConeGeometry(0.04, 0.085, 5), eyeWhite, head, x, -0.16, side * 0.4);
      tooth.rotation.z = Math.PI;
    }
    const arm = new THREE.Group();
    arm.position.set(0.2, 1.16, side * 0.4);
    arm.rotation.z = -0.38;
    torso.add(arm);
    ball(arm, [0.11, 0.19, 0.1], [0.02, -0.08, 0], jade);
    ball(arm, [0.16, 0.085, 0.1], [0.14, -0.2, 0], jade);
    for (const offset of [-0.045, 0.045]) rounded(arm, [0.13, 0.04, 0.04], [0.29, -0.19, offset], cream, 0.018);
  }
  const tail = new THREE.Group();
  tail.position.set(-0.58, 1.05, 0);
  torso.add(tail);
  const tailCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(0.0, 0, 0), new THREE.Vector3(-0.45, -0.04, 0),
    new THREE.Vector3(-0.95, 0.04, 0), new THREE.Vector3(-1.4, 0.27, 0),
  ]);
  const tailGeometry = new THREE.TubeGeometry(tailCurve, 16, 0.29, 10, false);
  const positions = tailGeometry.getAttribute('position');
  for (let ring = 0; ring <= 16; ring++) {
    const center = tailCurve.getPointAt(ring / 16);
    const taper = Math.pow(1 - ring / 16, 0.8) * 0.94 + 0.06;
    for (let edge = 0; edge <= 10; edge++) {
      const index = ring * 11 + edge;
      positions.setXYZ(index, center.x + (positions.getX(index) - center.x) * taper, center.y + (positions.getY(index) - center.y) * taper, positions.getZ(index) * taper);
    }
  }
  tailGeometry.computeVertexNormals();
  mesh(tailGeometry, jade, tail);
  for (let index = 0; index < 7; index++) {
    const x = -0.18 - index * 0.23;
    const y = index < 3 ? 1.6 - index * 0.11 : 1.3 + (index - 3) * 0.01;
    const size = 0.16 - index * 0.012;
    const spike = mesh(new THREE.ConeGeometry(size, size * 1.8, 5), coral, torso, x, y, 0);
    spike.rotation.z = 0.28;
  }
  for (let index = 0; index < 4; index++) ball(torso, [0.08 - index * 0.009, 0.065, 0.018], [-0.34 - index * 0.12, 1.32 - index * 0.09, 0.37], darkJade);
  const legs = [-0.25, 0.25].map(z => {
    const pivot = new THREE.Group();
    pivot.position.set(-0.1, 0.77, z);
    dino.add(pivot);
    ball(pivot, [0.27, 0.3, 0.25], [0, -0.12, 0], jade);
    rounded(pivot, [0.17, 0.34, 0.18], [-0.04, -0.42, 0], darkJade, 0.07).rotation.z = 0.15;
    rounded(pivot, [0.48, 0.17, 0.29], [0.1, -0.66, 0], jade, 0.07);
    for (const toe of [-0.085, 0, 0.085]) rounded(pivot, [0.16, 0.07, 0.065], [0.33, -0.67, toe], cream, 0.025);
    return pivot;
  });
  const scenery = new THREE.Group();
  scene.add(scenery);
  for (let index = 0; index < 26; index++) {
    const x = index * 4.2 - 20;
    const z = index % 2 ? -6 - index % 5 : 4.5 + index % 3;
    const rock = mesh(new THREE.DodecahedronGeometry(1, 0), stone, scenery, x, 0.35, z);
    rock.scale.set(0.4 + index % 3 * 0.25, 0.5 + index % 4 * 0.2, 0.7);
    rock.rotation.set(index, index * 2, index / 2);
    const plant = new THREE.Group();
    plant.position.set(x + 1.5, 0, z - 0.8);
    scenery.add(plant);
    for (let leaf = 0; leaf < 5; leaf++) {
      const frond = mesh(new THREE.ConeGeometry(0.17, 1.6, 4), foliage, plant, 0, 0.6, 0);
      frond.rotation.set(Math.sin(leaf * 1.25) * 0.8, leaf, Math.cos(leaf * 1.25) * 0.8);
    }
  }
  for (let index = 0; index < 15; index++) {
    const mountain = mesh(new THREE.ConeGeometry(5 + index % 3, 9 + index % 4 * 2, 7), material(index % 2 ? '#48786d' : '#386165'), scene, index * 8 - 32, 0, -25 - index % 3 * 6);
    mountain.rotation.y = index;
  }
  for (let index = 0; index < 12; index++) {
    const tree = new THREE.Group();
    tree.position.set(index * 9 - 25, 0, -9 - index % 3 * 2);
    scenery.add(tree);
    const trunk = mesh(new THREE.CylinderGeometry(0.12, 0.24, 3.8, 6), material('#556959'), tree, 0, 1.9, 0);
    trunk.rotation.z = Math.sin(index) * 0.12;
    for (let leaf = 0; leaf < 7; leaf++) {
      const angle = leaf * Math.PI * 2 / 7;
      const frond = ball(tree, [1.7, 0.13, 0.37], [Math.cos(angle) * 0.8, 3.8, Math.sin(angle) * 0.8], foliage);
      frond.rotation.y = -angle;
      frond.rotation.z = Math.cos(angle) * 0.18;
    }
  }
  const diskMat = new THREE.MeshBasicMaterial({ color: '#ffdab0', fog: false });
  materials.push(diskMat);
  mesh(new THREE.SphereGeometry(3.1, 24, 16), diskMat, scene, 14, 9, -40);
  const dustPositions = new Float32Array(120 * 3);
  for (let i = 0; i < 120; i++) { dustPositions[i * 3] = Math.sin(i * 47.3) * 25; dustPositions[i * 3 + 1] = 1 + (i % 19) / 3; dustPositions[i * 3 + 2] = -2 - (i % 31); }
  const dustGeometry = new THREE.BufferGeometry();
  dustGeometry.setAttribute('position', new THREE.BufferAttribute(dustPositions, 3));
  geometries.add(dustGeometry);
  const dustMaterial = new THREE.PointsMaterial({ color: '#ffe3b3', size: 0.055, transparent: true, opacity: 0.5, depthWrite: false });
  materials.push(dustMaterial);
  const dust = new THREE.Points(dustGeometry, dustMaterial);
  scene.add(dust);
  const sceneryOrigins = scenery.children.map(child => child.position.x);
  const obstacleMeshes = new Map<number, THREE.Group>();
  const resize = () => {
    const width = host.clientWidth;
    const height = Math.max(host.clientHeight, 1);
    renderer.setSize(width, height);
    camera.aspect = width / height;
    camera.position.set(4.7, 3.5, Math.max(13.8, 12 / camera.aspect));
    camera.lookAt(3.4, 1.4, 0);
    camera.updateProjectionMatrix();
  };
  const observer = new ResizeObserver(resize);
  observer.observe(host);
  resize();
  function render(state: RunnerState, previous: RunnerState, alpha: number) {
    dino.position.y = previous.y + (state.y - previous.y) * alpha;
    const stride = state.tick * 0.27;
    const airborne = state.y > 0;
    const bounce = !airborne && !reducedMotion ? Math.abs(Math.sin(stride)) * 0.045 : 0;
    torso.position.y = bounce;
    torso.rotation.z = airborne ? -0.045 : Math.sin(stride * 2) * 0.018;
    head.rotation.z = airborne ? 0.08 : Math.sin(stride * 0.5) * 0.025;
    const blink = state.tick % 245 > 237 ? 0.12 : 1;
    eyes.forEach(eye => { eye.mesh.scale.y = eye.height * blink; });
    legs.forEach((leg, index) => { leg.rotation.z = airborne ? -0.45 + index * 0.15 : Math.sin(stride + index * Math.PI) * 0.52; });
    tail.rotation.y = Math.sin(stride * 0.4) * 0.12;
    tail.rotation.z = airborne ? -0.1 : Math.sin(stride * 0.5) * 0.045;
    dino.rotation.z = state.y > 0 ? Math.max(-0.12, Math.min(0.12, state.velocityY * 0.012)) : 0;
    scenery.children.forEach((child, index) => {
      const origin = sceneryOrigins[index];
      child.position.x = ((origin - state.distance + 25) % 110 + 110) % 110 - 25;
    });
    if (!reducedMotion) dust.rotation.y = state.tick * 0.00012;
    for (const obstacle of state.obstacles) {
      let group = obstacleMeshes.get(obstacle.id);
      if (!group) {
        group = new THREE.Group();
        scene.add(group);
        obstacleMeshes.set(obstacle.id, group);
        const rock = mesh(new THREE.DodecahedronGeometry(1, 0), stone, group, 0, obstacle.height / 2, 0);
        rock.scale.set(obstacle.width / 2, obstacle.height / 2, 0.46);
        rock.rotation.y = obstacle.id;
        const crystal = mesh(new THREE.ConeGeometry(0.14, 0.38, 5), coral, group, 0, obstacle.height + 0.07, 0);
        crystal.rotation.z = -0.2;
      }
      const old = previous.obstacles.find(item => item.id === obstacle.id);
      group.position.x = old ? old.x + (obstacle.x - old.x) * alpha : obstacle.x;
    }
    for (const [id, group] of obstacleMeshes) if (!state.obstacles.some(obstacle => obstacle.id === id)) { scene.remove(group); obstacleMeshes.delete(id); }
    renderer.render(scene, camera);
  }
  return {
    render,
    dispose() {
      observer.disconnect();
      for (const geometry of geometries) geometry.dispose();
      for (const mat of materials) mat.dispose();
      renderer.dispose();
      renderer.forceContextLoss();
      renderer.domElement.remove();
    }
  };
}
