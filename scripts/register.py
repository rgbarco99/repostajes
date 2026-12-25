"""Downloads the official register of petrol stations, with its prices.

Source: Geoportal Gasolineras, Ministerio para la Transición Ecológica. Used by
update_stations.py and update_prices.py.
"""
import json
import subprocess
import sys
import time
import unicodedata
from pathlib import Path

import xlrd

# The same register in three official places. Depending on the machine and the day they do not answer
SOURCES = (
    ('https://energia.serviciosmin.gob.es/ServiciosRestCarburantes/PreciosCarburantes/EstacionesTerrestres/', '/tmp/estaciones.json'),
    ('https://geoportalgasolineras.es/geoportal/resources/files/preciosEESS_es.xls', '/tmp/estaciones.xls'),
    ('https://sedeaplicaciones.minetur.gob.es/ServiciosRESTCarburantes/PreciosCarburantes/EstacionesTerrestres/', '/tmp/estaciones.json'),
)
ROUNDS, SECONDS_BETWEEN_ROUNDS = 4, 60


def plain(sText):
    return unicodedata.normalize('NFD', str(sText)).encode('ascii', 'ignore').decode().lower().strip()


def download():
    for iRound in range(ROUNDS):
        if iRound:
            time.sleep(SECONDS_BETWEEN_ROUNDS)
        for sUrl, sPath in SOURCES:
            oResult = subprocess.run(
                ['curl', '-sSf', '--compressed', '--connect-timeout', '15', '--max-time', '90', '-H', 'Accept: application/json, */*', '-o', sPath, sUrl],
                capture_output=True, text=True,
            )
            if oResult.returncode == 0:
                return sPath
            print(f'Round {iRound + 1}: {oResult.stderr.strip()} {sUrl}', flush=True)
    # Not an error worth an e-mail: the app works with what it has, and shows its date
    print('::warning::The register did not answer. What there was stays until the next run')
    sys.exit(0)


def read_register(sPath):
    """Rows with the names of the JSON, and its date ('' in the spreadsheet)."""
    if sPath.endswith('.json'):
        oFile = json.loads(Path(sPath).read_text('utf-8-sig'))
        return oFile['ListaEESSPrecio'], oFile.get('Fecha', '')
    oSheet = xlrd.open_workbook(sPath).sheet_by_index(0)
    aRows = [oSheet.row_values(iRow) for iRow in range(oSheet.nrows)]
    iHeader = next(iRow for iRow, aRow in enumerate(aRows) if 'Provincia' in aRow and 'Dirección' in aRow)
    # Same columns, slightly different names: 'Precio gasolina 95 E5' or 'Tipo venta'
    mNames = {'longitud': 'Longitud (WGS84)', 'codigo postal': 'C.P.'}
    mNames |= {plain(sName): sName for sName in ('Precio Gasolina 95 E5', 'Precio Gasolina 98 E5', 'Precio Gasoleo A', 'Tipo Venta', 'Horario')}
    aNames = [mNames.get(plain(vName), str(vName).strip()) for vName in aRows[iHeader]]
    return [dict(zip(aNames, aRow)) for aRow in aRows[iHeader + 1:] if str(aRow[0]).strip()], ''


def number(vValue):
    try:
        return float(str(vValue).replace(',', '.'))
    except ValueError:
        return None
