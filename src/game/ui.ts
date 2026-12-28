/** Menü, gösterge ve bitiş ekranı. Dış metin içermez; bütün içerik haritalar dosyasından gelir. */
import { MAPS, WORLD, type MapDef } from './maps';
import { COMMAND_NAME, FORMATION_NAME, LINK_MIN, RADAR_R, type Command, type Game, type GameEvent, type Vec } from './sim';
import type { View } from './view';

const I: Record<string, string> = {
  form: '<path d="M12 3l4 8h-8zM5 14l3 6H2zM19 14l3 6h-6z"/>',
  scan: '<path d="M3 5h18M21 5v5H3v5h18v4H3" />',
  sar: '<circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="4"/><path d="M5.6 5.6l3.6 3.6M18.4 5.6l-3.6 3.6M5.6 18.4l3.6-3.6M18.4 18.4l-3.6-3.6"/>',
  aid: '<path d="M4 9a8 6 0 0116 0zM4 9l6 6M20 9l-6 6M8 15h8v6H8z"/>',
  dive: '<path d="M4 4l11 11M15 7v8H7"/><path d="M4 21h16"/>',
  guard: '<path d="M12 3l8 3v6c0 5-4 8-8 9-4-1-8-4-8-9V6z"/>',
  base: '<path d="M20 12a8 8 0 11-2.5-5.8M20 3v5h-5"/><path d="M12 8v8M8 12h8"/>',
  boost: '<path d="M5 5l7 7-7 7M12 5l7 7-7 7"/>',
  cam: '<path d="M3 8h4l2-3h6l2 3h4v11H3z"/><circle cx="12" cy="13" r="3.5"/>',
  map: '<path d="M3 6l6-2 6 2 6-2v14l-6 2-6-2-6 2zM9 4v14M15 6v14"/>',
  pause: '<path d="M8 5v14M16 5v14"/>',
  auto: '<path d="M12 3v3M4 9h16v10H4zM9 13v2M15 13v2"/>',
  next: '<circle cx="12" cy="12" r="7"/><path d="M12 2v5M12 17v5M2 12h5M17 12h5"/>',
  star: '<path d="M12 3l2.7 5.8 6.3.8-4.6 4.3 1.2 6.3L12 17.1l-5.6 3.1 1.2-6.3L3 9.6l6.3-.8z"/>',
};
const icon = (n: string) => `<svg viewBox="0 0 24 24" aria-hidden="true">${I[n]}</svg>`;
export const CMDS: Command[] = ['form', 'scan', 'sar', 'aid', 'dive', 'guard', 'base'];
const WHO = { us: 'Üs', lider: '1. İHA', kanat: '2. İHA' };

const LESSONS: [string, string][] = [
  ['Haberleşme zinciri', 'Üs yalnız lider İHA ile konuşur. 2. İHA görevlerini liderden alır, bulduklarını da lidere bildirir. Lider düşerse zincir kopar.'],
  ['Menzil ve parazit', 'Telsiz sinyali mesafe arttıkça zayıflar. Aynı frekansta yayın yapan bir kaynak da bağı bozar. Zayıf bağda emir geç ulaşır.'],
  ['Görüş hattı', 'Arada dağ ya da mesa varsa sinyal kesilir. Yükselmek çoğu zaman bağı geri getirir.'],
  ['Otonomi', '2. İHA emri aldıktan sonra kendi başına uygular. Bağ kopsa da işini bitirir, bilgiyi saklar ve bağ gelince raporlar.'],
  ['Tarama yolları', 'Bir alanı boşluksuz görmek için şerit şerit uçulur. Bir kişinin olası yeri biliniyorsa merkezden dışa sarmal daha çabuk bulur.'],
  ['Kol düzeni', '2. İHA, liderin konumuna göre sabit bir yer tutar: kanat, yan hat ya da iz. Liderin hızına ve dönüşüne sürekli uyum sağlar.'],
];

const NOTES: Record<string, [string, string]> = {
  range: ['Bağ mesafeyle zayıflar', 'Lideri 2. İHA’ya yaklaştır. Bekleyen emir kendiliğinden ulaşır.'],
  block: ['Görüş hattı kapandı', 'Arada tepe var. Yükselirsen sinyal yeniden geçer.'],
  jam: ['Parazit bölgesi', 'Kule aynı frekansta yayın yapıyor. Bağ kalitesi düşer, emirler gecikir.'],
  chain: ['Neden 2. İHA doğrudan üsse bağlı değil?', 'Tek muhatap olunca üs sadeleşir, 2. İHA uzakta da çalışır. Bedeli: lider kritik halkadır.'],
  battery: ['Pil ve otonom karar', '2. İHA pilini kendi izler. Yüzde 18’de işi bırakıp ikmale döner, sonra kaldığı yerden sürer.'],
  auto: ['2. İHA artık otonom', 'Emri aldı, rotasını kendi çizdi. Sen bu sırada başka işe bakabilirsin.'],
};

