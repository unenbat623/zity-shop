import { env, IS_DEV } from '../lib/env';

interface FrontendErrorReport {
  message: string;
  stack?: string;
  componentStack?: string;
  url: string;
  userAgent: string;
  appEnv: string;
  reportedAt: string;
}

/**
 * Frontend render алдааг optional endpoint руу илгээнэ.
 *
 * Endpoint тохируулаагүй үед network хийхгүй. Ингэснээр Sentry эсвэл backend
 * ingest бэлэн болоогүй орчинд аппын ажиллагаанд нөлөөлөхгүй.
 */
export function reportFrontendError(error: Error, componentStack?: string): void {
  if (!env.errorReportUrl) return;

  const payload: FrontendErrorReport = {
    message: error.message,
    stack: error.stack,
    componentStack,
    url: typeof window !== 'undefined' ? window.location.href : '',
    userAgent: typeof navigator !== 'undefined' ? navigator.userAgent : '',
    appEnv: env.appEnv,
    reportedAt: new Date().toISOString(),
  };

  try {
    const body = JSON.stringify(payload);

    if (typeof navigator !== 'undefined' && 'sendBeacon' in navigator) {
      const blob = new Blob([body], { type: 'application/json' });
      const queued = navigator.sendBeacon(env.errorReportUrl, blob);
      if (queued) return;
    }

    void fetch(env.errorReportUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body,
      keepalive: true,
    }).catch((reportError) => {
      if (IS_DEV) console.warn('[Zity] Алдааны report илгээж чадсангүй:', reportError);
    });
  } catch (reportError) {
    if (IS_DEV) console.warn('[Zity] Алдааны report бэлтгэж чадсангүй:', reportError);
  }
}
