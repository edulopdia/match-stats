"""Prueba de conexión con las fuentes de datos (se ejecuta en GitHub Actions).

Comprueba que las claves funcionan, qué temporada da el plan gratis de
API-Football, qué ofrece OddsPapi (Bet365 / Winamax) y que ESPN responde.
Guarda un informe en diagnostics/ SIN las claves. Gasta ~6 peticiones de
API-Football (de 100/día) y ~7 de OddsPapi (de 250/mes).
"""
import json
import os
import re
import time
import urllib.error
import urllib.parse
import urllib.request
from datetime import date, timedelta
from pathlib import Path

OUT = Path(__file__).resolve().parent.parent / "diagnostics"
OUT.mkdir(exist_ok=True)
AF_KEY = os.environ.get("API_FOOTBALL_KEY", "").strip()
OP_KEY = os.environ.get("ODDSPAPI_KEY", "").strip()
report = {"run_at": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime())}
samples = {}


def scrub(text):
    s = str(text)
    for k in (AF_KEY, OP_KEY):
        if k:
            s = s.replace(k, "***")
    return re.sub(r"apiKey=[^&\s\"']+", "apiKey=***", s)


def get(url, headers=None, timeout=30):
    req = urllib.request.Request(url, headers={"User-Agent": "match-stats/1.0", **(headers or {})})
    try:
        with urllib.request.urlopen(req, timeout=timeout) as r:
            return r.status, json.loads(r.read().decode("utf-8")), dict(r.headers)
    except urllib.error.HTTPError as e:
        body = e.read().decode("utf-8", "replace")[:500]
        return e.code, {"_error": scrub(body)}, dict(e.headers or {})
    except Exception as e:  # noqa: BLE001
        return None, {"_error": scrub(repr(e))}, {}


# ------------------------------------------------------------ API-FOOTBALL
def api_football():
    r = {"key_present": bool(AF_KEY)}
    if not AF_KEY:
        return r
    base = "https://v3.football.api-sports.io"
    h = {"x-apisports-key": AF_KEY}
    st, body, _ = get(f"{base}/status", h)
    resp = body.get("response") or {}
    r["status"] = {"http": st, "errors": body.get("errors"),
                   "plan": (resp.get("subscription") or {}).get("plan") if isinstance(resp, dict) else None,
                   "requests": resp.get("requests") if isinstance(resp, dict) else None}
    st, body, _ = get(f"{base}/leagues?id=140", h)
    seasons = []
    for item in body.get("response") or []:
        for s in item.get("seasons", []):
            seasons.append({"year": s.get("year"), "current": s.get("current"), "start": s.get("start"), "end": s.get("end"),
                            "coverage": s.get("coverage")})
    r["laliga_seasons_last3"] = seasons[-3:]
    r["leagues_errors"] = body.get("errors")
    current = next((s["year"] for s in seasons if s.get("current")), None)
    r["current_season"] = current
    if current is None:
        return r
    today = date.today()
    q = urllib.parse.urlencode({"league": 140, "season": current, "from": (today - timedelta(days=10)).isoformat(),
                                "to": (today + timedelta(days=10)).isoformat()})
    st, body, _ = get(f"{base}/fixtures?{q}", h)
    fx = body.get("response") or []
    r["fixtures_window"] = {"http": st, "errors": body.get("errors"), "count": len(fx),
                            "examples": [f"{f['fixture']['date'][:16]} {f['teams']['home']['name']} - {f['teams']['away']['name']} ({f['fixture']['status']['short']})" for f in fx[:4]]}
    finished = [f["fixture"]["id"] for f in fx if f["fixture"]["status"]["short"] in ("FT", "AET", "PEN")][:2]
    if finished:
        ids = "-".join(map(str, finished))
        st, body, _ = get(f"{base}/fixtures?ids={ids}", h)
        det = body.get("response") or []
        r["fixtures_by_ids"] = {"http": st, "errors": body.get("errors"), "count": len(det)}
        if det:
            d = det[0]
            r["fixtures_by_ids"]["team_stat_types"] = [s["type"] for s in (d.get("statistics") or [{}])[0].get("statistics", [])]
            pl = (d.get("players") or [{}])[0].get("players", [])
            r["fixtures_by_ids"]["players_per_team"] = len(pl)
            if pl:
                r["fixtures_by_ids"]["player_stat_keys"] = list((pl[0].get("statistics") or [{}])[0].keys())
            samples["api_football_fixture"] = d
    # cuota restante
    st, body, _ = get(f"{base}/status", h)
    resp = body.get("response") or {}
    r["requests_after"] = resp.get("requests") if isinstance(resp, dict) else None
    return r


