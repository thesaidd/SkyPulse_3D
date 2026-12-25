export interface Vec3 {
  x: number;
  y: number;
  z: number;
}

export type Role = 'patrol' | 'cargo' | 'recon';
export type Airframe = 'male' | 'airlifter' | 'delta' | 'heli' | 'quad';

export type Phase =
  | 'enroute'
  | 'loiter'
  | 'rtb'
  | 'hold'
  | 'approach'
  | 'rollout'
  | 'taxiIn'
  | 'service'
  | 'taxiOut'
  | 'takeoff'
  | 'padDescent'
  | 'padClimb';

export type WaypointSource = 'route' | 'user' | 'mission' | 'drill';

export interface Waypoint {
  id: number;
  name: string;
  x: number;
  z: number;
  /** Bu noktaya giderken uçulacak irtifa; yoksa aracın kendi katmanı. */
  alt?: number;
  source: WaypointSource;
}

export type EmergencyKind = 'engine' | 'link' | 'power';

export type AlertLevel = 'none' | 'advisory' | 'resolution';

export interface Aircraft {
  id: string;
  model: string;
  role: Role;
  airframe: Airframe;
  rotor: boolean;
  electric: boolean;

  pos: Vec3;
  /** Yer hızı vektörü (birim/s). */
  vel: Vec3;
  /** 0 = kuzey (-z), saat yönünde artar. */
  heading: number;
  pitch: number;
  roll: number;
  airspeed: number;
  verticalSpeed: number;
  turnRate: number;

  cruiseSpeed: number;
  /** Atanmış irtifa katmanı. */
  layerAlt: number;
  fuel: number;
  burnRate: number;

  phase: Phase;
  phaseTime: number;
  waypoints: Waypoint[];
  stand: number;

  deviating: boolean;
  avoidSide: -1 | 0 | 1;
  alert: AlertLevel;
  /** TCAS dikey komutu: +1 tırman, -1 alçal, 0 yok. */
  raSense: -1 | 0 | 1;
  raTurn: number;
  /** Dikey ayrılma sağlandı; araçlar uzaklaşana dek seviye korunur. */
  raHold: boolean;
  drillSpeed: number | null;
  /** Araziye göre son hesaplanan asgari irtifa ve hesaplandığı faz süresi. */
  floorAlt: number;
  floorCheckedAt: number;

  emergency: EmergencyKind | null;
  missionId: number | null;
  squawk: string;
}

export interface ProximityAlert {
  key: string;
  a: string;
  b: string;
  level: Exclude<AlertLevel, 'none'>;
  /** 3B mesafe (birim). */
  distance: number;
  /** En yakın geçişe kalan süre (s). */
  tcpa: number;
  since: number;
  /** Koşulun son sağlandığı an; uyarı kısa süre daha açık tutulur. */
  lastSeen: number;
  /** Çözüm uygulandı; yatayda ayrışana dek araçlar irtifalarını korur. */
  resolved: boolean;
}

export type MissionState = 'enroute' | 'onStation' | 'done' | 'aborted';

export interface Mission {
  id: number;
  title: string;
  aircraftId: string;
  x: number;
  z: number;
  state: MissionState;
  stationTime: number;
}

export type LogLevel = 'info' | 'ok' | 'warn' | 'alert';

export interface LogEntry {
  id: number;
  time: number;
  level: LogLevel;
  text: string;
  aircraftId?: string;
}

export interface Wind {
  /** knot */
  speed: number;
  /** Rüzgarın estiği yön, derece (meteorolojik). */
  from: number;
}

export interface Building {
  x: number;
  z: number;
  y: number;
  w: number;
  d: number;
  h: number;
  seed: number;
}

export type CameraMode = 'orbit' | 'chase' | 'fpv';
export type VisualFilter = 'night' | 'sunset' | 'thermal';
export type SimSpeed = 1 | 2 | 5;
