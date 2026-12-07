/* Modelo estadístico de Match Stats.
 * Fútbol: Poisson con las medias de cada equipo (a favor / en contra).
 * NBA: aproximación normal para puntos; Poisson para triples.
 * No predice resultados: traduce las medias recientes a probabilidades. */
(function () {
  // Poisson calculado de forma iterativa (válido también para valores altos, p.ej. remates o puntos)
  const pmf = (k, lam) => { let p = Math.exp(-lam); for (let i = 1; i <= k; i++) p *= lam / i; return p; };
  const cdf = (k, lam) => { let p = Math.exp(-lam), s = p; for (let i = 1; i <= k; i++) { p *= lam / i; s += p; } return s; };
  // P(X > line) con línea x.5
  const pOver = (line, lam) => 1 - cdf(Math.floor(line), lam);
  // P(X >= k)
  const pAtLeast = (k, lam) => (k <= 0 ? 1 : 1 - cdf(k - 1, lam));

  function erfc(x) { // Numerical Recipes
    const z = Math.abs(x), t = 1 / (1 + 0.5 * z);
    const r = t * Math.exp(-z * z - 1.26551223 + t * (1.00002368 + t * (0.37409196 + t * (0.09678418 +
      t * (-0.18628806 + t * (0.27886807 + t * (-1.13520398 + t * (1.48851587 + t * (-0.82215223 + t * 0.17087277)))))))));
    return x >= 0 ? r : 2 - r;
  }
  const normOver = (line, mu, sd) => 0.5 * erfc((line - mu) / (sd * Math.SQRT2));
  const stdev = (arr) => {
    if (arr.length < 2) return 0;
    const m = arr.reduce((a, b) => a + b, 0) / arr.length;
    return Math.sqrt(arr.reduce((a, b) => a + (b - m) ** 2, 0) / (arr.length - 1));
  };

  /* ---------------------------------------------------------- FÚTBOL */
  const FB_LINES = {
    goals: [1.5, 2.5, 3.5], corners: [7.5, 8.5, 9.5, 10.5, 11.5], cards: [2.5, 3.5, 4.5, 5.5],
    sot: [6.5, 7.5, 8.5, 9.5], shots: [20.5, 22.5, 24.5], fouls: [19.5, 21.5, 23.5, 25.5],
  };

  function football(m) {
    const h = m.stats.home, a = m.stats.away;
    const LA = m.league_avg || {};
    // Modelo multiplicativo: (lo que genera uno / media liga) × (lo que concede el otro / media liga) × media liga.
    // Sin medias de liga (datos de ejemplo) se usa la media simple de ambos valores.
    const avgKey = { goals_for: "goals", corners_for: "corners", cards: "cards", shots: "shots", shots_on: "shots_on", fouls: "fouls",
      corners_against: "corners", cards_against: "cards", shots_against: "shots", shots_on_against: "shots_on", fouls_against: "fouls", goals_against: "goals" };
    // Las medias de pocas jornadas se acercan a la media de la liga (regresión a la media, K partidos "virtuales")
    const K = 8, nh = h.matches || 10, na = a.matches || 10;
    const shrink = (x, n, base) => (x * n + base * K) / (n + K);
    const mixK = (kFor, x, y, nx = nh, ny = na) => {
      const base = LA[avgKey[kFor]];
      if (!(base > 0)) return (x + y) / 2;
      return (shrink(x, nx, base) * shrink(y, ny, base)) / base;
    };
    const lh = mixK("goals_for", h.goals_for, a.goals_against);
    const la = mixK("goals_for", a.goals_for, h.goals_against, na, nh);
    let p1 = 0, px = 0, p2 = 0;
    const score = [];
    for (let i = 0; i <= 10; i++) for (let j = 0; j <= 10; j++) {
      const p = pmf(i, lh) * pmf(j, la);
      if (i > j) p1 += p; else if (i === j) px += p; else p2 += p;
      if (i <= 4 && j <= 4) score.push({ s: `${i}-${j}`, p });
    }
    const tot = p1 + px + p2; p1 /= tot; px /= tot; p2 /= tot;
    score.sort((x, y) => y.p - x.p);

    const lam = {
      goals: lh + la,
      corners_h: mixK("corners_for", h.corners_for, a.corners_against), corners_a: mixK("corners_for", a.corners_for, h.corners_against, na, nh),
      cards_h: mixK("cards", h.cards, a.cards_against), cards_a: mixK("cards", a.cards, h.cards_against, na, nh),
      sot_h: mixK("shots_on", h.shots_on, a.shots_on_against), sot_a: mixK("shots_on", a.shots_on, h.shots_on_against, na, nh),
      shots_h: mixK("shots", h.shots, a.shots_against), shots_a: mixK("shots", a.shots, h.shots_against, na, nh),
      fouls_h: mixK("fouls", h.fouls, a.fouls_against), fouls_a: mixK("fouls", a.fouls, h.fouls_against, na, nh),
    };
    lam.corners = lam.corners_h + lam.corners_a;
    lam.cards = lam.cards_h + lam.cards_a;
    lam.sot = lam.sot_h + lam.sot_a;
    lam.shots = lam.shots_h + lam.shots_a;
    lam.fouls = lam.fouls_h + lam.fouls_a;

    const btts = (1 - Math.exp(-lh)) * (1 - Math.exp(-la));
    const players = {};
    for (const side of ["home", "away"]) {
      players[side] = (m.players?.[side] || []).map((p) => {
        // Datos reales: media por partido (como titular). Ejemplo: media por 90' × minutos.
        const f = p.per_game ? 1 : (p.avg_minutes || 90) / 90;
        const src = p.per_game || p.per90 || {};
        const lam = {};
        for (const k of ["shots", "shots_on", "goals", "fouls", "fouled", "cards", "assists"]) lam[k] = (src[k] || 0) * f;
        return {
          ...p, lam,
          prob: {
            sot1: pAtLeast(1, lam.shots_on), sot2: pAtLeast(2, lam.shots_on),
            shots1: pAtLeast(1, lam.shots), shots2: pAtLeast(2, lam.shots), shots3: pAtLeast(3, lam.shots),
            goal: pAtLeast(1, lam.goals), card: pAtLeast(1, lam.cards),
            fouls1: pAtLeast(1, lam.fouls), fouls2: pAtLeast(2, lam.fouls), fouled2: pAtLeast(2, lam.fouled),
          },
        };
      });
    }
    return { lh, la, p1, px, p2, btts, lam, score: score.slice(0, 5), players };
  }

  // Probabilidad del modelo para una selección de cuota
  function footballSel(model, s) {
    const over = (lam) => (s.sel === "over" ? pOver(s.line, lam) : 1 - pOver(s.line, lam));
    switch (s.market) {
      case "1x2": return { 1: model.p1, X: model.px, 2: model.p2 }[s.sel];
      case "dc": return { "1X": model.p1 + model.px, "12": model.p1 + model.p2, "X2": model.px + model.p2 }[s.sel];
      case "goals": return over(model.lam.goals);
      case "btts": return s.sel === "yes" ? model.btts : 1 - model.btts;
      case "corners": return over(model.lam.corners);
      case "cards": return over(model.lam.cards);
      case "sot": return over(model.lam.sot);
      case "fouls": return over(model.lam.fouls);
      case "shots": return over(model.lam.shots);
      case "player_sot": case "player_shots": case "player_fouls": case "player_goal": case "player_card": {
        const p = [...model.players.home, ...model.players.away].find((x) => x.name === s.player);
        if (!p) return null;
        if (s.market === "player_goal") return p.prob.goal;
        if (s.market === "player_card") return p.prob.card;
        const lam = { player_sot: p.lam.shots_on, player_shots: p.lam.shots, player_fouls: p.lam.fouls }[s.market];
        return pAtLeast(Math.round((s.line ?? 0.5) + 0.5), lam);
      }
    }
    return null;
  }

  /* ------------------------------------------------------------- NBA */
  const NBA_TOTAL_SD = 18, NBA_MARGIN_SD = 13;

  function nba(g) {
    const h = g.stats.home, a = g.stats.away;
    const eh = (h.pts_for + a.pts_against) / 2;
    const ea = (a.pts_for + h.pts_against) / 2;
    const total = eh + ea, margin = eh - ea;
    const pHome = normOver(0, margin, NBA_MARGIN_SD);
    const players = {};
    for (const side of ["home", "away"]) {
      players[side] = (g.players?.[side] || []).map((p) => {
        const props = {};
        for (const k of ["pts", "reb", "ast", "fg3m"]) {
          const avg = p.avg[k];
          const sd = Math.max(stdev(p.last5.map((x) => x[k])), avg * 0.25, 1);
          const line = Math.max(0.5, Math.floor(avg - 0.5) + 0.5);
          const pOv = k === "fg3m" ? pOver(line, avg) : normOver(line, avg, sd);
          props[k] = { avg, sd, line, over: pOv };
        }
        return { ...p, props };
      });
    }
    return { eh, ea, total, margin, pHome, pAway: 1 - pHome, players };
  }

  function nbaSel(model, s) {
    switch (s.market) {
      case "ml": return s.sel === "home" ? model.pHome : model.pAway;
      case "total": { const p = normOver(s.line, model.total, NBA_TOTAL_SD); return s.sel === "over" ? p : 1 - p; }
      case "spread": { // línea del local, p.ej. -4.5
        const p = normOver(-s.line, model.margin, NBA_MARGIN_SD);
        return s.sel === "home" ? p : 1 - p;
      }
      case "player_pts": case "player_reb": case "player_ast": case "player_3pm": {
        const k = { player_pts: "pts", player_reb: "reb", player_ast: "ast", player_3pm: "fg3m" }[s.market];
        const p = [...model.players.home, ...model.players.away].find((x) => x.name === s.player);
        if (!p) return null;
        const pr = p.props[k];
        const pOv = k === "fg3m" ? pOver(s.line, pr.avg) : normOver(s.line, pr.avg, pr.sd);
        return s.sel === "over" ? pOv : 1 - pOv;
      }
    }
    return null;
  }

  window.Model = { pOver, pAtLeast, normOver, football, footballSel, nba, nbaSel, FB_LINES };
})();
