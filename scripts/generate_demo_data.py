"""Genera datos de EJEMPLO para probar la app sin gastar peticiones de API.

Crea docs/data/football.json y docs/data/nba.json con el mismo formato
que usarán los datos reales. Todos los números son inventados.

Uso:  python3 scripts/generate_demo_data.py
"""
import json
import math
import random
from datetime import datetime, timedelta, timezone
from pathlib import Path

random.seed(7)
OUT = Path(__file__).resolve().parent.parent / "docs" / "data"
OUT.mkdir(parents=True, exist_ok=True)
NOW = datetime.now(timezone.utc).replace(minute=0, second=0, microsecond=0)

# ----------------------------------------------------------------- FÚTBOL
LEAGUES = [
    {"id": "laliga", "name": "LaLiga", "country": "España"},
    {"id": "premier", "name": "Premier League", "country": "Inglaterra"},
    {"id": "seriea", "name": "Serie A", "country": "Italia"},
    {"id": "bundesliga", "name": "Bundesliga", "country": "Alemania"},
    {"id": "ligue1", "name": "Ligue 1", "country": "Francia"},
]

FIXTURES = {
    "laliga": [("Real Madrid", "Sevilla"), ("Barcelona", "Villarreal"), ("Atlético de Madrid", "Real Sociedad")],
    "premier": [("Arsenal", "Chelsea"), ("Liverpool", "Aston Villa"), ("Manchester City", "Tottenham")],
    "seriea": [("Inter", "Roma"), ("Napoli", "Juventus"), ("Milan", "Atalanta")],
    "bundesliga": [("Bayern Múnich", "Leverkusen"), ("Dortmund", "Leipzig")],
    "ligue1": [("PSG", "Marsella"), ("Mónaco", "Lille")],
}

# Fuerza aproximada (solo para que el ejemplo sea coherente)
STRENGTH = {
    "Real Madrid": 1.9, "Barcelona": 1.9, "Atlético de Madrid": 1.5, "Sevilla": 1.0,
    "Villarreal": 1.2, "Real Sociedad": 1.15, "Arsenal": 1.8, "Chelsea": 1.4,
    "Liverpool": 1.75, "Aston Villa": 1.25, "Manchester City": 1.8, "Tottenham": 1.3,
    "Inter": 1.7, "Roma": 1.2, "Napoli": 1.5, "Juventus": 1.4, "Milan": 1.4,
    "Atalanta": 1.4, "Bayern Múnich": 2.0, "Leverkusen": 1.5, "Dortmund": 1.45,
    "Leipzig": 1.35, "PSG": 1.95, "Marsella": 1.3, "Mónaco": 1.35, "Lille": 1.25,
}

KNOWN_PLAYERS = {
    "Real Madrid": [("Kylian Mbappé", "DEL"), ("Vinícius Jr.", "DEL"), ("Jude Bellingham", "MED"), ("Federico Valverde", "MED")],
    "Barcelona": [("Lamine Yamal", "DEL"), ("Robert Lewandowski", "DEL"), ("Raphinha", "DEL"), ("Pedri", "MED")],
    "Manchester City": [("Erling Haaland", "DEL"), ("Phil Foden", "MED"), ("Rodri", "MED")],
    "Bayern Múnich": [("Harry Kane", "DEL"), ("Jamal Musiala", "MED"), ("Michael Olise", "DEL")],
    "Liverpool": [("Mohamed Salah", "DEL"), ("Cody Gakpo", "DEL"), ("Alexis Mac Allister", "MED")],
}

POS_PROFILE = {  # media por 90': remates, a puerta, goles, faltas, recibidas, tarjetas
    "DEL": (2.6, 0.95, 0.38, 0.9, 1.6, 0.12),
    "MED": (1.6, 0.55, 0.15, 1.3, 1.4, 0.2),
    "DEF": (0.7, 0.2, 0.05, 1.2, 0.8, 0.22),
}


def rpois(lam):
    # Poisson sencillo (Knuth)
    l, k, p = math.exp(-lam), 0, 1.0
    while True:
        p *= random.random()
        if p <= l:
            return k
        k += 1


def r1(x):
    return round(x, 2)