export interface Save { stars: Record<string, boolean[]>; best: number; muted: boolean; seen: string[] }
export const save: Save = { stars: {}, best: 0, muted: false, seen: [] };
try { Object.assign(save, JSON.parse(localStorage.getItem('ikili-kol') ?? '{}')); } catch { /* kayıt yok */ }
export const store = () => { try { localStorage.setItem('ikili-kol', JSON.stringify(save)); } catch { /* gizli pencere */ } };

export interface Actions {
  start(map: MapDef, endless: boolean): void; preview(map: MapDef): void; command(c: Command): void;
  pause(on: boolean): void; menu(): void; retry(): void; camera(): void; auto(): void; target(): void; formation(): void; mute(): void; click(): void;
}

export class Ui {
  private root = document.getElementById('ui')!;
  private $ = <T extends HTMLElement = HTMLElement>(s: string) => this.root.querySelector<T>(s)!;
  private marks: HTMLElement[] = [];
  private terrain: HTMLCanvasElement | null = null;
  private noteFor = 0;
  private selected = 0;
  private quizDone = false;
  screen: 'menu' | 'play' | 'pause' | 'map' | 'learn' | 'end' = 'menu';
  readonly touch = matchMedia('(pointer: coarse)').matches;

  constructor(private act: Actions, private view: View) {
    document.body.classList.toggle('touch', this.touch);
    this.root.innerHTML = `
<section id="menu" class="screen">
  <header><h1>İkili Kol</h1><p>Lider İHA’yı sen uçur. Üssün görevlerini 2. İHA’ya aktar, takımı eve getir.</p></header>
  <div class="maps" role="listbox" aria-label="Haritalar"></div>
  <div class="row"><button class="go" id="start">Göreve başla</button><button class="ghost" id="endless">Serbest devriye</button><button class="ghost" id="learn">Nasıl çalışır?</button></div>
</section>
<section id="hud" hidden>
  <div id="marks"></div>
  <div class="tl"><div id="obj"><h2></h2><p></p><div class="bar"><i></i></div></div><div id="radio" aria-live="polite"></div></div>
  <div id="chain"><div class="n us">Üs</div><div class="l a"><i></i><b></b></div><div class="n one">1</div><div class="l b"><i></i><b></b></div><div class="n two">2</div></div>
  <div class="tr"><div class="tools">${[['b-map', 'map', 'Taktik harita (M)'], ['b-cam', 'cam', 'Kamera (C)'], ['b-auto', 'auto', 'Otomatik pilot (P)'], ['b-pause', 'pause', 'Duraklat (Esc)']].map(([id, i, t]) => `<button id="${id}" title="${t}" aria-label="${t}">${icon(i)}</button>`).join('')}</div>
    <canvas id="mini" width="320" height="320"></canvas><div id="pip"><b></b><em></em><span>2. İHA kamerası</span></div></div>
  <div id="warn"></div>
  <div id="note" hidden><b></b><p></p></div>
  <div id="hint"></div>
  <div id="tele"><canvas id="horizon" width="192" height="192"></canvas><div class="gov"><span>Lider gövdesi</span><div class="bar hp"><i></i></div></div><dl><div><dt>Hız</dt><dd id="t-s"></dd></div><div><dt>İrtifa</dt><dd id="t-a"></dd></div><div class="opt"><dt>Rota</dt><dd id="t-r"></dd></div><div class="opt"><dt>Rüzgâr</dt><dd id="t-w"></dd></div><div><dt>2. pil</dt><dd id="t-b"></dd></div><div><dt>Paket</dt><dd id="t-p"></dd></div><div><dt>Yedek</dt><dd id="t-y"></dd></div></dl></div>
  <div id="cmds">${CMDS.map((c, i) => `<button data-c="${c}">${icon(c)}<span>${COMMAND_NAME[c]}</span><kbd>${i + 1}</kbd></button>`).join('')}<button id="b-target">${icon('next')}<span>Hedef seç</span><kbd>Tab</kbd></button></div>
  <div id="stick"><i></i></div><button id="boost" aria-label="Hızlan">${icon('boost')}</button>
</section>
<section id="sheet" class="screen" hidden></section><div id="busy" hidden>Harita hazırlanıyor</div>`;
    this.$('.maps').innerHTML = MAPS.map((m, i) => `<button role="option" data-m="${i}" style="background-image:linear-gradient(transparent 30%, rgba(6, 20, 28, 0.86)), url(./oyun/${m.id}.jpg)"><strong>${m.name}</strong><small>${m.region}</small><span class="stars"></span></button>`).join('');
    this.root.addEventListener('click', (e) => {
      const b = (e.target as HTMLElement).closest('button');
      if (!b) return;
      b.blur();
      if (b.dataset.m) { this.pick(Number(b.dataset.m)); act.preview(MAPS[this.selected]); act.click(); }
      else if (b.dataset.q) this.answer(Number(b.dataset.q));
      else {
        const f: Record<string, () => void> = {
          start: () => act.start(MAPS[this.selected], false), endless: () => act.start(MAPS[this.selected], true), learn: () => this.learn(),
          'b-map': () => this.tactical(), 'b-cam': act.camera, 'b-auto': act.auto, 'b-pause': () => act.pause(true), 'b-target': act.target,
          resume: () => act.pause(false), retry: act.retry, tomenu: act.menu, mute: act.mute, close: () => this.closeLearn(),
          next: () => { this.pick(Math.min(MAPS.length - 1, this.selected + 1)); act.start(MAPS[this.selected], false); },
        };
        f[b.id]?.();
      }
    });
    // Emirler basar basmaz gitsin; click gecikmesi dokunmatikte hissediliyor.
    this.$('#cmds').addEventListener('pointerdown', (e) => {
      const b = (e.target as HTMLElement).closest<HTMLElement>('[data-c]');
      if (b) { e.preventDefault(); act.command(b.dataset.c as Command); }
    });
    for (let i = 0; i < 14; i++) {
      const m = document.createElement('div');
      m.className = 'mk';
      m.innerHTML = '<i></i><span></span>';
      this.$('#marks').append(m);
      this.marks.push(m);
    }
    this.pick(0);
  }

