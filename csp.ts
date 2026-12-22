import { createHash } from 'node:crypto';
import type { Plugin } from 'vite';

/**
 * Writes a Content-Security-Policy into every built page.
 *
 * What it buys: even if a script-injection hole were ever introduced, the
 * browser would refuse to run the injected script and refuse to send anything
 * to a server that is not on the list. For StrongInsight the list is empty --
 * the page may talk to its own origin and nowhere else, which makes "your
 * history never leaves this browser" something the browser enforces rather
 * than something the code merely promises.
 *
 * Why a <meta> tag written at build time, and not a header in vercel.json:
 * each page starts with a small inline script (the theme boot, so a dark-mode
 * reload never flashes white). An inline script is only allowed if the policy
 * carries its exact hash, and the hash has to be of the bytes that ship -- a
 * hand-copied one breaks on the first edit or line-ending change. Here it is
 * computed from the page as it is emitted.
 *
 * What a <meta> policy cannot do is forbid framing; vercel.json does that
 * (`X-Frame-Options` and `frame-ancestors`), along with the other headers.
 *
 * Build only: the dev server injects inline scripts and a websocket of its own.
 *
 * `style-src 'unsafe-inline'` is there because charts position things with
 * inline `style` attributes. Styles cannot run code, so the cost is small.
 */
export function contentSecurityPolicy(options: { connect?: string[] } = {}): Plugin {
  return {
    name: 'content-security-policy',
    apply: 'build',
    transformIndexHtml: {
      order: 'post',
      handler(html) {
        const hashes: string[] = [];
        // Inline scripts only: one with a `src` is covered by 'self'.
        for (const m of html.matchAll(/<script(?![^>]*\ssrc=)[^>]*>([\s\S]*?)<\/script>/g)) {
          // The browser hashes the script as parsed, and the HTML parser turns
          // every line ending into a bare newline. Hash the same thing, or a
          // checkout with Windows line endings produces a hash nothing matches.
          const text = (m[1] ?? '').replace(/\r\n?/g, '\n');
          hashes.push("'sha256-" + createHash('sha256').update(text).digest('base64') + "'");
        }
        const policy = [
          "default-src 'self'",
          ["script-src 'self'", ...hashes].join(' '),
          "style-src 'self' 'unsafe-inline'",
          "img-src 'self' data: blob:",
          "font-src 'self'",
          ["connect-src 'self'", ...(options.connect ?? [])].join(' '),
          "worker-src 'self'",
          "manifest-src 'self'",
          "object-src 'none'",
          "base-uri 'self'",
          "form-action 'self'",
        ].join('; ');
        return {
          html,
          tags: [
            {
              tag: 'meta',
              attrs: { 'http-equiv': 'Content-Security-Policy', content: policy },
              injectTo: 'head-prepend',
            },
          ],
        };
      },
    },
  };
}
