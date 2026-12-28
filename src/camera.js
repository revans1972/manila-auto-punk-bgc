// Chase camera: follows behind the car, widens the field of view with speed.
import * as T from '../vendor/three.module.min.js';
import { st, car } from './car.js';
import { ground } from './world.js';

// follow tuning for a 6.6 m jeepney: whole body plus the rear slogan board fit a portrait phone screen
const DIST = 11.5, HIGH = 4.6, LOOK = 1.7;
export const camera = new T.PerspectiveCamera(58, innerWidth / innerHeight, 0.5, 3000);

export function initCamera() {
  camera.position.set(st.x - DIST * Math.cos(st.a), ground(st.x, st.y) + HIGH, -st.y + DIST * Math.sin(st.a));
}

export function updateCamera() {
  const g = window.__game;
  if (g && g.freeCam) return; // check scripts park the camera themselves
  if (g && g.signShot) {
    camera.position.lerp(g.signPos, 1);
    camera.lookAt(g.signTarget);
    camera.fov = 72; camera.updateProjectionMatrix();
    return;
  }

  const back = new T.Vector3(-Math.cos(st.a), 0, Math.sin(st.a)).multiplyScalar(DIST);
  const target = new T.Vector3(car.position.x + back.x, car.position.y + HIGH, car.position.z + back.z);
  camera.position.lerp(target, 0.1);
  camera.lookAt(car.position.x, car.position.y + LOOK, car.position.z);
  const fovT = 58 + Math.min(14, Math.abs(st.v) * 0.4);
  camera.fov += (fovT - camera.fov) * 0.1; camera.updateProjectionMatrix();
}