  private flashText = '';
  private flashEnd = 0;
  /** İpucu satırında kısa süreli bilgi. */
  flash(text: string): void { this.flashText = text; this.flashEnd = performance.now() + 1600; }

  busy(on: boolean): void { this.$('#busy').hidden = !on; }

  get stick() { return this.$('#stick'); }
  get boost() { return this.$('#boost'); }
  pipRect(): DOMRect | null {
    const r = this.$('#pip').getBoundingClientRect();
    return r.width > 10 && this.screen !== 'menu' ? r : null;
  }

  private pick(i: number): void {
    this.selected = i;
    this.root.querySelectorAll<HTMLElement>('.maps button').forEach((b, k) => {
      b.setAttribute('aria-selected', String(k === i));
      b.querySelector('.stars')!.innerHTML = this.stars(save.stars[MAPS[k].id]);
      if (k === i && this.screen === 'menu') b.scrollIntoView({ block: 'nearest', inline: 'center', behavior: 'smooth' });
    });
  }
  private stars(s?: boolean[]): string { return [0, 1, 2].map((k) => `<em class="${s?.[k] ? 'on' : ''}">${icon('star')}</em>`).join(''); }

  show(s: Ui['screen']): void {
    this.screen = s;
    this.$('#menu').hidden = s !== 'menu';
    this.$('#hud').hidden = s === 'menu' || s === 'learn';
    this.$('#sheet').hidden = s === 'menu' || s === 'play';
    if (s === 'menu') this.pick(this.selected);
  }

  begin(g: Game): void {
    this.terrain = this.paintTerrain(g.map);
    this.$('#radio').innerHTML = '';
    this.$('#obj h2').textContent = 'Görev bekleniyor';
    this.$('#obj p').textContent = 'Üs, lider İHA’ya görev gönderiyor.';
    this.$('#note').hidden = true;
    this.noteFor = 0;
    this.quizDone = false;
    this.show('play');
  }

  // ---------- Olaylar ----------

  handle(e: GameEvent, g: Game): void {
    if (e.type === 'radio') {
      const p = document.createElement('p');
      p.className = e.from;
      const b = document.createElement('b');
      b.textContent = WHO[e.from];
      p.append(b, ` ${e.text}`);
      const log = this.$('#radio');
      log.append(p);
      while (log.children.length > 3) log.firstChild!.remove();
      setTimeout(() => p.classList.add('old'), 7000);
    }
    if (e.type === 'objective') {
      const o = g.objectives[e.index];
      this.$('#obj h2').textContent = g.endless ? `${e.index + 1}. ${o.title}` : `${o.title} (${e.index + 1}/${g.objectives.length})`;
      this.$('#obj p').textContent = o.brief;
      this.$('#obj').classList.remove('new', 'done');
      void this.$('#obj').offsetWidth;
      this.$('#obj').classList.add('new');
      if (e.index === 0) setTimeout(() => this.note('chain'), 9000);
    }
    if (e.type === 'objectiveDone') { this.$('#obj').classList.add('done'); this.$('#obj p').textContent = 'Tamamlandı. Üsten yeni görev bekleniyor.'; }
  }

  private note(k: string): void {
    if (save.seen.includes(k) || this.noteFor > 0 || this.screen !== 'play') return;
    save.seen.push(k);
    store();
    const [t, p] = NOTES[k];
    this.$('#note b').textContent = t;
    this.$('#note p').textContent = p;
    this.$('#note').hidden = false;
    this.noteFor = 8;
  }