def team_players(team, s):
    players = list(KNOWN_PLAYERS.get(team, []))
    generic = [("Delantero", "DEL"), ("Extremo", "DEL"), ("Mediapunta", "MED"),
               ("Pivote", "MED"), ("Central", "DEF"), ("Lateral", "DEF")]
    i = 0
    while len(players) < 6:
        name, pos = generic[i]
        players.append((f"{name} ({team.split()[0]})", pos))
        i += 1
    out = []
    for name, pos in players[:6]:
        base = POS_PROFILE[pos]
        f = (0.8 + 0.15 * s) * random.uniform(0.85, 1.15)
        avg = {
            "shots": base[0] * f, "shots_on": base[1] * f, "goals": base[2] * f,
            "fouls": base[3] * random.uniform(0.7, 1.3),
            "fouled": base[4] * random.uniform(0.7, 1.3),
            "cards": base[5] * random.uniform(0.6, 1.4),
        }
        minutes = random.choice([90, 88, 84, 78, 72, 65])
        last = []
        for _ in range(5):
            m = minutes / 90
            last.append({
                "min": minutes,
                "shots": rpois(avg["shots"] * m), "shots_on": rpois(avg["shots_on"] * m),
                "goals": rpois(avg["goals"] * m), "fouls": rpois(avg["fouls"] * m),
                "cards": 1 if random.random() < avg["cards"] * m else 0,
            })
        out.append({
            "name": name, "pos": pos, "games": random.randint(11, 15),
            "avg_minutes": minutes,
            "per90": {k: r1(v) for k, v in avg.items()},
            "last5": last,
        })
    return out


def team_block(team, opponents, home):
    s = STRENGTH[team]
    gf = 0.7 + 0.6 * s + (0.2 if home else -0.1)
    ga = 2.4 - 0.75 * s + (-0.15 if home else 0.15)
    form = []
    for i, opp in enumerate(opponents):
        venue = "C" if i % 2 == 0 else "F"
        g1, g2 = rpois(gf), rpois(max(ga, 0.3))
        form.append({
            "date": (NOW - timedelta(days=7 * (i + 1))).date().isoformat(),
            "opp": opp, "venue": venue, "gf": g1, "ga": g2,
            "res": "V" if g1 > g2 else ("E" if g1 == g2 else "D"),
        })
    stats = {
        "matches": random.randint(13, 15),
        "goals_for": r1(gf), "goals_against": r1(max(ga, 0.4)),
        "corners_for": r1(3.6 + 1.4 * s + random.uniform(-0.4, 0.4)),
        "corners_against": r1(6.8 - 1.2 * s + random.uniform(-0.4, 0.4)),
        "cards": r1(random.uniform(1.4, 2.6)),
        "cards_against": r1(random.uniform(1.6, 2.6)),
        "shots": r1(8 + 4 * s + random.uniform(-1, 1)),
        "shots_against": r1(17 - 4 * s + random.uniform(-1, 1)),
        "shots_on": r1(2.6 + 1.9 * s + random.uniform(-0.4, 0.4)),
        "shots_on_against": r1(6 - 1.6 * s + random.uniform(-0.4, 0.4)),
        "fouls": r1(random.uniform(9.5, 13.5)),
        "fouls_against": r1(random.uniform(9.5, 13.5)),
        "possession": round(38 + 9 * s),
    }
    return form, stats


all_teams = list(STRENGTH)
matches = []
day = 0
for league in LEAGUES:
    for idx, (home, away) in enumerate(FIXTURES[league["id"]]):
        kickoff = (NOW + timedelta(days=1 + (idx + day) % 4)).replace(hour=random.choice([14, 16, 19, 20]), minute=random.choice([0, 15, 30, 45]))
        opps_h = random.sample([t for t in all_teams if t not in (home, away)], 5)
        opps_a = random.sample([t for t in all_teams if t not in (home, away)], 5)
        form_h, st_h = team_block(home, opps_h, True)
        form_a, st_a = team_block(away, opps_a, False)
        h2h = []
        for y in range(5):
            swap = y % 2 == 1
            hh, aa = (away, home) if swap else (home, away)
            h2h.append({
                "date": (NOW - timedelta(days=180 * (y + 1))).date().isoformat(),
                "home": hh, "away": aa,
                "hg": rpois(0.8 + 0.6 * STRENGTH[hh]), "ag": rpois(0.6 + 0.5 * STRENGTH[aa]),
            })
        matches.append({
            "id": f"{league['id']}-{idx + 1}",
            "league": league["id"],
            "kickoff": kickoff.isoformat().replace("+00:00", "Z"),
            "home": {"name": home},
            "away": {"name": away},
            "stats": {"home": st_h, "away": st_a},
            "form": {"home": form_h, "away": form_a},
            "h2h": h2h,
            "players": {"home": team_players(home, STRENGTH[home]), "away": team_players(away, STRENGTH[away])},
        })
    day += 1

football = {
    "demo": True,
    "generated_at": NOW.isoformat().replace("+00:00", "Z"),
    "leagues": LEAGUES,
    "matches": sorted(matches, key=lambda m: m["kickoff"]),
}

