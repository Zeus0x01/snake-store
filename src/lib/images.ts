/**
 * Supplied product photography ships with an 800w mobile variant and a 1200w
 * master. Keep other assets (brand marks) on their single-file URLs.
 */
function hasResponsiveVariant(src: string) {
  return (
    (src.startsWith('/img/shed/') || src.startsWith('/img/sets/')) &&
    src.endsWith('.webp') &&
    !src.endsWith('-800.webp')
  );
}

export function sizedImage(src: string, width: 800 | 1200 = 1200) {
  if (hasResponsiveVariant(src) && width === 800) {
    return src.replace(/\.webp$/, '-800.webp');
  }
  return src;
}

export function imageSrcSet(src: string): string | undefined {
  if (!hasResponsiveVariant(src)) return undefined;
  return `${sizedImage(src, 800)} 800w, ${src} 1200w`;
}
