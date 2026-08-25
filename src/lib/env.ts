/**
 * Frontend орчны хувьсагчийн нэг цэгийн хандалт.
 *
 * ЧУХАЛ: `VITE_*` хувьсагч browser bundle-д ил орно. Тиймээс энд зөвхөн
 * public утга байна — service role key, DB password, OAuth client secret,
 * SMTP password зэргийг ХЭЗЭЭ Ч энд оруулахгүй (docs/chef-backend-env.md).
 */

/**
 * Every environment variable this app is allowed to see, read by literal name.
 *
 * `import.meta.env[key]` with a computed key cannot be analysed statically, so
 * Vite gave up and inlined the WHOLE env object — every `VITE_*` in `.env`
 * shipped to the browser whether the code read it or not. Anything a teammate
 * prefixes `VITE_` by mistake would be published with the next deploy.
 *
 * Listing the names here keeps the bundle to exactly these values: a variable
 * that is not in this map cannot reach the client, however it is named.
 */
const PUBLIC_ENV = {
  VITE_ADMIN_EMAILS: import.meta.env.VITE_ADMIN_EMAILS,
  VITE_APP_ENV: import.meta.env.VITE_APP_ENV,
  VITE_APP_NAME: import.meta.env.VITE_APP_NAME,
  VITE_AUTH_REDIRECT_URL: import.meta.env.VITE_AUTH_REDIRECT_URL,
  VITE_DEMO_MODE: import.meta.env.VITE_DEMO_MODE,
  VITE_ERROR_REPORT_URL: import.meta.env.VITE_ERROR_REPORT_URL,
  VITE_REQUIRE_SERVER_CHECKOUT_VALIDATION: import.meta.env.VITE_REQUIRE_SERVER_CHECKOUT_VALIDATION,
  VITE_SITE_URL: import.meta.env.VITE_SITE_URL,
  VITE_SUPABASE_ANON_KEY: import.meta.env.VITE_SUPABASE_ANON_KEY,
  VITE_SUPABASE_URL: import.meta.env.VITE_SUPABASE_URL,
  VITE_ZITY_CHEF_API_URL: import.meta.env.VITE_ZITY_CHEF_API_URL,
} as const;

type PublicEnvKey = keyof typeof PUBLIC_ENV;

function readString(key: PublicEnvKey, fallback = ''): string {
  const value = PUBLIC_ENV[key];
  return typeof value === 'string' && value.trim() !== '' ? value.trim() : fallback;
}

function readBoolean(key: PublicEnvKey, fallback: boolean): boolean {
  const value = readString(key).toLowerCase();
  if (value === 'true' || value === '1') return true;
  if (value === 'false' || value === '0') return false;
  return fallback;
}

export const IS_DEV = import.meta.env.DEV;

/**
 * `index.html`-д deploy үед бичсэн backend хаяг, байвал.
 *
 * Орлуулагдаагүй placeholder (`__…__`) болон хоосон утгыг үл тоомсорлоно, тэгэхгүй
 * бол орлуулалт хийгээгүй deploy бүх хүсэлтийг утгагүй хаяг руу илгээнэ.
 */
export function runtimeChefApiUrl(): string {
  if (typeof document === 'undefined') return '';
  const content =
    document.querySelector('meta[name="zity-chef-api"]')?.getAttribute('content')?.trim() ?? '';
  if (!content || content.startsWith('__')) return '';
  return content.replace(/\/+$/, '');
}

