package main

// The browser is a temporary speaker for one SSH visit. No audio helper,
// account, shared state store or browser control of the SSH session is needed.

import (
	"crypto/rand"
	"crypto/sha256"
	_ "embed"
	"encoding/base64"
	"encoding/hex"
	"errors"
	"io"
	"net/http"
	"net/url"
	"regexp"
	"strings"
	"sync"
	"time"

	"github.com/gorilla/websocket"
)

//go:embed tenney_sound.html
var tenneySoundHTML string

const (
	tenneySoundMaxRooms     = 128
	tenneySoundMaxListeners = 2
	tenneySoundMaxWAV       = 2 << 20
	tenneySoundRoomLifetime = 30 * time.Minute
)

var tenneyMachinePattern = regexp.MustCompile(`^[0-9a-f]{14,32}$`)
var tenneyTokenPattern = regexp.MustCompile(`^[0-9a-f]{64}$`)

type tenneySoundHub struct {
	mu            sync.Mutex
	rooms         map[string]*tenneySoundRoom
	publicBaseURL string
	machineID     string
	closed        bool
}

type tenneySoundRoom struct {
	walk     bool         // immutable, pairs one SSH reader with the official web player
	progress walkProgress // guarded by mu
	hub      *tenneySoundHub
	token    string
	mu       sync.Mutex
	clients  map[*tenneySoundClient]struct{}
	pending  int
	closed   bool
	timer    *time.Timer
}

type tenneySoundClient struct {
	room  *tenneySoundRoom
	conn  *websocket.Conn
	notes chan []byte
	done  chan struct{}
	once  sync.Once
}

func newTenneySoundHub(publicBaseURL, machineID string) *tenneySoundHub {
	if !tenneyMachinePattern.MatchString(machineID) {
		machineID = "local"
	}
	return &tenneySoundHub{publicBaseURL: strings.TrimRight(publicBaseURL, "/"), machineID: machineID, rooms: make(map[string]*tenneySoundRoom)}
}

func (h *tenneySoundHub) NewRoom() (*tenneySoundRoom, error) {
	return h.newRoom(false)
}

func (h *tenneySoundHub) newRoom(walk bool) (*tenneySoundRoom, error) {
	var secret [32]byte
	if _, err := rand.Read(secret[:]); err != nil {
		return nil, err
	}
	h.mu.Lock()
	defer h.mu.Unlock()
	if h.closed {
		return nil, errors.New("Tenney sound service has ended")
	}
	if len(h.rooms) >= tenneySoundMaxRooms {
		return nil, errors.New("Tenney sound is busy; try again shortly")
	}
	r := &tenneySoundRoom{walk: walk, hub: h, token: hex.EncodeToString(secret[:]), clients: make(map[*tenneySoundClient]struct{})}
	h.rooms[r.token] = r
	r.timer = time.AfterFunc(tenneySoundRoomLifetime, r.Close)
	return r, nil
}

func (r *tenneySoundRoom) URL() string {
	return r.hub.publicBaseURL + "/tenney/#" + r.hub.machineID + "." + r.token
}

func (r *tenneySoundRoom) Listeners() int {
	r.mu.Lock()
	defer r.mu.Unlock()
	return len(r.clients)
}

func (r *tenneySoundRoom) Ended() bool {
	r.mu.Lock()
	defer r.mu.Unlock()
	return r.closed
}

func (r *tenneySoundRoom) Play(wav []byte) bool {
	if r.walk || len(wav) < 44 || len(wav) > tenneySoundMaxWAV || string(wav[:4]) != "RIFF" || string(wav[8:12]) != "WAVE" {
		return false
	}
	r.mu.Lock()
	defer r.mu.Unlock()
	if r.closed || len(r.clients) == 0 {
		return false
	}
	// One immutable copy is shared by all listeners. The queue keeps only the
	// newest unsent note so rapid selection never builds a playback backlog.
	note := append([]byte(nil), wav...)
	for client := range r.clients {
		select {
		case client.notes <- note:
		default:
			select {
			case <-client.notes:
			default:
			}
			select {
			case client.notes <- note:
			default:
			}
		}
	}
	return true
}

