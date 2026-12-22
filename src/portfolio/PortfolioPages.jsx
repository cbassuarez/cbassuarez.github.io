// /portfolio and its case studies.
// Main-site register: browser defaults, the 1995 shell.
// Scoped layout rules preserve the desktop composition
// while allowing figures and entries to reflow on mobile.
// Every claim links to the file, release or commit that shows it.

const SITE_NAME = 'seb suarez';
const NUS_SHA = '3566ee53c6ea4059da47ebfa05848db785a90bbe';
const nusFile = (path) =>
  `https://github.com/cbassuarez/nus/blob/${NUS_SHA}/${path}`;
const NUS_MEDIA = '/media/portfolio/nus';

const MEASURE = {
  maxWidth: '40em',
  overflowWrap: 'anywhere',
};

const MEDIA_STYLE = {
  display: 'block',
  border: '1px solid #999',
  maxWidth: '100%',
  height: 'auto',
  boxSizing: 'border-box',
};

const TERMINAL_THUMB_STYLE = {
  whiteSpace: 'pre-wrap',
  overflowWrap: 'anywhere',
  fontSize: '12px',
  border: '1px solid #999',
  padding: '8px',
  margin: 0,
  width: '240px',
  maxWidth: '100%',
  boxSizing: 'border-box',
};

const PORTFOLIO_LAYOUT = `
  .portfolio-entries,
  .portfolio-figures {
    width: 100%;
    max-width: 100%;
    table-layout: fixed;
  }

  .portfolio-entries td,
  .portfolio-figures td {
    overflow-wrap: anywhere;
    min-width: 0;
    box-sizing: border-box;
  }

  .portfolio-entries img,
  .portfolio-figures img {
    max-width: 100%;
    height: auto;
    box-sizing: border-box;
  }

  .portfolio-entries pre {
    white-space: pre-wrap;
    overflow-wrap: anywhere;
    max-width: 100%;
    box-sizing: border-box;
  }

  @media (max-width: 700px) {
    .portfolio-entries,
    .portfolio-entries tbody,
    .portfolio-entries tr,
    .portfolio-entries td,
    .portfolio-figures,
    .portfolio-figures tbody,
    .portfolio-figures tr,
    .portfolio-figures td {
      display: block;
      width: 100%;
      max-width: 100%;
      box-sizing: border-box;
    }

    .portfolio-entries tr {
      margin-bottom: 1.5em;
    }

    .portfolio-entries td,
    .portfolio-figures td {
      padding: 0;
    }

    .portfolio-entries td + td {
      padding-top: 0.5em;
    }

    .portfolio-entries td:first-child img {
      width: 100%;
    }

    .portfolio-entries td:first-child pre {
      width: 100% !important;
    }

    .portfolio-figures td {
      margin-bottom: 1em;
    }

    .portfolio-figures td:last-child {
      margin-bottom: 0;
    }
  }
`;

const ext = {
  target: '_blank',
  rel: 'noreferrer',
};

function Header({ subtitle }) {
  return (
    <>
      <style>{PORTFOLIO_LAYOUT}</style>

      <center>
        <h1>{SITE_NAME}</h1>

        <p>
          <i>{subtitle}</i>
        </p>

        <p>
          [ <a href="/">home</a> ]{' '}
          [ <a href="/portfolio">portfolio</a> ]{' '}
          [ <a href="/works">works</a> ]{' '}
          [ <a href="/labs">labs</a> ]{' '}
          [ <a href="/about">about</a> ]{' '}
          [ <a href="/contact">contact</a> ]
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
      {' '}[ <a href={href} {...ext}>{children}</a> ]
    </small>
  );
}

function Figure({ src, alt, caption, width = '100%' }) {
  return (
    <p>
      <a href={src}>
        <img
          src={src}
          alt={alt}
          style={{
            ...MEDIA_STYLE,
            width,
          }}
          loading="lazy"
        />
      </a>

      {caption ? <small>{caption}</small> : null}
    </p>
  );
}

// Side-by-side figures on desktop, stacked on mobile.
function FigureRow({ items }) {
  return (
    <table
      className="portfolio-figures"
      width="100%"
      cellPadding="0"
      cellSpacing="8"
      border="0"
    >
      <tbody>
        <tr>
          {items.map((item) => (
            <td
              key={item.src}
              valign="top"
              width={`${Math.floor(100 / items.length)}%`}
            >
              <a href={item.src}>
                <img
                  src={item.src}
                  alt={item.alt}
                  style={{
                    ...MEDIA_STYLE,
                    width: '100%',
                  }}
                  loading="lazy"
                />
              </a>

              {item.caption ? (
                <small>{item.caption}</small>
              ) : null}
            </td>
          ))}
        </tr>
      </tbody>
    </table>
  );
}