# ---------------------------------------------------------------- NBA
NBA = [
    ("Boston Celtics", "BOS", 116, 108), ("New York Knicks", "NYK", 115, 110),
    ("Denver Nuggets", "DEN", 118, 112), ("Los Angeles Lakers", "LAL", 114, 113),
    ("Oklahoma City Thunder", "OKC", 119, 105), ("Golden State Warriors", "GSW", 113, 112),
    ("Milwaukee Bucks", "MIL", 113, 112), ("Dallas Mavericks", "DAL", 114, 113),
    ("Cleveland Cavaliers", "CLE", 117, 109), ("Miami Heat", "MIA", 110, 109),
    ("Minnesota Timberwolves", "MIN", 112, 107), ("Phoenix Suns", "PHX", 113, 115),
]
NBA_STARS = {
    "DEN": ["Nikola Jokić", "Jamal Murray"], "LAL": ["LeBron James", "Luka Dončić"],
    "OKC": ["Shai Gilgeous-Alexander", "Chet Holmgren"], "GSW": ["Stephen Curry", "Jimmy Butler"],
    "BOS": ["Jayson Tatum", "Jaylen Brown"], "NYK": ["Jalen Brunson", "Karl-Anthony Towns"],
    "MIL": ["Giannis Antetokounmpo"], "DAL": ["Kyrie Irving"], "CLE": ["Donovan Mitchell"],
    "MIN": ["Anthony Edwards"], "MIA": ["Bam Adebayo"], "PHX": ["Devin Booker"],
}


def nba_players(abbr):
    names = NBA_STARS.get(abbr, []) + [f"Base ({abbr})", f"Alero ({abbr})", f"Pívot ({abbr})"]
    out = []
    for i, n in enumerate(names[:5]):
        star = i < len(NBA_STARS.get(abbr, []))
        pts = random.uniform(22, 31) if star else random.uniform(8, 17)
        reb = random.uniform(4, 11) if (star or "Pívot" in n) else random.uniform(2.5, 6)
        ast = random.uniform(3, 8.5) if star else random.uniform(1, 4.5)
        tpm = random.uniform(1.5, 4) if star else random.uniform(0.4, 2.2)
        last = [{
            "pts": max(0, round(random.gauss(pts, 6))), "reb": max(0, round(random.gauss(reb, 2.5))),
            "ast": max(0, round(random.gauss(ast, 2))), "fg3m": max(0, round(random.gauss(tpm, 1.3))),
            "min": round(random.uniform(28, 38) if star else random.uniform(18, 30)),
        } for _ in range(5)]
        out.append({"name": n, "avg": {"pts": r1(pts), "reb": r1(reb), "ast": r1(ast), "fg3m": r1(tpm),
                                       "min": r1(sum(g["min"] for g in last) / 5)}, "last5": last})
    return out


