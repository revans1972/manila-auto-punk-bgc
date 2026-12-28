// Entry point: renderer, scene, lights, then builds the world and runs the loop.
import * as T from '../vendor/three.module.min.js';
import { buildWorld, findSpawn } from './world.js';
import { st, createCar, step } from './car.js';
import { createTraffic, updateTraffic } from './traffic.js';
import { keys, initControls } from './controls.js';
import { camera, initCamera, updateCamera } from './camera.js';
import { addSky } from './sky.js';
import { fogColor } from './palette/night.js';

const renderer = new T.WebGLRenderer({ antialias: true });
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
renderer.setSize(innerWidth, innerHeight);
document.body.appendChild(renderer.domElement);

const scene = new T.Scene();
addSky(scene); // night dome: skyTop -> horizonGlow (palette/night.js)
scene.fog = new T.Fog(fogColor, 160, 1000); // fog = horizon glow, so far towers fade into the glow
scene.add(new T.HemisphereLight(0xdff3ff, 0x5a4a3a, 1.6));
const sun = new T.DirectionalLight(0xfff1d6, 1.4); sun.position.set(200, 400, 150); scene.add(sun);

buildWorld(scene);
const spawn = findSpawn();
createCar(scene, spawn);
createTraffic(scene, spawn);
initControls();
initCamera();

addEventListener('resize', () => { renderer.setSize(innerWidth, innerHeight); camera.aspect = innerWidth / innerHeight; camera.updateProjectionMatrix(); });

const build = document.querySelector('meta[name=build]')?.content || 'dev';
window.__game = { st, keys, renderer, scene, camera, build };

let prev = performance.now();
function loop(now) {
  const dt = Math.min(0.05, (now - prev) / 1000); prev = now;
  step(dt, keys); updateTraffic(dt); updateCamera();
  renderer.render(scene, camera);
  requestAnimationFrame(loop);
}
requestAnimationFrame(loop);
