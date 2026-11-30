import { useEffect, useState } from 'react';

// /portfolio and its case studies.
// Main-site register: browser defaults, the 1995 shell, no stylesheet. The only
// inline styles set a reading measure and lay figures side by side.
// Every claim links to the file, release or commit that shows it. Evidence
// links are pinned to a commit so they keep pointing at what was true.

const SITE_DOMAIN = 'cbassuarez.com';
const NUS_SHA = '3566ee53c6ea4059da47ebfa05848db785a90bbe';
const nusFile = (path) => `https://github.com/cbassuarez/nus/blob/${NUS_SHA}/${path}`;
const NUS_MEDIA = '/media/portfolio/nus';

const MEASURE = { maxWidth: '40em' };

// Phones get figures one per row; a 1995 table doesn't reflow on its own.
function useNarrow() {
  const query = '(max-width: 700px)';
  const [narrow, setNarrow] = useState(() => typeof window !== 'undefined' && window.matchMedia(query).matches);
  useEffect(() => {
    const mq = window.matchMedia(query);
    const onChange = () => setNarrow(mq.matches);
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, []);
  return narrow;
}

function Header({ subtitle }) {
  return (
    <>
      <center>
        <h1>{SITE_DOMAIN}</h1>
        <p>
          <i>{subtitle}</i>
        </p>
        <p>
          [ <a href="/">home</a> ] [ <a href="/portfolio">portfolio</a> ] [ <a href="/works">works</a> ] [ <a href="/labs">labs</a> ] [ <a href="/about">about</a> ] [ <a href="/contact">contact</a> ]
        </p>
      </center>
      <hr />
    </>
  );
}

// "[ label ]" evidence link, in the site's bracket idiom.
function Ev({ href, children }) {
  return (
    <small>
      {' '}[ <a href={href} target="_blank" rel="noreferrer">{children}</a> ]
    </small>
  );
}

function Figure({ src, alt, caption, width = '100%' }) {
  return (
    <p>
      <a href={src}>
        <img src={src} alt={alt} width={width} style={{ display: 'block', border: '1px solid #999' }} loading="lazy" />
      </a>
      {caption ? <small>{caption}</small> : null}
    </p>
  );
}

// Side-by-side figures, the period way: a table.
function FigureRow({ items }) {
  const narrow = useNarrow();
  if (narrow) {
    return items.map((item) => <Figure key={item.src} src={item.src} alt={item.alt} caption={item.caption} />);
  }
  return (
    <table width="100%" cellPadding="0" cellSpacing="8" border="0">
      <tbody>
        <tr>
          {items.map((item) => (
            <td key={item.src} valign="top" width={`${Math.floor(100 / items.length)}%`}>
              <a href={item.src}>
                <img src={item.src} alt={item.alt} width="100%" style={{ display: 'block', border: '1px solid #999' }} loading="lazy" />
              </a>
              <small>{item.caption}</small>
            </td>
          ))}
        </tr>
      </tbody>
    </table>
  );
}

export function PortfolioIndexPage() {
  return (
    <>
      <Header subtitle="portfolio" />

      <h2>portfolio</h2>
      <div style={MEASURE}>
        <p>
          Three projects, written up once for whoever is reading. Each one starts with the thing itself, so
          you can run it, and every claim links to the file, release or commit behind it. If a link
          doesn&rsquo;t back up its sentence, the sentence is wrong.
        </p>
        <p>
          How I design: rules instead of boxes, shape before color, and nothing on screen that doesn&rsquo;t
          carry information. This site follows the same rule. It uses the browser&rsquo;s own defaults, so the
          color comes from the work.
        </p>
      </div>

      <table cellPadding="8" cellSpacing="0" border="0" width="100%">
        <tbody>
          <tr>
            <td valign="top" width="240">
              <a href="/portfolio/nus">
                <img src={`${NUS_MEDIA}/thumb.png`} alt="nus: a terminal and a browser page side by side in one window" width="240" style={{ display: 'block', border: '1px solid #999' }} />
              </a>
            </td>
            <td valign="top">
              <b><a href="/portfolio/nus">nus</a></b> · 2026
              <br />
              A terminal, browser and editor in one window, for work that crosses platforms. I designed the
              interaction model and the design system and wrote the Rust; 16 preview releases in under six weeks.
              <br />
              <small>
                [ <a href="/portfolio/nus">case study</a> ] [ <a href="https://github.com/cbassuarez/nus/releases" target="_blank" rel="noreferrer">download</a> ] [ <a href="https://github.com/cbassuarez/nus" target="_blank" rel="noreferrer">source</a> ] [ <a href="https://cbassuarez.com/nus.dev/" target="_blank" rel="noreferrer">nus site</a> ]
              </small>
            </td>
          </tr>
          <tr>
            <td valign="top" width="240">
              <img src="/media/portfolio/agents-thumb.png" alt="The nus assistant answering beside a terminal" width="240" style={{ display: 'block', border: '1px solid #999' }} />
            </td>
            <td valign="top">
              <b>the loop between a person and an agent</b> · 2025–2026
              <br />
              What an assistant may see, keep and do: nus&rsquo;s assistant and agent runtime, Viable Prompt
              Protocol, and the OpenClaw harness I use at Ideum, read through my research on second-order
              cybernetics.
              <br />
              <small>[ case study in progress ] [ <a href="https://viableprompt.org" target="_blank" rel="noreferrer">viableprompt.org</a> ]</small>
            </td>
          </tr>
          <tr>
            <td valign="top" width="240">
              <a href="/labs/tell-me-about-your-day">
                <img src="/labs/stills/tell-me-about-your-day.webp" alt="tell me about your day: the submission page" width="240" style={{ display: 'block', border: '1px solid #999' }} />
              </a>
            </td>
            <td valign="top">
              <b>tell me about your day</b> · 2026
              <br />
              A public submission piece that ends at a thermal printer: a web form, moderation, a bridge in the
              room, and a daily archive.
              <br />
              <small>[ case study in progress ] [ <a href="/labs/tell-me-about-your-day">the piece</a> ]</small>
            </td>
          </tr>
        </tbody>
      </table>

      <hr />
      <p>
        <small>
          also: <a href="/labs/string">String</a> (a shared string instrument) · <a href="/labs/corpus">(to)complete</a> (one
          sentence, changed by visitation) · <a href="https://tenney.app" target="_blank" rel="noreferrer">Tenney</a> (a
          just-intonation tuner for iOS and macOS) · <a href="https://cbassuarez.github.io/phase-space/" target="_blank" rel="noreferrer">phase-space</a> (a
          strange-attractor instrument) · <a href="/labs">everything live</a>
        </small>
      </p>
    </>
  );
}

export function NusCaseStudyPage() {
  return (
    <>
      <Header subtitle="portfolio · nus" />

      <p>
        <small>
          [ <a href="/portfolio">portfolio</a> ]
        </small>
      </p>
      <h2>nus</h2>
      <div style={MEASURE}>
        <p>
          A terminal, browser and editor in one window. Open source (MIT) for Windows, macOS and Linux. I
          designed it and built it between September 15 and October 28, 2026.
        </p>
        <p>
          <small>
            [ <a href="https://github.com/cbassuarez/nus/releases" target="_blank" rel="noreferrer">download a preview</a> ] [ <a href="https://github.com/cbassuarez/nus" target="_blank" rel="noreferrer">source</a> ] [ <a href="https://cbassuarez.com/nus.dev/" target="_blank" rel="noreferrer">nus site</a> ]
          </small>
        </p>
      </div>

      <p>
        <video
          src={`${NUS_MEDIA}/browser.mp4`}
          poster={`${NUS_MEDIA}/browser-poster.png`}
          controls
          muted
          playsInline
          preload="none"
          width="100%"
          style={{ display: 'block', border: '1px solid #999' }}
        />
        <small>A page, native Find, its source, and a kept link, in one workspace.</small>
      </p>

      <h3>the problem</h3>
      <div style={MEASURE}>
        <p>
          My work at Ideum crosses platforms and disciplines. For one task the terminal, the browser, the
          editor, the running processes and the assistant each lived in a separate app. nus gives them one
          window model: spaces, tabs and splits, where a shell and a page are peers. A URL typed at a prompt
          opens beside its shell, and a ports board traces each listening port back to the shell that
          started it.
          <Ev href={nusFile('README.md')}>README</Ev>
        </p>
      </div>

      <h3>one direction out of three</h3>
      <div style={MEASURE}>
        <p>
          Before writing the app I drew three complete directions on the same scene: the same test run, the
          same waiting agent, the same localhost page. Aurora was soft and rounded. Instrument framed each
          pane like a device, with readouts for refresh rate and latency. Broadsheet used rules instead of
          boxes. I chose Broadsheet on September 16 and kept the other two on the canvas as a record, marked
          as not being built.
          <Ev href={nusFile('design/canvas.json')}>the canvas</Ev>
          <Ev href={nusFile('design/Aurora.dc.html')}>Aurora</Ev>
        </p>
      </div>
      <FigureRow
        items={[
          { src: `${NUS_MEDIA}/direction-aurora.png`, alt: 'Aurora direction: rounded, soft palette overlay', caption: 'Aurora · drawn, not built' },
          { src: `${NUS_MEDIA}/workspace-16x10.png`, alt: 'Broadsheet as shipped: a dev server beside its page in nus', caption: 'Broadsheet · as shipped' }
        ]}
      />

      <h3>the system</h3>
      <div style={MEASURE}>
        <p>
          Broadsheet was written down as tokens before it was code: paper and ink for both themes, six
          space signals that are the only chrome color, ANSI 0–15 per theme, one type ramp, four rule
          weights and fixed spacing. Two of its principles carry the rest: hierarchy by weight and case,
          never by color; nothing blurs.
          <Ev href={nusFile('design/Tokens.dc.html')}>tokens</Ev>
        </p>
        <p>
          A theme in nus is a complete recipe, not a palette. Choosing one sets the UI, terminal, code and
          prose fonts, their size, leading and measure, the cursor&rsquo;s shape and motion, and the home
          artwork. Ten originals ship, five with light text and five with dark, and a regression script switches through
          them and screenshots each one.
          <Ev href={nusFile('docs/DESIGN.md')}>DESIGN.md</Ev>
          <Ev href={nusFile('scripts/check-themes.py')}>check-themes.py</Ev>
        </p>
      </div>
      <Figure
        src={`${NUS_MEDIA}/tokens.png`}
        alt="The Broadsheet token board: paper and ink, space signals, ANSI colors, type, rules and spacing"
        caption="The token board, paper and ink."
      />

      <h3>the hatch at rest: three answers, one pick</h3>
      <div style={MEASURE}>
        <p>
          The hatch is nus&rsquo;s quick terminal. Closed, it still has to say what is running, what needs
          you and what failed, on screens without a notch to hide in. I drew three answers: a 5 px seam, a
          tab of lamps, and the icon orbiting on a cord. I picked lamps on October 9. Shape carries the
          state (a breathing square is running, a diamond needs you, a circle finished, a hatched square
          failed), so it reads the same in a theme whose signal color is its ink.
          <Ev href={nusFile('spikes/composite/src/hatch_lamps.rs')}>hatch_lamps.rs</Ev>
        </p>
        <p>
          The board for lamps also states the case against it: it is a widget more than an ornament, it is
          the least beautiful of the three, and 7 px lamps are tight targets for touch.
          <Ev href={nusFile('design/HatchLamps.dc.html')}>the board</Ev>
        </p>
      </div>
      <FigureRow
        items={[
          { src: `${NUS_MEDIA}/hatch-seam.png`, alt: 'Hatch direction A: a 5 pixel seam', caption: 'A · Seam' },
          { src: `${NUS_MEDIA}/hatch-lamps.png`, alt: 'Hatch direction B: a tab of lamps, with for and against notes', caption: 'B · Lamps (picked)' },
          { src: `${NUS_MEDIA}/hatch-orbit.png`, alt: 'Hatch direction C: the icon orbiting on a cord', caption: 'C · Orbit' }
        ]}
      />
      <Figure src={`${NUS_MEDIA}/hatch-shipped.png`} alt="The shipped hatch in nus" caption="Lamps, shipped." />

      <div style={MEASURE}>
        <p>
          Every contested part of the app went through the same process: three directions on the same
          content, a common-ground board for what all three had to share, and a written pick. That covered
          the sidebar header, tab drag, tab state, bookmarks, notifications and downloads.
          <Ev href={nusFile('design/canvas.json')}>all ten pages</Ev>
        </p>
      </div>

      <h3>whose machine it is</h3>
      <div style={MEASURE}>
        <ul>
          <li>
            No account. The profile is a name, a face and a start date in a file on your machine. Sync
            between devices is sealed with a key you copy and travels through a folder or git remote you
            already have.
            <Ev href={nusFile('README.md')}>README</Ev>
          </li>
          <li>
            The assistant sees the shell, the block in focus and the page beside it. Its skills come from
            rules you write, and its memory is a file you can open.
            <Ev href={nusFile('README.md')}>README</Ev>
          </li>
          <li>
            For a managed agent runtime (designed, not built yet) I wrote the trust boundary first. Sending
            context to a model and running a command are separate approvals, and text on a page or in a
            repository can never grant a permission.
            <Ev href={nusFile('docs/MANAGED_AGENT_RUNTIME.md')}>the design</Ev>
          </li>
          <li>
            Known limit: no Chrome extensions, because windowless CEF can&rsquo;t host them. The doc lays out
            the wall and the routes through it.
            <Ev href={nusFile('docs/EXTENSIONS.md')}>EXTENSIONS.md</Ev>
          </li>
        </ul>
      </div>

      <h3>shipping</h3>
      <div style={MEASURE}>
        <p>
          16 preview releases between September 20 and October 28, 2026, for Windows, macOS and Linux, with
          CI on main, a Homebrew tap and a security policy. 337 commits; 58 of them were written by Claude
          as a coding agent.
          <Ev href="https://github.com/cbassuarez/nus/releases">releases</Ev>
          <Ev href={nusFile('.github/workflows/ci.yml')}>ci.yml</Ev>
          <Ev href={nusFile('SECURITY.md')}>SECURITY.md</Ev>
        </p>
      </div>

      <hr />
      <p>
        <small>
          [ <a href="/portfolio">back to portfolio</a> ] [ <a href="https://github.com/cbassuarez/nus/releases" target="_blank" rel="noreferrer">download</a> ] [ <a href="https://github.com/cbassuarez/nus" target="_blank" rel="noreferrer">source</a> ]
        </small>
      </p>
    </>
  );
}
