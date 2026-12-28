/** Oyun mantığı. Three.js ve DOM bilmez; testler doğrudan bu sınıfı çalıştırır. */
import { WORLD, smooth, type MapDef, type ObjectiveDef, type TargetKind } from './maps';

export type Command = 'form' | 'scan' | 'sar' | 'aid' | 'dive' | 'guard' | 'base';
export type Formation = 'kanat' | 'hat' | 'iz';
export interface Vec { x: number; y: number; z: number }
export interface Craft extends Vec { hdg: number; pitch: number; bank: number; speed: number; hp: number }
export interface Target extends Vec { id: number; kind: TargetKind; obj: number; found: boolean; marked: boolean; done: boolean; pending: boolean }
export interface Drone extends Craft { id: number; jam: number }
export interface Cell { x: number; z: number; done: boolean }
export interface Order { cmd: Command; x: number; z: number; r: number; target: number; eta: number }
export interface Input { turn: number; climb: number; boost: boolean }

export type GameEvent =
  | { type: 'radio'; from: 'us' | 'lider' | 'kanat'; text: string }
  | { type: 'pulse'; from: 'us' | 'lider' | 'kanat'; to: 'us' | 'lider' | 'kanat'; dur: number }
  | { type: 'boom' | 'zap' | 'drop' | 'found' | 'mark' | 'spawn'; at: Vec; target?: number }
  | { type: 'objective'; index: number }
  | { type: 'objectiveDone'; index: number }
  | { type: 'end'; win: boolean; reason: string };

export const COMMAND_NAME: Record<Command, string> = {
  form: 'Kola gir', scan: 'Bölgeyi tara', sar: 'Ara ve kurtar', aid: 'Yardım at', dive: 'Dalış', guard: 'Koru', base: 'İkmal',
};
export const FORMATION_NAME: Record<Formation, string> = { kanat: 'Kanat', hat: 'Yan hat', iz: 'İz' };
export const RADAR_R = 230;
export const JAM_R = 520;
export const MARK_R = 380;
export const LINK_MIN = 0.12;
export const PACKS = 4;
/** 2. İHA'nın kendi kararıyla ikmale döndüğü pil yüzdesi. */
export const LOW_BATTERY = 18;

/** Dönüş ivmesi; küçük haritaya sığması için gerçeğin yaklaşık iki katı. */
const TURN_G = 25;
const clamp = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v));
const wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));
const flat = (a: { x: number; z: number }, b: { x: number; z: number }) => Math.hypot(a.x - b.x, a.z - b.z);
const dist3 = (a: Vec, b: Vec) => Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);
/** Pusula açısı: 0 kuzey (-z), saat yönünde artar. */
const bearing = (a: { x: number; z: number }, b: { x: number; z: number }) => Math.atan2(b.x - a.x, -(b.z - a.z));

export class Game {
  time = 0;
  leader: Craft;
  wing: Craft;
  wingAlive = true;
  respawn = 0;
  spares: number;
  packs = PACKS;
  battery = 100;
  /** Pil yüzünden yarım kalan iş; ikmalden sonra kaldığı yerden sürer. */
  private paused: { mode: Command; order: Order | null; route: { x: number; z: number }[] } | null = null;
  mode: Command = 'form';
  formation: Formation = 'kanat';
  order: Order | null = null;
  /** Lidere ulaşmış ama 2. İHA'ya henüz varmamış emir. */
  queue: Order | null = null;
  linkBase = 1;
  linkWing = 1;
  blocked = false;
  targets: Target[] = [];
  drones: Drone[] = [];
  cells: Cell[] = [];
  objIndex = -1;
  nextObj = 1.5;
  selected = -1;
  point: { x: number; z: number } | null = null;
  events: GameEvent[] = [];
  over: null | 'win' | 'lose' = null;
  autopilot = false;
  score = 0;
  stats = { orders: 0, linkSum: 0, found: 0, aid: 0, struck: 0, lost: 0, queued: 0, done: 0 };
  objectives: ObjectiveDef[];
  readonly base: Vec;
  private route: { x: number; z: number }[] = [];
  private warned = { link: false, wall: false };
  private seq = 1;
  private legTime = 0;
  private pulseAt = 0;

