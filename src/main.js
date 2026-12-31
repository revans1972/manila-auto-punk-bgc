// Entry point: renderer, scene, lights, then builds the world and runs the loop.
import * as T from '../vendor/three.module.min.js';
import { buildWorld, findSpawn, ground, D as CITY, roadWidth, laneCount, roadInfo, trimStats, hitsBuilding, solids, HARD } from './world.js';
import { st, createCar, step } from './car.js';
import { createTraffic, updateTraffic, trafficDbg, graphNow } from './traffic.js';
import { initRobot, robotMode } from './robot.js';
import { keys, initControls } from './controls.js';
import { camera, initCamera, updateCamera } from './camera.js';
import { initVehicleLook, preloadVehicles, loadFullCars, loadFullVehicles, ENV, updatePools } from './vehicles.js';
import { loadSeated } from './seated.js';
import { initDayCycle, updateDayCycle, state as time, setHour, lightsOn } from './daycycle.js';
import { Q, onQuality, setQuality, qualityTick } from './quality.js';
import { weather, initWeather, updateWeather } from './weather.js';
import { initRainFx, updateRainFx, updateBeams, dbg as rainDbg } from './rainfx.js';
import { initReflect, buildStreaks, updateReflect } from './reflect.js';
import { ROAD } from './ground.js';
import { preloadKit } from './streetkit.js';
import * as postDbg from './post.js';
import * as airDbg from './air.js';
import { initPost, renderFrame, beginFrame } from './post.js';
import { distanceCull } from './distcull.js';
import { warmUp, warm } from './warmup.js';
import { addParked } from './parked.js';
import { initShadows, markShadows, updateShadows } from './shadows.js';
import { initAir, updateAir, tickHaze } from './air.js';
import { car } from './car.js';
import { buildWalker, updateWalker, walker, exitCar, enterCar, doorDist } from './walker.js';
import { initRace, updateRace, race, raceMap } from './race.js';
import { SIZE } from './car.js';
import { SETTINGS } from './settings.js';
import { driveY, LV } from './levels.js';
import { initGarage, garage, applyGarage } from './garage.js';
import { initAudio, updateAudio, audioDbg } from './audio.js';
import { initDamage, updateDamage, setDamage, dmgInfo, playerHit, trafficHit } from './damage.js';
import { initEconomyUi } from './ui.js';
import { initGoal, showPayout, buyGoal, nextGoal } from './goal.js';
import { updateEconomy } from './economy.js';
import { initWorkshop, workshop } from './workshop.js';
import { initGarages, updateGarages, garages, garagesInfo, nearestGarage } from './garages.js';
import { initFares, fare } from './fares.js';
import { initRides, updateRides, ridesDbg } from './rides.js';
import { updateRoofAnimals, roofDbg } from './roofanimals.js';
import { updateKnock, knockInfo } from './knock.js';
import * as walletApi from './wallet.js';
import { data as saveData } from './save.js';
import { preloadPeople, initPeople, updatePeople, peopleDbg } from './people.js';
import { initUnstick, updateUnstick, unstickDbg } from './unstick.js';
import { initAutoGarage, autoKeys, updateAutoUi, autoDbg } from './autogarage.js';
import { initTow, updateTow, towDbg } from './tow.js';
import { say as navSay, initNav, updateNav, navDbg, navState, navTick, lineAhead, setVoice, navPrefs, voiceAvailable } from './nav.js';
import { initMap, updateMap, mapInfo, planRoute, refreshRoute, clearDestination, setDestination, openMap, closeMap } from './map.js';

const renderer = new T.WebGLRenderer({ antialias: true });
onQuality(() => { renderer.setPixelRatio(Math.min(devicePixelRatio, Q.cfg.pixelRatio)); renderer.setSize(innerWidth, innerHeight); });
document.body.appendChild(renderer.domElement);

const scene = new T.Scene();
initDayCycle(scene, camera);
initWeather(scene, renderer); initRainFx(scene); initReflect(scene, renderer); // sky, fog, sun/moon, lights: all driven by the clock (daycycle.js)

