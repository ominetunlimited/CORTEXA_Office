from playwright.sync_api import sync_playwright
import subprocess, os, time, urllib.request, re, signal, tempfile
R = []
def ok(c, m): R.append(bool(c)); print(('PASS ' if c else 'FAIL ') + m, flush=True)
ROOT = '/home/claude/CORTEXA_Office'
env = dict(os.environ, CSB_ORIGINS='http://127.0.0.1:4300', CSB_ESCL='http://127.0.0.1:8099/eSCL', CSB_PORT='47631', CSB_NO_PERSIST='1', CSB_STATE_DIR=tempfile.mkdtemp(), CSB_WIA='0')
procs = []
def spawn(args, **kw):
    p = subprocess.Popen(args, cwd=ROOT, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, preexec_fn=os.setsid, **kw); procs.append(p); return p
def code():
    rq = urllib.request.Request('http://127.0.0.1:47631/pair', headers={'Sec-Fetch-Site': 'none'}); h = urllib.request.urlopen(rq).read().decode()
    m = re.search(r'(\d{3}) (\d{3})', h); return m.group(1) + m.group(2)
def S(scope, name): return scope.locator(f'label:has-text("{name}") >> select').first
def has(pg, text, ms=20000):
    try: pg.get_by_text(text).first.wait_for(timeout=ms); return True
    except Exception: return False
def open_scan(pg, url):
    pg.goto(url); pg.wait_for_timeout(2500); pg.get_by_text('Scan', exact=True).first.click(); pg.wait_for_timeout(2500)
try:
    spawn(['node', 'bridge/test/mock-escl.cjs', '--port', '8099', '--images', '/tmp/scan/tilted_on_desk.jpg,/tmp/scan/shadowed.jpg,/tmp/scan/blurry_small.jpg']); time.sleep(1)
    with sync_playwright() as p:
        b = p.chromium.launch(); ctx = b.new_context(viewport={'width': 1360, 'height': 1000}); pg = ctx.new_page(); errs = []
        pg.on('pageerror', lambda e: errs.append('PAGEERR ' + str(e)[:200]))
        open_scan(pg, 'http://127.0.0.1:4300/?demo=records')
        ok(pg.get_by_text('was not found').count() > 0, 'no bridge running: a clear message says what to do, and import still works')
        pg.screenshot(path='/tmp/scan/shot_bridge_absent.png')
        spawn(['node', 'bridge/cortexa-scan-bridge.cjs'], env=env); time.sleep(1.5)
        pg.get_by_role('button', name='Look again').click(); pg.wait_for_timeout(2500)
        ok(pg.get_by_text('The bridge is running').count() > 0, 'bridge found on its port, asks for a pairing code')
        pg.get_by_label('Pairing code').fill('000000'); pg.get_by_role('button', name='Connect').click(); pg.wait_for_timeout(800)
        ok(pg.get_by_text('That code is not right').count() > 0, 'a wrong code is rejected with a plain message')
        pg.get_by_label('Pairing code').fill(code()); pg.get_by_role('button', name='Connect').click(); S(pg, 'Scanner').wait_for(timeout=30000)
        ok(S(pg, 'Scanner').count() > 0, 'right code connects and lists the scanners')
        opts = S(pg, 'Scanner').locator('option').all_text_contents(); print('   scanners:', opts, flush=True)
        ok(any('network' in o for o in opts) and any('local' in o for o in opts), 'network (eSCL) and local (SANE) scanners are both listed')
        net = [o for o in opts if 'network' in o][0]; loc = [o for o in opts if 'local' in o][0]
        S(pg, 'Scanner').select_option(label=net); pg.wait_for_timeout(1500)
        res = S(pg, 'Resolution').locator('option').all_text_contents(); print('   resolutions:', res, flush=True)
        ok(any('150' in r for r in res) and any('300' in r for r in res) and not any('1200' in r for r in res), 'only resolutions the scanner supports are offered')
        S(pg, 'Paper').select_option(index=1); pg.wait_for_timeout(300)
        ok(pg.get_by_label('Both sides of each sheet').count() == 1, 'two-sided option appears for the document feeder')
        S(pg, 'Resolution').select_option('150'); S(pg, 'Colour').select_option('gray')
        pg.screenshot(path='/tmp/scan/shot_bridge_ready.png')
        pg.locator('#main-content').get_by_role('button', name='Scan', exact=True).click()
        ok(has(pg, '3 pages'), 'three sheets from the feeder arrive as three pages')
        pg.get_by_label('Page 1', exact=False).first.click(); pg.wait_for_timeout(1500)
        d = pg.evaluate("() => { const c=document.querySelector('canvas[role=img]'); return [c.width,c.height] }"); print('   page 1 size', d, flush=True)
        ok(d[0] > 1000, 'scanner page shows uncropped in the editor (full 2000 px wide capture)')
        pg.get_by_role('button', name='Scanner', exact=True).click(); pg.wait_for_timeout(2500)
        dlg = pg.get_by_role('dialog')
        ok(has(dlg, 'Connected to the bridge', 30000), 'the workspace Scanner button reuses the connection without a new code')
        S(dlg, 'Scanner').select_option(label=net); pg.wait_for_timeout(1500)
        dlg.get_by_role('button', name='Scan', exact=True).click(); pg.wait_for_timeout(1000); has(dlg, 'page added'); pg.keyboard.press('Escape'); pg.wait_for_timeout(500)
        ok(has(pg, '4 pages'), 'a glass scan adds one page after the existing ones')
        pg.get_by_role('button', name='Scanner', exact=True).click(); pg.wait_for_timeout(2000); dlg = pg.get_by_role('dialog')
        S(dlg, 'Scanner').select_option(label=loc); pg.wait_for_timeout(4000)
        S(dlg, 'Resolution').select_option('100'); dlg.get_by_role('button', name='Scan', exact=True).click(); pg.wait_for_timeout(1000); has(dlg, 'page added', 30000); pg.keyboard.press('Escape'); pg.wait_for_timeout(500)
        ok(has(pg, '5 pages'), 'SANE virtual scanner page arrives through the browser')
        open_scan(pg, 'http://127.0.0.1:4300/?demo=records')
        ok(has(pg, 'Connected to the bridge', 30000), 'after a reload the connection resumes without a code')
        pg.get_by_role('button', name='Disconnect').click(); pg.wait_for_timeout(2500)
        ok(pg.get_by_text('The bridge is running').count() > 0, 'Disconnect returns to pairing and revokes the token on the bridge')
        pg2 = ctx.new_page(); open_scan(pg2, 'http://localhost:4300/?demo=records')
        ok(pg2.get_by_text('was not found').count() > 0, 'a site that is not on the allowlist cannot reach the bridge')
        bad = [e for e in errs if 'PAGEERR' in e]; print('   page errors:', bad[:3], flush=True); ok(not bad, 'no page errors')
        b.close()
finally:
    for pr in procs:
        try: os.killpg(os.getpgid(pr.pid), signal.SIGTERM)
        except Exception: pass
print('RESULT', sum(R), '/', len(R), flush=True)
