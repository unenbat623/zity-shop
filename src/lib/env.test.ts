import { afterEach, describe, expect, it, vi } from 'vitest';
import { runtimeChefApiUrl } from './env';

/**
 * The backend address is read from `index.html` before the bundled `VITE_*`
 * value. `VITE_*` is baked in at build time, so moving the backend otherwise
 * means rebuilding and redeploying the whole app; editing the static HTML does
 * not touch the JavaScript at all.
 */
function withMeta(content: string | null) {
  const el = content === null ? null : { getAttribute: () => content };
  vi.stubGlobal('document', { querySelector: () => el });
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('runtimeChefApiUrl', () => {
  it('uses the address written into the page', () => {
    withMeta('https://api.example.mn');
    expect(runtimeChefApiUrl()).toBe('https://api.example.mn');
  });

  it('drops a trailing slash so paths do not double up', () => {
    withMeta('https://api.example.mn/');
    expect(runtimeChefApiUrl()).toBe('https://api.example.mn');
  });

  it('ignores an un-substituted placeholder', () => {
    // A deploy that forgot to fill the tag must fall back, not send every
    // request to a literal "__API_URL__".
    withMeta('__API_URL__');
    expect(runtimeChefApiUrl()).toBe('');
  });

  it('ignores an empty or whitespace tag', () => {
    withMeta('   ');
    expect(runtimeChefApiUrl()).toBe('');
  });

  it('falls back when the tag is absent entirely', () => {
    withMeta(null);
    expect(runtimeChefApiUrl()).toBe('');
  });

  it('is safe where there is no document at all', () => {
    vi.stubGlobal('document', undefined);
    expect(runtimeChefApiUrl()).toBe('');
  });
});
