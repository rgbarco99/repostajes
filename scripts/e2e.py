"""Whole journey in a real browser against a fake GitHub kept in memory.

    npm run build && npx vite preview --port 4173 &
    python3 scripts/e2e.py [folder for screenshots]
"""
import base64
import hashlib
import json
import re
import sys
from datetime import date, timedelta
from pathlib import Path

from playwright.sync_api import expect, sync_playwright

BASE = 'http://localhost:4173/repostajes/'
PASSWORD, NEW_PASSWORD = 'gasolina sin plomo 95', 'otra contraseña distinta'
SHOTS = Path(sys.argv[1]) if len(sys.argv) > 1 else None

TODAY = date.today()
ago = lambda iDays: (TODAY - timedelta(days=iDays)).isoformat()

# Made-up log. The first odometer reading does not match the litres on purpose
HISTORY = {
    'settings': {'carName': 'Coche de prueba', 'tankLiters': 36},
    'refuels': [
        {'id': f'old-{i}', 'date': ago(iDays), 'total': fTotal, 'liters': fLiters, 'odometer': km, 'full': bFull}
        for i, (iDays, fTotal, fLiters, km, bFull) in enumerate([
            (380, 40.0, 25.0, 6840, False), (310, 36.0, 23.0, None, False), (220, 60.0, 40.0, None, False), (140, 90.0, 55.0, None, False),
            (120, 43.0, 26.0, None, True), (80, 100.0, 60.0, None, True), (25, 33.0, 23.0, 9000, True), (5, 27.18, 20.0, 9400, True),
        ])
    ],
}


def prices(sNear, sMiddle, sFar, sDate=TODAY.strftime('%d/%m/%Y 09:30:00')):
    """Answer of the price service, with three stations north of the centre of Madrid."""
    row = lambda sName, sPrice, sLatitude: {'Rótulo': sName, 'Dirección': 'CALLE DE LA PRUEBA, 1', 'Municipio': 'Madrid', 'Horario': 'L-D: 24H', 'Tipo Venta': 'P', 'Latitud': sLatitude, 'Longitud (WGS84)': '-3,703800', 'PrecioProducto': sPrice}
    return json.dumps({'Fecha': sDate, 'ListaEESSPrecio': [row('CERCA', sNear, '40,420000'), row('MEDIA', sMiddle, '40,430000'), row('LEJOS', sFar, '40,500000')]})


class FakeGitHub:
    def __init__(self):
        self.mFiles, self.aCommits = {}, []
        self.bCollide = False  # someone else saves right before the next write
        self.bLate = False  # Pages has not published the access file
        self.bLimited = False  # GitHub does not answer without a token

    def handle(self, oRoute):
        oRequest = oRoute.request
        oHeaders = {'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*', 'access-control-expose-headers': 'etag'}
        answer = lambda iStatus, oBody=None, **mMore: oRoute.fulfill(status=iStatus, headers={**oHeaders, **mMore}, body='' if oBody is None else json.dumps(oBody))
        if oRequest.method == 'OPTIONS':
            return answer(204)
        # Anyone can read the public repository
        bPublic = oRequest.method == 'GET' and '/repostajes/contents/' in oRequest.url and 'authorization' not in oRequest.headers
        if bPublic and self.bLimited:
            return answer(403, {'message': 'API rate limit exceeded'})
        if not bPublic and oRequest.headers.get('authorization') != 'Bearer github_pat_prueba':
            return answer(401, {'message': 'Bad credentials'})
        sPath = oRequest.url.split('/repos/rgbarco99/')[1].split('?')[0]
        if '/contents/' not in sPath:
            return answer(200, {'permissions': {'push': True}})
        oFile = self.mFiles.get(sPath)
        if oRequest.method == 'GET':
            if not oFile:
                return answer(404, {'message': 'Not Found'})
            if 'raw' in oRequest.headers.get('accept', ''):
                return oRoute.fulfill(status=200, headers=oHeaders, body=oFile['text'])
            if oRequest.headers.get('if-none-match') == oFile['sha']:
                return answer(304)
            return answer(200, {'content': base64.b64encode(oFile['text'].encode()).decode(), 'sha': oFile['sha']}, etag=oFile['sha'])
        oBody = json.loads(oRequest.post_data)
        if self.bCollide and oFile:
            self.bCollide = False
            oFile['sha'] = 'saved-by-another-device'
        if (oFile or {}).get('sha') != oBody.get('sha'):
            self.aCommits.append('409')
            return answer(409, {'message': 'does not match'})
        sText = base64.b64decode(oBody['content']).decode()
        self.mFiles[sPath] = {'text': sText, 'sha': hashlib.sha1((sText + str(len(self.aCommits))).encode()).hexdigest()}
        self.aCommits.append(oBody['message'])
        answer(200, {'content': {'sha': self.mFiles[sPath]['sha']}})


