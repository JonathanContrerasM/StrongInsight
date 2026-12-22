import { describe, expect, it } from 'vitest';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { contentSecurityPolicy } from '../csp';

/** Run the plugin over a page the way the build does, and return the policy it writes. */
function policyFor(html: string, connect?: string[]): string {
  const hook = contentSecurityPolicy({ connect }).transformIndexHtml as unknown as {
    handler: (html: string) => { tags: Array<{ attrs: Record<string, string> }> };
  };
  return hook.handler(html).tags[0]!.attrs.content!;
}

const sha = (text: string) => "'sha256-" + createHash('sha256').update(text).digest('base64') + "'";

describe('the content security policy written into each page', () => {
  it('allows the inline boot script by its hash, and no other inline script', () => {
    const policy = policyFor('<head><script>\n  boot();\n</script><script type="module" src="/a.js"></script></head>');
    expect(policy).toContain("script-src 'self' " + sha('\n  boot();\n'));
    expect(policy).not.toContain("script-src 'self' 'unsafe-inline'");
    // One hash: the script with a src is covered by 'self'.
    expect(policy.match(/sha256-/g)).toHaveLength(1);
  });

  it('hashes what the browser will hash: a Windows checkout gives the same policy as a Linux one', () => {
    const unix = '<script>\n  boot();\n</script>';
    expect(policyFor(unix.replace(/\n/g, '\r\n'))).toBe(policyFor(unix));
  });

  it('lets StrongInsight reach nothing but itself, and StrongLog only its own backend', () => {
    expect(policyFor('<head></head>')).toContain("connect-src 'self';");
    expect(policyFor('<head></head>', ['https://p.supabase.co'])).toContain("connect-src 'self' https://p.supabase.co;");
    expect(policyFor('<head></head>')).toContain("object-src 'none'");
  });
});

describe('the response headers of both deployments', () => {
  for (const file of ['vercel.json', 'logger/vercel.json']) {
    it(file + ' forbids framing and does not cut the hand-off', () => {
      const config = JSON.parse(readFileSync(file, 'utf8')) as {
        headers: Array<{ source: string; headers: Array<{ key: string; value: string }> }>;
      };
      const all = config.headers.find((h) => h.source === '/(.*)')!.headers;
      const value = (key: string) => all.find((h) => h.key === key)?.value;
      expect(value('X-Frame-Options')).toBe('DENY');
      expect(value('Content-Security-Policy')).toContain("frame-ancestors 'none'");
      expect(value('X-Content-Type-Options')).toBe('nosniff');
      // StrongLog opens StrongInsight and the two talk through `window.opener`.
      // This header would sever that link, so it must never be added here.
      expect(value('Cross-Origin-Opener-Policy')).toBeUndefined();
    });
  }
});