func (r *tenneySoundRoom) Close() {
	r.mu.Lock()
	if r.closed {
		r.mu.Unlock()
		return
	}
	r.closed = true
	if r.timer != nil {
		r.timer.Stop()
	}
	clients := make([]*tenneySoundClient, 0, len(r.clients))
	for client := range r.clients {
		clients = append(clients, client)
	}
	r.mu.Unlock()
	r.hub.mu.Lock()
	delete(r.hub.rooms, r.token)
	r.hub.mu.Unlock()
	for _, client := range clients {
		client.stop(websocket.CloseNormalClosure, "SSH session ended")
	}
}

func (h *tenneySoundHub) Close() {
	h.mu.Lock()
	if h.closed {
		h.mu.Unlock()
		return
	}
	h.closed = true
	rooms := make([]*tenneySoundRoom, 0, len(h.rooms))
	for _, room := range h.rooms {
		rooms = append(rooms, room)
	}
	h.mu.Unlock()
	for _, room := range rooms {
		room.Close()
	}
}

func tenneySoundCSP(publicBaseURL string) string {
	start := strings.Index(tenneySoundHTML, "<script>") + len("<script>")
	end := strings.Index(tenneySoundHTML, "</script>")
	sum := sha256.Sum256([]byte(tenneySoundHTML[start:end]))
	connect := "'self'"
	if origin, err := url.Parse(publicBaseURL); err == nil && origin.Host != "" && origin.User == nil {
		switch origin.Scheme {
		case "https":
			connect += " wss://" + origin.Host
		case "http":
			connect += " ws://" + origin.Host
		}
	}
	return "default-src 'none'; script-src 'sha256-" + base64.StdEncoding.EncodeToString(sum[:]) + "'; connect-src " + connect + "; base-uri 'none'; frame-ancestors 'none'; form-action 'none'"
}

func (h *tenneySoundHub) ServeHTTP(w http.ResponseWriter, req *http.Request) {
	w.Header().Set("Cache-Control", "no-store")
	w.Header().Set("Referrer-Policy", "no-referrer")
	w.Header().Set("X-Content-Type-Options", "nosniff")
	w.Header().Set("Content-Security-Policy", tenneySoundCSP(h.publicBaseURL))
	if req.Method != http.MethodGet {
		w.Header().Set("Allow", "GET")
		http.Error(w, "method not allowed", http.StatusMethodNotAllowed)
		return
	}
	if req.URL.Path == "/healthz" {
		w.Header().Set("Content-Type", "text/plain; charset=utf-8")
		io.WriteString(w, "ok\n")
		return
	}
	if req.URL.Path == "/tenney/" {
		w.Header().Set("Content-Type", "text/html; charset=utf-8")
		io.WriteString(w, tenneySoundHTML)
		return
	}
	prefix := "/tenney/listen/"
	checkOrigin := h.sameOrigin
	maxListeners := tenneySoundMaxListeners
	walk := strings.HasPrefix(req.URL.Path, walkPath)
	if walk {
		prefix = walkPath
		checkOrigin = walkOrigin
		maxListeners = 1
	}
	if !strings.HasPrefix(req.URL.Path, prefix) {
		http.NotFound(w, req)
		return
	}
	key := strings.TrimPrefix(req.URL.Path, prefix)
	parts := strings.Split(key, ".")
	if len(parts) != 2 || !(parts[0] == "local" || tenneyMachinePattern.MatchString(parts[0])) || !tenneyTokenPattern.MatchString(parts[1]) {
		http.Error(w, "this sound link has ended", http.StatusGone)
		return
	}
	if !checkOrigin(req) {
		http.Error(w, "sound must connect from this page", http.StatusForbidden)
		return
	}
	if parts[0] != h.machineID {
		if h.machineID == "local" || parts[0] == "local" {
			http.Error(w, "this sound link has ended", http.StatusGone)
			return
		}
		// Route to the SSH-owning machine BEFORE negotiating the WebSocket.
		// Fly Proxy replays WebSocket handshakes as ordinary HTTP requests:
		// https://docs.fly.io/networking/dynamic-request-routing
		w.Header().Set("fly-replay", "instance="+parts[0])
		w.WriteHeader(http.StatusTemporaryRedirect)
		return
	}
	h.mu.Lock()
	room := h.rooms[parts[1]]
	h.mu.Unlock()
	if room == nil || room.walk != walk {
		http.Error(w, "this sound link has ended", http.StatusGone)
		return
	}
	room.mu.Lock()
	if room.closed {
		room.mu.Unlock()
		http.Error(w, "this sound link has ended", http.StatusGone)
		return
	}
	if len(room.clients)+room.pending >= maxListeners {
		room.mu.Unlock()
		http.Error(w, "sound already connected", http.StatusTooManyRequests)
		return
	}
	room.pending++
	room.mu.Unlock()
	upgrader := websocket.Upgrader{ReadBufferSize: 1024, WriteBufferSize: 4096, HandshakeTimeout: 5 * time.Second, CheckOrigin: checkOrigin}
	conn, err := upgrader.Upgrade(w, req, nil)
	room.mu.Lock()
	room.pending--
	if err != nil || room.closed {
		room.mu.Unlock()
		if conn != nil {
			conn.Close()
		}
		return
	}
	client := &tenneySoundClient{room: room, conn: conn, notes: make(chan []byte, 1), done: make(chan struct{})}
	room.progress = walkProgress{}
	room.clients[client] = struct{}{}
	room.mu.Unlock()
	go client.write()
	client.read()
}

