"""Turns the official register of petrol stations into public/estaciones.json.

Source: Geoportal Gasolineras, Ministerio para la Transición Ecológica (CC BY 4.0).
Runs every week in GitHub Actions (.github/workflows/stations.yml): the browser cannot ask
the Ministry directly, and this way nobody learns which stations you look for.

    pip install xlrd
    python3 scripts/update_stations.py [local-copy.xls | local-copy.json]
"""
import json
import re
import subprocess
import sys
import time
import unicodedata
from datetime import date
from pathlib import Path

import xlrd

# The same register in two official places. Depending on the machine and the day they answer 503
SPREADSHEET_URL = 'https://geoportalgasolineras.es/geoportal/resources/files/preciosEESS_es.xls'
SERVICE_URL = 'https://sedeaplicaciones.minetur.gob.es/ServiciosRESTCarburantes/PreciosCarburantes/EstacionesTerrestres/'
ROUNDS, SECONDS_BETWEEN_ROUNDS = 4, 90
TARGET = Path('public/estaciones.json')
FEWEST_EXPECTED = 9000  # there are about 12 000: far fewer means a broken file

# --- The register writes in capitals -------------------------------------------------------

SMALL = set('a al con d da das de del do dos e el els en i la las les lo los o per por s sa ses y'.split())
UPPER = set('BP Q8 ES E.S. SL S.L. SA S.A. SAT SCA S.C.A. GNC GLP II III IV VI VII VIII IX XI XII XIII XX IDS DST TGAS AGLA'.split())
SHORT = {
    'avenida': 'Av.', 'avda': 'Av.', 'avda.': 'Av.', 'av': 'Av.', 'av.': 'Av.', 'avinguda': 'Av.', 'calle': 'C.', 'cl': 'C.', 'c/': 'C.', 'carrer': 'C.',
    'carretera': 'Ctra.', 'cr': 'Ctra.', 'ctra': 'Ctra.', 'ctra.': 'Ctra.', 'poligono': 'Pol.', 'polígono': 'Pol.', 'pg': 'Pol.', 'plaza': 'Pl.', 'paseo': 'Pº',
    'kilometro': 'km', 'kilómetro': 'km', 'km': 'km', 'km.': 'km', 'p.k.': 'km', 'pk': 'km', 'numero': 'nº', 'número': 'nº', 'autovia': 'Autovía',
}


def pretty(sText, bAddress=False):
    aWords = re.sub(r'\s+,', ',', ' '.join(str(sText).split())).split(' ')
    aResult = []
    for iIndex, sWord in enumerate(aWords):
        sLow = sWord.lower()
        if bAddress and sLow in SHORT:
            aResult.append(SHORT[sLow])
        elif re.search(r'\d', sWord) or sWord.rstrip(',') in UPPER:  # roads such as A-6 or M-30
            aResult.append(sWord)
        elif iIndex and sLow.rstrip(',.') in SMALL:
            aResult.append(sLow)
        else:
            aResult.append(re.sub(r"(^|[-'’(/.])([^\W\d_])", lambda oMatch: oMatch[1] + oMatch[2].upper(), sLow))
    return ' '.join(aResult)


KIND = r'(?:Av\.|Ctra\.|C\.|Pl\.|Pº|Pol\.|Autovía|Autopista)'


def tidy_address(sText):
    sClean = pretty(sText, True)
    sClean = re.sub(rf'^{KIND} (?={KIND} )', '', sClean, flags=re.I)  # 'C. Pº Acacias', 'Av. Av. Textil'
    sClean = re.sub(r'\bkm[ ,]+(?=km\b)', '', sClean)
    sClean = re.sub(r'(?:,? km)?[ ,]+(?:S/N|s/n|S/n|0)$', '', sClean)  # no number: nothing to say
    sClean = re.sub(r'\bi(?=,|$)', 'I', sClean)  # Juan Carlos I
    return sClean.strip(' ,')


def plain(sText):
    return unicodedata.normalize('NFD', sText).encode('ascii', 'ignore').decode().lower()


def place_name(sText):
    """'Palmas (Las)' and 'Coruña, A' back in their natural order."""
    oMatch = re.fullmatch(r"(.+?)(?: \((.{1,4})\)|, (.{1,4}))", str(sText).strip())
    if oMatch:
        sArticle = oMatch[2] or oMatch[3]
        sText = sArticle + ('' if sArticle[-1] in "'’" else ' ') + oMatch[1]
    return pretty(sText)


# --- Reading -------------------------------------------------------------------------------

