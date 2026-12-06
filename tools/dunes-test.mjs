// Headless check of the off-road map: ground profile and bot laps (with air time and resets).
//   node tools/dunes-test.mjs ["car name"] [dunes|bigcross]
import { World } from '../src/world/World.js';
import { MAPS } from '../src/world/maps/index.js';
import { Vehicle } from '../src/physics/Vehicle.js';
import { PRESETS } from '../src/vehicles/presets.js';
import { LapTimer } from '../src/game/LapTimer.js';
import { BotDriver, BOT_SKILLS } from '../src/game/BotDriver.js';
import { SURFACES } from '../src/world/Surfaces.js';

const name = process.argv[2] || 'Rascal XR Buggy', DT = 1 / 600, mapId = process.argv[3] || 'dunes';
const world = new World(MAPS[mapId]), T = world.track;
let hi = 0, step = 0;
for (let i = 0; i < T.length; i++) { const a = T[i], b = T[(i + 1) % T.length], h = world.heightAt(a.x, a.z); hi = Math.max(hi, h); step = Math.max(step, Math.abs(h - world.heightAt(b.x, b.z))); }
const count = {}; for (const t of T) { const n = SURFACES[world.surfaceAt(t.x, t.z)].name; count[n] = (count[n] || 0) + 1; }
console.log(`lap ${T.length} m, highest ${hi.toFixed(2)} m, biggest step per metre ${step.toFixed(2)} m, surfaces`, count);
for (const skill of BOT_SKILLS) {
  const car = new Vehicle(structuredClone(PRESETS.find((p) => p.name === name)), world), bot = new BotDriver(world, car, skill, { mapId }), lt = new LapTimer(world);
  bot.placeAt(T.length - 10);
  const laps = []; let air = 0, minUp = 1, top = 0;
  for (let i = 0; i < 300 / DT && laps.length < 4; i++) {
    bot.drive(DT, null); car.step(DT);
    if (car.wheels.every((w) => !w.contact)) air += DT;
    minUp = Math.min(minUp, 1 - 2 * (car.body.orientation.x ** 2 + car.body.orientation.z ** 2)); top = Math.max(top, car.speed);
    if (lt.update(DT, car.body.position.x, car.body.position.z) === 'lap') laps.push(lt.last.time.toFixed(1) + (lt.last.valid ? '' : '✗'));
  }
  console.log(`${skill.name.padEnd(6)} laps ${laps.join(', ')}  airborne ${air.toFixed(1)} s  top ${(top * 3.6).toFixed(0)} km/h  min upright ${minUp.toFixed(2)}  resets ${bot.resets || 0}  moments ${bot.moments || 0}`);
}