export const env = {
  appName: readString('VITE_APP_NAME', 'Zity Delguur'),
  appEnv: readString('VITE_APP_ENV', IS_DEV ? 'development' : 'production'),

  /** Апп-ын public хаяг — OG/canonical зэрэг абсолют URL шаарддаг газарт */
  siteUrl: readString('VITE_SITE_URL', 'https://zity-shop.vercel.app').replace(/\/+$/, ''),

  /**
   * Zity Chef backend-ийн public base URL.
   *
   * Эхлээд `index.html` доторх `zity-chef-api` meta шошгыг үзнэ. `VITE_*` утга
   * bundle дотор шатаагддаг тул backend нүүхэд апп-ыг дахин build хийхээс өөр
   * аргагүй болдог; статик index.html-ийг засахад JS хөндөх шаардлагагүй.
   */
  chefApiUrl:
    runtimeChefApiUrl() ||
    readString('VITE_ZITY_CHEF_API_URL', 'http://localhost:3002').replace(/\/+$/, ''),

  /**
   * Frontend алдааны report авах endpoint.
   *
   * Хоосон бол ErrorBoundary зөвхөн console-д бичнэ. Утга тавьсан бол render crash
   * бүрийг POST JSON хэлбэрээр илгээнэ (Sentry tunnel, Vercel function, Chef API гэх мэт).
   */
  errorReportUrl: readString('VITE_ERROR_REPORT_URL').replace(/\/+$/, ''),

  /**
   * Checkout хийхээс өмнө үнэ/купон/нөөцийг Chef backend дээр баталгаажуулах эсэх.
   *
   * Production default: true. Dev дээр endpoint бэлэн биш үед ажиллуулахын тулд false.
   */
  requireServerCheckoutValidation: readBoolean('VITE_REQUIRE_SERVER_CHECKOUT_VALIDATION', !IS_DEV),

  supabaseUrl: readString('VITE_SUPABASE_URL').replace(/\/+$/, ''),
  supabaseAnonKey: readString('VITE_SUPABASE_ANON_KEY'),

  /**
   * OAuth-ийн дараа буцаж ирэх суурь хаяг.
   *
   * Хоосон бол тухайн үеийн `window.location.origin` ашиглана. Гар утаснаас
   * LAN хаягаар (жишээ нь http://10.20.19.58:3005) тестлэх үед энд яг тэр
   * хаягийг бичээд Supabase дээр мөн адил бүртгэнэ.
   */
  authRedirectUrl: readString('VITE_AUTH_REDIRECT_URL').replace(/\/+$/, ''),

  /** Admin dashboard-д нэвтрэх эрхтэй имэйлүүд (таслалаар тусгаарлана) */
  adminEmails: readString('VITE_ADMIN_EMAILS')
    .split(',')
    .map((email) => email.trim().toLowerCase())
    .filter(Boolean),

  /**
   * Демо горим — бодит интеграцгүй үед урсгалыг дуурайлгах.
   *
   * ЭНЭ НЬ PRODUCTION-Д УНТРААЛТТАЙ БАЙХ ЁСТОЙ. Асаалттай үед:
   *   - онлайн төлбөр 1 секундын дараа "амжилттай" болно (бодит гүйлгээгүй)
   *   - захиалгын явц цагаар өөрөө урагшилна (бодит хүргэлтгүй)
   *   - Odoo bridge олдоогүй ч синк "амжилттай" мэт харагдана
   *
   * Тохируулаагүй бол dev дээр асаалттай, production дээр унтраалттай.
   */
  demoMode: readBoolean('VITE_DEMO_MODE', IS_DEV),
} as const;

/**
 * Демо симуляц идэвхтэй эсэх.
 *
 * Хуурамч төлбөр, хуурамч хүргэлтийн явц зэрэг нь ЗӨВХӨН энэ тугийн ард ажиллана —
 * production дээр санамсаргүйгээр хэрэглэгчийг "төлсөн" гэж бүртгэхээс сэргийлнэ.
 */
export function isDemoMode(): boolean {
  return env.demoMode;
}

/** Supabase Auth ашиглах боломжтой эсэх */
export function isSupabaseConfigured(): boolean {
  return Boolean(env.supabaseUrl && env.supabaseAnonKey);
}

