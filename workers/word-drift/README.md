# Word Drift on Labs

The public game lives at `https://cbassuarez.com/labs/word-drift/`. This Worker serves the packaged browser assets and forwards game actions and social previews to the Word Drift service on tvplex through its private VPC binding. The visitor cookie is scoped to this game's path. The static home and About page remain available during an origin restart.

Package the player assets from the Word Drift source with `python deploy/package-labs.py PATH_TO_PORTFOLIO`. In this directory run `node --test worker.test.mjs` and `npx wrangler deploy`. The Labs directory entry and its still ship through the portfolio’s Pages workflow.

On tvplex, check `systemctl --user status word-drift-ingress` and the round service separately. Check public readiness with `curl -fsS https://cbassuarez.com/labs/word-drift/api/status`. A ready response contains the current pair. Starting a round consumes a daily trial for that browser.
