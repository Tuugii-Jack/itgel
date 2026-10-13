# Итгэл: Claude Code-д өгөх промптууд

2026-12-23. GitHub `main` (`53ebc81`) кодыг уншиж бичив.

**Яаж ашиглах вэ**

1. Доорх «Өөрөө хийх» хэсгийг эхэлж хийнэ.
2. Промптуудыг 1-ээс 6 хүртэл **нэг нэгээр нь**, тус бүрийг шинэ Claude Code session дээр өгнө.
3. Нэг промпт дуусмагц тайлан, PR холбоосыг нь над руу явуулна. Би кодыг нь уншиж, тестийг нь өөрөө ажиллуулж шалгана. Засах зүйл байвал засварын промпт бичиж өгнө. Би зөвшөөрсний дараа merge хийж, дараагийнх руу орно.
4. `main` руу орсон код Vercel дээр автоматаар production-д гардаг. Миний шалгаагүй PR-ыг бүү merge хий.

---

## Одоогийн байдал (2026-12-23)

**Сайт яагаад унтарсан бэ:** Vercel-ийн үнэгүй планы сарын хүсэлтийн хязгаар хэтэрч, 12-р сарын 6-нд зогссон. 11-р сарын 22-оос 12-р сарын 6 хүртэлх 545,646 хүсэлтийн 99% нь Швед дэх нэг цэгээр орсон бот. Тэр хугацаанд API-д 219 хүсэлт л ирсэн. Vercel-ийн самбарт зогсоолт 2027 оны 1-р сарын 5-нд дуусна гэж байна.

| Зүйл | Төлөв |
|---|---|
| Ботын хамгаалалт (`itgel-j3z9`, дэлгүүр) | Асаасан: Bot Protection = Challenge, AI Crawlers = Deny |
| Ботын хамгаалалт (`itgel`, API) | Зориуд асаагаагүй. QPay-ийн callback хаагдах эрсдэлтэй |
| Supabase өгөгдлийн сан | Сэргээсэн. Сайт унтраалттай үед 7 хоног ашиглахгүй бол дахин зогсоно |
| Хүлээгдэж буй төлөгдөөгүй захиалга | 0. Сайт асахад буруу цуцлагдах захиалга алга |
| Vercel Pro | Авахгүй, 1-р сарын 5 хүртэл хүлээнэ |

## Өөрөө хийх (Claude Code хийхгүй)

### А. GitHub repo-г ОДООХОНДОО private БҮҮ болго

`Tuugii-Jack` нь GitHub organization. Vercel-ийн үнэгүй план organization-ий private repo-оос deploy хийдэггүй. Private болговол шинэ код сайтад гарахгүй болно. Pro болсны дараа private болгоно. Repo-д жинхэнэ нууц түлхүүр олдоогүй.

### Б. 2027 оны 1-р сарын 5-нд сайтаа асаах

1. Supabase → төслөө нээнэ. "Project is paused" гэвэл **Resume project** дарж, асахыг хүлээнэ.
2. Vercel-ийн самбарт "Deployments Paused" алга болсныг шалгана. Vercel-ийн баримтаар үнэгүй план автоматаар сэргэдэггүй тул асахгүй бол Vercel Support руу хандана, эсвэл Pro авна.
3. https://api.itgelshop.mn/health болон https://itgelshop.mn нээгдэхийг шалгана.
4. Эхний өдрүүдэд Vercel → Usage → CDN Requests-ийг харна. Өдөрт 30 мянгаас давбал надад хэлээрэй.

### В. verify.mn (Промпт 4-өөс өмнө)

1. Бүртгүүлээд төсөл үүсгэнэ. **Verify** болон **Notify** үйлчилгээг асаана.
2. **Брэнд** хэсэгт SMS-ийн илгээгчийн нэрээ (жишээ: ITGEL) оруулж, батлагдахыг хүлээнэ. Батлагдаагүй үед SMS зөвхөн өөрийн чинь дугаарт очно.
3. API түлхүүрээ `backend/.env` болон Vercel-ийн `itgel` (backend) төслийн env-д `VERIFY_API_KEY` нэрээр **өөрөө** оруулна. Чатад бүү бич.
4. Дансаа цэнэглэнэ. Мөнгө дуусвал Notify зогсоно.