  constructor(readonly map: MapDef, readonly endless = false, private rnd: () => number = Math.random) {
    const [bx, bz] = map.base;
    this.base = { x: bx, y: map.height(bx, bz) + 16, z: bz };
    const hdg = bearing(this.base, { x: 0, z: 0 });
    const y = this.base.y + 70;
    this.leader = { x: bx + Math.sin(hdg) * 90, y, z: bz - Math.cos(hdg) * 90, hdg, pitch: 0, bank: 0, speed: 58, hp: 100 };
    this.wing = { ...this.leader, x: bx + Math.sin(hdg) * 40 + 30, z: bz - Math.cos(hdg) * 40 };
    this.spares = map.spares;
    this.objectives = endless ? [] : [...map.objectives];
    // Kuleler ve istasyonlar görev sırası gelmeden de sahnededir ve etkilidir.
    this.objectives.forEach((o, i) => o.type === 'strike' && o.points.forEach(([k, x, z]) => this.addTarget(k, x, z, i)));
  }

  get objective(): ObjectiveDef | null { return this.objectives[this.objIndex] ?? null; }
  ground(x: number, z: number): number { return Math.max(0, this.map.height(x, z)); }
  get coverage(): number { return this.cells.length ? this.cells.filter((c) => c.done).length / this.cells.length : 0; }
  target(id: number): Target | undefined { return this.targets.find((t) => t.id === id); }

  /** Seçilebilen işler: bilinen ve bitmemiş hedefler. */
  get actionable(): Target[] {
    return this.targets.filter((t) => !t.done && (t.kind === 'jammer' || t.kind === 'radar' || t.found));
  }

  /** Etkin görevin 2. İHA için önerdiği emir; arayüz bu düğmeyi vurgular. */
  get suggested(): Command | null {
    if (this.drones.length && this.objective?.type === 'guard') return 'guard';
    if (this.packs === 0 && this.pendingAid().length) return 'base';
    const o = this.objective;
    if (!o || this.over || this.nextObj > 0) return null;
    if (o.type === 'aid' && !this.pendingAid().length) return null;
    if (o.type === 'sar') return this.pendingAid().length && this.targets.filter((t) => t.obj === this.objIndex).every((t) => t.found) ? 'aid' : 'sar';
    if (o.type === 'strike') return this.targets.some((t) => t.obj === this.objIndex && !t.done && t.marked) ? 'dive' : null;
    return o.type;
  }

  private pendingAid(): Target[] {
    return this.targets.filter((t) => (t.kind === 'aid' || t.kind === 'survivor') && t.found && !t.done);
  }

  private emit(e: GameEvent): void { this.events.push(e); }
  private say(from: 'us' | 'lider' | 'kanat', text: string): void { this.emit({ type: 'radio', from, text }); }

  private addTarget(kind: TargetKind, x: number, z: number, obj: number, found = kind !== 'survivor'): Target {
    const t: Target = { id: this.seq++, kind, x, z, y: this.ground(x, z) + (kind === 'jammer' || kind === 'radar' ? 14 : 2), obj, found, marked: false, done: false, pending: false };
    this.targets.push(t);
    return t;
  }

  /** İki nokta arası bağ kalitesi: mesafe × görüş hattı × parazit. */
  link(a: Vec, b: Vec, range: number): { q: number; blocked: boolean } {
    let q = 1 - smooth(range * 0.3, range, dist3(a, b));
    let blocked = false;
    for (let i = 1; i < 12 && !blocked; i++) {
      const t = i / 12;
      if (this.map.height(a.x + (b.x - a.x) * t, a.z + (b.z - a.z) * t) > a.y + (b.y - a.y) * t) blocked = true;
    }
    if (blocked) q *= 0.3;
    for (const j of this.targets) {
      if (j.kind !== 'jammer' || j.done) continue;
      q *= 0.35 + 0.65 * smooth(JAM_R * 0.3, JAM_R, Math.min(flat(a, j), flat(b, j)));
    }
    return { q, blocked };
  }

  // ---------- Emirler ----------

  cycleTarget(): void {
    const l = this.actionable;
    if (!l.length) return;
    this.point = null;
    this.selected = l[(l.findIndex((t) => t.id === this.selected) + 1) % l.length].id;
  }

  /** Taktik haritaya dokunma: yakın hedefi seçer, yoksa serbest nokta koyar. */
  pick(x: number, z: number): void {
    const near = this.actionable.map((t) => ({ t, d: flat(t, { x, z }) })).sort((a, b) => a.d - b.d)[0];
    if (near && near.d < 90) { this.selected = near.t.id; this.point = null; }
    else { this.point = { x: clamp(x, -WORLD, WORLD), z: clamp(z, -WORLD, WORLD) }; this.selected = -1; }
  }

