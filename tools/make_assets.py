"""Render PNG icons from static/icon.svg and an OG preview from the running game (dist/ served on :8765)."""
import os, time, pathlib
from playwright.sync_api import sync_playwright
ROOT = pathlib.Path(__file__).resolve().parent.parent
svg = (ROOT / 'static' / 'icon.svg').read_text()
ARGS = ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist']
with sync_playwright() as p:
    b = p.chromium.launch(executable_path='/usr/bin/google-chrome', args=ARGS)
    for name, size in (('icon-512.png', 512), ('icon-192.png', 192), ('apple-touch-icon.png', 180)):
        pg = b.new_page(viewport={'width': size, 'height': size})
        sized = svg.replace('<svg ', '<svg width="%d" height="%d" ' % (size, size), 1)
        pg.set_content('<html><body style="margin:0;background:#0b0d1c">' + sized + '</body></html>')
        pg.screenshot(path=str(ROOT / 'static' / name), omit_background=False)
        pg.close()
    pg = b.new_page(viewport={'width': 1200, 'height': 630})
    pg.add_init_script("try{localStorage.clear()}catch(e){}")
    pg.goto('http://127.0.0.1:8765/')
    pg.wait_for_selector('#menu:not(.hidden)', timeout=60000)
    pg.evaluate("document.querySelector('.menu-btns').style.visibility='hidden';document.querySelector('.menu-foot').style.visibility='hidden'")
    time.sleep(9)
    pg.screenshot(path=str(ROOT / 'static' / 'og.png'))
    b.close()
print('ok')
