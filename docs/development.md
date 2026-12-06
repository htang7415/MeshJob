# Development

Use Node.js 22.13 or newer and the checked-in lockfile. Load `dist/` as an unpacked extension to try a local build.

```sh
npm ci
npm test
npm run build
```

## Release packaging

Before a release, refresh the bundled H-1B history from USCIS (about 100 MB per fiscal year is downloaded once into the cache folder you choose). The repository stores the small generated dataset.

```sh
MESHJOB_H1B_CACHE=/path/to/h1b-cache node scripts/build-h1b.mjs
```

To generate a reproducible ZIP, use a clean output directory and set `MESHJOB_ZIP`. The ZIP has fixed entry timestamps.

```sh
meshjob_version=$(node -p "require('./package.json').version")
meshjob_zip="./MeshJob-${meshjob_version}.zip"
MESHJOB_DIST=./dist-release MESHJOB_ZIP="$meshjob_zip" npm run build
```

Publish the ZIP as an asset on [GitHub Releases](https://github.com/htang7415/MeshJob/releases). Tag the release commit and attach the ZIP.

```sh
gh release create "v${meshjob_version}" "$meshjob_zip" --title "MeshJob ${meshjob_version}" --notes-file notes.md
```

`scripts/build-directory.mjs` rebuilds `data/directory.json`, the bundled employer directory, from the public early-career lists and the catalog. Run it before a release.

## Browser tests and benchmarks

The end-to-end suite uses isolated Chromium profiles. It intercepts the employer hosts for all fill and submission fixtures. Set `MESHJOB_TEST_ROOT` to a writable scratch directory. Set `PLAYWRIGHT_BROWSERS_PATH` to a reusable browser cache if your environment has one.

```sh
npx playwright-core install chromium --no-shell
MESHJOB_TEST_ROOT=/path/to/scratch npm run test:e2e
npm run benchmark -- --optional
node scripts/fixture-benchmark.mjs
```

Set `MESHJOB_NATIVE_CHROME=1` and `MESHJOB_BROWSER` to the installed Chrome executable to run the suite via a disposable Chrome DevTools session. `node scripts/chrome-smoke.mjs` uses the same browser path and scratch settings to check an unpacked build, PDF extraction, and offline exports.

## Live verification tools

`scripts/live-sources.mjs` checks real Workday, Ashby and Greenhouse boards and the early-career lists through the unpacked build in a disposable profile; use `MESHJOB_HEADED=1` for the background Chrome window used in Workday verification. `scripts/live-forms.mjs` reads selected public employer pages with a disposable browser. It blocks page writes and enters no data.

`scripts/live-directory.mjs` installs the build in a disposable profile and records, minute by minute, how the directory is looked at and which boards become sources (`MESHJOB_HEADED=1`, `MESHJOB_MINUTES`).

## Coverage check

Before a release, paste the read-only exporter into Dashboard DevTools and run the checker on the downloaded JSON. It compares recent matching U.S. jobs on Greenhouse, Ashby, Lever, and SmartRecruiters with the export and reports enabled sources that are stale or need attention.

1. Paste and run the contents of `scripts/coverage-export.js` in the Dashboard DevTools console.
2. Run `node scripts/coverage-check.mjs <export.json> [--out <file>]`.

The checker stops at the first HTTP 403 or 429. It exits with status 1 for missed postings, unhealthy sources, or board reads it could not complete. Set `MESHJOB_STORAGE_CHECK` to validate the output path when using `--out`.

## Architecture

MeshJob is a Manifest V3 extension. The service worker handles discovery, scheduled checks, integrations, and state changes. The Dashboard and Side Panel read from local IndexedDB through Dexie. Content scripts detect application pages and handle user-authorized form operations. The build bundles JavaScript with esbuild and packages the PDF parser for local use. [Architecture, interfaces, and storage model](../MeshJob_SPEC.md#9-architecture-and-interfaces)

## Local performance diagnostics

Run `scripts/perf-console.js` in the Dashboard DevTools console to capture table counts, estimated origin storage, runtime rows by kind, queue sizes, a full jobs cursor scan and view-switch timings. Chrome exposes JS heap estimates in some contexts. Run the same script in the extension service-worker console to include the latest idle scheduler sample. An idle sample is a paused or finished tick with no maintenance work. The separate quiet active sample can include periodic checks, and excludes ticks that started board reads, mail sync or scheduled Claude search. If a sample is missing, wait for the next qualifying alarm and run the script again. The script reads only local data and reports aggregates.
