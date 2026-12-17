from playwright.sync_api import sync_playwright
import subprocess, os, time, urllib.request, re, signal, tempfile
R = []
def ok(c, m): R.append(bool(c)); print(('PASS ' if c else 'FAIL ') + m, flush=True)
ROOT = '/home/claude/CORTEXA_Office'; SITE = 'https://office.test:4301'
env = dict(os.environ, CSB_ORIGINS=SITE, CSB_ESCL='http://127.0.0.1:8099/eSCL', CSB_PORT='47631', CSB_NO_PERSIST='1', CSB_STATE_DIR=tempfile.mkdtemp(), CSB_WIA='0', CSB_SANE='0')
procs = []
def spawn(args, **kw):
    p = subprocess.Popen(args, cwd=ROOT, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, preexec_fn=os.setsid, **kw); procs.append(p); return p
def code():
    rq = urllib.request.Request('http://127.0.0.1:47631/pair', headers={'Sec-Fetch-Site': 'none'}); h = urllib.request.urlopen(rq).read().decode()
    m = re.search(r'(\d{3}) (\d{3})', h); return m.group(1) + m.group(2)
def has(pg, text, ms=15000):
    try: pg.get_by_text(text).first.wait_for(timeout=ms); return True
    except Exception: return False
def open_scan(pg):
    pg.goto(SITE + '/?demo=records'); pg.wait_for_timeout(2500); pg.get_by_text('Scan', exact=True).first.click(); pg.wait_for_timeout(2000)
try:
    spawn(['node', 'bridge/test/mock-escl.cjs', '--port', '8099']); spawn(['node', 'bridge/cortexa-scan-bridge.cjs'], env=env); time.sleep(1.5)
    with sync_playwright() as p:
        b = p.chromium.launch(args=['--ip-address-space-overrides=127.0.0.1:4301=public', '--host-resolver-rules=MAP office.test 127.0.0.1'])
        # --- A: nothing granted yet
        ctx = b.new_context(viewport={'width': 1360, 'height': 1000}, ignore_https_errors=True); pg = ctx.new_page(); logs = []
        pg.on('console', lambda m: logs.append(m.type + ': ' + m.text[:220]))
        open_scan(pg)
        st = pg.evaluate("""async () => { const o={}; for (const n of ['loopback-network','local-network','local-network-access']) { try { o[n]=(await navigator.permissions.query({name:n})).state } catch(e) { o[n]='ERR '+e.message.slice(0,60) } } return o }""")
        print('   permission states from a public https page:', st, flush=True)
        asked = has(pg, 'Your browser will ask', 5000)
        print('   panel before any click: ask-state =', asked, flush=True)
        ok(asked or has(pg, 'was not found', 3000) or has(pg, 'blocking this site', 3000), 'page does not silently probe: it either asks first or reports a clear state')
        if asked:
            pg.get_by_role('button', name='Connect to my scanner').click(); pg.wait_for_timeout(4000)
            txt = pg.locator('#main-content').inner_text(); i = txt.find('Desktop scanner'); print('   after clicking without a grant:', txt[i:i + 260].replace('\n', ' | '), flush=True)
        ctx.close()
        # --- B: permission granted
        ctx = b.new_context(viewport={'width': 1360, 'height': 1000}, ignore_https_errors=True); granted = None
        cdp = b.new_browser_cdp_session()
        for name in ['loopbackNetwork', 'localNetworkAccess', 'localNetwork']:
            try:
                ids = cdp.send('Target.getBrowserContexts')['browserContextIds']; print('   contexts', ids, flush=True)
                for cid in ids: cdp.send('Browser.grantPermissions', {'origin': SITE, 'permissions': [name], 'browserContextId': cid})
                granted = name; break
            except Exception as e: print('   cannot grant', name, str(e)[:100], flush=True)
        print('   granted via', granted, flush=True)
        pg = ctx.new_page(); logs = []; pg.on('console', lambda m: logs.append(m.type + ': ' + m.text[:220]))
        open_scan(pg)
        if has(pg, 'Your browser will ask', 3000): pg.get_by_role('button', name='Connect to my scanner').click(); pg.wait_for_timeout(3000)
        found = has(pg, 'The bridge is running', 15000)
        ok(found, 'with the permission granted, an https public page reaches the bridge on 127.0.0.1 (mixed content exemption works)')
        if found:
            pg.get_by_label('Pairing code').fill(code()); pg.get_by_role('button', name='Connect').click()
            pg.locator('label:has-text("Scanner") >> select').first.wait_for(timeout=20000)
            ok(True, 'pairing works from the public https origin (CORS, Origin binding)')
            pg.locator('#main-content').get_by_role('button', name='Scan', exact=True).click()
            ok(has(pg, '1 page', 20000), 'a scan comes back to the https page')
        print('   console:', [l for l in logs if 'error' in l.lower() or 'blocked' in l.lower()][:4], flush=True)
        b.close()
finally:
    for pr in procs:
        try: os.killpg(os.getpgid(pr.pid), signal.SIGTERM)
        except Exception: pass
print('RESULT', sum(R), '/', len(R), flush=True)
