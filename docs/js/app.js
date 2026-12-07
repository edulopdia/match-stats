/* Match Stats — interfaz. Vista con rutas por hash:
 *   #/football            lista de fútbol      #/nba          lista de NBA
 *   #/f/<id>/<pestaña>    ficha de partido      #/n/<id>/<pestaña>  ficha NBA */
(function () {
  const M = window.Model;
  const view = document.getElementById("view");
  const titleEl = document.getElementById("title");
  const backBtn = document.getElementById("backBtn");
  const refreshBtn = document.getElementById("refreshBtn");
  const switchEl = document.getElementById("sportSwitch");
  const TZ = "Europe/Madrid";
  // Umbrales para marcar una cuota "por encima de la estadística". El modelo es sencillo y se equivoca
  // de media 6-8 puntos (equipos) y 10-15 (jugadores), así que solo se marcan diferencias claras.
  const VALUE_TEAM = 0.10, VALUE_PLAYER = 0.20;

  const state = { data: { football: null, nba: null }, league: "all", lastList: "#/football", open: {} };

  /* ----------------------------------------------------------- utilidades */
  const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const pct = (p) => (p == null || isNaN(p) ? "—" : `${Math.round(p * 100)}%`);
  const fair = (p) => (p > 0 ? (1 / p).toFixed(2) : "—");
  const num = (x, d = 1) => (x == null || isNaN(x) ? "—" : Number(x).toFixed(d).replace(".", ","));
  const line = (x) => String(x).replace(".", ",");
  const odd = (x) => (x ? Number(x).toFixed(2) : "—");

  const dayKey = (iso) => new Date(iso).toLocaleDateString("en-CA", { timeZone: TZ });
  function dayLabel(iso) {
    const k = dayKey(iso), today = dayKey(new Date().toISOString());
    const tomorrow = dayKey(new Date(Date.now() + 864e5).toISOString());
    if (k === today) return "Hoy";
    if (k === tomorrow) return "Mañana";
    return new Date(iso).toLocaleDateString("es-ES", { timeZone: TZ, weekday: "long", day: "numeric", month: "short" });
  }
  const hour = (iso) => new Date(iso).toLocaleTimeString("es-ES", { timeZone: TZ, hour: "2-digit", minute: "2-digit" });
  const fullDate = (iso) => new Date(iso).toLocaleString("es-ES", { timeZone: TZ, weekday: "long", day: "numeric", month: "long", hour: "2-digit", minute: "2-digit" });
  const shortDate = (d) => new Date(d).toLocaleDateString("es-ES", { day: "2-digit", month: "2-digit", year: "2-digit" });
  const dm = (d) => new Date(d).toLocaleDateString("es-ES", { day: "2-digit", month: "2-digit" });

  function probRow(label, p, sub, hi) {
    const w = Math.max(0, Math.min(100, (p || 0) * 100));
    return `<div class="prow${hi || p >= 0.65 ? " hi" : ""}">
      <div class="lbl">${label}${sub ? `<small>${sub}</small>` : ""}</div>
      <div class="pct">${pct(p)}</div>
      <div class="bar"><i style="width:${w}%"></i></div></div>`;
  }

  /* ------------------------------------------------------------ gráficos */
  // Barras enfrentadas: local (rojo) a la izquierda, visitante (gris) a la derecha
  function duel(label, hv, av, d = 1, lowerBetter = false) {
    const max = Math.max(hv || 0, av || 0) || 1;
    const hw = ((hv || 0) / max) * 100, aw = ((av || 0) / max) * 100;
    return `<div class="duel"><div class="top"><span>${num(hv, d)}</span><span>${label}${lowerBetter ? " ↓" : ""}</span><span>${num(av, d)}</span></div>
      <div class="track"><div><i style="width:${hw}%"></i></div><div><i style="width:${aw}%"></i></div></div></div>`;
  }
  function duelLegend(h, a) {
    return `<div class="duel-legend"><span class="h">● ${esc(h)}</span><span class="a">${esc(a)} ●</span></div>`;
  }
  // Pares de barras (a favor / en contra) por partido, del más antiguo al más reciente
  function sparkPairs(items, kf, ka, labelFn) {
    const max = Math.max(1, ...items.map((x) => Math.max(x[kf], x[ka])));
    return `<div class="spark">${items.map((x) => `<div class="col"><div class="pair">
      <i class="gf" style="height:${(x[kf] / max) * 100}%"></i><i class="ga" style="height:${(x[ka] / max) * 100}%"></i></div>
      <b>${labelFn(x)}</b></div>`).join("")}</div>`;
  }
  // Barras simples con línea opcional (p.ej. línea de la casa en puntos de un jugador)
  function sparkSingle(values, labels, refLine, dimFn) {
    const max = Math.max(1, refLine || 0, ...values) * 1.1;
    const ln = refLine != null ? `<div class="ln" style="bottom:calc(16px + (100% - 16px) * ${(refLine / max).toFixed(3)})"><span>${line(refLine)}</span></div>` : "";
    return `<div class="spark">${ln}${values.map((v, i) => `<div class="col"><div class="pair">
      <i class="one${dimFn && dimFn(v, i) ? " dim" : ""}" style="height:${(v / max) * 100}%"></i></div><b>${labels[i]}</b></div>`).join("")}</div>`;
  }
  // Distribución de probabilidad (Poisson) con etiquetas
  function distChart(lam, from, to) {
    const vals = [];
    for (let k = from; k <= to; k++) {
      let p, lbl = String(k);
      if (k === to) { p = M.pAtLeast(k, lam); lbl = `${k}+`; }
      else if (k === from && from > 0) { p = 1 - M.pAtLeast(k + 1, lam); lbl = `≤${k}`; }
      else p = M.pAtLeast(k, lam) - M.pAtLeast(k + 1, lam);
      vals.push({ k: lbl, p });
    }
    const max = Math.max(...vals.map((v) => v.p)) || 1;
    return `<div class="spark" style="height:84px">${vals.map((v) => `<div class="col"><div class="pair">
      <i class="one" style="height:${(v.p / max) * 100}%"></i></div><b>${v.k}</b></div>`).join("")}</div>
      <div class="spark" style="height:16px;margin-top:0">${vals.map((v) => `<div class="col"><b>${pct(v.p)}</b></div>`).join("")}</div>`;
  }

  /* -------------------------------------------------------------- datos */
  async function loadMeta(force) {
    try {
      const r = await fetch(`data/meta.json${force ? `?t=${Date.now()}` : ""}`, { cache: force ? "reload" : "default" });
      if (r.ok) state.meta = await r.json();
    } catch (e) { /* opcional */ }
  }

  async function load(sport, force) {
    if (!state.meta || force) await loadMeta(force);
    if (state.data[sport] && !force) return state.data[sport];
    const res = await fetch(`data/${sport}.json${force ? `?t=${Date.now()}` : ""}`, { cache: force ? "reload" : "default" });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    state.data[sport] = await res.json();
    return state.data[sport];
  }

  function header(data) {
    let h = "";
    if (data.demo) h += `<div class="banner">⚠️ <b>Datos de ejemplo.</b> Los partidos y números son inventados para probar la app.</div>`;
    const upd = data.generated_at || state.meta?.updated_at;
    if (upd) h += `<div class="meta">Datos actualizados: ${esc(fullDate(upd))}${state.meta?.checked_at ? ` · revisado ${esc(hour(state.meta.checked_at))}` : ""}</div>`;
    return h;
  }

  /* ------------------------------------------------------ etiquetas cuotas */
  function selLabel(s, ev) {
    const H = ev.home.name, A = ev.away.name;
    const ln = s.line != null ? line(s.line) : "";
    const ou = s.sel === "over" ? "Más de" : "Menos de";
    const k = Math.round((s.line ?? 0.5) + 0.5);
    switch (s.market) {
      case "1x2": return { 1: `Gana ${H}`, X: "Empate", 2: `Gana ${A}` }[s.sel];
      case "dc": return { "1X": `${H} o empate (1X)`, "12": "Gana cualquiera, sin empate (12)", X2: `${A} o empate (X2)` }[s.sel] || s.sel;
      case "goals": return `${ou} ${ln} goles`;
      case "btts": return `Ambos marcan: ${s.sel === "yes" ? "Sí" : "No"}`;
      case "corners": return `${ou} ${ln} córners`;
      case "cards": return `${ou} ${ln} tarjetas`;
      case "sot": return `${ou} ${ln} remates a puerta`;
      case "fouls": return `${ou} ${ln} faltas`;
      case "shots": return `${ou} ${ln} remates`;
      case "player_sot": return `${s.player}: ${k}+ ${k > 1 ? "remates" : "remate"} a puerta`;
      case "player_shots": return `${s.player}: ${k}+ ${k > 1 ? "remates" : "remate"}`;
      case "player_fouls": return `${s.player}: ${k}+ ${k > 1 ? "faltas" : "falta"}`;
      case "player_goal": return `${s.player}: marca`;
      case "player_card": return `${s.player}: ve tarjeta`;
      case "ml": return `Gana ${s.sel === "home" ? H : A}`;
      case "total": return `${ou} ${ln} puntos`;
      case "spread": return `${s.sel === "home" ? H : A} (${ln})`;
      case "player_pts": return `${s.player}: ${ou.toLowerCase()} ${ln} puntos`;
      case "player_reb": return `${s.player}: ${ou.toLowerCase()} ${ln} rebotes`;
      case "player_ast": return `${s.player}: ${ou.toLowerCase()} ${ln} asistencias`;
      case "player_3pm": return `${s.player}: ${ou.toLowerCase()} ${ln} triples`;
    }
    return `${s.market} ${s.sel}`;
  }
  const GROUP_NAMES = {
    "1x2": "Resultado (1X2)", dc: "Doble oportunidad", goals: "Goles", btts: "Ambos marcan", corners: "Córners",
    cards: "Tarjetas", sot: "Remates a puerta", shots: "Remates totales", fouls: "Faltas",
    player_sot: "Jugador: remates a puerta", player_shots: "Jugador: remates", player_fouls: "Jugador: faltas",
    player_goal: "Jugador: marca gol", player_card: "Jugador: tarjeta", ml: "Ganador", total: "Puntos totales",
    spread: "Hándicap", player_pts: "Jugador: puntos", player_reb: "Jugador: rebotes",
    player_ast: "Jugador: asistencias", player_3pm: "Jugador: triples",
  };
  const ORDER = ["1x2", "dc", "btts", "goals", "corners", "cards", "shots", "sot", "fouls", "player_goal", "player_sot",
    "player_shots", "player_card", "player_fouls", "ml", "spread", "total", "player_pts", "player_reb", "player_ast", "player_3pm"];
  const OPEN_BY_DEFAULT = new Set(["1x2", "goals", "ml", "total"]);

  // Enriquece cada selección: prob. del modelo, mejor cuota, prob. implícita de la casa y valor
  function analyseOdds(ev, model, selFn) {
    return (ev.odds?.selections || []).map((s) => {
      const p = selFn(model, s);
      const prices = [s.bet365, s.winamax].filter((x) => x);
      const best = prices.length ? Math.max(...prices) : null;
      const implied = best ? 1 / best : null;
      const value = p != null && best ? p * best - 1 : null;
      return { ...s, p, best, implied, value, label: selLabel(s, ev) };
    });
  }
  // Mercados de jugador: el modelo es más tosco, así que se exige más margen (10 %) para marcarlos
  const isValue = (r) => r.value != null && r.p != null && r.p >= 0.35 && r.p <= 0.85 &&
    r.value >= (String(r.market).startsWith("player_") ? VALUE_PLAYER : VALUE_TEAM);
  // Las mejores, sin repetir mercado (p.ej. no cinco líneas de córners)
  function topValues(rows, n) {
    const seen = new Set(), out = [];
    for (const r of rows.filter(isValue).sort((a, b) => b.value - a.value)) {
      const k = `${r.market}|${r.player || ""}`;
      if (seen.has(k)) continue;
      seen.add(k); out.push(r);
      if (out.length >= n) break;
    }
    return out;
  }

  function verdict(r) {
    if (r.p == null || !r.best) return "";
    const diff = r.p - r.implied;
    if (isValue(r)) return `<div class="verdict good">★ La cuota paga un ${Math.round(r.value * 100)} % más de lo que indica la estadística (cuota justa ${fair(r.p)}).</div>`;
    if (Math.abs(diff) < 0.03) return `<div class="verdict">En línea: la casa y la estadística ven lo mismo.</div>`;
    if (diff < 0) return `<div class="verdict">La casa lo ve más probable que la estadística → cuota baja para lo que dicen los números.</div>`;
    return `<div class="verdict">La estadística lo ve algo más probable, pero no compensa el margen de la casa.</div>`;
  }

  function oddsRow(r) {
    const bestTie = r.bet365 && r.winamax && r.bet365 === r.winamax;
    const price = (bk, v) => `<div class="price${!v ? " na" : v === r.best && !bestTie ? " best" : ""}"><span class="bk">${bk}</span><span class="v">${odd(v)}</span></div>`;
    const bar = (cls, lbl, p) => `<div class="ln ${cls}"><span>${lbl}</span><div class="t"><i style="width:${Math.min(100, (p || 0) * 100)}%"></i></div><b>${pct(p)}</b></div>`;
    return `<div class="orow"><div class="ttl"><span>${esc(r.label)}</span>${isValue(r) ? `<span class="badge">+${Math.round(r.value * 100)}%</span>` : ""}</div>
      <div class="prices">${price("Bet365", r.bet365)}${price("Winamax", r.winamax)}</div>
      ${r.p != null ? `<div class="cmpbar">${bar("m", "Estadística", r.p)}${bar("c", "Casa", r.implied)}</div>${verdict(r)}` : ""}</div>`;
  }

  function margins(rows, market) {
    const out = {};
    for (const bk of ["bet365", "winamax"]) {
      const sels = rows.filter((r) => r.market === market && r[bk]);
      const need = market === "1x2" ? 3 : 2;
      if (sels.length === need) out[bk] = sels.reduce((s, r) => s + 1 / r[bk], 0) - 1;
    }
    return out;
  }

  function oddsTab(ev, rows, updated, sport) {
    if (!rows.length) return `<div class="card"><div class="empty">Todavía no hay cuotas para este partido.<br>Se descargan 1–2 veces al día para no gastar el cupo gratuito.</div></div>`;
    rows = [...rows].sort((a, b) => (ORDER.indexOf(a.market) - ORDER.indexOf(b.market)) ||
      String(a.player || "").localeCompare(String(b.player || "")) || ((a.line ?? 0) - (b.line ?? 0)) ||
      String(a.sel).localeCompare(String(b.sel)));
    // ¿Quién paga mejor?
    let w365 = 0, wWin = 0, both = 0;
    for (const r of rows) if (r.bet365 && r.winamax) { both++; if (r.bet365 > r.winamax) w365++; else if (r.winamax > r.bet365) wWin++; }
    const mainMk = sport === "nba" ? "ml" : "1x2";
    const mg = margins(rows, mainMk);
    const ex = rows.find((r) => r.market === mainMk && r.best);
    const exP = ex ? 1 / ex.best : null;
    let html = `<details class="explain"${state.open.explain ? " open" : ""} data-k="explain"><summary>¿Cómo leer las cuotas?</summary><div class="body">
      <p><b>1. Una cuota es una probabilidad.</b> Para pasarla a porcentaje: <b>1 ÷ cuota</b>.</p>
      ${ex ? `<div class="formula">«${esc(ex.label)}» paga <b>${odd(ex.best)}</b> → 1 ÷ ${odd(ex.best)} = <b>${pct(exP)}</b> de probabilidad según la casa.</div>` : ""}
      <p><b>2. La casa se guarda un margen.</b> Si sumas las probabilidades de todas las opciones de un mercado, pasan del 100 %. Lo que sobra es su comisión: cuanto más pequeño, mejor para ti.</p>
      ${Object.keys(mg).length ? `<div class="formula">Margen en ${sport === "nba" ? "ganador" : "1X2"}: ${mg.bet365 != null ? `Bet365 <b>${num(mg.bet365 * 100)} %</b>` : ""}${mg.bet365 != null && mg.winamax != null ? " · " : ""}${mg.winamax != null ? `Winamax <b>${num(mg.winamax * 100)} %</b>` : ""}</div>` : ""}
      <p><b>3. La barra roja es la estadística</b> (lo que dicen las medias de la temporada) y la <b>gris, la casa</b> (1 ÷ la mejor cuota).</p>
      <p><b>4. ★ / +X%</b>: la mejor cuota paga al menos un 10 % más de lo que marca la estadística (un 20 % en mercados de jugador, donde el modelo es menos fino). Solo se marca entre el 35 % y el 85 % de probabilidad. Es decir, si la estadística acierta, esa cuota estaría «cara». La <b>cuota justa</b> es 1 ÷ probabilidad de la estadística.</p>
      <p><b>Ojo:</b> el modelo solo ve medias. No sabe de lesiones, alineaciones, rotaciones ni motivación, y eso explica muchas diferencias grandes. Úsalo como una pista más, no como una garantía.</p></div></details>`;
    html += `<div class="card"><h3>¿Quién paga mejor en este partido?</h3>
      <div class="books">
        <div class="book${w365 > wWin ? " win" : ""}"><div class="nm">Bet365</div><div class="big">${w365}</div><div class="sub">líneas con mejor cuota${mg.bet365 != null ? ` · margen ${num(mg.bet365 * 100)} %` : ""}</div></div>
        <div class="book${wWin > w365 ? " win" : ""}"><div class="nm">Winamax</div><div class="big">${wWin}</div><div class="sub">líneas con mejor cuota${mg.winamax != null ? ` · margen ${num(mg.winamax * 100)} %` : ""}</div></div>
      </div><div class="hint" style="margin:8px 0 0">De ${both} líneas que ofrecen las dos casas (el resto empatan).${updated ? ` Cuotas del ${esc(fullDate(updated))}.` : ""}</div></div>`;
    const vals = topValues(rows, 5);
    if (vals.length) html += `<div class="card"><h3>Mejores cuotas según la estadística</h3><div class="hint">Donde la casa paga más de lo que dicen los números.</div>${vals.map(oddsRow).join("")}</div>`;
    const groups = new Map();
    for (const r of rows) { if (!groups.has(r.market)) groups.set(r.market, []); groups.get(r.market).push(r); }
    for (const [k, list] of groups) {
      const key = `g_${k}`;
      const open = state.open[key] ?? OPEN_BY_DEFAULT.has(k);
      const nv = list.filter(isValue).length;
      html += `<details class="odds-group"${open ? " open" : ""} data-k="${key}"><summary>${esc(GROUP_NAMES[k] || k)}<span class="cnt">${list.length}${nv ? ` · <span class="badge">★ ${nv}</span>` : ""}</span></summary>
        <div class="inner">${list.map(oddsRow).join("")}</div></details>`;
    }
    return html;
  }

  function valueCard(rows) {
    const v = topValues(rows, 4);
    if (!v.length) return "";
    return `<div class="card"><h3>Cuotas por encima de la estadística</h3>
      <div class="hint">La casa paga más de lo que dicen los números. El modelo no conoce bajas ni alineaciones: no significa que vaya a salir.</div>
      ${v.map(oddsRow).join("")}</div>`;
  }


  /* ------------------------------------------------- MI SELECCIÓN FINAL */
  // Para cada mercado se elige la línea "factible": probabilidad alta (≈78 %) pero con cuota que merezca la pena.
  const PICK_TARGET = 0.75, PICK_MIN = 0.65, PICK_MAX = 0.92, PICK_MIN_ODD = 1.20;
  const oddsKey = (o) => `${o.market}|${o.sel}|${o.line ?? ""}|${o.player ?? ""}`;
  const plusTxt = (sel, ln) => (sel === "over" ? `${Math.floor(ln) + 1} o más` : `${Math.floor(ln)} o menos`);

  function choosePicks(cands, oddsRows, maxTeam, maxPlayer) {
    const byKey = new Map(oddsRows.map((r) => [oddsKey(r), r]));
    const hasOdds = oddsRows.length > 0;
    for (const c of cands) c.o = byKey.get(oddsKey(c.sel)) || null;
    const best = new Map();
    for (const c of cands) {
      if (c.p < PICK_MIN || c.p > PICK_MAX) continue;
      // con cuotas disponibles, solo líneas que ofrezca alguna casa y que paguen algo (≥ 1,20)
      if (hasOdds && !(c.o && c.o.best >= PICK_MIN_ODD)) continue;
      // se penaliza si la casa lo ve bastante más seguro que la estadística (cuota baja para lo que es)
      const penalty = c.o && c.o.implied > c.p + 0.08 ? 0.05 : 0;
      c.score = Math.abs(c.p - PICK_TARGET) + penalty;
      const cur = best.get(c.fam);
      if (!cur || c.score < cur.score) best.set(c.fam, c);
    }
    const all = [...best.values()];
    const team = all.filter((c) => !c.player).sort((a, b) => b.p - a.p).slice(0, maxTeam);
    const players = all.filter((c) => c.player).sort((a, b) => (b.o ? 1 : 0) - (a.o ? 1 : 0) || b.p - a.p).slice(0, maxPlayer);
    return [...team, ...players];
  }

  function footballPickCands(m, mo) {
    const L = mo.lam, H = m.home.name, A = m.away.name, c = [];
    const add = (fam, label, p, sel, player) => c.push({ fam, label, p, sel, player });
    add("res", `${H} o empate (1X)`, mo.p1 + mo.px, { market: "dc", sel: "1X" });
    add("res", `${A} o empate (X2)`, mo.px + mo.p2, { market: "dc", sel: "X2" });
    add("res", "Gana cualquiera, sin empate (12)", mo.p1 + mo.p2, { market: "dc", sel: "12" });
    add("res", `Gana ${H}`, mo.p1, { market: "1x2", sel: "1" });
    add("res", `Gana ${A}`, mo.p2, { market: "1x2", sel: "2" });
    add("btts", "Ambos marcan: Sí", mo.btts, { market: "btts", sel: "yes" });
    add("btts", "Ambos marcan: No", 1 - mo.btts, { market: "btts", sel: "no" });
    const fams = [["goals", "goles", L.goals, 0.5, 5.5], ["corners", "córners", L.corners, 5.5, 13.5], ["cards", "tarjetas", L.cards, 1.5, 7.5],
      ["sot", "remates a puerta", L.sot, 3.5, 12.5], ["fouls", "faltas", L.fouls, 15.5, 29.5]];
    for (const [k, u, lam, lo, hi] of fams) for (let ln = lo; ln <= hi; ln += 1) {
      const p = M.pOver(ln, lam);
      add(k, `Más de ${line(ln)} ${u} (${plusTxt("over", ln)})`, p, { market: k, sel: "over", line: ln });
      add(k, `Menos de ${line(ln)} ${u} (${plusTxt("under", ln)})`, 1 - p, { market: k, sel: "under", line: ln });
    }
    for (const p of [...mo.players.home, ...mo.players.away]) {
      add(`pl:${p.name}`, `${p.name}: 1+ remate a puerta`, p.prob.sot1, { market: "player_sot", sel: "over", line: 0.5, player: p.name }, p.name);
      add(`pl:${p.name}`, `${p.name}: 2+ remates`, p.prob.shots2, { market: "player_shots", sel: "over", line: 1.5, player: p.name }, p.name);
    }
    return c;
  }

  function nbaPickCands(g, mo) {
    const c = [];
    const add = (fam, label, p, sel, player) => c.push({ fam, label, p, sel, player });
    add("ml", `Gana ${g.home.name}`, mo.pHome, { market: "ml", sel: "home" });
    add("ml", `Gana ${g.away.name}`, mo.pAway, { market: "ml", sel: "away" });
    const base = Math.round(mo.total) + 0.5;
    for (let ln = base - 16; ln <= base + 16; ln += 1) {
      const p = M.normOver(ln, mo.total, 18);
      add("total", `Más de ${line(ln)} puntos`, p, { market: "total", sel: "over", line: ln });
      add("total", `Menos de ${line(ln)} puntos`, 1 - p, { market: "total", sel: "under", line: ln });
    }
    const MK = { pts: ["player_pts", "puntos"], reb: ["player_reb", "rebotes"], ast: ["player_ast", "asistencias"], fg3m: ["player_3pm", "triples"] };
    for (const p of [...mo.players.home, ...mo.players.away]) for (const k of Object.keys(MK)) {
      const pr = p.props[k];
      const book = (g.odds?.selections || []).find((s) => s.market === MK[k][0] && s.player === p.name);
      const lines = book ? [book.line] : [pr.line, pr.line - 2, pr.line - 4].filter((x) => x > 0);
      for (const ln of lines) {
        const pov = k === "fg3m" ? M.pOver(ln, pr.avg) : M.normOver(ln, pr.avg, pr.sd);
        add(`pl:${p.name}`, `${p.name}: más de ${line(ln)} ${MK[k][1]}`, pov, { market: MK[k][0], sel: "over", line: ln, player: p.name }, p.name);
        add(`pl:${p.name}`, `${p.name}: menos de ${line(ln)} ${MK[k][1]}`, 1 - pov, { market: MK[k][0], sel: "under", line: ln, player: p.name }, p.name);
      }
    }
    return c;
  }

  function combo(picks) {
    if (picks.length < 2) return null;
    const p = picks.reduce((a, x) => a * x.p, 1);
    const books = {};
    for (const bk of ["bet365", "winamax"]) {
      if (picks.every((x) => x.o && x.o[bk])) books[bk] = picks.reduce((a, x) => a * x.o[bk], 1);
    }
    return { p, books };
  }

  function pickLine(c, compact) {
    const o = c.o;
    let bk = "", pr = null;
    if (o) {
      if (o.bet365 && (!o.winamax || o.bet365 >= o.winamax)) { bk = "Bet365"; pr = o.bet365; } else if (o.winamax) { bk = "Winamax"; pr = o.winamax; }
    }
    return `<div class="pick"><span class="ck">✓</span><div class="txt"><div class="pl">${esc(c.label)}</div>
      <div class="ps">${pct(c.p)} según la estadística${pr ? ` · <b>${odd(pr)}</b> en ${bk}` : " · sin cuota en las casas"}</div></div>
      ${compact ? "" : `<div class="pp">${pct(c.p)}</div>`}</div>`;
  }

  function selectionCard(picks, title = "Mi selección final") {
    if (!picks.length) return `<div class="card sel"><h3>${title}</h3><div class="hint">No hay líneas suficientemente claras en este partido.</div></div>`;
    const cb = combo(picks);
    let cbHtml = "";
    if (cb) {
      const bks = Object.entries(cb.books).map(([k, v]) => `${k === "bet365" ? "Bet365" : "Winamax"} <b>${odd(v)}</b>`).join(" · ");
      cbHtml = `<div class="combo"><div><b>Todas juntas (combinada)</b><br><small>${pct(cb.p)} aprox. según la estadística${bks ? ` · cuota ${bks}` : ""}</small></div></div>
        <div class="hint" style="margin:6px 0 0">En un mismo partido las selecciones están relacionadas (p. ej. goles y remates), así que la probabilidad real de la combinada puede ser algo distinta.</div>`;
    }
    return `<div class="card sel"><h3>${title}</h3><div class="hint">Yo me quedo con… Líneas de alta probabilidad (65-92 %), una por mercado y con cuota de al menos 1,20.</div>
      ${picks.map((c) => pickLine(c)).join("")}${cbHtml}</div>`;
  }

  async function renderSelection(sport) {
    switchEl.hidden = true;
    backBtn.hidden = false;
    titleEl.textContent = "Mi selección del día";
    state.lastList = `#/${sport}`;
    const data = await load(sport);
    const isF = sport === "football";
    let events = isF ? data.matches : data.games;
    const t = (e) => new Date(e.kickoff || e.tipoff).getTime();
    const now = Date.now();
    let soon = events.filter((e) => t(e) - now < 36 * 3600e3);
    if (soon.length < 4) soon = [...events].sort((a, b) => t(a) - t(b)).slice(0, 10);
    soon = [...soon].sort((a, b) => t(a) - t(b));
    const leagueName = (id) => data.leagues?.find((l) => l.id === id)?.name || "";
    let html = `<div class="card"><div class="hint" style="margin:0">Las selecciones más factibles de cada partido de las próximas horas (cuota mínima 1,20). Toca un partido para ver su análisis completo.
      Recuerda: la estadística no conoce bajas ni alineaciones.</div></div>`;
    const all = [];
    for (const ev of soon) {
      const mo = isF ? M.football(ev) : M.nba(ev);
      const rows = analyseOdds(ev, mo, isF ? M.footballSel : M.nbaSel);
      const picks = choosePicks(isF ? footballPickCands(ev, mo) : nbaPickCands(ev, mo), rows, 2, 1);
      if (!picks.length) continue;
      all.push(...picks.filter((p) => p.o).map((p) => ({ ...p, ev })));
      const href = isF ? `#/f/${encodeURIComponent(ev.id)}/resumen` : `#/n/${encodeURIComponent(ev.id)}/resumen`;
      const name = isF ? `${ev.home.name} – ${ev.away.name}` : `${ev.away.name} @ ${ev.home.name}`;
      html += `<a class="match-card" href="${href}"><div class="mc-top"><span class="comp">${esc(isF ? leagueName(ev.league) : "NBA")}</span><span>${esc(dayLabel(ev.kickoff || ev.tipoff))} · ${hour(ev.kickoff || ev.tipoff)}</span></div>
        <div class="mc-teams"><span>${esc(name)}</span></div>${picks.map((c) => pickLine(c, true)).join("")}</a>`;
    }
    // las más seguras del día con cuota
    const top = all.sort((a, b) => b.p - a.p).slice(0, 5);
    if (top.length) {
      const cb = combo(top);
      const bks = cb ? Object.entries(cb.books).map(([k, v]) => `${k === "bet365" ? "Bet365" : "Winamax"} <b>${odd(v)}</b>`).join(" · ") : "";
      html = `<div class="card sel"><h3>Las ${top.length} más factibles del día</h3>
        ${top.map((c) => `<div class="pick"><span class="ck">✓</span><div class="txt"><div class="pl">${esc(c.label)}</div>
          <div class="ps">${esc(isF ? `${c.ev.home.name} – ${c.ev.away.name}` : `${c.ev.away.abbr} @ ${c.ev.home.abbr}`)} · ${pct(c.p)}${c.o ? ` · mejor cuota <b>${odd(c.o.best)}</b>` : ""}</div></div></div>`).join("")}
        ${cb ? `<div class="combo"><div><b>Combinada de las ${top.length}</b><br><small>${pct(cb.p)} aprox. según la estadística${bks ? ` · cuota ${bks}` : ""}</small></div></div>` : ""}</div>` + html;
    }
    view.innerHTML = html;
  }

  /* ------------------------------------------------------------ portada */
  async function renderHome(sport) {
    switchEl.hidden = false;
    backBtn.hidden = true;
    titleEl.innerHTML = `Match <span class="brand">Stats</span>`;
    switchEl.querySelectorAll("button").forEach((b) => b.classList.toggle("active", b.dataset.sport === sport));
    state.lastList = `#/${sport}`;
    view.innerHTML = `<div class="empty">Cargando…</div>`;
    let data;
    try { data = await load(sport); } catch (e) {
      view.innerHTML = `<div class="empty">No se han podido cargar los datos (${esc(e.message)}).<br>Comprueba la conexión y pulsa ⟳.</div>`;
      return;
    }
    let html = header(data);
    html += `<a class="sel-btn" href="#/sel/${sport}"><span>⭐ Mi selección del día</span><span>›</span></a>`;
    let events;
    if (sport === "football") {
      const counts = {};
      for (const m of data.matches) counts[m.league] = (counts[m.league] || 0) + 1;
      const chips = [{ id: "all", name: "Todas" }, ...data.leagues.filter((l) => counts[l.id])];
      if (state.league !== "all" && !counts[state.league]) state.league = "all";
      html += `<div class="chips">${chips.map((l) => `<button class="chip${state.league === l.id ? " active" : ""}" data-league="${l.id}">${esc(l.name)}<span class="n">${l.id === "all" ? data.matches.length : counts[l.id]}</span></button>`).join("")}</div>`;
      events = data.matches.filter((m) => state.league === "all" || m.league === state.league);
    } else {
      events = [...data.games];
    }
    events.sort((a, b) => (a.kickoff || a.tipoff).localeCompare(b.kickoff || b.tipoff));
    const leagueName = (id) => data.leagues?.find((l) => l.id === id)?.name || "";
    let currentDay = "";
    for (const ev of events) {
      const t = ev.kickoff || ev.tipoff;
      const d = dayLabel(t);
      if (d !== currentDay) { html += `<div class="day">${esc(d)}</div>`; currentDay = d; }
      const isF = sport === "football";
      const mo = isF ? M.football(ev) : M.nba(ev);
      const rows = analyseOdds(ev, mo, isF ? M.footballSel : M.nbaSel);
      const nv = rows.filter(isValue).length;
      const tags = `<div class="mc-tags">${rows.length ? `<span class="tag red">Cuotas Bet365 · Winamax</span>` : `<span class="tag">Sin cuotas aún</span>`}${nv ? `<span class="tag gold">★ ${nv} por encima de la estadística</span>` : ""}</div>`;
      if (isF) {
        html += `<a class="match-card" href="#/f/${encodeURIComponent(ev.id)}/resumen">
          <div class="mc-top"><span class="comp">${esc(leagueName(ev.league))}</span><span>${hour(t)}</span></div>
          <div class="mc-teams"><span>${esc(ev.home.name)}</span><span class="rec"></span><span>${esc(ev.away.name)}</span><span class="rec"></span></div>
          <div class="probbar"><span class="h" style="width:${mo.p1 * 100}%"></span><span class="d" style="width:${mo.px * 100}%"></span><span class="a" style="width:${mo.p2 * 100}%"></span></div>
          <div class="problabels"><span>1 <b>${pct(mo.p1)}</b></span><span>X <b>${pct(mo.px)}</b></span><span>2 <b>${pct(mo.p2)}</b></span></div>${tags}</a>`;
      } else {
        html += `<a class="match-card" href="#/n/${encodeURIComponent(ev.id)}/resumen">
          <div class="mc-top"><span class="comp">NBA</span><span>${hour(t)}</span></div>
          <div class="mc-teams"><span>${esc(ev.away.name)}</span><span class="rec">${esc(ev.away.record || "")}</span>
            <span>@ ${esc(ev.home.name)}</span><span class="rec">${esc(ev.home.record || "")}</span></div>
          <div class="probbar"><span class="a" style="width:${mo.pAway * 100}%"></span><span class="h" style="width:${mo.pHome * 100}%"></span></div>
          <div class="problabels"><span>${esc(ev.away.abbr)} <b>${pct(mo.pAway)}</b></span><span>Total ≈ <b>${Math.round(mo.total)}</b></span><span>${esc(ev.home.abbr)} <b>${pct(mo.pHome)}</b></span></div>${tags}</a>`;
      }
    }
    if (!events.length) html += `<div class="empty">No hay partidos próximos.</div>`;
    view.innerHTML = html;
    view.querySelectorAll(".chip").forEach((c) => c.addEventListener("click", () => { state.league = c.dataset.league; renderHome("football"); }));
  }

  function tabsHtml(base, tabs, active) {
    return `<div class="tabs">${tabs.map(([id, name]) => `<a class="tab${id === active ? " active" : ""}" href="${base}/${id}">${name}</a>`).join("")}</div>`;
  }

  function enterDetail(title) {
    switchEl.hidden = true;
    backBtn.hidden = false;
    titleEl.textContent = title;
  }

  function bindDetails() {
    view.querySelectorAll("details[data-k]").forEach((d) => d.addEventListener("toggle", () => { state.open[d.dataset.k] = d.open; }));
  }

  /* ------------------------------------------------------ ficha FÚTBOL */
  const FB_TABS = [["resumen", "Resumen"], ["graficos", "Gráficos"], ["mercados", "Mercados"], ["jugadores", "Jugadores"],
    ["h2h", "H2H"], ["forma", "Forma"], ["cuotas", "Cuotas"]];

  async function renderFootball(id, tab) {
    const data = await load("football");
    const m = data.matches.find((x) => x.id === id);
    if (!m) { view.innerHTML = `<div class="empty">Partido no encontrado.</div>`; return; }
    enterDetail(`${m.home.name} - ${m.away.name}`);
    const mo = M.football(m);
    const odds = analyseOdds(m, mo, M.footballSel);
    const league = data.leagues.find((l) => l.id === m.league)?.name || "";
    let html = `<div class="hero"><div class="when"><b>${esc(league)}</b> · ${esc(fullDate(m.kickoff))}</div>
      <div class="vs"><div class="team">${esc(m.home.name)}</div><div class="x">VS</div><div class="team">${esc(m.away.name)}</div></div>
      <div class="xg">Goles esperados <b>${num(mo.lh, 2)}</b> – <b>${num(mo.la, 2)}</b></div></div>`;
    html += tabsHtml(`#/f/${encodeURIComponent(id)}`, FB_TABS, tab);
    const L = mo.lam;
    const H = m.home.name, A = m.away.name;

    if (tab === "resumen") {
      html += selectionCard(choosePicks(footballPickCands(m, mo), odds, 4, 2));
      html += `<div class="card"><h3>Resultado</h3>
        ${probRow(`Gana ${esc(H)}`, mo.p1)}${probRow("Empate", mo.px)}${probRow(`Gana ${esc(A)}`, mo.p2)}
        ${probRow("Ambos marcan", mo.btts)}</div>`;
      html += `<div class="card"><h3>Tendencias más claras</h3><div class="hint">Para cada mercado, la línea que la estadística ve más probable (≈70 %).</div>${trends(m, mo).join("")}</div>`;
      html += valueCard(odds);
      html += `<div class="card"><h3>Valores esperados del partido</h3>${duelLegend(H, A)}
        ${duel("Goles", mo.lh, mo.la, 2)}${duel("Córners", L.corners_h, L.corners_a)}${duel("Remates", L.shots_h, L.shots_a)}
        ${duel("A puerta", L.sot_h, L.sot_a)}${duel("Tarjetas", L.cards_h, L.cards_a)}${duel("Faltas", L.fouls_h, L.fouls_a)}
        <div class="hint" style="margin:8px 0 0">Total esperado: ${num(L.goals)} goles · ${num(L.corners)} córners · ${num(L.cards)} tarjetas · ${num(L.sot)} a puerta</div></div>`;
    }

    if (tab === "graficos") {
      const h = m.stats.home, a = m.stats.away;
      html += `<div class="card"><h3>Temporada cara a cara <small>· media por partido</small></h3>${duelLegend(`${H} (casa)`, `${A} (fuera)`)}
        ${duel("Goles a favor", h.goals_for, a.goals_for, 2)}${duel("Goles en contra", h.goals_against, a.goals_against, 2, true)}
        ${duel("Remates", h.shots, a.shots)}${duel("Remates a puerta", h.shots_on, a.shots_on)}
        ${duel("Córners a favor", h.corners_for, a.corners_for)}${duel("Córners en contra", h.corners_against, a.corners_against, 1, true)}
        ${duel("Tarjetas", h.cards, a.cards, 1, true)}${duel("Faltas", h.fouls, a.fouls, 1, true)}${duel("Posesión %", h.possession, a.possession, 0)}
        <div class="hint" style="margin:8px 0 0">↓ = cuanto menos, mejor.</div></div>`;
      for (const side of ["home", "away"]) {
        const f = [...(m.form[side] || [])].reverse();
        if (!f.length) continue;
        html += `<div class="card"><h3>${esc(m[side].name)} <small>· goles en los últimos ${f.length}</small></h3>
          ${sparkPairs(f, "gf", "ga", (x) => `${x.res} ${dm(x.date)}`)}
          <div class="mini-legend"><span><i style="background:var(--accent)"></i>A favor</span><span><i style="background:var(--away)"></i>En contra</span><span>Antiguo → reciente</span></div></div>`;
      }
      html += `<div class="card"><h3>¿Cuántos goles habrá? <small>· esperado ${num(L.goals)}</small></h3>${distChart(L.goals, 0, 6)}</div>`;
      html += `<div class="card"><h3>¿Cuántos córners? <small>· esperado ${num(L.corners)}</small></h3>${distChart(L.corners, Math.max(0, Math.round(L.corners) - 5), Math.round(L.corners) + 5)}</div>`;
      html += `<div class="card"><h3>¿Cuántas tarjetas? <small>· esperado ${num(L.cards)}</small></h3>${distChart(L.cards, 0, 8)}</div>`;
    }

    if (tab === "mercados") {
      const block = (title, key, unit) => {
        const rows = M.FB_LINES[key].map((ln) => {
          const p = M.pOver(ln, L[key]);
          return probRow(`Más de ${line(ln)} ${unit}`, p, `Menos de ${line(ln)}: ${pct(1 - p)} · cuota justa ${fair(p)}`);
        }).join("");
        return `<div class="card"><h3>${title} <small>· esperado ${num(L[key])}</small></h3>${rows}</div>`;
      };
      html += `<div class="card"><h3>Resultado y doble oportunidad</h3>
        ${probRow(`${esc(H)} o empate (1X)`, mo.p1 + mo.px)}${probRow("Sin empate (12)", mo.p1 + mo.p2)}${probRow(`${esc(A)} o empate (X2)`, mo.px + mo.p2)}
        ${probRow("Ambos marcan: Sí", mo.btts)}${probRow("Ambos marcan: No", 1 - mo.btts)}</div>`;
      html += `<div class="card"><h3>Marcadores más probables</h3>${mo.score.map((s) => probRow(s.s, s.p, `cuota justa ${fair(s.p)}`)).join("")}</div>`;
      html += block("Goles", "goals", "goles") + block("Córners", "corners", "córners") + block("Tarjetas", "cards", "tarjetas");
      html += block("Remates a puerta", "sot", "a puerta") + block("Remates totales", "shots", "remates") + block("Faltas", "fouls", "faltas");
    }

    if (tab === "jugadores") {
      for (const side of ["home", "away"]) {
        const list = [...mo.players[side]].sort((a, b) => b.prob.sot1 - a.prob.sot1);
        html += `<div class="card"><h3>${esc(m[side].name)}</h3><div class="hint">Probabilidad en un partido según su media${m.players[side][0]?.basis ? " (como titular)" : ""}. Gráfico: remates en sus últimos 5 partidos; rojo = a puerta.</div>`;
        if (!list.length) html += `<div class="empty">Sin datos suficientes de jugadores.</div>`;
        for (const p of list) {
          const c = (lbl, v) => `<span class="pchip${v >= 0.6 ? " hi" : ""}">${lbl} <b>${pct(v)}</b></span>`;
          const info = p.starts != null ? `${esc(p.pos)} · ${p.starts} tit. / ${p.games} PJ` : `${esc(p.pos)} · ${p.games} PJ`;
          const l5 = [...p.last5].reverse();
          const tot = p.totals ? `Temporada: ${p.totals.goals} goles · ${p.totals.shots} remates (${p.totals.shots_on} a puerta) · ${p.totals.cards} tarjetas` : "";
          const pg = p.per_game ? `<br>Media${p.basis === "titular" ? " como titular" : ""}: ${num(p.per_game.shots)} remates · ${num(p.per_game.shots_on)} a puerta · ${num(p.per_game.fouls)} faltas` : "";
          html += `<div class="player"><div class="pname"><span>${esc(p.name)}</span><small>${info}</small></div>
            <div class="pchips">${c("1+ a puerta", p.prob.sot1)}${c("2+ a puerta", p.prob.sot2)}${c("1+ remate", p.prob.shots1)}${c("2+ remates", p.prob.shots2)}${c("Marca", p.prob.goal)}${c("Tarjeta", p.prob.card)}${c("1+ falta", p.prob.fouls1)}${c("2+ faltas", p.prob.fouls2)}</div>
            ${l5.length ? `<div class="spark" style="height:46px">${(() => { const mx = Math.max(1, ...l5.map((g) => g.shots)); return l5.map((g) => `<div class="col"><div class="pair">
              <i class="dim" style="height:${((g.shots - g.shots_on) / mx) * 100}%;width:40%"></i><i class="gf" style="height:${(g.shots_on / mx) * 100}%;width:40%"></i></div><b>${g.shots_on}/${g.shots}</b></div>`).join(""); })()}</div>` : ""}
            <div class="last5">${tot}${pg}</div></div>`;
        }
        html += `</div>`;
      }
    }

    if (tab === "h2h") {
      if (!m.h2h.length) html += `<div class="card"><div class="empty">No se han enfrentado en las últimas temporadas de esta competición.</div></div>`;
      else {
        const w = { h: 0, a: 0, E: 0 };
        let goals = 0, btts = 0, o25 = 0;
        for (const g of m.h2h) {
          goals += g.hg + g.ag; if (g.hg > 0 && g.ag > 0) btts++; if (g.hg + g.ag > 2.5) o25++;
          if (g.hg === g.ag) w.E++; else if ((g.hg > g.ag ? g.home : g.away) === H) w.h++; else w.a++;
        }
        const n = m.h2h.length;
        html += `<div class="card"><h3>Últimos ${n} enfrentamientos</h3>
          <div class="probbar" style="height:10px"><span class="h" style="width:${(w.h / n) * 100}%"></span><span class="d" style="width:${(w.E / n) * 100}%"></span><span class="a" style="width:${(w.a / n) * 100}%"></span></div>
          <div class="problabels"><span>${esc(H)} <b>${w.h}</b></span><span>Empates <b>${w.E}</b></span><span>${esc(A)} <b>${w.a}</b></span></div>
          <div class="mc-tags" style="margin:10px 0 4px"><span class="tag">${num(goals / n)} goles/partido</span><span class="tag">Ambos marcan ${btts}/${n}</span><span class="tag">+2,5 goles ${o25}/${n}</span></div>
          ${m.h2h.map((g) => `<div class="res-row"><span class="d">${shortDate(g.date)}</span><span>${esc(g.home)} – ${esc(g.away)}</span><span class="s">${g.hg}-${g.ag}</span></div>`).join("")}</div>`;
      }
    }

    if (tab === "forma") {
      for (const side of ["home", "away"]) {
        const f = m.form[side] || [];
        html += `<div class="card"><h3>${esc(m[side].name)} <small>· últimos ${f.length}</small></h3>
          <div class="form">${f.map((r) => `<span class="${r.res}">${r.res}</span>`).join("")}</div>
          ${f.map((r) => `<div class="res-row"><span class="d">${shortDate(r.date)}</span><span>${r.venue === "C" ? "vs" : "en"} ${esc(r.opp)}${r.comp ? ` <small style="color:var(--muted)">· ${esc(r.comp)}</small>` : ""}</span><span class="s">${r.gf}-${r.ga}</span></div>`).join("")}</div>`;
      }
      const h = m.stats.home, a = m.stats.away;
      const row = (lbl, k, lowerBetter) => {
        const hv = h[k], av = a[k];
        const hw = lowerBetter ? hv < av : hv > av;
        return `<tr><td>${lbl}</td><td class="${hw ? "win" : ""}">${num(hv)}</td><td class="${!hw && hv !== av ? "win" : ""}">${num(av)}</td></tr>`;
      };
      html += `<div class="card"><h3>Medias por partido <small>· temporada</small></h3><table class="cmp">
        <tr><th></th><th>${esc(H)}<br>(en casa)</th><th>${esc(A)}<br>(fuera)</th></tr>
        ${row("Goles a favor", "goals_for")}${row("Goles en contra", "goals_against", true)}
        ${row("Córners a favor", "corners_for")}${row("Córners en contra", "corners_against", true)}
        ${row("Remates", "shots")}${row("Remates a puerta", "shots_on")}
        ${row("Tarjetas", "cards", true)}${row("Faltas", "fouls", true)}${row("Posesión %", "possession")}</table>
        <div class="hint" style="margin:8px 0 0">${h.matches} y ${a.matches} partidos analizados.</div></div>`;
    }

    if (tab === "cuotas") html += oddsTab(m, odds, m.odds?.updated, "football");
    view.innerHTML = html;
    bindDetails();
  }

  // Elige, por mercado, la línea/lado con probabilidad más cercana al 70 %
  function trends(m, mo) {
    const L = mo.lam, cands = [];
    const add = (label, p, fam) => { if (p >= 0.55 && p <= 0.93) cands.push({ label, p, fam }); };
    add(`${esc(m.home.name)} o empate (1X)`, mo.p1 + mo.px, "dc");
    add(`${esc(m.away.name)} o empate (X2)`, mo.px + mo.p2, "dc");
    add(`Gana ${esc(m.home.name)}`, mo.p1, "dc");
    add(`Gana ${esc(m.away.name)}`, mo.p2, "dc");
    add("Ambos marcan: Sí", mo.btts, "btts"); add("Ambos marcan: No", 1 - mo.btts, "btts");
    const fams = [["goals", "goles"], ["corners", "córners"], ["cards", "tarjetas"], ["sot", "remates a puerta"], ["fouls", "faltas"]];
    for (const [k, u] of fams) for (const ln of M.FB_LINES[k]) {
      const p = M.pOver(ln, L[k]);
      add(`Más de ${line(ln)} ${u}`, p, k); add(`Menos de ${line(ln)} ${u}`, 1 - p, k);
    }
    const best = new Map();
    for (const c of cands) {
      const cur = best.get(c.fam);
      if (!cur || Math.abs(c.p - 0.7) < Math.abs(cur.p - 0.7)) best.set(c.fam, c);
    }
    const rows = [...best.values()].sort((a, b) => b.p - a.p).map((c) => probRow(c.label, c.p, `cuota justa ${fair(c.p)}`));
    const players = [...mo.players.home, ...mo.players.away].sort((a, b) => b.prob.sot1 - a.prob.sot1).slice(0, 3);
    for (const p of players) rows.push(probRow(`${esc(p.name)}: 1+ remate a puerta`, p.prob.sot1, `cuota justa ${fair(p.prob.sot1)}`));
    return rows;
  }

  /* --------------------------------------------------------- ficha NBA */
  const NBA_TABS = [["resumen", "Resumen"], ["graficos", "Gráficos"], ["jugadores", "Jugadores"], ["h2h", "H2H"], ["forma", "Forma"], ["cuotas", "Cuotas"]];
  const NBA_STAT = { pts: "Puntos", reb: "Rebotes", ast: "Asistencias", fg3m: "Triples" };

  async function renderNba(id, tab) {
    const data = await load("nba");
    const g = data.games.find((x) => x.id === id);
    if (!g) { view.innerHTML = `<div class="empty">Partido no encontrado.</div>`; return; }
    enterDetail(`${g.away.abbr} @ ${g.home.abbr}`);
    const mo = M.nba(g);
    const odds = analyseOdds(g, mo, M.nbaSel);
    let html = `<div class="hero"><div class="when"><b>NBA</b> · ${esc(fullDate(g.tipoff))}</div>
      <div class="vs"><div class="team">${esc(g.away.name)}<br><small class="rec">${esc(g.away.record)}</small></div><div class="x">@</div>
      <div class="team">${esc(g.home.name)}<br><small class="rec">${esc(g.home.record)}</small></div></div>
      <div class="xg">Marcador esperado <b>${Math.round(mo.ea)}</b> – <b>${Math.round(mo.eh)}</b></div></div>`;
    html += tabsHtml(`#/n/${encodeURIComponent(id)}`, NBA_TABS, tab);
    // línea de la casa para cada prop de jugador (si hay cuotas)
    const propLine = (name, k) => {
      const mk = { pts: "player_pts", reb: "player_reb", ast: "player_ast", fg3m: "player_3pm" }[k];
      const r = (g.odds?.selections || []).find((s) => s.market === mk && s.player === name);
      return r ? r.line : null;
    };

    if (tab === "resumen") {
      html += selectionCard(choosePicks(nbaPickCands(g, mo), odds, 2, 3));
      const tl = Math.round(mo.total) + 0.5;
      html += `<div class="card"><h3>Ganador</h3>${probRow(`Gana ${esc(g.away.name)}`, mo.pAway)}${probRow(`Gana ${esc(g.home.name)}`, mo.pHome)}</div>`;
      html += `<div class="card"><h3>Puntos totales <small>· esperado ${Math.round(mo.total)}</small></h3>
        ${[-10, -5, 0, 5, 10].map((d) => { const l = tl + d; const p = M.normOver(l, mo.total, 18); return probRow(`Más de ${line(l)} puntos`, p, `Menos: ${pct(1 - p)} · cuota justa ${fair(p)}`); }).join("")}</div>`;
      html += valueCard(odds);
      const props = [...mo.players.home, ...mo.players.away].flatMap((p) => ["pts", "reb", "ast", "fg3m"].map((k) => ({ p, k, ...p.props[k] })))
        .filter((x) => x.over >= 0.55 && x.over <= 0.9).sort((a, b) => b.over - a.over).slice(0, 6);
      html += `<div class="card"><h3>Props de jugador más claras</h3>${props.map((x) => probRow(`${esc(x.p.name)}: más de ${line(x.line)} ${NBA_STAT[x.k].toLowerCase()}`, x.over, `Media ${num(x.avg)} · cuota justa ${fair(x.over)}`)).join("")}</div>`;
    }

    if (tab === "graficos") {
      html += `<div class="card"><h3>Medias cara a cara</h3>${duelLegend(g.away.name, g.home.name)}
        ${duel("Puntos a favor", g.stats.away.pts_for, g.stats.home.pts_for)}${duel("Puntos en contra", g.stats.away.pts_against, g.stats.home.pts_against, 1, true)}
        ${duel("Esperado hoy", mo.ea, mo.eh, 0)}</div>`;
      for (const side of ["away", "home"]) {
        const f = [...(g.form[side] || [])].reverse();
        if (!f.length) continue;
        html += `<div class="card"><h3>${esc(g[side].name)} <small>· últimos ${f.length}</small></h3>
          ${sparkPairs(f, "pf", "pa", (x) => `${x.res} ${esc(x.opp)}`)}
          <div class="mini-legend"><span><i style="background:var(--accent)"></i>Puntos a favor</span><span><i style="background:var(--away)"></i>En contra</span></div></div>`;
      }
    }

    if (tab === "jugadores") {
      for (const side of ["away", "home"]) {
        html += `<div class="card"><h3>${esc(g[side].name)}</h3><div class="hint">Probabilidad de superar la línea (la de la casa si existe). Gráfico: puntos en los últimos 5; línea amarilla = línea de la casa.</div>`;
        for (const p of mo.players[side]) {
          const c = (k) => {
            const x = p.props[k];
            const bl = propLine(p.name, k);
            const ln = bl ?? x.line;
            const pr = bl != null ? (k === "fg3m" ? M.pOver(bl, x.avg) : M.normOver(bl, x.avg, x.sd)) : x.over;
            return `<span class="pchip${pr >= 0.6 ? " hi" : ""}">${NBA_STAT[k]} +${line(ln)}${bl != null ? "*" : ""} <b>${pct(pr)}</b></span>`;
          };
          const l5 = [...p.last5].reverse();
          html += `<div class="player"><div class="pname"><span>${esc(p.name)}</span><small>${num(p.avg.min)} min</small></div>
            <div class="pchips">${c("pts")}${c("reb")}${c("ast")}${c("fg3m")}</div>
            ${sparkSingle(l5.map((x) => x.pts), l5.map((x) => x.pts), propLine(p.name, "pts"), (v) => propLine(p.name, "pts") != null && v < propLine(p.name, "pts"))}
            <div class="last5">Medias: ${num(p.avg.pts)} pts · ${num(p.avg.reb)} reb · ${num(p.avg.ast)} ast · ${num(p.avg.fg3m)} triples</div></div>`;
        }
        html += `<div class="hint" style="margin:6px 0 0">* línea de la casa.</div></div>`;
      }
    }

    if (tab === "h2h") {
      html += g.h2h.length ? `<div class="card"><h3>Últimos enfrentamientos</h3>
        ${g.h2h.map((x) => `<div class="res-row"><span class="d">${shortDate(x.date)}</span><span>${esc(x.away)} @ ${esc(x.home)}</span><span class="s">${x.ap}-${x.hp}</span></div>`).join("")}</div>`
        : `<div class="card"><div class="empty">Sin enfrentamientos recientes.</div></div>`;
    }

    if (tab === "forma") {
      for (const side of ["away", "home"]) {
        const f = g.form[side];
        html += `<div class="card"><h3>${esc(g[side].name)} <small>· últimos ${f.length}</small></h3>
          <div class="form">${f.map((r) => `<span class="${r.res}">${r.res}</span>`).join("")}</div>
          ${f.map((r) => `<div class="res-row"><span class="d">${shortDate(r.date)}</span><span>${r.venue === "C" ? "vs" : "en"} ${esc(r.opp)}</span><span class="s">${r.pf}-${r.pa}</span></div>`).join("")}</div>`;
      }
    }

    if (tab === "cuotas") html += oddsTab(g, odds, g.odds?.updated, "nba");
    view.innerHTML = html;
    bindDetails();
  }

  /* -------------------------------------------------------------- rutas */
  async function route() {
    const parts = (location.hash || "#/football").slice(2).split("/").map(decodeURIComponent);
    try {
      if (parts[0] === "f" && parts[1]) await renderFootball(parts[1], parts[2] || "resumen");
      else if (parts[0] === "n" && parts[1]) await renderNba(parts[1], parts[2] || "resumen");
      else if (parts[0] === "sel") await renderSelection(parts[1] === "nba" ? "nba" : "football");
      else await renderHome(parts[0] === "nba" ? "nba" : "football");
    } catch (e) {
      console.error(e);
      view.innerHTML = `<div class="empty">Ha ocurrido un error: ${esc(e.message)}</div>`;
    }
  }

  let lastPath = "";
  window.addEventListener("hashchange", () => {
    const path = location.hash.split("/").slice(0, 3).join("/");
    if (path !== lastPath) window.scrollTo(0, 0);
    lastPath = path;
    route();
  });
  switchEl.addEventListener("click", (e) => { const b = e.target.closest("button"); if (b) location.hash = `#/${b.dataset.sport}`; });
  backBtn.addEventListener("click", () => { location.hash = state.lastList; });
  refreshBtn.addEventListener("click", async () => {
    refreshBtn.classList.add("spin");
    try { await Promise.all([load("football", true), load("nba", true)]); } catch (e) { /* sin conexión */ }
    refreshBtn.classList.remove("spin");
    route();
  });

  if ("serviceWorker" in navigator) {
    navigator.serviceWorker.register("sw.js", { updateViaCache: "none" }).then((r) => r.update()).catch(() => {});
  }
  route();
})();
