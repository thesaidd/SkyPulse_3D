# SkyPulse 3D

Tarayıcıda çalışan canlı hava sahası ve otonom İHA/uçak kontrol simülasyonu. Vite, React, TypeScript, Tailwind CSS ve Three.js ile yazıldı. Dışarıdan model, doku veya ses dosyası kullanmaz; şehir, araziler, araçlar ve sesler kodla üretilir.

## Çalıştırma

```bash
npm install
npm run dev
```

Ardından http://localhost:5173 adresini açın. Node 22 ve WebGL 2 destekli bir tarayıcı gerekir.

| Komut | İş |
| --- | --- |
| `npm run dev` | Geliştirme sunucusu |
| `npm run build` | Tip denetimi ve üretim derlemesi (`dist/`) |
| `npm run preview` | Derlenen sürümü sunar |
| `npm test` | Simülasyon testleri |

## Kullanım

- **Araç seçme:** sahnede, radarda, uçuş şeritlerinde ya da olay akışında tıklayın.
- **Yeni nokta:** telemetri panelinde *Nokta ekle*, sonra arazi veya radar. Yasak bölgeye bırakılan nokta sınırın dışına taşınır.
- **Tatbikat:** iki aracı karşılıklı yönlendirip çarpışma önlemeyi (TCAS) gösterir.
- **Acil durum:** seçili araca, seçim yoksa rastgele bir araca verilir; araç iniş önceliği alır.
- **Rüzgar:** kadranı sürükleyerek yön, kaydırıcıyla hız.
- **Klavye:** `O` yörünge, `T` takip, `K` kokpit, `Boşluk` duraklat, `Esc` geri.

Görüntü kalitesi donanıma göre kendiliğinden düşer. Sabitlemek için adrese `?kalite=0` (en yüksek) ile `?kalite=3` (en düşük) arası ekleyin.

## Mimari

| Klasör | İçerik |
| --- | --- |
| `src/sim` | Three.js'ten bağımsız simülasyon: uçuş modeli, seyrüsefer, TCAS, pist sırası, görevler |
| `src/scene` | Three.js sahnesi, gölgelendiriciler, kameralar, izler, etiketler, son işlem |
| `src/components` | React ile kule arayüzü |
| `src/audio` | Web Audio ile sentezlenen sesler |
| `src/state` | Arayüz durumu ve tek simülasyon örneği |
| `src/types` | Ortak tipler |

1 sahne birimi 5 metredir. Tırmanış, dönüş ve süzülüş değerleri küçük sahaya sığması için gerçeğe göre abartılıdır.
