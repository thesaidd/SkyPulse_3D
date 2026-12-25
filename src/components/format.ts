import type { Aircraft, Role } from '../types';
import { FT_PER_UNIT, KT_PER_UPS } from '../sim/config';
import { enduranceSeconds, headingDegrees } from '../sim/flight';
import { EMERGENCY_TEXT } from '../sim/missions';

export const ROLE_LABEL: Record<Role, string> = { patrol: 'Devriye', cargo: 'Kargo', recon: 'Keşif' };
export const ROLE_VAR: Record<Role, string> = {
  patrol: 'var(--color-patrol)',
  cargo: 'var(--color-cargo)',
  recon: 'var(--color-recon)',
};

export const feet = (u: number) => Math.round((u * FT_PER_UNIT) / 10) * 10;
export const flightLevel = (u: number) => String(Math.round((u * FT_PER_UNIT) / 100)).padStart(3, '0');
export const groundKnots = (ac: Aircraft) => Math.round(Math.hypot(ac.vel.x, ac.vel.z) * KT_PER_UPS);
export const airKnots = (ac: Aircraft) => Math.round(ac.airspeed * KT_PER_UPS);
export const fpm = (ac: Aircraft) => Math.round((ac.verticalSpeed * FT_PER_UNIT * 60) / 50) * 50;
export const compass = (ac: Aircraft) => String(Math.round(headingDegrees(ac)) % 360).padStart(3, '0');
export const num = (n: number) => n.toLocaleString('tr-TR');

export function clock(seconds: number): string {
  const s = Math.floor(seconds);
  const p = (n: number) => String(n).padStart(2, '0');
  return `${p(Math.floor(s / 3600))}:${p(Math.floor(s / 60) % 60)}:${p(s % 60)}`;
}

export function endurance(ac: Aircraft): string {
  const s = enduranceSeconds(ac);
  return `${Math.floor(s / 60)} dk ${String(Math.floor(s % 60)).padStart(2, '0')} sn`;
}

/** Şeritte ve telemetride kullanılan kısa durum metni. */
export function status(ac: Aircraft): string {
  if (ac.raSense > 0) return 'Kaçınma: tırman';
  if (ac.raSense < 0) return 'Kaçınma: alçal';
  if (ac.raHold) return 'Kaçınma: seviye';
  if (ac.emergency && !['service', 'taxiIn', 'rollout'].includes(ac.phase)) return `Acil: ${EMERGENCY_TEXT[ac.emergency]}`;
  switch (ac.phase) {
    case 'enroute':
      if (ac.deviating) return 'Bölgeyi dolanıyor';
      if (ac.drillSpeed !== null) return 'Tatbikatta';
      return ac.missionId !== null ? 'Göreve gidiyor' : `${ac.waypoints[0]?.name ?? ''} yönünde`;
    case 'loiter':
      return 'Görev alanında';
    case 'rtb':
      return 'Üsse dönüyor';
    case 'hold':
      return 'Beklemede';
    case 'approach':
      return 'Son yaklaşma';
    case 'rollout':
      return 'İniş koşusu';
    case 'taxiIn':
    case 'taxiOut':
      return 'Takside';
    case 'service':
      return ac.electric ? 'Şarj oluyor' : 'Yakıt alıyor';
    case 'takeoff':
    case 'padClimb':
      return 'Kalkışta';
    case 'padDescent':
      return 'Pede iniyor';
  }
}
