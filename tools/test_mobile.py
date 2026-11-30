"""Phone-sized touch test (390x844, touch events via CDP). Assumes dist/ served on :8765."""
import sys, os, time
from playwright.sync_api import sync_playwright
OUT = sys.argv[1] if len(sys.argv) > 1 else '/tmp/mshots'
os.makedirs(OUT, exist_ok=True)
ARGS = ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist']
errors, logs = [], []
with sync_playwright() as p:
    b = p.chromium.launch(executable_path='/usr/bin/google-chrome', args=ARGS)
    ctx = b.new_context(viewport={'width': 390, 'height': 844}, device_scale_factor=2, is_mobile=True, has_touch=True)
    pg = ctx.new_page()
    pg.on('pageerror', lambda e: errors.append(str(e)))
    pg.on('console', lambda m: logs.append(f'{m.type}: {m.text}') if m.type in ('error', 'warning') and 'GPU stall' not in m.text else None)
    cdp = ctx.new_cdp_session(pg)
    def touch(kind, pts):
        cdp.send('Input.dispatchTouchEvent', {'type': kind, 'touchPoints': [{'x': x, 'y': y, 'id': i} for i, (x, y) in enumerate(pts)]})
    pg.goto('http://127.0.0.1:8765/')
    pg.wait_for_selector('#menu:not(.hidden)', timeout=60000)
    time.sleep(3)
    pg.screenshot(path=f'{OUT}/m01_title.png')
    print('quality', pg.evaluate("localStorage.getItem('dtusim.quality')"))
    pg.tap('#m-play'); time.sleep(4)
    pg.screenshot(path=f'{OUT}/m02_play.png')
    # joystick: push up for ~3 s
    s0 = pg.evaluate('({x:__dtu.S.pos.x,z:__dtu.S.pos.z,t:__dtu.simTime})')
    touch('touchStart', [(90, 700)])
    for i in range(30):
        touch('touchMove', [(90, 700 - min(60, 4 + i * 4))])
        time.sleep(0.1)
    pg.screenshot(path=f'{OUT}/m03_joystick.png')
    touch('touchEnd', [])
    s1 = pg.evaluate('({x:__dtu.S.pos.x,z:__dtu.S.pos.z,t:__dtu.simTime})')
    import math
    d = math.hypot(s1['x'] - s0['x'], s1['z'] - s0['z'])
    print('joystick moved %.1f m in %.2f s sim (%.2f m/s)' % (d, s1['t'] - s0['t'], d / max(1e-6, s1['t'] - s0['t'])))
    # camera drag on the right side
    y0 = pg.evaluate('__dtu.S.camYaw')
    touch('touchStart', [(320, 400)])
    for i in range(10):
        touch('touchMove', [(320 - i * 12, 400)]); time.sleep(0.05)
    touch('touchEnd', [])
    print('camYaw change %.3f' % (pg.evaluate('__dtu.S.camYaw') - y0))
    # pinch zoom out
    d0 = pg.evaluate('__dtu.S.camDist')
    touch('touchStart', [(250, 380), (300, 430)])
    for i in range(8):
        touch('touchMove', [(250 + i * 4, 380 + i * 4), (300 - i * 4, 430 - i * 4)]); time.sleep(0.05)
    touch('touchEnd', [])
    print('pinch camDist %.1f -> %.1f' % (d0, pg.evaluate('__dtu.S.camDist')))
    # bike + run buttons
    pg.tap('#b-bike'); time.sleep(0.5)
    print('bike on:', pg.evaluate('__dtu.S.bike'))
    pg.tap('#b-bike'); time.sleep(0.3)
    # map
    pg.tap('#b-map'); time.sleep(1.5)
    pg.screenshot(path=f'{OUT}/m04_map.png')
    pg.select_option('#m-select', 'ab4'); time.sleep(0.8)
    pg.screenshot(path=f'{OUT}/m05_mapcard.png')
    pg.tap('#pc-go'); time.sleep(2.5)
    print('roof btn visible:', pg.evaluate('!document.getElementById("b-roof").classList.contains("hidden")'))
    pg.screenshot(path=f'{OUT}/m06_ab4.png')
    pg.tap('#b-roof'); time.sleep(2.5)
    pg.screenshot(path=f'{OUT}/m07_roof.png')
    print('roof y', pg.evaluate('__dtu.S.pos.y'))
    pg.tap('#b-roof'); time.sleep(2)
    # pause + customize
    pg.tap('#b-menu'); time.sleep(0.8)
    pg.screenshot(path=f'{OUT}/m08_pause.png')
    pg.tap('#p-custom'); time.sleep(2.5)
    pg.screenshot(path=f'{OUT}/m09_custom.png')
    pg.tap('#c-play'); time.sleep(2)
    # landscape
    pg.set_viewport_size({'width': 844, 'height': 390}); time.sleep(2.5)
    pg.screenshot(path=f'{OUT}/m10_landscape.png')
    print('found', pg.evaluate('__dtu.S.found.size'))
    b.close()
print('PAGE ERRORS:', errors)
print('LOGS:', logs[:20])
