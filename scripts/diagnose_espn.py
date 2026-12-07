"""Explora la estructura de ESPN (sin clave, no gasta cupo) para diseñar la descarga."""
import json
import urllib.request
from pathlib import Path

OUT = Path(__file__).resolve().parent.parent / "diagnostics"
OUT.mkdir(exist_ok=True)
BASE = "https://site.api.espn.com/apis/site/v2/sports"
rep = {}


def get(url):
    req = urllib.request.Request(url, headers={"User-Agent": "match-stats/1.0"})
    try:
        with urllib.request.urlopen(req, timeout=30) as r:
            return json.loads(r.read().decode("utf-8"))
    except Exception as e:  # noqa: BLE001
        return {"_error": repr(e)}


def shape(x, depth=0, maxd=4):
    """Resumen de estructura: claves y tipos, sin volcar todo."""
    if depth >= maxd:
        return type(x).__name__
    if isinstance(x, dict):
        return {k: shape(v, depth + 1, maxd) for k, v in list(x.items())[:40]}
    if isinstance(x, list):
        return [shape(x[0], depth + 1, maxd)] if x else []
    return x if isinstance(x, (int, float, bool)) or (isinstance(x, str) and len(x) < 40) else type(x).__name__


# 1) Rango de fechas en el marcador de LaLiga (temporada actual)
sb = get(f"{BASE}/soccer/esp.1/scoreboard?dates=20260801-20261207&limit=1000")
ev = sb.get("events") or []
rep["laliga_range_events"] = len(ev)
rep["laliga_range_error"] = sb.get("_error")
for q in ["dates=20261129", "dates=202611", "dates=20261101-20261130", "seasontype=1&dates=2026"]:
    d = get(f"{BASE}/soccer/esp.1/scoreboard?{q}")
    rep[f"probe_{q}"] = {"events": len(d.get("events") or []), "error": d.get("_error"),
                         "keys": list(d.keys())[:8]}
done = [e for e in ev if e["status"]["type"].get("completed")]
rep["laliga_range_completed"] = len(done)
rep["laliga_event_shape"] = shape(ev[0], maxd=5) if ev else None
# temporada anterior
sb2 = get(f"{BASE}/soccer/esp.1/scoreboard?dates=20250801-20260601&limit=1000")
rep["laliga_prev_season_events"] = len(sb2.get("events") or [])

# 2) Resumen completo de un partido terminado
if done:
    s = get(f"{BASE}/soccer/esp.1/summary?event={done[-1]['id']}")
    rep["summary_rosters_shape"] = shape(s.get("rosters"), maxd=6)
    ros = s.get("rosters") or []
    if ros:
        players = ros[0].get("roster") or []
        rep["roster_first_players"] = players[:2]
    rep["summary_boxscore_teams_shape"] = shape((s.get("boxscore") or {}).get("teams"), maxd=5)
    rep["summary_header_comp_shape"] = shape(((s.get("header") or {}).get("competitions") or [{}])[0], maxd=4)
    rep["head_to_head_shape"] = shape(s.get("headToHeadGames"), maxd=5)
    rep["lastFiveGames_shape"] = shape(s.get("lastFiveGames"), maxd=5)
    rep["pickcenter"] = s.get("pickcenter")
    rep["odds"] = s.get("odds")

# 3) Próximos partidos (7 días) de las 5 ligas
for code in ["esp.1", "eng.1", "ita.1", "ger.1", "fra.1"]:
    d = get(f"{BASE}/soccer/{code}/scoreboard?dates=20261207-20261214&limit=200")
    rep[f"upcoming_{code}"] = [(e["date"], e["name"], e["status"]["type"]["name"]) for e in (d.get("events") or [])][:12]

# 4) NBA: rango, resumen y jugadores
nb = get(f"{BASE}/basketball/nba/scoreboard?dates=20261020-20261207&limit=1000")
nev = nb.get("events") or []
rep["nba_range_events"] = len(nev)
ndone = [e for e in nev if e["status"]["type"].get("completed")]
if ndone:
    s = get(f"{BASE}/basketball/nba/summary?event={ndone[-1]['id']}")
    box = s.get("boxscore") or {}
    rep["nba_players_shape"] = shape(box.get("players"), maxd=7)
    p0 = (box.get("players") or [{}])[0]
    st = (p0.get("statistics") or [{}])[0]
    rep["nba_player_example"] = (st.get("athletes") or [None])[0]
    rep["nba_stat_keys"] = st.get("keys") or st.get("names")
    rep["nba_team_stats_shape"] = shape(box.get("teams"), maxd=5)
    rep["nba_pickcenter"] = s.get("pickcenter")
nup = get(f"{BASE}/basketball/nba/scoreboard?dates=20261207-20261209")
rep["nba_upcoming"] = [(e["date"], e["name"]) for e in (nup.get("events") or [])][:10]

(OUT / "espn_report.json").write_text(json.dumps(rep, ensure_ascii=False, indent=1), encoding="utf-8")
print(json.dumps({k: (v if isinstance(v, (int, str)) else "...") for k, v in rep.items()}, indent=1))