# ---------------------------------------------------------------- ODDSPAPI
def oddspapi():
    r = {"key_present": bool(OP_KEY)}
    if not OP_KEY:
        return r
    base = "https://api.oddspapi.io/v4"

    def op(path, **params):
        params["apiKey"] = OP_KEY
        time.sleep(1.2)  # límite: 1 llamada por segundo
        return get(f"{base}/{path}?{urllib.parse.urlencode(params)}")

    def account_summary(body):
        # Solo plan y cuota: nunca email ni datos personales
        subs = body.get("subscriptions") if isinstance(body, dict) else None
        sub = subs[0] if subs else {}
        return {"plan": sub.get("plan"), "request_limit": sub.get("request_limit"),
                "request_count": sub.get("request_count")}

    st, body, _ = op("account")
    r["account"] = {"http": st, **account_summary(body)}
    st, body, _ = op("sports")
    r["sports"] = {"http": st, "list": [s for s in body if isinstance(s, dict) and re.search(r"soccer|football|basket", json.dumps(s), re.I)] if isinstance(body, list) else body}
    st, body, _ = op("bookmakers")
    if isinstance(body, list):
        r["bookmakers"] = [b for b in body if re.search(r"bet365|winamax", json.dumps(b), re.I)]
        r["bookmakers_total"] = len(body)
    else:
        r["bookmakers"] = {"http": st, "body": body}
    st, body, _ = op("tournaments", sportId=10)
    wanted = r"laliga|la liga|premier league|serie a|bundesliga|ligue 1"
    if isinstance(body, list):
        r["soccer_tournaments"] = [t for t in body if re.search(wanted, t.get("tournamentName", ""), re.I)
                                   and t.get("categoryName") in ("Spain", "England", "Italy", "Germany", "France")]
    else:
        r["soccer_tournaments"] = {"http": st, "body": body}
    basket_id = next((s.get("sportId") for s in (r["sports"]["list"] if isinstance(r["sports"].get("list"), list) else [])
                      if re.search(r"basket", s.get("sportName", "") + s.get("slug", ""), re.I)), None)
    r["basketball_sport_id"] = basket_id
    if basket_id:
        st, body, _ = op("tournaments", sportId=basket_id)
        r["basket_tournaments"] = [t for t in body if re.search(r"\bnba\b", t.get("tournamentName", ""), re.I)] if isinstance(body, list) else body
    st, body, _ = op("markets")
    if isinstance(body, list):
        keep = [m for m in body if m.get("sportId") in (10, basket_id)]
        (OUT / "oddspapi_markets.json").write_text(json.dumps(keep, ensure_ascii=False), encoding="utf-8")
        r["markets_saved"] = len(keep)
    else:
        r["markets"] = {"http": st, "body": body}
    # cuotas de LaLiga para las dos casas
    laliga = next((t["tournamentId"] for t in r["soccer_tournaments"] if isinstance(t, dict) and t.get("categoryName") == "Spain"), None) if isinstance(r["soccer_tournaments"], list) else None
    slugs = [b.get("slug") for b in r["bookmakers"] if isinstance(b, dict)] if isinstance(r["bookmakers"], list) else []
    r["odds_test"] = {}
    for bm in [s for s in slugs if s in ("bet365", "winamax.es")] or ["bet365", "winamax.es"]:
        if not laliga:
            break
        st, body, _ = op("odds-by-tournaments", tournamentIds=laliga, bookmaker=bm)
        fixtures = body if isinstance(body, list) else []
        info = {"http": st, "fixtures": len(fixtures)}
        if fixtures:
            f0 = fixtures[0]
            mk = ((f0.get("bookmakerOdds") or {}).get(bm) or {}).get("markets") or {}
            info["markets_in_first_fixture"] = len(mk)
            info["market_ids_first_fixture"] = list(mk.keys())[:200]
            samples[f"oddspapi_{bm}_fixture"] = f0
        else:
            info["body"] = body if not isinstance(body, list) else None
        r["odds_test"][bm] = info
    st, body, _ = op("account")
    r["account_after"] = account_summary(body)
    return r


# -------------------------------------------------------------------- ESPN
def espn():
    r = {}
    for name, path in [("laliga", "soccer/esp.1"), ("premier", "soccer/eng.1"), ("nba", "basketball/nba")]:
        st, body, _ = get(f"https://site.api.espn.com/apis/site/v2/sports/{path}/scoreboard")
        ev = body.get("events") or []
        r[name] = {"http": st, "events": len(ev), "examples": [e.get("name") for e in ev[:3]]}
        done = [e["id"] for e in ev if (e.get("status") or {}).get("type", {}).get("completed")]
        if done:
            st, s, _ = get(f"https://site.api.espn.com/apis/site/v2/sports/{path}/summary?event={done[0]}")
            r[name]["summary_keys"] = list(s.keys())
            box = s.get("boxscore") or {}
            r[name]["team_stat_names"] = [x.get("name") for x in ((box.get("teams") or [{}])[0].get("statistics") or [])]
            pl = box.get("players") or []
            if pl:
                stats = (pl[0].get("statistics") or [{}])[0]
                r[name]["player_stat_labels"] = stats.get("labels") or stats.get("names")
            samples[f"espn_{name}_summary_boxscore"] = box
    return r


for name, fn in [("api_football", api_football), ("oddspapi", oddspapi), ("espn", espn)]:
    try:
        report[name] = fn()
    except Exception as e:  # noqa: BLE001
        report[name] = {"crash": scrub(repr(e))}

(OUT / "report.json").write_text(scrub(json.dumps(report, ensure_ascii=False, indent=1)), encoding="utf-8")
(OUT / "samples.json").write_text(scrub(json.dumps(samples, ensure_ascii=False)), encoding="utf-8")
print(scrub(json.dumps(report, ensure_ascii=False, indent=1))[:6000])