/** Supabase тохиргоо дутуу үед хэрэглэгчид харуулах мессеж */
export function getSupabaseConfigError(): string | null {
  if (isSupabaseConfigured()) return null;
  if (!env.supabaseUrl && !env.supabaseAnonKey) {
    return 'Нэвтрэлт идэвхгүй байна: .env дээр VITE_SUPABASE_URL болон VITE_SUPABASE_ANON_KEY-г тохируулна уу.';
  }
  if (!env.supabaseUrl) return 'Нэвтрэлт идэвхгүй байна: VITE_SUPABASE_URL дутуу байна.';
  return 'Нэвтрэлт идэвхгүй байна: VITE_SUPABASE_ANON_KEY дутуу байна.';
}

/**
 * Zity Chef API-г дуудах base URL.
 *
 * Dev үед Vite proxy (`/api/zity-chef`) ашиглана — ингэснээр Chef backend дээр
 * CORS тохируулаагүй байсан ч ажиллана. Production дээр шууд public URL руу очно.
 */
export function getChefApiBase(): string {
  if (IS_DEV) return '/api/zity-chef';
  return `${env.chefApiUrl}/api`;
}

/**
 * OAuth callback-ийн бүтэн хаяг.
 *
 * Энэ ЯГ хаяг Supabase → Authentication → URL Configuration → Redirect URLs
 * жагсаалтад байх ёстой. Байхгүй бол Supabase нь Site URL руу (Zity Chef рүү)
 * буцаадаг тул хэрэглэгч буруу апп дээр очно.
 */
export function getAuthRedirectUrl(): string {
  const currentOrigin = typeof window !== 'undefined' ? window.location.origin : '';

  /**
   * `VITE_AUTH_REDIRECT_URL` нь одоогийн origin-оос ЗӨРВӨЛ түүнийг үл тоомсорлоно.
   *
   * Шалтгаан: локал `.env` дээрх `http://localhost:3005` утгыг Vercel рүү хуулж
   * тавихад нэвтрэлт хэрэглэгчийг localhost руу буцаах гэж оролдоод бүтэлгүйтдэг.
   * Одоогийн origin үргэлж зөв байдаг тул түүнийг илүүд үзнэ.
   */
  if (env.authRedirectUrl && currentOrigin && env.authRedirectUrl !== currentOrigin) {
    if (IS_DEV) {
      console.warn(
        `[Zity] VITE_AUTH_REDIRECT_URL (${env.authRedirectUrl}) нь одоогийн хаяг (${currentOrigin})-тай ` +
          'таарахгүй байна. Одоогийн хаягийг ашиглалаа.'
      );
    }
    return `${currentOrigin}/login`;
  }

  return `${env.authRedirectUrl || currentOrigin}/login`;
}

/** `VITE_ADMIN_EMAILS` тохируулагдсан эсэх */
export function isAdminRestrictionConfigured(): boolean {
  return env.adminEmails.length > 0;
}

/**
 * Имэйл admin эрхтэй эсэх.
 *
 * `VITE_ADMIN_EMAILS` тохируулаагүй үед:
 *   - dev дээр — нээлттэй (тохиргоо хийхээс өмнө ажиллуулах боломж), UI дээр анхааруулна
 *   - production дээр — ХААЛТТАЙ. Тохиргоо мартагдсан нь бүх хэрэглэгчид admin
 *     dashboard нээх шалтгаан болох ёсгүй.
 *
 * ⚠️ Энэ бол зөвхөн UI-г нуух давхарга. `VITE_*` хувьсагч bundle-д ил орох тул
 * бодит хамгаалалт нь Chef backend-ийн `CHEF_ADMIN_EMAILS` болон Supabase RLS дээр байна.
 */
export function isAdminEmail(email: string | undefined | null): boolean {
  if (!isAdminRestrictionConfigured()) return IS_DEV;
  if (!email) return false;
  return env.adminEmails.includes(email.trim().toLowerCase());
}
