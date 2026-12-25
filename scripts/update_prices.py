"""Writes the prices of the day, one file per province, for when the Ministry does not answer.

They go to the branch 'precios', which always has a single commit: .github/workflows/prices.yml.
Same names as in the service of the Ministry, so that the app reads both the same way.

    python3 scripts/update_prices.py folder [local-copy.xls | local-copy.json]
"""
import json
import sys
from datetime import datetime
from pathlib import Path
from zoneinfo import ZoneInfo

from register import download, number, plain, read_register

PRICES = ('Precio Gasolina 95 E5', 'Precio Gasolina 98 E5', 'Precio Gasoleo A')
KEPT = ('Rótulo', 'Dirección', 'Municipio', 'Horario', 'Latitud', 'Longitud (WGS84)') + PRICES
FEWEST_EXPECTED = 9000
# In alphabetical order of the official number: 01 to 52
PROVINCES = (
    'araba,albacete,alicante,almeria,avila,badajoz,balears,barcelona,burgos,caceres,cadiz,castellon,ciudad real,cordoba,coruna,cuenca,girona,granada,guadalajara,gipuzkoa,huelva,'
    'huesca,jaen,leon,lleida,rioja,lugo,madrid,malaga,murcia,navarra,ourense,asturias,palencia,las palmas|palmas (las),pontevedra,salamanca,santa cruz,cantabria,segovia,sevilla,soria,'
    'tarragona,teruel,toledo,valencia,valladolid,bizkaia,zamora,zaragoza,ceuta,melilla'
).split(',')


def province_number(sName):
    sPlain = plain(sName)
    for iIndex, sKeys in enumerate(PROVINCES):
        if any(sKey in sPlain for sKey in sKeys.split('|')):
            return f'{iIndex + 1:02d}'
    raise SystemExit(f'Unknown province: {sName}')


if __name__ == '__main__':
    oFolder = Path(sys.argv[1])
    aRegister, sDate = read_register(sys.argv[2] if len(sys.argv) > 2 else download())
    sDate = sDate or datetime.now(ZoneInfo('Europe/Madrid')).strftime('%d/%m/%Y %H:%M:%S')
    mProvinces, iKept = {}, 0
    for oItem in aRegister:
        if str(oItem.get('Tipo Venta', '')).strip() == 'R' or not number(oItem['Latitud']) or not any(number(oItem.get(sPrice, '')) for sPrice in PRICES):
            continue
        sNumber = str(oItem.get('IDProvincia', '')).strip() or province_number(oItem['Provincia'])
        mProvinces.setdefault(sNumber, []).append({sName: str(oItem.get(sName, '')).strip() for sName in KEPT if str(oItem.get(sName, '')).strip()})
        iKept += 1
    if iKept < FEWEST_EXPECTED or len(mProvinces) != 52:
        print(f'::warning::Only {iKept} stations in {len(mProvinces)} provinces: the previous prices stay')
        sys.exit(0)
    oFolder.mkdir(parents=True, exist_ok=True)
    for sNumber, aItems in mProvinces.items():
        oFile = {'Fecha': sDate, 'Fuente': 'Geoportal Gasolineras, Ministerio para la Transición Ecológica y el Reto Demográfico', 'ListaEESSPrecio': aItems}
        (oFolder / f'{sNumber}.json').write_text(json.dumps(oFile, ensure_ascii=False, separators=(',', ':')), 'utf8')
    print(f'{iKept} stations with prices of {sDate}')
