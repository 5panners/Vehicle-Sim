// Headless handling check on flat and rough ground: acceleration, top speed, cornering, drifting and a run over whoops.
//   node tools/buggy-test.mjs ["car name"]
import { Vehicle } from '../src/physics/Vehicle.js';
import { Vec3 } from '../src/physics/math.js';
import { PRESETS } from '../src/vehicles/presets.js';
import { SURFACES, SURF } from '../src/world/Surfaces.js';

const name = process.argv[2] || 'Rascal XR Buggy', DT = 1 / 600;
const make = (surf, bumps = 0, wave = 4) => ({
  heightAt: (x) => bumps * 0.5 * (1 - Math.cos(2 * Math.PI * x / wave)),
  sample(x, z, out) {
    const on = x > 0 ? 1 : 0;
    out.height = on * bumps * 0.5 * (1 - Math.cos(2 * Math.PI * x / wave));
    out.normal.set(-on * bumps * Math.PI / wave * Math.sin(2 * Math.PI * x / wave), 1, 0).normalize();
    out.surface = SURFACES[surf]; return out;
  },
});
const spawn = (world, x = -300) => { const c = new Vehicle(structuredClone(PRESETS.find((p) => p.name === name)), world); c.reset(new Vec3(x, c.config.body.cgHeight + 0.02, 0), Math.PI / 2); return c; };
const run = (c, s, input) => { for (let i = 0; i < s / DT; i++) { c.setInput(typeof input === 'function' ? input(i * DT) : input); c.step(DT); } };
const idle = { steer: 0, throttle: 0, brake: 0, handbrake: 0, clutch: 0 };

for (const key of ['Asphalt', 'Gravel', 'Dirt', 'Sand']) {
  const world = make(SURF[key]);
  let c = spawn(world), t = 0, to60 = null;
  while (t < 30) { c.setInput({ ...idle, throttle: 1 }); c.step(DT); t += DT; if (!to60 && c.speed > 26.8) to60 = t; }
  const top = c.speed * 3.6;
  // steady cornering: best lateral g at ~50 km/h
  let best = 0;
  for (const steer of [0.3, 0.5, 0.7]) {
    c = spawn(world); run(c, 6, () => ({ ...idle, throttle: c.speed < 14 ? 1 : 0.1 }));
    let g = 0, n = 0;
    run(c, 5, (u) => { if (u > 2) { g += Math.abs(c.telemetry.gLat); n++; } return { ...idle, steer, throttle: c.speed < 14 ? 0.8 : 0.15 }; });
    best = Math.max(best, g / n);
  }
  // drift: flick in (steering, or a handbrake tap), then try to hold ~25 degrees on throttle and counter-steer for 5 s
  const drift = (hb) => {
    const c = spawn(world); run(c, 5, () => ({ ...idle, throttle: c.speed < 17 ? 1 : 0.2 }));
    run(c, 0.5, { ...idle, steer: 0.8, throttle: 1, handbrake: hb });
    let held = 0, spun = false;
    run(c, 5, () => {
      const beta = -c.telemetry.slipAngle * 57.3;
      if (beta > 14 && beta < 70 && c.speed > 5) held += DT; if (Math.abs(beta) > 100) spun = true;
      return { ...idle, throttle: beta > 38 ? 0.5 : 1, steer: Math.max(-1, Math.min(1, 0.55 - (beta - 25) * 0.045 - 0.4 * (c.telemetry.yawRate - 0.8))) };
    });
    return `${held.toFixed(1)}/5 s${spun ? ' SPUN' : ''}`;
  };
  console.log(`${key.padEnd(8)} 0-60 ${to60?.toFixed(1) ?? '-'} s  top ${top.toFixed(0)} km/h  corner ${best.toFixed(2)} g  drift held: power ${drift(0)}, handbrake ${drift(0.6)}`);
}
for (const [h, wave] of [[0.12, 4], [0.3, 7], [0.55, 8]]) {
  const c = spawn(make(SURF.Dirt, h, wave), -80);
  let air = 0, hull = 0, minUp = 1, bottom = 0, n = 0, t = 0;
  while (c.body.position.x < 100 && t < 40) {
    c.setInput({ ...idle, throttle: c.speed < 14 ? 0.8 : 0.1 }); c.step(DT); t += DT;
    if (c.body.position.x > 0) { n++; if (c.wheels.every((w) => !w.contact)) air++; if (c.hullContacts) hull++; if (c.wheels.some((w) => w.bottomed)) bottom++; minUp = Math.min(minUp, c.body.localDir(new Vec3(0, 1, 0), new Vec3()).y); }
  }
  console.log(`bumps ${h} m / ${wave} m: ${c.body.position.x >= 100 ? 'crossed' : 'STUCK'} in ${t.toFixed(1)} s, all wheels off ${(100 * air / n).toFixed(0)}%, bottomed ${(100 * bottom / n).toFixed(0)}%, belly contact ${(100 * hull / n).toFixed(0)}%, min uprightness ${minUp.toFixed(2)}`);
}
