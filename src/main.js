// Entry point: renderer, scene, lights, then builds the world and runs the loop.
import * as T from '../vendor/three.module.min.js';
import { buildWorld, findSpawn, ground } from './world.js';
import { st, createCar, step } from './car.js';
import { createTraffic, updateTraffic } from './traffic.js';
import { keys, initControls } from './controls.js';
import { camera, initCamera, updateCamera } from './camera.js';
import { initVehicleLook, preloadVehicles } from './vehicles.js';
import { initDayCycle, updateDayCycle, state as time, setHour, lightsOn } from './daycycle.js';

const renderer = new T.WebGLRenderer({ antialias: true });
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
renderer.setSize(innerWidth, innerHeight);
document.body.appendChild(renderer.domElement);

const scene = new T.Scene();
initDayCycle(scene, camera); // sky, fog, sun/moon, lights: all driven by the clock (daycycle.js)

await preloadVehicles(); // the Blender models are loaded once, before anything is built
initVehicleLook(renderer); // chrome environment + lamp/board day cycle for every vehicle
buildWorld(scene);
const spawn = findSpawn();
createCar(scene, spawn);
createTraffic(scene, spawn);
initControls();
initCamera();

addEventListener('resize', () => { renderer.setSize(innerWidth, innerHeight); camera.aspect = innerWidth / innerHeight; camera.updateProjectionMatrix(); });

const build = document.querySelector('meta[name=build]')?.content || 'dev';
const signCam = window.__signCam || window.__streetCam || null;
window.__game = { ground, st, keys, renderer, scene, camera, build, setHour, lightsOn, dayState: time, signShot: !!signCam };
if (signCam) { window.__game.signPos = signCam.pos; window.__game.signTarget = signCam.target; }
Object.defineProperty(window.__game, 'time', { get: () => time.hour, enumerable: true }); // 0-24 h

let prev = performance.now();
function loop(now) {
  const dt = Math.min(0.05, (now - prev) / 1000); prev = now;
  step(dt, keys); updateTraffic(dt); updateCamera(); updateDayCycle(dt);
  renderer.render(scene, camera);
  requestAnimationFrame(loop);
}
requestAnimationFrame(loop);