// One row: thumbnail on the left, description on the right.
// On narrow viewports, CSS stacks the cells.
function Entry({ thumb, children }) {
  return (
    <tr>
      <td valign="top" width="240">
        {thumb}
      </td>

      <td valign="top">
        {children}
      </td>
    </tr>
  );
}

function Thumb({ href, src, alt, external = true }) {
  return (
    <a href={href} {...(external ? ext : {})}>
      <img
        src={src}
        alt={alt}
        width="240"
        style={MEDIA_STYLE}
        loading="lazy"
      />
    </a>
  );
}

function Links({ items }) {
  return (
    <small>
      {items.map(([label, href], index) => (
        <span key={label}>
          {index > 0 ? ' ' : ''}
          [ <a
              href={href}
              {...(href.startsWith('http') ? ext : {})}
            >
              {label}
            </a> ]
        </span>
      ))}
    </small>
  );
}

export function PortfolioIndexPage() {
  return (
    <>
      <Header subtitle="portfolio" />

      <h2>portfolio</h2>

      <div style={MEASURE}>
        <p>
          Here are a couple pertinent projects I have been working
          on. This was last updated December 22, 2026.
        </p>

        <p>
          Click on an object to learn more, interact with the
          actual source, etc. Dig away! To learn more about my
          corporate work, which is largely private, reach out via
          email at <a href="mailto:contact@cbassuarez.com">contact@cbassuarez.com</a>.
        </p>
      </div>

      <table
        className="portfolio-entries"
        cellPadding="8"
        cellSpacing="0"
        border="0"
        width="100%"
      >
        <tbody>
          <Entry
            thumb={
              <Thumb
                href="/portfolio/nus"
                external={false}
                src={`${NUS_MEDIA}/thumb.png`}
                alt="nus: a terminal and a browser page side by side in one window"
              />
            }
          >
            <b><a href="/portfolio/nus">nus</a></b> · 2026
            <br />
            A terminal multiplexer, internet browser and code
            editor in one window, available cross-platform. I
            needed a robust editor for work across all major OS
            platforms, and I found certain limitations on one
            platform or service model, so I wrote one myself for
            the kind of work I needed to do. I designed the
            interaction model and the design system and wrote
            the Rust; 16 preview releases in under six weeks.
            <br />

            <Links
              items={[
                ['case study', '/portfolio/nus'],
                ['download', 'https://github.com/cbassuarez/nus/releases'],
                ['source', 'https://github.com/cbassuarez/nus'],
                ['nus site', 'https://cbassuarez.com/nus.dev/'],
              ]}
            />
          </Entry>

          <Entry
            thumb={
              <Thumb
                href="https://tenney.app"
                src="/media/portfolio/tenney.png"
                alt="Tenney: the pitch lattice on an iPhone"
              />
            }
          >
            <b>
              <a href="https://tenney.app" {...ext}>Tenney</a>
            </b> · 2025–2026
            <br />
            A just-intonation tuner, lattice and scale builder
            for performers. Pitch ratios up to the 31-limit
            are represented as lattice you can touch and hear.
            iOS and macOS today; the Android app is being built
            against the same test fixtures, so both have to give
            the same answers.
            <br />

            <Links
              items={[
                ['tenney.app', 'https://tenney.app'],
                ['source', 'https://github.com/stagedevices/Tenney'],
              ]}
            />
          </Entry>

          <Entry
            thumb={
              <Thumb
                href="/labs/continuonet/"
                external={false}
                src="/media/portfolio/continuonet.png?v=2"
                alt="ContinuoNet: a crowned creature from a medieval manuscript plays a jawbone to a dancing dog, both standing on a staff of figured bass"
              />
            }
          >
            <b>
              <a href="/labs/continuonet/">ContinuoNet</a>
            </b> · 2026
            <br />
            A neural network that realizes figured bass. Give it
            a bass line and its figures, and it plays the chords
            on organ or harpsichord. Each chord is sampled given
            the keys already down, and kept only if a hand can
            play it. The network learned by imitating seven
            recorded players, then by reinforcement on its own
            playing. It runs in your browser.
            <br />

            <Links
              items={[
                ['play it', '/labs/continuonet/'],
                ['source', 'https://github.com/cbassuarez/continuonet'],
              ]}
            />
          </Entry>

          <Entry
            thumb={
              <Thumb
                href="https://dmosh.com"
                src="/media/portfolio/dmosh.png"
                alt="dmosh: effect list and an empty clip panel"
              />
            }
          >
            <b>
              <a href="https://dmosh.com" {...ext}>dmosh</a>
            </b> · 2025–2026
            <br />
            A datamosher that runs in the browser. ffmpeg
            compiled to WebAssembly transcodes the clip, dmosh
            edits the raw frame stream (P-frame duplication,
            I-frame removal and others), and it re-encodes to
            MP4 on static hosting with no server. Version 0.2.0
            adds a desktop app built with Tauri and Rust.
            <br />

            <Links
              items={[
                ['dmosh.com', 'https://dmosh.com'],
                ['v0.2.0', 'https://github.com/cbassuarez/dmosh/releases/latest'],
                ['source', 'https://github.com/cbassuarez/dmosh'],
              ]}
            />
          </Entry>

          <Entry
            thumb={
              <Thumb
                href="https://retwin.app"
                src="/media/portfolio/retwin.png"
                alt="retwin: a 3D model drawn over a floor grid, with its tape lines"
              />
            }
          >
            <b>
              <a href="https://retwin.app" {...ext}>retwin</a>
            </b> · 2026
            <br />
            Turns a 3D file into a full-scale tape layout in a
            real room. A phone camera places the model at 1:1,
            and the pose fit gives every tape line a 95% error
            radius, checked in simulated trials, so you can see
            where to measure before tape goes down. The planner
            runs in the browser; iOS and Android development
            builds handle tracked placement.
            <br />

            <Links
              items={[
                ['retwin.app', 'https://retwin.app'],
                ['source', 'https://github.com/cbassuarez/retwin'],
              ]}
            />
          </Entry>

          <Entry
            thumb={
              <Thumb
                href="https://viableprompt.org"
                src="/media/portfolio/vpp.png"
                alt="Viable Prompt Protocol home page"
              />
            }
          >
            <b>
              <a href="https://viableprompt.org" {...ext}>
                Viable Prompt Protocol
              </a>
            </b> · 2025–2026
            <br />
            A tagged, closed-loop protocol for auditable
            conversations with language models. A deterministic
            runtime carries the tags, counters and cycles across
            every turn instead of asking the model to keep
            them, and it installs as one portable Agent Skill
            with an MCP server. Version 1.5.
            <br />

            <Links
              items={[
                ['install', 'https://viableprompt.org/install/'],
                ['spec', 'https://viableprompt.org/spec/'],
                ['source', 'https://github.com/cbassuarez/viable-prompt-protocol'],
              ]}
            />
          </Entry>

          <Entry
            thumb={
              <Thumb
                href="/chu"
                external={false}
                src="/media/portfolio/research-constructions.jpg"
                alt="CONSTRUCTIONS: light sculptures built from street lighting"
              />
            }
          >
            <b>cybernetics research</b> · 2023–2026
            <br />
            <i>Concerning Human Understanding</i> makes the
            case for reading art-making through second-order
            cybernetics, from Nicolas Schöffer&rsquo;s CYSP 1
            to Olafur Eliasson, with CONSTRUCTIONS, my six
            kinetic sculptures built from street lighting,
            as the practicum. Written for my DMA at CalArts
            (2025) and submitted to <i>Leonardo</i>. The same
            closed feedback loop is the basis of Viable Prompt
            Protocol. It builds on my M.M. thesis on cybernetics,
            dialectics and phenomenology (Peabody, 2023).
            <br />

            <Links
              items={[
                ['read the paper', '/chu'],
                ['PDF', '/papers/concerning-human-understanding.pdf'],
              ]}
            />
          </Entry>

          <Entry
            thumb={
              <Thumb
                href="https://dexdsl.org"
                src="/media/portfolio/dex.png"
                alt="Dex Digital Sample Library: the season 3 wall of artists"
              />
            }
          >
            <b>
              <a href="https://dexdsl.org" {...ext}>
                Dex Digital Sample Library
              </a>
            </b> · 2022–2026
            <br />
            A free library of people, not sounds: open-access
            recordings and video from commissioned artists,
            published under CC BY 4.0. I co-founded it in 2022
            and ran it through February 2026: about 5 TB from
            25 artists, seeded by a $5,000 Peabody LAUNCHPad
            grant paid out as artist support, with the intake,
            metadata and licensing steps each contributor followed.
            <br />

            <Links
              items={[
                ['dexdsl.org', 'https://dexdsl.org'],
              ]}
            />
          </Entry>

          <Entry
            thumb={
              <pre style={TERMINAL_THUMB_STYLE}>
                {'ssh ssh.cbassuarez.com\ngemini://gemini.cbassuarez.com'}
              </pre>
            }
          >
            <b>live surfaces</b> · String and the anteroom
            <br />
            This site also exists as a net art gallery, and
            some of its pieces exist only while people are
            present or during moments of simultaneity (e.g.
            when more than one person visits a page that
            returns a 404 error; try it!)

            The anteroom opens only while two or more strangers
            ask for a page that doesn&rsquo;t exist: try a
            missing URL at the same moment as a friend. String
            gives every visitor one string of a shared instrument.
            <br />

            <Links
              items={[
                ['try a missing page', '/this-does-not-exist'],
                ['String', '/labs/string'],
                ['all the ways in', '/access'],
                ['source', 'https://github.com/cbassuarez/cbassuarez.github.io'],
              ]}
            />
          </Entry>
        </tbody>
      </table>

      <hr />

      <p style={{ overflowWrap: 'anywhere' }}>
        <small>
          also:{' '}
          <a
            href="https://cbassuarez.github.io/phase-space/"
            {...ext}
          >
            phase-space
          </a>{' '}
          (a strange-attractor instrument) ·{' '}
          <a href="/labs/tell-me-about-your-day">
            tell me about your day
          </a>{' '}
          (a public piece that ends at a thermal printer) ·{' '}
          <a href="/labs/corpus">(to)complete</a>{' '}
          (one sentence, changed by visitation) ·{' '}
          <a href="/labs">everything live</a>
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
          A terminal, browser and editor in one window. Open
          source (MIT) for Windows, macOS and Linux. I
          designed it and built it between September 15
          and October 28, 2026.
        </p>

        <p>
          <small>
            [ <a
                href="https://github.com/cbassuarez/nus/releases"
                {...ext}
              >
                download a preview
              </a> ]{' '}
            [ <a
                href="https://github.com/cbassuarez/nus"
                {...ext}
              >
                source
              </a> ]{' '}
            [ <a
                href="https://cbassuarez.com/nus.dev/"
                {...ext}
              >
                nus site
              </a> ]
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
          style={{
            ...MEDIA_STYLE,
            width: '100%',
          }}
        />

        <small>
          A page, native Find, its source, and a kept link,
          in one workspace.
        </small>
      </p>

      <h3>the problem</h3>

      <div style={MEASURE}>
        <p>
          My work at Ideum crosses platforms and disciplines.
          For one task the terminal, the browser, the
          editor, the running processes and the assistant
          each lived in a separate app. nus gives them one
          window model: spaces, tabs and splits, where a
          shell and a page are peers. A URL typed at a prompt
          opens beside its shell, and a ports board traces
          each listening port back to the shell that started it.

          <Ev href={nusFile('README.md')}>README</Ev>
        </p>
      </div>

      <h3>one direction out of three</h3>

      <div style={MEASURE}>
        <p>
          Before writing the app I drew three complete
          directions on the same scene: the same test run,
          the same waiting agent, the same localhost page.
          Aurora was soft and rounded. Instrument framed
          each pane like a device, with readouts for refresh
          rate and latency. Broadsheet used rules instead of
          boxes. I chose Broadsheet on September 16 and
          kept the other two on the canvas as a record,
          marked as not being built.

          <Ev href={nusFile('design/canvas.json')}>
            the canvas
          </Ev>

          <Ev href={nusFile('design/Aurora.dc.html')}>
            Aurora
          </Ev>
        </p>
      </div>

      <FigureRow
        items={[
          {
            src: `${NUS_MEDIA}/direction-aurora.png`,
            alt: 'Aurora direction: rounded, soft palette overlay',
            caption: 'Aurora · drawn, not built',
          },
          {
            src: `${NUS_MEDIA}/workspace-16x10.png`,
            alt: 'Broadsheet as shipped: a dev server beside its page in nus',
            caption: 'Broadsheet · as shipped',
          },
        ]}
      />

      <h3>the system</h3>

      <div style={MEASURE}>
        <p>
          Broadsheet was written down as tokens before it
          was code: paper and ink for both themes, six
          space signals that are the only chrome color,
          ANSI 0–15 per theme, one type ramp, four rule
          weights and fixed spacing. Two of its principles
          carry the rest: hierarchy by weight and case,
          never by color; nothing blurs.

          <Ev href={nusFile('design/Tokens.dc.html')}>
            tokens
          </Ev>
        </p>

        <p>
          A theme in nus is a complete recipe, not a palette.
          Choosing one sets the UI, terminal, code and
          prose fonts, their size, leading and measure, the
          cursor&rsquo;s shape and motion, and the home
          artwork. Ten originals ship, five with light text
          and five with dark, and a regression script switches
          through them and screenshots each one.

          <Ev href={nusFile('docs/DESIGN.md')}>
            DESIGN.md
          </Ev>

          <Ev href={nusFile('scripts/check-themes.py')}>
            check-themes.py
          </Ev>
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
          The hatch is nus&rsquo;s quick terminal. Closed,
          it still has to say what is running, what needs
          you and what failed, on screens without a notch
          to hide in. I drew three answers: a 5 px seam, a
          tab of lamps, and the icon orbiting on a cord.
          I picked lamps on October 9. Shape carries the
          state (a breathing square is running, a diamond
          needs you, a circle finished, a hatched square
          failed), so it reads the same in a theme whose
          signal color is its ink.

          <Ev href={nusFile('spikes/composite/src/hatch_lamps.rs')}>
            hatch_lamps.rs
          </Ev>
        </p>

        <p>
          The board for lamps also states the case against
          it: it is a widget more than an ornament, it is
          the least beautiful of the three, and 7 px lamps
          are tight targets for touch.

          <Ev href={nusFile('design/HatchLamps.dc.html')}>
            the board
          </Ev>
        </p>
      </div>

      <FigureRow
        items={[
          {
            src: `${NUS_MEDIA}/hatch-seam.png`,
            alt: 'Hatch direction A: a 5 pixel seam',
            caption: 'A · Seam',
          },
          {
            src: `${NUS_MEDIA}/hatch-lamps.png`,
            alt: 'Hatch direction B: a tab of lamps, with for and against notes',
            caption: 'B · Lamps (picked)',
          },
          {
            src: `${NUS_MEDIA}/hatch-orbit.png`,
            alt: 'Hatch direction C: the icon orbiting on a cord',
            caption: 'C · Orbit',
          },
        ]}
      />

      <Figure
        src={`${NUS_MEDIA}/hatch-shipped.png`}
        alt="The shipped hatch in nus"
        caption="Lamps, shipped."
      />

      <div style={MEASURE}>
        <p>
          Every contested part of the app went through the
          same process: three directions on the same
          content, a common-ground board for what all three
          had to share, and a written pick. That covered
          the sidebar header, tab drag, tab state, bookmarks,
          notifications and downloads.

          <Ev href={nusFile('design/canvas.json')}>
            all ten pages
          </Ev>
        </p>
      </div>

      <h3>whose machine it is</h3>

      <div style={MEASURE}>
        <ul>
          <li>
            No account. The profile is a name, a face and
            a start date in a file on your machine. Sync
            between devices is sealed with a key you copy
            and travels through a folder or git remote
            you already have.

            <Ev href={nusFile('README.md')}>
              README
            </Ev>
          </li>

          <li>
            The assistant sees the shell, the block in focus
            and the page beside it. Its skills come from
            rules you write, and its memory is a file
            you can open.

            <Ev href={nusFile('README.md')}>
              README
            </Ev>
          </li>

          <li>
            For a managed agent runtime (designed, not
            built yet) I wrote the trust boundary first.
            Sending context to a model and running a command
            are separate approvals, and text on a page or in
            a repository can never grant a permission.

            <Ev href={nusFile('docs/MANAGED_AGENT_RUNTIME.md')}>
              the design
            </Ev>
          </li>

          <li>
            Known limit: no Chrome extensions, because
            windowless CEF can&rsquo;t host them. The doc
            lays out the wall and the routes through it.

            <Ev href={nusFile('docs/EXTENSIONS.md')}>
              EXTENSIONS.md
            </Ev>
          </li>
        </ul>
      </div>

      <h3>shipping</h3>

      <div style={MEASURE}>
        <p>
          16 preview releases between September 20 and
          October 28, 2026, for Windows, macOS and Linux,
          with CI on main, a Homebrew tap and a security
          policy. 337 commits; 58 of them were written by
          Claude as a coding agent.

          <Ev href="https://github.com/cbassuarez/nus/releases">
            releases
          </Ev>

          <Ev href={nusFile('.github/workflows/ci.yml')}>
            ci.yml
          </Ev>

          <Ev href={nusFile('SECURITY.md')}>
            SECURITY.md
          </Ev>
        </p>
      </div>

      <hr />

      <p>
        <small>
          [ <a href="/portfolio">back to portfolio</a> ]{' '}
          [ <a
              href="https://github.com/cbassuarez/nus/releases"
              {...ext}
            >
              download
            </a> ]{' '}
          [ <a
              href="https://github.com/cbassuarez/nus"
              {...ext}
            >
              source
            </a> ]
        </small>
      </p>
    </>
  );
}