  cycleFormation(): void {
    this.formation = this.formation === 'kanat' ? 'hat' : this.formation === 'hat' ? 'iz' : 'kanat';
  }

  /** Oyuncu emri. Dönüş değeri: emir yola çıktı mı. */
  command(cmd: Command): boolean {
    if (this.over) return false;
    if (!this.wingAlive) { this.say('lider', 'Yeni 2. İHA henüz kalkmadı, emir verilemiyor.'); return false; }
    const o = this.objective;
    const ord: Order = { cmd, x: 0, z: 0, r: 0, target: -1, eta: 0 };
    if (cmd === 'scan' || cmd === 'sar') {
      if (this.point) { Object.assign(ord, this.point, { r: 140 }); this.point = null; }
      else if (o && (o.type === 'scan' || o.type === 'sar')) Object.assign(ord, { x: o.x, z: o.z, r: o.r });
      else Object.assign(ord, { x: this.leader.x, z: this.leader.z, r: 140 });
    } else if (cmd === 'aid') {
      const t = this.choose(this.pendingAid());
      if (!t) { this.say('lider', 'Yardım bekleyen bir nokta yok. Önce kayıpları bul.'); return false; }
      if (!this.packs) { this.say('kanat', 'Yardım paketim bitti. İkmal için üsse dönmem gerek.'); return false; }
      Object.assign(ord, { x: t.x, z: t.z, target: t.id });
    } else if (cmd === 'dive') {
      const all = this.targets.filter((t) => (t.kind === 'jammer' || t.kind === 'radar') && !t.done);
      const t = this.choose(all.filter((h) => h.marked));
      if (!t) { this.say('lider', all.length ? 'Hedef işaretli değil. Önce liderle yaklaş.' : 'Dalış yapılacak hedef yok.'); return false; }
      Object.assign(ord, { x: t.x, z: t.z, target: t.id });
    } else if (cmd === 'guard' && !this.drones.length) {
      this.say('lider', 'Çevrede tehdit yok.');
      return false;
    }
    this.stats.orders++;
    this.queue = ord;
    if (this.linkWing < LINK_MIN) {
      this.stats.queued++;
      this.say('lider', `Bağ yok. "${COMMAND_NAME[cmd]}" emri sırada bekliyor.`);
      ord.eta = -1;
    } else this.launchOrder(ord);
    return true;
  }

  private choose(l: Target[]): Target | undefined {
    return l.find((t) => t.id === this.selected) ?? [...l].sort((a, b) => Number(b.obj === this.objIndex) - Number(a.obj === this.objIndex) || flat(a, this.wing) - flat(b, this.wing))[0];
  }

  private launchOrder(o: Order): void {
    o.eta = 0.45 + (1 - this.linkWing) * 1.6;
    this.emit({ type: 'pulse', from: 'lider', to: 'kanat', dur: o.eta });
  }

  private accept(o: Order): void {
    this.order = o;
    this.mode = o.cmd;
    this.route = [];
    this.legTime = 0;
    this.paused = null;
    if (o.cmd === 'scan') this.route = this.lanes(o);
    if (o.cmd === 'sar') this.route = this.spiral(o);
    const ack: Record<Command, string> = {
      form: `${FORMATION_NAME[this.formation]} düzenine giriyorum.`, scan: 'Şerit şerit taramaya başlıyorum.',
      sar: 'Merkezden dışa sarmal arama başlıyor.', aid: 'Yardım noktasına gidiyorum.', dive: 'Hedef alındı, dalış için yükseliyorum.',
      guard: 'Dronları karşılıyorum.', base: 'İkmal için üsse dönüyorum.',
    };
    this.say('kanat', ack[o.cmd]);
    this.emit({ type: 'pulse', from: 'kanat', to: 'lider', dur: 0.6 });
  }

  /** Alanı boşluksuz örten gidiş-dönüş şeritleri. */
  private lanes(o: Order): { x: number; z: number }[] {
    const out: { x: number; z: number }[] = [];
    let flip = false;
    for (let dz = -o.r + 25; dz < o.r; dz += 62) {
      const w = Math.sqrt(Math.max(0, o.r * o.r - dz * dz));
      const xs = flip ? [w, -w] : [-w, w];
      for (const dx of xs) out.push({ x: o.x + dx, z: o.z + dz });
      flip = !flip;
    }
    return out;
  }