await preloadKit(); // Blender street-kit pieces (shop fronts, balconies, roofs)
await preloadPeople(); // 8 MPFB pedestrians (people.js)
await preloadVehicles(); if (Q.cfg.fullCars) await Promise.all([loadFullCars(), loadFullVehicles(), loadSeated(['', '-lo'])]); else await loadSeated(['-mid']);   // look2b: seated people - near + light on the computer tier, mid on a phone // look1 HIGH tier: the 17k-triangle cars (1.5 MB) are fetched only here; the Blender models are loaded once, before anything is built
initVehicleLook(renderer); scene.environment = ENV.tex; // chrome environment + lamp/board day cycle for every vehicle
const worldFrom = scene.children.length;   // road_clear.py: scene children from here to worldTo are the static world (no vehicles, people, effects)
buildWorld(scene);
const spawn = findSpawn();
initGarages(scene, spawn); initFares(scene); const worldTo = scene.children.length; // two open workshop fronts + marked passenger stops (after the street props, before the wet-road streaks)
createCar(scene, spawn); buildWalker(scene); initEconomyUi(); initGoal(); initWorkshop(); initDamage(scene);
createTraffic(scene, spawn); initPeople(scene); initRides(scene);
buildStreaks(scene); // fake wet-road light streaks (medium/low), after every light source is registered
initControls(); initMap(); initAutoGarage(); initUnstick(); initTow(scene); initNav(scene); // big map + mini-map + route (map.js)
initCamera();
initShadows(renderer, time.sunLight, scene); markShadows(scene);
initAir(scene, camera, car); initPost(renderer, scene, camera); initRace(scene); initGarage(); initAudio(); await import('./hud.js'); // race gate, rings and trail are added after the shadow pass is set up (no shadow casting) // light in the air, then bloom + grading (quality-gated)

const fit = () => { renderer.setSize(innerWidth, innerHeight); camera.aspect = innerWidth / innerHeight; camera.updateProjectionMatrix(); };
addEventListener('resize', fit); addEventListener('orientationchange', () => { setTimeout(fit, 150); setTimeout(fit, 500); }); // rotate live, no reload

const build = document.querySelector('meta[name=build]')?.content || 'dev';
const signCam = window.__signCam || window.__streetCam || null;
window.__game = { world: { from: worldFrom, to: worldTo,  D: CITY, roadWidth, laneCount, roadInfo, trimStats, hitsBuilding, solids, HARD }, ground, st, keys, renderer, scene, camera, build, setHour, lightsOn, dayState: time, signShot: !!signCam, ROAD };
if (signCam) { window.__game.signPos = signCam.pos; window.__game.signTarget = signCam.target; }
Object.defineProperty(window.__game, 'wet', { get: () => weather.wet, set: v => { weather.wet = Math.max(0, Math.min(1, +v || 0)); weather.pinned = true; }, enumerable: true });
Object.defineProperty(window.__game, 'quality', { get: () => Q.level, set: v => { Q.pinned = true; setQuality(v); }, enumerable: true });
window.__game.renderOnce = () => { renderFrame(time.hour, weather.wet, time.lights); const gl = renderer.getContext(); gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, PX); }; // check scripts: time one frame
window.__game.nav = { say: navSay, dbg: navDbg, state: navState, tick: navTick, line: lineAhead, setVoice, prefs: navPrefs, voiceAvailable }; window.__game.auto = autoDbg; window.__game.unstick = unstickDbg; window.__game.tow = towDbg; window.__game.audio = audioDbg; window.__game.map = { planRoute, info: mapInfo, refresh: refreshRoute, clear: clearDestination, setDestination, openMap, closeMap }; window.__game.traffic = trafficDbg; window.__game.qualityInfo = Q; window.__game.post = postDbg.dbg; window.__game.air = airDbg.dbg;
Object.defineProperty(window.__game, 'time', { get: () => time.hour, enumerable: true }); // 0-24 h

