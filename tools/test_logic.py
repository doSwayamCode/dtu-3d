"""Correctness checks: speed, wall + boundary collision, OAT steps, jump, persistence. dist/ served on :8765."""
import time, math
from playwright.sync_api import sync_playwright
ARGS = ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist']
errors = []
results = {}
def ok(name, cond, info=''):
    results[name] = bool(cond)
    print(('PASS ' if cond else 'FAIL ') + name, info)

with sync_playwright() as p:
    b = p.chromium.launch(executable_path='/usr/bin/google-chrome', args=ARGS)
    ctx = b.new_context(viewport={'width': 640, 'height': 400})
    pg = ctx.new_page()
    pg.on('pageerror', lambda e: errors.append(str(e)))
    pg.add_init_script("try{ if(!sessionStorage.getItem('x')){localStorage.clear();sessionStorage.setItem('x','1')} }catch(e){}")
    pg.goto('http://127.0.0.1:8765/')
    pg.wait_for_selector('#menu:not(.hidden)', timeout=60000)
    # low quality for speed in software rendering
    pg.evaluate("localStorage.setItem('dtusim.quality','\"low\"')")
    pg.reload(); pg.wait_for_selector('#menu:not(.hidden)', timeout=60000); time.sleep(1)
    pg.click('#m-play'); time.sleep(3)
    ok('gate discovered at spawn', pg.evaluate("__dtu.S.found.has('gate')"))
    S = lambda: pg.evaluate('({x:__dtu.S.pos.x,y:__dtu.S.pos.y,z:__dtu.S.pos.z,t:__dtu.simTime})')

    # 1) walking speed on open ground: teleport to the lake viewpoint and walk away from the lake (S key)
    pg.evaluate('__dtu.teleportTo("dsm")'); time.sleep(1.5)
    a = S(); pg.keyboard.down('KeyS'); time.sleep(3); pg.keyboard.up('KeyS'); time.sleep(0.3); c = S()
    v = math.hypot(c['x'] - a['x'], c['z'] - a['z']) / (c['t'] - a['t'])
    ok('walk speed ~4 m/s', 3.0 < v < 4.3, '%.2f m/s' % v)
    # running
    a = S(); pg.keyboard.down('ShiftLeft'); pg.keyboard.down('KeyW'); time.sleep(3); pg.keyboard.up('KeyW'); pg.keyboard.up('ShiftLeft'); time.sleep(0.3); c = S()
    v = math.hypot(c['x'] - a['x'], c['z'] - a['z']) / (c['t'] - a['t'])
    ok('run speed ~8 m/s', 5.5 < v < 8.2, '%.2f m/s' % v)

    # 2) walls: walk into Admin Block for 6 s; must never end inside a building
    pg.evaluate('__dtu.teleportTo("admin")'); time.sleep(1.5)
    pg.keyboard.down('KeyW'); inside = False
    for i in range(20):
        time.sleep(0.3)
        if pg.evaluate('__dtu.collider.insideSolid(__dtu.S.pos.x,__dtu.S.pos.z)'): inside = True
    pg.keyboard.up('KeyW')
    ok('cannot walk into Admin Block', not inside)
    # bike into Academic Block 3 (higher speed)
    pg.evaluate('__dtu.teleportTo("ab3")'); time.sleep(1.5)
    pg.keyboard.press('KeyB'); pg.keyboard.down('KeyW'); inside = False
    for i in range(20):
        time.sleep(0.3)
        if pg.evaluate('__dtu.collider.insideSolid(__dtu.S.pos.x,__dtu.S.pos.z)'): inside = True
    pg.keyboard.up('KeyW'); pg.keyboard.press('KeyB')
    ok('cannot cycle into Academic Block 3', not inside)

    # 3) boundary: from the gate viewpoint (facing out of the gate) keep running out for 8 s
    pg.evaluate('__dtu.teleportTo("gate")'); time.sleep(1.5)
    pg.keyboard.down('ShiftLeft'); pg.keyboard.down('KeyW'); out = False
    for i in range(16):
        time.sleep(0.5)
        if not pg.evaluate('__dtu.collider.insideBoundary(__dtu.S.pos.x,__dtu.S.pos.z)'): out = True
    pg.keyboard.up('KeyW'); pg.keyboard.up('ShiftLeft')
    ok('cannot leave campus through the gate', not out, str(S()))
    # lake: cannot walk into water
    pg.evaluate('__dtu.teleportTo("lake")'); time.sleep(1.5)
    pg.keyboard.down('KeyW'); wet = False
    for i in range(16):
        time.sleep(0.3)
        if pg.evaluate('__dtu.collider.insideSolid(__dtu.S.pos.x,__dtu.S.pos.z)'): wet = True
    pg.keyboard.up('KeyW')
    ok('cannot walk into the lake', not wet)

    # 4) OAT steps: put player on the stage edge then walk outward onto tiers, check y rises
    pg.evaluate('__dtu.teleportTo("oat")'); time.sleep(1.5)
    st = pg.evaluate('''(() => { const t = __dtu.data.oat.tiers; const top = t.reduce((a,b)=>b.h>a.h?b:a);
        const p = top.p[Math.floor(top.p.length/2)]; return {x:p[0], z:p[1], h:top.h}; })()''')
    pg.evaluate(f'__dtu.S.pos.set({st["x"]}, 0, {st["z"]})')
    time.sleep(0.2)
    g = pg.evaluate(f'__dtu.collider.groundAt({st["x"]},{st["z"]})')
    ok('OAT tiers have height', g > 0.3, 'ground=%.2f' % g)
    pg.evaluate('__dtu.teleportTo("oat")'); time.sleep(1.5)
    pg.keyboard.down('KeyW'); maxy = 0
    for i in range(25):
        time.sleep(0.25); maxy = max(maxy, pg.evaluate('__dtu.S.pos.y'))
    pg.keyboard.up('KeyW')
    ok('can climb the OAT steps', maxy > 0.4, 'max y=%.2f' % maxy)

    # 5) jump
    pg.evaluate('__dtu.teleportTo("dsm")'); time.sleep(1.5)
    pg.keyboard.press('Space'); hy = 0
    for i in range(10):
        time.sleep(0.05); hy = max(hy, pg.evaluate('__dtu.S.pos.y'))
    time.sleep(1.5)
    ok('jump goes up and lands', hy > 0.3 and pg.evaluate('__dtu.S.pos.y') < 0.05, 'peak %.2f' % hy)

    # 6) persistence
    n = pg.evaluate('__dtu.S.found.size')
    pg.reload(); pg.wait_for_selector('#menu:not(.hidden)', timeout=60000)
    ok('progress persists after reload', pg.evaluate('__dtu.S.found.size') == n, f'{n}')
    # 7) Escape opens pause, Escape resumes; M toggles map
    pg.click('#m-play'); time.sleep(1.5)
    pg.keyboard.press('Escape'); time.sleep(0.3)
    ok('Esc opens pause', pg.evaluate('__dtu.S.mode') == 'pause')
    pg.keyboard.press('Escape'); time.sleep(0.3)
    ok('Esc resumes', pg.evaluate('__dtu.S.mode') == 'play')
    pg.keyboard.press('KeyM'); time.sleep(0.5)
    ok('M opens map', pg.evaluate('__dtu.S.mode') == 'map')
    pg.keyboard.press('KeyM'); time.sleep(0.3)
    ok('M closes map', pg.evaluate('__dtu.S.mode') == 'play')
    info = pg.evaluate('({calls: __dtu.renderer.info.render.calls, tris: __dtu.renderer.info.render.triangles})')
    print('render info', info)
    b.close()
print('PAGE ERRORS:', errors)
print('ALL PASS' if all(results.values()) and not errors else 'SOME FAILED')
