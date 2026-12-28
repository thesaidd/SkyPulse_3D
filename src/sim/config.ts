import { DEG } from './math';

/** 1 sahne birimi = 5 metre. */
export const METERS_PER_UNIT = 5;
export const FT_PER_UNIT = METERS_PER_UNIT * 3.28084;
export const KT_PER_UPS = METERS_PER_UNIT * 1.94384;

export const WORLD_HALF = 1000;

export const CITY = { x: 120, z: -120, radius: 340, pitch: 36, street: 9, maxHeight: 92 } as const;

export const NFZ = { x: 430, z: 390, radius: 170, margin: 34, name: 'KARTAL santrali' } as const;

export const AIRFIELD = {
  y: 2,
  /** Pist merkez hattı; iniş ve kalkış doğuya doğru. */
  runwayZ: 420,
  thresholdX: -760,
  runwayEndX: -340,
  runwayWidth: 22,
  touchdownX: -705,
  taxiwayZ: 388,
  standZ: 364,
  standX: -410,
  standSpacing: 30,
  padX: -650,
  padZ: 474,
  padSpacing: 40,
  tower: { x: -540, z: 318 },
} as const;

export const APPROACH = {
  /** Süzülüş eğimi (yükseklik / mesafe). */
  slope: 0.17,
  fixX: -1215,
  fixOffsetZ: 170,
  fixAlt: 92,
} as const;

export const MIN_CITY_ALT = 106;
export const MIN_AGL = 46;
export const ALT_RANGE = { min: 110, max: 280 } as const;

export const DYNAMICS = {
  fixed: { maxTurn: 0.24, maxBank: 42 * DEG, climb: 7.5, accel: 3.2, capture: 42 },
  rotor: { maxTurn: 0.75, maxBank: 24 * DEG, climb: 6.5, accel: 4.5, capture: 16 },
} as const;

export const FUEL = { bingo: 20, critical: 12, refuelPerSecond: 4.5 } as const;

export const TCAS = {
  taTau: 15,
  taMiss: 55,
  taRange: 58,
  taVertical: 16,
  raTau: 9.5,
  raMiss: 42,
  raRange: 40,
  raVertical: 11,
  /** Çözüm manevrasında hedeflenen dikey ayrılma. */
  safeVertical: 17,
  clearRange: 70,
} as const;