  // ---------- Her kare ----------

  update(g: Game, dt: number): void {
    const l = g.leader;
    if (this.noteFor > 0 && (this.noteFor -= dt) <= 0) this.$('#note').hidden = true;
    const chain = (sel: string, q: number, alive = true) => {
      const el = this.$(sel);
      el.style.setProperty('--q', String(alive ? q : 0));
      el.dataset.s = !alive || q < LINK_MIN ? 'off' : q < 0.45 ? 'weak' : 'ok';
      el.querySelector('b')!.textContent = alive ? `%${Math.round(q * 100)}` : 'yok';
    };
    chain('.l.a', g.linkBase);
    chain('.l.b', g.linkWing, g.wingAlive);
    this.$('#chain .two').classList.toggle('gone', !g.wingAlive);
    this.$('#pip').hidden = !g.wingAlive || !this.view.pip;

    this.$('#t-s').textContent = `${Math.round(l.speed * 3.6)} km/sa`;
    this.$('#t-a').textContent = `${Math.round(l.y - g.ground(l.x, l.z))} m`;
    const deg = (a: number) => (Math.round((a * 180) / Math.PI) + 360) % 360;
    this.$('#t-r').textContent = `${String(deg(l.hdg)).padStart(3, '0')}°`;
    const [wx, wz] = g.map.wind;
    // Rüzgâr geldiği yönle söylenir; ok, liderin burnuna göre nereye ittiğini gösterir.
    this.$('#t-w').innerHTML = `<i style="transform:rotate(${Math.atan2(wx, -wz) - l.hdg}rad)">↑</i> ${Math.round(Math.hypot(wx, wz) * 3.6)}`;
    this.$('#t-b').textContent = g.wingAlive ? `%${Math.round(g.battery)}` : 'yok';
    this.$('#t-b').classList.toggle('low', g.battery < 30);
    if (!this.touch) this.horizon(l.bank, l.pitch);
    if (g.wingAlive) this.$('#pip em').textContent = `${String(deg(g.wing.hdg)).padStart(3, '0')}°  ${Math.round(g.wing.y - g.ground(g.wing.x, g.wing.z))} m`;
    this.$('#t-p').textContent = String(g.packs);
    this.$('#t-y').textContent = String(g.spares);
    this.$('.hp i').style.width = `${Math.max(0, l.hp)}%`;
    this.$('.hp').classList.toggle('low', l.hp < 40);

    const o = g.objective;
    let prog = 0;
    if (o && g.nextObj <= 0) {
      const mine = g.targets.filter((t) => t.obj === g.objIndex);
      if (o.type === 'scan') prog = g.coverage / 0.92;
      else if (o.type === 'guard') prog = 1 - g.drones.length / o.n;
      else if (o.type === 'sar') prog = mine.reduce((s, t) => s + (t.found ? 0.5 : 0) + (t.done ? 0.5 : 0), 0) / o.n;
      else prog = mine.reduce((s, t) => s + (t.done ? 1 : t.marked ? 0.4 : 0), 0) / mine.length;
    } else if (g.nextObj > 0 && g.objIndex >= 0) prog = 1;
    this.$('#obj .bar i').style.width = `${Math.min(100, prog * 100)}%`;

    const sug = g.suggested;
    const current = g.queue?.cmd ?? g.mode;
    this.root.querySelectorAll<HTMLElement>('[data-c]').forEach((b) => {
      const c = b.dataset.c as Command;
      b.classList.toggle('on', g.wingAlive && g.mode === c);
      b.classList.toggle('wait', g.queue?.cmd === c);
      b.classList.toggle('sug', sug === c && current !== c && g.wingAlive);
      b.classList.toggle('dim', !g.wingAlive);
    });
    const f = this.$('[data-c=form] span');
    const ft = g.mode === 'form' ? `Kol: ${FORMATION_NAME[g.formation]}` : COMMAND_NAME.form;
    if (f.textContent !== ft) f.textContent = ft;
    this.$('#b-auto').classList.toggle('on', g.autopilot);

    this.$('#hint').textContent = this.hint(g, sug, current);
    const danger = g.targets.some((t) => t.kind === 'radar' && !t.done && Math.hypot(t.x - l.x, t.z - l.z) < RADAR_R);
    const low = l.y - g.ground(l.x, l.z) < 26;
    const w = danger ? 'Tehlike alanındasın, uzaklaş' : low ? 'Çok alçaksın, yüksel' : g.drones.some((d) => Math.hypot(d.x - l.x, d.z - l.z) < 60) ? 'Dron yakında' : '';
    this.$('#warn').textContent = w;
    this.root.classList.toggle('danger', danger || l.hp < 25);

    if (g.wingAlive && g.time > 6) {
      if (g.battery < 20 && g.mode === 'base') this.note('battery');
      if (g.linkWing < 0.3) {
        const jam = g.targets.some((t) => t.kind === 'jammer' && !t.done && Math.min(Math.hypot(t.x - l.x, t.z - l.z), Math.hypot(t.x - g.wing.x, t.z - g.wing.z)) < 400);
        this.note(jam ? 'jam' : g.blocked ? 'block' : 'range');
      } else if (g.mode === 'scan') this.note('auto');
    }
    this.markers(g);
    this.drawMap(this.$<HTMLCanvasElement>('#mini'), g, 520, true);
  }

