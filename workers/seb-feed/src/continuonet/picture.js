// The picture in a message: the first line of the take, as the page engraves it, large enough to read at the size of a bubble.
import { castOff, engrave, handNotes, handStaff } from "../../../../public/labs/continuonet/staff.js";
import { inWriting, placed } from "../../../../public/labs/continuonet/take.js";

export const WIDTH = 1200, HEIGHT = 630;
const INK = { true: "#a01c10", false: "#1d1613" }; // historical notation is written in red

export function drawTake(piece, take) {
  // Cast off as for a phone, which has about four bars in a line.
  const size = castOff(piece, 354, 420), measure = 354 / size.zoom;
  const image = engrave(piece, { ...size, selected: -1, sounding: -1, unreadable: new Set(), ghost: null, width: measure });
  const marks = placed(inWriting(take, piece), image.columns, measure - 4).filter(({ line }) => line === 0);
  const ink = INK[Boolean(piece.old)], margin = 18, wide = image.width + 2 * margin, tall = (wide * HEIGHT) / WIDTH;
  const body = (image.svg + handStaff(piece, image) + handNotes(piece, marks, image.pitch))
    .replaceAll("currentColor", ink)
    .replace(/ data-[a-z]+(?:="[^"]*")?/g, ""); // some have no value, which is good HTML and bad XML
  const top = Math.max(-34, (image.pitch - tall) / 2 - 20);
  // Only the first line shows: the rest falls below the inner frame.
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${WIDTH}" height="${HEIGHT}" viewBox="${-margin} ${top} ${wide} ${tall}" color="${ink}">`
    + `<rect x="${-margin}" y="${top}" width="${wide}" height="${tall}" fill="#fff"/>`
    + `<svg x="${-margin}" y="-60" width="${wide}" height="${image.pitch + 50}" viewBox="${-margin} -60 ${wide} ${image.pitch + 50}" fill="${ink}">${body}</svg></svg>`;
}
