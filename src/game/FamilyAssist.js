import { BotDriver } from './BotDriver.js';
import { Vec3 } from '../physics/math.js';

/**
 * Family Assist (Sleigh Speedway): per-player driving help, from none to "the kart drives itself and you pick the lane".
 *
 * A hidden BotDriver (the same racing line, braking points and slide-catching as the AI opponents) runs on the
 * player's own kart every physics step. Its steering, throttle and brake are blended with the player's by the
 * Helper Elf level. The physics never changes: help is only ever added to the kart of the player who chose it.
 *
 *  Sparkle  ages 3-6 / first race: auto-steer, auto-throttle and auto-brake. Left/right picks a lane across the track.
 *           The player's brake still slows it. Stability control on. Rescue Reindeer puts a stuck kart back on track.
 *  Jingle   ages 6-9 / casual: strong pull toward the racing line, auto-throttle, auto-brake for corners. The player
 *           steers (and can drive off the line); braking is optional. Stability control and Rescue Reindeer on.
 *  Holly    regular players: no steering help, the player drives; ABS, traction and stability control on.
 *  Frost    racing fans: the raw sim with the car's own assists.
 */
export const HELPER_LEVELS = [
  { id: 'frost', name: 'Frost', blurb: 'No help: the raw kart', steer: 0, lane: false, auto: false, assists: null },
  { id: 'holly', name: 'Holly', blurb: 'You drive; ABS, traction and stability control on', steer: 0, lane: false, auto: false, assists: { abs: true, tcs: true, stability: true } },
  { id: 'jingle', name: 'Jingle', blurb: 'Steering pulls you to the racing line; the kart does the pedals', steer: 0.6, lane: false, auto: true, pace: 0.82, assists: { abs: true, tcs: true, stability: true } },
  { id: 'sparkle', name: 'Sparkle', blurb: 'The kart drives itself; left and right pick your lane', steer: 1, lane: true, auto: true, pace: 0.72, assists: { abs: true, tcs: true, stability: true } },
];
const KEY = 'sleigh.helperLevel';
export function loadHelperLevel() { try { const i = HELPER_LEVELS.findIndex((l) => l.id === localStorage.getItem(KEY)); return i < 0 ? 0 : i; } catch { return 0; } }
export function saveHelperLevel(i) { try { localStorage.setItem(KEY, HELPER_LEVELS[i].id); } catch { /* storage unavailable */ } }

const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const _fwd = new Vec3(), FWD = new Vec3(0, 0, 1);
const LANE = 2.0;   // Sparkle: how far (m) full left or right moves the kart off the racing line

/**
 * Jumps and sharp crests along a racing line, found from the ground itself (any map, no per-map markers): where the
 * slope changes by more than CREST over ~6 m (a kicker's lip, a hump). Returns a weight per line sample: 1 from
 * RUNUP_FULL metres before the lip until AFTER metres past it (the flight and the landing), easing in over the
 * RUNUP metres before that. Where it is 1 the Helper Elf has the wheel: a child weaving on the ramp takes off
 * yawing and lands on one wheel, and no correction after touchdown can save that.
 */
const CREST = 0.3, RUNUP = 40, RUNUP_FULL = 25, AFTER = 30;
const JUMP_CACHE = new WeakMap();
function jumpZones(world, b) {
  const hit = JUMP_CACHE.get(b.line); if (hit) return hit;
  const M = b.M, st = b.step, h = b.line.map((p) => world.heightAt(p.x, p.z));
  const n = Math.max(1, Math.round(3 / st)), slope = (i) => (h[(i + n) % M] - h[(i - n + M) % M]) / (2 * n * st);
  const w = new Float32Array(M), back = Math.round(RUNUP / st), full = Math.round(RUNUP_FULL / st), fwd = Math.round(AFTER / st);
  for (let i = 0; i < M; i++) {
    if (slope((i - n + M) % M) - slope((i + n) % M) < CREST) continue;
    for (let j = -back; j <= fwd; j++) { const k = (i + j + M) % M; w[k] = Math.max(w[k], j >= -full ? 1 : (j + back) / (back - full)); }
  }
  JUMP_CACHE.set(b.line, w);
  return w;
}

