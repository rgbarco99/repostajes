u=https://geoportalgasolineras.es/geoportal/resources/files/preciosEESS_es.xls
for i in 1 2 3 4 5; do
  c=$(curl -sS -m 80 -D h -o p.xls -H 'Origin: https://rgbarco99.github.io' -w '%{http_code}' $u); echo "try $i: $c $(stat -c %s p.xls)"
  [ "$c" = 200 ] && break; sleep 25
done
cat h
python3 check.py
