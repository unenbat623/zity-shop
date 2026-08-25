# Zity Delguur — Production бэлэн байдлын аудит

> Огноо: 2026-08-18 · Салбар: `zity-chef-admin-dashboard`
> Хамрах хүрээ: ажиллагаа (functional), нэвтрэлт/бүртгэл, өгөгдлийн бүрэн бүтэн байдал,
> аюулгүй байдал, харагдац (UI), responsive, хүртээмж (a11y), PWA/SEO, deploy.

## Аудитын өмнөх байдал

| Шалгуур | Төлөв |
| --- | --- |
| `npm run typecheck` | ✅ алдаагүй |
| `npm run test` | ✅ 33/33 |
| `npm run build` | ✅ 1.7s, gzip ~115 kB (үндсэн chunk) |
| Route бүрээр код хуваалт | ✅ |
| Theme token (light/dark) | ✅ |
| `.env` git-д орсон эсэх | ✅ ороогүй |

Бүтэц, код чанар сайн. Гэхдээ **production-д гаргахад саад болох 10 асуудал** байна —
голдуу "демо симуляц"-ыг бодит горимоос салгаагүйтэй холбоотой.

---

## 🔴 P0 — Production-д гаргахаас өмнө ЗААВАЛ

### 1. Төлбөр нь симуляц мөртлөө захиалгыг "төлөгдсөн" гэж бүртгэдэг
`PaymentModal` нь 1.2 секунд хүлээгээд амжилттай гэж хариулна
([PaymentModal.tsx:63-71](../src/components/PaymentModal.tsx#L63-L71)). Дараа нь
`createOrder` нь `paymentStatus: 'paid'` тавьдаг
([useOrderStore.ts:113](../src/store/useOrderStore.ts#L113)).

**Үр дагавар:** production дээр хэрэглэгч мөнгө төлөлгүйгээр "төлсөн" захиалга үүсгэнэ.

**Засвар:** `VITE_DEMO_MODE` тугаар хаана. Production дээр демо унтарсан үед онлайн
төлбөрийн сонголтууд идэвхгүй болж, "төлбөрийн систем холбогдоогүй" гэж илэн далангүй
харуулна. Бэлнээр (COD) ажиллана. **Бодит QPay/SocialPay интеграц backend талд шаардлагатай.**

### 2. Захиалгын явц зохиомлоор урагшилдаг
`PROGRESS_TIMELINE` нь 30 сек → бэлтгэл, 2 мин → хүргэлт, 7 мин → хүргэгдсэн
([useOrderStore.ts:26-30](../src/store/useOrderStore.ts#L26-L30)). Хүргэгдсэн үед
COD захиалга автоматаар "төлөгдсөн" болно.

**Үр дагавар:** бодит хүргэлт хийгдээгүй байхад захиалга хаагдаж, орлого худал бүртгэгдэнэ.

**Засвар:** мөн `VITE_DEMO_MODE`-д хамааруулна. Production дээр төлвийг зөвхөн
Chef DB-ээс (`syncFromChef`) авна.

### 3. Odoo синк амжилтгүй байхад "амжилттай" гэж харуулдаг
`pushOrderToOdoo` нь bridge олдоогүй үед `SIM-SO-...` гэсэн хуурамч reference үүсгээд
`success: true` буцаана ([odooService.ts:172-184](../src/services/odooService.ts#L172-L184)).

**Үр дагавар:** ERP дээр захиалга байхгүй мөртлөө UI дээр ногоон "Амжилттай" харагдана.
"Дахин илгээх" товч ч үргэлж амжилттай гэж хариулна.

**Засвар:** демо унтарсан үед `success: false` + `simulated: true` тэмдэглэж, UI дээр
"ERP холбогдоогүй" гэж тодоор харуулна.

### 4. Нууц үг сэргээх урсгал дуусдаггүй
`sendPasswordReset` имэйл илгээнэ, хэрэглэгч холбоос дээр дарж `/login` руу буцна.
Supabase нь recovery session үүсгэнэ — гэхдээ **шинэ нууц үг оруулах форм байхгүй**.
Хэрэглэгч зүгээр нэвтэрчихээд нууц үгээ солихгүй.

**Засвар:** `onAuthStateChange`-ийн `PASSWORD_RECOVERY` эвентийг барьж, `/login` дээр
"Шинэ нууц үг тавих" форм харуулна.

### 5. Session-ы өөрчлөлтийг сонсдоггүй
`SupabaseAuthService.onAuthStateChange` бичигдсэн хэрнээ **хаана ч дуудагдаагүй**
([supabaseAuthService.ts:372](../src/services/supabaseAuthService.ts#L372)).

**Үр дагавар:**
- Refresh token хүчингүй болоход апп хэрэглэгчийг нэвтэрсэн гэж харуулсаар байна → бүх
  API дуудлага 401 өгч, дэлгэц хоосон болно (шалтгаан нь ойлгомжгүй).
- Өөр таб дээр эсвэл Zity Chef дээр гарахад энэ апп мэдэхгүй.

**Засвар:** store-д listener бүртгэж, session алдагдахад автоматаар зочин төлөвт
шилжүүлж мэдэгдэнэ.

### 6. Сагс хуучин үнэ, хуучин нөөцөөр тооцоолдог
`CartItem` нь `Product`-ийн бүтэн хуулбарыг localStorage-д хадгална
([useCartStore.ts:311-319](../src/store/useCartStore.ts#L311-L319)). Каталог дээр үнэ
өөрчлөгдсөн ч сагсанд хуучин үнэ үлдэнэ; `getCheckoutIssue` нь мөн хадгалсан `stock`-той
харьцуулна.

**Үр дагавар:** 3 хоногийн өмнөх үнээр захиалга үүсэх, нөөцгүй бараа захиалагдах.

**Засвар:** каталог ачаалагдах бүрт сагсыг дахин тааруулна (`reconcileWithCatalog`) —
үнэ өөрчлөгдсөн бол хэрэглэгчид мэдэгдэнэ, каталогоос хасагдсан бараа тэмдэглэгдэнэ.

### 7. Захиалгын дугаар 28 минут тутам давхцаж болно
`createOrderId` нь `Date.now().toString(36).slice(-4)` ашиглана
([useOrderStore.ts:71-78](../src/store/useOrderStore.ts#L71-L78)). 4 тэмдэгт base36 =
36⁴ ≈ 1.68 сая мс ≈ **28 минут тутам ижил утга давтагдана**.

**Засвар:** цагийн тамга + санамсаргүй суффикс.

### 8. Admin эрх нь "нээлттэй" талдаа унадаг (fail-open)
`isAdminEmail` нь `VITE_ADMIN_EMAILS` тохируулаагүй үед **`true`** буцаана
([env.ts:117](../src/lib/env.ts#L117)) — өөрөөр хэлбэл нэвтэрсэн дурын хүн
`/odoo-admin` руу орно.

**Засвар:** production дээр fail-closed. Зөвхөн dev дээр л нээлттэй үлдээнэ.

> ⚠️ Тэмдэглэл: `VITE_ADMIN_EMAILS` нь bundle-д ил орно. Энэ нь зөвхөн **UI-г нуух**
> хамгаалалт. Бодит хамгаалалт нь Chef backend-ийн `CHEF_ADMIN_EMAILS` + Supabase RLS
> дээр байх ёстой — тэр нь одоо байгаа тул өгөгдөл алдагдахгүй, гэхдээ UI-г нуух ёстой.

### 9. Хуваалцсан төхөөрөмж дээр өмнөх хэрэглэгчийн захиалга үлддэг
`zity-orders` нь localStorage-д **бүх** хэрэглэгчийн захиалгыг хаяг, утас, барааны
жагсаалттай нь хадгална. Дэлгэц дээр `userId`-аар шүүдэг ч өгөгдөл нь төхөөрөмж дээр
үлдэнэ, admin dashboard нь бүгдийг нь шүүлтгүй харуулна
([OdooAdminScreen.tsx:556-582](../src/screens/OdooAdminScreen.tsx#L556-L582)).

**Засвар:** гарахад тухайн хэрэглэгчийн захиалгыг цэвэрлэнэ; түүхийг 50-аар хязгаарлана
(localStorage quota); admin дэлгэц зөвхөн одоогийн хэрэглэгчийн локал захиалгыг
"локал" гэж тэмдэглэж харуулна.

### 10. Алдааны хамгаалалт (Error Boundary) байхгүй
Аль нэг дэлгэц render хийхэд алдаа гарвал **бүх апп цагаан дэлгэц** болно.

**Засвар:** `ErrorBoundary` нэмж, "Дахин ачаалах" товчтой ойлгомжтой дэлгэц харуулна.

---

## 🟡 P1 — Чанар, найдвартай байдал

| # | Асуудал | Байршил |
| --- | --- | --- |
| 11 | Купон код frontend дээр hardcode хэвээр харагдах ч checkout хийхийн өмнө `/store/checkout/validate` дээр үнэ/купон/нөөц дахин баталгаажна. Production дээр `VITE_REQUIRE_SERVER_CHECKOUT_VALIDATION=true` байх ёстой | [zityChefService.ts](../src/services/zityChefService.ts) |
| 12 | Zity Points backend contract-д холбогдсон (`/loyalty/points`). Endpoint байхгүй үед local cached balance л харагдана | [useAuthStore.ts](../src/store/useAuthStore.ts), [zityChefService.ts](../src/services/zityChefService.ts) |
| 13 | 401 хариу ирэхэд автомат гарах/дахин нэвтрэх урсгал байхгүй | [apiClient.ts](../src/services/apiClient.ts) |
| 14 | `chefRequest`-ийн тайлбар "Default: тийм" гэсэн ч код нь `requireAuth = false` | [apiClient.ts:72-87](../src/services/apiClient.ts#L72-L87) |
| 15 | `getVisibleOrders` бичигдсэн ч ашиглагдаагүй; ижил шүүлтүүр 4 газар давхардсан | 4 дэлгэц |
| 16 | Sidebar дэх сагсны дүн `getState()`-ээр уншигддаг тул реактив биш (купон нэмэхэд шинэчлэгдэхгүй) | [Sidebar.tsx:151](../src/components/Sidebar.tsx#L151) |
| 17 | PWA runtime cache `/api/` regex нь өөр origin дээрх Chef API-г ч барьдаг | [vite.config.ts:44](../vite.config.ts#L44) |
| 18 | Checkout дээр очиж авах хаягийн утас хоосон байж болно → холбоо барих боломжгүй захиалга | [CheckoutScreen.tsx:68-80](../src/screens/CheckoutScreen.tsx#L68-L80) |
| 19 | Алдаа мэдээлэх endpoint залгагдаагүй. Frontend hook (`VITE_ERROR_REPORT_URL`) бэлэн, харин Sentry/Vercel/Chef ingest service тохируулах үлдсэн | [ErrorBoundary.tsx](../src/components/ErrorBoundary.tsx), [errorReporting.ts](../src/services/errorReporting.ts) |

---

## 📱 Responsive — илэрсэн алдаанууд

| # | Асуудал | Дэлгэцийн хэмжээ |
| --- | --- | --- |
| R1 | **Доод цэс нарийн дэлгэц дээр багтахгүй.** 5 таб × `w-16` (64px) = 320px, гэтэл `px-2` хасагдсаны дараа боломжтой зай ердөө 304px — iPhone SE (320px) дээр хальж гарна | ≤ 360px |
| R2 | **Сагс/Checkout дээр хоосон зай.** Наалдмал доод самбар `md:hidden` боловч `AppShell`-ийн `pb-44` padding хэвээр үлддэг тул 768–1023px дээр ~11rem хоосон зай гарна | md (768–1023px) |
| R3 | Хөргөгчийн hero дээрх "Буцах" товч нарийн дэлгэцэнд гарчигтай шахцалдана | < 400px |
| R4 | Admin KPI grid `grid-cols-2` — 5 элемент 2 баганад орохоор сүүлийн мөр тэнцвэргүй | < 1024px |

Зөв ажиллаж байгаа зүйлс: барааны grid (2→3→4→5 багана), admin хүснэгтийн
`overflow-x-auto`, sidebar↔drawer шилжилт, safe-area (iOS home indicator), урт нэрийн
`truncate`/`line-clamp`.

---

## ♿ Хүртээмж (a11y)

| # | Асуудал |
| --- | --- |
| A1 | `ProductCard` нь `role="button"` бүхий `div` дотор өөр товчнууд агуулна — интерактив элемент дотор интерактив элемент (screen reader, keyboard-д буруу) |
| A2 | `BottomSheet` болон sidebar drawer дээр focus trap, focus сэргээлт байхгүй (`Modal` дээр байгаа) |
| A3 | Төлбөр/хаягийн сонголтууд `aria-pressed` ашигладаг — үнэндээ radio group учир `role="radio"` байх ёстой |
| A4 | Алдааны toast `aria-live="polite"` — яаралтай мэдээлэлд `assertive` байх ёстой |
| A5 | "Агуулга руу шилжих" (skip link) байхгүй |
| A6 | `text-[9px]`, `text-[10px]` олон газар — 12px-ээс бага текст WCAG-д тохирохгүй |

---

## 🔍 SEO / PWA / Deploy

| # | Асуудал |
| --- | --- |
| S1 | `og:image`, `twitter:image` нь харьцангуй зам (`/og-image.png`) — Facebook/Twitter уншихгүй. **Заавал абсолют URL** |
| S2 | `og:url`, `<link rel="canonical">` байхгүй |
| S3 | `robots.txt`, `sitemap.xml` байхгүй |
| S4 | `vercel.json` дээр security header байхгүй (`X-Frame-Options`, `X-Content-Type-Options`, `Referrer-Policy`, `Permissions-Policy`, HSTS) |
| S5 | Статик asset-д урт `Cache-Control` тохируулаагүй |

---

## ✅ Хийгдсэн засварууд

Доорх бүх зүйл энэ commit-д хийгдсэн:

- [x] 1 · Демо төлбөрийг `VITE_DEMO_MODE` тугаар салгав
- [x] 2 · Захиалгын зохиомол явцыг демо горимд хязгаарлав
- [x] 3 · Odoo симуляцыг "амжилттай" гэж харуулахаа больж, тусад нь тэмдэглэв
- [x] 4 · Нууц үг сэргээх урсгалыг гүйцээв (шинэ нууц үг тавих форм)
- [x] 5 · `onAuthStateChange` listener бүртгэв (session алдагдахад зочин төлөвт шилжинэ)
- [x] 6 · Сагсыг каталогтой тааруулах (үнэ/нөөц шинэчлэх) логик нэмэв
- [x] 7 · Захиалгын дугаарын давхцлыг зассан
- [x] 8 · Admin эрхийг production дээр fail-closed болгов
- [x] 9 · Захиалгын түүхийг хэрэглэгчээр цэвэрлэж, 50-аар хязгаарлав
- [x] 10 · `ErrorBoundary` нэмэв
- [x] 11 · Checkout total/coupon/stock сервер баталгаажуулалтын hook нэмэв
- [x] 12 · Zity Points backend balance/award contract-д холбов
- [x] 13 · 401 үед автоматаар зочин төлөвт шилжиж мэдэгдэнэ
- [x] 14 · `requireAuth`-ийн тайлбар/кодын зөрүүг зассан
- [x] 15 · `getVisibleOrders`-ыг бүх дэлгэцэд ашиглав
- [x] 16 · Sidebar-ын сагсны дүнг реактив болгов
- [x] 17 · PWA cache-ийн хамрах хүрээг Chef API-д зөв тааруулав
- [x] 18 · Очиж авах захиалгад утас заавал шаардана
- [x] 19 · Frontend crash reporting hook (`VITE_ERROR_REPORT_URL`) нэмэв
- [x] Захиалга цуцлах Chef API contract (`POST /orders/:id/cancel`) холбов
- [x] Production order tracking Chef DB-ээс тогтмол sync хийдэг болов
- [x] Odoo product sync-ийг catalog price/stock merge хийдэг болгож, product mapper
      тестээр бэхлэв
- [x] Odoo order create дээр idempotency key явуулж, duplicate retry-г өмнөх ref-ээр
      хаах contract нэмэв
- [x] Admin dashboard дээр амжилтгүй sync-үүдийг бөөнөөр retry хийх товч нэмэв
- [x] Odoo order status sync (`/odoo/orders/status`) contract, invoice үүсгэх
      (`/odoo/invoices`) contract, persistent logs (`/odoo/logs`), reconciliation
      (`/odoo/reconcile`) action-ууд нэмэв
- [x] Admin dashboard дээр Odoo-only retry, invoice batch, backend logs, reconciliation,
      low-stock filter, Odoo sale.order deep link нэмэв
- [x] R1–R4 · Responsive алдаанууд
- [x] A1–A6 · Хүртээмжийн засварууд
- [x] S1–S5 · SEO, security header, robots.txt
- [x] Үйлчилгээний нөхцөл (`/terms`) ба Нууцлалын бодлого (`/privacy`) хуудас нэмэв —
      бүртгүүлэх дэлгэц болон sidebar-аас холбогдоно, sitemap-д орсон

---

## 🧪 Баталгаажуулалт

```
npm run typecheck   ✅ алдаагүй
npm run test        ✅ 44/44 (шинээр 11 тест: сагс↔каталог тааруулалт, захиалгын
                       дугаарын давхцал, түүхийн хязгаар)
npm run build       ✅ 1.5s
```

---

## ⏭ Дараагийн алхам (энэ repo-гоос гадуур)

Эдгээр нь **backend/гуравдагч талын** ажил тул frontend дээр засах боломжгүй:

1. **Бодит төлбөрийн интеграц** — QPay / SocialPay merchant бүртгэл, backend дээр
   invoice үүсгэх + webhook-оор баталгаажуулах. Үүнгүйгээр онлайн төлбөр ажиллахгүй.
2. **Chef backend endpoint-уудыг хэрэгжүүлэх** — Delguur frontend дараах contract-уудыг
   аль хэдийн дууддаг болсон: `POST /api/store/checkout/validate`,
   `POST /api/orders/:id/cancel`, `GET/POST /api/loyalty/points`.
3. **Chef operator panel** — Delguur production дээр Chef DB-ээс тогтмол sync хийж
   төлвийг дагадаг болсон. Харин `packing`/`shipping` төлөв өөрчлөх operator UI/API
   Chef талд хэрэгтэй.
4. **Алдаа хянах endpoint** — frontend дээр `VITE_ERROR_REPORT_URL` hook бэлэн болсон.
   Одоо Sentry tunnel, Vercel function, эсвэл Chef backend ingest endpoint залгаж,
   uptime monitoring нэмнэ.
5. **Хууль эрх зүйн баримтыг бөглөх** — `/terms`, `/privacy` хуудсууд нэмэгдсэн.
   Гэхдээ [`src/constants/legal.ts`](../src/constants/legal.ts) доторх компанийн нэр,
   **улсын бүртгэлийн дугаар, хаяг, утас** нь одоогоор орлуулга (`—`) байна.
   Deploy хийхээс өмнө бодит мэдээллээр солино. Мөн буцаалт, хариуцлагын хязгаарын
   заалтуудыг **хуульчаар хянуулах** шаардлагатай — эдгээр нь загвар текст.
