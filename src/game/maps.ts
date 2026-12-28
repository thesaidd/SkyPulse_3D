/** Haritalar: arazi fonksiyonları, görev akışları ve bilgi soruları. */
export type TargetKind = 'survivor' | 'aid' | 'jammer' | 'radar';

export type ObjectiveDef =
  | { type: 'scan'; title: string; brief: string; x: number; z: number; r: number }
  | { type: 'sar'; title: string; brief: string; x: number; z: number; r: number; n: number }
  | { type: 'aid'; title: string; brief: string; points: [number, number][] }
  | { type: 'strike'; title: string; brief: string; points: [TargetKind, number, number][] }
  | { type: 'guard'; title: string; brief: string; x: number; z: number; n: number };

export interface Flat { x: number; z: number; r: number; h: number; town?: boolean }

export interface Look {
  skyTop: string; skyLow: string; sun: string; sunDir: [number, number, number]; sunPower: number;
  hemi: string; hemiGround: string; hemiPower: number; fog: number;
  ground: [string, string, string, string]; water: string; tree: string; roof: string[];
  stars: number; snow: boolean; trees: number;
}

export interface MapDef {
  id: string; name: string; region: string; blurb: string; lesson: string;
  par: number; spares: number; linkRange: number;
  base: [number, number]; flats: Flat[]; look: Look;
  height(x: number, z: number): number;
  objectives: ObjectiveDef[];
  quiz: { q: string; a: string[]; ok: number; why: string };
}

export const WORLD = 1100;

const hash = (x: number, z: number) => {
  const s = Math.sin(x * 127.1 + z * 311.7) * 43758.5453;
  return s - Math.floor(s);
};
const noise = (x: number, z: number) => {
  const ix = Math.floor(x), iz = Math.floor(z);
  let u = x - ix, v = z - iz;
  u = u * u * (3 - 2 * u);
  v = v * v * (3 - 2 * v);
  const a = hash(ix, iz), b = hash(ix + 1, iz), c = hash(ix, iz + 1), d = hash(ix + 1, iz + 1);
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
};
const fbm = (x: number, z: number) =>
  noise(x, z) * 0.55 + noise(x * 2.1 + 9, z * 2.1) * 0.28 + noise(x * 4.3, z * 4.3 + 5) * 0.17;
