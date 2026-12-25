import collections, datetime, xlrd
s = xlrd.open_workbook('p.xls').sheet_by_index(0)
rows = [s.row_values(i) for i in range(s.nrows)]
h = next(i for i, r in enumerate(rows) if 'Provincia' in r and 'Dirección' in r)
for r in rows[:h]: print([v for v in r if v != ''])
names = [str(v).strip() for v in rows[h]]
l = [dict(zip(names, r)) for r in rows[h + 1:] if str(r[0]).strip()]
def n(v):
    try: return float(str(v).replace(',', '.'))
    except ValueError: return None
print('ROWS', len(l))
for k in names:
    f = [x[k] for x in l if str(x[k]).strip()]
    print('COL', k, '|', len(f), '|', f[:3])
print(collections.Counter(x.get('Tipo venta') for x in l), collections.Counter(x.get('Tipo servicio', '')[:20] for x in l).most_common(8))
g = next(k for k in names if '95 E5' in k and 'remium' not in k); d = next((k for k in names if 'datos' in k.lower()), None)
def when(v):
    if isinstance(v, float): return xlrd.xldate_as_datetime(v, 0)
    for f in ('%d/%m/%Y %H:%M', '%d/%m/%Y %H:%M:%S'):
        try: return datetime.datetime.strptime(str(v).strip(), f)
        except ValueError: pass
if d:
    t = [when(x[d]) for x in l]; t = [v for v in t if v]; last = max(t); print('LAST', last)
    print('AGE days', sorted(collections.Counter(min(9, (last - v).days) for v in t).items()))
m = sorted((x for x in l if str(x['Provincia']).upper().startswith('MADRID') and n(x[g]) and str(x.get('Tipo venta', 'P')).strip() != 'R'), key=lambda x: n(x[g]))
p = [n(x[g]) for x in m]; print('MADRID', len(m), p[0], p[len(p) // 4], p[len(p) // 2], p[-1])
import math
def km(x): return 111.195 * math.hypot(n(x['Latitud']) - 40.4168, (n(x['Longitud']) + 3.7038) * math.cos(math.radians(40.4)))
near = [x for x in m if n(x['Latitud']) and km(x) < 10]; q = [n(x[g]) for x in near]; print('10 km from Sol', len(near), q[0], q[len(q) // 2], q[-1])
for x in near[:15]: print(x[g], '|', x['Rótulo'], '|', x['Dirección'], '|', x['Municipio'], '|', x.get(d), '|', x.get('Horario'))
