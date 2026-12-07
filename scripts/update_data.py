"""Descarga datos reales y genera docs/data/football.json y docs/data/nba.json.

Fuentes (todas gratis):
  * ESPN (sin clave): calendario, resultados y estadísticas de equipo y jugador.
  * OddsPapi (clave ODDSPAPI_KEY, 250 peticiones/mes): cuotas Bet365 y Winamax.

Lo descargado se guarda en store/ para no repetir peticiones: la primera
ejecución carga la temporada completa y las siguientes solo lo nuevo.

Uso: python scripts/update_data.py [--odds auto|force|skip]
"""
import argparse
import difflib
import json
import os
import re
import time
import unicodedata
import urllib.error
import urllib.parse
import urllib.request
from collections import defaultdict
from datetime import datetime, timedelta, timezone
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
STORE = ROOT / "store"
OUT = ROOT / "docs" / "data"
ESPN = "https://site.api.espn.com/apis/site/v2/sports"
NOW = datetime.now(timezone.utc)
LOG = []

LEAGUES = [  # id app, nombre, código ESPN, torneo OddsPapi
    ("laliga", "LaLiga", "esp.1", 8),
    ("premier", "Premier League", "eng.1", 17),
    ("seriea", "Serie A", "ita.1", 23),
    ("bundesliga", "Bundesliga", "ger.1", 35),
    ("ligue1", "Ligue 1", "fra.1", 34),
]
CUPS = [  # id app, nombre, código ESPN, nombre del torneo en OddsPapi
    ("ucl", "Champions League", "uefa.champions", "UEFA Champions League"),
    ("uel", "Europa League", "uefa.europa", "UEFA Europa League"),
    ("uecl", "Conference League", "uefa.europa.conf", "UEFA Conference League"),
    ("copa", "Copa del Rey", "esp.copa_del_rey", "Copa del Rey"),
    ("facup", "FA Cup", "eng.fa", "FA Cup"),
]
CUP_MIN_MATCHES = 3  # en copas solo se muestran equipos con al menos 3 partidos analizados
NBA_TOURNAMENT = 132
FOOTBALL_DAYS_AHEAD = 7
NBA_HOURS_AHEAD = 48


def log(msg):
    print(msg, flush=True)
    LOG.append(msg)


def read_json(path, default):
    try:
        return json.loads(Path(path).read_text(encoding="utf-8"))
    except (FileNotFoundError, json.JSONDecodeError):
        return default


def write_json(path, data, pretty=False):
    path = Path(path)
    path.parent.mkdir(parents=True, exist_ok=True)
    txt = json.dumps(data, ensure_ascii=False, indent=1 if pretty else None,
                     separators=None if pretty else (",", ":"), sort_keys=not pretty)
    if path.exists() and path.read_text(encoding="utf-8") == txt:
        return False
    path.write_text(txt, encoding="utf-8")
    return True


def http_json(url, tries=3, pause=0.25):
    for i in range(tries):
        try:
            req = urllib.request.Request(url, headers={"User-Agent": "match-stats/1.0"})
            with urllib.request.urlopen(req, timeout=30) as r:
                data = json.loads(r.read().decode("utf-8"))
            time.sleep(pause)
            return data
        except urllib.error.HTTPError as e:
            if e.code in (400, 401, 403, 404):
                return {"_error": e.code}
            time.sleep(2 * (i + 1))
        except Exception:  # noqa: BLE001
            time.sleep(2 * (i + 1))
    return {"_error": "timeout"}


def fnum(x):
    try:
        return float(str(x).replace("%", ""))
    except (TypeError, ValueError):
        return 0.0


def norm(s):
    s = unicodedata.normalize("NFKD", str(s)).encode("ascii", "ignore").decode().lower()
    return re.sub(r"[^a-z0-9 ]+", " ", s).strip()


def months_between(start, end):
    y, m = start
    out = []
    while (y, m) <= end:
        out.append(f"{y}{m:02d}")
        m += 1
        if m == 13:
            y, m = y + 1, 1
    return out


def avg(lst):
    return sum(lst) / len(lst) if lst else 0.0


def r2(x):
    return round(x, 2)


# =============================================================== FÚTBOL (ESPN)
TEAM_STAT = {"foulsCommitted": "fouls", "yellowCards": "yc", "redCards": "rc", "wonCorners": "corners",
             "totalShots": "shots", "shotsOnTarget": "sot", "possessionPct": "poss"}
PLAYER_STAT = {"totalGoals": "goals", "totalShots": "shots", "shotsOnTarget": "sot", "foulsCommitted": "fc",
               "foulsSuffered": "fs", "yellowCards": "yc", "redCards": "rc", "goalAssists": "ast", "appearances": "app"}


def pos_code(p):
    n = (p or {}).get("name", "") + " " + (p or {}).get("abbreviation", "")
    if re.search(r"goal|\bG\b", n, re.I):
        return "POR"
    if re.search(r"defend|back|\bD\b|CD|LB|RB", n, re.I):
        return "DEF"
    if re.search(r"forward|striker|wing|\bF\b|CF|ST", n, re.I):
        return "DEL"
    return "MED"


def event_basic(e):
    comp = (e.get("competitions") or [{}])[0]
    teams = {c.get("homeAway"): c for c in comp.get("competitors", [])}
    h, a = teams.get("home", {}), teams.get("away", {})
    return {
        "id": e["id"], "date": e.get("date"),
        "state": (e.get("status") or {}).get("type", {}).get("state"),
        "completed": bool((e.get("status") or {}).get("type", {}).get("completed")),
        "home": {"id": h.get("team", {}).get("id"), "name": h.get("team", {}).get("displayName")},
        "away": {"id": a.get("team", {}).get("id"), "name": a.get("team", {}).get("displayName")},
        "hs": int(fnum(h.get("score"))) if h.get("score") not in (None, "") else None,
        "as": int(fnum(a.get("score"))) if a.get("score") not in (None, "") else None,
    }


