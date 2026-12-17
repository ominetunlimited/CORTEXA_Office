from playwright.sync_api import sync_playwright
import subprocess, os, time, urllib.request, re, signal, tempfile
R = []
def ok(c, m): R.append(bool(c)); print(('PASS ' if c else 'FAIL ') + m, flush=True)
ROOT = '/home/claude/CORTEXA_Office'; SITE = 'http://127.0.0.1:4300'
env = dict(os.environ, CSB_ORIGINS=SITE, CSB_PORT='47631', CSB_NO_PERSIST='1', CSB_STATE_DIR=tempfile.mkdtemp(), CSB_WIA='0', CSB_SANE='0')
procs = []
def spawn(args, **kw):
    p = subprocess.Popen(args, cwd=ROOT, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, preexec_fn=os.setsid, **kw); procs.append(p); return p
def code():
    rq = urllib.request.Request('http://127.0.0.1:47631/pair', headers={'Sec-Fetch-Site': 'none'}); h = urllib.request.urlopen(rq).read().decode()
    m = re.search(r'(\d{3}) (\d{3})', h); return m.group(1) + m.group(2)
def has(pg, text, ms=15000):
    try: pg.get_by_text(text).first.wait_for(timeout=ms); return True
    except Exception: return False
GUM = "(() => { const md = navigator.mediaDevices; if (!md) return; const o = md.getUserMedia.bind(md); window.__gum = 0; md.getUserMedia = (...a) => { window.__gum++; return o(...a); }; })();"
def open_scan(pg, phone=False):
    pg.goto(SITE + '/?demo=records'); pg.wait_for_timeout(2500)
    if phone:
        pg.get_by_text('Files', exact=True).first.tap(); pg.wait_for_timeout(1500); pg.locator('#main-content').get_by_role('button', name='Scan', exact=True).tap()
    else: pg.get_by_text('Scan', exact=True).first.click()
    pg.wait_for_timeout(2500)