export const smooth = (a: number, b: number, v: number) => {
  const t = Math.min(1, Math.max(0, (v - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

/** Yerleşim ve üs çevresini düzleştirir. */
function withFlats(flats: Flat[], h: (x: number, z: number) => number) {
  return (x: number, z: number) => {
    let y = h(x, z);
    for (const f of flats) {
      const t = 1 - smooth(f.r * 0.85, f.r * 1.7, Math.hypot(x - f.x, z - f.z));
      if (t > 0) y += (f.h - y) * t;
    }
    return y;
  };
}

const valleyFlats: Flat[] = [
  { x: -120, z: 760, r: 120, h: 14 },
  { x: 190, z: 60, r: 190, h: 12, town: true },
  { x: -330, z: -420, r: 110, h: 34, town: true },
];
const islandFlats: Flat[] = [
  { x: -620, z: 620, r: 120, h: 12 },
  { x: 420, z: 300, r: 110, h: 14, town: true },
  { x: -300, z: -420, r: 100, h: 16, town: true },
  { x: 560, z: -520, r: 80, h: 42 },
];
const canyonFlats: Flat[] = [
  { x: 700, z: 700, r: 120, h: 20 },
  { x: -420, z: 380, r: 120, h: 16, town: true },
  { x: 120, z: -160, r: 80, h: 96 },
  { x: -560, z: -480, r: 80, h: 90 },
  { x: 560, z: -600, r: 100, h: 22, town: true },
];
const arcticFlats: Flat[] = [
  { x: 0, z: 820, r: 120, h: 24 },
  { x: -480, z: 180, r: 110, h: 30, town: true },
  { x: 460, z: 120, r: 80, h: 70 },
  { x: 40, z: -260, r: 150, h: 18 },
  { x: -380, z: -640, r: 80, h: 90 },
  { x: 480, z: -600, r: 80, h: 84 },
];

export const MAPS: MapDef[] = [
  {
    id: 'vadi', name: 'Fay Vadisi', region: 'Deprem bölgesi, sabah',
    blurb: 'Yollar kapalı, vadide kayıplar var. Takım uçuşunu burada öğrenirsin.',
    lesson: 'Haberleşme zinciri', par: 210, spares: 1, linkRange: 900,
    base: [-120, 760], flats: valleyFlats,
    height: withFlats(valleyFlats, (x, z) => {
      const river = 110 * Math.sin(z / 260) - 40;
      const d = Math.abs(x - river);
      return -7 + smooth(16, 60, d) * 17 + smooth(120, 760, d) * (40 + fbm(x / 210, z / 210) * 230) + fbm(x / 90, z / 90) * 10;
    }),
    look: {
      skyTop: '#2f7fc4', skyLow: '#ffe2b8', sun: '#fff0cf', sunDir: [-0.6, 0.55, 0.5], sunPower: 2.9,
      hemi: '#cfe8ff', hemiGround: '#6d7a45', hemiPower: 1.5, fog: 0.00072,
      ground: ['#c9b27a', '#7fae4b', '#4f8a45', '#a59a86'], water: '#2a8fa8', tree: '#2f6b3a',
      roof: ['#d2603a', '#b9472f', '#e0a05a', '#d8d2c4'], stars: 0, snow: false, trees: 1500,
    },
    objectives: [
      { type: 'scan', title: 'Kasabayı tara', x: 190, z: 60, r: 200,
        brief: 'Kasabadan haber alınamıyor. 2. İHA ile bölgeyi tara, hasarı görelim.' },
      { type: 'sar', title: 'Kayıpları bul ve yardım at', x: -330, z: -420, r: 210, n: 3,
        brief: 'Kuzeybatıdaki köyde üç kayıp var. Bul, sonra her birine yardım paketi gönder.' },
      { type: 'aid', title: 'Toplanma alanlarına yardım', points: [[250, 170], [330, -30]],
        brief: 'Kasabada iki toplanma alanı kuruldu. İkisine de yardım paketi indir.' },
      { type: 'sar', title: 'Nehir boyunu ara', x: -60, z: -640, r: 180, n: 2,
        brief: 'Kuzeyde nehir kıyısından işaret fişeği görüldü. İki kişiyi bul, yardımı ulaştır.' },
    ],
    quiz: {
      q: 'Üs, 2. İHA’ya yeni bir görev vermek istiyor. Mesaj hangi yolu izler?',
      a: ['Üs doğrudan 2. İHA’ya gönderir', 'Üs lidere, lider 2. İHA’ya iletir', '2. İHA görevi kendisi uydurur'], ok: 1,
      why: 'Bu takımda üs yalnız liderle konuşur. Lider hem uçar hem de aktarma noktası olur.',
    },
  },
  {
    id: 'ada', name: 'Mavi Takımadalar', region: 'Açık deniz, gün batımı',
    blurb: 'Fırtına tekneleri dağıttı. Bir ada üstünden yayılan parazit veri bağını bozuyor.',
    lesson: 'Menzil ve parazit', par: 220, spares: 2, linkRange: 820,
    base: [-620, 620], flats: islandFlats,
    height: withFlats(islandFlats, (x, z) => {
      const isl: [number, number, number, number][] = [
        [-620, 620, 260, 60], [420, 300, 260, 80], [-300, -420, 250, 90], [560, -520, 220, 110], [60, 760, 120, 50], [-760, 0, 150, 70], [140, -820, 170, 80],
      ];
      let y = -26 + fbm(x / 130, z / 130) * 16;
      for (const [ix, iz, r, h] of isl) {
        const d = Math.hypot(x - ix, z - iz) + (noise(x / 70, z / 70) - 0.5) * 90;
        y += (h + 26) * Math.exp(-(d * d) / (r * r * 0.42)) * (0.7 + fbm(x / 80, z / 80) * 0.6);
      }
      return y;
    }),
    look: {
      skyTop: '#27477f', skyLow: '#ff9d6b', sun: '#ffc08a', sunDir: [0.75, 0.3, -0.5], sunPower: 3,
      hemi: '#ffc9b0', hemiGround: '#36506e', hemiPower: 1.35, fog: 0.00075,
      ground: ['#ecd3a0', '#8aa650', '#5f8a4c', '#b59a80'], water: '#17618c', tree: '#3c7043',
      roof: ['#f4efe4', '#f4efe4', '#4f83b8', '#e7dcc8'], stars: 0.15, snow: false, trees: 800,
    },
    objectives: [
      { type: 'sar', title: 'Denizde tekne ara', x: 20, z: 160, r: 230, n: 3,
        brief: 'Üç tekneyle bağlantı koptu. Deniz üstünde ara, bulduklarına can salı paketi at.' },
      { type: 'strike', title: 'Parazit kulesini sustur', points: [['jammer', 560, -520]],
        brief: 'Doğudaki adada insansız bir parazit kulesi bağı bozuyor. Yaklaşıp işaretle, 2. İHA dalışla sustursun.' },
      { type: 'aid', title: 'Adalara ilaç götür', points: [[-300, -420], [420, 300]],
        brief: 'Bağ temizlendi. İki adadaki sağlık ocaklarına ilaç paketi indir.' },
      { type: 'scan', title: 'Boğazı tara', x: 60, z: -480, r: 190,
        brief: 'Boğazı tara, seyir için güvenli mi bilelim.' },
      { type: 'guard', title: 'Feribotu koru', x: 60, z: -300, n: 3,
        brief: 'Boğaza kontrolsüz dronlar girdi. 2. İHA’ya koruma emri ver, feribot geçsin.' },
    ],
    quiz: {
      q: 'Lider ile 2. İHA arasındaki bağ zayıfladı. En iyi ilk hamle nedir?',
      a: ['Aradaki mesafeyi kısaltmak', 'Emri art arda yirmi kez basmak', 'Üssün 2. İHA’ya bağlanmasını beklemek'], ok: 0,
      why: 'Sinyal mesafeyle zayıflar. Lider yaklaşınca bekleyen emir kendiliğinden ulaşır.',
    },
  },
  {
    id: 'kanyon', name: 'Kızıl Kanyon', region: 'Çöl platosu, öğle',
    blurb: 'Yüksek mesalar bağı kesiyor, tehlikeli bölgeler yolu kapatıyor. Uçuş hattını iyi seç.',
    lesson: 'Görüş hattı', par: 230, spares: 3, linkRange: 860,
    base: [700, 700], flats: canyonFlats,
    height: withFlats(canyonFlats, (x, z) => {
      const n = fbm(x / 260 + 3, z / 260);
      const mesa = smooth(0.5, 0.56, n) * 75 + smooth(0.62, 0.67, n) * 70;
      return 10 + n * 24 + mesa + fbm(x / 60, z / 60) * 9;
    }),
    look: {
      skyTop: '#3b8ec9', skyLow: '#ffd9a0', sun: '#fff1d6', sunDir: [0.35, 0.8, 0.45], sunPower: 3.1,
      hemi: '#ffe9cf', hemiGround: '#a5552f', hemiPower: 1.3, fog: 0.0007,
      ground: ['#e3a765', '#d68646', '#b9552f', '#e8b27c'], water: '#3a8a8a', tree: '#6f8a45',
      roof: ['#ecd2a4', '#dcb07c', '#c98d5c', '#f1e0c0'], stars: 0, snow: false, trees: 350,
    },
    objectives: [
      { type: 'strike', title: 'Geçidi aç', points: [['radar', 120, -160]],
        brief: 'Mesadaki insansız savunma istasyonu geçidi kapatıyor. Kırmızı alana girmeden işaretle, dalış emri ver.' },
      { type: 'guard', title: 'Konvoyu koru', x: -420, z: 380, n: 4,
        brief: 'Yardım konvoyuna başıboş dronlar yaklaşıyor. 2. İHA’ya koruma emri ver.' },
      { type: 'aid', title: 'Vahaya su gönder', points: [[-420, 380], [-340, 450]],
        brief: 'Vaha susuz kaldı. İki noktaya su paketi indir.' },
      { type: 'strike', title: 'Son istasyon', points: [['jammer', -560, -480]],
        brief: 'Batı mesasındaki parazit kulesi hâlâ yayında. İşaretle ve sustur.' },
      { type: 'sar', title: 'Kazı ekibini bul', x: 540, z: -580, r: 200, n: 3,
        brief: 'Arkeologlar kum fırtınasında dağıldı. Bul ve her birine yardım at.' },
      { type: 'scan', title: 'Dönüş yolunu tara', x: 420, z: 180, r: 190,
        brief: 'Ekip eve dönecek. Kanyonun doğu geçidini baştan sona tara.' },
    ],
    quiz: {
      q: 'İki İHA birbirine yakın ama aralarında yüksek bir mesa var. Bağa ne olur?',
      a: ['Hiçbir şey, mesafe kısa', 'Güçlenir, kaya sinyali yansıtır', 'Zayıflar, görüş hattı kapandı'], ok: 2,
      why: 'Telsiz bağı açık görüş hattı ister. Yükselmek ya da tepenin çevresinden dolaşmak bağı geri getirir.',
    },
  },
  {
    id: 'kutup', name: 'Kutup Geçidi', region: 'Dağ geçidi, kutup gecesi',
    blurb: 'Tipi, dron sürüsü, üç istasyon. Öğrendiğin her şeyi aynı anda kullan.',
    lesson: 'Otonomi', par: 270, spares: 4, linkRange: 760,
    base: [0, 820], flats: arcticFlats,
    height: withFlats(arcticFlats, (x, z) => {
      const r = 1 - Math.abs(fbm(x / 300, z / 300 + 7) * 2 - 1);
      const pass = smooth(40, 420, Math.abs(x - 90 * Math.sin(z / 300)));
      return 14 + pass * Math.pow(r, 3) * 260 + fbm(x / 80, z / 80) * 14;
    }),
    look: {
      skyTop: '#0b1840', skyLow: '#3d6d94', sun: '#bcd4ff', sunDir: [-0.4, 0.6, -0.6], sunPower: 1.9,
      hemi: '#8fb4e8', hemiGround: '#46587c', hemiPower: 1.5, fog: 0.00095,
      ground: ['#a9c3dc', '#dfeaf5', '#c3d4e8', '#7d8fae'], water: '#24507a', tree: '#2c5560',
      roof: ['#c8463c', '#e9eef5', '#3f6ea5', '#e2b04a'], stars: 1, snow: true, trees: 900,
    },
    objectives: [
      { type: 'sar', title: 'Dağcıları bul', x: -470, z: 190, r: 210, n: 3,
        brief: 'Tipide üç dağcı kayıp. Bul ve ısıtıcı paketlerini indir.' },
      { type: 'strike', title: 'İkiz istasyonlar', points: [['radar', 460, 120], ['jammer', -380, -640]],
        brief: 'Geçidi iki insansız istasyon tutuyor. İkisini de işaretle ve sustur.' },
      { type: 'aid', title: 'Köye ilaç indir', points: [[-500, 130], [-420, 230], [40, -200]],
        brief: 'Yol açıldı. Köye iki, göl kampına bir paket indir.' },
      { type: 'guard', title: 'Sürüyü dağıt', x: 40, z: -260, n: 6,
        brief: 'Altı dronluk bir sürü geliyor. Koruma emri ver, bağı koparma.' },
      { type: 'scan', title: 'Donmuş gölü tara', x: 40, z: -260, r: 200,
        brief: 'Nakliye uçağı göle inecek. Buzun tamamını tara.' },
      { type: 'strike', title: 'Geçidin kilidi', points: [['radar', 480, -600]],
        brief: 'Son istasyon kuzeydoğuda. Sustur ve geçit açılsın.' },
    ],
    quiz: {
      q: 'Tarama sırasında bağ tamamen koptu. 2. İHA ne yapmalı?',
      a: ['Son emri bitirip lidere dönmeli', 'Motoru kapatmalı', 'Üssü aramalı'], ok: 0,
      why: 'Otonomi budur: bağ yokken son görevini tamamlar, bulduklarını saklar, bağ gelince lidere raporlar.',
    },
  },
];
