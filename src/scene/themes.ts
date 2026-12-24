import * as THREE from 'three';
import type { Role, VisualFilter } from '../types';

export interface Theme {
  skyTop: string;
  skyMid: string;
  horizon: string;
  sun: string;
  sunStrength: number;
  stars: number;
  fogDensity: number;
  ground: string;
  groundHigh: string;
  water: string;
  grid: string;
  gridStrength: number;
  contour: string;
  street: string;
  building: string;
  buildingTop: string;
  edge: string;
  windowWarm: string;
  windowCool: string;
  windowStrength: number;
  hemiSky: string;
  hemiGround: string;
  hemi: number;
  key: string;
  keyIntensity: number;
  hull: string;
  hullGlow: number;
  bloom: number;
  exposure: number;
  thermal: boolean;
}

export const THEMES: Record<VisualFilter, Theme> = {
  night: {
    skyTop: '#01040a', skyMid: '#051421', horizon: '#0e3144', sun: '#5e9ec0', sunStrength: 0.12, stars: 1,
    fogDensity: 0.00046,
    ground: '#040b12', groundHigh: '#0b2430', water: '#020910', grid: '#1fa0b4', gridStrength: 0.42, contour: '#1c6f86',
    street: '#e6913a', building: '#07111b', buildingTop: '#0f2a3a', edge: '#2fb6d6',
    windowWarm: '#ffc070', windowCool: '#8fd8ff', windowStrength: 1.1,
    hemiSky: '#7fb8d8', hemiGround: '#0a1a24', hemi: 1.1, key: '#b9dcf5', keyIntensity: 2.2,
    hull: '#8fa3b0', hullGlow: 0.05, bloom: 0.62, exposure: 1.12, thermal: false,
  },
  sunset: {
    skyTop: '#101332', skyMid: '#5b2c56', horizon: '#ef7a45', sun: '#ffc27a', sunStrength: 1.5, stars: 0.12,
    fogDensity: 0.00044,
    ground: '#120d1c', groundHigh: '#4a2a3e', water: '#3a1f3c', grid: '#ff8d6b', gridStrength: 0.24, contour: '#b45a60',
    street: '#ffb060', building: '#1a1226', buildingTop: '#5a3248', edge: '#ff9a72',
    windowWarm: '#ffc878', windowCool: '#ffe6c0', windowStrength: 0.75,
    hemiSky: '#c78aa0', hemiGround: '#2a1a2c', hemi: 1.3, key: '#ffb173', keyIntensity: 3.4,
    hull: '#a89a9c', hullGlow: 0.04, bloom: 0.5, exposure: 0.98, thermal: false,
  },
  thermal: {
    skyTop: '#020202', skyMid: '#050505', horizon: '#0c0c0c', sun: '#000000', sunStrength: 0, stars: 0,
    fogDensity: 0.00036,
    ground: '#181818', groundHigh: '#343434', water: '#030303', grid: '#3a3a3a', gridStrength: 0.12, contour: '#2a2a2a',
    street: '#6a6a6a', building: '#303030', buildingTop: '#6a6a6a', edge: '#5c5c5c',
    windowWarm: '#8a8a8a', windowCool: '#6e6e6e', windowStrength: 0.45,
    hemiSky: '#ffffff', hemiGround: '#555555', hemi: 1, key: '#ffffff', keyIntensity: 0.6,
    hull: '#ffffff', hullGlow: 0.8, bloom: 0.35, exposure: 1, thermal: true,
  },
};

export const ROLE_COLOR: Record<Role, string> = {
  patrol: '#62c8ff',
  cargo: '#ffb24a',
  recon: '#c3a2ff',
};
export const ALERT_COLOR = '#ff4d58';
export const ADVISORY_COLOR = '#ffd34d';

/** Tüm özel gölgelendiricilerin paylaştığı değişkenler. */
export function createSharedUniforms() {
  const c = () => ({ value: new THREE.Color() });
  return {
    uTime: { value: 0 },
    uSweep: { value: 0 },
    uPixel: { value: 1 },
    uFogColor: c(),
    uFogDensity: { value: 0.0006 },
    uGround: c(),
    uGroundHigh: c(),
    uWater: c(),
    uGrid: c(),
    uGridStrength: { value: 0.5 },
    uContour: c(),
    uStreet: c(),
    uBuilding: c(),
    uBuildingTop: c(),
    uEdge: c(),
    uWindowWarm: c(),
    uWindowCool: c(),
    uWindowStrength: { value: 1 },
    uSkyTop: c(),
    uSkyMid: c(),
    uSun: c(),
    uSunStrength: { value: 0 },
    uStars: { value: 1 },
    uThermal: { value: 0 },
  };
}
export type SharedUniforms = ReturnType<typeof createSharedUniforms>;

export function applyThemeUniforms(u: SharedUniforms, t: Theme): void {
  u.uFogColor.value.set(t.horizon).multiplyScalar(t.thermal ? 1 : 0.82);
  u.uFogDensity.value = t.fogDensity;
  u.uGround.value.set(t.ground);
  u.uGroundHigh.value.set(t.groundHigh);
  u.uWater.value.set(t.water);
  u.uGrid.value.set(t.grid);
  u.uGridStrength.value = t.gridStrength;
  u.uContour.value.set(t.contour);
  u.uStreet.value.set(t.street);
  u.uBuilding.value.set(t.building);
  u.uBuildingTop.value.set(t.buildingTop);
  u.uEdge.value.set(t.edge);
  u.uWindowWarm.value.set(t.windowWarm);
  u.uWindowCool.value.set(t.windowCool);
  u.uWindowStrength.value = t.windowStrength;
  u.uSkyTop.value.set(t.skyTop);
  u.uSkyMid.value.set(t.skyMid);
  u.uSun.value.set(t.sun);
  u.uSunStrength.value = t.sunStrength;
  u.uStars.value = t.stars;
  u.uThermal.value = t.thermal ? 1 : 0;
}

export const FOG_GLSL = /* glsl */ `
  uniform vec3 uFogColor;
  uniform float uFogDensity;
  float fogFactor(float d) { float f = d * uFogDensity; return 1.0 - exp(-f * f); }
  vec3 applyFog(vec3 c, float d) { return mix(c, uFogColor, fogFactor(d)); }
`;

export const HASH_GLSL = /* glsl */ `
  float hash12(vec2 p) {
    vec3 p3 = fract(vec3(p.xyx) * 0.1031);
    p3 += dot(p3, p3.yzx + 33.33);
    return fract((p3.x + p3.y) * p3.z);
  }
`;