def football_summary(code, ev):
    s = http_json(f"{ESPN}/soccer/{code}/summary?event={ev['id']}")
    if "_error" in s:
        return None
    rec = dict(ev)
    stats = {}
    for t in (s.get("boxscore") or {}).get("teams", []):
        side = t.get("homeAway")
        stats[side] = {v: fnum(next((x.get("displayValue") for x in t.get("statistics", []) if x.get("name") == k), 0))
                       for k, v in TEAM_STAT.items()}
    if "home" not in stats or "away" not in stats:
        return None
    rec["stats"] = stats
    players = {"home": [], "away": []}
    for ros in s.get("rosters") or []:
        side = ros.get("homeAway")
        for p in ros.get("roster") or []:
            st = {x.get("name"): x.get("value") for x in p.get("stats") or []}
            if not (p.get("starter") or p.get("subbedIn") or fnum(st.get("appearances"))):
                continue
            row = {"id": (p.get("athlete") or {}).get("id"), "name": (p.get("athlete") or {}).get("displayName"),
                   "pos": pos_code(p.get("position")), "st": bool(p.get("starter"))}
            for k, v in PLAYER_STAT.items():
                if k != "appearances":
                    row[v] = int(fnum(st.get(k)))
            players.setdefault(side, []).append(row)
    rec["players"] = players
    return rec


def season_start_year(sport):
    return NOW.year if NOW.month >= (7 if sport == "football" else 9) else NOW.year - 1


def football_sync():
    """Actualiza el almacén de partidos y devuelve (temporada, próximos) por liga."""
    sy = season_start_year("football")
    cur_end = (NOW.year, NOW.month)
    nxt = (NOW + timedelta(days=FOOTBALL_DAYS_AHEAD + 1))
    result = {}
    comps = [(lid, name, code, False) for lid, name, code, _ in LEAGUES] + [(lid, name, code, True) for lid, name, code, _ in CUPS]
    for lid, lname, code, is_cup in comps:
        base = STORE / "football" / code
        # --- histórico de temporadas anteriores (solo resultados, una vez; las copas no lo necesitan)
        hist_path = base / "history.json"
        hist = {} if is_cup else read_json(hist_path, None)
        if hist is None:
            hist = {}
            for y in range(sy - 3, sy):
                for mon in months_between((y, 8), (y + 1, 6)):
                    d = http_json(f"{ESPN}/soccer/{code}/scoreboard?dates={mon}&limit=200")
                    for e in d.get("events") or []:
                        b = event_basic(e)
                        if b["completed"]:
                            hist[b["id"]] = {k: b[k] for k in ("id", "date", "home", "away", "hs", "as")}
            write_json(hist_path, hist)
            log(f"[{lid}] histórico H2H: {len(hist)} partidos")
        # --- temporada actual
        first = (sy, 7) if is_cup else (sy, 8)
        months = months_between(first, (nxt.year, nxt.month))
        stored = {}
        for mon in months_between(first, cur_end):
            stored.update(read_json(base / f"{mon}.json", {}))
        upcoming, new = [], 0
        fetch_months = months if not stored else [m for m in months if m >= f"{(NOW - timedelta(days=10)):%Y%m}"]
        for mon in fetch_months:
            d = http_json(f"{ESPN}/soccer/{code}/scoreboard?dates={mon}&limit=200")
            if "_error" in d:
                log(f"[{lid}] error calendario {mon}: {d['_error']}")
                continue
            month_store = read_json(base / f"{mon}.json", {})
            changed = False
            for e in d.get("events") or []:
                b = event_basic(e)
                if b["completed"]:
                    if b["id"] not in month_store:
                        rec = football_summary(code, b)
                        if rec:
                            month_store[b["id"]] = rec
                            stored[b["id"]] = rec
                            changed = True
                            new += 1
                elif b["state"] == "pre":
                    dt = datetime.fromisoformat(b["date"].replace("Z", "+00:00"))
                    if NOW - timedelta(hours=2) <= dt <= NOW + timedelta(days=FOOTBALL_DAYS_AHEAD):
                        upcoming.append(b)
            if changed:
                write_json(base / f"{mon}.json", month_store)
        log(f"[{lid}] temporada: {len(stored)} partidos guardados (+{new} nuevos), {len(upcoming)} próximos")
        result[lid] = {"name": lname, "code": code, "matches": stored, "history": hist, "upcoming": upcoming, "cup": is_cup}
    return result


def team_profile(team_id, matches, venue):
    """Medias de un equipo: mezcla 50 % global + 50 % en casa/fuera (si hay ≥3 partidos)."""
    rows = {"all": [], "venue": []}
    for m in matches.values():
        for side, other in (("home", "away"), ("away", "home")):
            if m[side]["id"] != team_id:
                continue
            s, o = m["stats"][side], m["stats"][other]
            r = {"goals_for": m["hs"] if side == "home" else m["as"], "goals_against": m["as"] if side == "home" else m["hs"],
                 "corners_for": s["corners"], "corners_against": o["corners"],
                 "cards": s["yc"] + s["rc"], "cards_against": o["yc"] + o["rc"],
                 "shots": s["shots"], "shots_against": o["shots"], "shots_on": s["sot"], "shots_on_against": o["sot"],
                 "fouls": s["fouls"], "fouls_against": o["fouls"], "possession": s["poss"]}
            rows["all"].append(r)
            if side == venue:
                rows["venue"].append(r)
    if not rows["all"]:
        return None
    keys = rows["all"][0].keys()
    out = {"matches": len(rows["all"]), "venue_matches": len(rows["venue"])}
    for k in keys:
        a = avg([r[k] for r in rows["all"]])
        v = avg([r[k] for r in rows["venue"]]) if len(rows["venue"]) >= 3 else a
        out[k] = r2(0.5 * a + 0.5 * v)
    return out