---

## Промпт 1: Төслөө зөөх, дүрэм тогтоох

```text
Чи Итгэл (itgelshop.mn) дэлгүүрийн код дээр ажиллаж байна. Backend: Express + Prisma + PostgreSQL (backend/). Frontend: Next.js App Router (frontend/). Эхлээд AGENTS.md, docs/obsidian/Itgel/05, 10-р тэмдэглэлийг унш.

ЗОРИЛГО
1) Төслийг cloud-д синк хийгддэг Desktop хавтаснаас аюулгүй газар зөөх.
2) Цаашдын ажлын дүрмийг CLAUDE.md-д бичих.

А. ЗӨӨХ
- Desktop дээрх хавтасны git object-ууд cloud руу шилжсэн тул git команд "corrupt" алдаа өгдөг. Тэндээс бүү засаж оролд.
- ~/Projects/itgel руу GitHub-аас шинээр clone хий.
- Хуучин хавтаснаас backend/.env, frontend/.env.local, backend/.vercel, frontend/.vercel-ийг хуул. Файл нээгдэхгүй бол надад хэлж, Finder дээр "Download Now" хийлгэ. .env-ийн утгыг хэзээ ч дэлгэцэд бүү хэвлэ.
- Хуучин хавтас дахь commit хийгдээгүй өөрчлөлт байгаа эсэхийг шинэ clone-той diff хийж шалгаад жагсаа. Байвал юу хийхийг надаас асуу.
- backend/.backups-ийг ~/itgel-backups руу хуул (chmod 700). Дотор нь хэрэглэгчийн бодит мэдээлэл бий, агуулгыг нь бүү хэвлэ.
- Хуучин хавтсыг БҮҮ устга. Шалгаж дууссаны дараа би өөрөө устгана.

Б. ROOT CLAUDE.md үүсгэ. Эхний мөр нь "@AGENTS.md". Дараа нь эдгээр дүрмийг бич:
- main руу push хийхэд Vercel production-д автоматаар гардаг. Тиймээс main руу шууд push, deploy хийхгүй. Ажил бүрийг тусдаа branch дээр хийж PR нээнэ. (Obsidian 10-р тэмдэглэл дэх "main-д илгээхийг зөвшөөрсөн" гэснийг энэ дүрэм орлоно, тэр тэмдэглэлийг ч шинэчил.)
- Production DB дээр бичих, migration ажиллуулах, жинхэнэ SMS/QPay дуудахыг хориглоно. Хэрэгтэй бол командыг бэлдээд надад өг.
- Migration нь зөвхөн нэмэлт (additive) байна. Багана, хүснэгт устгахгүй.
- Нууц утга, хэрэглэгчийн мэдээллийг код, лог, тэмдэглэл, чатад бичихгүй.
- Төлбөр, үлдэгдэл, эрхийн өөрчлөлт бүр тесттэй байна. Эрхийг сервер дээр шалгана.
- Тайланд хийгээгүй, шалгаагүй зүйлээ үнэнээр бичнэ.
- Дуусгахын өмнө: backend `npm run typecheck`, `npm run test:isolated`; frontend `npx next typegen && npx tsc --noEmit`, `npm run lint`, `node --test tests/*.test.mjs`, `npm run build`.

В. ТЕСТИЙН ОРЧИН
- Локал PostgreSQL дээр тусдаа itgel_test сан үүсгэж бүх migration-ыг ажиллуул. Одоогийн main дээр бүх шалгалтыг ажиллуулж суурь дүнг бич. Хүлээгдэж буй: backend 563, frontend 87 тест бүгд давна.

ХИЙХГҮЙ: энэ промптод сайтын кодыг өөрчлөхгүй. Зөвхөн CLAUDE.md, холбогдох тэмдэглэл.

ТАЙЛАН: юу зөөсөн, commit хийгдээгүй өөрчлөлт байсан эсэх, тестийн үр дүн, PR холбоос.
```

---

## Промпт 2: Багц шинэчлэх

```text
CLAUDE.md-ийн дүрмийг дагана. Branch: chore/security-updates

ЗОРИЛГО: мэдэгдэж байгаа аюулгүй байдлын цоорхойтой багцуудыг шинэчлэх. Сайтын ажиллагаа өөрчлөгдөхгүй.

FRONTEND
- next болон eslint-config-next 16.3.0 → 16.x-ийн хамгийн сүүлийн тогтвортой хувилбар (16.5.3-аас доошгүй). Эхлээд frontend/AGENTS.md-ийн заасны дагуу next-ийн docs-ийг унш.
- middleware.ts → proxy.ts (Next өөрөө анхааруулж байгаа). Логикийг хэвээр хадгал: admin host, /workspace хамгаалалт, хуучин /admin, /leasing зам 404.
- shadcn бол CLI хэрэгсэл боловч dependencies дотор байгаа. globals.css зөвхөн "shadcn/tailwind.css"-ийг ашигладаг. Тэр CSS-ийг төсөл рүү хуулаад багцыг бүрэн хас, эсвэл devDependencies руу шилжүүл. Аль нь build-д ажиллаж байгааг шалга.
- Repo root дахь хоосон package-lock.json-г устга, next.config.ts-д turbopack.root тохируул.

БОТЫН ХҮСЭЛТ БАГАСГАХ (сайт үүнээс болж унтарсан, 1-р сарын 5-наас өмнө сайтад гарсан байх ёстой)
- Ботууд энэ домэйн дээр байсан хуучин WooCommerce дэлгүүрийн хаягуудыг (/shop/, /product-category/..., /product/..., /my-account/..., /wp-*) дуудсаар байна. Одоо тэр бүрд 308 redirect + 404 гэж хоёр хүсэлт, дээр нь middleware function нэг удаа ажилладаг.
- app/robots.ts нэм (одоо robots.txt 404 өгдөг): дээрх хуучин замууд, ?-тэй шүүлтүүрийн хаяг, /workspace, /checkout, /cart, /profile, /success, /t-г disallow. AI сургалтын crawler-уудыг disallow.
- /shop/ маягийн хаяг redirect-гүйгээр шууд нэг 404 өгдөг болго (skipTrailingSlashRedirect-ийг судал). Сайтын өөрийн холбоосууд эвдрэхгүй байг.
- Proxy-ийн matcher-ийг зөвхөн хэрэгтэйд нь хязгаарла: /workspace/:path* болон admin.itgelshop.mn host (matcher-ийн has: host). Хуучин /admin, /leasing 404 хэвээр.
- Шалгалт: `next start` дээр /shop/?a=1 → 1 хүсэлт, 404, proxy ажиллахгүй. /robots.txt → 200.

BACKEND
- npm audit --omit=dev-ийн high/critical-ийг засах: express-ийн дагалдах body-parser/proxy-addr/qs, compression, nodemailer, prisma 6.x.
- zod 3→4 болон node-cron major шилжилтийг ЭНЭ PR-т бүү хий. Засвар нь зөвхөн major дээр байгаа бол энэ кодонд бодит нөлөөтэй эсэхийг үнэлээд тайланд бич.

ШАЛГАЛТ: CLAUDE.md-ийн бүх шалгалт. Дараа нь npm audit-ийн өмнөх/дараах тоог харьцуул. Гараар: нүүр, бараа, сагс, checkout, /workspace redirect, баримт хэвлэх.

ТАЙЛАН: хувилбарын хүснэгт (өмнө → дараа), үлдсэн цоорхой ба шалтгаан, PR холбоос.
```

---

## Промпт 3: Аюулгүй байдал ба илүү кодыг устгах

```text
CLAUDE.md-ийн дүрмийг дагана. Branch: security/auth-cleanup

ШИЙДВЭР (эзний): нэвтрэлт зөвхөн утсаар. STAFF хэрэглэгчийн банкны данс, борлуулалтын тайланг харахгүй.

А. УТАСГҮЙ ХЭРЭГЛЭГЧ (2026-12-23-нд production дээр тоолсон)
Нийт 25 хэрэглэгчийн 13 нь баталгаажсан утасгүй, тэдний 9 нь дуусаагүй захиалгатай. Дэлгэц дээр и-мэйлээр нэвтрэх хэсэг аль хэдийн байхгүй тул тэд одоо ч нэвтэрч чадахгүй байгаа. Админ хэрэглэгчийн хуудсанд "Утас баталгаажаагүй" шүүлтүүр нэм, ингэснээр админ тэдэнтэй холбогдож дугаарыг нь бүртгэнэ. Эдгээр хүнийг автоматаар бүү устга, бүү нэгтгэ.

Б. И-МЭЙЛ, НУУЦ ҮГИЙН НЭВТРЭЛТИЙГ УСТГА
- backend/src/routes/public/auth.ts: /register, /login, /email/verify, /email/resend, /password/forgot, /password/reset
- backend/src/routes/public/me.ts: /password
- frontend/features/auth/api.ts дахь харгалзах функцууд, PasswordChangeForm, usePasswordChange, EmailAuthForm нэр, components/EmailAuthForm.tsx
- Захиалгын мэдэгдэл авах холбоо барих и-мэйл үлдэнэ. Баталгаажуулалтыг нь нэвтэрсэн хэрэглэгчийн POST /api/me/email/verify руу зөө. Энэ зам шинэ токен олгохгүй.
- DB багана (passwordHash г.м) устгахгүй.
- services/adminOrderCustomer.ts: и-мэйлээр олдсон, утас нь БАТАЛГААЖААГҮЙ бүртгэлд утас автоматаар бүү холбо. Өмнө нь хэн ч бусдын и-мэйлээр бүртгүүлж болдог байсан. Conflict буцааж, админаар сонгуул.

В. ӨӨР ИЛҮҮ КОД
- lib/supabaseAuth.ts ба middleware/auth.ts дахь Supabase токены зам (frontend ашигладаггүй, user_metadata.email-д итгэдэг). Storage-д хэрэглэдэг services/supabase.ts-ийг хэвээр үлдээ.
- POST /orders/:code/payment-claim ба frontend дахь дуудлага.
- backend/Untitled, backend/backend-prompt.md, frontend/public доторх file/globe/next/vercel/window.svg.
- backend/scripts/prod-demo-*.ts, prod-smoke-*, restore-browser-pickup.ts, query-browser-orders.ts. Өөр файл ашигладаггүйг шалгаад устга.
- Нэг мөрт re-export файлууд (components/*, lib/*): import-ыг жинхэнэ зам руу нь шилжүүлээд устга.
- Устгасан бүхнээ тайланд жагсаа. Эргэлзсэнээ бүү устга, асуу.

Г. SESSION
- Токеныг localStorage-д хадгалахаа болих. Нэвтрэлт зөвхөн одоо байгаа HttpOnly cookie itgel_c, itgel_a-аар. Хариуны JSON-д token бүү буцаа. Хуучин itgel.customer.token, itgel.admin.token түлхүүрийг ачаалахад нь устга. Нэвтэрсэн хүмүүс гарах ёсгүй.
- Зочин хүн хуудас бүрд 401 авахгүйн тулд нууц биш "нэвтэрсэн" тэмдэг ашиглаж болно.
- Cookie: SameSite=None → Lax (itgelshop.mn, admin., api. нь same-site). itgel_admin_session-ийн Max-Age 30 хоног → 12 цаг.
- Cookie-оор бичих хүсэлт Origin шалгалттай (cookieMutationAllowed). Production-д CORS_ORIGIN="*" бол бүх бичих хүсэлт татгалзагдана. Production дээр https://itgelshop.mn, https://www.itgelshop.mn, https://admin.itgelshop.mn гэж заагдсаныг шалгах алхмыг тайланд бич.
- Customer.tokenVersion (default 0) нэм. Токен дахь tv дутуу бол 0 гэж үз. Утас солих болон "Бүх төхөөрөмжөөс гарах" товч дээр нэмэгдүүл. requireCustomer DB-ээс шалгана.
- JWT_SECRET production-д 32 тэмдэгтээс богино бол асахгүй болго.

Д. STAFF ЭРХ (сервер дээр)
- STAFF авдаг бүх GET хариунаас bankName, bankAccountNumber, bankAccountName-г хас. Хамгийн багадаа routes/admin/customers.ts, services/returns.ts-ийг шалга.
- /api/admin/reports/* STAFF-д 403.
- Олголт, хүргэлтэд хэрэгтэй нэр, утас, хаяг үлдэнэ. UI дээр холбогдох цэс, талбарыг нуу.

Е. HEADER (next.config.ts)
- Шууд: X-Frame-Options DENY, X-Content-Type-Options nosniff, Referrer-Policy strict-origin-when-cross-origin, Permissions-Policy camera=(self) (QR уншигч хэрэглэдэг), microphone=(), geolocation=().
- CSP-г эхлээд Content-Security-Policy-Report-Only-оор. Зөвшөөрөх: өөрийн сайт, https://api.itgelshop.mn, Vercel Analytics, Google Maps iframe, https: ба data: зураг (QPay банкны лого, R2). frame-ancestors 'none'. Баримт хэвлэх, QR унших, QPay дэлгэцийг шалга.

ТЕСТ: устгасан endpoint 404; STAFF хариунд банк байхгүй, тайлан 403; ADMIN хэвээр; буруу Origin-той cookie хүсэлт татгалзагдана; tokenVersion нэмэгдэхэд хуучин токен 401; и-мэйлээр утас холбогдохгүй.

ТАЙЛАН: устгасан файлын жагсаалт, deploy-ийн өмнө шалгах env, PR холбоос.
```

---

## Промпт 4: verify.mn-ээр нэвтрэх, мэдэгдэл илгээх

```text
CLAUDE.md-ийн дүрмийг дагана. Branch: feat/verify-mn
Эхлээд унш: https://verify.mn/docs/agents/, /docs/session/, /docs/session-ui/, /docs/send/, /docs/send-status/, /docs/templates/, /docs/errors/. Баримт нь доорхоос зөрвөл баримтыг дагаж, зөрүүг тайланд бич.

ШИЙДВЭР (эзний)
- Хэрэглэгч өөрөө SMS илгээж нэвтэрнэ (Verify). Оператор хэрэглэгчээс 150₮ авна.
- Дэлгүүрийн "бараа ирлээ" SMS → verify.mn Notify-ийн order.ready загвар.
- Лизингийн бүх SMS CallPro дээр хэвээр (чөлөөт текст хэрэгтэй). Түүнд бүү хүр.

А. BACKEND: НЭВТРЭЛТ
- services/verifyMn.ts: https://api.verify.mn, Bearer VERIFY_API_KEY, 8 сек timeout. Түлхүүрийг лог, хариу, frontend-д гаргахгүй.
- Шинэ Prisma model PhoneVerifySession: id, providerSessionId (unique), phone, purpose (LOGIN | CHANGE_PHONE | ADMIN_PHONE), customerId?, adminUserId?, browserHash, ip, status, expiresAt, usedAt, createdAt. RLS асаасан additive migration.
- POST /api/auth/phone/start {phone}: санамсаргүй browser secret үүсгэж HttpOnly, SameSite=Lax cookie-д хийнэ, DB-д зөвхөн hash. Текст нь crypto санамсаргүй, 8+ тэмдэгт, Latin үсэг/тоо, TEST биш, "ABC:" хэлбэргүй, гурван том үсгээр дангаараа биш. 409 бол шинэ тексттэй 3 хүртэл оролдоно. Буцаах: манай id, shortcode, text, smsUri, expiresAt. providerSessionId-г frontend-д бүү өг.
- GET /api/auth/phone/:id/status: зөвхөн ижил browser cookie-той хүнд. verify.mn-ээс төлөв уншина.
- POST /api/auth/phone/:id/complete: ижил browser, VERIFIED, хугацаа дуусаагүй, өмнө ашиглаагүй. usedAt-г атомаар тавьсны дараа л cookie session олгоно. Утсыг ЗӨВХӨН DB-д хадгалснаас авна, client-ээс авахгүй.
- Одоогийн consumePhoneOtp → attachVerifiedPhone, openWorkspaceSession, audit логикийг дахин ашигла. Утас солих, админы нэвтрэх дугаар нэмэх урсгалыг ч шилжүүл.
- Хязгаар DB-д: нэг дугаар цагт 5, нэг IP цагт 30.
- responseSms-ээр "Itgelshop: nevtrelt batalgaajlaa. Ta nevtreegui bol bidend medegdene uu." маягийн богино Latin сэрэмжлүүлэг илгээ (зарим оператор дээр өөрийн текст очдоггүйг баримтаас үз). Эцсийн текстийг надаас асуу.
- Админ эрхтэй дугаар нэвтрэх бүрд Notify account.new_login загвараар мэдэгд. Мэдэгдэл бүтэлгүйтвэл нэвтрэлтийг зогсоохгүй, логлоно.

Б. АЮУЛГҮЙ ШИЛЖИЛТ
- AUTH_PHONE_PROVIDER=callpro|verify env. Анхдагч callpro. verify.mn унасан үед буцааж болдог байна.
- Хуучин OTP код, CallPro shop түлхүүрийг энэ PR-т устгахгүй. 2 долоо хоног тогтвортой ажилласны дараа тусдаа PR-аар устгана. TODO бич.

В. FRONTEND (PhoneAuthForm болон утас солих, админы дугаар нэмэх)
- Алхам: дугаар → заавар → автоматаар баталгаажина → нэр (шинэ бол).
- Утсан дээр: "Мессеж илгээх" том товч (smsUri). Доор нь илгээх дугаар, хүлээн авах дугаар, текст тус бүр хуулах товчтой.
- Компьютер дээр: SMSTO:<shortcode>:<text> QR.
- "Оператор 150₮ авна" гэж илгээхээс ӨМНӨ тод харуул. "Хоёр SIM-тэй бол <дугаар>-аас илгээнэ үү" гэж сануул.
- 3 сек тутам шалгана, "Шалгах" товч, үлдсэн хугацаа. Хугацаа дуусвал зогсоод "Дахин эхлэх".
- Мессеж апп руу яваад буцаж ирэхэд (visibilitychange) шууд шалгана. Хуудас дахин ачаалахад үргэлжилнэ. Checkout сагс, next замыг алдахгүй.
- frontend/AGENTS.md, одоогийн ui компонентуудыг дага. Монгол текст.

Г. NOTIFY: "БАРАА ИРЛЭЭ"
- SmsProvider интерфейсээр verify provider нэм, зөвхөн purpose=arrival. type=order.ready, data.orderId=захиалгын код. Idempotency-Key-г smsDispatch-ийн түлхүүрээс.
- QUEUED/SENT/FAILED/UNKNOWN-ийг SmsLifecycleStatus-т зөв буулга. SENT = оператор авсан, хүргэгдсэн биш. "Хүргэгдсэн" гэж бүү харуул.
- 402 INSUFFICIENT_BALANCE, BRAND_PENDING, BRAND_NOT_SET үед админд ойлгомжтой монгол алдаа.
- Дэлгүүрийн ирэлтийн SMS-ийн чөлөөт текст засварыг UI-аас ав (загвар тогтмол).

ТЕСТ (mock verify.mn): амжилттай, EXPIRED, өөр browser, session дахин ашиглах, зэрэг хоёр complete, өөр хүний session id, 409 давталт, verify.mn унасан, админ role, утас солих, Notify бүх төлөв. Жинхэнэ SMS бүү илгээ.

ТАЙЛАН: migration SQL, шинэ env жагсаалт, асаах ба буцаах заавар, миний утсаар гараар шалгах 6 алхам, PR холбоос.
```

---

## Промпт 5: Хоцорсон мөнгө, автомат ажлууд

```text
CLAUDE.md-ийн дүрмийг дагана. Branch: fix/late-payments
Унш: integrations/qpay/ledger.ts, routes/public/qpay.ts, modules/orders/lifecycle.ts, services/stockHold.ts, services/payments.ts, cron/index.ts, routes/cron.ts, modules/work/today.ts

ОДООГИЙН АСУУДАЛ
- changeOrderStatus(CANCELLED) QPay нэхэмжлэлийг хүчингүй болгодоггүй. Цуцлагдсан захиалгыг төлж болно.
- cancelUnpaidOrders QPay-ээс асуулгүй цуцалдаг. Callback ирээгүй бол төлсөн захиалга цуцлагдана.
- Урьдчилсан бараатай цуцлагдсан захиалгад мөнгө ороход анхааруулга үүсдэггүй. Бэлэн бараа бол үлдэгдлийг чимээгүй хасдаг.
- purgeDeletedOrders Vercel дээр ажилладаггүй. Ажиллуулбал Payment cascade-аар хамт устана.

ШИЙДВЭР (эзний): цуцлагдсан захиалгад орсон мөнгийг админд анхааруулж, хүн шийднэ.

ХИЙХ
1. Цуцлах бүрд (админ, автомат, гаргалт хаагдах) commit-ийн ДАРАА захиалгын QPay ба карго нэхэмжлэлийг QPay дээр цуцал. Амжилтгүй бол захиалгын цуцлалтыг буцаахгүй, дараагийн cron дахин оролдоно.
2. Автомат цуцлалтын өмнө нэхэмжлэлтэй захиалгыг checkQpayInvoice-оор шалга. Төлсөн бол applyQpayPayment. QPay хариу өгөхгүй бол энэ удаа БҮҮ цуцал. Нэг удаагийн тоо, хугацааг хязгаарла.
3. applyQpayPayment: захиалга CANCELLED эсвэл deletedAt-тай бол Payment-ийг бүртгээд MoneyException LATE_AFTER_CANCEL үүсгэ (qpayInvoiceId, дүн). Callback давтагдахад давхар үүсэхгүй. Үлдэгдэл хасахгүй, төлөв автоматаар солихгүй. confirmLeasingIfFeePaid-г ч шалга.
4. Админ "Шалгах төлбөр" дэлгэцэд захиалгын код, дүн, цаг, хоёр үйлдэл: "Захиалгыг сэргээх" (үлдэгдэл хүрэлцвэл), "Мөнгийг буцаах" (одоогийн буцаалтын урсгал). ADMIN/OWNER л шийднэ. Audit бич. Өнөөдрийн ажлын самбарын холбоос зөв таб руу очно.
5. Purge: Payment, REFUND, settlement-тэй захиалгыг ХЭЗЭЭ Ч устгахгүй. Payment.order relation-ийг Restrict болго (migration). Мөнгөгүй, 10 хоног өнгөрсөнийг л устга. Хамгаалагдсан /api/cron/daily зам нэмж vercel.json-д өдөрт нэг бүртгэ. Админ дээрх "10 хоног" тайлбарыг бодит байдалтай тааруул.
6. Vercel план Hobby хэвээр. Cron өдөрт нэгээс олон бол deploy унадаг тул өдөрт нэг байлга. Хоорондох хугацаанд одоогийн scheduleCancelUnpaid (каталогийн хүсэлт дээр 15 минут тутам) нөхөж ажиллана, түүнийг хадгал.
7. Хариуны дараа ажилладаг void promise-уудыг (scheduleCancelUnpaid, scheduleCloseExpired, notify, persistPublicOrderFees) @vercel/functions-ийн waitUntil-ээр ороо. Локалд хэвийн ажиллана.

ӨӨРЧЛӨХГҮЙ: хоёр QPay merchant-ийн тусгаарлалт, ADMIN-only дансны бүртгэл, дүнгийн тооцоо, idempotency.

ТЕСТ: цуцлахад invoice цуцлагдана; QPay унасан үед цуцлахгүй; төлсөн боловч callback ирээгүй; цуцалсны дараа төлсөн (урьдчилсан, бэлэн, лизинг, карго); callback 3 удаа давтагдахад 1 Payment, 1 exception; сэргээх үед үлдэгдэл хүрэлцэхгүй; purge мөнгөтэй захиалгыг алгасна.

ТАЙЛАН: төлөв бүрийн өмнө/дараа хүснэгт, migration SQL, PR холбоос.
```

---

## Промпт 6: Бодлогын хуудас, SEO, алдааны хуудас, хяналт

```text
CLAUDE.md-ийн дүрмийг дагана. Branch: feat/policies-seo-ci (хэт том болвол А+В, Б+Д, Г гэж 3 PR болго)

А. БОДЛОГЫН ХУУДАС: /privacy, /terms, /returns
- Энгийн монгол хэлээр. Компанийн нэр, регистр, хаягийг НЭГ config файлд [КОМПАНИЙН НЭР] гэж орхи. Хоосон үед production build унадаг байг.
- /returns: Урьдчилсан захиалгыг хэрэглэгч цуцлах боломжгүй. Авсан барааг зөвхөн эвдэрхий эсвэл буруу ирсэн үед буцаана/солино. Бид захиалгыг биелүүлж чадахгүй бол мөнгийг буцаана. Хэрхэн мэдэгдэх, буцаалт 10/20/30-нд хийгддэг (кодоос шалга).
- /terms: захиалга, QPay, лизингийн нөхцөл (дүн, хувийг settings-ээс), агуулахын хураамж, хүргэлт, 12 цагт төлөгдөөгүй захиалга цуцлагдах.
- /privacy: юу цуглуулдаг (утас, нэр, хаяг, буцаалтын данс, захиалга, IP), яагаад, хэнд дамждаг (кодоос бодитоор гарга: Vercel, Supabase, Cloudflare R2, QPay, CallPro, verify.mn), хэр удаан хадгалдаг, устгуулах хүсэлт хэрхэн гаргах. Cookie-ийн хүснэгт: itgel_c, itgel_a, itgel_admin_session. Сурталчилгааны cookie байхгүй.
- Хуудас бүрийн дээр "НООРОГ: хуульч шалгаагүй" гэсэн тэмдэглэгээ config-оор асаалттай.
- Бүх дэлгүүрийн хуудсанд footer: гурван холбоос, утас, хаяг.
- Checkout: "Үйлчилгээний нөхцөл, буцаалтын журмыг зөвшөөрч байна" checkbox. Урьдчилсан бараа байвал "Энэ захиалгыг цуцлах боломжгүй" гэж төлөхөөс өмнө тод бич. Захиалгад termsVersion, termsAcceptedAt хадгал (additive migration), сервер дээр шалга.
- Cookie зөвшөөрлийн цонх ХЭРЭГГҮЙ (зөвхөн нэвтрэлтийн cookie). Facebook Pixel, Google Analytics нэмэхгүй.

Б. SEO
- /p/[id]: generateMetadata (нэр, үнэ, зураг, canonical, Open Graph), Product JSON-LD, эхний өгөгдлийг сервер дээр. Байхгүй бараа notFound(). Нууцлагдсан бараа ил гаргахгүй.
- metadataBase, хуудас бүрийн title, sitemap.ts (нийтийн бараа), robots.ts-д sitemap-ын хаягийг нэм (файл нь Промпт 2-т үүссэн). admin host бүхэлдээ noindex.

В. АЛДААНЫ ХУУДАС: монгол not-found.tsx, error.tsx, global-error.tsx, "Дахин оролдох", "Нүүр" товчтой. Дотоод алдааны текст харуулахгүй. API унасан үед дэлгүүр ойлгомжтой мессеж харуулна.

Г. ХЯНАЛТ
- .github/workflows/ci.yml: PR бүрд backend typecheck + test:isolated (Postgres service), frontend typegen/typecheck/lint/test/build. Secret ашиглахгүй.
- .github/dependabot.yml: долоо хоног тутам.
- GET /api/health: DB-г богино timeout-той шалгана, дэлгэрэнгүй алдаа гаргахгүй. Гадны uptime хяналтыг хаашаа чиглүүлэхийг тайланд бич.
- logo.webp 151KB, logo.png-ээс том. Жижигрүүл.

Д. VERCEL ХҮСЭЛТ БАГАСГАХ (сайт хүсэлтийн хязгаар хэтэрч унтарсан, сард 1 сая)
- ProductCard нэг бараа руу 3 Link-тэй, тус бүр prefetch хийдэг. prefetch={false} болгож, hover/touch үед л prefetch хий. Толгой, админ цэсийн Link-ийг ч үнэл.
- Нүүр хуудас нэг ачаалахад хэдэн хүсэлт гардгийг өмнө/дараа нь хэмжиж тайланд бич.

ШАЛГАЛТ: бүх шалгалт + 375px утас болон desktop дэлгэцийн зураг (нүүр, бараа, checkout, гурван бодлого, 404).
ТАЙЛАН: миний бөглөх ёстой хоосон зайн жагсаалт, хуульчаар шалгуулах өгүүлбэрүүд, PR холбоос.
```
