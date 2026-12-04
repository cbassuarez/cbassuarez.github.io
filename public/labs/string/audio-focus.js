/* One audible connection per explicitly shared anonymous listening session. */
(() => {
  'use strict';
  const STORAGE_KEY = 'prae:string:listen';
  const VALID_SESSION = /^[0-9a-f]{32}$/i;
  let sessionToken;

  class StringAudioFocus {
    static session() {
      if (sessionToken) return sessionToken;
      let fragment = location.hash;
      // The full-page lab uses a same-origin iframe. Pairing its outer URL
      // should work without changing the instrument's route or visible UI.
      if (!fragment) try { fragment = window.parent.location.hash; } catch (_) {}
      const linked = new URLSearchParams(fragment.replace(/^#/, '')).get('listen');
      let saved;
      try { saved = localStorage.getItem(STORAGE_KEY); } catch (_) {}
      if (VALID_SESSION.test(linked || '')) sessionToken = linked.toLowerCase();
      else if (VALID_SESSION.test(saved || '')) sessionToken = saved.toLowerCase();
      else {
        const bytes = new Uint8Array(16);
        crypto.getRandomValues(bytes);
        sessionToken = [...bytes].map(byte => byte.toString(16).padStart(2, '0')).join('');
      }
      try { localStorage.setItem(STORAGE_KEY, sessionToken); } catch (_) {}
      return sessionToken;
    }

    constructor(options) {
      this.options = options;
      this.context = null;
      this.gain = null;
      this.connected = false;
      this.claimed = false;
      this.active = false;
      this.activated = false;
      this.confirmed = false;
      this.pending = null;
      window.addEventListener('focus', () => this.claim());
      // Run before the original canvas pluck, including when returning to a
      // preempted tab. No round trip is added to its attack.
      window.addEventListener('pointerdown', () => this.claim(), true);
      window.addEventListener('pagehide', () => this.release());
      // Blur/visibility deliberately do not release a background SSH listener.
    }

    focused() { return document.hasFocus() && !document.hidden; }
    running() { return this.context?.state === 'running'; }

    attach(context, gain) {
      if (this.context === context && this.gain === gain) return;
      if (this.context) this.release();
      this.context = context;
      this.gain = gain;
      gain.gain.value = 0;
      this.active = false;
      this.activated = false;
      context.addEventListener('statechange', () => {
        if (this.context !== context) return;
        if (this.running()) this.claim();
        else this.release();
      });
      this.claim();
    }

    setActive(active) {
      active = Boolean(active && this.running());
      if (this.active === active) return;
      this.active = active;
      if (!this.gain || !this.context || this.context.state === 'closed') return;
      const param = this.gain.gain, now = this.context.currentTime;
      if (active && !this.activated) {
        // No sound exists on this fresh graph yet. Unity here preserves the
        // original first pluck envelope; later switches receive a declick ramp.
        param.value = 1;
        this.activated = true;
        return;
      }
      if (param.cancelAndHoldAtTime) param.cancelAndHoldAtTime(now);
      else { param.cancelScheduledValues(now); param.setValueAtTime(param.value, now); }
      param.setTargetAtTime(active ? 1 : 0, now, .008);
    }

    claim() {
      if (!this.running() || !this.focused()) return;
      if (this.claimed && this.active && (this.confirmed || !this.connected)) return;
      if (this.pending === 'claim') return;
      this.claimed = true;
      this.setActive(true);
      if (this.connected && this.options.send({ type: 'audio-focus', state: 'claim' }) !== false) this.pending = 'claim';
    }

    release() {
      if (this.claimed && this.connected) this.options.send({ type: 'audio-focus', state: 'release' });
      this.claimed = false;
      this.confirmed = false;
      this.pending = null;
      this.setActive(false);
    }

    network(connected) {
      this.connected = connected;
      if (!connected) { this.pending = null; this.confirmed = false; this.setActive(false); }
    }

    hello(audioActive) {
      // A hello was sent before any claim on this connection. It must not
      // briefly undo a newer optimistic pointer-down claim already in flight.
      if (!this.pending && typeof audioActive === 'boolean') this.setActive(audioActive);
      if (this.running() && this.focused()) {
        if (!this.pending && !this.active) this.claim();
      } else if (this.running() && this.claimed && !this.pending && this.connected) {
        // Restore background eligibility after reconnect without stealing from
        // an already audible paired tab. Wait for the server's actual grant.
        this.setActive(false);
        if (this.options.send({ type: 'audio-focus', state: 'resume' }) !== false) this.pending = 'resume';
      }
    }

    receive(message) {
      if (message?.type !== 'audio-focus' || typeof message.active !== 'boolean') return;
      this.pending = null;
      this.confirmed = message.active;
      this.setActive(message.active);
    }
  }
  window.StringAudioFocus = StringAudioFocus;
})();
