"""Icons for the home screen, drawn from public/icons/favicon.svg with Chrome."""
from pathlib import Path
from playwright.sync_api import sync_playwright
sSvg = Path('public/icons/favicon.svg').read_text()
with sync_playwright() as p:
    oBrowser = p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox'])
    for sName, iSize, bBleed in (('icon-192', 192, False), ('icon-512', 512, False), ('icon-maskable-512', 512, True), ('apple-touch-icon', 180, True)):
        oPage = oBrowser.new_page(viewport={'width': iSize, 'height': iSize})
        sArt = sSvg.replace('rx="15"', 'rx="0"') if bBleed else sSvg
        oPage.set_content(f'<style>*{{margin:0}}svg{{display:block;width:{iSize}px;height:{iSize}px}}</style>{sArt}')
        oPage.screenshot(path=f'public/icons/{sName}.png', omit_background=not bBleed)
    oBrowser.close()