def team_form(team_id, matches, n=6, with_comp=False):
    games = sorted([m for m in matches.values() if team_id in (m["home"]["id"], m["away"]["id"])],
                   key=lambda m: m["date"], reverse=True)[:n]
    out = []
    for m in games:
        home = m["home"]["id"] == team_id
        gf, ga = (m["hs"], m["as"]) if home else (m["as"], m["hs"])
        row = {"date": m["date"][:10], "opp": (m["away"] if home else m["home"])["name"], "venue": "C" if home else "F",
               "gf": gf, "ga": ga, "res": "V" if gf > ga else ("E" if gf == ga else "D")}
        if with_comp and m.get("_comp"):
            row["comp"] = m["_comp"]
        out.append(row)
    return out


def football_players(team_id, matches, max_players=10):
    games = sorted([m for m in matches.values() if team_id in (m["home"]["id"], m["away"]["id"])], key=lambda m: m["date"])
    recent_ids = {m["id"] for m in games[-5:]}
    agg = {}
    for m in games:
        side = "home" if m["home"]["id"] == team_id else "away"
        for p in m.get("players", {}).get(side, []):
            if p["pos"] == "POR" or not p.get("id"):
                continue
            a = agg.setdefault(p["id"], {"name": p["name"], "pos": p["pos"], "apps": [], "recent": False})
            a["apps"].append(p)
            a["name"] = p["name"]
            if m["id"] in recent_ids:
                a["recent"] = True
    out = []
    for a in agg.values():
        apps = a["apps"]
        starts = [p for p in apps if p["st"]]
        if len(apps) < 3 or not a["recent"]:
            continue
        base = starts if len(starts) >= 3 else apps
        pg = {"shots": avg([p["shots"] for p in base]), "shots_on": avg([p["sot"] for p in base]),
              "goals": avg([p["goals"] for p in base]), "fouls": avg([p["fc"] for p in base]),
              "fouled": avg([p["fs"] for p in base]), "cards": avg([p["yc"] + p["rc"] for p in base]),
              "assists": avg([p["ast"] for p in base])}
        out.append({
            "name": a["name"], "pos": a["pos"], "games": len(apps), "starts": len(starts),
            "basis": "titular" if base is starts else "jugados",
            "per_game": {k: r2(v) for k, v in pg.items()},
            "totals": {"goals": sum(p["goals"] for p in apps), "shots": sum(p["shots"] for p in apps),
                       "shots_on": sum(p["sot"] for p in apps), "cards": sum(p["yc"] + p["rc"] for p in apps)},
            "last5": [{"shots": p["shots"], "shots_on": p["sot"], "goals": p["goals"], "fouls": p["fc"],
                       "cards": p["yc"] + p["rc"], "st": p["st"]} for p in apps[-5:]][::-1],
        })
    out.sort(key=lambda p: (p["starts"], p["per_game"]["shots"]), reverse=True)
    return out[:max_players]


def h2h(home_id, away_id, *pools, n=6):
    seen, res = set(), []
    for pool in pools:
        for m in pool.values():
            if {m["home"]["id"], m["away"]["id"]} == {home_id, away_id} and m["id"] not in seen and m.get("hs") is not None:
                seen.add(m["id"])
                res.append({"date": m["date"][:10], "home": m["home"]["name"], "away": m["away"]["name"], "hg": m["hs"], "ag": m["as"]})
    return sorted(res, key=lambda x: x["date"], reverse=True)[:n]


def league_averages(matches):
    """Media por equipo y partido en la liga (base del modelo multiplicativo)."""
    acc = defaultdict(list)
    for m in matches.values():
        for side in ("home", "away"):
            s = m["stats"][side]
            acc["goals"].append(m["hs"] if side == "home" else m["as"])
            acc["corners"].append(s["corners"])
            acc["cards"].append(s["yc"] + s["rc"])
            acc["shots"].append(s["shots"])
            acc["shots_on"].append(s["sot"])
            acc["fouls"].append(s["fouls"])
    return {k: r2(avg(v)) for k, v in acc.items()}


def build_football(sync):
    matches_out = []
    # Para las copas se usa todo lo jugado esta temporada (ligas + copas): los equipos vienen de ligas distintas
    pool, histories = {}, {}
    for d in sync.values():
        for k, rec in d["matches"].items():
            rec["_comp"] = d["name"]
            pool[k] = rec
        histories.update(d["history"])
    league_pool = {k: v for d in sync.values() if not d["cup"] for k, v in d["matches"].items()}
    pool_avg = league_averages(league_pool)
    for lid, d in sync.items():
        cup = d["cup"]
        base = pool if cup else d["matches"]
        lavg = pool_avg if cup else league_averages(d["matches"])
        for ev in d["upcoming"]:
            hp = team_profile(ev["home"]["id"], base, "home")
            ap = team_profile(ev["away"]["id"], base, "away")
            if not hp or not ap:
                continue
            if cup and min(hp["matches"], ap["matches"]) < CUP_MIN_MATCHES:
                continue
            matches_out.append({
                "id": ev["id"], "league": lid, "kickoff": ev["date"],
                "home": {"name": ev["home"]["name"], "id": ev["home"]["id"]},
                "away": {"name": ev["away"]["name"], "id": ev["away"]["id"]},
                "stats": {"home": hp, "away": ap},
                "league_avg": lavg,
                "form": {"home": team_form(ev["home"]["id"], base, with_comp=cup), "away": team_form(ev["away"]["id"], base, with_comp=cup)},
                "h2h": h2h(ev["home"]["id"], ev["away"]["id"], pool, histories),
                "players": {"home": football_players(ev["home"]["id"], base),
                            "away": football_players(ev["away"]["id"], base)},
            })
    matches_out.sort(key=lambda m: m["kickoff"])
    return matches_out