func (h *tenneySoundHub) sameOrigin(req *http.Request) bool {
	origin, err := url.Parse(req.Header.Get("Origin"))
	if err != nil || origin.Host == "" || origin.User != nil || origin.Path != "" || origin.RawQuery != "" || origin.Fragment != "" || (origin.Scheme != "http" && origin.Scheme != "https") {
		return false
	}
	expected, err := url.Parse(h.publicBaseURL)
	if err != nil {
		return false
	}
	if expected.Host != "" {
		return origin.Scheme == expected.Scheme && origin.Host == expected.Host
	}
	return origin.Host == req.Host
}

func (c *tenneySoundClient) stop(code int, reason string) {
	c.once.Do(func() {
		close(c.done)
		c.conn.WriteControl(websocket.CloseMessage, websocket.FormatCloseMessage(code, reason), time.Now().Add(time.Second))
		c.conn.Close()
		c.room.mu.Lock()
		delete(c.room.clients, c)
		c.room.mu.Unlock()
	})
}

func (c *tenneySoundClient) read() {
	defer c.stop(websocket.CloseGoingAway, "sound disconnected")
	c.conn.SetReadLimit(1024)
	c.conn.SetReadDeadline(time.Now().Add(60 * time.Second))
	c.conn.SetPongHandler(func(string) error { return c.conn.SetReadDeadline(time.Now().Add(60 * time.Second)) })
	for {
		typ, reader, err := c.conn.NextReader()
		if err != nil {
			return
		}
		if c.room.walk {
			if typ != websocket.TextMessage || !c.room.updateWalk(reader) {
				return
			}
			continue
		}
		if _, err = io.Copy(io.Discard, reader); err != nil {
			return
		}
	}
}

func (c *tenneySoundClient) write() {
	defer c.stop(websocket.CloseGoingAway, "sound disconnected")
	ping := time.NewTicker(20 * time.Second)
	defer ping.Stop()
	for {
		select {
		case note := <-c.notes:
			c.conn.SetWriteDeadline(time.Now().Add(5 * time.Second))
			typ := websocket.BinaryMessage
			if c.room.walk {
				typ = websocket.TextMessage
			}
			if c.conn.WriteMessage(typ, note) != nil {
				return
			}
		case <-ping.C:
			if c.conn.WriteControl(websocket.PingMessage, nil, time.Now().Add(5*time.Second)) != nil {
				return
			}
		case <-c.done:
			return
		}
	}
}

var _ http.Handler = (*tenneySoundHub)(nil)
