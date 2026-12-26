# Cómo funciona

## Datos y cifrado

```
repostajes-data/data/repostajes.enc.json   ← fuente de verdad: un solo fichero cifrado
        ▲   │
 commit │   │ lectura (con ETag: si no ha cambiado, no se descarga)
        │   ▼
IndexedDB: última copia y cola de cambios, también cifradas
        ▲   │
        │   ▼
store.ts (base + cola = lo que se ve) → pantallas
```

- **Clave maestra**: 256 bits aleatorios, creada en la primera configuración. Cifra los datos y el token (AES-256-GCM).
- **`public/config/auth.json`** (público) guarda esa clave envuelta dos veces: con la contraseña y con el código de
  recuperación (PBKDF2-SHA256, 600 000 iteraciones). Cambiar la contraseña solo vuelve a envolver la clave.
- **Recordar en este dispositivo** guarda la clave como `CryptoKey` no extraíble: el navegador puede usarla, pero ningún
  script puede leerla. La contraseña no se guarda en ningún sitio.
- **CSP**: la página solo puede hablar con su propio origen, con GitHub (`api.github.com` y la copia pública de precios) y con el
  servicio de precios del Ministerio.
- Los mensajes de los commits no llevan importes ni lugares.

**Dos dispositivos a la vez.** Cada escritura lleva el `sha` de la versión sobre la que se hizo, como un ETag en OData. Si
otro dispositivo guardó antes, GitHub responde 409, la app baja lo nuevo, vuelve a aplicar su cola encima y reintenta. Si los
dos cambiaron el mismo repostaje, gana el cambio más reciente. Lo borrado deja una marca para que una copia vieja no lo resucite.

## Lector de fotos

Todo ocurre en un worker del navegador. La foto no se sube ni se guarda.

1. **Detector** (PP-OCRv4): dónde hay texto, a varios tamaños. Los dígitos grandes se ven mejor en una copia pequeña.
2. **Lector de texto impreso** (PP-OCRv4) en cada recuadro.
3. **Lector de siete segmentos** en los recuadros que no son palabras. Los OCR normales fallan con esos displays, así que este
   se entrenó para la app con unos 200 000 displays sintéticos (`training/`): LCD, LED, cursivas, reflejos, desenfoque…
4. **Deducción** (`domain/deduce.ts`): en un surtidor siempre se cumple `total = litros × precio`. Se buscan tres números de la
   foto que lo cumplan, probando dónde puede ir la coma y los dígitos dudosos. Etiquetas y tamaños solo desempatan. Por eso
   funciona con cualquier surtidor y también con tickets.
5. En el cuadro del coche, los km son la cifra en `km` que tiene sentido después de la última apuntada. Así no se confunde con el
   parcial ni con la autonomía.

La primera vez se descargan unos 10 MB, que quedan guardados para usarlo sin cobertura.

## Gasolinera

La lista (unas 11 500) viaja con la app y se busca en el propio dispositivo: ni la búsqueda ni la posición salen de él. Solo se
guarda el nombre elegido, cifrado con lo demás. La gasolinera se rellena sola con la primera pista que haya:

1. **Ubicación de la foto** (EXIF, en JPEG o HEIC). El iPhone la incluye en las fotos de la fototeca si *Opciones → Ubicación* está activado.
2. **Ubicación del móvil**, si la foto se hace desde la app o tiene menos de 15 minutos. Safari quita la posición a las fotos hechas dentro
   de una web, pero en ese momento el móvil sigue en la gasolinera.
3. **Marca leída en la foto**, que además decide entre dos gasolineras contiguas. Sin ubicación, se usa la última visitada de esa marca.

Se acepta la más cercana a menos de 250 m. Lo escrito a mano nunca se pisa. Al buscar, el orden es por distancia a la foto, al móvil
o, si no se sabe nada, al centro de Madrid.

## Buscar

- **De dónde salen los precios**: del servicio del Ministerio (por provincia y carburante), de la copia de la rama `precios` o de lo último
  guardado en el dispositivo; gana el más reciente. El Ministerio ve la IP y la provincia que se pide, no la ubicación.
- **Ahorro**: `precio medio de la zona × litros − precio × (litros + lo que gasta la ida y la vuelta)`. La distancia es en línea recta por 1,3,
  y el consumo, el medido en los últimos depósitos. Los litros empiezan en la mediana de los seis últimos repostajes.
- **La línea de la gráfica** (solo en ordenador y tablet) es el precio con el que, a cada distancia, se gasta lo mismo que echando al precio medio sin moverse.
- **La que se propone** es la que más ahorra de las que están abiertas en ese momento según su horario. Los festivos no se conocen.
- **Cómo llegar**: con ratón abre Google Maps en otra pestaña. En móvil y tablet pregunta: Waze, Google Maps o Apple Maps (esta solo en Apple). iOS no
  ofrece esa lista a las webs ni dice qué apps hay instaladas; si falta la elegida, se abre su web.
- No cuenta descuentos de apps o tarjetas ni las gasolineras que solo venden a socios.

## Estadísticas

- **Consumo real**: solo entre dos depósitos llenos con sus km, sumando los parciales de en medio. La media pondera por km.
- **Km dudosos**: si los litros repostados entre dos lecturas no cuadran con la distancia, la lectura que más choca con las demás
  se tacha y no cuenta.
- **Lo que queda en el depósito**: parte del último lleno y descuenta los litros al día de los últimos cuatro meses. Es una estimación.

## Efectos

| Efecto | Dónde | Cómo |
|---|---|---|
| El popup nace del botón y acaba siendo la fila que has guardado | `MorphSheet.vue` | `clip-path` y `transform` movidos por muelles. Se puede interrumpir y arrastrar: conserva la velocidad |
| Gasolina con olas | `liquid.ts` | 72 columnas unidas por muelles. Reacciona al scroll, al ratón y al toque, y se para cuando está en calma |
| El texto cambia de color justo en la ola | `TankHero.vue` | El texto está dos veces y la segunda copia se recorta por la superficie en cada fotograma |
| Cifras de cuentakilómetros | `RollNumber.vue` | Cada dígito es una rueda de 0 a 9 |
| La tabla sale impresa como un ticket | `RefuelTable.vue` | Avanza línea a línea, con el borde rasgado |
| Los números vuelan de la foto a su campo | `RefuelForm.vue` | Salen de su sitio en la foto y siguen un arco |
| Las gráficas viajan al cambiar de periodo | `LineChart.vue` | Lo que se anima son los ejes |
| El color del texto cambia por el borde de la píldora | `SegmentedControl.vue` | Dos copias y un `clip-path` |
| Mantener pulsado para borrar | `HoldButton.vue` | Con opción de deshacer después |

Con *Reducir movimiento* activado en el sistema, todo cambia al instante, sin desplazamientos.