  /** Yapay ufuk: gökyüzü ve yer, yunuslama çizgileri, yatış ölçeği. */
  private horizon(bank: number, pitch: number): void {
    const c = this.$<HTMLCanvasElement>('#horizon').getContext('2d')!, R = 96, k = 150;
    c.save();
    c.clearRect(0, 0, 192, 192);
    c.beginPath(); c.arc(R, R, R - 3, 0, 7); c.clip();
    c.translate(R, R);
    c.rotate(-bank);
    c.translate(0, pitch * k);
    c.fillStyle = '#3f7fb4'; c.fillRect(-200, -300, 400, 300);
    c.fillStyle = '#6b4c30'; c.fillRect(-200, 0, 400, 300);
    c.strokeStyle = c.fillStyle = '#fff';
    c.lineWidth = 3;
    c.beginPath(); c.moveTo(-200, 0); c.lineTo(200, 0); c.stroke();
    c.lineWidth = 2;
    c.font = '600 15px sans-serif';
    for (const d of [-20, -10, 10, 20]) { const y = (-d * Math.PI * k) / 180, w = d % 20 ? 18 : 30; c.beginPath(); c.moveTo(-w, y); c.lineTo(w, y); c.stroke(); c.fillText(String(Math.abs(d)), w + 5, y + 5); }
    c.restore();
    c.save();
    c.translate(R, R);
    c.strokeStyle = '#ffd23f';
    c.lineWidth = 5;
    c.beginPath(); c.moveTo(-46, 0); c.lineTo(-18, 0); c.lineTo(-9, 9); c.moveTo(46, 0); c.lineTo(18, 0); c.lineTo(9, 9); c.stroke();
    c.strokeStyle = '#fff';
    c.lineWidth = 3;
    for (const d of [-60, -30, 0, 30, 60]) { const a = ((d - 90) * Math.PI) / 180; c.beginPath(); c.moveTo(Math.cos(a) * 91, Math.sin(a) * 91); c.lineTo(Math.cos(a) * 80, Math.sin(a) * 80); c.stroke(); }
    c.rotate(-bank);
    c.fillStyle = '#ffd23f';
    c.beginPath(); c.moveTo(0, -80); c.lineTo(-7, -66); c.lineTo(7, -66); c.fill();
    c.restore();
  }

  private hint(g: Game, sug: Command | null, current: Command): string {
    if (performance.now() < this.flashEnd) return this.flashText;
    if (!g.wingAlive) return g.respawn > 0 ? 'Yeni 2. İHA üsten kalkıyor' : 'Yedek İHA kalmadı';
    if (g.queue) return g.queue.eta < 0 ? 'Emir sırada: bağ kurmak için yaklaş ya da yüksel' : 'Emir 2. İHA’ya gidiyor';
    const key = sug ? (this.touch ? '' : ` (${CMDS.indexOf(sug) + 1})`) : '';
    if (sug && current !== sug && !(sug === 'aid' && current === 'base')) return `2. İHA’ya emir ver: ${COMMAND_NAME[sug]}${key}`;
    if (g.objective?.type === 'strike' && g.nextObj <= 0 && !sug) return 'Kırmızı işaretli hedefe liderle yaklaş, alanına girme';
    if (g.time < 14) return this.touch ? 'Sol çubukla uç. Yukarı it: tırman' : 'W A S D ile uç, Shift ile hızlan';
    if (current !== 'form') return '2. İHA çalışıyor. Bağı koparmadan yakınında kal';
    return '';
  }

