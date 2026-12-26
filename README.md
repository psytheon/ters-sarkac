# Ters Sarkaç Laboratuvarı

Araba üzerindeki ters sarkacın üç boyutlu, tarayıcıda çalışan benzetimi. Sistemler ve Sinyal İşleme dersi dönem projesi.

- Doğrusal olmayan model, 1 ms adımlı RK4 çözümü
- PID, LQR ve enerji tabanlı kaldırma
- Sensör gürültüsü, örnekleme, alçak geçiren filtre ve FFT
- Kutup haritası, transfer fonksiyonları, Bode diyagramı ve faz payı
- SciPy ile bağımsız doğrulama
- Liquid glass arayüz, telefon düzeni ve odaya gizlenmiş birkaç sürpriz

![Benzetim sekmesi](docs/arayuz.png)

## Hemen dene

Kurulum gerekmez: https://ters-sarkac.vercel.app

| Durum | Bağlantı |
|---|---|
| LQR ile dengeleme | https://ters-sarkac.vercel.app/?senaryo=lqr |
| PID ile dengeleme | https://ters-sarkac.vercel.app/?senaryo=pid |
| Aşağıdan kaldırma | https://ters-sarkac.vercel.app/?senaryo=kaldirma |
| Gürültülü ölçüm | https://ters-sarkac.vercel.app/?senaryo=gurultu |
| Kutuplar, Bode ve FFT | https://ters-sarkac.vercel.app/?sekme=analiz |

## Docker ile çalıştırma

```sh
git clone https://github.com/psytheon/ters-sarkac.git
cd ters-sarkac
docker compose up --build
```

Ardından http://localhost:8090 adresini aç.

## Geliştirme

```sh
cd web
npm install
npm run dev
```

## Test ve doğrulama

```sh
cd web && npm test && npm run export && node scripts/deney.mjs
cd .. && pip install -r verification/requirements.txt
python verification/verify.py
```

## Klasörler

| Klasör | İçerik |
|---|---|
| `web/src/core` | Fizik modeli, denetleyiciler, analiz ve testler |
| `web/src/scene` | Three.js sahnesi, ışık ve kamera |
| `web/src/ui` | Grafikler, Analiz ve Yöntem sekmeleri |
| `verification` | SciPy doğrulaması |

Bağlantıyla senaryo açma: `?senaryo=kaldirma&isik=gece&kamera=alcak`, sekme için `?sekme=analiz`.
