// /board: lines people leave (approved by seb, then fading word by word over
// ten days) and a box for writing to seb, with replies found by a private key
// this browser keeps. Same worker, same rules as `ssh ssh.cbassuarez.com dm`.
// Main-site register: browser defaults, no stylesheet.

import { useEffect, useRef, useState } from 'react';

const SITE_DOMAIN = 'cbassuarez.com';
const TOKEN_KEY = 'cbassuarez:messages-token';
const TURNSTILE_ACTION = 'message_v1'; // keep in step with workers/seb-feed/src/messages/routes.ts

// A random key kept in this browser. It is the only thing that lets seb's
// reply find you here; the site stores just a keyed hash of it.
function browserToken() {
  try {
    const existing = window.localStorage.getItem(TOKEN_KEY);
    if (existing && /^[0-9a-f]{32,64}$/.test(existing)) return { token: existing, kept: true };
  } catch (_) { /* storage blocked: fall through to a session-only key */ }
  const bytes = crypto.getRandomValues(new Uint8Array(32));
  const token = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
  try {
    window.localStorage.setItem(TOKEN_KEY, token);
    return { token, kept: true };
  } catch (_) {
    return { token, kept: false };
  }
}

const ERRORS = {
  not_allowed_on_board: 'the board doesn’t take links, addresses or contact details. send those as a message instead.',
  message_required: 'write something first.',
  rate_limited: 'that’s enough for now. try again later.',
  daily_limit: 'that’s enough for today.',
  board_queue_full: 'the queue is full today. try again tomorrow.',
  inbox_full_today: 'the inbox is full today. try again tomorrow.',
  messages_unconfigured: 'messages aren’t switched on yet.',
};
const friendly = (code) => ERRORS[code] || (code && code.startsWith('turnstile') ? 'the verification didn’t go through. try again.' : 'that didn’t work. try again in a minute.');

function Header() {
  return (
    <>
      <center>
        <h1>{SITE_DOMAIN}</h1>
        <p>
          <i>board</i>
        </p>
        <p>
          [ <a href="/">home</a> ] [ <a href="/portfolio">portfolio</a> ] [ <a href="/works">works</a> ] [ <a href="/contact">contact</a> ]
        </p>
      </center>
      <hr />
    </>
  );
}