  private spiral(o: Order): { x: number; z: number }[] {
    const out: { x: number; z: number }[] = [];
    for (let a = 0, r = 60; r < o.r; a += 0.7, r += 7) out.push({ x: o.x + Math.cos(a) * r, z: o.z + Math.sin(a) * r });
    return out;
  }

  // ---------- Adım ----------

  step(dt: number, input: Input): void {
    if (this.over) return;
    this.time += dt;
    this.flyLeader(dt, this.autopilot ? this.auto() : input);
    this.updateLinks(dt);
    this.updateWing(dt);
    this.updateDrones(dt);
    this.updateSensors();
    this.updateHazards(dt);
    this.updateObjective(dt);
    if (this.leader.hp <= 0) this.finish(false, 'Lider İHA düştü. Üs ile takım arasındaki tek köprü koptu.');
  }

  private flyLeader(dt: number, i: Input): void {
    const c = this.leader;
    let turn = clamp(i.turn, -1, 1);
    let climb = clamp(i.climb, -1, 1);
    const edge = Math.max(Math.abs(c.x), Math.abs(c.z)) > WORLD;
    if (edge) {
      turn = clamp(wrap(bearing(c, { x: 0, z: 0 }) - c.hdg) * 2, -1, 1);
      if (!this.warned.wall) this.say('us', 'Görev alanının dışına çıktın, geri çeviriyoruz.');
    }
    this.warned.wall = edge;
    const agl = c.y - this.ground(c.x, c.z);
    if (c.y > 430) climb = Math.min(climb, -0.2);
    // Yatış ve yunuslama gövdenin ataletiyle gecikir; dönüş hızı yatış açısından doğar.
    c.bank += clamp(turn * 1.06 - c.bank, -0.62, 0.62) * Math.min(1, dt * 3.4);
    c.pitch += (climb * 0.46 - c.pitch) * Math.min(1, dt * 2.2);
    c.hdg = wrap(c.hdg + (TURN_G * Math.tan(c.bank) / Math.max(38, c.speed)) * dt);
    // Tırmanış ve sert dönüş hız yer, dalış hız kazandırır.
    const load = 1 / Math.cos(c.bank) - 1;
    c.speed += ((i.boost ? 98 : 60) - c.speed) * dt * 0.75 - (15 * Math.sin(c.pitch) + 4 * load) * dt;
    const g = this.gustAt(c, 0);
    c.bank += g * 0.55 * dt;
    c.pitch += this.gustAt(c, 40) * 0.3 * dt;
    this.advance(c, dt);
    if (agl < 14) {
      c.y = Math.max(c.y, this.ground(c.x, c.z) + 13);
      c.pitch = Math.max(c.pitch, 0.25);
      c.hp -= dt * 7;
    }
  }

  /** Türbülans: yere ve sırtlara yaklaştıkça artar. */
  private gustAt(c: Craft, phase: number): number {
    const t = this.time + phase;
    const n = Math.sin(t * 1.9) * 0.5 + Math.sin(t * 4.3 + 1) * 0.35 + Math.sin(t * 7.7 + 2) * 0.25;
    return n * this.map.gust * (0.35 + 0.65 * Math.exp(-(c.y - this.ground(c.x, c.z)) / 110));
  }

  private advance(c: Craft, dt: number): void {
    const h = Math.cos(c.pitch) * c.speed * dt;
    c.x += Math.sin(c.hdg) * h + this.map.wind[0] * dt;
    c.z += -Math.cos(c.hdg) * h + this.map.wind[1] * dt;
    c.y += Math.sin(c.pitch) * c.speed * dt;
  }

  /** Bir noktaya doğru uçar; araziyi önceden görüp yükselir. */
  private steer(c: Craft, x: number, y: number, z: number, speed: number, dt: number, turnRate = 1.5): void {
    const err = wrap(bearing(c, { x, z }) - c.hdg);
    const turn = clamp(err * 2.2, -1, 1);
    c.bank += (turn - c.bank) * Math.min(1, dt * 5);
    c.hdg = wrap(c.hdg + turn * turnRate * dt);
    c.speed += (speed - c.speed) * Math.min(1, dt * 1.8);
    let floor = this.ground(c.x, c.z) + 24;
    for (const k of [60, 130]) floor = Math.max(floor, this.ground(c.x + Math.sin(c.hdg) * k, c.z - Math.cos(c.hdg) * k) + 24);
    const want = clamp((Math.max(y, floor) - c.y) / 45, -0.7, 0.8);
    c.pitch += (want - c.pitch) * Math.min(1, dt * 3.5);
    this.advance(c, dt);
    c.y = Math.max(c.y, this.ground(c.x, c.z) + 12);
  }

