# Testing Del-ve

Run the local checks:

```sh
npm test
npm run lint
npm run build
```

The unit tests cover billing, delivery, rounding, saved data validation and recovery, including 1000 reproducible generated invoices.

## Browser checks

Use a **separate Chrome profile**. The browser suite clears storage on its test origin and creates sample orders. Do not connect it to your personal browser session.

Start the app with `npm run dev`, then launch a dedicated browser:

```sh
google-chrome --headless=new --remote-debugging-port=9334 --user-data-dir=/tmp/delve-qa-browser --no-first-run about:blank
```

In another terminal:

```sh
npm run test:browser
```

The default app URL is `http://localhost:5173`. Screenshots, a PDF and `results.json` are saved under `/tmp/delve-qa`.

For the production and offline checks, build first and start `npm run preview -- --host 127.0.0.1 --port 4174 --strictPort`, then run:

```sh
QA_BASE_URL=http://127.0.0.1:4174 QA_PRODUCTION=1 QA_ARTIFACT_DIR=/tmp/delve-qa-production npm run test:browser
```

With a fresh dedicated browser profile, add `QA_STARTUP=1` to also test the spinner without visible text before JavaScript loads, reduced motion, offline startup, and recovery after a failed bundle request.

With the same isolated browser and the production preview on port 4174, `node scripts/qa-install.mjs` checks the install button, accepted/dismissed/unavailable prompt outcomes, iPhone guidance, responsive layout and the installed event. Install prompts are simulated; this check does not install an application on the operating system.

`node scripts/qa-dev-recovery.mjs` uses the isolated browser on debugging port 9334 and a separate temporary web server on port 5186. It reproduces a previous project's worker returning stale HTML with a missing `main.tsx`, replaces that server with Vite, and verifies automatic recovery, three subsequent refreshes, preserved orders and cache data, and development-only worker cleanup. Use a disposable profile for this test as well.

The browser suite covers order entry and validation, edit/cancel, delete/undo/expiry, suggestions, copied totals, WhatsApp URL construction, invoice entry, delivery, persistence, price confirmation, both themes at four screen widths, PDF rendering, corrupt storage, storage write failures, and production offline loading. WhatsApp is intercepted so no message is sent. Browser checks currently run in Chrome; they do not establish compatibility with every browser or an actual printer.