try:
    spawn(['node', 'bridge/test/mock-escl.cjs', '--port', '8099']); time.sleep(1)
    with sync_playwright() as p:
        b = p.chromium.launch(args=['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream'])
        # ---------- desktop
        ctx = b.new_context(viewport={'width': 1360, 'height': 1000}, permissions=['camera']); ctx.add_init_script(GUM); pg = ctx.new_page()
        open_scan(pg); pg.wait_for_timeout(3000)
        ok(pg.get_by_text('Desktop scanner').count() > 0, 'DESKTOP: the scanner panel leads the screen')
        ok(pg.get_by_text('Scan with the camera').count() == 0 and pg.get_by_role('button', name='Camera', exact=True).count() == 0, 'DESKTOP: no camera card or camera button is shown')
        ok(pg.evaluate('window.__gum') == 0, 'DESKTOP: the camera is never opened (getUserMedia called 0 times)')
        ok(pg.get_by_text('Import images').count() > 0, 'DESKTOP: importing a saved scan is still offered')
        pg.set_input_files('input[type=file] >> nth=0', ['/tmp/scan/shadowed.jpg']); pg.wait_for_timeout(2500)
        ok(pg.get_by_role('button', name='Scanner', exact=True).count() == 1 and pg.get_by_role('button', name='Camera', exact=True).count() == 0, 'DESKTOP workspace: Scanner button, no Camera button')
        with pg.expect_file_chooser(timeout=5000) as fc: pg.get_by_role('button', name='Retake', exact=True).click()
        ok(fc.value is not None, 'DESKTOP: Retake asks for a file instead of opening the camera')
        ok(pg.evaluate('window.__gum') == 0, 'DESKTOP: still no camera use after Retake')
        ctx.close()
        # the person can ask for a webcam, and go back
        ctx = b.new_context(viewport={'width': 1360, 'height': 1000}, permissions=['camera']); pg = ctx.new_page(); open_scan(pg)
        pg.get_by_role('button', name='Use a webcam or document camera instead').click(); pg.wait_for_timeout(500)
        ok(pg.get_by_text('Scan with the camera').count() > 0 and pg.get_by_text('Desktop scanner').count() == 0, 'DESKTOP: the webcam is available only when asked for')
        pg.get_by_role('button', name='Back to scanner').click(); pg.wait_for_timeout(500)
        ok(pg.get_by_text('Desktop scanner').count() > 0 and pg.get_by_text('Scan with the camera').count() == 0, 'DESKTOP: Back to scanner restores the scanner view')
        ctx.close()
        # ---------- phone
        ctx = b.new_context(viewport={'width': 390, 'height': 800}, has_touch=True, is_mobile=True, device_scale_factor=2, user_agent='Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 Chrome/158 Mobile Safari/537.36'); pg = ctx.new_page(); open_scan(pg, phone=True)
        ok(pg.get_by_text('Scan with the camera').count() > 0, 'PHONE: the camera leads the screen')
        ok(pg.get_by_text('Desktop scanner').count() == 0 and pg.get_by_text('bridge', exact=False).count() == 0, 'PHONE: no scanner or bridge wording at all')
        ok(pg.get_by_role('button', name='Use a webcam or document camera instead').count() == 0, 'PHONE: no desktop-only options')
        ctx.close()
        # ---------- iPad (reports itself as a Mac, but has touch)
        ctx = b.new_context(viewport={'width': 1024, 'height': 768}, user_agent='Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Safari/605.1.15'); ctx.add_init_script("Object.defineProperty(navigator,'maxTouchPoints',{get:()=>5});")
        pg = ctx.new_page(); open_scan(pg)
        ok(pg.get_by_text('Scan with the camera').count() > 0 and pg.get_by_text('Desktop scanner').count() == 0, 'TABLET (iPad): treated as a camera device')
        ctx.close()
        # ---------- adding a network scanner from the page
        spawn(['node', 'bridge/cortexa-scan-bridge.cjs'], env=env); time.sleep(1.5)
        ctx = b.new_context(viewport={'width': 1360, 'height': 1000}); pg = ctx.new_page(); open_scan(pg)
        pg.get_by_role('button', name='Look again').click() if pg.get_by_role('button', name='Look again').count() else None
        ok(has(pg, 'The bridge is running'), 'bridge found, asks for the pairing code')
        pg.get_by_label('Pairing code').fill(code()); pg.get_by_role('button', name='Connect').click()
        ok(has(pg, 'Scanner or printer address', 20000), 'connected with no scanners: the add-by-address form is open straight away')
        addr = pg.get_by_label('Scanner or printer address')
        addr.fill('8.8.8.8'); pg.get_by_role('button', name='Add scanner').click()
        ok(has(pg, 'not on this computer or your office network', 10000), 'an internet address is refused with a plain reason')
        addr.fill('127.0.0.1:1'); pg.get_by_role('button', name='Add scanner').click()
        ok(has(pg, 'No scanner answered', 15000), 'a wrong address says what to check')
        addr.fill('127.0.0.1:8099'); pg.get_by_role('button', name='Add scanner').click()
        ok(has(pg, 'was added', 15000), 'the real scanner is added by its address')
        pg.locator('label:has-text("Scanner") >> select').first.wait_for(timeout=10000); pg.wait_for_timeout(1500)
        opts = pg.locator('label:has-text("Scanner") >> select').first.locator('option').all_text_contents(); print('   scanners:', opts, flush=True)
        ok(any('Mock AirScan' in o and 'network' in o for o in opts), 'it is listed under its own model name')
        pg.locator('#main-content').get_by_role('button', name='Scan', exact=True).click()
        ok(has(pg, '1 page', 20000), 'and a scan from it arrives')
        ctx.close(); b.close()
finally:
    for pr in procs:
        try: os.killpg(os.getpgid(pr.pid), signal.SIGTERM)
        except Exception: pass
print('RESULT', sum(R), '/', len(R), flush=True)
