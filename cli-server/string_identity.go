package main

import "fmt"

// The browser String uses this exact order and the same first-four-hex hash.
// https://www.mta.info/document/168976 — first ten Subway/SIR colors.
var stringIdentityPalette = [10][3]int{
	{0, 98, 207}, {235, 104, 0}, {121, 149, 52}, {142, 92, 51}, {124, 133, 140},
	{246, 188, 38}, {216, 34, 51}, {0, 153, 82}, {154, 56, 161}, {0, 142, 183},
}

func stringIdentityRGB(who string) [3]int {
	n, digits := 0, 0
	for i := 0; i < min(4, len(who)); i++ {
		v := int(who[i])
		switch {
		case v >= '0' && v <= '9':
			v -= '0'
		case v >= 'a' && v <= 'f':
			v = v - 'a' + 10
		case v >= 'A' && v <= 'F':
			v = v - 'A' + 10
		default:
			if digits == 0 {
				return [3]int{124, 133, 140}
			}
			return stringIdentityPalette[n%10]
		}
		n = n*16 + v
		digits++
	}
	if digits == 0 {
		return [3]int{124, 133, 140}
	}
	return stringIdentityPalette[n%10]
}
func stringIdentityInk(who string) string {
	rgb := stringIdentityRGB(who)
	return fmt.Sprintf("\x1b[38;2;%d;%d;%dm", rgb[0], rgb[1], rgb[2])
}
