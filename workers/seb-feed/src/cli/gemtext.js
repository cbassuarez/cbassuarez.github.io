// Gemtext → terminal text, for `curl https://cbassuarez.com/cli/portfolio`.
// The .gmi files under /.well-known are the one source: Gemini serves them as
// they are, and curl and ssh get this rendering. cli-server/gemtext.go does
// the same; both are checked against cli-server/testdata/gemtext.

const WIDTH = 72;
const GEMINI_HOST = "gemini://gemini.cbassuarez.com";

function wrap(text, width, firstIndent = "", restIndent = firstIndent) {
  const words = text.split(/\s+/).filter(Boolean);
  const lines = [];
  let line = firstIndent;
  let lineHasWord = false;
  for (const word of words) {
    const candidate = lineHasWord ? `${line} ${word}` : `${line}${word}`;
    if (lineHasWord && Array.from(candidate).length > width) {
      lines.push(line);
      line = `${restIndent}${word}`;
    } else {
      line = candidate;
    }
    lineHasWord = true;
  }
  if (lineHasWord) lines.push(line);
  return lines;
}

// A heading wraps like a paragraph and is underlined to its longest line.
function heading(text, char, width) {
  const lines = wrap(text, width);
  const longest = Math.max(...lines.map((l) => Array.from(l).length));
  return char ? [...lines, char.repeat(longest)] : lines;
}

export function gemtextToText(source, width = WIDTH) {
  const out = [];
  let preformatted = false;
  for (const raw of String(source).replace(/\r/g, "").split("\n")) {
    if (raw.startsWith("```")) {
      preformatted = !preformatted;
      continue;
    }
    if (preformatted) {
      out.push(raw);
      continue;
    }
    const line = raw.trimEnd();
    if (line === "") {
      out.push("");
    } else if (line.startsWith("### ")) {
      out.push(...heading(line.slice(4).trim(), "", width));
    } else if (line.startsWith("## ")) {
      out.push(...heading(line.slice(3).trim(), "-", width));
    } else if (line.startsWith("# ")) {
      out.push(...heading(line.slice(2).trim(), "=", width));
    } else if (line.startsWith("=>")) {
      const [target = "", ...label] = line.slice(2).trim().split(/\s+/);
      const url = target.startsWith("/") ? `${GEMINI_HOST}${target}` : target;
      if (label.length > 0) {
        out.push(...wrap(label.join(" "), width, "  "), `    ${url}`);
      } else {
        out.push(`  ${url}`);
      }
    } else if (line.startsWith("* ")) {
      out.push(...wrap(line.slice(2), width, "  • ", "    "));
    } else if (line.startsWith(">")) {
      out.push(...wrap(line.slice(1).trim(), width, "  | ", "  | "));
    } else {
      out.push(...wrap(line, width));
    }
  }
  return out.join("\n").replace(/\n{3,}/g, "\n\n").trim() + "\n";
}
