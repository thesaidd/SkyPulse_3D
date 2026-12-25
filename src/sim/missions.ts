import type { EmergencyKind, Role } from '../types';
import type { Rng } from './math';
import { nfzDistance } from './navigation';
import { isWater } from './terrain';

interface MissionTemplate {
  title: string;
  role: Role;
  stationTime: number;
  alt: number;
}

const TEMPLATES: readonly MissionTemplate[] = [
  { title: 'Kayıp yürüyüşçü araması', role: 'recon', stationTime: 32, alt: 150 },
  { title: 'Tıbbi malzeme teslimatı', role: 'cargo', stationTime: 14, alt: 120 },
  { title: 'Orman yangını gözlemi', role: 'recon', stationTime: 36, alt: 175 },
  { title: 'Tanımsız temas incelemesi', role: 'patrol', stationTime: 24, alt: 130 },
  { title: 'Köprü hasar tespiti', role: 'patrol', stationTime: 22, alt: 125 },
  { title: 'Su arıtma parçası sevki', role: 'cargo', stationTime: 14, alt: 135 },
];

export function pickMission(rnd: Rng): MissionTemplate & { x: number; z: number } {
  const t = TEMPLATES[Math.floor(rnd() * TEMPLATES.length)];
  for (let i = 0; i < 60; i++) {
    const x = -640 + rnd() * 1400;
    const z = -720 + rnd() * 1300;
    const nearField = z > 230 && x < -120;
    if (nfzDistance(x, z) > 150 && !nearField && !isWater(x, z)) return { ...t, x, z };
  }
  return { ...t, x: 0, z: -380 };
}

export const EMERGENCY_TEXT: Record<EmergencyKind, string> = {
  engine: 'motor arızası',
  link: 'veri bağı kesintisi',
  power: 'güç kaynağı düşüşü',
};

export const EMERGENCY_SQUAWK: Record<EmergencyKind, string> = {
  engine: '7700',
  link: '7600',
  power: '7700',
};
