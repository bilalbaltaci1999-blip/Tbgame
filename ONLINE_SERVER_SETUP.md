# Online Multiplayer Sunucu Kurulumu (Aşama 7 & 8)

Bu belge, **Turkish BATTLEGROUNDS** projesinin sunucu doğrulamalı (server-authoritative) WebSocket çok oyunculu, lobi, arkadaş, takım, özel oda ve eşleştirme altyapısının yerel ve internet üzerinde nasıl çalıştırılacağını özetler.

## 1. Mimari Özeti
- **İstemci (Browser / WebGL)**: `src/game/online/OnlineClient.ts`, `src/game/online/RemotePlayerManager.ts`, `src/components/OnlineLobbyModal.tsx` ve `src/components/online/*`
- **Ortak Protokol**: `src/game/online/protocol.ts` (**Protokol v2** — istemci ve sunucu tek kaynaktan aynı tipleri ve doğrulamaları kullanır)
- **Kimlik ve Sosyal Deposu**: `server/socialStore.ts` (`TB-XXXXXX` oyuncu ID'leri, SHA-256 özetli oturum belirteçleri, scrypt parola özetleme, arkadaşlık/engelleme ve maç sonrası XP/seviye güncellemesi)
- **Sunucu Çekirdeği**: `server/onlineCore.ts` (DOM/WebGL bağımsız, oda izolasyonu, parti/özel oda/eşleştirme kuyruğu, hız/atış/mermi/hasar/öldürme/raund doğrulaması)
- **WebSocket Sunucusu**: `server/onlineServer.ts` (Express + `ws`, `/health` kontrol ucu, `/ws` oyun ve lobi bağlantısı)

> Not: Yerel **5v5 Bot Maçı** ve **Eğitim Poligonu** modları sunucuya ihtiyaç duymadan tamamen çevrimdışı çalışmaya devam eder.

## 2. Ortam Değişkenleri

Örnek tanımlar `.env.example` dosyasında yer alır. Gizli anahtarlar veya yönetici parolaları asla istemci koduna (`VITE_*`) konmamalıdır.

| Değişken | Kullanım Yeri | Varsayılan | Açıklama |
| --- | --- | --- | --- |
| `VITE_ONLINE_SERVER_URL` | İstemci (Vite) | `""` (boş) | Ör: `ws://localhost:8080/ws` veya `wss://sunucunuz.ornek.com/ws` |
| `PORT` | Sunucu | `8080` | WebSocket ve `/health` HTTP dinleme portu |
| `ONLINE_MAX_ROOMS` | Sunucu | `24` | Aynı anda açık olabilecek maksimum oda sayısı |
| `ONLINE_MAX_PLAYERS_PER_ROOM` | Sunucu | `10` | Oda başına maksimum oyuncu (5v5) |
| `ONLINE_RECONNECT_GRACE_MS` | Sunucu | `20000` | Bağlantı kopması sonrası oturum koruma süresi (ms) |
| `ONLINE_DATA_PATH` | Sunucu | `""` (boş) | İsteğe bağlı kalıcı JSON dosya yolu (ör. `./data/online-social.json`). Boşsa bellek içi çalışır. |
| `ONLINE_CORS_ORIGINS` | Sunucu | `""` | Virgülle ayrılmış izinli tarayıcı origin listesi |

## 3. Yerel (Local) Test

1. Terminal 1 — Oyun sunucusunu başlat:
   ```bash
   npm run online:server
   ```
   Kontrol: `http://localhost:8080/health` adresi `{"ok":true,...}` döndürmelidir.
2. Terminal 2 — Ön yüzü başlat (zaten çalışıyorsa gerek yok):
   ```bash
   npm run dev
   ```
3. İki farklı tarayıcı sekmesi açın:
   - **Online Oda (Beta)** butonuna tıklayın.
   - Sunucu adresi: `ws://localhost:8080/ws`
   - Farklı **Oyuncu Adları** girip **Lobiye Bağlan** deyin.
   - **Arkadaşlar** sekmesinden `TB-XXXXXX` ID veya isimle arama yapıp arkadaş ekleyin, **Takım Kur** ile takım davetini test edin.
   - **Özel Odalar** sekmesinden kodlu/parolalı oda kurun veya **Hızlı Eşleştirme → 1v1** ile iki gerçek oyuncuyu aynı maça eşleştirin.

## 4. İnternet Üzerinde ve Android Cihazlarda Test

1. `server/onlineServer.ts` dosyasını WebSocket destekleyen bir Node.js barındırma hizmetine dağıtın (ör. Render, Railway, Fly.io).
2. Başlatma komutu: `npm run online:server` (veya `npx tsx server/onlineServer.ts`).
3. HTTPS kullanılan web istemcisinden bağlanmak için sunucu adresi **mutlaka `wss://`** olmalıdır (`ws://` tarayıcılar tarafından Mixed Content nedeniyle engellenir).
4. Dağıtım sonrası ön yüz ortam değişkenine `VITE_ONLINE_SERVER_URL=wss://alan-adiniz.com/ws` tanımlayıp yeniden build alın.
5. Android cihazlarda (aynı ağda yerel test için):
   - Bilgisayarınızın yerel IP'sini bulun (`192.168.x.x`).
   - Web uygulamasını HTTPS üzerinden açıyorsanız yerel `ws://192.168.x.x:8080/ws` engellenebilir; internet testi için `wss://` gerekir.
   - Dokunmatik kontroller online modda da aktiftir.

## 5. Ücretsiz Altyapı Sınırlamaları
- **Render / Railway / Fly.io ücretsiz katmanları**:
  - Hareketsiz kalınca uyku (sleep) moduna geçebilir; ilk bağlantı 15–50 sn gecikebilir.
  - Aylık bant genişliği ve eşzamanlı bağlantı sayıları sınırlıdır.
  - Sunucu yeniden başlatıldığında bellek içi (in-memory) aktif oda durumları sıfırlanır (veritabanı gerektirmez; rekabetçi kalıcı kayıt/MMR henüz eklenmemiştir).
- **Önemli**: Bu ortamda yalnızca yerel `localhost` / ephemeral port üzerinde gerçek WebSocket istemcileriyle doğrulama yapılmıştır. Farklı ağlardaki gerçek Android cihazlar arası internet testi ayrıca dağıtılmış bir `wss://` sunucusu gerektirir.
