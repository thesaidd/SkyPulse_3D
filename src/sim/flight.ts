import type { Aircraft, Phase } from '../types';
import { AIRFIELD, APPROACH, DYNAMICS, MIN_AGL, MIN_CITY_ALT, CITY, FUEL } from './config';
import { TAU, bearing, clamp, damp, wrapPi } from './math';
import { approachFix, arcClearance, crabHeading, glideAlt, nfzDistance, steerAroundNfz } from './navigation';
import { padPosition, standPosition } from './fleet';
import { terrainHeight } from './terrain';

/** Uçuş modelinin kuleden (Simulation) beklediği hizmetler. */
export interface FlightContext {
  wind: { x: number; z: number };
  requestRunway(ac: Aircraft): boolean;
  releaseRunway(ac: Aircraft): void;
  holdIndex(ac: Aircraft): number;
  /** Taksi yolunda hemen önünde başka araç var mı? */
  taxiBlocked(ac: Aircraft): boolean;
  onWaypoint(ac: Aircraft): void;
  onPhase(ac: Aircraft, from: Phase): void;
  onDeviation(ac: Aircraft): void;
  onGoAround(ac: Aircraft): void;
}

const dyn = (ac: Aircraft) => (ac.rotor ? DYNAMICS.rotor : DYNAMICS.fixed);

export const isGrounded = (ac: Aircraft) =>
  ac.phase === 'taxiIn' || ac.phase === 'service' || ac.phase === 'taxiOut' || ac.phase === 'rollout';

export function setPhase(ac: Aircraft, phase: Phase, ctx: FlightContext): void {
  const from = ac.phase;
  if (from === phase) return;
  ac.phase = phase;
  ac.phaseTime = 0;
  ac.avoidSide = 0;
  ctx.onPhase(ac, from);
}

/** Araziye ve şehir siluetine göre güvenli asgari irtifa (ileriye bakışlı). */
export function safeAltitude(ac: Aircraft): number {
  if (ac.phaseTime >= ac.floorCheckedAt && ac.phaseTime - ac.floorCheckedAt < 0.2) return ac.floorAlt;
  let ground = 0;
  for (const t of [0, 4, 8, 13]) {
    ground = Math.max(ground, terrainHeight(ac.pos.x + ac.vel.x * t, ac.pos.z + ac.vel.z * t));
  }
  const overCity = Math.hypot(ac.pos.x - CITY.x, ac.pos.z - CITY.z) < CITY.radius + 160;
  ac.floorAlt = Math.max(ground + MIN_AGL, overCity ? MIN_CITY_ALT : 0);
  ac.floorCheckedAt = ac.phaseTime;
  return ac.floorAlt;
}

const ARC_CLEARANCE = 14;

/**
 * Dönüş yayını önceden tarar: kısa yön yasak bölgeden geçiyorsa ve ters yön
 * daha açıksa, uzun yoldan dönülür. İşaretli dönüş açısını verir.
 */
function safeTurn(ac: Aircraft, err: number, radius: number): number {
  if (Math.abs(err) < 0.25 || nfzDistance(ac.pos.x, ac.pos.z) > radius * 2.2 + ARC_CLEARANCE) return err;
  const r = Math.max(radius * 1.12, 8);
  const short = arcClearance(ac.pos, ac.heading, err, r);
  if (short > ARC_CLEARANCE) return err;
  const other = err - Math.sign(err) * TAU;
  return arcClearance(ac.pos, ac.heading, other, r) > short + 1 ? other : err;
}

interface Command {
  course: number;
  alt: number;
  speed: number;
}