# ================================================================== NBA (ESPN)
def nba_event_summary(ev):
    s = http_json(f"{ESPN}/basketball/nba/summary?event={ev['id']}")
    if "_error" in s:
        return None
    rec = dict(ev)
    players = {"home": [], "away": []}
    side_by_team = {ev["home"]["id"]: "home", ev["away"]["id"]: "away"}
    for t in (s.get("boxscore") or {}).get("players", []):
        side = side_by_team.get((t.get("team") or {}).get("id"))
        if not side:
            continue
        st = (t.get("statistics") or [{}])[0]
        keys = st.get("keys") or []
        for a in st.get("athletes") or []:
            if a.get("didNotPlay") or not a.get("stats"):
                continue
            v = dict(zip(keys, a["stats"]))
            mins = fnum(str(v.get("minutes", "0")).split(":")[0])
            if mins <= 0:
                continue
            tp = str(v.get("threePointFieldGoalsMade-threePointFieldGoalsAttempted", "0-0")).split("-")[0]
            players[side].append({"id": (a.get("athlete") or {}).get("id"), "name": (a.get("athlete") or {}).get("displayName"),
                                  "min": int(mins), "pts": int(fnum(v.get("points"))), "reb": int(fnum(v.get("rebounds"))),
                                  "ast": int(fnum(v.get("assists"))), "fg3m": int(fnum(tp))})
    rec["players"] = players
    return rec


def nba_event_basic(e):
    b = event_basic(e)
    b["stype"] = (e.get("season") or {}).get("slug") or str((e.get("season") or {}).get("type", ""))
    comp = (e.get("competitions") or [{}])[0]
    for c in comp.get("competitors", []):
        side = c.get("homeAway")
        if side in ("home", "away"):
            b[side]["abbr"] = (c.get("team") or {}).get("abbreviation")
    return b


def nba_sync():
    sy = season_start_year("nba")
    base = STORE / "nba"
    hist_path = base / "history.json"
    hist = read_json(hist_path, None)
    if hist is None:
        hist = {}
        for mon in months_between((sy - 1, 10), (sy, 6)):
            d = http_json(f"{ESPN}/basketball/nba/scoreboard?dates={mon}&limit=400")
            for e in d.get("events") or []:
                b = nba_event_basic(e)
                if b["completed"]:
                    hist[b["id"]] = {k: b[k] for k in ("id", "date", "home", "away", "hs", "as")}
        write_json(hist_path, hist)
        log(f"[nba] histórico: {len(hist)} partidos")
    stored = {}
    for mon in months_between((sy, 10), (NOW.year, NOW.month)):
        stored.update(read_json(base / f"{mon}.json", {}))
    nxt = NOW + timedelta(hours=NBA_HOURS_AHEAD)
    months = months_between((sy, 10), (nxt.year, nxt.month))
    fetch = months  # pocos meses: se revisan todos (sirve también para marcar la pretemporada)
    upcoming, new = [], 0
    for mon in fetch:
        d = http_json(f"{ESPN}/basketball/nba/scoreboard?dates={mon}&limit=400")
        if "_error" in d:
            log(f"[nba] error calendario {mon}: {d['_error']}")
            continue
        ms = read_json(base / f"{mon}.json", {})
        changed = False
        for e in d.get("events") or []:
            b = nba_event_basic(e)
            if b["id"] in ms and ms[b["id"]].get("stype") != b["stype"]:
                ms[b["id"]]["stype"] = b["stype"]
                stored[b["id"]] = ms[b["id"]]
                changed = True
            if b["completed"] and b["id"] not in ms:
                rec = nba_event_summary(b)
                if rec:
                    ms[b["id"]] = rec
                    stored[b["id"]] = rec
                    changed = True
                    new += 1
            elif b["state"] == "pre":
                dt = datetime.fromisoformat(b["date"].replace("Z", "+00:00"))
                if NOW - timedelta(hours=1) <= dt <= nxt:
                    upcoming.append(b)
        if changed:
            write_json(base / f"{mon}.json", ms)
    log(f"[nba] temporada: {len(stored)} partidos (+{new}), {len(upcoming)} próximos")
    return {"matches": stored, "history": hist, "upcoming": upcoming}


