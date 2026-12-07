# Match Stats

App personal (web app para iPhone) de análisis estadístico de partidos:
5 grandes ligas de fútbol y NBA, con comparación de cuotas Bet365 / Winamax.

- App: https://edulopdia.github.io/match-stats/
- Coste: 0 € (GitHub Pages + GitHub Actions + planes gratuitos de las APIs).

## Estructura

| Carpeta | Qué contiene |
|---|---|
| `docs/` | La app que se publica en GitHub Pages (HTML, CSS, JS, iconos) |
| `docs/data/` | `football.json` y `nba.json`: los datos que lee la app |
| `docs/js/model.js` | Cálculo de probabilidades (Poisson en fútbol, normal en NBA) |
| `scripts/` | Scripts que generan los datos |

## Estado

- `scripts/update_data.py` descarga los datos reales cada 3 horas (workflow *Actualizar datos*):
  - **ESPN** (sin clave): calendario, resultados, estadísticas de equipo y de jugador, H2H.
  - **OddsPapi** (secreto `ODDSPAPI_KEY`, 250 peticiones/mes): cuotas Bet365 y Winamax.
    Fútbol ~2 veces al día y NBA ~1 vez al día para no pasar del cupo gratuito.
- `store/` guarda lo ya descargado para no repetir peticiones.
- `scripts/generate_demo_data.py` genera datos de ejemplo para probar la interfaz.
- API-Football se descartó: su plan gratuito no incluye la temporada actual.

> Las probabilidades salen de estadísticas pasadas y no garantizan ningún resultado.