def device(oBrowser, oGitHub, **mOptions):
    oContext = oBrowser.new_context(**{'viewport': {'width': 390, 'height': 844}, 'has_touch': True, 'is_mobile': True, 'locale': 'es-ES', 'service_workers': 'block', **mOptions})
    oPage = oContext.new_page()
    oPage.aErrors = []
    oPage.on('pageerror', lambda oError: oPage.aErrors.append(str(oError)))
    oPage.on('console', lambda oMessage: oPage.aErrors.append(oMessage.text) if oMessage.type == 'error' and 'Failed to load' not in oMessage.text else None)
    oContext.route('https://api.github.com/**', oGitHub.handle)

    def auth(oRoute):
        oFile = None if oGitHub.bLate else oGitHub.mFiles.get('repostajes/contents/public/config/auth.json')
        oRoute.fulfill(status=200 if oFile else 404, body=oFile['text'] if oFile else '')
    oContext.route(re.compile(r'localhost.*/config/auth\.json'), auth)
    return oContext, oPage


def shot(oPage, sName):
    if SHOTS:
        oPage.screenshot(path=SHOTS / f'{sName}.png')


def fill_refuel(oPage, sTotal, sPrice, sKm=''):
    oPage.locator('.add').click()
    oPage.wait_for_timeout(700)
    oPage.locator('[data-field=total]').fill(sTotal)
    oPage.locator('[data-field=price]').fill(sPrice)
    oPage.locator('[data-field=odometer]').fill(sKm)


