/* String's shared hold gesture and bounded live-voice lifecycle. */
(() => {
  'use strict';
  const HOLD_MS = 180;
  const UPDATE_MS = 50;
  const HEARTBEAT_MS = 500;
  const REMOTE_LEASE_MS = 3500;
  const RELEASE_MS = 2200;
  const MAX_VOICES = 16;
  // One octave per viewport of held travel, relative to the original note.
  // Initial plucks still use String's full position-to-pitch range.
  const BEND_POSITION_GAIN = Math.log(2) / Math.log(1046.5 / 41.2);
  const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, Number(v)));

  class StringBowController {
    constructor(options) {
      this.options = options;
      this.voices = new Map();
      this.retiring = new Set();
      this.fading = new Set();
      this.gesture = null;
      this.ownBowId = null;
      this.connected = false;
      this.sequence = 0;
      const canvas = options.canvas;
      canvas.addEventListener('pointerdown', event => this.pointerDown(event));
      canvas.addEventListener('pointermove', event => this.pointerMove(event));
      canvas.addEventListener('pointerup', event => this.finishPointer(event));
      canvas.addEventListener('pointercancel', event => this.finishPointer(event));
      canvas.addEventListener('lostpointercapture', event => this.finishPointer(event));
      window.addEventListener('blur', () => this.cancelGesture());
      document.addEventListener('visibilitychange', () => { if (document.hidden) this.cancelGesture(); });
      window.addEventListener('pagehide', () => { this.cancelGesture(); this.releaseRemotes(); });
      this.leaseTimer = setInterval(() => {
        const now = Date.now();
        for (const entry of this.voices.values()) {
          if (entry.key !== 'local' && entry.active && now - entry.at > REMOTE_LEASE_MS) this.release(entry.key);
        }
      }, 500);
    }

    network(connected, ownBowId = this.ownBowId) {
      const wasConnected = this.connected;
      this.connected = connected;
      this.ownBowId = ownBowId;
      if (!connected) { this.cancelGesture(); this.releaseRemotes(); }
      else if (!wasConnected && this.gesture?.bowing) this.send('start', this.gesture);
    }

    send(state, gesture = this.gesture) {
      if (!this.connected || !gesture) return;
      // Never queue duration controls: replaying an old start can stick a note.
      this.options.send({ type: 'bow', state, x: gesture.x, y: gesture.y, pressure: gesture.pressure });
    }

    pointerDown(event) {
      const context = this.options.ensureAudio();
      if (!context) return;
      if (context.state === 'suspended') context.resume().then(() => this.audioState()).catch(() => {});
      // Preserve String's original immediate pointer-down pluck, using the
      // original event, before considering ownership of an added held bow.
      this.options.tap(event);
      if (this.gesture || event.isPrimary === false || (event.button !== undefined && event.button !== 0)) return;
      const x = clamp(event.clientX / innerWidth, 0, 1), y = clamp(event.clientY / innerHeight, 0, 1);
      const g = { id: ++this.sequence, pointerId: event.pointerId, x, y, startY: event.clientY,
        startX: x, startClientX: event.clientX, viewportWidth: Math.max(1, innerWidth),
        pressure: this.pressure(event, null), bowing: false, lastSent: 0 };
      this.gesture = g;
      this.options.cursor(x);
      try { this.options.canvas.setPointerCapture(event.pointerId); } catch (_) {}
      g.timer = setTimeout(() => {
        if (this.gesture !== g) return;
        g.bowing = true;
        this.start('local', { who: this.options.who(), source: 'web', x: g.x, y: g.y, pressure: g.pressure });
        this.send('start', g);
        g.heartbeat = setInterval(() => {
          if (this.gesture === g && g.bowing) {
            this.send('update', g);
            const entry = this.voices.get('local');
            if (entry) this.ensureVoice(entry);
          }
        }, HEARTBEAT_MS);
      }, HOLD_MS);
    }

    pressure(event, gesture) {
      if (event.pointerType === 'pen' && Number(event.pressure) > 0) return clamp(event.pressure, .03, 1);
      const force = Number(event.webkitForce);
      if (Number.isFinite(force) && force > 1) return clamp((force - 1) / 2, .03, 1);
      return gesture ? clamp(.45 + (gesture.startY - event.clientY) / 160, .03, 1) : .45;
    }

    pointerMove(event) {
      const g = this.gesture;
      if (!g || event.pointerId !== g.pointerId) return;
      g.x = clamp(g.startX + (event.clientX - g.startClientX) / g.viewportWidth * BEND_POSITION_GAIN, 0, 1);
      g.pressure = this.pressure(event, g);
      g.y = clamp(event.clientY / innerHeight, 0, 1);
      // Horizontal travel bends the starting note; vertical travel controls pressure.
      // Both update the held material without restarting its contact or phase.
      this.options.cursor(g.x);
      if (!g.bowing) return;
      this.start('local', { who: this.options.who(), source: 'web', x: g.x, y: g.y, pressure: g.pressure });
      const now = performance.now();
      if (now - g.lastSent >= UPDATE_MS) { g.lastSent = now; this.send('update', g); }
    }

    finishPointer(event) {
      if (!this.gesture || event.pointerId !== this.gesture.pointerId) return;
      this.cancelGesture();
    }

    cancelGesture() {
      const g = this.gesture;
      if (!g) return;
      this.gesture = null;
      clearTimeout(g.timer); clearInterval(g.heartbeat);
      if (g.bowing) { this.send('end', g); this.release('local'); }
      try {
        if (this.options.canvas.hasPointerCapture(g.pointerId)) this.options.canvas.releasePointerCapture(g.pointerId);
      } catch (_) {}
    }

    frequency(who, x) {
      const id = this.options.identity(who);
      return 41.2 * Math.pow(1046.5 / 41.2, x) * Math.pow(2, id.octaveShift + id.detuneCents / 1200);
    }

    start(key, event) {
      if (!event?.who || !Number.isFinite(event.x) || !Number.isFinite(event.pressure)) return;
      const frequency = this.frequency(event.who, clamp(event.x, 0, 1));
      let entry = this.voices.get(key);
      if (entry && entry.who !== event.who) {
        this.voices.delete(key); this.retire(entry); entry = null;
      }
      if (!entry) {
        entry = { key, who: event.who, frequency, voice: null, pending: null, active: true, audioHeld: false, audioGeneration: 0 };
        this.voices.set(key, entry);
      }
      clearTimeout(entry.disposal);
      entry.frequency = frequency;
      entry.active = true; entry.at = Date.now(); entry.x = clamp(event.x, 0, 1);
      entry.y = clamp(Number.isFinite(event.y) ? event.y : .5, 0, 1);
      entry.pressure = clamp(event.pressure, .03, 1); entry.source = event.source;
      this.options.activity(entry, true);
      this.ensureVoice(entry);
    }

    ensureVoice(entry) {
      const context = this.options.context();
      // Receiving a room message never enables sound without the existing local
      // Play String/tap gesture. Keep current state for that gesture to unlock.
      if (!context || context.state !== 'running' || !entry.active) return;
      if (entry.voice && entry.context !== context) this.dispose(entry);
      if (entry.pending && entry.pendingContext !== context) {
        entry.audioGeneration += 1;
        entry.pending = null; entry.pendingContext = null;
      }
      if (entry.voice) {
        entry.voice.send({ type: entry.audioHeld ? 'pressure' : 'start', pressure: entry.pressure, frequency: entry.frequency });
        const pan = (entry.x - .5) * 1.4;
        if (entry.pan && entry.panTarget !== pan) {
          entry.pan.pan.setTargetAtTime(pan, context.currentTime, .015);
          entry.panTarget = pan;
        }
        entry.audioHeld = true;
        return;
      }
      if (entry.pending) return;
      // Keep all connection/visual state, but do not let a busy room create an
      // unbounded audio graph. Updates to a waiting voice never evict/retrigger
      // the currently audible notes. The visitor's own gesture gets a slot.
      const playing = [...this.voices.values()].filter(v => v.voice || v.pending);
      if (playing.length + this.retiring.size + this.fading.size >= MAX_VOICES) {
        const victim = playing.find(v => !v.active && v.voice)
          || (entry.key === 'local' && playing.find(v => v.key !== 'local' && v.voice));
        if (!victim) return;
        this.dispose(victim, true);
        victim.audioHeld = false;
      }
      const audioGeneration = ++entry.audioGeneration;
      const gesture = entry.key === 'local' ? this.gesture : null;
      entry.pendingContext = context;
      const pending = window.GlassThreadV3.createLive(context, { frequency: entry.frequency }).then(voice => {
        if (this.voices.get(entry.key) !== entry || !entry.active || entry.audioGeneration !== audioGeneration
          || context !== this.options.context() || context.state !== 'running') {
          voice.disconnect(); return;
        }
        entry.voice = voice;
        entry.context = context;
        entry.gain = context.createGain();
        // The shared bus is .45. This fixed calibration restores the audition
        // level without changing the approved material or pressure dynamics.
        entry.gain.gain.value = entry.key === 'local' ? 1.35 : 1.15;
        let destination = entry.gain;
        if (context.createStereoPanner) {
          entry.pan = context.createStereoPanner();
          entry.panTarget = (entry.x - .5) * 1.4;
          entry.pan.pan.value = entry.panTarget;
          voice.node.connect(entry.pan); entry.pan.connect(destination);
        } else voice.node.connect(destination);
        destination.connect(this.options.output());
        voice.send({ type: 'start', pressure: entry.pressure, frequency: entry.frequency }); entry.audioHeld = true;
      }).catch(() => {
        // A failed audio module never creates an unowned lasting network bow.
        if (entry.key === 'local' && this.voices.get('local') === entry && entry.pending === pending
          && entry.audioGeneration === audioGeneration && context === this.options.context()
          && this.gesture === gesture) this.cancelGesture();
      }).finally(() => {
        if (entry.pending === pending) { entry.pending = null; entry.pendingContext = null; }
        if (entry.active && this.voices.get(entry.key) === entry && context !== this.options.context()) this.ensureVoice(entry);
      });
      entry.pending = pending;
    }

    release(key) {
      const entry = this.voices.get(key);
      if (!entry || !entry.active) return;
      entry.active = false; entry.audioHeld = false;
      this.options.activity(entry, false);
      if (entry.voice) entry.voice.release();
      clearTimeout(entry.disposal);
      entry.disposal = setTimeout(() => {
        if (this.voices.get(key) !== entry || entry.active) return;
        this.voices.delete(key); this.dispose(entry);
      }, RELEASE_MS);
    }

    retire(entry) {
      entry.active = false; entry.audioHeld = false;
      this.options.activity(entry, false);
      clearTimeout(entry.disposal);
      if (entry.voice) entry.voice.release();
      this.retiring.add(entry);
      entry.disposal = setTimeout(() => this.dispose(entry), RELEASE_MS);
      this.trimTails();
    }

    trimTails() {
      while (this.retiring.size + this.fading.size > 4) {
        const fade = this.fading.values().next().value;
        if (fade) fade.disconnect();
        else this.dispose(this.retiring.values().next().value);
      }
    }

    dispose(entry, fade = false) {
      clearTimeout(entry.disposal);
      entry.audioGeneration += 1;
      entry.pending = null; entry.pendingContext = null;
      const voice = entry.voice, gain = entry.gain, pan = entry.pan;
      entry.voice = null; entry.gain = null; entry.pan = null;
      const disconnect = () => { voice?.disconnect(); gain?.disconnect(); pan?.disconnect(); };
      if (fade && gain && entry.context?.state === 'running') {
        gain.gain.setTargetAtTime(0, entry.context.currentTime, .008);
        const tail = { timer: null, disconnect: () => {
          clearTimeout(tail.timer); disconnect(); this.fading.delete(tail);
        } };
        tail.timer = setTimeout(tail.disconnect, 40);
        this.fading.add(tail);
        this.trimTails();
      } else disconnect();
      this.retiring.delete(entry);
      if (!entry.active && this.voices.get(entry.key) === entry) this.voices.delete(entry.key);
    }

    receive(event) {
      if (!event?.id) return;
      if (event.id === this.ownBowId) {
        if (event.state === 'end') this.cancelGesture();
        return;
      }
      const key = 'remote:' + event.id;
      const entry = this.voices.get(key);
      if (entry && Number(event.t) < (entry.serverTime || 0)) return;
      if (event.state === 'end') this.release(key);
      else if (event.state === 'start' || event.state === 'update') {
        this.start(key, event);
        const current = this.voices.get(key);
        if (current) current.serverTime = Number(event.t) || 0;
      }
    }

    releaseRemotes() {
      for (const key of this.voices.keys()) if (key !== 'local') this.release(key);
    }

    audioState() {
      const running = this.options.context()?.state === 'running';
      if (!running) {
        this.cancelGesture();
        for (const entry of this.voices.values()) {
          entry.audioHeld = false;
          if (entry.voice) entry.voice.release();
        }
      } else {
        for (const entry of this.voices.values()) {
          if (entry.active && (entry.key === 'local' || Date.now() - entry.at < REMOTE_LEASE_MS)) this.ensureVoice(entry);
        }
      }
    }
  }
  window.StringBowController = StringBowController;
})();