def build_nba(sync):
    # fuera la pretemporada: no cuenta para medias, balance ni forma
    games_all = {k: v for k, v in sync["matches"].items() if "pre" not in str(v.get("stype", "")).lower()}
    out = []

    def team_games(tid):
        return sorted([m for m in games_all.values() if tid in (m["home"]["id"], m["away"]["id"])], key=lambda m: m["date"])

    def pts(m, tid):
        home = m["home"]["id"] == tid
        return (m["hs"], m["as"]) if home else (m["as"], m["hs"])

    def stats(tid, venue):
        g = team_games(tid)
        if not g:
            return None
        allp = [pts(m, tid) for m in g]
        last = allp[-10:]
        ven = [pts(m, tid) for m in g if (m["home"]["id"] == tid) == (venue == "home")]
        f = lambda arr, i: avg([x[i] for x in arr])  # noqa: E731
        ven_ok = len(ven) >= 3
        pf = 0.4 * f(allp, 0) + 0.4 * f(last, 0) + 0.2 * (f(ven, 0) if ven_ok else f(allp, 0))
        pa = 0.4 * f(allp, 1) + 0.4 * f(last, 1) + 0.2 * (f(ven, 1) if ven_ok else f(allp, 1))
        w = sum(1 for a, b in allp if a > b)
        return {"pts_for": r2(pf), "pts_against": r2(pa), "games": len(allp)}, f"{w}-{len(allp) - w}"

    def form(tid):
        res = []
        for m in team_games(tid)[-5:][::-1]:
            a, b = pts(m, tid)
            home = m["home"]["id"] == tid
            res.append({"date": m["date"][:10], "opp": (m["away"] if home else m["home"]).get("abbr") or (m["away"] if home else m["home"])["name"],
                        "venue": "C" if home else "F", "pf": a, "pa": b, "res": "V" if a > b else "D"})
        return res

    def players(tid):
        g = team_games(tid)[-10:]
        last3 = {m["id"] for m in g[-3:]}
        agg = {}
        for m in g:
            side = "home" if m["home"]["id"] == tid else "away"
            for p in m.get("players", {}).get(side, []):
                a = agg.setdefault(p["id"], {"name": p["name"], "games": [], "recent": False})
                a["games"].append(p)
                if m["id"] in last3:
                    a["recent"] = True
        res = []
        for a in agg.values():
            gs = a["games"]
            if len(gs) < 3 or not a["recent"]:
                continue
            mn = avg([x["min"] for x in gs])
            if mn < 14:
                continue
            res.append({"name": a["name"], "games": len(gs),
                        "avg": {k: r2(avg([x[k] for x in gs])) for k in ("pts", "reb", "ast", "fg3m", "min")},
                        "last5": [{k: x[k] for k in ("pts", "reb", "ast", "fg3m", "min")} for x in gs[-5:][::-1]]})
        res.sort(key=lambda p: p["avg"]["min"], reverse=True)
        return res[:8]

    for ev in sync["upcoming"]:
        hs, as_ = stats(ev["home"]["id"], "home"), stats(ev["away"]["id"], "away")
        if not hs or not as_:
            continue
        out.append({
            "id": ev["id"], "tipoff": ev["date"],
            "home": {"name": ev["home"]["name"], "abbr": ev["home"].get("abbr"), "record": hs[1], "id": ev["home"]["id"]},
            "away": {"name": ev["away"]["name"], "abbr": ev["away"].get("abbr"), "record": as_[1], "id": ev["away"]["id"]},
            "stats": {"home": hs[0], "away": as_[0]},
            "form": {"home": form(ev["home"]["id"]), "away": form(ev["away"]["id"])},
            "h2h": [{"date": x["date"], "home": x["home"], "away": x["away"], "hp": x["hg"], "ap": x["ag"]}
                    for x in h2h(ev["home"]["id"], ev["away"]["id"], games_all, sync["history"], n=5)],
            "players": {"home": players(ev["home"]["id"]), "away": players(ev["away"]["id"])},
        })
    out.sort(key=lambda g: g["tipoff"])
    return out


# ============================================================ CUOTAS (OddsPapi)
OP_BASE = "https://api.oddspapi.io/v4"
OP_KEY = os.environ.get("ODDSPAPI_KEY", "").strip()
BOOKS = {"bet365": ["bet365.es", "bet365"], "winamax": ["winamax.es"]}
FB_MARKETS = {
    "Full Time Result": "1x2", "Double Chance Full Time": "dc", "Over Under Full Time": "goals",
    "Both Teams To Score": "btts", "Corners - Over Under Full Time": "corners",
    "Bookings - Over Under Full Time": "cards", "Shots - Over Under Full Time": "shots",
    "Player Shots On Goal (incl. overtime)": "player_sot", "Player Shots (incl. overtime)": "player_shots",
    "Anytime Goal Scorer": "player_goal", "Player To Be Carded (incl. overtime)": "player_card",
    "Player Fouls Committed (incl. overtime)": "player_fouls",
}
NBA_MARKETS = {
    "Winner (incl. overtime)": "ml", "Over Under (incl. overtime)": "total",
    "Over Under Player Points (incl. overtime)": "player_pts", "Over Under Player Rebounds (incl. overtime)": "player_reb",
    "Over Under Player Assists (incl. overtime)": "player_ast", "Over Under Player 3 Point FG (incl. overtime)": "player_3pm",
}
PLUS_MAX = {"player_sot": 2, "player_shots": 2, "player_fouls": 2}
TEAM_STOP = {"fc", "cf", "ac", "as", "sc", "afc", "cd", "ud", "rc", "rcd", "sd", "ca", "vfb", "vfl", "fsv", "tsg", "ssc",
             "club", "de", "calcio", "1", "04", "05", "07", "hotspur", "albion", "and", "hove", "athletic", "saint", "st"}


TEAM_ALIAS = {"internazionale": "inter", "inter milan": "inter", "psg": "paris saint germain", "man utd": "manchester united",
              "man united": "manchester united", "man city": "manchester city", "spurs": "tottenham", "wolves": "wolverhampton wanderers",
              "nottm forest": "nottingham forest", "bayern munchen": "bayern munich", "koln": "cologne", "fc koln": "cologne",
              "monchengladbach": "borussia monchengladbach", "gladbach": "borussia monchengladbach", "atleti": "atletico madrid",
              "betis": "real betis", "celta": "celta vigo", "leverkusen": "bayer leverkusen", "frankfurt": "eintracht frankfurt",
              "leipzig": "rb leipzig", "la clippers": "los angeles clippers", "la lakers": "los angeles lakers"}