  /** Otomatik pilot: görev noktasının çevresinde, tehlike alanına girmeden tur atar. */
  private auto(): Input {
    const c = this.leader;
    const o = this.objective;
    let goal = { x: 0, z: 0 };
    let r = 150;
    if (o) {
      if (o.type === 'scan' || o.type === 'sar') { goal = o; r = o.r * 0.6; }
      else if (o.type === 'guard') goal = o;
      const mine = this.targets.filter((t) => t.obj === this.objIndex && !t.done && t.found);
      const t = o.type === 'strike' ? mine.find((h) => !h.marked) ?? mine[0] : mine.find((h) => h.id === this.order?.target) ?? mine[0];
      if (t) { goal = t; r = o.type === 'strike' ? 310 : 130; }
    }
    const orbit = (g: { x: number; z: number }, rad: number) => {
      const b = bearing(c, g);
      return b - (Math.PI / 2) * clamp(1 - (flat(c, g) - rad) / 110, 0, 1.6);
    };
    let want = orbit(goal, r);
    for (const t of this.targets) {
      if (t.kind === 'radar' && !t.done && flat(c, t) < RADAR_R + 75 && Math.cos(want - bearing(c, t)) > 0) want = orbit(t, RADAR_R + 70);
    }
    let floor = 0;
    for (const k of [0, 80, 170, 260]) floor = Math.max(floor, this.ground(c.x + Math.sin(c.hdg) * k, c.z - Math.cos(c.hdg) * k));
    return { turn: clamp(wrap(want - c.hdg) * 1.6, -1, 1), climb: clamp((floor + 85 - c.y) / 45, -0.8, 1), boost: flat(c, goal) > r + 260 };
  }

  private updateLinks(dt: number): void {
    this.linkBase = this.link(this.base, this.leader, 2600).q;
    const w = this.wingAlive ? this.link(this.leader, this.wing, this.map.linkRange) : { q: 0, blocked: false };
    this.linkWing = w.q;
    this.blocked = w.blocked;
    this.stats.linkSum += (this.wingAlive ? w.q : 1) * dt;
    if (!this.wingAlive) return;

    const up = w.q >= LINK_MIN;
    if (!up && !this.warned.link) this.say('lider', w.blocked ? '2. İHA ile bağ koptu, arada tepe var. Yüksel.' : '2. İHA ile bağ koptu. Yaklaş.');
    if (up && this.warned.link) this.say('kanat', 'Bağ geri geldi, seni duyuyorum.');
    this.warned.link = !up;
    if (up) {
      // Bağ yokken bulunanlar şimdi raporlanır.
      for (const t of this.targets) if (t.pending) { t.pending = false; this.reveal(t, 'kanat'); }
      if (this.time > this.pulseAt) {
        this.pulseAt = this.time + 3.2;
        this.emit({ type: 'pulse', from: 'kanat', to: 'lider', dur: 0.8 });
      }
    }
    const q = this.queue;
    if (!q) return;
    if (q.eta < 0) { if (up) this.launchOrder(q); return; }
    if (!up) { q.eta = -1; return; }
    q.eta -= dt;
    if (q.eta <= 0) { this.queue = null; this.accept(q); }
  }

