@AGENTS.md

# Ажлын дүрэм

## Branch, PR, deploy

- `main` руу орсон код Vercel-ээр production-д автоматаар гардаг. `main` руу шууд push хийхгүй.
- Ажил бүр тусдаа branch, PR-тэй. Merge-ийг зөвхөн хүн зөвшөөрсний дараа хийнэ.
- Нэг PR нэг зорилготой. Хамааралгүй зүйл өөрчлөхгүй.

## Production ба өгөгдөл

- Хориотой: production DB-д бичих, migration ажиллуулах, seed ажиллуулах, жинхэнэ SMS/QPay
  дуудах. Хэрэгтэй бол командыг бэлдээд хүнд өгнө.
- Migration зөвхөн нэмэлт байна. Багана, хүснэгт, төлбөрийн бүртгэл устгахгүй.
- Нууц утга, хэрэглэгчийн мэдээллийг код, лог, тэмдэглэлд бичихгүй.

## Тест ба тайлан

- Төлбөр, үлдэгдэл, эрх, нэвтрэлтийн өөрчлөлт бүр тесттэй. Эрхийг сервер дээр шалгана.
- Хийгээгүй, шалгаагүй зүйлээ тайланд үнэнээр бичнэ.

## PR бүрийн өмнөх шалгалт

Node 22, PostgreSQL 16. Бүгд давсан байх ёстой; тест алгасахгүй.
CI (`.github/workflows/ci.yml`) мөн эдгээрийг ажиллуулна.

Backend. `ITGEL_TEST_DATABASE_URL` нь зөвхөн локал, тусдаа тестийн сан руу заана:

```bash
cd backend
export ITGEL_TEST_DATABASE_URL='postgresql://TEST_USER:TEST_PASSWORD@127.0.0.1:5432/itgel_test'
npm ci
npx prisma generate
DATABASE_URL="$ITGEL_TEST_DATABASE_URL" DIRECT_URL="$ITGEL_TEST_DATABASE_URL" npx prisma migrate deploy
npm run typecheck
npm run test:isolated
npm run build
```

Frontend:

```bash
cd frontend
npm ci
npx next typegen
npx tsc --noEmit
npm run lint
node --test tests/*.test.mjs
npm run build
npm run test:routes
npm run test:browser   # Chrome суусан байх ёстой
```
