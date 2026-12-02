package main

import "strings"

// letterOpening is the author's shared prose; each protocol supplies its own
// way onward. Keeping the boundary explicit prevents shell instructions from
// leaking into Gemini or the native Letter's reading column.
func letterOpening(letter string) string {
	opening, _, _ := strings.Cut(letter, "\nfrom here:\n")
	return strings.TrimSpace(opening)
}

const letterPlateURL = "https://cbassuarez.com/media/portfolio/research-constructions.jpg"

// The excerpt is from the practicum in Concerning Human Understanding, not
// new copy written in the author's voice. The photograph is documentary; this
// page does not claim to operate the installation.
const constructionsGemtext = `# CONSTRUCTIONS

Six light sculptures, played through a network of switches.

The materials are steel, timber, acrylic, circuitry and light: incandescent, LED and low-pressure sodium. Performers play the sculptures as instruments; the audience encounters the light and the audible snap of their switches.

From "Concerning Human Understanding":

> Working these materials provided feedback which, over the course of many months of fabrication, tuned the system in a way; working these materials by hand provided feedback, nudging me to make certain decisions in tooling, processing, composition, and arrangement. As I went along, its final form became more and more apparent, a result of a recursive cybernetic process; one might argue that as I was using this recursive process to present a recursive piece, the output of this work is of the second order of cybernetics.

Photograph: CONSTRUCTIONS installed, with sodium light falling across the sculptures. This is a record of the installation, not a live control surface.
=> https://cbassuarez.com/media/portfolio/research-constructions.jpg the installation photograph (JPEG)

The full account begins at "Practicum: CONSTRUCTIONS, a contemporary cybernetic artwork" in the paper. It follows the work from fabrication through performance and the audience-tunable installation at CalArts EXPO 2024.
=> https://cbassuarez.com/papers/concerning-human-understanding.gmi read the paper as text — find the Practicum section
=> https://cbassuarez.com/chu read the paper on the website
=> https://cbassuarez.com/papers/concerning-human-understanding.pdf the paper with its figures (PDF)
`
