"""Headless Chrome smoke test: loads dist/, plays, moves, teleports, roofs, map, night, customizer.
Usage: python3 tools/test_desktop.py <outdir>"""
import sys, os, time, json, subprocess
from playwright.sync_api import sync_playwright

OUT = sys.argv[1] if len(sys.argv) > 1 else '/tmp/shots'
os.makedirs(OUT, exist_ok=True)
ROOT = os.path.join(os.path.dirname(__file__), '..', 'dist')
srv = subprocess.Popen([sys.executable, '-m', 'http.server', '8765', '--bind', '127.0.0.1'], cwd=ROOT,
                       stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
time.sleep(1)
logs, errors = [], []
ARGS = ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist']
try:
    with sync_playwright() as p:
        b = p.chromium.launch(executable_path='/usr/bin/google-chrome', args=ARGS, headless=True)
        pg = b.new_page(viewport={'width': 1280, 'height': 720})
        pg.on('console', lambda m: logs.append(f'{m.type}: {m.text}'))
        pg.on('pageerror', lambda e: errors.append(str(e)))
        pg.goto('http://127.0.0.1:8765/', wait_until='load')
        pg.wait_for_selector('#menu:not(.hidden)', timeout=60000)
        time.sleep(4)
        pg.screenshot(path=f'{OUT}/01_title.png')
        pg.click('#m-play')
        time.sleep(4)
        pg.screenshot(path=f'{OUT}/02_spawn.png')
        s0 = pg.evaluate('({x:__dtu.S.pos.x, z:__dtu.S.pos.z, fps:__dtu.fps})')
        pg.keyboard.down('KeyW'); time.sleep(2.5); pg.keyboard.up('KeyW')
        s1 = pg.evaluate('({x:__dtu.S.pos.x, z:__dtu.S.pos.z, fps:__dtu.fps})')
        print('walk', s0, '->', s1)
        pg.screenshot(path=f'{OUT}/03_walked.png')
        for lid in ['admin', 'oat', 'lake', 'library', 'sports', 'vlb', 'cvr', 'acad', 'micmac', 'gate']:
            pg.evaluate(f'__dtu.teleportTo("{lid}")')
            time.sleep(2.2)
            pos = pg.evaluate('({x:__dtu.S.pos.x, z:__dtu.S.pos.z, y:__dtu.S.pos.y, blocked:__dtu.collider.blocked(__dtu.S.pos.x,__dtu.S.pos.z)})')
            print('tp', lid, pos)
            pg.screenshot(path=f'{OUT}/tp_{lid}.png')
        # roof
        pg.evaluate('__dtu.teleportTo("ab4")'); time.sleep(2)
        vis = pg.evaluate('!document.getElementById("b-roof").classList.contains("hidden")')
        print('roof button visible near AB-4:', vis)
        if vis:
            pg.click('#b-roof'); time.sleep(2.5)
            print('on roof y=', pg.evaluate('__dtu.S.pos.y'))
            pg.keyboard.down('KeyD'); time.sleep(1.5); pg.keyboard.up('KeyD')
            pg.screenshot(path=f'{OUT}/05_roof.png')
            pg.click('#b-roof'); time.sleep(2)
            print('back down y=', pg.evaluate('__dtu.S.pos.y'))
        # bike + collision: ride north from admin for 4 s
        pg.evaluate('__dtu.teleportTo("admin")'); time.sleep(1.5)
        pg.keyboard.press('KeyB')
        pg.keyboard.down('KeyW'); time.sleep(3); pg.keyboard.up('KeyW')
        pos = pg.evaluate('({x:__dtu.S.pos.x, z:__dtu.S.pos.z, blocked:__dtu.collider.blocked(__dtu.S.pos.x,__dtu.S.pos.z)})')
        print('after bike', pos)
        pg.screenshot(path=f'{OUT}/06_bike.png')
        pg.keyboard.press('KeyB')
        # night
        pg.keyboard.press('KeyN'); pg.keyboard.press('KeyN'); time.sleep(1.5)
        pg.screenshot(path=f'{OUT}/07_night.png')
        pg.keyboard.press('KeyN'); time.sleep(0.5)
        # map
        pg.keyboard.press('KeyM'); time.sleep(1.2)
        pg.screenshot(path=f'{OUT}/08_map.png')
        pg.select_option('#m-select', 'nescafe'); time.sleep(0.8)
        pg.screenshot(path=f'{OUT}/09_map_card.png')
        pg.click('#pc-go'); time.sleep(2)
        print('after map teleport', pg.evaluate('({x:__dtu.S.pos.x, z:__dtu.S.pos.z, mode:__dtu.S.mode})'))
        # zoomed out aerial
        pg.mouse.move(640, 360)
        for _ in range(12): pg.mouse.wheel(0, 300); time.sleep(0.05)
        time.sleep(1.5)
        pg.screenshot(path=f'{OUT}/10_aerial.png')
        # pause + customizer
        pg.keyboard.press('Escape'); time.sleep(0.6)
        pg.screenshot(path=f'{OUT}/11_pause.png')
        pg.click('#p-custom'); time.sleep(2)
        pg.fill('#c-name', 'Vidushi')
        pg.click('#custom [data-k="hair"] button:nth-child(2)')
        pg.click('#custom [data-k="topStyle"] button:nth-child(3)')
        time.sleep(1.5)
        pg.screenshot(path=f'{OUT}/12_custom.png')
        pg.click('#c-play'); time.sleep(2)
        pg.screenshot(path=f'{OUT}/13_after_custom.png')
        print('found', pg.evaluate('__dtu.S.found.size'), 'fps', pg.evaluate('__dtu.fps'))
        b.close()
finally:
    srv.terminate()
print('PAGE ERRORS:', errors)
print('CONSOLE:', [l for l in logs if not l.startswith('debug')][:30])