LINE_RANGE = {"goals": (0.5, 5.5), "corners": (5.5, 14.5), "cards": (1.5, 8.5), "shots": (14.5, 34.5)}


def team_key(name):
    n = norm(name)
    n = TEAM_ALIAS.get(n, n)
    toks = [t for t in n.split() if t not in TEAM_STOP]
    k = " ".join(toks) or n
    return TEAM_ALIAS.get(k, k)


def name_sim(a, b):
    a, b = team_key(a), team_key(b)
    if not a or not b:
        return 0
    if a == b or a in b or b in a:
        return 1.0
    return difflib.SequenceMatcher(None, a, b).ratio()


def player_key(name):
    n = str(name)
    if "," in n:
        last, first = [x.strip() for x in n.split(",", 1)]
        n = f"{first} {last}"
    return norm(n)


def match_player(raw, candidates):
    """Empareja 'Sierra, Miguel Angel' con 'Miguel Ángel Sierra' (o nombres de una palabra)."""
    k = player_key(raw)
    toks = k.split()
    best = None
    for c in candidates:
        ck = norm(c)
        ct = ck.split()
        if ck == k:
            return c
        if toks and ct and toks[-1] == ct[-1] and toks[0][:1] == ct[0][:1]:
            best = best or c
        elif len(toks) == 1 and toks[0] in ct:
            best = best or c
        elif len(ct) == 1 and ct[0] in toks:
            best = best or c
    return best


OP_CALLS = {"n": 0}


def op_get(path, **params):
    if path != "account":
        OP_CALLS["n"] += 1
    params["apiKey"] = OP_KEY
    time.sleep(2.2)  # límite de la API
    url = f"{OP_BASE}/{path}?{urllib.parse.urlencode(params)}"
    try:
        req = urllib.request.Request(url, headers={"User-Agent": "match-stats/1.0"})
        with urllib.request.urlopen(req, timeout=60) as r:
            return json.loads(r.read().decode("utf-8"))
    except urllib.error.HTTPError as e:
        return {"_error": e.code, "_body": e.read().decode("utf-8", "replace")[:200].replace(OP_KEY, "***")}
    except Exception as e:  # noqa: BLE001
        return {"_error": repr(e).replace(OP_KEY, "***")}


def op_quota():
    d = op_get("account")
    sub = ((d.get("subscriptions") or [{}])[0]) if isinstance(d, dict) else {}
    lim, cnt = sub.get("request_limit"), sub.get("request_count")
    return (lim - cnt) if isinstance(lim, int) and isinstance(cnt, int) else None


def participants(sport_id, needed_ids, state):
    path = STORE / "oddspapi" / f"participants_{sport_id}.json"
    data = read_json(path, {})
    missing = [i for i in needed_ids if str(i) not in data]
    if missing and not state.get(f"participants_{sport_id}_fetched_run"):
        d = op_get("participants", sportId=sport_id)
        state[f"participants_{sport_id}_fetched_run"] = True
        if isinstance(d, dict) and "_error" not in d:
            data = d
            write_json(path, data)
            log(f"[cuotas] participantes deporte {sport_id}: {len(data)}")
    return data


def extract_selections(fx, slug, catalog, mapping, swap, sport):
    out = []
    mk = (((fx.get("bookmakerOdds") or {}).get(slug) or {}).get("markets")) or {}
    for mid, m in mk.items():
        meta = catalog.get(str(mid))
        if not meta or meta["n"] not in mapping or not m.get("marketActive", True):
            continue
        market = mapping[meta["n"]]
        line = meta.get("h")
        for oid, o in (m.get("outcomes") or {}).items():
            oname = meta["o"].get(str(oid))
            if oname is None:
                continue
            for pid, p in (o.get("players") or {}).items():
                price = p.get("price")
                if not price or not p.get("active", True) or price < 1.01:
                    continue
                player = p.get("playerName") if pid != "0" else None
                sel, ln = None, line
                if market in ("1x2", "dc", "btts", "ml"):
                    ln = None
                if market == "1x2":
                    sel = {"1": "2", "2": "1"}.get(oname, oname) if swap else oname
                elif market == "dc":
                    sel = {"1X": "1X", "12": "12", "2X": "X2", "X2": "X2"}.get(oname)
                    if swap and sel:
                        sel = {"1X": "X2", "X2": "1X"}.get(sel, sel)
                elif market == "btts":
                    sel = "yes" if oname == "Yes" else "no"
                elif market in ("goals", "corners", "cards", "shots", "total", "player_pts", "player_reb", "player_ast", "player_3pm"):
                    if ln is None or abs(ln % 1 - 0.5) > 1e-6:
                        continue
                    lo, hi = LINE_RANGE.get(market, (0, 999))
                    if not lo <= ln <= hi:
                        continue
                    sel = "over" if oname == "Over" else "under"
                elif market == "ml":
                    sel = {"1": "home", "2": "away"}.get(oname)
                    if swap and sel:
                        sel = "away" if sel == "home" else "home"
                elif market in PLUS_MAX:
                    mt = re.match(r"(\d+)\+", oname)
                    if not mt or int(mt.group(1)) > PLUS_MAX[market]:
                        continue
                    sel, ln = "over", int(mt.group(1)) - 0.5
                elif market in ("player_goal", "player_card"):
                    if oname != "Yes":
                        continue
                    sel, ln = "yes", None
                if sel is None:
                    continue
                out.append({"market": market, "sel": sel, "line": ln, "player": player, "price": round(float(price), 2),
                            "main": bool(p.get("mainLine"))})
    return out


