#!/usr/bin/env node
'use strict';
/* CORTEXA Scan Bridge (spike). Run: node cortexa-scan-bridge.cjs   Environment: CSB_ORIGINS, CSB_ESCL, CSB_DEV=1, CSB_PORT. */
const { load } = require('./lib/config.cjs'); const { create, VERSION } = require('./lib/server.cjs');
let cfg; try { cfg = load(); } catch (e) { console.error(e.message); process.exit(2); }
if (!cfg.origins.length && !cfg.dev) { console.error('No websites are allowed yet. Set CSB_ORIGINS to your CORTEXA address, for example CSB_ORIGINS=https://office.example.org, or use CSB_DEV=1 for local testing.'); process.exit(2); }
const bridge = create(cfg, { log: (ev, extra) => console.log(new Date().toISOString(), ev, extra || '') }); // events only, never document content
bridge.listen().then((port) => {
  const c = bridge.auth.currentCode().value;
  console.log(`CORTEXA Scan Bridge ${VERSION} listening on http://127.0.0.1:${port}`);
  console.log(`Allowed sites: ${cfg.origins.join(', ') || '(any localhost, dev mode)'}`);
  console.log(`Pairing code: ${c.slice(0, 3)} ${c.slice(3)}   (works once, valid 5 minutes; also at http://127.0.0.1:${port}/pair)`);
}).catch((e) => { console.error(e.message); process.exit(1); });
for (const s of ['SIGINT', 'SIGTERM']) process.on(s, () => bridge.close().then(() => process.exit(0)));
