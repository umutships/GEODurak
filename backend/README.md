# GeoDurak: backend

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