def download():
    for iRound in range(ROUNDS):
        if iRound:
            time.sleep(SECONDS_BETWEEN_ROUNDS)
        for sUrl, sPath in ((SPREADSHEET_URL, '/tmp/estaciones.xls'), (SERVICE_URL, '/tmp/estaciones.json')):
            oResult = subprocess.run(['curl', '-sSf', '--compressed', '--max-time', '90', '-H', 'Accept: application/json, */*', '-o', sPath, sUrl], capture_output=True, text=True)
            if oResult.returncode == 0:
                return sPath
            print(f'Round {iRound + 1}: {oResult.stderr.strip()} {sUrl}', flush=True)
    # Not an error worth an e-mail: the app works with the list it has, and shows its date
    print('::warning::The register did not answer. The previous list stays until the next run')
    sys.exit(0)


def read_register(sPath):
    if sPath.endswith('.json'):
        aList = json.loads(Path(sPath).read_text('utf-8-sig'))['ListaEESSPrecio']
        return [{**oItem, 'Longitud': oItem['Longitud (WGS84)'], 'Tipo venta': oItem['Tipo Venta']} for oItem in aList]
    oSheet = xlrd.open_workbook(sPath).sheet_by_index(0)
    aRows = [oSheet.row_values(iRow) for iRow in range(oSheet.nrows)]
    iHeader = next(iRow for iRow, aRow in enumerate(aRows) if 'Provincia' in aRow and 'Dirección' in aRow)
    aNames = [str(vName).strip() for vName in aRows[iHeader]]
    return [dict(zip(aNames, aRow)) for aRow in aRows[iHeader + 1:] if str(aRow[0]).strip()]


def number(vValue):
    try:
        return float(str(vValue).replace(',', '.'))
    except ValueError:
        return None


def compact(aRegister):
    mBrands, mTowns, oStations = {}, {}, set()
    for oItem in aRegister:
        fLatitude, fLongitude = number(oItem['Latitud']), number(oItem['Longitud'])
        if not fLatitude or fLongitude is None or str(oItem.get('Tipo venta', '')).strip() == 'R':  # R: only for members of a cooperative
            continue
        sProvince = place_name(oItem['Provincia'])
        sTown = place_name(oItem['Localidad'] or oItem['Municipio'])
        if plain(sTown) == plain(sProvince):
            sTown = sProvince  # 'Cordoba, Córdoba'
        oStations.add((
            sProvince, sTown, tidy_address(oItem['Dirección']), pretty(oItem['Rótulo']) or 'Sin rótulo', str(oItem['Código postal'] if 'Código postal' in oItem else oItem['C.P.']).strip(),
            round(fLatitude * 1e5), round(fLongitude * 1e5),
        ))
    aStations = []
    aLast = None
    for sProvince, sTown, sAddress, sBrand, sPostcode, iLatitude, iLongitude in sorted(oStations):
        # Two entries for one place, such as both sides of a forecourt: one is enough (300 = about 300 m)
        aThis = (sTown, sAddress, sBrand, iLatitude, iLongitude)
        if aLast and aLast[:3] == aThis[:3] and abs(aLast[3] - iLatitude) < 300 and abs(aLast[4] - iLongitude) < 300:
            continue
        aLast = aThis
        sPlace = sTown if sTown == sProvince else f'{sTown}, {sProvince}'
        aStations.append([mBrands.setdefault(sBrand, len(mBrands)), sAddress, mTowns.setdefault(sPlace, len(mTowns)), iLatitude, iLongitude, sPostcode])
    return list(mBrands), list(mTowns), aStations


if __name__ == '__main__':
    sPath = sys.argv[1] if len(sys.argv) > 1 else download()
    aRegister = read_register(sPath)
    aBrands, aTowns, aStations = compact(aRegister)
    if len(aStations) < FEWEST_EXPECTED:
        sys.exit(f'Only {len(aStations)} stations: the previous list stays')

    def lines(aValues):
        # One per line: the weekly change in git is just what changed
        return ',\n'.join(json.dumps(vValue, ensure_ascii=False, separators=(',', ':')) for vValue in aValues)

    def build(sDate):
        return f'{{"updated":"{sDate}",\n"brands":[\n{lines(aBrands)}\n],\n"towns":[\n{lines(aTowns)}\n],\n"stations":[\n{lines(aStations)}\n]}}\n'

    sBefore = TARGET.read_text('utf8') if TARGET.exists() else ''
    oOldDate = re.search(r'"updated":"(.+?)"', sBefore)
    if oOldDate and build(oOldDate[1]) == sBefore:
        print('No changes in the register')
    else:
        TARGET.write_text(build(date.today().isoformat()), 'utf8')
        print(f'{len(aRegister)} rows, {len(aStations)} stations, {len(aBrands)} brands, {len(aTowns)} towns')