/** Otopilot: istenen iz, irtifa ve hıza doğru dinamik sınırlar içinde ilerler. */
function fly(ac: Aircraft, cmd: Command, ctx: FlightContext, dt: number, enforceFloor: boolean): void {
  const d = dyn(ac);
  let course = cmd.course;
  let alt = cmd.alt;
  if (enforceFloor) alt = Math.max(alt, safeAltitude(ac));

  let vsCmd = clamp((alt - ac.pos.y) * 0.55, -d.climb, d.climb);
  if (ac.raHold) {
    vsCmd = enforceFloor && ac.pos.y < safeAltitude(ac) ? d.climb : 0;
  } else if (ac.raSense !== 0) {
    vsCmd = ac.raSense * (d.climb + 1.5);
    if (ac.raSense < 0 && enforceFloor && ac.pos.y < safeAltitude(ac) + 3) vsCmd = Math.max(vsCmd, 0);
    course += ac.raTurn;
  }

  const heading = crabHeading(course, ac.airspeed, ctx.wind);
  const err = safeTurn(ac, wrapPi(heading - ac.heading), Math.hypot(ac.vel.x, ac.vel.z) / d.maxTurn);
  const turnCmd = clamp(err * 1.3, -d.maxTurn, d.maxTurn);
  ac.turnRate += (turnCmd - ac.turnRate) * damp(3.2, dt);
  ac.heading = wrapPi(ac.heading + ac.turnRate * dt);
  ac.airspeed += clamp(cmd.speed - ac.airspeed, -d.accel * dt, d.accel * dt);
  ac.verticalSpeed += (vsCmd - ac.verticalSpeed) * damp(2.4, dt);

  ac.vel.x = Math.sin(ac.heading) * ac.airspeed + ctx.wind.x;
  ac.vel.z = -Math.cos(ac.heading) * ac.airspeed + ctx.wind.z;
  ac.vel.y = ac.verticalSpeed;
  integrate(ac, dt);

  const bank = (ac.turnRate / d.maxTurn) * d.maxBank;
  const pitch = ac.rotor
    ? -0.16 * (ac.airspeed / ac.cruiseSpeed)
    : Math.atan2(ac.verticalSpeed, Math.max(ac.airspeed, 6)) * 0.85;
  settleAttitude(ac, pitch, bank, dt);
}

function integrate(ac: Aircraft, dt: number): void {
  ac.pos.x += ac.vel.x * dt;
  ac.pos.y += ac.vel.y * dt;
  ac.pos.z += ac.vel.z * dt;
}

function settleAttitude(ac: Aircraft, pitch: number, roll: number, dt: number): void {
  ac.pitch += (pitch - ac.pitch) * damp(3, dt);
  ac.roll += (roll - ac.roll) * damp(3.5, dt);
}

/** Yer hareketi: hedefe doğru teker üstünde ilerler, varınca true döner. */
function taxi(ac: Aircraft, tx: number, tz: number, speed: number, dt: number): boolean {
  const dx = tx - ac.pos.x;
  const dz = tz - ac.pos.z;
  const dist = Math.hypot(dx, dz);
  const target = Math.min(speed, 1.2 + dist * 0.6);
  ac.airspeed += clamp(target - ac.airspeed, -4 * dt, 2.5 * dt);
  const step = Math.min(dist, ac.airspeed * dt);
  if (dist > 0.01) {
    ac.heading = wrapPi(ac.heading + clamp(wrapPi(bearing(dx, dz) - ac.heading), -1.4 * dt, 1.4 * dt));
    ac.vel.x = (dx / dist) * ac.airspeed;
    ac.vel.z = (dz / dist) * ac.airspeed;
    ac.pos.x += (dx / dist) * step;
    ac.pos.z += (dz / dist) * step;
  }
  ac.vel.y = 0;
  ac.verticalSpeed = 0;
  ac.pos.y = AIRFIELD.y;
  settleAttitude(ac, 0, 0, dt);
  return dist < 1.2;
}

function park(ac: Aircraft): void {
  ac.vel.x = ac.vel.y = ac.vel.z = 0;
  ac.airspeed = 0;
  ac.verticalSpeed = 0;
  ac.turnRate = 0;
}

/** Merkez etrafında sol tur bekleme yörüngesi. */
export function orbitCourse(ac: Aircraft, cx: number, cz: number, radius: number): number {
  const dx = cx - ac.pos.x;
  const dz = cz - ac.pos.z;
  const d = Math.hypot(dx, dz);
  const toCenter = bearing(dx, dz);
  const k = clamp((d - radius) / radius, -1, 1);
  return toCenter + (Math.PI / 2) * (1 - k);
}

