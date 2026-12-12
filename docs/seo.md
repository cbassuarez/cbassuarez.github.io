# Search readiness

The public site uses GitHub Pages. SEO preparation does not submit a sitemap,
verify ownership, request indexing or validate an issue in Google Search Console.

## Maintain the public pages

`src/seo-pages.js` is the shared route inventory for initial HTML, client-side
metadata and the generated sitemap. Keep titles and descriptions specific to the
visible work. Add a public page there when it is ready to be found. Keep receipt,
administration, session and other utility pages out of the sitemap; allow crawling
so their `noindex` directives can be read. Do not add fabricated dates, credentials
or ratings to structured data.

`npm run build` first generates the works catalogue and Vite assets, then runs
`scripts/build-seo.mjs`. The latter requires installed Chrome (`CHROME_PATH` can
select its executable). It snapshots the actual React pages and works console
using a loopback server, with external requests blocked. Static labs keep their
existing body, scripts and styles; only their head metadata changes. Generated
`dist/sitemap.xml` and `dist/robots.txt` replace the legacy public copies at build
time. Do not run `build:seo` on an already prerendered output.

The inventory currently selects 23 canonical pages. Fifteen application/catalogue
pages get initial HTML content. The works console contains all 48 current records
before JavaScript, and reuses those rows when its controls start.

## Check a release

```sh
npm run build
npm run test:seo
npm run test:works
node scripts/test-seo-browser.mjs
```

The build report is `scripts/.cache/seo-build-report.json`. The browser acceptance
report is written outside the repository to `../seo-readiness/` by default. These
checks cover source/build behavior and isolated desktop Chrome, including a narrow
viewport. They do not establish physical-device acceptance or Google's fetch,
rendering, structured-data eligibility, ownership or indexing decisions.

After deployment, check the actual `version.json`, sitemap, page responses and
preview images. Confirm unknown URLs still return HTTP 404 and have no canonical
claiming a real page. Keep existing Google-issued verification records intact.

## Search Console handoff

Use the existing `cbassuarez.com` Domain property in the intended Google account,
if available. Public verification TXT records alone do not establish account
access. The prepared sitemap is <https://cbassuarez.com/sitemap.xml>.

When submission is authorized, first use URL Inspection's live test on the
homepage, About, Works, `/portfolio/nus/` and a representative lab. Check applicable
structured data with Google's Rich Results Test, then submit the sitemap and
retain the actual status receipt. Request indexing only for a small priority set.
Validate an existing issue only after its affected URLs have been fixed.

References: [JavaScript SEO](https://developers.google.com/search/docs/crawling-indexing/javascript/javascript-seo-basics),
[sitemaps](https://developers.google.com/search/docs/crawling-indexing/sitemaps/build-sitemap),
[ownership verification](https://support.google.com/webmasters/answer/9008080),
[URL Inspection](https://support.google.com/webmasters/answer/9012289/).