ODDS_GROUPS = {  # grupo -> (deporte OddsPapi, horas mínimas entre descargas)
    "football": (10, 10),
    "nba": (11, 20),
    "cups": (10, 20),
}


def resolve_cup_tournaments(state):
    """IDs de OddsPapi de las copas (una sola consulta, se guarda en store/)."""
    path = STORE / "oddspapi" / "tournaments_cups.json"
    data = read_json(path, None)
    if data is not None:
        return data
    d = op_get("tournaments", sportId=10)
    if not isinstance(d, list):
        log(f"[cuotas] no se pudieron leer los torneos: {d}")
        return {}
    data = {}
    for lid, _n, _c, opname in CUPS:
        cands = [t for t in d if norm(t.get("tournamentName", "")) == norm(opname)]
        if cands:
            best = max(cands, key=lambda t: (t.get("futureFixtures") or 0) + (t.get("upcomingFixtures") or 0))
            data[lid] = best["tournamentId"]
    write_json(path, data, pretty=True)
    log(f"[cuotas] torneos de copa: {data}")
    return data


def budget_ok(state, need, quota):
    """Reparte las peticiones gratuitas del mes entre los días que quedan."""
    today = NOW.date().isoformat()
    calls = state.get("op_calls") or {}
    if calls.get("date") != today:
        calls = {"date": today, "n": 0}
    state["op_calls"] = calls
    if quota is None:
        return True
    nxt_month = (NOW.replace(day=28) + timedelta(days=4)).replace(day=1)
    days_left = (nxt_month.date() - NOW.date()).days
    allowed = (quota + calls["n"] - 10) / max(days_left, 1)  # cupo de hoy (10 de reserva)
    return calls["n"] + need <= allowed + 0.5


def fetch_odds(group, events, state, force):
    """Descarga cuotas de las dos casas y las asocia a los partidos de ESPN."""
    cache_path = STORE / "odds" / f"{group}.json"
    cache = read_json(cache_path, {})
    valid = {e["id"] for e in events}
    cache = {k: v for k, v in cache.items() if k in valid}
    if not OP_KEY:
        log("[cuotas] sin ODDSPAPI_KEY: se omiten")
        return cache
    sport_id, min_gap = ODDS_GROUPS[group]
    before = OP_CALLS["n"]
    last = state.get(f"odds_last_{group}")
    if not force and last and NOW - datetime.fromisoformat(last) < timedelta(hours=min_gap):
        log(f"[cuotas] {group}: última descarga {last}, se reutiliza")
        return cache
    if not events:
        log(f"[cuotas] {group}: sin partidos próximos")
        return cache
    quota = op_quota()
    ok = budget_ok(state, 2, quota)  # también deja preparado el contador del día
    if not force and not ok:
        log(f"[cuotas] {group}: se aplaza para no agotar el cupo (quedan {quota})")
        return cache
    if group == "football":
        tour_league = {t: lid for lid, _, _, t in LEAGUES}
    elif group == "cups":
        cup_ids = resolve_cup_tournaments(state)
        wanted = {e["league"] for e in events}
        tour_league = {t: lid for lid, t in cup_ids.items() if lid in wanted}
    else:
        tour_league = {NBA_TOURNAMENT: None}
    if not tour_league:
        log(f"[cuotas] {group}: torneos no encontrados en OddsPapi")
        return cache
    tournaments = ",".join(str(t) for t in list(tour_league)[:5])
    catalog = read_json(STORE / "oddspapi" / "markets.json", {})
    mapping = NBA_MARKETS if group == "nba" else FB_MARKETS
    sport = "nba" if group == "nba" else "football"
    per_event = defaultdict(dict)  # espn_id -> casa -> selecciones
    for book, slugs in BOOKS.items():
        key = f"slug_{book}_{sport}"
        slug_order = ([state[key]] if state.get(key) else []) + slugs
        fixtures, used = [], None
        for slug in dict.fromkeys(slug_order):
            d = op_get("odds-by-tournaments", tournamentIds=tournaments, bookmaker=slug)
            fx = d if isinstance(d, list) else (d.get("data") if isinstance(d, dict) and isinstance(d.get("data"), list) else [])
            if isinstance(d, dict) and "_error" in d:
                log(f"[cuotas] {group}/{slug}: error {d.get('_error')} {d.get('_body', '')}")
            if fx:
                fixtures, used = fx, slug
                break
            log(f"[cuotas] {group}/{slug}: sin partidos")
        if not used:
            continue
        state[key] = used
        ids = {f.get(k) for f in fixtures for k in ("participant1Id", "participant2Id")}
        parts = participants(sport_id, [i for i in ids if i is not None], state)
        matched = 0
        for f in fixtures:
            n1, n2 = parts.get(str(f.get("participant1Id"))), parts.get(str(f.get("participant2Id")))
            if not n1 or not n2 or not f.get("startTime"):
                continue
            st = datetime.fromisoformat(f["startTime"].replace("Z", "+00:00"))
            best, best_s, best_swap = None, 0, False
            for ev in events:
                if group != "nba" and tour_league.get(f.get("tournamentId")) != ev.get("league"):
                    continue
                et = datetime.fromisoformat(ev["date"].replace("Z", "+00:00"))
                if abs((et - st).total_seconds()) > 3 * 3600:
                    continue
                s_norm = min(name_sim(n1, ev["home"]["name"]), name_sim(n2, ev["away"]["name"]))
                s_swap = min(name_sim(n1, ev["away"]["name"]), name_sim(n2, ev["home"]["name"]))
                s_, sw = (s_norm, False) if s_norm >= s_swap else (s_swap, True)
                if s_ > best_s:
                    best, best_s, best_swap = ev, s_, sw
            if best is None or best_s < 0.5:
                continue
            sels = extract_selections(f, used, catalog, mapping, best_swap, sport)
            if sels:
                per_event[best["id"]][book] = sels
                matched += 1
        log(f"[cuotas] {group}/{used}: {len(fixtures)} partidos, {matched} emparejados")
    state["op_calls"]["n"] = state["op_calls"].get("n", 0) + OP_CALLS["n"] - before
    if per_event:
        stamp = NOW.isoformat(timespec="seconds").replace("+00:00", "Z")
        for eid, books in per_event.items():
            cache[eid] = {"updated": stamp, "books": books}
        state[f"odds_last_{group}"] = NOW.isoformat(timespec="seconds")
    write_json(cache_path, cache)
    return cache