  private updateWing(dt: number): void {
    if (!this.wingAlive) {
      if (this.respawn > 0 && (this.respawn -= dt) <= 0) {
        this.wingAlive = true;
        this.wing = { x: this.base.x, y: this.base.y + 20, z: this.base.z, hdg: bearing(this.base, this.leader), pitch: 0.3, bank: 0, speed: 90, hp: 100 };
        this.packs = PACKS;
        this.battery = 100;
        this.paused = null;
        this.mode = 'form';
        this.emit({ type: 'spawn', at: { ...this.wing } });
        this.say('us', 'Yeni 2. İHA havada. Lider, kontrol sende.');
      }
      return;
    }
    const w = this.wing;
    const l = this.leader;
    const cruise = (x: number, z: number, agl: number, speed: number) => this.steer(w, x, this.ground(x, z) + agl, z, speed, dt);
    const back = (text: string) => { this.mode = 'form'; this.order = null; this.say('kanat', text); };

    this.battery = Math.max(0, this.battery - dt * 0.5 * (0.4 + (0.6 * w.speed) / 80));
    if (this.battery < LOW_BATTERY && this.mode !== 'base' && this.mode !== 'dive') {
      this.paused = this.mode === 'form' ? null : { mode: this.mode, order: this.order, route: [...this.route] };
      this.mode = 'base';
      this.order = null;
      this.say('kanat', `Pil yüzde ${LOW_BATTERY}. Kendi kararımla ikmale dönüyorum.`);
    }
    if (this.battery <= 0) w.hp = 0;

    switch (this.mode) {
      case 'form': {
        const off: Record<Formation, [number, number]> = { kanat: [30, -26], hat: [44, 0], iz: [0, -44] };
        const [r, f] = off[this.formation];
        const s = Math.sin(l.hdg), c = Math.cos(l.hdg);
        const sx = l.x + c * r + s * f, sz = l.z + s * r - c * f;
        const d = flat(w, { x: sx, z: sz });
        const along = (sx - w.x) * s - (sz - w.z) * c;
        if (d > 160) cruise(sx, sz, Math.max(40, l.y - this.ground(sx, sz)), 118);
        else this.steer(w, sx + s * 70, l.y, sz - c * 70, clamp(l.speed + along * 0.9, 34, 135), dt, 1.9);
        break;
      }
      case 'scan':
      case 'sar': {
        const p = this.route[0];
        const o = this.objective;
        const found = o?.type === 'sar' && this.targets.filter((t) => t.obj === this.objIndex).every((t) => t.found || t.pending);
        if (!p || (this.mode === 'sar' && found)) { back(this.mode === 'scan' ? 'Tarama bitti, kola dönüyorum.' : 'Arama bitti, kola dönüyorum.'); break; }
        cruise(p.x, p.z, 58, 82);
        // Dönüş yarıçapına sığmayan nokta çevresinde sonsuza dek dönmesin.
        if (flat(w, p) < 36 || (this.legTime += dt) > 9) { this.route.shift(); this.legTime = 0; }
        break;
      }
      case 'aid': {
        const t = this.target(this.order?.target ?? -1);
        if (!t || t.done) {
          const next = this.pendingAid().sort((a, b) => flat(a, w) - flat(b, w))[0];
          if (next && this.packs > 0) this.order = { cmd: 'aid', x: next.x, z: next.z, r: 0, target: next.id, eta: 0 };
          else if (next) { this.mode = 'base'; this.say('kanat', 'Paket bitti, ikmale gidip geleceğim.'); }
          else back('Yardımlar yerinde, kola dönüyorum.');
          break;
        }
        const d = flat(w, t);
        cruise(t.x, t.z, 46, d < 160 ? 56 : 96);
        if (d < 36) {
          t.done = true;
          this.packs--;
          this.stats.aid++;
          this.score += 150;
          this.emit({ type: 'drop', at: { ...w }, target: t.id });
          this.say('kanat', `Paket bırakıldı. Kalan paket: ${this.packs}.`);
        }
        break;
      }
      case 'dive': {
        const t = this.target(this.order?.target ?? -1);
        if (!t || t.done) { back('Hedef artık yok, kola dönüyorum.'); break; }
        const d = flat(w, t);
        if (d > 210) this.steer(w, t.x, t.y + 130, t.z, 112, dt);
        else {
          // Çizgi film tadında son süzülüş: burun hedefe döner, hız artar.
          const k = Math.min(1, dt * 5);
          w.hdg = wrap(w.hdg + wrap(bearing(w, t) - w.hdg) * k);
          w.pitch += (Math.atan2(t.y - w.y, Math.max(d, 1)) - w.pitch) * k;
          w.bank *= 1 - k;
          w.speed += (150 - w.speed) * Math.min(1, dt * 2);
          this.advance(w, dt);
        }
        if (dist3(w, t) < 20 || (d < 210 && w.y < this.map.height(w.x, w.z) + 2 && d < 60)) {
          t.done = true;
          this.stats.struck++;
          this.score += 400;
          this.emit({ type: 'boom', at: { x: t.x, y: t.y, z: t.z }, target: t.id });
          this.say('lider', t.kind === 'jammer' ? 'Parazit kulesi sustu. Bağ temizleniyor.' : 'İstasyon devre dışı. Yol açık.');
          this.loseWing();
        }
        break;
      }
      case 'guard': {
        const near = [...this.drones].sort((a, b) => dist3(a, l) - dist3(b, l))[0];
        if (!near) { back('Gökyüzü temiz, kola dönüyorum.'); break; }
        this.steer(w, near.x, near.y + 8, near.z, 112, dt, 2);
        break;
      }
      case 'base': {
        const d = flat(w, this.base);
        this.steer(w, this.base.x, this.base.y + 30, this.base.z, d < 200 ? 60 : 118, dt);
        if (d < 45) {
          this.packs = PACKS;
          this.battery = 100;
          w.hp = 100;
          if (this.paused) {
            ({ mode: this.mode, order: this.order, route: this.route } = this.paused);
            this.paused = null;
            this.legTime = 0;
            this.say('kanat', 'Pil dolu. Yarım kalan göreve dönüyorum.');
            break;
          }
          if (this.pendingAid().length) { this.mode = 'aid'; this.order = null; this.say('kanat', 'İkmal tamam, yardıma devam.'); }
          else back('İkmal tamam, geliyorum.');
        }
        break;
      }
    }
    if (this.wingAlive && w.hp <= 0) {
      this.emit({ type: 'boom', at: { ...w } });
      this.say('lider', '2. İHA’yı kaybettik.');
      this.stats.lost++;
      this.loseWing();
    }
  }