with sync_playwright() as p:
    oBrowser = p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox'])
    oGitHub = FakeGitHub()

    # 1. First run
    oPhone, oPage = device(oBrowser, oGitHub)
    oPage.goto(BASE)
    expect(oPage.get_by_text('Primera vez')).to_be_visible()
    shot(oPage, 'setup')
    oPage.get_by_label('Contraseña, 12').fill(PASSWORD)
    oPage.get_by_label('Repítela').fill(PASSWORD)
    oPage.get_by_label('Token').fill('github_pat_mal')
    oPage.get_by_role('button', name='Empezar').click()
    expect(oPage.get_by_role('alert')).to_contain_text('no es válido')
    oPage.get_by_label('Token').fill('github_pat_prueba')
    oPage.get_by_role('button', name='Empezar').click()
    sCode = oPage.locator('.access-code').inner_text()
    shot(oPage, 'code')
    assert oPage.get_by_role('button', name='Entrar').is_disabled()
    oPage.get_by_label('Lo he guardado').check()
    oPage.get_by_role('button', name='Entrar').click()
    expect(oPage.get_by_text('Aún no hay repostajes')).to_be_visible()

    # 2. History from a file
    oPage.get_by_role('button', name='Ajustes').click()
    oPage.wait_for_timeout(600)
    shot(oPage, 'settings')
    oPage.locator('input[accept*=json]').set_input_files({'name': 'h.json', 'mimeType': 'application/json', 'buffer': json.dumps(HISTORY).encode()})
    expect(oPage.get_by_text('8 repostajes importados')).to_be_visible()
    expect(oPage.locator('tbody tr')).to_have_count(8)
    expect(oPage.locator('.is-doubtful:visible')).to_have_count(1)
    oPage.wait_for_timeout(1800)
    shot(oPage, 'imported')
    sRemote = oGitHub.mFiles['repostajes-data/contents/data/repostajes.enc.json']['text']
    assert set(json.loads(sRemote)) == {'iv', 'data'} and 'prueba' not in sRemote and 'refuels' not in sRemote
    assert PASSWORD not in json.dumps(oGitHub.mFiles) and 'github_pat' not in json.dumps(oGitHub.mFiles) and sCode not in json.dumps(oGitHub.mFiles)

    # 3. New refuel: two figures give the third, and the form warns about repeats and wrong km
    fill_refuel(oPage, '2718', '1359', '9000')
    expect(oPage.locator('[data-field=liters]')).to_have_value('20,00')
    expect(oPage.get_by_text('Son menos que los')).to_be_visible()
    expect(oPage.get_by_text('Ya tienes uno igual')).to_be_visible()
    oPage.locator('[data-field=total]').fill('30')
    oPage.locator('[data-field=odometer]').fill('9838')
    oStation = oPage.locator('[data-field=station]')
    oStation.tap()
    oFinder = oPage.locator('.finder')
    assert oFinder.locator('input').bounding_box()['y'] < 30, 'the box must be at the top before the keyboard comes up'
    oPage.keyboard.type('shell goya')
    expect(oPage.get_by_role('option').first).to_contain_text('Goya')
    oPage.get_by_role('option').first.click()
    expect(oPage.get_by_role('option')).to_have_count(0)
    expect(oFinder).to_be_hidden()
    sStation = oStation.inner_text()
    assert sStation.startswith('Shell\nC. Goya') and sStation.endswith('Madrid'), sStation
    expect(oPage.get_by_text(re.compile(r'438 km desde el .+, a 5,04 L/100 km'))).to_be_visible()
    oPage.get_by_role('button', name='Guardar repostaje').click()
    expect(oPage.locator('tbody tr')).to_have_count(9)
    expect(oPage.locator('dialog')).to_have_count(0)
    oPage.wait_for_timeout(900)

    # 4. No signal at the pump
    oPhone.set_offline(True)
    fill_refuel(oPage, '10', '1,5')
    oPage.get_by_role('button', name='Guardar repostaje').click()
    expect(oPage.get_by_text('Sin red, 1 por enviar')).to_be_visible()
    shot(oPage, 'offline')
    iCommits = len(oGitHub.aCommits)
    oPhone.set_offline(False)
    expect(oPage.get_by_text('Sin red')).to_have_count(0)
    oPage.wait_for_timeout(500)
    assert len(oGitHub.aCommits) == iCommits + 1

    # 5. Another device, and both saving at once: nothing is lost
    oLaptop, oDesk = device(oBrowser, oGitHub, viewport={'width': 1440, 'height': 900}, has_touch=False, is_mobile=False)
    oDesk.goto(BASE)
    oDesk.get_by_label('Contraseña').fill('no es esta')
    oDesk.get_by_role('button', name='Entrar').click()
    expect(oDesk.get_by_text('Esa no es la contraseña')).to_be_visible()
    shot(oDesk, 'login')
    oDesk.get_by_label('Contraseña').fill(PASSWORD)
    oDesk.get_by_role('button', name='Entrar').click()
    expect(oDesk.locator('tbody tr')).to_have_count(10)
    expect(oDesk.locator('.is-station', has_text='Goya')).to_have_count(1)
    fill_refuel(oPage, '11', '1,5')
    oPage.get_by_role('button', name='Guardar repostaje').click()
    oPage.wait_for_timeout(1500)
    fill_refuel(oDesk, '12', '1,5')
    oGitHub.bCollide = True
    oDesk.get_by_role('button', name='Guardar repostaje').click()
    expect(oDesk.locator('tbody tr')).to_have_count(11)
    oDesk.wait_for_timeout(1500)
    expect(oDesk.locator('tbody tr')).to_have_count(12)
    shot(oDesk, 'desk')

    # 6. Remembered device: straight in, also without network
    oDesk.reload()
    expect(oDesk.locator('tbody tr')).to_have_count(12)

    # 7. Edit, delete by holding, undo
    oDesk.locator('tr[data-id=old-6] button').click()
    oDesk.wait_for_timeout(700)
    shot(oDesk, 'edit')
    oHold = oDesk.get_by_role('button', name='Borrar')
    oHold.click()
    expect(oDesk.get_by_text('Mantén pulsado para borrar')).to_be_visible()
    oBox = oDesk.locator('.hold').bounding_box()
    oDesk.mouse.move(oBox['x'] + 30, oBox['y'] + 20)
    oDesk.mouse.down()
    oDesk.wait_for_timeout(1100)
    oDesk.mouse.up()
    expect(oDesk.locator('tbody tr')).to_have_count(11)
    oDesk.get_by_role('button', name='Deshacer').click()
    expect(oDesk.locator('tbody tr')).to_have_count(12)
    oDesk.wait_for_timeout(1500)

    # 8. Statistics
    oDesk.get_by_role('radio', name='Estadísticas').click()
    oDesk.wait_for_timeout(1500)
    shot(oDesk, 'desk-stats')
    oDesk.get_by_role('radio', name='Todo').click()
    oDesk.wait_for_timeout(1200)
    shot(oDesk, 'desk-stats-all')

    expect(oDesk.locator('.stations li', has_text='Goya')).to_have_count(1)

    # 9. Keyboard only, and Escape closes the list but not the form
    oDesk.locator('.add').click()
    oDesk.wait_for_timeout(700)
    oDesk.locator('[data-field=station]').focus()
    expect(oDesk.get_by_role('option').first).to_contain_text('Goya')  # used before: goes first
    oDesk.keyboard.type('lugo')
    oDesk.keyboard.press('ArrowDown')
    oDesk.keyboard.press('Enter')
    assert 'Lugo' in oDesk.locator('[data-field=station]').input_value()
    oDesk.keyboard.press('Tab')
    oDesk.locator('[data-field=station]').focus()
    oDesk.keyboard.press('Escape')
    expect(oDesk.get_by_role('option')).to_have_count(0)
    expect(oDesk.locator('dialog')).to_have_count(1)
    oDesk.keyboard.press('Escape')
    expect(oDesk.locator('dialog')).to_have_count(0)

    # 10. Buscar: takes the price of the Ministry, takes the trip off the saving and starts a refuel there
    oDesk.route('**/*.gob.es/**', lambda oRoute: oRoute.fulfill(status=200, headers={'access-control-allow-origin': '*'}, content_type='application/json', body=prices('1,300', '1,500', '1,250')))
    oDesk.route('**/raw.githubusercontent.com/**', lambda oRoute: oRoute.fulfill(status=200, headers={'access-control-allow-origin': '*'}, body=prices('1,900', '1,900', '1,900', '01/01/2020 10:00:00')))
    oDesk.get_by_role('radio', name='Buscar').click()
    expect(oDesk.locator('.totem h3')).to_have_text('Cerca')
    expect(oDesk.locator('.totem-price .sr-only')).to_have_text('1,300')
    expect(oDesk.locator('.offer')).to_have_count(3)
    oDesk.get_by_role('combobox', name='Distancia').click()
    oDesk.get_by_role('option', name='5 km', exact=True).click()
    expect(oDesk.locator('.offer')).to_have_count(2)
    oDesk.keyboard.press('ArrowDown')  # with the keyboard: opens it, types and accepts
    oDesk.keyboard.type('10')
    oDesk.keyboard.press('Enter')
    expect(oDesk.locator('.offer')).to_have_count(3)
    oDesk.get_by_role('radio', name='Precio').click()
    expect(oDesk.locator('.offer').first).to_contain_text('Lejos')
    oDesk.locator('.totem').get_by_role('button', name='Repostar aquí').click()
    expect(oDesk.locator('[data-field=station]')).to_have_value(re.compile('^Cerca, '))
    oDesk.wait_for_timeout(700)
    oDesk.keyboard.press('Escape')
    expect(oDesk.locator('dialog.sheet')).to_have_count(0)

    # 11. Forgotten password: the code lets in and the old password stops working
    oThird, oLost = device(oBrowser, oGitHub)
    oLost.goto(BASE)
    oLost.get_by_role('button', name='He olvidado').click()
    oLost.get_by_label('Código').fill(sCode.lower())
    oLost.get_by_label('Contraseña nueva').fill(NEW_PASSWORD)
    oLost.get_by_label('Repítela').fill(NEW_PASSWORD)
    oLost.get_by_role('button', name='Cambiar contraseña').click()
    expect(oLost.locator('tbody tr')).to_have_count(12)
    oFourth, oAgain = device(oBrowser, oGitHub)
    oAgain.goto(BASE)
    oAgain.get_by_label('Contraseña').fill(PASSWORD)
    oAgain.get_by_role('button', name='Entrar').click()
    expect(oAgain.get_by_text('Esa no es la contraseña')).to_be_visible()
    oAgain.get_by_label('Contraseña').fill(NEW_PASSWORD)
    oAgain.get_by_role('button', name='Entrar').click()
    expect(oAgain.locator('tbody tr')).to_have_count(12)

    # 12. Pages without the access file: a new device goes in all the same, and nobody is asked to start again
    oGitHub.bLate = True
    oLate = device(oBrowser, oGitHub)[1]
    oLate.goto(BASE)
    oLate.get_by_label('Contraseña').fill(NEW_PASSWORD)
    oLate.get_by_role('button', name='Entrar').click()
    expect(oLate.locator('tbody tr')).to_have_count(12)
    oGitHub.bLimited = True
    oBlind = device(oBrowser, oGitHub)[1]
    oBlind.goto(BASE)
    expect(oBlind.get_by_role('button', name='Entrar')).to_be_visible()
    expect(oBlind.get_by_text('Primera vez')).to_have_count(0)

    # 13. Two devices asking for the first password at once: the second one cannot replace the key of the first
    oFresh = FakeGitHub()
    aFirst = [device(oBrowser, oFresh)[1] for _ in range(2)]
    for oEach in aFirst:
        oEach.goto(BASE)
        oEach.get_by_label('Contraseña, 12').fill(PASSWORD)
        oEach.get_by_label('Repítela').fill(PASSWORD)
        oEach.get_by_label('Token').fill('github_pat_prueba')
    aFirst[0].get_by_role('button', name='Empezar').click()
    expect(aFirst[0].locator('.access-code')).to_be_visible()
    sKept = oFresh.mFiles['repostajes/contents/public/config/auth.json']['sha']
    aFirst[1].get_by_role('button', name='Empezar').click()
    expect(aFirst[1].get_by_role('alert')).to_contain_text('Ya habías puesto una contraseña')
    expect(aFirst[1].get_by_role('button', name='Entrar')).to_be_visible()
    assert oFresh.mFiles['repostajes/contents/public/config/auth.json']['sha'] == sKept

    aErrors = oPage.aErrors + oDesk.aErrors + oLost.aErrors + oAgain.aErrors
    print('commits', oGitHub.aCommits)
    print('errors', aErrors)
    assert '409' in oGitHub.aCommits and not aErrors
    oBrowser.close()
print('OK')
