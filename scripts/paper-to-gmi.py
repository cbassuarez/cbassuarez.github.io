#!/usr/bin/env python3
"""Turn a paper's PDF text into gemtext for the terminal portfolio.

Usage:
  pdftotext -enc UTF-8 public/papers/concerning-human-understanding.pdf /tmp/paper.txt
  python3 scripts/paper-to-gmi.py /tmp/paper.txt > public/papers/concerning-human-understanding.gmi

pdftotext keeps the PDF's line breaks and page numbers and drops paragraph
breaks. This rejoins lines into paragraphs (a paragraph ends on a short line
that ends a sentence), takes headings from the paper's own table of contents,
drops page numbers and the dotted contents, and keeps the bibliography as items.
"""
import re
import sys

PAGE_NUMBER = re.compile(r"^\s*([0-9]{1,3}|[ivxlc]{1,6})\s*$", re.I)
TOC_LINE = re.compile(r"_{4,}")
ENDS_SENTENCE = re.compile(r"[.?!:;”\")\]]\s*$")


def toc_headings(lines):
    """The paper's own table of contents is the list of headings."""
    headings = []
    for line in lines:
        if TOC_LINE.search(line):
            name = TOC_LINE.split(line)[0].strip()
            if name and not name.upper().startswith(("CONCERNING HUMAN", "FIGURE", "TABLE OF")):
                headings.append(name.lower())
    return headings


def main(path):
    text = open(path, encoding="utf-8").read().replace("\f", "\n")
    lines = [l.rstrip() for l in text.split("\n")]
    headings = set(toc_headings(lines)) | {"abstract", "bibliography"}
    lines = [l for l in lines if not PAGE_NUMBER.match(l) and not TOC_LINE.search(l)]

    title = "Concerning Human Understanding: The Case for a Radical Constructivist Approach in Music and Aesthetic Theory"
    out = [f"# {title}", "", "Sebastian Suarez-Solis · California Institute of the Arts · DMA Written Qualifying Examination, October 2025", ""]
    out += ["=> https://cbassuarez.com/papers/concerning-human-understanding.pdf the PDF, with its figures", ""]

    # Skip the cover, contents and list of figures: start at the abstract.
    try:
        start = next(i for i, l in enumerate(lines) if l.strip().upper() == "ABSTRACT" and i > 20)
    except StopIteration:
        start = 0
    lines = lines[start:]

    paragraph = []
    figure = []  # a caption runs until the next blank line
    held = []  # captions that interrupted a sentence, placed after its paragraph
    in_bibliography = False

    def emit_caption(lines):
        out.append("> " + " ".join(lines))
        out.append("")

    def flush():
        if paragraph:
            joined = " ".join(paragraph)
            joined = re.sub(r"(\w)- (\w)", r"\1\2", joined)  # rejoin words hyphenated at line ends
            joined = re.sub(r"\s+", " ", joined).strip()
            out.append(f"* {joined}" if in_bibliography else joined)
            out.append("")
            paragraph.clear()
        for caption in held:
            emit_caption(caption)
        held.clear()

    for i, raw in enumerate(lines):
        line = raw.strip()
        next_line = lines[i + 1].strip() if i + 1 < len(lines) else ""
        if figure and line:
            figure.append(line)
            continue
        if figure and not line:
            if paragraph and not ENDS_SENTENCE.search(paragraph[-1]):
                held.append(list(figure))  # the sentence continues after the figure
            else:
                emit_caption(figure)
            figure.clear()
            continue
        if not line:
            # A blank line inside a sentence is a page break, not a paragraph.
            if not paragraph or (ENDS_SENTENCE.search(paragraph[-1]) and not in_bibliography):
                flush()
            continue
        if line.upper().startswith("CONCERNING HUMAN UNDERSTANDING") or line == "Approach in Music and Aesthetic Theory":
            continue  # the title, repeated at the top of the body
        if line.lower() in headings:
            flush()
            in_bibliography = line.upper() == "BIBLIOGRAPHY"
            out.append(f"## {line[:1].upper() + line[1:]}")
            out.append("")
            continue
        if re.match(r"^figure\s*\d", line, re.I):
            if not paragraph or ENDS_SENTENCE.search(paragraph[-1]):
                flush()
            figure.append(line)
            continue
        # A line starting in lowercase continues the body paragraph just closed.
        if (not paragraph and line[:1].islower() and not line.lower().startswith("keywords") and not in_bibliography and len(out) >= 2
                and out[-1] == "" and out[-2] and not out[-2].startswith(("#", "=>", ">", "*"))):
            out.pop()
            paragraph.append(out.pop())
        paragraph.append(line)
        if in_bibliography:
            # An entry ends on a period, unless its URL or its sentence carries on.
            if line.endswith(".") and not next_line.lower().startswith("http") and not next_line[:1].islower():
                flush()
        elif len(line) < 75 and ENDS_SENTENCE.search(line):
            flush()
    flush()
    if figure:
        emit_caption(figure)
    print(re.sub(r"\n{3,}", "\n\n", "\n".join(out)).strip())


if __name__ == "__main__":
    main(sys.argv[1])