function steerTo(ac: Aircraft, x: number, z: number, ctx: FlightContext): number {
  const s = steerAroundNfz(ac.pos, x, z, ac.avoidSide);
  if (s.deviating && !ac.deviating) ctx.onDeviation(ac);
  ac.avoidSide = s.side;
  ac.deviating = s.deviating;
  return s.course;
}

const cruise = (ac: Aircraft) => ac.drillSpeed ?? ac.cruiseSpeed * (ac.emergency ? 0.85 : 1);

export function stepAircraft(ac: Aircraft, ctx: FlightContext, dt: number): void {
  ac.phaseTime += dt;
  if (!isGrounded(ac)) ac.fuel = Math.max(0.5, ac.fuel - ac.burnRate * dt);
  if (ac.phase !== 'enroute' && ac.phase !== 'rtb') ac.deviating = false;

  switch (ac.phase) {
    case 'enroute': {
      const wp = ac.waypoints[0];
      if (!wp) {
        ctx.onWaypoint(ac);
        return;
      }
      const course = steerTo(ac, wp.x, wp.z, ctx);
      fly(ac, { course, alt: wp.alt ?? ac.layerAlt, speed: cruise(ac) }, ctx, dt, true);
      const dist = Math.hypot(wp.x - ac.pos.x, wp.z - ac.pos.z);
      const behind = Math.abs(wrapPi(bearing(wp.x - ac.pos.x, wp.z - ac.pos.z) - ac.heading)) > 1.75;
      if (dist < dyn(ac).capture || (!ac.rotor && behind && dist < 135)) ctx.onWaypoint(ac);
      return;
    }

    case 'loiter': {
      const wp = ac.waypoints[0];
      if (!wp) {
        setPhase(ac, 'enroute', ctx);
        return;
      }
      const radius = ac.rotor ? 34 : 105;
      let course = orbitCourse(ac, wp.x, wp.z, radius);
      // Yörünge yasak bölgeye taşarsa kaçınma önceliklidir.
      const ahead = { x: ac.pos.x + Math.sin(course) * 60, z: ac.pos.z - Math.cos(course) * 60 };
      const s = steerAroundNfz(ac.pos, ahead.x, ahead.z, ac.avoidSide);
      ac.avoidSide = s.side;
      if (s.deviating) course = s.course;
      fly(ac, { course, alt: wp.alt ?? ac.layerAlt, speed: ac.cruiseSpeed * 0.8 }, ctx, dt, true);
      return;
    }

    case 'rtb': {
      if (ac.rotor) {
        const pad = padPosition(ac.stand);
        const dist = Math.hypot(pad.x - ac.pos.x, pad.z - ac.pos.z);
        const course = steerTo(ac, pad.x, pad.z, ctx);
        // Karşı rüzgarda pede yanaşabilmek için hava hızı rüzgarın üstünde kalır.
        const wind = Math.hypot(ctx.wind.x, ctx.wind.z);
        const speed = Math.min(Math.max(cruise(ac), wind + 4), wind + 3 + dist * 0.16);
        fly(ac, { course, alt: ac.layerAlt, speed }, ctx, dt, true);
        if (dist < 12) setPhase(ac, 'padDescent', ctx);
        return;
      }
      const fix = approachFix(ac.pos.z);
      const dist = Math.hypot(fix.x - ac.pos.x, fix.z - ac.pos.z);
      const course = steerTo(ac, fix.x, fix.z, ctx);
      // Şehirden uzaklaştıkça yaklaşma irtifasına süzül.
      const alt = Math.min(ac.layerAlt, APPROACH.fixAlt + Math.max(0, dist - 90) * 0.32);
      fly(ac, { course, alt, speed: cruise(ac) }, ctx, dt, true);
      if (dist < 330 && dist > 200 && !ctx.requestRunway(ac)) setPhase(ac, 'hold', ctx);
      else if (dist < 55) {
        if (ctx.requestRunway(ac)) setPhase(ac, 'approach', ctx);
        else setPhase(ac, 'hold', ctx);
      }
      return;
    }

    case 'hold': {
      const i = ctx.holdIndex(ac);
      const course = orbitCourse(ac, -930, 190, 120);
      fly(ac, { course, alt: 128 + i * 26, speed: ac.cruiseSpeed * 0.85 }, ctx, dt, true);
      if (ac.phaseTime > 3 && ctx.requestRunway(ac)) setPhase(ac, 'rtb', ctx);
      return;
    }

    case 'approach': {
      const dz = AIRFIELD.runwayZ - ac.pos.z;
      const aligned = Math.abs(dz) < 60 && Math.abs(wrapPi(ac.heading - Math.PI / 2)) < 0.9;
      const course = bearing(aligned ? 85 : 60, dz);
      const speed = Math.max(13, ac.cruiseSpeed * 0.72);
      const alt = Math.min(APPROACH.fixAlt, glideAlt(ac.pos.x));
      const flare = ac.pos.y - AIRFIELD.y < 4;
      fly(ac, { course, alt: flare ? AIRFIELD.y - 1.6 : alt - 1.5, speed }, ctx, dt, false);
      const unstable = ac.pos.x > AIRFIELD.thresholdX - 40 && (Math.abs(dz) > 9 || ac.pos.y > AIRFIELD.y + 34);
      if (unstable) {
        ctx.releaseRunway(ac);
        ctx.onGoAround(ac);
        setPhase(ac, 'rtb', ctx);
        return;
      }
      if (ac.pos.y <= AIRFIELD.y + 0.15) {
        ac.pos.y = AIRFIELD.y;
        ac.heading = Math.PI / 2;
        setPhase(ac, 'rollout', ctx);
      }
      return;
    }

    case 'rollout': {
      const exitX = AIRFIELD.runwayEndX - 18;
      ac.pos.z += (AIRFIELD.runwayZ - ac.pos.z) * damp(1, dt);
      const remaining = exitX - ac.pos.x;
      const target = clamp(remaining * 0.14, 3.5, 20);
      ac.airspeed += clamp(target - ac.airspeed, -3.4 * dt, 2 * dt);
      ac.vel.x = ac.airspeed;
      ac.vel.y = ac.vel.z = 0;
      ac.verticalSpeed = 0;
      ac.turnRate = 0;
      ac.pos.x += ac.airspeed * dt;
      settleAttitude(ac, 0, 0, dt);
      if (remaining <= 0.5) setPhase(ac, 'taxiIn', ctx);
      return;
    }

    case 'taxiIn': {
      const st = standPosition(ac.stand);
      const onRunway = ac.pos.z > AIRFIELD.taxiwayZ + 1.2;
      if (onRunway) {
        taxi(ac, AIRFIELD.runwayEndX - 14, AIRFIELD.taxiwayZ, 5, dt);
        if (ac.pos.z < AIRFIELD.runwayZ - 16) ctx.releaseRunway(ac);
      } else if (ac.pos.x > st.x + 1.2) {
        ctx.releaseRunway(ac);
        taxi(ac, st.x, AIRFIELD.taxiwayZ, ctx.taxiBlocked(ac) ? 0 : 7, dt);
      } else if (taxi(ac, st.x, st.z, 4, dt)) {
        park(ac);
        setPhase(ac, 'service', ctx);
      }
      return;
    }

    case 'service': {
      park(ac);
      settleAttitude(ac, 0, 0, dt);
      ac.pos.y = AIRFIELD.y;
      ac.fuel = Math.min(100, ac.fuel + FUEL.refuelPerSecond * dt);
      if (!ac.rotor) {
        // Geri itme: burun taksi yoluna döner.
        ac.heading = wrapPi(ac.heading + clamp(wrapPi(Math.PI - ac.heading), -0.3 * dt, 0.3 * dt));
      }
      if (ac.fuel >= 98) setPhase(ac, ac.rotor ? 'padClimb' : 'taxiOut', ctx);
      return;
    }

    case 'taxiOut': {
      const holdX = AIRFIELD.thresholdX + 14;
      if (ac.pos.x > holdX + 1.2) {
        if (ac.pos.z < AIRFIELD.taxiwayZ - 1.2 && ac.pos.x > standPosition(ac.stand).x - 1) {
          taxi(ac, standPosition(ac.stand).x, AIRFIELD.taxiwayZ, 4, dt);
        } else taxi(ac, holdX, AIRFIELD.taxiwayZ, ctx.taxiBlocked(ac) ? 0 : 8, dt);
        return;
      }
      if (ac.pos.z < AIRFIELD.taxiwayZ + 2 && !ctx.requestRunway(ac)) {
        park(ac);
        return;
      }
      ctx.requestRunway(ac);
      if (ac.pos.z < AIRFIELD.runwayZ - 1.2) {
        taxi(ac, holdX, AIRFIELD.runwayZ, 5, dt);
        return;
      }
      park(ac);
      ac.heading = wrapPi(ac.heading + clamp(wrapPi(Math.PI / 2 - ac.heading), -1.1 * dt, 1.1 * dt));
      if (Math.abs(wrapPi(ac.heading - Math.PI / 2)) < 0.02) {
        ac.pos.z = AIRFIELD.runwayZ;
        ac.heading = Math.PI / 2;
        setPhase(ac, 'takeoff', ctx);
      }
      return;
    }

    case 'takeoff': {
      const rotate = ac.cruiseSpeed * 0.82;
      if (ac.airspeed < rotate && ac.pos.y <= AIRFIELD.y + 0.1) {
        ac.airspeed += 2.3 * dt;
        ac.vel.x = ac.airspeed;
        ac.vel.y = ac.vel.z = 0;
        ac.pos.x += ac.airspeed * dt;
        settleAttitude(ac, ac.airspeed > rotate * 0.85 ? 0.1 : 0, 0, dt);
        return;
      }
      if (ac.pos.x > AIRFIELD.runwayEndX) ctx.releaseRunway(ac);
      const dz = AIRFIELD.runwayZ - ac.pos.z;
      fly(ac, { course: bearing(110, dz), alt: 140, speed: ac.cruiseSpeed }, ctx, dt, false);
      if (ac.pos.y > AIRFIELD.y + 72) {
        ctx.releaseRunway(ac);
        setPhase(ac, 'enroute', ctx);
      }
      return;
    }

    case 'padDescent': {
      const pad = padPosition(ac.stand);
      const h = ac.pos.y - AIRFIELD.y;
      ac.airspeed += (0 - ac.airspeed) * damp(1.6, dt);
      ac.pos.x += (pad.x - ac.pos.x) * damp(0.9, dt);
      ac.pos.z += (pad.z - ac.pos.z) * damp(0.9, dt);
      ac.vel.x = ac.vel.z = 0;
      ac.verticalSpeed += (-clamp(h * 0.4, 0.9, 7) - ac.verticalSpeed) * damp(2, dt);
      ac.vel.y = ac.verticalSpeed;
      ac.pos.y = Math.max(AIRFIELD.y, ac.pos.y + ac.verticalSpeed * dt);
      ac.turnRate = 0;
      settleAttitude(ac, 0, 0, dt);
      if (ac.pos.y <= AIRFIELD.y + 0.05) {
        park(ac);
        setPhase(ac, 'service', ctx);
      }
      return;
    }

    case 'padClimb': {
      ac.airspeed = 0;
      ac.verticalSpeed += (6 - ac.verticalSpeed) * damp(0.8, dt);
      ac.vel.x = ac.vel.z = 0;
      ac.vel.y = ac.verticalSpeed;
      ac.pos.y += ac.verticalSpeed * dt;
      const wp = ac.waypoints[0];
      if (wp) {
        const want = bearing(wp.x - ac.pos.x, wp.z - ac.pos.z);
        ac.heading = wrapPi(ac.heading + clamp(wrapPi(want - ac.heading), -0.5 * dt, 0.5 * dt));
      }
      settleAttitude(ac, 0, 0, dt);
      if (ac.pos.y > ac.layerAlt - 6) setPhase(ac, 'enroute', ctx);
      return;
    }
  }
}

/** Kalan havada kalış süresi (sim saniyesi). */
export const enduranceSeconds = (ac: Aircraft) => Math.max(0, ac.fuel / ac.burnRate);

export const headingDegrees = (ac: Aircraft) => ((ac.heading / TAU) * 360 + 360) % 360;
