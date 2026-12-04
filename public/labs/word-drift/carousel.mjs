// The exporter writes two or three numbered, uncompressed PNGs to a ZIP.
export async function carouselSlides(blob) {
  if (blob.size > 16 * 1024 * 1024) throw new Error('Slide archive too large.');
  const buffer = await blob.arrayBuffer();
  const view = new DataView(buffer);
  const names = new TextDecoder();
  const slides = [];
  let pos = 0;
  while (pos + 30 <= buffer.byteLength && view.getUint32(pos, true) === 0x04034b50) {
    const bytes = view.getUint32(pos + 18, true);
    const nameLen = view.getUint16(pos + 26, true);
    const start = pos + 30 + nameLen + view.getUint16(pos + 28, true);
    if (view.getUint16(pos + 8, true) !== 0 || (view.getUint16(pos + 6, true) & 9) ||
        start + bytes > buffer.byteLength || bytes < 8 || bytes > 5 * 1024 * 1024 || slides.length >= 3) throw new Error('Invalid slide.');
    const name = names.decode(new Uint8Array(buffer, pos + 30, nameLen));
    if (!/^0[1-3]-(choice|challenge|pick|score)\.png$/.test(name) || Number(name.slice(0, 2)) !== slides.length + 1 ||
        view.getUint32(start) !== 0x89504e47 || view.getUint32(start + 4) !== 0x0d0a1a0a) throw new Error('Invalid PNG slide.');
    const file = new File([blob.slice(start, start + bytes)], name, { type: 'image/png' });
    slides.push(file);
    pos = start + bytes;
  }
  if (slides.length < 2) throw new Error('Missing slides.');
  return slides;
}