export class FamilyAssist {
  /** world must have a circuit (world.track); vehicle = the player's kart */
  constructor(world, vehicle, level = 0, { mapId = null } = {}) {
    this.world = world; this.vehicle = vehicle; this.mapId = mapId;
    this.rescues = 0; this.steerOut = 0; this.brain = null;
    this.setLevel(level);
  }

  get level() { return HELPER_LEVELS[this.levelIndex]; }
  get active() { return this.level.steer > 0 || this.level.auto; }

  setLevel(i) {
    this.levelIndex = clamp(i | 0, 0, HELPER_LEVELS.length - 1);
    const L = this.level, v = this.vehicle;
    // the car's own assists come back at Frost; the others switch theirs on
    v.assists = { ...v.config.assists, ...(L.assists || {}) };
    if (this.active && this.world.track) {
      // no mistakes, no corner-to-corner wobble, no learning: a calm, steady pace on the racing line
      const skill = { name: L.name, grip: L.pace, brake: L.pace, consistency: 0, mistakes: 0, severity: 0, react: 0 };
      if (!this.brain || this.brain.car !== v) {
        const keep = v.directSteer;
        this.brain = new BotDriver(this.world, v, skill, { mapId: this.mapId, learn: false });
        v.directSteer = keep;                // the brain only advises: the player's steering mode stays as it was
        this.brain.idx = this.brain.nearestIndex(v.body.position.x, v.body.position.z);
      } else this.brain.setSkill(skill);
      this.jump = jumpZones(this.world, this.brain);
    }
    this.steerOut = 0;
  }

  /** the player's kart was moved (reset, new spawn, race grid): re-find it on the line */
  relocate() { if (this.brain) { this.brain.idx = this.brain.nearestIndex(this.vehicle.body.position.x, this.vehicle.body.position.z); this.brain.stuck = 0; this.brain._oIdx = null; } }

  /**
   * call every physics step, before vehicle.step(dt). human = the player's input this frame
   * ({steer, throttle, brake, handbrake, clutch}); others = the other cars' vehicles; held = on the grid (no help);
   * wheel = the player uses a steering wheel (their input is already a 1:1 wheel angle).
   * Returns 'rescue' when Rescue Reindeer just put the kart back on the track.
   */
  step(dt, human, others = [], held = false, wheel = false) {
    const L = this.level, v = this.vehicle, b = this.brain;
    if (!this.active || !b || held || human.hold) { if (b) b.stuck = 0; return null; }
    v.directSteer = true;                          // the blend below outputs a wheel angle (as the brain does)
    const jump = this.jump?.[b.idx] ?? 0;          // 1 = on a jump's run-up, flight or landing: the Helper Elf steers

    // Sparkle: the player's left/right picks a lane, and the brain drives it: centred = the racing line, full left or
    // right = up to LANE metres to that side of it (kept inside the kerbs). The lane runs parallel to the racing line,
    // as when a bot moves over to pass, so the brain's heading and cross-track terms agree; a lane measured from the
    // track edge fights the line where it cuts across the track into a corner. It fades in with speed: from a
    // standstill a full lane change asks for full lock, which a solid-axle kart can't pull away on.
    if (L.lane) {
      const s = clamp(human.steer, -1, 1) * (1 - jump);   // over a jump: back to the racing line, lined up for the lip
      // only as far as there's room on that side over the next 25 m: where the racing line already runs along that
      // kerb (an apex), the lane closes up smoothly beforehand instead of cutting the corner
      const side = Math.sign(s), n = Math.round(25 / b.step);
      let room = LANE;
      for (let j = 0; j <= n; j++) { const k = (b.idx + j) % b.M; room = Math.min(room, b.lim[k] - side * b.d[k]); }
      b.laneBias = side * Math.min(Math.abs(s) * LANE, Math.max(0, room)) * clamp((v.speed - 2) / 6, 0, 1);
      b.paceBias = 1 - 0.15 * Math.abs(s);    // off the racing line the corners are a little tighter: take them slower
    } else { b.laneBias = 0; b.paceBias = 1; }
    // a player holding the brake has stopped on purpose: that's not stuck
    if (human.brake > 0.3) b.stuck = 0;
    const resets = b.resets || 0;
    b.drive(dt, others);                           // writes the brain's steer/throttle/brake into v.input
    const rescued = (b.resets || 0) > resets;
    if (rescued) { this.rescues++; this.steerOut = 0; }
    const bot = v.input;

    // steering: the player's stick as a wheel angle (speed-sensitive lock, as in pad mode), blended with the brain's
    let steer = bot.steer;
    if (!L.lane) {
      const cfg = v.config, s = cfg.steering, tf = cfg.tires.front, vf = Math.max(Math.abs(v.forwardSpeed), 1);
      const useful = (cfg.geometry.wheelbase * tf.peakFrictionY * 9.81) / (vf * vf) + tf.peakSlipAngle * Math.PI / 180;
      const max = s.maxAngle * Math.PI / 180, lock = max + (Math.min(max, useful) - max) * s.speedSensitivity;
      const mine = clamp(human.steer, -1, 1) * (wheel ? 1 : lock / max);
      // the more the player steers, the less the brain pulls: they can always take their own line...
      let k = L.steer * (1 - 0.5 * Math.abs(human.steer));
      // ...except to catch a slide (past ~6 degrees of body slip): then the Helper Elf takes the wheel until it's
      // straight again. This is the anti-spin, with _antiSpin() below for slides steering can't catch.
      const take = clamp((Math.abs(v.telemetry.slipAngle || 0) - 0.105) / 0.14, 0, 1);
      k += (1 - k) * Math.max(take, jump);
      steer = mine + (bot.steer - mine) * k;
    }
    // in the air, steering does nothing but set up the landing: the brain keeps chasing a line that moves under the
    // flying kart, and touching down at speed with half lock on is what spins it. Land with the wheels straight.
    if (v.wheels.every((w) => !w.contact)) steer = 0;
    // a quick steering rack: it only stops a pad flick snapping the wheels across. Any slower and it lags the brain's
    // corrections enough to oscillate through a tight hairpin (keyboard steering is already ramped by the InputManager,
    // and Sparkle's lane changes by the brain's 4 m/s sideways limit).
    this.steerOut += clamp(steer - this.steerOut, -10 * dt, 10 * dt);

    // pedals: the brain's throttle and braking, but the player's brake always wins
    let throttle = human.throttle, brake = human.brake;
    this.onJump = jump > 0.5;
    if (L.auto) { throttle = human.brake > 0.1 ? 0 : bot.throttle; brake = Math.max(bot.brake, human.brake); }
    v.setInput({ steer: this.steerOut, throttle, brake, handbrake: L.lane ? 0 : human.handbrake, clutch: 0, hold: false });
    this._antiSpin(dt);
    return rescued ? 'rescue' : null;
  }