  private loseWing(): void {
    this.wingAlive = false;
    this.order = this.queue = null;
    this.warned.link = false;
    this.mode = 'form';
    if (this.spares > 0) { this.spares--; this.respawn = 5; }
  }

  private spawnDrones(o: { x: number; z: number; n: number }): void {
    for (let i = 0; i < o.n; i++) {
      const a = (i / o.n) * Math.PI * 2 + this.rnd();
      const x = clamp(o.x + Math.cos(a) * 420, -WORLD, WORLD), z = clamp(o.z + Math.sin(a) * 420, -WORLD, WORLD);
      this.drones.push({ id: this.seq++, x, z, y: this.ground(x, z) + 90, hdg: 0, pitch: 0, bank: 0, speed: 45, hp: 1, jam: 0 });
    }
  }

  private updateDrones(dt: number): void {
    const l = this.leader;
    for (const d of this.drones) {
      const wob = Math.sin(this.time * 1.3 + d.id * 2) * 40;
      this.steer(d, l.x + wob, l.y + Math.cos(this.time + d.id) * 12, l.z - wob, 51, dt, 0.9);
      if (dist3(d, l) < 34) l.hp -= dt * 5;
      const hunting = this.wingAlive && this.mode === 'guard' && dist3(d, this.wing) < 75;
      d.jam = hunting ? d.jam + dt : Math.max(0, d.jam - dt);
      if (d.jam > 0.9) {
        d.hp = 0;
        this.score += 120;
        this.emit({ type: 'zap', at: { x: d.x, y: d.y, z: d.z } });
      }
    }
    this.drones = this.drones.filter((d) => d.hp > 0);
  }

  private updateSensors(): void {
    const l = this.leader, w = this.wing;
    const sees = (c: Craft, p: { x: number; z: number }, r: number) => flat(c, p) < r && c.y - this.ground(c.x, c.z) < 170;
    for (const c of this.cells) if (!c.done && (sees(l, c, 40) || (this.wingAlive && sees(w, c, 48)))) c.done = true;
    for (const t of this.targets) {
      if (t.done) continue;
      if (t.kind === 'survivor' && !t.found) {
        if (sees(l, t, 55)) { t.pending = false; this.reveal(t, 'lider'); }
        else if (!t.pending && this.wingAlive && (this.mode === 'sar' || this.mode === 'scan') && sees(w, t, 55)) {
          if (this.linkWing >= LINK_MIN) this.reveal(t, 'kanat');
          else t.pending = true;
        }
      } else if (!t.marked && (t.kind === 'jammer' || t.kind === 'radar') && dist3(l, t) < MARK_R) {
        t.marked = true;
        this.emit({ type: 'mark', at: t, target: t.id });
        this.say('lider', `${t.kind === 'jammer' ? 'Parazit kulesi' : 'Savunma istasyonu'} işaretlendi. Dalış emri verilebilir.`);
      }
    }
  }

  private reveal(t: Target, by: 'lider' | 'kanat'): void {
    t.found = true;
    this.stats.found++;
    this.score += 100;
    this.emit({ type: 'found', at: t, target: t.id });
    this.say(by, 'Birini buldum, konumu paylaşıyorum.');
  }

  private updateHazards(dt: number): void {
    for (const t of this.targets) {
      if (t.kind !== 'radar' || t.done) continue;
      if (flat(this.leader, t) < RADAR_R) this.leader.hp -= dt * 9;
      if (this.wingAlive && this.mode !== 'dive' && flat(this.wing, t) < RADAR_R) this.wing.hp -= dt * 6;
    }
    if (flat(this.leader, this.base) < 130) this.leader.hp = Math.min(100, this.leader.hp + dt * 14);
  }