def attach_odds(app_events, cache, sport):
    for ev in app_events:
        c = cache.get(ev["id"])
        if not c:
            continue
        names = [p["name"] for side in ("home", "away") for p in ev["players"][side]]
        merged = {}
        for book, sels in c["books"].items():
            for s in sels:
                player = None
                if s.get("player"):
                    player = match_player(s["player"], names)
                    if not player:
                        continue
                key = (s["market"], s["sel"], s.get("line"), player)
                row = merged.setdefault(key, {"market": s["market"], "sel": s["sel"], "bet365": None, "winamax": None,
                                              "main": False})
                if s.get("line") is not None:
                    row["line"] = s["line"]
                if player:
                    row["player"] = player
                row[book] = s["price"]
                row["main"] = row["main"] or s.get("main", False)
        rows = list(merged.values())
        # NBA: la línea principal es la que tiene "más" y "menos" con cuotas parecidas; el resto son escaleras
        if sport == "nba":
            def main_line(cands):
                both = defaultdict(dict)
                for r in cands:
                    both[r["line"]][r["sel"]] = r.get("bet365") or r.get("winamax")
                pairs = [(abs((v["over"] or 0) - (v["under"] or 0)), ln) for ln, v in both.items() if "over" in v and "under" in v]
                return min(pairs)[1] if pairs else None
            keep = []
            groups = defaultdict(list)
            for r in rows:
                groups[(r["market"], r.get("player"))].append(r)
            for (mk, _pl), rs in groups.items():
                if mk in ("total",) or mk.startswith("player_"):
                    ml = main_line(rs)
                    if ml is None:
                        continue
                    width = 4 if mk == "total" else 0
                    keep += [r for r in rs if abs(r["line"] - ml) <= width + 1e-6]
                else:
                    keep += rs
            rows = keep
        for r in rows:
            r.pop("main", None)
        ev["odds"] = {"updated": c["updated"], "selections": rows}


# ======================================================================= MAIN
def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--odds", default="auto", choices=["auto", "force", "skip"])
    args = ap.parse_args()
    state = read_json(STORE / "state.json", {})
    for k in list(state):
        if k.endswith("_fetched_run"):
            state.pop(k)
    stamp = NOW.isoformat(timespec="seconds").replace("+00:00", "Z")

    fsync = football_sync()
    football = build_football(fsync)
    cup_ids = {lid for lid, *_ in CUPS}
    evs = [{"id": m["id"], "date": m["kickoff"], "league": m["league"], "home": m["home"], "away": m["away"]} for m in football]
    league_evs = [e for e in evs if e["league"] not in cup_ids]
    cup_evs = [e for e in evs if e["league"] in cup_ids]
    nsync = nba_sync()
    nba = build_nba(nsync)
    nevs = [{"id": g["id"], "date": g["tipoff"], "home": g["home"], "away": g["away"]} for g in nba]
    caches = {}
    for group, ev_list in (("football", league_evs), ("nba", nevs), ("cups", cup_evs)):
        if args.odds == "skip":
            caches[group] = read_json(STORE / "odds" / f"{group}.json", {})
        else:
            caches[group] = fetch_odds(group, ev_list, state, args.odds == "force")
    attach_odds(football, {**caches["football"], **caches["cups"]}, "football")
    attach_odds(nba, caches["nba"], "nba")

    leagues = [{"id": lid, "name": name, "type": "league"} for lid, name, *_ in LEAGUES] + \
              [{"id": lid, "name": name, "type": "cup"} for lid, name, *_ in CUPS]
    fchanged = write_json(OUT / "football.json", {"demo": False, "leagues": leagues, "matches": football})
    nchanged = write_json(OUT / "nba.json", {"demo": False, "games": nba})
    # marca de tiempo aparte para no reescribir los datos si nada cambia
    meta = read_json(OUT / "meta.json", {})
    meta["checked_at"] = stamp
    if fchanged or nchanged or "updated_at" not in meta:
        meta["updated_at"] = stamp
    meta["odds"] = {s: state.get(f"odds_last_{s}") for s in ODDS_GROUPS}
    write_json(OUT / "meta.json", meta, pretty=True)
    write_json(STORE / "state.json", state, pretty=True)
    write_json(STORE / "last_run.json", {"run_at": stamp, "football_matches": len(football), "nba_games": len(nba),
                                         "with_odds": {"football": sum(1 for m in football if m.get("odds")),
                                                       "nba": sum(1 for g in nba if g.get("odds"))},
                                         "log": LOG[-60:]}, pretty=True)
    log(f"Listo: {len(football)} partidos de fútbol, {len(nba)} de NBA")


if __name__ == "__main__":
    main()
