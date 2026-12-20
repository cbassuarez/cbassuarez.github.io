package main

import (
	"encoding/base64"
	"encoding/hex"
	"strings"

	"github.com/skip2/go-qrcode"
)

// The shorter fragment keeps the entire 32-byte key in a 45-column QR
// for a standard Fly machine ID. Nothing leaves the server to render it.
func (r *tenneySoundRoom) walkQR() []string {
	token, err := hex.DecodeString(r.token)
	if err != nil || len(token) != 32 {
		return nil
	}
	url := walkPage + "#ssh=" + r.hub.machineID + "." + base64.RawURLEncoding.EncodeToString(token)
	code, err := qrcode.New(url, qrcode.Low)
	if err != nil {
		return nil
	}
	// Inverse puts the dark modules in the foreground. Preserve the four
	// white modules around the code, including every trailing space.
	rows := strings.Split(strings.TrimSuffix(code.ToSmallString(true), "\n"), "\n")
	ink := fg(16) + bg(colWhite)
	for i := range rows {
		rows[i] = ink + rows[i] + sgrReset
	}
	return rows
}
