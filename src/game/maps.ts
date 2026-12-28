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
  stars: number; snow: boolean; trees: number; clouds: number; exposure: number;
}

export interface MapDef {
  id: string; name: string; region: string; blurb: string; lesson: string;
  par: number; spares: number; linkRange: number;
  base: [number, number]; flats: Flat[]; look: Look;
  /** Rüzgâr (x, z) m/sn ve türbülans şiddeti 0..1. */
  wind: [number, number]; gust: number;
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
  u = u * u * u * (u * (u * 6 - 15) + 10);
  v = v * v * v * (v * (v * 6 - 15) + 10);
  const a = hash(ix, iz), b = hash(ix + 1, iz), c = hash(ix, iz + 1), d = hash(ix + 1, iz + 1);
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
};
/** Her oktavda döndürülen katmanlı gürültü; ızgara izi bırakmaz. */
export const fbm = (x: number, z: number) => {
  let sum = 0, amp = 0.5;
  for (let i = 0; i < 5; i++) {
    sum += noise(x, z) * amp;
    const nx = x * 1.62 + z * 1.22 + 3.7;
    z = z * 1.62 - x * 1.22 + 1.9;
    x = nx;
    amp *= 0.5;
  }
  return sum / 0.96875;
};
/** Keskin sırtlı, aşınmış dağ biçimi (0..1). */
const ridged = (x: number, z: number) => {
  const wx = x + (noise(x * 0.9 + 5, z * 0.9) - 0.5) * 0.7, wz = z + (noise(x * 0.9, z * 0.9 + 8) - 0.5) * 0.7;
  x = wx; z = wz;
  let sum = 0, amp = 0.5, prev = 1;
  for (let i = 0; i < 5; i++) {
    const n = 1 - Math.abs(noise(x, z) * 2 - 1);
    sum += n * n * amp * prev;
    prev = 0.35 + n * 0.65;
    const nx = x * 1.7 + z * 1.15 + 1.3;
    z = z * 1.7 - x * 1.15 + 4.1;
    x = nx;
    amp *= 0.5;
  }
  return sum;
};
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

const riverX = (z: number) => 110 * Math.sin(z / 260) - 40;
/** Nehir yatağı en son oyulur; kasabanın ve üssün yanından da kesintisiz akar. */
const withRiver = (h: (x: number, z: number) => number) => (x: number, z: number) => {
  const c = smooth(13, 46, Math.abs(x - riverX(z)) + 7 * Math.sin(z / 47) + 3 * Math.sin(z / 19));
  return c < 1 ? h(x, z) * c - 6.5 * (1 - c) : h(x, z);
};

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
    id: 'vadi', wind: [3, 1.5], gust: 0.35, name: 'Fay Vadisi', region: 'Deprem bölgesi, sabah',
    blurb: 'Yollar kapalı, vadide kayıplar var. Takım uçuşunu burada öğrenirsin.',
    lesson: 'Haberleşme zinciri', par: 210, spares: 1, linkRange: 900,
    base: [-120, 760], flats: valleyFlats,
    height: withRiver(withFlats(valleyFlats, (x, z) => {
      const d = Math.abs(x - riverX(z));
      return -7 + smooth(16, 60, d) * 17 + smooth(110, 820, d) * (24 + ridged(x / 430, z / 430) * 390) + fbm(x / 120, z / 120) * 14;
    })),
    look: {
      skyTop: '#2b62a8', skyLow: '#c9d8e2', sun: '#fff0d8', sunDir: [-0.62, 0.5, 0.5], sunPower: 4.2,
      hemi: '#b9d2ee', hemiGround: '#5a5c40', hemiPower: 1.0, fog: 0.00042,
      ground: ['#b3a27c', '#66743f', '#3d4b29', '#7f7a72'], water: '#1c3a34', tree: '#4c5f33',
      roof: ['#a65238', '#8f4632', '#b0694a', '#94573f'], stars: 0, snow: false, trees: 15000, clouds: 0.5, exposure: 0.72,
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
    id: 'ada', wind: [-6, 2.5], gust: 0.45, name: 'Mavi Takımadalar', region: 'Açık deniz, gün batımı',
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
      skyTop: '#3563a4', skyLow: '#f2b98e', sun: '#ffb070', sunDir: [0.78, 0.24, -0.5], sunPower: 4.4,
      hemi: '#d3b9b8', hemiGround: '#5a5348', hemiPower: 1.0, fog: 0.00045,
      ground: ['#cdb88c', '#7d7c46', '#525a30', '#9b8a76'], water: '#0f3f58', tree: '#5b6a3c',
      roof: ['#b5623f', '#a8573a', '#c07a55', '#9c5a42'], stars: 0.1, snow: false, trees: 8000, clouds: 0.47, exposure: 0.8,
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
    id: 'kanyon', wind: [4, -4], gust: 0.6, name: 'Kızıl Kanyon', region: 'Çöl platosu, öğle',
    blurb: 'Yüksek mesalar bağı kesiyor, tehlikeli bölgeler yolu kapatıyor. Uçuş hattını iyi seç.',
    lesson: 'Görüş hattı', par: 230, spares: 3, linkRange: 860,
    base: [700, 700], flats: canyonFlats,
    height: withFlats(canyonFlats, (x, z) => {
      const n = fbm(x / 300 + 3, z / 300) + (noise(x / 38, z / 38) - 0.5) * 0.03;
      const talus = smooth(0.42, 0.52, n) * 22;
      const mesa = smooth(0.515, 0.55, n) * 72 + smooth(0.6, 0.63, n) * 62;
      return 6 + n * 24 + talus + mesa + fbm(x / 70, z / 70) * 8;
    }),
    look: {
      skyTop: '#2f6bb0', skyLow: '#e3d3bd', sun: '#fff0d6', sunDir: [0.45, 0.62, 0.5], sunPower: 4.6,
      hemi: '#cfd8e4', hemiGround: '#8a5236', hemiPower: 0.95, fog: 0.0004,
      ground: ['#c99a6b', '#b5714a', '#8f4a30', '#d8b893'], water: '#3b5a50', tree: '#77784f',
      roof: ['#c7a27a', '#b98f68', '#d2b48e', '#a97f5c'], stars: 0, snow: false, trees: 2600, clouds: 0.34, exposure: 0.56,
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
    id: 'kutup', wind: [-5, 6], gust: 0.85, name: 'Kutup Geçidi', region: 'Dağ geçidi, kutup gecesi',
    blurb: 'Tipi, dron sürüsü, üç istasyon. Öğrendiğin her şeyi aynı anda kullan.',
    lesson: 'Otonomi', par: 270, spares: 4, linkRange: 760,
    base: [0, 820], flats: arcticFlats,
    height: withFlats(arcticFlats, (x, z) => {
      const pass = smooth(40, 420, Math.abs(x - 90 * Math.sin(z / 300)));
      return 12 + pass * ridged(x / 400, z / 400 + 7) * 400 + fbm(x / 110, z / 110) * 16;
    }),
    look: {
      skyTop: '#0a1734', skyLow: '#4f6d8c', sun: '#b9cdf2', sunDir: [-0.45, 0.5, -0.6], sunPower: 2.3,
      hemi: '#7f9cc8', hemiGround: '#4a566c', hemiPower: 1.62, fog: 0.00062,
      ground: ['#c3cfdd', '#e4ebf3', '#cfdae8', '#5e636d'], water: '#183550', tree: '#3a4a40',
      roof: ['#6f3b34', '#55585f', '#4a5a6c', '#7a5a44'], stars: 1, snow: true, trees: 8000, clouds: 0.42, exposure: 0.85,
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
