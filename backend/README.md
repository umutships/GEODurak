# GeoDurak: backend

> **Proprietary project code. Copyright © 2026 Umut Yavuz. All rights reserved.** Use of GeoDurak-owned materials requires prior written authorization. Third-party dependencies remain subject to their own licenses. See [the repository license](../LICENSE). This notice is not technical access control.

NestJS, TypeORM (PostgreSQL + PostGIS), Redis ve Socket.IO ile yazılmış API.

```bash
npm install
npm run migration:run
npm run start:dev      # http://localhost:3000
npm test -- --runInBand
npm run build
```

- Ortam değişkenleri için `.env.example` dosyasına bakın.
- Migration ve demo veritabanı: [MIGRATIONS.md](MIGRATIONS.md)
- Genel kurulum, mimari ve demo adımları: [ana README](../README.md)