const NOKEYS = { up: false, down: false, left: false, right: false, gas: false, brake: false, boost: false };
window.__game.trafficHit = trafficHit; window.__game.setDamage = setDamage; window.__game.hit = playerHit; window.__game.dmg = dmgInfo; window.__game.workshop = workshop; window.__game.garages = garagesInfo; window.__game.nearestGarage = nearestGarage; window.__game.fare = fare; window.__game.knock = knockInfo; window.__game.wallet = walletApi; window.__game.goal = { showPayout, buyGoal, nextGoal }; window.__game.save = saveData;
window.__game.updateCamera = updateCamera; window.__game.raceMap = raceMap; window.__game.SIZE = SIZE; window.__game.settings = SETTINGS; window.__game.driveY = driveY; window.__game.LV = LV;   // robot2 (check/playtester.py): read-only hooks for the play-tester
window.__game.roof = roofDbg; window.__game.people = peopleDbg; window.__game.rides = ridesDbg; window.__game.car = car; window.__game.garage = garage; window.__game.applyGarage = applyGarage; window.__game.race = race; window.__game.walker = walker; window.__game.exitCar = exitCar; window.__game.enterCar = enterCar; window.__game.doorDist = doorDist;
if (robotMode) window.__robot = initRobot(graphNow());   // ?robot=1: check/robot_driver.py steers the vehicle and reads its state (robot.js); traffic, people and rides are off
const PX = new Uint8Array(4);
const cityGlow = new T.Color();
let prev = performance.now();
/** the simulation part of one frame (no drawing): the loop calls it, and check scripts call it many times to play minutes of the game in a second (window.__game.sim) */
function simFrame(dt, now) {
  if (!robotMode) step(dt, walker.on || race.frozen || workshop.open || workshop.busy ? NOKEYS : (autoKeys(dt, keys) || keys)); updateWalker(dt, keys); updateKnock(dt); updateDamage(dt, now); updateEconomy(dt); updateGarages(dt, now); updateTow(dt, now); updateUnstick(dt, keys); if (!robotMode) { updateTraffic(dt); updatePeople(dt); updateRides(dt, now); updateRoofAnimals(dt, now); }
}
let simNow = 0;
window.__game.rain = rainDbg;
window.__game.sim = (n, dt = 1 / 30, until) => { for (let i = 0; i < n; i++) { simNow += dt * 1000; simFrame(dt, simNow); updateNav(dt, simNow); updateMap(simNow); if (until && until()) return i + 1; } return n; };
function loop(now) {
  const dt = Math.min(0.05, (now - prev) / 1000); prev = now; simNow = now;
  simFrame(dt, now); updateCamera(); updateMap(now); updateNav(dt, now); updateAutoUi(now); updateRace(dt, now); updateAudio(dt);
  { const beam = updateBeams(time.lights); updateWeather(dt, camera, time.fogColor, time.lights, beam); updateRainFx(dt, camera, time.fogColor, time.lights); } updateDayCycle(dt); qualityTick(now, weather.wet);
  ROAD.u.uWet.value = weather.wet; ROAD.u.uNite.value = time.lights; ROAD.u.uTime.value += dt; ROAD.u.uSky.value.copy(time.fogColor).add(cityGlow.setRGB(0.3, 0.14, 0.22).multiplyScalar(time.lights));
  distanceCull(scene, camera); beginFrame(); updatePools(camera);
  updateReflect(camera, weather.wet, time.lights, ROAD.u, ROAD.u.uTime.value, ground(st.x, st.y));
  tickHaze(scene.fog, time, weather.wet); updateAir(dt, now, time.lights, weather.wet, null, ground(camera.position.x, -camera.position.z));
  updateShadows(car.position.x, car.position.y, car.position.z, time.lightDir, time.shadowK, weather.wet);
  renderFrame(time.hour, weather.wet, time.lights);
  requestAnimationFrame(loop);
}
requestAnimationFrame(loop);
window.__game.warm = warm; warmUp(renderer, scene, camera);   // perf2: every shader program is compiled behind the loading cover (warmup.js)