  private markers(g: Game): void {
    const list: { p: Vec; text: string; c: string; lift: number }[] = [];
    if (g.wingAlive) list.push({ p: g.wing, text: '2. İHA', c: 'wing', lift: 9 });
    const o = g.objective;
    if (o && g.nextObj <= 0 && (o.type === 'scan' || o.type === 'sar') && Math.hypot(g.leader.x - o.x, g.leader.z - o.z) > o.r) list.push({ p: { x: o.x, y: g.ground(o.x, o.z) + 60, z: o.z }, text: 'Görev bölgesi', c: 'zone', lift: 0 });
    for (const t of g.targets) {
      if (t.done) continue;
      const hard = t.kind === 'jammer' || t.kind === 'radar';
      if (hard ? t.obj !== g.objIndex && !t.marked : !t.found) continue;
      list.push({ p: t, text: hard ? (t.marked ? 'İşaretli hedef' : 'İşaretle') : t.kind === 'aid' ? 'Yardım noktası' : 'Yardım bekliyor', c: hard ? 'foe' : 'aid', lift: hard ? 24 : 14 });
    }
    for (const d of g.drones) list.push({ p: d, text: 'Dron', c: 'foe', lift: 8 });
    if (g.mode === 'base' || g.leader.hp < 50) list.push({ p: g.base, text: 'Üs', c: 'us', lift: 50 });
    this.marks.forEach((el, i) => {
      const m = list[i];
      el.hidden = !m || this.screen !== 'play';
      if (!m) return;
      const s = this.view.project(m.p, m.lift);
      const W = innerWidth, H = innerHeight, px = 34, top = 64, bot = this.touch ? 190 : 130;
      let { x, y } = s;
      const out = s.behind || x < px || x > W - px || y < top || y > H - bot;
      let ang = 0;
      if (out) {
        const cx = W / 2, cy = (top + H - bot) / 2;
        let dx = x - cx, dy = y - cy;
        if (s.behind && Math.abs(dy) < 80) dy = 80;
        const k = Math.min((W / 2 - px) / Math.max(1, Math.abs(dx)), ((H - bot - top) / 2) / Math.max(1, Math.abs(dy)));
        dx *= k; dy *= k;
        ang = Math.atan2(dy, dx);
        x = cx + dx; y = cy + dy;
      }
      el.className = `mk ${m.c}${out ? ' out' : ''}`;
      el.style.transform = `translate(${x.toFixed(1)}px,${y.toFixed(1)}px)`;
      el.style.setProperty('--a', `${ang}rad`);
      const d = Math.hypot(m.p.x - g.leader.x, m.p.z - g.leader.z);
      const tx = `${m.text} ${Math.round(d)} m`;
      const sp = el.lastElementChild!;
      if (sp.textContent !== tx) sp.textContent = tx;
    });
  }

  // ---------- Harita ----------