  // ---------- Görev akışı ----------

  private updateObjective(dt: number): void {
    if (this.nextObj > 0) {
      if ((this.nextObj -= dt) <= 0) this.beginObjective();
      return;
    }
    const o = this.objective;
    if (!o) return;
    const mine = this.targets.filter((t) => t.obj === this.objIndex);
    const done = o.type === 'scan' ? this.coverage >= 0.92 : o.type === 'guard' ? !this.drones.length : mine.every((t) => t.done);
    if (done) {
      this.score += 500;
      this.stats.done++;
      this.cells = [];
      this.selected = -1;
      this.point = null;
      this.emit({ type: 'objectiveDone', index: this.objIndex });
      if (!this.endless && this.objIndex === this.objectives.length - 1) {
        this.score += Math.round(Math.max(0, this.map.par - this.time) * 5 + this.leader.hp * 5);
        this.finish(true, 'Bütün görevler tamamlandı.');
      } else this.nextObj = 3.2;
      return;
    }
    if (!this.wingAlive && this.respawn <= 0) this.finish(false, 'Yedek 2. İHA kalmadı. Takım görevi tek başına bitiremez.');
  }

  private beginObjective(): void {
    this.objIndex++;
    if (this.endless) this.objectives.push(this.randomObjective());
    const o = this.objective!;
    if (o.type === 'scan') {
      for (let x = -o.r; x <= o.r; x += 38) for (let z = -o.r; z <= o.r; z += 38) {
        if (Math.hypot(x, z) < o.r * 0.95) this.cells.push({ x: o.x + x, z: o.z + z, done: false });
      }
    } else if (o.type === 'sar') {
      for (let i = 0; i < o.n; i++) {
        const a = ((i + this.rnd() * 0.7) / o.n) * Math.PI * 2, r = o.r * (0.35 + this.rnd() * 0.45);
        this.addTarget('survivor', o.x + Math.cos(a) * r, o.z + Math.sin(a) * r, this.objIndex);
      }
    } else if (o.type === 'aid') for (const [x, z] of o.points) this.addTarget('aid', x, z, this.objIndex);
    else if (o.type === 'guard') this.spawnDrones(o);
    else if (this.endless) for (const [k, x, z] of o.points) this.addTarget(k, x, z, this.objIndex);
    this.emit({ type: 'pulse', from: 'us', to: 'lider', dur: 1 });
    this.say('us', o.brief);
    this.emit({ type: 'objective', index: this.objIndex });
  }

  /** Serbest devriye: üs, giderek zorlaşan rastgele görevler üretir. */
  private randomObjective(): ObjectiveDef {
    const lvl = 1 + Math.floor(this.objIndex / 4);
    const spot = (): [number, number] => {
      for (let i = 0; i < 40; i++) {
        const x = (this.rnd() - 0.5) * 1500, z = (this.rnd() - 0.5) * 1500;
        if (flat({ x, z }, this.base) > 420) return [x, z];
      }
      return [0, 0];
    };
    const [x, z] = spot();
    if (this.objIndex > 0 && this.objIndex % 3 === 0) this.spares++;
    switch (this.objIndex % 5) {
      case 0: return { type: 'scan', title: 'Bölge taraması', brief: 'Yeni bölge açıldı. Tamamını tara.', x, z, r: 170 };
      case 1: return { type: 'sar', title: 'Kayıp ihbarı', brief: 'Kayıp ihbarı aldık. Bul ve yardım gönder.', x, z, r: 190, n: Math.min(5, 2 + lvl) };
      case 2: return { type: 'strike', title: 'Yeni istasyon', brief: 'İnsansız bir istasyon yayına başladı. İşaretle ve sustur.', points: [[this.rnd() < 0.5 ? 'jammer' : 'radar', x, z]] };
      case 3: return { type: 'guard', title: 'Dron sürüsü', brief: 'Sürü yaklaşıyor. 2. İHA’yı korumaya al.', x, z, n: 2 + lvl * 2 };
      default: return { type: 'aid', title: 'Acil yardım', brief: 'İki noktaya acil yardım gerekiyor.', points: [[x, z], spot()] };
    }
  }

  private finish(win: boolean, reason: string): void {
    this.over = win ? 'win' : 'lose';
    this.emit({ type: 'end', win, reason });
  }
}
