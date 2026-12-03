package main

// These are authored illustrations of the work, not substitute brand logos.
// The five existing project logos keep their own embedded dithered artwork.
import (
	"strconv"
	"strings"
	"sync"
)

var authoredArtworkCache sync.Map

// authoredMark supplies a useful drawing even when a project has no logo or a
// future heading arrives before an illustration is added. Geometry stays fixed
// during its finite faint-to-full reveal, matching the existing marks renderer.
func authoredMark(heading string) *markData {
	if cached, ok := authoredArtworkCache.Load(heading); ok {
		return cached.(*markData)
	}
	name := strings.ToLower(strings.TrimSpace(shortName(heading)))
	var variants map[int][]string
	switch {
	case strings.HasPrefix(name, "ideum"):
		variants = ideumArtwork
	case strings.HasPrefix(name, "cybernetics") || strings.HasPrefix(name, "research"):
		variants = researchArtwork
	case strings.HasPrefix(name, "live surfaces"):
		variants = liveArtwork
	case strings.HasPrefix(name, "reach me") || strings.HasPrefix(name, "contact"):
		variants = correspondenceArtwork
	default:
		variants = make(map[int][]string)
		for _, rows := range markSizes {
			variants[rows] = genericArtwork(heading, rows)
		}
	}
	d := &markData{Levels: []float64{0.22, 0.34, 0.46, 0.58, 0.70, 0.82, 0.92, 1}, Sizes: map[string][][]string{}}
	for _, rows := range markSizes {
		art := variants[rows]
		width := artWidth(art)
		frames := make([][]string, len(d.Levels))
		for level := range frames {
			frame := make([]string, len(art))
			for y, line := range art {
				row := []byte(padTo(line, width))
				for x, ch := range row {
					if ch == ' ' || level == len(frames)-1 || ch >= 'A' && ch <= 'Z' || ch >= '0' && ch <= '9' {
						continue
					}
					// Fixed cell ranks retain the silhouette while each selection develops.
					rank := (x*5 + y*3) % 7
					if rank > level {
						row[x] = '.'
					}
				}
				frame[y] = string(row)
			}
			frames[level] = frame
		}
		d.Sizes[strconv.Itoa(rows)] = frames
	}
	actual, _ := authoredArtworkCache.LoadOrStore(heading, d)
	return actual.(*markData)
}

func asciiArtwork(src string) []string { return strings.Split(strings.Trim(src, "\n"), "\n") }

// A hand reaches an interactive table. This illustrates the public description
// of the practice without inventing an Ideum logo or a particular client work.
var ideumArtwork = map[int][]string{
	6: asciiArtwork(`       .-.
       | |
   +---' +-------+
  /   .  .  .   /|
 +-------------+ |
 |_____________|/`),
	5: asciiArtwork(`      __
     / /
 +--' +--------+
 | .  .  .     |
 +-------------+`),
	4: asciiArtwork(`      _
 +---' +-------+
/ . . . . .  /|
+------------+/`),
	3: asciiArtwork(` +----------+
/ . . . .  /|
+----------+/`),
}

// Tree/light above a returning circuit: the actual CONSTRUCTIONS material and
// the research's feedback-loop subject, in an illustrative line drawing.
var researchArtwork = map[int][]string{
	6: asciiArtwork(`       .-^-.
     .' \|/ '.
    /___/|\___\
       / | \
   +---<-+-->---+
   '-----------'`),
	5: asciiArtwork(`     .-^-.
    /__|__\
      /|\
  +--<-+-->--+
  '----------'`),
	4: asciiArtwork(`    .-^-.
    /_|_\
 +--<-+-->--+
 '----------'`),
	3: asciiArtwork(`    /|\
 +--<+>--+
 '-------'`),
}

// A string crosses a small network: actual shared surfaces, not fake presence.
var liveArtwork = map[int][]string{
	6: asciiArtwork(` o-----.     .-----o
       |     |
 ------+--*--+------
       |     |
 o-----'     '-----o
       ~  ~  ~`),
	5: asciiArtwork(` o----.       .----o
      |       |
 -----+---*---+-----
      |       |
 o----'       '----o`),
	4: asciiArtwork(` o----.   .----o
 -----+---+-----
      | * |
 o----'   '----o`),
	3: asciiArtwork(` o----.   .----o
 -----+*--+-----
 o----'   '----o`),
}

var correspondenceArtwork = map[int][]string{
	6: asciiArtwork(` .-----------------.
 |\               /|
 | \      *      / |
 |  \           /  |
 |   '---------'   |
 '-----------------'`),
	5: asciiArtwork(` .---------------.
 |\             /|
 | \     *     / |
 |  '---------'  |
 '---------------'`),
	4: asciiArtwork(` .---------------.
 |\      *      /|
 | '-----------' |
 '---------------'`),
	3: asciiArtwork(` .-------------.
 | \___ * ___/ |
 '-------------'`),
}

// Unknown projects receive an ordinary labelled document, never a blank space.
// Only ASCII is emitted even if the incoming heading uses another script.
func genericArtwork(heading string, rows int) []string {
	var label strings.Builder
	for _, r := range strings.ToUpper(shortName(heading)) {
		if r >= 'A' && r <= 'Z' || r >= '0' && r <= '9' {
			label.WriteRune(r)
		} else if r == ' ' || r == '-' || r == '_' {
			label.WriteByte(' ')
		}
	}
	name := strings.Join(strings.Fields(label.String()), " ")
	if name == "" {
		name = "WORK"
	}
	if len(name) > 18 {
		name = name[:17] + "~"
	}
	width := max(12, len(name)+2)
	art := make([]string, rows)
	art[0] = " ." + strings.Repeat("-", width) + "."
	for y := 1; y < rows-1; y++ {
		art[y] = " |" + strings.Repeat(" ", width) + "|"
	}
	left := (width - len(name)) / 2
	art[(rows-1)/2] = " |" + strings.Repeat(" ", left) + name + strings.Repeat(" ", width-left-len(name)) + "|"
	art[rows-1] = " '" + strings.Repeat("-", width) + "'"
	return art
}