  private paintTerrain(m: MapDef): HTMLCanvasElement {
    const n = 220, c = document.createElement('canvas');
    c.width = c.height = n;
    const x = c.getContext('2d')!, img = x.createImageData(n, n);
    const rgb = (h: string) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
    const w = rgb(m.look.water), a = rgb(m.look.ground[1]), b = rgb(m.look.ground[2]);
    const span = (WORLD + 200) * 2;
    for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
      const px = (i / n - 0.5) * span, pz = (j / n - 0.5) * span, h = m.height(px, pz);
      const shade = h < 0 ? 0.7 : Math.min(1.15, Math.max(0.35, 0.72 + (h - m.height(px + 14, pz + 14)) * 0.035));
      const t = Math.min(1, Math.max(0, h / 90));
      for (let k = 0; k < 3; k++) img.data[(j * n + i) * 4 + k] = (h < 0 ? w[k] : a[k] + (b[k] - a[k]) * t) * shade;
      img.data[(j * n + i) * 4 + 3] = 255;
    }
    x.putImageData(img, 0, 0);
    return c;
  }

  /** Küçük harita lideri ortalar ve kuzeyi yukarıda tutar; büyük harita tüm alanı gösterir. */
  private drawMap(cv: HTMLCanvasElement, g: Game, half: number, center: boolean): void {
    const c = cv.getContext('2d')!, S = cv.width, k = S / (half * 2), l = g.leader;
    const ox = center ? l.x : 0, oz = center ? l.z : 0;
    const X = (x: number) => (x - ox + half) * k, Z = (z: number) => (z - oz + half) * k;
    c.fillStyle = '#0f2a35';
    c.fillRect(0, 0, S, S);
    const full = WORLD + 200;
    c.drawImage(this.terrain!, X(-full), Z(-full), full * 2 * k, full * 2 * k);
    const ring = (x: number, z: number, r: number, stroke: string, fill?: string) => {
      c.beginPath(); c.arc(X(x), Z(z), r * k, 0, 7);
      if (fill) { c.fillStyle = fill; c.fill(); }
      c.strokeStyle = stroke; c.lineWidth = 3; c.stroke();
    };
    const o = g.objective;
    if (o && 'r' in o && g.nextObj <= 0) ring(o.x, o.z, o.r, '#ffd23f', 'rgba(255,210,63,.14)');
    for (const cell of g.cells) if (cell.done) { c.fillStyle = 'rgba(34,199,184,.5)'; c.fillRect(X(cell.x - 17), Z(cell.z - 17), 35 * k, 35 * k); }
    const label = (t: string, x: number, z: number, col: string) => {
      if (center) return;
      c.font = '600 24px "Barlow Semi Condensed", sans-serif';
      c.lineWidth = 6; c.strokeStyle = 'rgba(8,24,32,.85)'; c.strokeText(t, X(x) + 18, Z(z) + 8);
      c.fillStyle = col; c.fillText(t, X(x) + 18, Z(z) + 8);
    };
    for (const t of g.targets) {
      const hard = t.kind === 'jammer' || t.kind === 'radar';
      if (t.done || (!hard && !t.found)) continue;
      if (t.kind === 'radar') ring(t.x, t.z, RADAR_R, '#ff4a3a', 'rgba(255,60,40,.22)');
      c.fillStyle = hard ? '#ff4a3a' : '#7fe6ff';
      const s = 9;
      c.save(); c.translate(X(t.x), Z(t.z)); if (hard) c.rotate(Math.PI / 4);
      c.fillRect(-s, -s, s * 2, s * 2);
      if (t.id === g.selected) { c.strokeStyle = '#fff'; c.lineWidth = 4; c.strokeRect(-s - 6, -s - 6, s * 2 + 12, s * 2 + 12); }
      c.restore();
      label(t.kind === 'radar' ? 'Savunma istasyonu' : t.kind === 'jammer' ? 'Parazit kulesi' : t.kind === 'aid' ? 'Yardım noktası' : 'Kayıp', t.x, t.z, '#fff');
    }
    if (g.point) ring(g.point.x, g.point.z, 140, '#fff', 'rgba(255,255,255,.12)');
    c.lineWidth = 4;
    c.setLineDash([10, 8]);
    const line = (a: Vec, b: Vec, col: string) => { c.strokeStyle = col; c.beginPath(); c.moveTo(X(a.x), Z(a.z)); c.lineTo(X(b.x), Z(b.z)); c.stroke(); };
    if (g.linkBase >= LINK_MIN) line(g.base, l, 'rgba(255,233,168,.8)');
    if (g.wingAlive && g.linkWing >= LINK_MIN) line(l, g.wing, 'rgba(255,140,50,.9)');
    c.setLineDash([]);
    c.fillStyle = '#ffe9a8';
    c.fillRect(X(g.base.x) - 9, Z(g.base.z) - 9, 18, 18);
    label('Üs', g.base.x, g.base.z, '#ffe9a8');
    const plane = (p: Vec & { hdg: number }, col: string, s: number) => {
      c.save(); c.translate(X(p.x), Z(p.z)); c.rotate(p.hdg);
      c.beginPath(); c.moveTo(0, -s); c.lineTo(s * 0.75, s * 0.8); c.lineTo(0, s * 0.4); c.lineTo(-s * 0.75, s * 0.8); c.closePath();
      c.fillStyle = col; c.strokeStyle = '#08181f'; c.lineWidth = 3; c.stroke(); c.fill(); c.restore();
    };
    for (const d of g.drones) plane(d, '#ff4a3a', 11);
    if (g.wingAlive) { plane(g.wing, '#ff7a1f', 16); label('2. İHA', g.wing.x, g.wing.z, '#ffb27a'); }
    plane(l, '#2be0cf', 18);
    label('Lider', l.x, l.z, '#8df5ea');
  }

  private current: Game | null = null;
  bind(g: Game): void { this.current = g; }

  tactical(): void {
    if (this.screen === 'map') { this.show('play'); return; }
    const g = this.current!;
    this.show('map');
    this.$('#sheet').innerHTML = `<div class="card wide"><h2>Taktik harita</h2><p>Bir hedefe dokunarak seç. Boş bir yere dokunursan tarama ve arama emri oraya gider.</p><canvas id="big" width="900" height="900"></canvas><div class="row"><button class="go" id="resume">Uçuşa dön</button></div></div>`;
    const cv = this.$<HTMLCanvasElement>('#big');
    const draw = () => this.drawMap(cv, g, WORLD + 60, false);
    draw();
    cv.onpointerdown = (e) => {
      const r = cv.getBoundingClientRect(), s = (WORLD + 60) * 2;
      g.pick(((e.clientX - r.left) / r.width - 0.5) * s, ((e.clientY - r.top) / r.height - 0.5) * s);
      this.act.click();
      draw();
    };
  }

  // ---------- Ekranlar ----------

  pause(): void {
    this.show('pause');
    const keys: [string, string][] = this.touch
      ? [['Sol çubuk', 'Dön, tırman, alçal'], ['Çift ok', 'Basılı tut: hızlan'], ['Emir düğmeleri', '2. İHA’ya görev ver'], ['Kol düğmesi', 'Tekrar bas: düzen değişir'], ['Robot', 'Otomatik pilot']]
      : [['W A S D / oklar', 'Tırman, alçal, dön'], ['Shift', 'Hızlan'], ['1 – 7', '2. İHA’ya emir ver'], ['1 (koldayken)', 'Düzen değiştir'], ['Tab', 'Hedef seç'], ['M', 'Taktik harita'], ['C', 'Kamera'], ['P', 'Otomatik pilot']];
    this.$('#sheet').innerHTML = `<div class="card"><h2>Duraklatıldı</h2><dl class="keys">${keys.map(([a, b]) => `<div><dt>${a}</dt><dd>${b}</dd></div>`).join('')}</dl><div class="row"><button class="go" id="resume">Devam et</button><button class="ghost" id="retry">Baştan başla</button><button class="ghost" id="mute">${save.muted ? 'Sesi aç' : 'Sesi kapat'}</button><button class="ghost" id="tomenu">Ana menü</button></div></div>`;
  }

  learn(): void {
    this.show('learn');
    this.$('#sheet').innerHTML = `<div class="card wide"><h2>Takım nasıl çalışır?</h2>
<svg class="dia" viewBox="0 0 640 150" role="img" aria-label="Üs lider İHA ile, lider 2. İHA ile konuşur. Üs ile 2. İHA arasında bağ yoktur."><path d="M95 85H285M355 85H545" class="ok"/><path d="M75 60C200 -10 440 -10 565 60" class="no"/><g class="d1"><circle r="7"/></g><g class="d2"><circle r="7"/></g><circle cx="65" cy="85" r="32" class="us"/><circle cx="320" cy="85" r="36" class="one"/><circle cx="575" cy="85" r="32" class="two"/><text x="65" y="92">Üs</text><text x="320" y="92">1. İHA</text><text x="575" y="92">2. İHA</text><text x="190" y="118" class="s">görev ve rapor</text><text x="448" y="118" class="s">emir ve bulgu</text><text x="320" y="28" class="s x">doğrudan bağ yok</text></svg>
<div class="less">${LESSONS.map(([a, b]) => `<article><h3>${a}</h3><p>${b}</p></article>`).join('')}</div><p class="fine">Oyundaki uçuş, menzil ve hız değerleri oynanış için basitleştirildi.</p><div class="row"><button class="go" id="close">Tamam</button></div></div>`;
  }
  private closeLearn(): void { this.show('menu'); }

  end(g: Game, win: boolean, reason: string): void {
    this.show('end');
    const m = g.map, link = Math.round((g.stats.linkSum / Math.max(1, g.time)) * 100);
    const time = `${Math.floor(g.time / 60)}:${String(Math.floor(g.time % 60)).padStart(2, '0')}`;
    const par = `${Math.floor(m.par / 60)}:${String(m.par % 60).padStart(2, '0')}`;
    const old = save.stars[m.id] ?? [false, false, false];
    const got = [win, win && g.time <= m.par, false];
    if (win) save.stars[m.id] = old.map((v, i) => v || got[i]);
    save.best = g.endless ? Math.max(save.best, g.score) : save.best;
    store();
    const rows: [string, string | number][] = [['Süre', time], ['Verilen emir', g.stats.orders], ['Ortalama bağ', `%${link}`], ['Bulunan kişi', g.stats.found], ['İnen yardım', g.stats.aid], ['Susturulan istasyon', g.stats.struck]];
    if (g.endless) rows.unshift(['Biten görev', g.stats.done], ['En iyi puan', save.best]);
    const last = m.id === MAPS[MAPS.length - 1].id;
    this.$('#sheet').innerHTML = `<div class="card"><h2>${win ? `${m.name} tamam` : g.endless ? 'Devriye bitti' : 'Görev yarım kaldı'}</h2><p>${reason}</p><div class="score"><strong>${g.score.toLocaleString('tr')}</strong> puan</div>
${win ? `<ul class="starlist">${['Görevi bitir', `${par} altında bitir`, 'Bilgi sorusunu bil'].map((t, i) => `<li data-s="${i}" class="${got[i] ? 'on' : ''}">${icon('star')}<span>${t}</span></li>`).join('')}</ul>` : ''}
<dl class="stats">${rows.map(([a, b]) => `<div><dt>${a}</dt><dd>${b}</dd></div>`).join('')}</dl>
${win ? `<div class="quiz"><h3>${m.quiz.q}</h3>${m.quiz.a.map((a, i) => `<button data-q="${i}">${a}</button>`).join('')}<p id="why"></p></div>` : ''}
<div class="row">${win && !last ? '<button class="go" id="next">Sonraki harita</button><button class="ghost" id="retry">Tekrar uç</button>' : '<button class="go" id="retry">Tekrar uç</button>'}<button class="ghost" id="tomenu">Ana menü</button></div></div>`;
  }

  private answer(i: number): void {
    if (this.quizDone) return;
    this.quizDone = true;
    const m = this.current!.map, ok = i === m.quiz.ok;
    this.root.querySelectorAll<HTMLButtonElement>('[data-q]').forEach((b, k) => { b.disabled = true; b.classList.add(k === m.quiz.ok ? 'right' : k === i ? 'wrong' : 'rest'); });
    this.$('#why').textContent = `${ok ? 'Doğru.' : 'Bu kez olmadı.'} ${m.quiz.why}`;
    if (ok) { save.stars[m.id][2] = true; this.$('[data-s="2"]').classList.add('on'); store(); }
    this.act.click();
  }
}