export default function BoardPage({ apiBase, loadTurnstile, siteKeyBuild }) {
  const [posts, setPosts] = useState(null);
  const [boardText, setBoardText] = useState('');
  const [dmText, setDmText] = useState('');
  const [status, setStatus] = useState({ board: '', dm: '', mail: '' });
  const [mail, setMail] = useState(null);
  const [siteKey, setSiteKey] = useState(siteKeyBuild || '');
  const [turnstileToken, setTurnstileToken] = useState('');
  const widgetHost = useRef(null);
  const widgetId = useRef(null);
  const identity = useRef(null);
  if (!identity.current && typeof window !== 'undefined') identity.current = browserToken();

  useEffect(() => {
    fetch(`${apiBase}/api/board`)
      .then((r) => (r.ok ? r.json() : { posts: [] }))
      .then((d) => setPosts(Array.isArray(d.posts) ? d.posts : []))
      .catch(() => setPosts([]));
  }, [apiBase]);

  useEffect(() => {
    if (siteKey) return;
    fetch(`${apiBase}/api/contact-config`)
      .then((r) => r.json())
      .then((d) => setSiteKey(String(d?.turnstileSiteKey || '')))
      .catch(() => {});
  }, [apiBase, siteKey]);

  useEffect(() => {
    if (!siteKey || !widgetHost.current) return undefined;
    let cancelled = false;
    loadTurnstile()
      .then((turnstile) => {
        if (cancelled || !widgetHost.current) return;
        widgetHost.current.innerHTML = '';
        widgetId.current = turnstile.render(widgetHost.current, {
          sitekey: siteKey,
          theme: 'light',
          action: TURNSTILE_ACTION,
          callback: (token) => setTurnstileToken(String(token || '')),
          'expired-callback': () => setTurnstileToken(''),
          'error-callback': () => setTurnstileToken(''),
        });
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [siteKey, loadTurnstile]);

  function resetTurnstile() {
    setTurnstileToken('');
    try {
      if (widgetId.current != null) window.turnstile?.reset(widgetId.current);
    } catch (_) { /* widget gone */ }
  }

  async function send(kind, text, clear) {
    if (!turnstileToken) {
      setStatus((s) => ({ ...s, [kind]: 'complete the verification first.' }));
      return;
    }
    setStatus((s) => ({ ...s, [kind]: 'sending…' }));
    try {
      const response = await fetch(`${apiBase}/api/${kind === 'board' ? 'board' : 'dm'}`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ text, token: identity.current?.token, turnstileToken }),
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) {
        setStatus((s) => ({ ...s, [kind]: friendly(data.error) }));
      } else {
        clear('');
        setStatus((s) => ({
          ...s,
          [kind]:
            kind === 'board'
              ? 'held for approval. once it’s up, it fades over ten days.'
              : 'sent. only I read it, and it fades over ten days once I have. check back below for a reply.',
        }));
      }
    } catch (_) {
      setStatus((s) => ({ ...s, [kind]: friendly('') }));
    }
    resetTurnstile();
  }

  async function checkMail() {
    setStatus((s) => ({ ...s, mail: 'checking…' }));
    try {
      const response = await fetch(`${apiBase}/api/mail`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ token: identity.current?.token }),
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(data.error);
      setMail(Array.isArray(data.messages) ? data.messages : []);
      setStatus((s) => ({ ...s, mail: '' }));
    } catch (error) {
      setStatus((s) => ({ ...s, mail: friendly(String(error?.message || '')) }));
    }
  }

  return (
    <>
      <Header />

      <h2>board</h2>
      <div style={{ maxWidth: '40em' }}>
        <p>
          Lines people left. Each one waits for me to approve it, then fades word by word over ten days. What&rsquo;s
          gone is gone from storage too, not just hidden.
        </p>
      </div>

      {posts === null ? (
        <p>
          <i>loading…</i>
        </p>
      ) : posts.length === 0 ? (
        <p>
          <i>nothing here right now.</i>
        </p>
      ) : (
        <div style={{ maxWidth: '40em' }}>
          {posts.map((post) => (
            <p key={post.id}>
              <small>{String(post.at).slice(0, 10)}</small>
              <br />
              <span style={{ whiteSpace: 'pre-wrap' }}>{post.text}</span>
            </p>
          ))}
        </div>
      )}

      <hr />

      <div style={{ maxWidth: '40em' }}>
        <p>
          <small>verification, for either form below:</small>
        </p>
        <div ref={widgetHost} />
        {!siteKey ? (
          <p>
            <small>verification is loading…</small>
          </p>
        ) : null}

        <h3>leave a line</h3>
        <form
          onSubmit={(event) => {
            event.preventDefault();
            send('board', boardText, setBoardText);
          }}
        >
          <textarea value={boardText} onChange={(e) => setBoardText(e.target.value)} maxLength={280} rows={3} cols={60} aria-label="a line for the board" />
          <br />
          <small>{Array.from(boardText).length}/280 · no links or contact details · </small>
          <button type="submit">post</button> <small>{status.board}</small>
        </form>

        <h3>write to me</h3>
        <p>
          Only I read these, and they fade over ten days once I have.{' '}
          {identity.current?.kept
            ? 'This browser keeps a private key so my reply can find you here.'
            : 'This browser won’t keep a key, so put an address in the message if you want an answer.'}
        </p>
        <form
          onSubmit={(event) => {
            event.preventDefault();
            send('dm', dmText, setDmText);
          }}
        >
          <textarea value={dmText} onChange={(e) => setDmText(e.target.value)} maxLength={2000} rows={6} cols={60} aria-label="a message to seb" />
          <br />
          <button type="submit">send</button> <small>{status.dm}</small>
        </form>

        <h3>replies</h3>
        <p>
          <button type="button" onClick={checkMail}>
            check for a reply
          </button>{' '}
          <small>{status.mail}</small>
        </p>
        {mail && mail.length === 0 ? (
          <p>
            <i>nothing here for this browser.</i>
          </p>
        ) : null}
        {mail
          ? mail.map((m) => (
              <p key={m.id}>
                <small>you, {String(m.sentAt).slice(0, 10)}</small>
                <br />
                <span style={{ whiteSpace: 'pre-wrap' }}>{m.text}</span>
                <br />
                {m.reply ? (
                  <>
                    <small>seb, {String(m.reply.at).slice(0, 10)}</small>
                    <br />
                    <span style={{ whiteSpace: 'pre-wrap' }}>{m.reply.text}</span>
                  </>
                ) : (
                  <small>(no reply yet)</small>
                )}
              </p>
            ))
          : null}

        <h3>from a terminal</h3>
        <pre>
          {`ssh ssh.cbassuarez.com board   read the board
ssh ssh.cbassuarez.com post    leave a line
ssh ssh.cbassuarez.com dm      write to me
ssh ssh.cbassuarez.com mail    my reply, if you wrote with a key
gemini://gemini.cbassuarez.com/board   the same, over gemini`}
        </pre>
      </div>
    </>
  );
}
