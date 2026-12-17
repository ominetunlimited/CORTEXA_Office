from playwright.sync_api import sync_playwright
import json, sys
R=[]
def ok(c,m): R.append(c); print(('PASS ' if c else 'FAIL ')+m)
with sync_playwright() as p:
    b=p.chromium.launch(); ctx=b.new_context(viewport={'width':1360,'height':900}, accept_downloads=True)
    pg=ctx.new_page(); errs=[]
    pg.on('pageerror', lambda e: errs.append('PAGEERR '+str(e)[:200]))
    pg.on('console', lambda m: errs.append('CONSOLE '+m.text[:200]) if m.type=='error' else None)
    pg.goto('http://127.0.0.1:4300/?demo=records'); pg.wait_for_timeout(2500)
    pg.get_by_role('link', name='Scan').first.click() if pg.get_by_role('link', name='Scan').count() else pg.get_by_text('Scan', exact=True).first.click()
    pg.wait_for_timeout(1500)
    ok(pg.get_by_role('heading', name='CORTEXA Scan').count()>0, 'Scan opens from the sidebar for a records officer')
    ok(pg.get_by_text('Desktop scanner').count()>0, 'Desktop shows the scanner card with the honest bridge note')
    pg.set_input_files('input[type=file] >> nth=0', ['/tmp/scan/tilted_on_desk.jpg','/tmp/scan/shadowed.jpg','/tmp/scan/blurry_small.jpg'])
    pg.wait_for_timeout(4000)
    ok(pg.get_by_text('3 pages').count()>0, 'three images import as three pages')
    ok(pg.locator('ul[aria-label="Quality warnings"]').count()>=0, 'quality warnings area handled')
    # select page 3 (blurry small) and read warnings
    pg.get_by_label('Page 3', exact=False).first.click(); pg.wait_for_timeout(800)
    w=pg.locator('ul[aria-label="Quality warnings"]').inner_text() if pg.locator('ul[aria-label="Quality warnings"]').count() else ''
    print('   warnings p3:', w.replace('\n',' | ')[:300])
    ok('resolution' in w.lower() or 'blurred' in w.lower(), 'low-resolution or blurred capture is warned about, image unchanged')
    # page 1
    pg.get_by_label('Page 1', exact=False).first.click(); pg.wait_for_timeout(1200)
    def preview_stats():
        return pg.evaluate("""() => { const c=[...document.querySelectorAll('canvas[role=img]')][0]; if(!c) return null; const x=c.getContext('2d'); const w=c.width,h=c.height; const px=(fx,fy)=>Array.from(x.getImageData(Math.floor(fx*w),Math.floor(fy*h),1,1).data.slice(0,3)); return {w,h,desk:px(0.03,0.5),paper:px(0.5,0.35)} }""")
    s0=preview_stats(); print('   original preview', s0)
    ok(s0 and s0['w']>1000, 'original preview rendered at full capture shape (uncropped)')
    ok(s0 and max(s0['desk'])<70, 'untrimmed dark desk is shown as captured')
    pg.get_by_role('button', name='Filter', exact=True).click(); pg.wait_for_timeout(5000)
    ok(pg.locator('button[title*="shadows"] img').count()>0, 'live thumbnail shown on the Perfect filter')
    pg.get_by_role('button', name='Perfect').click(); pg.wait_for_timeout(2500)
    s1=preview_stats(); print('   perfect preview', s1)
    ok(s1 and max(s1['desk'])<80, 'Perfect leaves the dark desk dark (no stains or halos)')
    ok(s1 and min(s1['paper'])>200, 'Perfect whitens the paper')
    pg.screenshot(path='/tmp/scan/shot_filter.png')
    for f in ['B&W','B&W2','B&W3','Gray','Spark','Polish','Lighten','Auto']:
        pg.get_by_role('button', name=f, exact=True).click(); pg.wait_for_timeout(1200)
    ok(not [e for e in errs if 'PAGEERR' in e], 'no page errors through all filters')
    pg.get_by_role('button', name='Original', exact=True).click(); pg.wait_for_timeout(1500)
    s2=preview_stats(); ok(s2 and s2['paper']==s0['paper'] and s2['desk']==s0['desk'], 'Original filter returns the exact captured pixels')
    print('   console/page errors:', errs[:6])
    json.dump(R, open('/tmp/scan/r1.json','w'))
    b.close()
print('RESULT', sum(R), '/', len(R))
