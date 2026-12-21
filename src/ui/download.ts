/**
 * Hand the browser a file. The one place that touches Blob and object URLs.
 *
 * Extracted from the metadata export in Settings once a second caller appeared.
 * The revoke matters: without it the blob is pinned for the life of the
 * document, and a few comparison exports is a few megabytes of retained text.
 */
export function downloadText(filename: string, mime: string, text: string): void {
  const url = URL.createObjectURL(new Blob([text], { type: mime }));
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

/**
 * `You vs Alex` -> `you-vs-alex`. Safe on every filesystem this can reach.
 *
 * Accented letters are decomposed first, so `Jose` and `José` do not produce
 * different-looking slugs; whatever survives that and is not a-z0-9 becomes a
 * separator. Falls back to a fixed name rather than emitting a dotfile.
 */
export function slugify(text: string): string {
  const slug = text
    .normalize('NFKD')
    .replace(/\p{Diacritic}/gu, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
  return slug === '' ? 'export' : slug;
}

/** The same, for bytes that are already a Blob (an image). */
export function downloadBlob(filename: string, blob: Blob): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

const VAR = /var\(\s*(--[\w-]+)\s*\)/g;

/**
 * A standalone copy of an on-page SVG, as markup.
 *
 * An SVG drawn into an image or opened from disk cannot see the page's
 * stylesheet, so every `var(--token)` in it is replaced with the colour that
 * token currently resolves to -- which also means the copy is in whichever
 * theme the reader is looking at.
 */
export function svgMarkup(svg: SVGSVGElement, width: number, height: number): string {
  const styles = getComputedStyle(document.documentElement);
  const clone = svg.cloneNode(true) as SVGSVGElement;
  clone.setAttribute('width', String(width));
  clone.setAttribute('height', String(height));
  clone.removeAttribute('style');
  const resolve = (value: string) =>
    value.replace(VAR, (whole, name: string) => styles.getPropertyValue(name).trim() || whole);
  for (const el of [clone, ...clone.querySelectorAll('*')]) {
    for (const attr of ['fill', 'stroke', 'stop-color']) {
      const v = el.getAttribute(attr);
      if (v && v.includes('var(')) el.setAttribute(attr, resolve(v));
    }
  }
  return new XMLSerializer().serializeToString(clone);
}

/** Rasterise an on-page SVG to a PNG, entirely in the browser. */
export function svgToPngBlob(svg: SVGSVGElement, width: number, height: number): Promise<Blob> {
  const url = URL.createObjectURL(new Blob([svgMarkup(svg, width, height)], { type: 'image/svg+xml;charset=utf-8' }));
  return new Promise<Blob>((resolve, reject) => {
    const img = new Image();
    img.onload = () => {
      URL.revokeObjectURL(url);
      const canvas = document.createElement('canvas');
      canvas.width = width;
      canvas.height = height;
      const ctx = canvas.getContext('2d');
      if (!ctx) return reject(new Error('This browser cannot draw the image.'));
      ctx.drawImage(img, 0, 0, width, height);
      canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error('The image could not be encoded.'))), 'image/png');
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error('The card could not be rendered as an image.'));
    };
    img.src = url;
  });
}