games = []
teams = NBA[:]
random.shuffle(teams)
for i in range(0, len(teams), 2):
    (hn, ha, hpf, hpa), (an, aa, apf, apa) = teams[i], teams[i + 1]
    tip = (NOW + timedelta(days=1 + (i // 2) % 2)).replace(hour=1, minute=random.choice([0, 30]))
    def nform(pf, pa):
        res = []
        for k in range(5):
            a, b = round(random.gauss(pf, 9)), round(random.gauss(pa, 9))
            res.append({"date": (NOW - timedelta(days=2 * (k + 1))).date().isoformat(),
                        "opp": random.choice([t[1] for t in NBA]), "venue": random.choice("CF"),
                        "pf": a, "pa": b, "res": "V" if a > b else "D"})
        return res
    h2h = [{"date": (NOW - timedelta(days=90 * (k + 1))).date().isoformat(),
            "home": ha if k % 2 == 0 else aa, "away": aa if k % 2 == 0 else ha,
            "hp": round(random.gauss(114, 9)), "ap": round(random.gauss(111, 9))} for k in range(4)]
    wins_h, wins_a = random.randint(8, 18), random.randint(6, 16)
    games.append({
        "id": f"nba-{i // 2 + 1}",
        "tipoff": tip.isoformat().replace("+00:00", "Z"),
        "home": {"name": hn, "abbr": ha, "record": f"{wins_h}-{22 - wins_h}"},
        "away": {"name": an, "abbr": aa, "record": f"{wins_a}-{22 - wins_a}"},
        "stats": {"home": {"pts_for": hpf + 1.5, "pts_against": hpa - 1}, "away": {"pts_for": apf - 1, "pts_against": apa + 1.5}},
        "form": {"home": nform(hpf, hpa), "away": nform(apf, apa)},
        "h2h": h2h,
        "players": {"home": nba_players(ha), "away": nba_players(aa)},
    })

games.sort(key=lambda g: g["tipoff"])
nba = {"demo": True, "generated_at": football["generated_at"], "games": games}


# ------------------------------------------------------- CUOTAS DE EJEMPLO
# Se inventan a partir de una probabilidad "justa" + margen de la casa + ruido,
# solo para poder ver la pestaña de cuotas funcionando.
def pois_cdf(k, lam):
    return sum(math.exp(-lam) * lam ** i / math.factorial(i) for i in range(int(k) + 1))


def p_over(line, lam):
    return 1 - pois_cdf(math.floor(line), lam)


def norm_over(line, mu, sd):
    return 0.5 * math.erfc((line - mu) / (sd * math.sqrt(2)))


def price(p, margin):
    if p is None or p <= 0.02 or p >= 0.98:
        return None
    return round(max(1.01, 1 / (p * (1 + margin)) * random.uniform(0.96, 1.04)), 2)


def selection(market, sel, p, line=None, player=None):
    d = {"market": market, "sel": sel}
    if line is not None:
        d["line"] = line
    if player:
        d["player"] = player
    d["bet365"] = price(p, random.uniform(0.05, 0.08))
    d["winamax"] = price(p, random.uniform(0.05, 0.08)) if random.random() > 0.08 else None
    return d


def football_odds(m):
    h, a = m["stats"]["home"], m["stats"]["away"]
    lh = (h["goals_for"] + a["goals_against"]) / 2
    la = (a["goals_for"] + h["goals_against"]) / 2
    ph = [math.exp(-lh) * lh ** i / math.factorial(i) for i in range(11)]
    pa = [math.exp(-la) * la ** i / math.factorial(i) for i in range(11)]
    p1 = sum(ph[i] * pa[j] for i in range(11) for j in range(11) if i > j)
    px = sum(ph[i] * pa[i] for i in range(11))
    p2 = 1 - p1 - px
    sel = [selection("1x2", "1", p1), selection("1x2", "X", px), selection("1x2", "2", p2)]
    for line in (1.5, 2.5, 3.5):
        po = p_over(line, lh + la)
        sel += [selection("goals", "over", po, line), selection("goals", "under", 1 - po, line)]
    pb = (1 - math.exp(-lh)) * (1 - math.exp(-la))
    sel += [selection("btts", "yes", pb), selection("btts", "no", 1 - pb)]
    lc = (h["corners_for"] + a["corners_against"]) / 2 + (a["corners_for"] + h["corners_against"]) / 2
    for line in (8.5, 9.5, 10.5):
        po = p_over(line, lc)
        sel += [selection("corners", "over", po, line), selection("corners", "under", 1 - po, line)]
    lk = (h["cards"] + a["cards_against"]) / 2 + (a["cards"] + h["cards_against"]) / 2
    for line in (3.5, 4.5):
        po = p_over(line, lk)
        sel += [selection("cards", "over", po, line), selection("cards", "under", 1 - po, line)]
    for side in ("home", "away"):
        for p in m["players"][side][:3]:
            lam = p["per90"]["shots_on"] * p["avg_minutes"] / 90
            sel.append(selection("player_sot", "over", 1 - math.exp(-lam), 0.5, p["name"]))
            lam = p["per90"]["goals"] * p["avg_minutes"] / 90
            sel.append(selection("player_goal", "yes", 1 - math.exp(-lam), None, p["name"]))
    return {"updated": NOW.isoformat().replace("+00:00", "Z"), "selections": sel}


def nba_odds(g):
    h, a = g["stats"]["home"], g["stats"]["away"]
    eh = (h["pts_for"] + a["pts_against"]) / 2
    ea = (a["pts_for"] + h["pts_against"]) / 2
    pw = norm_over(0, eh - ea, 13)
    line = math.floor(eh + ea + random.uniform(-3, 3)) + 0.5
    po = norm_over(line, eh + ea, 18)
    sel = [selection("ml", "home", pw), selection("ml", "away", 1 - pw),
           selection("total", "over", po, line), selection("total", "under", 1 - po, line)]
    for side in ("home", "away"):
        for p in g["players"][side][:2]:
            ln = math.floor(p["avg"]["pts"] + random.uniform(-2, 1)) + 0.5
            pp = norm_over(ln, p["avg"]["pts"], max(4, p["avg"]["pts"] * 0.25))
            sel += [selection("player_pts", "over", pp, ln, p["name"]),
                    selection("player_pts", "under", 1 - pp, ln, p["name"])]
    return {"updated": NOW.isoformat().replace("+00:00", "Z"), "selections": sel}


for m in matches:
    m["odds"] = football_odds(m)
for g in games:
    g["odds"] = nba_odds(g)

(OUT / "football.json").write_text(json.dumps(football, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
(OUT / "nba.json").write_text(json.dumps(nba, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
print(f"OK: {len(matches)} partidos de fútbol, {len(games)} de NBA")
