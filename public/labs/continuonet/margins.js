// Line endings from the Hours of Jeanne d'Evreux (Jean Pucelle, Paris, about 1324 to 1328), The Cloisters 54.1.2, public domain.
// `at` is the middle of the bar, in the pixels of the size; two have no bar and stand on a line.
// Each keeps the bar it grows out of. The parts that move are pictures of their own, over or under the rest.
const ART = {
  piper: { size: [692, 481], at: 321, parts: ['base', 'drone', 'bag'] },
  flail: { size: [553, 291], at: 231, parts: ['base', 'arms', 'swipple'] },
  rake: { size: [523, 355], at: 54, parts: ['tines', 'base'] },
  basket: { size: [535, 234], at: 146, parts: ['bowl', 'base'] },
  tray: { size: [511, 318], at: 146, parts: ['plate', 'base'] },
  ape: { size: [157, 235], parts: ['base'] },
  king: { size: [370, 321], parts: ['base', 'jaw'] },
};
export default function margin(name) {
  const { size: [w, h], at, parts } = ART[name], picture = (part) => `<img class="${part}" src="margins/${name}-${part}.webp" alt="" draggable="false">`;
  // The head of the flail hangs from its handle, so the two swing together.
  const inside = name === 'flail' ? `${picture('base')}<span class="swing">${picture('arms')}${picture('swipple')}</span>` : parts.map(picture).join('');
  return `<span class="art ${name}${at ? '' : ' stands'}" aria-hidden="true" style="--w:${w};--h:${h};--at:${at ?? h}"><span>${inside}</span></span>`;
}
