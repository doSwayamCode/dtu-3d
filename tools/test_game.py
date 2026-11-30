"""Game-layer checks: samosas, challenges, tasks, NPCs. dist/ served on :8765."""
import time, sys, os
from playwright.sync_api import sync_playwright
OUT = sys.argv[1] if len(sys.argv) > 1 else '/tmp/gshots'
os.makedirs(OUT, exist_ok=True)
ARGS = ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist']
errs = []; res = {}
def ok(n, c, i=''):
    res[n] = bool(c); print(('PASS ' if c else 'FAIL ') + n, i)
with sync_playwright() as p:
    b = p.chromium.launch(executable_path='/usr/bin/google-chrome', args=ARGS)
    pg = b.new_page(viewport={'width': 1280, 'height': 720})
    pg.on('pageerror', lambda e: errs.append(str(e)))
    pg.on('console', lambda m: errs.append(m.text) if m.type == 'error' else None)
    pg.goto('http://127.0.0.1:8765/'); pg.wait_for_selector('#menu:not(.hidden)', timeout=60000)
    pg.evaluate("localStorage.clear(); localStorage.setItem('dtusim.quality','\"medium\"')"); pg.reload()
    pg.wait_for_selector('#menu:not(.hidden)', timeout=60000); time.sleep(1)
    pg.click('#m-play'); time.sleep(3)
    G = pg.evaluate('({n:__dtu.data.game.collect.length, ch:__dtu.data.game.challenges.map(c=>c.id), npcs:__dtu.game.npcs.length})'); print(G)
    # every samosa reachable spot is not inside a solid
    bad = pg.evaluate('__dtu.data.game.collect.filter(c => c[1] < 1 && __dtu.collider.blocked(c[0], c[2])).length')
    ok('ground samosas are on free ground', bad == 0, bad)
    # collect one
    pg.evaluate('(() => { const c = __dtu.data.game.collect[0]; __dtu.S.pos.set(c[0], c[1], c[2]); })()'); time.sleep(0.6)
    ok('samosa collected', pg.evaluate('__dtu.game.got.size') == 1)
    pg.screenshot(path=f'{OUT}/g1_samosa.png')
    # challenge start button at gate
    pg.evaluate('(() => { const c = __dtu.data.game.challenges[0]; __dtu.S.pos.set(c.start[0], 0, c.start[1]); })()'); time.sleep(0.8)
    ok('start button shows', pg.evaluate('!document.getElementById("b-act").classList.contains("hidden")'), pg.inner_text('#b-act'))
    pg.screenshot(path=f'{OUT}/g2_start.png')
    pg.keyboard.press('KeyE'); time.sleep(0.5)
    ok('challenge active', pg.evaluate('!!__dtu.game.active'))
    pg.keyboard.down('KeyW'); time.sleep(2.5); pg.keyboard.up('KeyW')
    pg.screenshot(path=f'{OUT}/g3_running.png')
    # walk the route by moving the player along it
    pg.evaluate('''(async () => { const r = __dtu.game.active.c.route; for (const p of r) { __dtu.S.pos.set(p[0], 0, p[1]); await new Promise(r => setTimeout(r, 120)); } })()''')
    time.sleep(1)
    ok('challenge finished + medal saved', pg.evaluate('!__dtu.game.active && !!__dtu.game.best.late'), pg.evaluate('JSON.stringify(__dtu.game.best)'))
    pg.screenshot(path=f'{OUT}/g4_finish.png')
    # multi checkpoint
    pg.evaluate('(() => { const c = __dtu.data.game.challenges.find(c=>c.id==="darshan"); __dtu.game.start(c); })()')
    pg.evaluate('''(async () => { const r = __dtu.game.active.c.route; for (const p of r) { __dtu.S.pos.set(p[0], 0, p[1]); await new Promise(r => setTimeout(r, 60)); } })()''')
    time.sleep(1); ok('multi-checkpoint challenge finishes', pg.evaluate('!!__dtu.game.best.darshan'))
    pg.evaluate('(() => { const c = __dtu.data.game.challenges.find(c=>c.id==="lap"); __dtu.game.start(c); })()')
    time.sleep(0.5); ok('lap does not finish instantly', pg.evaluate('!!__dtu.game.active'))
    pg.evaluate('''(async () => { const r = __dtu.game.active.c.route; for (const p of r) { __dtu.S.pos.set(p[0], 0, p[1]); await new Promise(r => setTimeout(r, 60)); } })()''')
    time.sleep(1); ok('lap finishes after full loop', pg.evaluate('!!__dtu.game.best.lap'))
    # tasks panel
    pg.keyboard.press('KeyT'); time.sleep(0.6)
    ok('tasks panel opens', pg.evaluate('__dtu.S.mode') == 'tasks')
    pg.screenshot(path=f'{OUT}/g5_tasks.png')
    pg.click('[data-go="maggi"]'); time.sleep(1.5)
    ok('Go teleports to challenge start', pg.evaluate('(() => { const c=__dtu.data.game.challenges.find(c=>c.id==="maggi"); return Math.hypot(__dtu.S.pos.x-c.start[0], __dtu.S.pos.z-c.start[1]) < 1 && __dtu.S.mode==="play"; })()'))
    # NPC talk
    pg.evaluate('(() => { const n = __dtu.game.npcs[3]; __dtu.S.pos.set(n.x + 1.5, 0, n.z); })()'); time.sleep(0.8)
    ok('student talks when approached', pg.evaluate('__dtu.game.stats.talked.length') >= 1, pg.inner_text('.bubble'))
    pg.screenshot(path=f'{OUT}/g6_npc.png')
    print('credits', pg.evaluate('__dtu.game.credits()'), pg.evaluate('__dtu.game.rank()'), 'fps', round(pg.evaluate('__dtu.fps')))
    pg.reload(); pg.wait_for_selector('#menu:not(.hidden)', timeout=60000)
    ok('game progress persists', pg.evaluate('__dtu.game.got.size >= 1 && !!__dtu.game.best.lap'))
    b.close()
print('ERRORS:', errs); print('ALL PASS' if all(res.values()) and not errs else 'SOME FAILED')
