// Chase camera: follows behind the car, widens the field of view with speed.
import * as T from '../vendor/three.module.min.js';
import { st, car } from './car.js';
import { ground } from './world.js';

export const camera = new T.PerspectiveCamera(60, innerWidth / innerHeight, 0.5, 3000);

export function initCamera() {
  camera.position.set(st.x - 11 * Math.cos(st.a), ground(st.x, st.y) + 5, -st.y + 11 * Math.sin(st.a));
}

export function updateCamera() {
  if (window.__game && window.__game.freeCam) return; // check scripts park the camera themselves

  const back = new T.Vector3(-Math.cos(st.a), 0, Math.sin(st.a)).multiplyScalar(11);
  const target = new T.Vector3(car.position.x + back.x, car.position.y + 5, car.position.z + back.z);
  camera.position.lerp(target, 0.1);
  camera.lookAt(car.position.x, car.position.y + 1.5, car.position.z);
  const fovT = 60 + Math.min(18, Math.abs(st.v) * 0.5);
  camera.fov += (fovT - camera.fov) * 0.1; camera.updateProjectionMatrix();
}
