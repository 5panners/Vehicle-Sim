// Headless Family Assist check: a player who does nothing (or holds full steer) at each Helper Elf level, on a kart circuit.
// Sparkle and Jingle must get round with no rescues and no spins; Sparkle (any lane) must stay on the asphalt.
//   node tools/assist-test.js [mapId] [car name]
import { World } from '../src/world/World.js';
import { MAPS } from '../src/world/maps/index.js';
import { Vehicle } from '../src/physics/Vehicle.js';
import { PRESETS } from '../src/vehicles/presets.js';
import { LapTimer } from '../src/game/LapTimer.js';
import { FamilyAssist, HELPER_LEVELS } from '../src/game/FamilyAssist.js';
import { Vec3 } from '../src/physics/math.js';

const FWD = new Vec3(0, 0, 1), fv = new Vec3();

const mapId = process.argv[2] || 'kart', carName = process.argv[3] || 'Elf Kart';
const world = new World(MAPS[mapId]), DT = 1 / 600, T = world.track, M = T.length;
const cfg = PRESETS.find((p) => p.name === carName);
let fail = false;
// steer: a fixed stick, or 'wobble' = a child weaving the stick ±0.5 every couple of seconds
const cases = [['sparkle', 0], ['sparkle', -1], ['sparkle', 1], ['jingle', 0], ['jingle', 'wobble']];
for (const [id, steer] of cases) {
  const car = new Vehicle(structuredClone(cfg), world);
  const fa = new FamilyAssist(world, car, HELPER_LEVELS.findIndex((l) => l.id === id), { mapId });
  fa.brain.placeAt(M - 40); fa.relocate();
  const lt = new LapTimer(world);
  let t = 0, laps = [], maxOffEdge = 0, wall = 0, maxSlip = 0, where = 0, slipAt = 0;
  for (let i = 0; i < 240 / DT && laps.length < 2; i++) {
    fa.step(DT, { steer: steer === 'wobble' ? 0.5 * Math.sin(t * 2.7) : steer, throttle: 0, brake: 0, handbrake: 0, clutch: 0 }, []);
    car.step(DT); t += DT;
    if (car.wallContact) wall += DT;
    car.wallContact = null;
    // slip measured flat (heading vs direction of travel on the ground plane): the kart pitches off jumps, and the
    // telemetry's slip angle (from the kart's own forward vector) reads a spin that isn't there
    const f = car.body.localDir(FWD, fv), vel = car.body.velocity, hv = Math.hypot(vel.x, vel.z);
    const beta = Math.abs(Math.atan2(f.x * vel.z - f.z * vel.x, f.x * vel.x + f.z * vel.z));
    if (hv > 5 && beta > maxSlip) { maxSlip = beta; slipAt = fa.brain.idx; }
    const k = fa.brain.idx, p = car.body.position, lat = (p.x - T[k].x) * T[k].rx + (p.z - T[k].z) * T[k].rz;
    if (Math.abs(lat) - T[k].w / 2 > maxOffEdge) { maxOffEdge = Math.abs(lat) - T[k].w / 2; where = k; }
    if (lt.update(DT, p.x, p.z) === 'lap') laps.push(lt.last.time);
  }
  // Sparkle steers for you, so it must stay on the asphalt; Jingle lets the player take their own line, so it may run a
  // little wide (snow-bank bumpers will catch that), but it must never spin or need rescuing
  const edgeLimit = id === 'sparkle' ? 0.5 : 1.5;
  const ok = fa.rescues === 0 && maxOffEdge < edgeLimit && maxSlip < 20 / 57.3 && laps.length >= 1;
  if (!ok) fail = true;
  console.log(`${id.padEnd(8)} steer ${String(steer).padStart(6)}: ${laps.length} laps ${laps.map((x) => x.toFixed(1) + ' s').join(', ')}  rescues ${fa.rescues}  worst past track edge ${maxOffEdge.toFixed(2)} m (at ${where})  wall ${wall.toFixed(1)} s  max slip ${(maxSlip * 57.3).toFixed(1)} deg (at ${slipAt})  ${ok ? 'ok' : 'FAIL'}`);
}
process.exit(fail ? 1 : 0);
