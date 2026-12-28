// Chase camera: follows behind the car, widens the field of view with speed.
import * as T from '../vendor/three.module.min.js';
import { st, car } from './car.js';
import { ground } from './world.js';

export const camera = new T.PerspectiveCamera(58, innerWidth / innerHeight, 0.5, 3000);

export function initCamera() {
  camera.position.set(st.x - 8 * Math.cos(st.a), ground(st.x, st.y) + 5.5, -st.y + 8 * Math.sin(st.a));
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

  const back = new T.Vector3(-Math.cos(st.a), 0, Math.sin(st.a)).multiplyScalar(8);
  const target = new T.Vector3(car.position.x + back.x, car.position.y + 5.5, car.position.z + back.z);
  camera.position.lerp(target, 0.1);
  camera.lookAt(car.position.x, car.position.y + 4.5, car.position.z);
  const fovT = 58 + Math.min(14, Math.abs(st.v) * 0.4);
  camera.fov += (fovT - camera.fov) * 0.1; camera.updateProjectionMatrix();
}
