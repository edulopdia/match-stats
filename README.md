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

1. ✅ Esqueleto de la app con **datos de ejemplo** (`scripts/generate_demo_data.py`).
2. ⏳ Descarga de datos reales con GitHub Actions (API-Football, ESPN, OddsPapi).
   Las claves irán en *Settings → Secrets and variables → Actions*, nunca en el código.

> Las probabilidades salen de estadísticas pasadas y no garantizan ningún resultado.
