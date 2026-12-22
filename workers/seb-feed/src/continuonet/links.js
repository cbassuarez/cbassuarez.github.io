// Short links to takes on ContinuoNet. A link holds a piece and the keys that were struck, and nothing about whoever made it.
import { address, open } from "../../../../public/labs/continuonet/address.js";
import { layout } from "../../../../public/labs/continuonet/music.js";
import { pack, unpack } from "../../../../public/labs/continuonet/take.js";

export const LONGEST = 24000; // characters in a stored take
const MOST_NOTES = 600;
const LETTERS = "23456789abcdefghjkmnpqrstuvwxyz"; // none that look alike
const SIZE = 8;

// Reads what the page sent and writes it out again, so that only a readable piece and its take are ever stored.
// Figures that cannot be read are refused: they are kept as typed, and could say anything.
export function readTake(query) {
  if (typeof query !== "string" || !query || query.length > LONGEST) return null;
  try {
    const params = new URLSearchParams(query);
    const piece = open(params);
    if (!piece.notes.length || piece.notes.length > MOST_NOTES) return null;
    if (piece.notes.some((note) => note.fig && !layout(note.fig)) || piece.notes[0].rest) return null;
    const take = unpack(params.get("p") ?? "", piece);
    if (!take) return null;
    const clean = address(piece);
    clean.set("p", pack(take));
    return { piece, take, query: clean.toString() };
  } catch {
    return null;
  }
}

// The name of a link comes from the take itself, so the same take always has the same link.
export async function nameTake(query) {
  const hash = new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(query)));
  let value = 0n;
  for (const byte of hash.slice(0, 12)) value = (value << 8n) | BigInt(byte);
  let name = "";
  for (let i = 0; i < SIZE; i += 1) {
    name += LETTERS[Number(value % BigInt(LETTERS.length))];
    value /= BigInt(LETTERS.length);
  }
  return name;
}
export const isName = (name) => new RegExp(`^[${LETTERS}]{${SIZE}}$`).test(name);

export function titleOf({ key, instrument }) {
  const [, letter, sign, minor] = key.match(/^([A-G])([#b]?)(m?)$/);
  const tonic = letter + ({ "#": " sharp", b: " flat" }[sign] ?? "");
  return `Figured bass in ${tonic} ${minor ? "minor" : "major"}, on ${instrument}`;
}

const escape = (text) => text.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const LAB = "https://cbassuarez.com/labs/continuonet/";

// Message apps read the tags of this page and do not run its script. Everyone else goes straight on to the take.
export function linkPage({ name, piece, query, site = "https://cbassuarez.com" }) {
  const title = escape(titleOf(piece)), target = `${LAB}#${query}`, here = `${site}/continuonet/${name}`;
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>${title}</title>
<meta name="description" content="A bass and its figures, realized by a neural network.">
<meta name="robots" content="noindex">
<meta property="og:type" content="website">
<meta property="og:site_name" content="ContinuoNet">
<meta property="og:title" content="${title}">
<meta property="og:description" content="A bass and its figures, realized by a neural network.">
<meta property="og:url" content="${here}">
<meta property="og:image" content="${here}.png">
<meta property="og:image:type" content="image/png">
<meta property="og:image:width" content="1200">
<meta property="og:image:height" content="630">
<meta property="og:image:alt" content="The opening of the bass, with the realization on a staff above it.">
<meta name="twitter:card" content="summary_large_image">
<link rel="icon" href="https://cbassuarez.com/favicon.ico">
<script>location.replace(${JSON.stringify(target).replaceAll("<", "\\u003c")})</script>
</head>
<body>
<p><a href="${escape(target)}">Hear this take on ContinuoNet</a></p>
</body>
</html>
`;
}
export const missingPage = `<!doctype html>
<html lang="en">
<head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>No take here</title><meta name="robots" content="noindex"></head>
<body><p>There is no take at this address. It may have been copied incompletely.</p><p><a href="${LAB}">Open ContinuoNet</a></p></body>
</html>
`;
