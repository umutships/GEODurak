# 🚕 GeoDurak

> **PROPRIETARY SOFTWARE — ALL RIGHTS RESERVED.**
> Copyright © 2026 Umut Yavuz. No permission to use, copy, modify, distribute, or deploy this project is granted without prior written authorization. Third-party components remain governed by their respective licenses. See [LICENSE](LICENSE). This notice describes legal terms; it is not a technical access-control mechanism.

> **"Sınırın İçinde, Sıranın Başında!"**

GeoDurak, taksi duraklarını konum tabanlı olarak dijitalleştiren bir **durak yönetimi ve taksi çağırma prototipidir**. Sürücüler durak sınırı (geofence) içindeyken sıraya girer, yolcu talepleri sıradaki uygun sürücüye gerçek zamanlı olarak iletilir ve yönetici tüm süreci canlı bir panelden izler.

Proje yerel geliştirme ve portföy gösterimi amacıyla hazırlanmıştır. Üretime hazır bir ulaşım servisi **değildir** (bkz. [Bilinen sınırlamalar](#bilinen-sınırlamalar)).

## Ekran görüntüleri

| Yolcu: taksi çağır | Yolcu: sürücü aranıyor | Yolcu: sürücü bulundu |
| --- | --- | --- |
| ![Yolcu taksi çağırma](docs/screenshots/yolcu-taksi-cagir.png) | ![Sürücü aranıyor](docs/screenshots/yolcu-surucu-araniyor.png) | ![Sürücü bulundu](docs/screenshots/yolcu-surucu-bulundu.png) |

| Yolcu: yolculuk sürüyor | Sürücü: yeni yolculuk teklifi |
| --- | --- |
| ![Yolculuk sürüyor](docs/screenshots/yolcu-yolculuk-suruyor.png) | ![Yeni yolculuk teklifi](docs/screenshots/surucu-yeni-yolculuk.png) |

**Yönetici paneli**

![Canlı harita](docs/screenshots/admin-harita.png)

![Dashboard](docs/screenshots/admin-dashboard.png)

![Yolculuk yönetimi](docs/screenshots/admin-yolculuklar.png)

![Analitik](docs/screenshots/admin-analitik.png)

## Özellikler

**Yolcu (mobil)**
- Kayıt, giriş ve oturum yenileme.
- Adres arama, haritadan konum seçme, "mevcut konum" ve son kullanılan yerler.
- Haritada yakındaki müsait taksiler (anonim ve yaklaşık konum).
- Sürücü aranırken adım adım durum, sürücü bulununca ad, plaka ve tahmini varış süresi.
- Talebi iptal etme (sürücü atanmadan veya yola çıkmadan önce) ve geçmiş yolculuklar.
- Açık ve koyu tema.

**Sürücü (mobil)**
- Müsait, meşgul ve çevrimdışı durumu; konum bildirimi.
- Durak sınırı içindeyken sıraya girme, sıra numarasını görme.
- Gelen yolculuk teklifini 30 saniye içinde kabul veya reddetme.
- **Yolculuğu Başlat** ve **Yolculuğu Tamamla** adımları.

**Yönetici (web)**
- Dashboard, canlı sıra, sürücü listesi ve yolculuk takibi.
- **Canlı harita:** duraklar, sürücüler ve açık yolculuklar.
- Sıra düzenleme, manuel atama, yolculuk iptali, sürücüyü çevrimdışı yapma.
- Yeni durak ekleme ve yeni kayıt olan sürücüleri **onaylama**.

## Yolculuk akışı

```text
pending ──► assigned ──► accepted ──► in_progress ──► completed
   │           │            │
   └───────────┴────────────┴──► cancelled
```

| Durum | Anlamı |
| --- | --- |
| `pending` | Talep oluştu, sürücü aranıyor |
| `assigned` | Sıradaki sürücüye teklif edildi, yanıt bekleniyor |
| `accepted` | Sürücü kabul etti, yolcuya gidiyor |
| `in_progress` | Sürücü **Yolculuğu Başlat**'a bastı |
| `completed` | Sürücü **Yolculuğu Tamamla**'ya bastı |
| `cancelled` | Yolcu veya yönetici iptal etti |

Kurallar sunucuda uygulanır: yalnızca atanmış sürücü yolculuğu başlatabilir, yalnızca `accepted` durumdaki yolculuk başlatılabilir, yalnızca `in_progress` durumdaki yolculuk tamamlanabilir. Durum geçişleri PostgreSQL'de koşullu güncellemelerle yapılır.

## Mimari

```text
Mobil uygulama ── REST / Socket.IO ──┐
                                     ├── NestJS API ── PostgreSQL + PostGIS
Yönetici paneli ─ REST / Socket.IO ──┘       │
                                             └── Redis
                                                 ├── durak başına FIFO sıra
                                                 ├── atama rezervasyonları
                                                 └── anlık bildirimler (Pub/Sub)
```

- **PostgreSQL** kullanıcı, durak, sürücü ve yolculuk kayıtlarının kalıcı kaynağıdır. Durak sınırı kontrolü PostGIS ile yapılır.
- **Redis** sıra sırasını (Lua betikleriyle atomik), atama rezervasyonlarını ve zaman aşımı bildirimlerini tutar. Başlangıçta veya Redis kurtarmasında atama durumu PostgreSQL ile uzlaştırılır.
- **Socket.IO** sürücü ve yönetici anlık güncellemelerini taşır; kimlik doğrulama bağlantı el sıkışmasında yapılır.

## Teknolojiler

| Katman | Teknoloji |
| --- | --- |
| Backend | Node.js, TypeScript, NestJS, TypeORM, Socket.IO |
| Veritabanı | PostgreSQL + PostGIS |
| Kuyruk | Redis 7 (Lua betikleri, Pub/Sub) |
| Yönetici paneli | React, Vite, Leaflet |
| Mobil | React Native, Expo |
| Adres arama | OpenStreetMap Nominatim (sunucu üzerinden) |

## Güvenlik ve tasarım notları

- JWT erişim belirteci kısa ömürlüdür; yenileme belirteçleri **tek kullanımlıktır ve her yenilemede değişir**.
- Rol kontrolleri (yolcu, sürücü, yönetici) ve sahiplik kontrolleri hem REST hem Socket.IO için geçerlidir. Sürücü olayları, istekteki sürücü kimliğini belirteçteki kimliğe bağlar.
- Yolcu yalnızca kendi yolculuklarını görebilir. Yolculuk sırasında sürücünün adı, plakası ve canlı konumu paylaşılır, telefon numarası paylaşılmaz.
- Yönetici tam sürücü konumlarını görür; sürücü istemcileri diğer sürücülerin kesin koordinatlarını, adlarını ve plakalarını almaz.
- Yakındaki taksiler uç noktası sürücü kimliği döndürmez; konumlar yaklaşık 100 m'ye yuvarlanır.
- Yeni kayıt olan sürücüler yönetici onaylayana kadar sıraya giremez.
- Bir yolcunun aynı anda yalnızca bir açık yolculuğu olabilir (veritabanı kısıtı).
- Şema değişiklikleri yalnızca migration ile yapılır; `synchronize` kapalıdır.
- Adres arama istekleri sunucudan geçer; Nominatim kullanım politikasına uygun olarak önbelleğe alınır, hız sınırlıdır ve kapatılabilir.

## Kurulum

### Gereksinimler

- Node.js (güncel LTS) ve npm
- PostgreSQL + PostGIS ve Redis 7 (Docker Compose ile veya kendi kurulumunuzla)
- Fiziksel telefonda denemek için Expo Go ve bilgisayarla aynı ağ

### Adımlar

```bash
# 1. Bağımlılıklar
npm install
npm run install:all

# 2. PostgreSQL ve Redis (Docker kullanıyorsanız)
POSTGRES_PASSWORD='yerel-db-parolası' REDIS_PASSWORD='yerel-redis-parolası' npm run docker:up

# 3. Ortam dosyası
cp backend/.env.example backend/.env     # değerleri doldurun, JWT_SECRET en az 32 karakter
# backend/.env içindeki REDIS_PASSWORD değeri Compose'taki REDIS_PASSWORD ile aynı olmalı

# 4. Veritabanı uzantıları (bir kez, yönetici yetkisiyle) ve migration'lar
psql -d VERITABANI_ADI -c 'CREATE EXTENSION IF NOT EXISTS postgis; CREATE EXTENSION IF NOT EXISTS "uuid-ossp";'
cd backend && npm run migration:run && cd ..

# 5. Harici Redis kullanıyorsanız parola ve süre dolumu bildirimlerini ayarlayın.
# Docker Compose Redis servisi Ex ayarını kendisi uygular.
REDISCLI_AUTH="$REDIS_PASSWORD" redis-cli CONFIG SET notify-keyspace-events Ex

# 6. Uygulamaları ayrı terminallerde başlatın
npm run start:backend      # http://localhost:3000
npm run start:admin        # http://localhost:5173
npm run start:mobile       # Expo
```

Geliştirme ortamı mevcut yerel PostgreSQL hesabınızı kullanabilir. Üretimde backend yalnızca `geodurak_app` rolünü, migration komutu ise ayrı `geodurak_migrator` rolünü kullanır; bootstrap yöneticisinin kimlik bilgileri backend'e verilmez. Ayrıntılar için [backend/MIGRATIONS.md](backend/MIGRATIONS.md) dosyasına bakın.

## Demo ortamı

Demo verisi **yalnızca** `geodurak_demo` adlı ayrı bir veritabanına yüklenir; başka bir veritabanına karşı çalışmayı reddeder.

1. `geodurak_demo` veritabanını oluşturun, uzantıları kurun ve `backend/.env.demo` dosyasını hazırlayın (`DB_NAME=geodurak_demo`, `DEMO_MODE=true`, `REDIS_DB=1`, benzersiz `JWT_SECRET`, `DEMO_ADMIN_PASSWORD`, `DEMO_DRIVER_PASSWORD`). Bu dosya Git'e eklenmez.
2. Migration ve tohum verisi:

```bash
cd backend
DOTENV_CONFIG_PATH=.env.demo npm run migration:run
DOTENV_CONFIG_PATH=.env.demo npm run seed:demo
```

3. Backend'i demo ayarlarıyla başlatın:

```bash
REDISCLI_AUTH="$REDIS_PASSWORD" redis-cli CONFIG SET notify-keyspace-events Ex
ENV_FILE=.env.demo npm run start:dev
```

4. Mobil uygulamayı demo konumuyla başlatın. Bu mod, sürücü ekranına "Demo konumu: Taksim durağı" butonu ekler ve yolcu ekranında "mevcut konum"u Taksim yapar. Tarayıcı veya telefon konum ayarı gerekmez:

```bash
cd mobile
EXPO_PUBLIC_DEMO_MODE=true EXPO_PUBLIC_API_URL=http://localhost:3000 npx expo start --web
# Fiziksel telefon için API adresi bilgisayarın yerel ağ adresi olmalıdır:
# EXPO_PUBLIC_DEMO_MODE=true EXPO_PUBLIC_API_URL=http://192.168.x.x:3000 npx expo start
```

**Demo hesapları:** yönetici `05001234567`, sürücü `05009876543`. Parolalar `.env.demo` dosyasındaki değerlerdir. Yolcu hesabı uygulamadan kayıt olunarak oluşturulur (parola en az 10 karakter).

### Örnek senaryo

1. Sürücü hesabıyla girin, "Demo konumu"nu açın, "Sıraya Gir"e basın.
2. Yolcu hesabıyla girin, alınış ve varış noktasını seçip **Taksi Çağır**'a basın.
3. Sürücü ekranında teklifi 30 saniye içinde **Kabul Et**.
4. Yolcuda "Sürücü bulundu" kartı görünür. Sürücü **Yolculuğu Başlat**, ardından **Yolculuğu Tamamla**'ya basar.
5. Yönetici panelinde Yolculuklar ve Harita sekmelerinden akışı izleyin.

## Ortam değişkenleri

| Değişken | Nerede | Amaç |
| --- | --- | --- |
| `DB_HOST`, `DB_PORT`, `DB_USER`, `DB_PASS`, `DB_NAME` | backend | PostgreSQL bağlantısı; üretimde `DB_USER=geodurak_app` |
| `POSTGRES_USER`, `POSTGRES_PASSWORD` | production Compose | Yalnızca PostgreSQL bootstrap yöneticisi; backend'e aktarılmaz |
| `DB_MIGRATION_USER`, `DB_MIGRATION_PASS` | production Compose | Ayrı migration rolü; yalnızca migration servisine aktarılır |
| `DB_SYNC` | backend | `false` kalmalı; şema migration ile yönetilir |
| `JWT_SECRET` | backend | İmza anahtarı, en az 32 karakter rastgele değer |
| `JWT_SECRET_VERSION` | backend | JWT anahtarı değiştiğinde artırılmalı; eski erişim/yenileme tokenları geçersiz olur |
| `REDIS_URL` veya `REDIS_HOST`, `REDIS_PORT`, `REDIS_USERNAME`, `REDIS_PASSWORD`, `REDIS_DB` | backend | Redis bağlantısı |
| `PORT`, `CORS_ORIGIN` | backend | HTTP portu ve izin verilen tarayıcı kaynağı |
| `TRUST_PROXY` | production Compose | Express'in güvendiği tek Caddy IPv4 adresi |
| `DEV_GEOFENCE_ENABLED`, `DEV_GEOFENCE_TOKEN` | backend | Yalnızca token korumalı yerel mock-location endpoint'i |
| `DEMO_MODE`, `DEMO_ADMIN_PASSWORD`, `DEMO_DRIVER_PASSWORD` | backend | Yalnızca yerel demo tohum verisi için |
| `GEOCODER_URL` | backend | İsteğe bağlı: kendi Nominatim adresiniz veya `off` |
| `ENV_FILE` | backend | Varsayılan `.env` yerine başka dosya (ör. `.env.demo`) |
| `VITE_API_URL` | admin | Backend adresi (varsayılan `http://localhost:3000`) |
| `EXPO_PUBLIC_API_URL` | mobil | Backend adresi; telefonda bilgisayarın yerel ağ adresi olmalı |
| `EXPO_PUBLIC_DEMO_MODE` | mobil | `true` ise demo konum butonları görünür |

Gerçek `.env` dosyaları asla Git'e eklenmemelidir.

Geliştirme Compose dosyası PostgreSQL ve Redis portlarını yalnızca `127.0.0.1` üzerinden açar. Docker dışından erişilemezler; backend'i Docker ağı yerine host üzerinde çalıştırıyorsanız `localhost` üzerinden bağlanabilirsiniz.

### Üretimde HTTPS/TLS

Alan adınızı DNS'de sunucuya işaret edin, 80 ve 443 portlarının erişilebilir olduğunu doğrulayın. Kök `.env.example` dosyasını `.env` olarak kopyalayıp `DOMAIN`, `CORS_ORIGIN` ve gizli değerleri doldurun:

```bash
cp .env.example .env
# .env içindeki alan adını, parolaları ve JWT secret değerini değiştirin
docker compose -f docker-compose.prod.yml up -d --build
```

`Caddyfile` HTTPS sertifikasını otomatik alır ve `backend:3000` servisine ters vekil yapar. PostgreSQL ve Redis yalnızca Compose network'ünde kalır; backend de doğrudan host portuyla yayınlanmaz. Mobil istemciler `https://${DOMAIN}` adresini `EXPO_PUBLIC_API_URL` olarak kullanmalıdır.

Backend, Express `trust proxy` ayarını yalnızca Caddy'nin proxy ağı üzerindeki `172.28.0.2` adresine sınırlar. Caddy'nin upstream'e ilettiği `X-Forwarded-For` değerleri kullanılır; diğer adreslerden gelen başlıklar Express tarafından güvenilir sayılmaz. Geliştirmede `TRUST_PROXY` ayarlanmamıştır, dolayısıyla localhost IP davranışı değişmez.

İlk üretim kurulumu için `.env` içindeki her parola/anahtarı benzersiz bir değerle değiştirin. Örneğin `openssl rand -hex 32` ayrı bir terminalde değer üretmek için kullanılabilir; değeri sohbete veya depoya eklemeyin. Production başlangıcında placeholder DB/Redis parolaları ve zayıf JWT anahtarları reddedilir.

Önce boş bir PostgreSQL volume'ü ile ilk kurulum başlatılırsa `deployment/postgres/10-create-roles.sh` bootstrap superuser tarafından yalnızca yeni volume initialize edilirken çalışır. `geodurak_app` için şema kullanımı, tablo CRUD ve sequence kullanım izinleri; `geodurak_migrator` için şema sahipliği ve migration nesneleri için default grant'ler oluşturulur. Backend'e yalnızca app parolası verilir. Redis yalnızca parola ile açılır ve `notify-keyspace-events Ex` production Compose komutunda etkinleştirilir.

Üretimde migration ve servisleri ayrı adımlarda başlatın:

```bash
docker compose -f docker-compose.prod.yml up -d db redis
docker compose -f docker-compose.prod.yml --profile migration run --rm migration
docker compose -f docker-compose.prod.yml up -d --build backend proxy
```

Mevcut PostgreSQL volume'lerinde init script otomatik çalışmaz ve veritabanı verilerini/rollerini değiştirmez. Önce yedek alın; bootstrap hesabıyla yeni app/migration rollerini oluşturup parolalarını atayın, sonra `deployment/postgres/transfer-existing-schema-ownership.sql` dosyasını hedef veritabanı adına göre inceleyip düzenleyerek çalıştırın. Bu açık adım mevcut `public` tablolarının, sequence'lerin ve enum tiplerinin migration rolüne sahipliğini aktarır; hiçbir kullanıcıyı veya satırı silmez. Önce `\du` ve mevcut nesne sahiplerini inceleyin; hazır `geodurak_app` veya `geodurak_migrator` rolünü otomatik silmeyin/yeniden oluşturmayın.

Production PostgreSQL yedeğini migration veya sır rotasyonundan önce alın:

```bash
POSTGRES_USER=geodurak_bootstrap DB_NAME=geodurak_db ./scripts/backup-production.sh
```

Yedek dosyası özel erişimle saklanır. Geri yüklemeyi mevcut veritabanının üzerine yazmadan ayrı bir test veritabanında doğrulayın:

```bash
docker exec geodurak_db_prod createdb -U "$POSTGRES_USER" geodurak_restore_check
docker exec geodurak_db_prod psql -U "$POSTGRES_USER" -d geodurak_restore_check \
  -c 'CREATE EXTENSION IF NOT EXISTS postgis; CREATE EXTENSION IF NOT EXISTS "uuid-ossp";'
docker exec -i geodurak_db_prod pg_restore -U "$POSTGRES_USER" \
  -d geodurak_restore_check --no-owner < ./backups/geodurak-BACKUP_TIMESTAMP.dump
```

Restore doğrulaması başarılı olmadan asıl database'i değiştirmeyin. Uygulama kesintisi ve cutover planını ayrıca onaylayın.

### Sır rotasyonu

JWT anahtarını döndürürken yeni bir `JWT_SECRET` oluşturun, `JWT_SECRET_VERSION` değerini artırın ve backend'i yeniden başlatın. Issuer sürümü eski erişim/yenileme tokenlarını geçersiz kılar; tüm kullanıcılar tekrar giriş yapar. Logout, refresh token'ı veritabanından siler, token sürümünü artırır ve açık WebSocket oturumlarını Redis bildirimiyle kapatır.

DB parolasını ilgili sınırlı PostgreSQL rolünde önce değiştirin; ardından `DB_PASS` değerini güncelleyip backend'i yeniden oluşturun. Bootstrap parolasını uygulama bağlantısı için kullanmayın. Redis parolası rotasyonunda Redis sunucusu ve backend Compose ortam değerlerini aynı bakım penceresinde güncelleyin. Eski `umut`, `durak123`, `super-secret-key` ve `super-secret-geodurak-key` değerleri üretimde açıkça reddedilir.

Yeni session state migration'ı `1796605700000-UserSessionState` mevcut hesapları aktif/version 1 olarak bırakır; migration'dan sonra logout, refresh token'ı siler ve access token sürümünü artırarak eski access token'ları da geçersiz kılar. Eski formatlı JWT'ler yeni token-version kontrolünü geçemez; rollout sırasında kullanıcıların yeniden giriş yapması gerekir. Ayrıntı için [backend/MIGRATIONS.md](backend/MIGRATIONS.md):

```bash
docker compose -f docker-compose.prod.yml --profile migration run --rm migration
```

## Testler

`backend` klasöründen:

```bash
npm test -- --runInBand     # birim testleri (çoğu sahte nesnelerle)
npm run build
```

Yolculuk yaşam döngüsü, sahiplik kontrolleri, kuyruk ve geofence davranışı için birim testleri vardır. Redis ve PostgreSQL entegrasyon testleri isteğe bağlıdır ve **yalnızca silinebilir test veritabanlarında** çalıştırılmalıdır:

```bash
REDIS_TEST_URL=redis://localhost:6379/15 npm run test:redis-integration
npm run test:postgres-integration
npm run test:e2e
```

Entegrasyon testleri bir ortamda çalıştırılıp geçmedikçe geçmiş sayılmamalıdır. Mobil ve yönetici arayüzleri için otomatik arayüz testi yoktur; bunlar yukarıdaki demo senaryosuyla elle denenir.

## Bilinen sınırlamalar

- **Tahmini varış süresi** düz mesafe ve ortalama şehir hızıyla hesaplanır; gerçek rota veya trafik verisi kullanmaz. Haritadaki çizgi de gerçek yol rotası değil, düz çizgidir.
- Yolcu ekranında sürücüyü arama, sürücü fotoğrafı ve araç modeli yoktur.
- Koyu tema yalnızca yolcu ekranındadır; harita altlığı açık kalır.
- Ödeme, ücret hesabı ve anlık bildirim (push) yoktur.
- Redis ve PostgreSQL değişiklikleri tek bir dağıtık işlem değildir; bir çökme kısa süreli uzlaştırma aralığı bırakabilir. Sürücü-soket eşleşmeleri süreç belleğinde tutulur, bu yüzden çok sunuculu çalıştırma sınırlıdır.
- Adres arama herkese açık Nominatim hizmetini kullanır; yoğun kullanım için kendi örneğiniz gerekir.
- Üretim dağıtımı, gözlemlenebilirlik ve geniş uçtan uca doğrulama tamamlanmış sayılmaz.

## Dokümanlar

- [PRD.md](PRD.md): ürün gereksinimleri
- [backend/MIGRATIONS.md](backend/MIGRATIONS.md): migration ve demo veritabanı kılavuzu
