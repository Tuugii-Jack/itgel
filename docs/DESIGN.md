# Итгэл — шинэ дизайны дүрэм

> Загварын `zurag/`, `eh/` хавтсыг repo-д оруулаагүй. Код нь: `frontend/components/ui`, `lib/press.ts`, `lib/waitingText.ts`.

`zurag/` — хуудас бүрийн зураг. `eh/` — тэдгээрийн HTML эх: хэмжээ, зай, өнгийг эндээс яг авна.
Кодыг нь хуулж ашиглахгүй, `{{ }}`, `sc-for`, `sc-if` нь загварын тэмдэглэгээ.
Нэр, утас, захиалга, огноо, тоо, барааны зураг бүгд жишээ. Бодит өгөгдөл API-аас ирнэ.

## Өнгө — одоогийн токен хэвээр
`frontend/app/globals.css`-ийн токенуудыг өөрчлөхгүй, шинэ өнгө нэмэхгүй.
- Үндсэн товч: `primary` дэвсгэр, **`secondary` (#2a2a65) бичвэр**. Цагаан бичвэр 2.2:1 тул уншигдахгүй, болино.
- Админы «Захиалга оруулах» товч: `secondary` дэвсгэр, цагаан бичвэр.
- Хоёрдогч товч: цагаан дэвсгэр, `#d6d3d1` хүрээ. Оролтын талбарын хүрээ: `#a8a29e`.
- Тайлбар бичвэр: `ink-2`. `muted` (#a8a29e)-г бичвэрт хэрэглэхгүй.
- Цэсэнд сонгогдсон: `secondary-soft` дэвсгэр, `secondary` бичвэр. Сонголт: `primary-soft` дэвсгэр, 2px `secondary` хүрээ.
- График: зарсан `primary-dark`, буцаалт `warn`.

## Бичвэр
- Фонт: Onest (`next/font/google`, variable). Inter-ийг орлоно.
- `subsets`: `latin`, `cyrillic`, `cyrillic-ext`. **ө, ү нь `cyrillic-ext`-д байдаг** тул орхиж болохгүй.
- **Onest-д ₮ тэмдэг байхгүй.** Нөөц фонт (`system-ui`, `Roboto`, `sans-serif`)-ийг заавал үлдээж, ₮ iPhone, Android, Windows дээр зөв гарахыг шалгана.
- Хамгийн бага: үндсэн 16px, туслах 14–15px. Одоогийн 11–13px бичвэр үлдээхгүй (доод цэсний нэр 12–13px байж болно). Дүн `tabular-nums`.
- Бичвэр богино, энгийн монгол. Загварт байгаа үгийг хэрэглэнэ.

## Хэмжээ
- Товч, холбоос, талбар: 44px-ээс багагүй. Гол товч утсан дээр 54–58px.
- Дугуйралт: товч, талбар 10–14px, хэсэг 14px, шүүлтүүр бүтэн дугуй.
- Сүүдэр, градиент хэрэглэхгүй.

## Давтагдах хэсгүүд (нэг газар бичнэ)
- **Налуу хэлбэр** (`clip-path`): явцын зурвас, төлвийн шошго, хугацааны шошго. Логоноос гаралтай.
- **Явцын зурвас**: өнгөрсөн `primary`, одоо `secondary`, ирээдүй `line`. Шатны нэр бичвэрээр заавал гарна.
- **Төлвийн шошго**: одоогийн `Badge`-ийн өнгө хэвээр, хэлбэр нь налуу.
- **Жагсаалт**: компьютерт хүснэгт, утсанд карт. Хажуу тийш гүйлгэдэг хүснэгт утсанд үлдээхгүй.
- **Шүүлтүүр**: компьютерт таб, утсанд гүйдэг товчнууд, тоо нь хажууд. Сонголт одоогийнх шиг URL-д хадгалагдана.
- **Баталгаажуулах асуулт**: мөнгө, устгах, SMS үйлдэлд хуудсан дээрээ асууна.
- **Утасны доод цэс**: дэлгүүр 4, админ 5, лизинг 5 товч. Тоо нь дугуй тэмдэг: яаралтай нь `danger`, бусад нь `secondary`, 99-өөс их бол «99+».

## Дарсны дараах хариу — бүх дэлгэцэд нэг дүрэм
Загвар: `Feel`, `FeelDesk` (`eh/Feel.html`-ийг хөтчөөр нээж товчийг нь дарж болно).
- **0.1 секунд дотор** дарсан нь харагдана: дэвсгэр `primary-muted`, бага зэрэг агшина. Утсанд `:active` ажиллаж байгааг шалгана.
- **Хүлээх:** товч дээр эргэлдэгч + «Хадгалж байна…». Товчны өргөн, өндөр өөрчлөгдөхгүй. Дахин дарж болохгүй. Аль үйлдэл явж байгааг бичвэр нь хэлнэ, ганц «Түр хүлээнэ үү» хэрэглэхгүй.
- **Дууссан:** товч эсвэл мөр 1 секунд «Хадгаллаа» гэж хэлээд хэвийн болно. Дэлгэц өөр хуудас руу шилжих бол энэ алхам хэрэггүй.
- **Алдаа:** юу болсон, одоо яах, «Дахин оролдох». Бичсэн зүйл арилахгүй.
- **Хуудас солих:** дарсан холбоос, карт тэр дороо тэмдэглэгдэнэ (`useLinkStatus`). Хуудас бүр өөрийн хэлбэртэй `loading.tsx`-тэй. Ачааллын хэлбэрийн хэмжээ бодит агуулгатай тэнцүү: хуудас үсрэхгүй.
- **Дахин ачаалах, шүүх, хуудаслах:** хуучин жагсаалт бүдгэрч үлдэнэ, дээд талд нарийн зурвас гүйнэ. Хоосорч анивчихгүй. Ачааллын хэлбэр зөвхөн анх удаа.
- 0.2 секундээс богино хүлээлтэд эргэлдэгч гаргахгүй. Гарсан бол 0.4 секундээс өмнө алга болгохгүй.
- **Мэдэгдэл** доорх товчийг халхлахгүй: амжилтынх нь товчгүй зайд дээшилнэ, зай олдохгүй бол товшилт доорх товчиндоо очно. Үйлдэлтэй, алдааны мэдэгдэл дарагдана (`lib/toast.tsx`).
- 5 секунд өнгөрвөл «Удаж байна. Хүлээгээрэй…», хугацаа дуусвал алдааны төлөв.
- **Шууд өөрчлөх (сервер хүлээхгүй):** сагсны тоо, шүүлтүүр, таб, нээх хаах. **Сервер баталсны дараа л «Боллоо» гэнэ:** мөнгө, захиалга, SMS, бараа олгох, устгах, эрх.
- Цонх, цэс, доод хуудас 0.15–0.2 секундэд нээгдэнэ. Зөвхөн `transform`, `opacity`. `prefers-reduced-motion` үед хөдөлгөөнгүй.
- Хуудас солигдоход гүйлгэсэн байрлал, бөглөсөн маягт буцахад хэвээр.

## Нэвтрэх
- Хэрэглэгч: `Login` → `LoginSend` → нэвтэрсэн. Бусад төлөв `LoginEnd` дотор. Утас солих нь мөн `LoginSend`-ийн хэсгийг ашиглана.
- **150₮ утаснаас гарахыг мессеж илгээхээс ӨМНӨ харуулна.** verify.mn-ийн нөхцөл шаарддаг.
- «Өөр хүн гуйсан бол бүү илгээ» анхааруулгыг хасахгүй, нуухгүй.
- Утсанд «Мессеж нээх» (`smsUri`), компьютерт QR (`SMSTO:144773:<бичвэр>`). Ялгах нь `(hover: hover) and (pointer: fine)`. Хуулах товч хоёуланд нь: Facebook доторх хөтөч `sms:` холбоосыг нээхгүй байж болно.
- Ажилтан: `MSignIn`, `ASignIn`, код нь SMS-ээр.

## Хуудас → зам
| Загвар (утас / компьютер) | Зам |
|---|---|
| Main / HomeDesk | `/` |
| List / ListDesk | `/order` |
| Product / ProductDesk | `/p/[id]` |
| Cart / CartDesk | `/cart` (төлбөрийн хэлбэр сонгох хэсэг `/checkout`-оос энд орно) |
| Login, LoginSend, LoginEnd / …Desk | `features/auth` `SignIn` гардаг бүх газар, `/workspace/login`, `/profile`-ийн утас солих |
| Feel / FeelDesk | хуудас биш: товч, ачаалал, мэдэгдлийн дүрэм |
| Pay / PayDesk, Paid / PaidDesk | `/success/[code]` төлөөгүй, төлсөн төлөв |
| Track / TrackDesk, Choose / ChooseDesk, Lease / LeaseDesk | `/t/[code]` явц, авах аргаа сонгох, лизинг |
| Find / FindDesk | `/t` |
| Profile / ProfileDesk | `/profile` |
| Empty / EmptyDesk | хоосон сагс, 404, алдаа, ачаалал (`not-found`, `error`, `loading`) |
| MSignIn / ASignIn | `/workspace/login` (шинэ), хэсэг сонгох `/workspace` |
| MToday / AToday | `/workspace/shop/today` |
| MPay / APay | `/workspace/shop/payment-alerts` |
| MOrders / AOrders, MOrder / AOrder | `/workspace/shop`, захиалгын дэлгэрэнгүй |
| MNew / ANew | `/workspace/shop/orders/new` |
| MByProd / AByProd | `/workspace/shop/orders/by-product` |
| MHandList + MHand / AHand | `/workspace/shop/handover` |
| MDeliver / ADeliver | `/workspace/shop/deliveries` |
| MReturn / AReturn | `/workspace/shop/returns` |
| MBatches / ABatches, MBatch / ABatch | `/workspace/shop/batches`, багцын дэлгэрэнгүй |
| MProducts / AProducts, MProductEdit / AProductEdit | `/workspace/shop/products` |
| MRelease / ARelease | гаргалт үүсгэх, засах |
| MPre / APre, MReady / AReady | `/workspace/shop/preorders`, `/workspace/shop/ready` |
| MCat / ACat | `/workspace/shop/categories` |
| MCust / ACust, MCustOne / ACustOne | `/workspace/shop/customers` |
| MReport / AReport | `/workspace/shop/reports` |
| MSettle / ASettle | `/workspace/shop/leasing-settlements` |
| MArchive / AArchive | `/workspace/shop/archive` |
| MStore / AStore, MAds / AAds | `/workspace/shop/storefront`, `/workspace/shop/ads` |
| MSettings / ASettings, MAccount / AAccount | `/workspace/shop/settings`, `/workspace/shop/account` |
| MMenu | админы утасны «Цэс»: `/workspace/shop/menu` |
| NToday / LToday | `/workspace/leasing/today` |
| NOrders / ALeasing, NOrder / LOrder | `/workspace/leasing`, захиалгын дэлгэрэнгүй |
| NCust / LCust, NSms / LSms | `/workspace/leasing/customers`, `/workspace/leasing/sms` |
| NReady / LReady, NReadyEdit / LReadyEdit | `/workspace/leasing/ready` |
| NSales / LSales, NItgel / LItgel | `/workspace/leasing/sales`, `/workspace/leasing/itgel` |
| NSettings / LSettings, NAccount / LAccount | `/workspace/leasing/settings`, `/workspace/leasing/account` |
| NMenu | лизингийн утасны «Цэс» |

## Өөрчлөхгүй зүйл
- Мөнгө, эрх, төлөв, SMS, QPay-ийн одоогийн дүрэм. Загварт байхгүй үйлдэл код дээр байвал **устгахгүй**, тохирох газар нь үлдээж тайланд бичнэ.
- Загварт байгаа ч сервер дэмждэггүй зүйл байвал зохиож гүйцээхгүй, тайланд бичнэ.
- Vercel-ийн үнэгүй хязгаар: хуудас бүрийн хүсэлтийн тоог ихэсгэхгүй. Одоо нүүр анх удаа 26, дараагийн хуудас 9–14 (`_vercel`, RSC, зураг орсон).
- Дансаар орсон мөнгийг зөвхөн ADMIN, хоёр алхмаар бүртгэнэ. STAFF-д данс, тайлан, шалгах төлбөр харагдахгүй.
- Дэлгүүрийн нэр, утас, хаяг, цаг, хадгалах хоног, цуцлах цагийг тохиргооноос авна, кодод бичихгүй.
- Нүүрний дээд хэсэг: админы зар байвал зар, байхгүй бол загварын бичвэр. Барааны зураг бодит зураг.
