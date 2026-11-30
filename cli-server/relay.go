package main

// The relay: requests this server makes to the seb-feed worker on a visitor's
// behalf. Each one carries the visitor's identity (a hash of their SSH key or
// Gemini client certificate, and a keyed hash of their address) and an HMAC
// over the request, so the worker can count visitors individually instead of
// as one Fly machine. Field order is shared with
// workers/seb-feed/src/messages/core.js; change both together.

import (
	"bytes"
	"crypto/hmac"
	"crypto/sha256"
	"encoding/hex"
	"fmt"
	"net"
	"net/http"
	"net/url"
	"strconv"
	"strings"
	"time"
)

// Visitor is who a relayed request is for. Credential is empty when the
// visitor brought no key or certificate (they can post, but replies can't
// find them). Neither field is reversible to a key, certificate or address.
type Visitor struct {
	Surface    string // "ssh" or "gemini"
	Credential string // hex sha256 of the public key / certificate, or ""
	Client     string // hex HMAC of the remote host, keyed with the relay secret
}

func (v Visitor) CanReceiveReplies() bool { return v.Credential != "" }

func sha256Hex(b []byte) string {
	sum := sha256.Sum256(b)
	return hex.EncodeToString(sum[:])
}

func hmacHex(secret, message string) string {
	mac := hmac.New(sha256.New, []byte(secret))
	mac.Write([]byte(message))
	return hex.EncodeToString(mac.Sum(nil))
}

// NewVisitor builds a Visitor from the raw credential bytes (an SSH public key
// in wire format, or a DER certificate) and the remote address.
func NewVisitor(surface string, credential []byte, remote net.Addr, relaySecret string) Visitor {
	v := Visitor{Surface: surface}
	if len(credential) > 0 {
		v.Credential = sha256Hex(credential)
	}
	host := ""
	if remote != nil {
		host = remote.String()
		if h, _, err := net.SplitHostPort(host); err == nil {
			host = h
		}
	}
	v.Client = hmacHex(relaySecret, "client:"+host)
	return v
}

func relayPayload(ts, method, path, surface, credential, client, bodyHash string) string {
	return strings.Join([]string{ts, strings.ToUpper(method), path, surface, credential, client, bodyHash}, "\n")
}

// signRelay returns the headers that make a request a relayed one.
func signRelay(secret string, method string, u *url.URL, body []byte, v Visitor, now time.Time) http.Header {
	ts := strconv.FormatInt(now.UnixMilli(), 10)
	path := u.EscapedPath()
	if u.RawQuery != "" {
		path += "?" + u.RawQuery
	}
	bodyHash := sha256Hex(body)
	h := http.Header{}
	h.Set("X-Relay-Ts", ts)
	h.Set("X-Relay-Surface", v.Surface)
	h.Set("X-Relay-Credential", v.Credential)
	h.Set("X-Relay-Client", v.Client)
	h.Set("X-Relay-Signature", hmacHex(secret, relayPayload(ts, method, path, v.Surface, v.Credential, v.Client, bodyHash)))
	return h
}

// relayDo performs a signed request to the worker. Without a relay secret it
// refuses rather than sending unsigned writes the worker would reject anyway.
func (c *Content) relayDo(method, path string, body []byte, v Visitor) (*http.Response, error) {
	if c.RelaySecret == "" {
		return nil, fmt.Errorf("relay secret not configured")
	}
	u, err := url.Parse(c.WorkerURL + path)
	if err != nil {
		return nil, err
	}
	req, err := http.NewRequest(method, u.String(), bytes.NewReader(body))
	if err != nil {
		return nil, err
	}
	for k, vals := range signRelay(c.RelaySecret, method, u, body, v, time.Now()) {
		req.Header[k] = vals
	}
	req.Header.Set("User-Agent", userAgent)
	req.Header.Set("Accept", "application/json")
	if len(body) > 0 {
		req.Header.Set("Content-Type", "application/json")
	}
	return c.client.Do(req)
}