  /**
   * Helper Elf magic (deliberately not physics): past 10 degrees of slide, or spinning in the air off a jump, the kart's
   * yaw is eased toward pointing where it's going. Steering alone can't save a kart that lands crooked from a jump or a
   * slide a 4-year-old has made worse, and "Sparkle can't spin" is a promise. It never touches a kart going slowly or
   * backwards (turning on the spot, reversing out of a wall).
   */
  _antiSpin(dt) {
    const v = this.vehicle, body = v.body, vel = body.velocity;
    // slip measured flat (heading vs direction of travel, both projected onto the ground): a kart pitched nose-up off a
    // ramp reads a huge "slip angle" from its own forward vector, and chasing that spins it
    const f = body.localDir(FWD, _fwd), hv = Math.hypot(vel.x, vel.z);
    if (hv < 4 || Math.hypot(f.x, f.z) < 0.3 || f.x * vel.x + f.z * vel.z < 0) return;
    const beta = Math.atan2(f.x * vel.z - f.z * vel.x, f.x * vel.x + f.z * vel.z);   // + = travelling clockwise (right, seen from above) of the nose
    const airborne = v.wheels.every((w) => !w.contact);
    const over = Math.sign(beta) * Math.max(0, Math.abs(beta) - 0.17);
    if (!airborne && !over) return;
    // world yaw rate that turns the nose into the slide (in the air: lines it up with the direction of travel, so the
    // next touchdown is straight). Clockwise from above = -angularVelocity.y.
    const want = airborne ? 3 * beta : 3 * over, now = -body.angularVelocity.y;
    body.angularVelocity.y = -(now + (want - now) * Math.min(1, 6 * dt));
  }

  /** hand the kart back to the player's own steering mode (Frost/Holly, or the assist turned off) */
  release(directSteer) { this.vehicle.directSteer = directSteer; }
}
