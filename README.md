# Repostajes

Registro de repostajes, consumo y gasto del coche, y buscador de las gasolineras que más compensan. Web estática en
GitHub Pages, sin backend: los datos viven cifrados en un repositorio privado y las fotos se leen en el propio móvil.

- App: https://rgbarco99.github.io/repostajes/
- Con datos de ejemplo: https://rgbarco99.github.io/repostajes/?demo
- Datos: `rgbarco99/repostajes-data` (privado)
- Cómo está hecho: [docs/COMO-FUNCIONA.md](docs/COMO-FUNCIONA.md)

## Puesta en marcha (una sola vez)

1. **Repo de datos**: `repostajes-data`, **privado**, con un README.
2. **Pages**: en este repo, *Settings → Pages → Source: GitHub Actions*.
3. Abre la app. Pide una contraseña y un token de GitHub *fine-grained* con acceso solo a
   `repostajes` y `repostajes-data`, y permiso *Contents: Read and write*.
4. Guarda el **código de recuperación** que enseña al terminar: es la única forma de entrar si se olvida la contraseña.
5. En el móvil: abre la URL, entra y *Añadir a pantalla de inicio*.

## Desarrollo

```bash
npm install
npm run dev        # http://localhost:5173/repostajes/
npm test           # tests unitarios
npm run build      # comprobación de tipos + build

# Recorrido completo en Chrome contra un GitHub simulado (Python + Playwright)
npx vite preview --port 4173 &
python3 scripts/e2e.py
```

## Estructura

```
src/
  domain/       modelo, estadísticas y deducción de qué es cada número de una foto (sin dependencias, con tests)
  ocr/          lector de fotos: worker con tres redes neuronales pequeñas
  lib/          cifrado, API de GitHub, sesión y sincronización
  motion/       muelles y simulación del líquido
  components/   piezas de la interfaz
training/       generador de datos y entrenamiento del lector de siete segmentos
public/ocr/     modelos ONNX (el runtime se genera al compilar)
```

## Lista de gasolineras

`public/estaciones.json` sale del registro oficial (Geoportal Gasolineras). La acción *Stations* la renueva los lunes y los jueves y
publica la app si ha cambiado. Se puede lanzar a mano en *Actions → Stations → Run workflow*. Los servidores del Ministerio no
siempre contestan a GitHub; si no lo hacen, se queda la lista anterior. Su fecha se ve al pie del buscador.

## Precios

La pestaña *Baratas* pide los precios de la provincia al Ministerio desde el propio dispositivo, solo al abrirla y como mucho cada
25 minutos. Por si no responde o no deja leerlos desde una web, la acción *Prices* los copia seis veces al día a la rama
[`precios`](https://github.com/rgbarco99/repostajes/tree/precios), que siempre tiene un solo commit. La app enseña los más recientes de
los dos y su fecha.

## Licencias de terceros

Las gasolineras y sus precios son datos del [Geoportal Gasolineras](https://geoportalgasolineras.es/) del Ministerio para la Transición Ecológica
y el Reto Demográfico (CC BY 4.0), con nombres y direcciones abreviados. Los precios no se modifican.

Los modelos `detector.onnx` y `printed.onnx` son PP-OCRv4 de [PaddleOCR](https://github.com/PaddlePaddle/PaddleOCR)
(Apache 2.0), reducidos: pesos en 16 bits y solo caracteres latinos. `segments.onnx` está entrenado para esta app con
imágenes sintéticas. ONNX Runtime es MIT y la tipografía Mona Sans, OFL 1.1.
