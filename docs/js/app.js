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

  const state = { data: { football: null, nba: null }, league: "all", lastList: "#/football" };

  /* ----------------------------------------------------------- utilidades */
  const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const pct = (p) => (p == null ? "—" : `${Math.round(p * 100)}%`);
  const fair = (p) => (p > 0 ? (1 / p).toFixed(2) : "—");
  const num = (x, d = 1) => (x == null ? "—" : Number(x).toFixed(d).replace(".", ","));
  const line = (x) => String(x).replace(".", ",");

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

  function probRow(label, p, sub, hi) {
    const w = Math.max(0, Math.min(100, (p || 0) * 100));
    return `<div class="prow${hi || p >= 0.65 ? " hi" : ""}">
      <div class="lbl">${label}${sub ? `<small>${sub}</small>` : ""}</div>
      <div class="pct">${pct(p)}</div>
      <div class="bar"><i style="width:${w}%"></i></div></div>`;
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
    if (data.demo) h += `<div class="banner">⚠️ <b>Datos de ejemplo.</b> Los partidos y números son inventados para probar la app. Se sustituirán por datos reales en el siguiente paso.</div>`;
    const upd = data.generated_at || state.meta?.updated_at;
    if (upd) h += `<div class="meta">Datos actualizados: ${esc(fullDate(upd))}${state.meta?.checked_at ? ` · revisado ${esc(hour(state.meta.checked_at))}` : ""}</div>`;
    return h;
  }

  /* ------------------------------------------------------ etiquetas cuotas */
  function selLabel(s, ev) {
    const H = ev.home.name, A = ev.away.name;
    const ln = s.line != null ? line(s.line) : "";
    const ou = s.sel === "over" ? "Más de" : "Menos de";
    switch (s.market) {
      case "1x2": return { 1: `Gana ${H}`, X: "Empate", 2: `Gana ${A}` }[s.sel];
      case "dc": return `Doble oportunidad ${s.sel}`;
      case "goals": return `${ou} ${ln} goles`;
      case "btts": return `Ambos marcan: ${s.sel === "yes" ? "Sí" : "No"}`;
      case "corners": return `${ou} ${ln} córners`;
      case "cards": return `${ou} ${ln} tarjetas`;
      case "sot": return `${ou} ${ln} remates a puerta`;
      case "fouls": return `${ou} ${ln} faltas`;
      case "shots": return `${ou} ${ln} remates`;
      case "player_sot": return `${s.player}: ${Math.round((s.line ?? 0.5) + 0.5)}+ a puerta`;
      case "player_shots": return `${s.player}: ${Math.round((s.line ?? 0.5) + 0.5)}+ remates`;
      case "player_fouls": return `${s.player}: ${Math.round((s.line ?? 0.5) + 0.5)}+ faltas`;
      case "player_goal": return `${s.player}: marca`;
      case "player_card": return `${s.player}: tarjeta`;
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
    player_goal: "Jugador: marca", player_card: "Jugador: tarjeta", ml: "Ganador", total: "Puntos totales",
    spread: "Hándicap", player_pts: "Jugador: puntos", player_reb: "Jugador: rebotes",
    player_ast: "Jugador: asistencias", player_3pm: "Jugador: triples",
  };

  // Enriquece cada selección con prob. del modelo, mejor cuota y valor
  function analyseOdds(ev, model, selFn) {
    const out = [];
    for (const s of ev.odds?.selections || []) {
      const p = selFn(model, s);
      const books = { bet365: s.bet365, winamax: s.winamax };
      const prices = Object.values(books).filter((x) => x);
      const best = prices.length ? Math.max(...prices) : null;
      const value = p != null && best ? p * best - 1 : null;
      out.push({ ...s, p, best, value, label: selLabel(s, ev) });
    }
    return out;
  }

  function oddsTable(rows, updated) {
    if (!rows.length) return `<div class="card"><div class="empty">Todavía no hay cuotas para este partido.</div></div>`;
    const ORDER = ["1x2", "dc", "btts", "goals", "corners", "cards", "shots", "sot", "fouls", "player_goal", "player_sot",
      "player_shots", "player_card", "player_fouls", "ml", "spread", "total", "player_pts", "player_reb", "player_ast", "player_3pm"];
    rows = [...rows].sort((a, b) => (ORDER.indexOf(a.market) - ORDER.indexOf(b.market)) ||
      String(a.player || "").localeCompare(String(b.player || "")) || ((a.line ?? 0) - (b.line ?? 0)) ||
      String(a.sel).localeCompare(String(b.sel)));
    const groups = new Map();
    for (const r of rows) {
      const k = r.market;
      if (!groups.has(k)) groups.set(k, []);
      groups.get(k).push(r);
    }
    let html = `<div class="card"><div class="hint">
      <b>Modelo</b> = probabilidad según la estadística. Resaltada la cuota más alta de cada línea.
      <span class="badge">+X%</span> = la cuota paga al menos un 5 % más de lo que indica la estadística (el modelo no conoce bajas ni alineaciones).</div>
      <div class="legend"><span>Cuota justa = 1 ÷ prob. del modelo</span>${updated ? `<span>Cuotas de ${esc(fullDate(updated))}</span>` : ""}</div></div>`;
    for (const [k, list] of groups) {
      html += `<div class="card"><h3>${esc(GROUP_NAMES[k] || k)}</h3>
        <div class="odds-row head"><div></div><div class="c">Modelo</div><div class="c">Bet365</div><div class="c">Winamax</div></div>`;
      for (const r of list) {
        const cell = (v) => {
          if (!v) return `<div class="odd na">—</div>`;
          return `<div class="odd${v === r.best && (r.bet365 !== r.winamax || !r.winamax || !r.bet365) ? " best" : ""}">${v.toFixed(2)}</div>`;
        };
        const badge = r.value != null && r.value >= 0.05 ? `<span class="badge">+${Math.round(r.value * 100)}%</span>` : "";
        html += `<div class="odds-row"><div>${esc(r.label)}${badge}</div><div class="c">${pct(r.p)}</div>${cell(r.bet365)}${cell(r.winamax)}</div>`;
      }
      html += `</div>`;
    }
    return html;
  }

  function valueCard(rows) {
    const v = rows.filter((r) => r.value != null && r.value >= 0.05 && r.p >= 0.25 && r.p <= 0.9).sort((a, b) => b.value - a.value).slice(0, 5);
    if (!v.length) return "";
    return `<div class="card"><h3>Cuotas por encima de la estadística</h3>
      <div class="hint">La mejor cuota paga más de lo que marca el modelo. El modelo solo ve medias de la temporada: no conoce bajas, alineaciones ni rotaciones, que suelen explicar las diferencias grandes. No significa que vaya a salir.</div>
      ${v.map((r) => probRow(`${esc(r.label)}<span class="badge">+${Math.round(r.value * 100)}%</span>`, r.p,
        `Mejor cuota ${r.best.toFixed(2)} · cuota justa ${fair(r.p)}`)).join("")}</div>`;
  }

  /* ------------------------------------------------------------ portada */
  async function renderHome(sport) {
    document.body.classList.toggle("nba", sport === "nba");
    switchEl.hidden = false;
    backBtn.hidden = true;
    titleEl.textContent = "Match Stats";
    switchEl.querySelectorAll("button").forEach((b) => b.classList.toggle("active", b.dataset.sport === sport));
    state.lastList = `#/${sport}`;
    view.innerHTML = `<div class="empty">Cargando…</div>`;
    let data;
    try { data = await load(sport); } catch (e) {
      view.innerHTML = `<div class="empty">No se han podido cargar los datos (${esc(e.message)}).<br>Comprueba la conexión y pulsa ⟳.</div>`;
      return;
    }
    let html = header(data);
    let events;
    if (sport === "football") {
      const chips = [{ id: "all", name: "Todas" }, ...data.leagues];
      html += `<div class="chips">${chips.map((l) => `<button class="chip${state.league === l.id ? " active" : ""}" data-league="${l.id}">${esc(l.name)}</button>`).join("")}</div>`;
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
      if (sport === "football") {
        const mo = M.football(ev);
        html += `<a class="match-card" href="#/f/${encodeURIComponent(ev.id)}/resumen">
          <div class="mc-top"><span>${esc(leagueName(ev.league))}</span><span>${hour(t)}</span></div>
          <div class="mc-teams"><span>${esc(ev.home.name)}</span><span class="rec"></span><span>${esc(ev.away.name)}</span><span class="rec"></span></div>
          <div class="probbar"><span class="h" style="width:${mo.p1 * 100}%"></span><span class="d" style="width:${mo.px * 100}%"></span><span class="a" style="width:${mo.p2 * 100}%"></span></div>
          <div class="problabels"><span>1 <b>${pct(mo.p1)}</b></span><span>X <b>${pct(mo.px)}</b></span><span>2 <b>${pct(mo.p2)}</b></span></div></a>`;
      } else {
        const mo = M.nba(ev);
        html += `<a class="match-card" href="#/n/${encodeURIComponent(ev.id)}/resumen">
          <div class="mc-top"><span>NBA</span><span>${hour(t)}</span></div>
          <div class="mc-teams"><span>${esc(ev.away.name)}</span><span class="rec">${esc(ev.away.record || "")}</span>
            <span>@ ${esc(ev.home.name)}</span><span class="rec">${esc(ev.home.record || "")}</span></div>
          <div class="probbar"><span class="a" style="width:${mo.pAway * 100}%"></span><span class="h" style="width:${mo.pHome * 100}%"></span></div>
          <div class="problabels"><span>${esc(ev.away.abbr)} <b>${pct(mo.pAway)}</b></span><span>Total ≈ <b>${Math.round(mo.total)}</b></span><span>${esc(ev.home.abbr)} <b>${pct(mo.pHome)}</b></span></div></a>`;
      }
    }
    if (!events.length) html += `<div class="empty">No hay partidos próximos.</div>`;
    view.innerHTML = html;
    view.querySelectorAll(".chip").forEach((c) => c.addEventListener("click", () => { state.league = c.dataset.league; renderHome("football"); }));
  }

  function tabsHtml(base, tabs, active) {
    return `<div class="tabs">${tabs.map(([id, name]) => `<a class="tab${id === active ? " active" : ""}" href="${base}/${id}">${name}</a>`).join("")}</div>`;
  }

  function enterDetail(sport, title) {
    document.body.classList.toggle("nba", sport === "nba");
    switchEl.hidden = true;
    backBtn.hidden = false;
    titleEl.textContent = title;
  }

  /* ------------------------------------------------------ ficha FÚTBOL */
  const FB_TABS = [["resumen", "Resumen"], ["mercados", "Mercados"], ["jugadores", "Jugadores"], ["h2h", "H2H"], ["forma", "Forma"], ["cuotas", "Cuotas"]];

  async function renderFootball(id, tab) {
    const data = await load("football");
    const m = data.matches.find((x) => x.id === id);
    if (!m) { view.innerHTML = `<div class="empty">Partido no encontrado.</div>`; return; }
    enterDetail("football", `${m.home.name} - ${m.away.name}`);
    const mo = M.football(m);
    const odds = analyseOdds(m, mo, M.footballSel);
    const league = data.leagues.find((l) => l.id === m.league)?.name || "";
    let html = "";
    html += `<div class="hero"><div class="when">${esc(league)} · ${esc(fullDate(m.kickoff))}</div>
      <div class="vs"><div class="team">${esc(m.home.name)}</div><div class="x">vs</div><div class="team">${esc(m.away.name)}</div></div>
      <div class="xg">Goles esperados <b>${num(mo.lh, 2)}</b> – <b>${num(mo.la, 2)}</b></div></div>`;
    html += tabsHtml(`#/f/${encodeURIComponent(id)}`, FB_TABS, tab);

    const L = mo.lam;
    if (tab === "resumen") {
      html += `<div class="card"><h3>Resultado</h3>
        ${probRow(`Gana ${esc(m.home.name)}`, mo.p1)}${probRow("Empate", mo.px)}${probRow(`Gana ${esc(m.away.name)}`, mo.p2)}
        ${probRow("Ambos marcan", mo.btts)}</div>`;
      html += `<div class="card"><h3>Tendencias más claras</h3><div class="hint">Para cada mercado, la línea que la estadística ve más probable (≈70%).</div>${trends(m, mo).join("")}</div>`;
      html += valueCard(odds);
      html += `<div class="card"><h3>Valores esperados</h3><table class="cmp">
        <tr><th></th><th>${esc(m.home.name)}</th><th>${esc(m.away.name)}</th><th>Total</th></tr>
        <tr><td>Goles</td><td>${num(mo.lh)}</td><td>${num(mo.la)}</td><td>${num(L.goals)}</td></tr>
        <tr><td>Córners</td><td>${num(L.corners_h)}</td><td>${num(L.corners_a)}</td><td>${num(L.corners)}</td></tr>
        <tr><td>Tarjetas</td><td>${num(L.cards_h)}</td><td>${num(L.cards_a)}</td><td>${num(L.cards)}</td></tr>
        <tr><td>Remates</td><td>${num(L.shots_h)}</td><td>${num(L.shots_a)}</td><td>${num(L.shots)}</td></tr>
        <tr><td>A puerta</td><td>${num(L.sot_h)}</td><td>${num(L.sot_a)}</td><td>${num(L.sot)}</td></tr>
        <tr><td>Faltas</td><td>${num(L.fouls_h)}</td><td>${num(L.fouls_a)}</td><td>${num(L.fouls)}</td></tr></table></div>`;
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
        ${probRow("1X", mo.p1 + mo.px)}${probRow("12", mo.p1 + mo.p2)}${probRow("X2", mo.px + mo.p2)}
        ${probRow("Ambos marcan: Sí", mo.btts)}${probRow("Ambos marcan: No", 1 - mo.btts)}</div>`;
      html += `<div class="card"><h3>Marcadores más probables</h3>${mo.score.map((s) => probRow(s.s, s.p, `cuota justa ${fair(s.p)}`)).join("")}</div>`;
      html += block("Goles", "goals", "goles") + block("Córners", "corners", "córners") + block("Tarjetas", "cards", "tarjetas");
      html += block("Remates a puerta", "sot", "a puerta") + block("Remates totales", "shots", "remates") + block("Faltas", "fouls", "faltas");
    }

    if (tab === "jugadores") {
      for (const side of ["home", "away"]) {
        const list = [...mo.players[side]].sort((a, b) => b.prob.sot1 - a.prob.sot1);
        html += `<div class="card"><h3>${esc(m[side].name)}</h3><div class="hint">Probabilidad en un partido según su media por partido${m.players[side][0]?.basis ? " (como titular)" : ""}.</div>`;
        if (!list.length) html += `<div class="empty">Sin datos suficientes de jugadores.</div>`;
        for (const p of list) {
          const c = (lbl, v) => `<span class="pchip${v >= 0.6 ? " hi" : ""}">${lbl} <b>${pct(v)}</b></span>`;
          const l5 = (k) => p.last5.map((g) => g[k]).join(" · ");
          const info = p.starts != null ? `${esc(p.pos)} · ${p.starts} tit. / ${p.games} PJ` : `${esc(p.pos)} · ${p.avg_minutes}' · ${p.games} PJ`;
          const tot = p.totals ? `<br>Temporada: ${p.totals.goals} goles · ${p.totals.shots} remates (${p.totals.shots_on} a puerta) · ${p.totals.cards} tarjetas` : "";
          const pg = p.per_game ? `<br>Media${p.basis === "titular" ? " como titular" : ""}: ${num(p.per_game.shots)} remates · ${num(p.per_game.shots_on)} a puerta · ${num(p.per_game.fouls)} faltas` : "";
          html += `<div class="player"><div class="pname"><span>${esc(p.name)}</span><small>${info}</small></div>
            <div class="pchips">${c("1+ a puerta", p.prob.sot1)}${c("2+ a puerta", p.prob.sot2)}${c("1+ remate", p.prob.shots1)}${c("2+ remates", p.prob.shots2)}${c("Marca", p.prob.goal)}${c("Tarjeta", p.prob.card)}${c("1+ falta", p.prob.fouls1)}${c("2+ faltas", p.prob.fouls2)}</div>
            <div class="last5">Últimos 5 · a puerta: ${l5("shots_on")} · remates: ${l5("shots")} · faltas: ${l5("fouls")}${pg}${tot}</div></div>`;
        }
        html += `</div>`;
      }
    }

    if (tab === "h2h") {
      const w = { [m.home.name]: 0, [m.away.name]: 0, E: 0 };
      let goals = 0;
      for (const g of m.h2h) {
        goals += g.hg + g.ag;
        if (g.hg === g.ag) w.E++; else w[g.hg > g.ag ? g.home : g.away]++;
      }
      html += `<div class="card"><h3>Últimos ${m.h2h.length} enfrentamientos</h3>
        <table class="cmp"><tr><th>${esc(m.home.name)}</th><th>Empates</th><th>${esc(m.away.name)}</th><th>Goles/partido</th></tr>
        <tr><td style="text-align:center">${w[m.home.name]}</td><td>${w.E}</td><td>${w[m.away.name]}</td><td>${num(goals / (m.h2h.length || 1))}</td></tr></table>
        ${m.h2h.map((g) => `<div class="res-row"><span class="d">${shortDate(g.date)}</span><span>${esc(g.home)} – ${esc(g.away)}</span><span class="s">${g.hg}-${g.ag}</span></div>`).join("")}</div>`;
    }

    if (tab === "forma") {
      for (const side of ["home", "away"]) {
        const f = m.form[side];
        html += `<div class="card"><h3>${esc(m[side].name)} <small>· últimos ${f.length}</small></h3>
          <div class="form">${f.map((r) => `<span class="${r.res}">${r.res}</span>`).join("")}</div>
          ${f.map((r) => `<div class="res-row"><span class="d">${shortDate(r.date)}</span><span>${r.venue === "C" ? "vs" : "en"} ${esc(r.opp)}</span><span class="s">${r.gf}-${r.ga}</span></div>`).join("")}</div>`;
      }
      const h = m.stats.home, a = m.stats.away;
      const row = (lbl, k, lowerBetter) => {
        const hv = h[k], av = a[k];
        const hw = lowerBetter ? hv < av : hv > av;
        return `<tr><td>${lbl}</td><td class="${hw ? "win" : ""}">${num(hv)}</td><td class="${!hw && hv !== av ? "win" : ""}">${num(av)}</td></tr>`;
      };
      html += `<div class="card"><h3>Medias por partido <small>· temporada</small></h3><table class="cmp">
        <tr><th></th><th>${esc(m.home.name)}<br>(en casa)</th><th>${esc(m.away.name)}<br>(fuera)</th></tr>
        ${row("Goles a favor", "goals_for")}${row("Goles en contra", "goals_against", true)}
        ${row("Córners a favor", "corners_for")}${row("Córners en contra", "corners_against", true)}
        ${row("Remates", "shots")}${row("Remates a puerta", "shots_on")}
        ${row("Tarjetas", "cards", true)}${row("Faltas", "fouls", true)}${row("Posesión %", "possession")}</table></div>`;
    }

    if (tab === "cuotas") html += oddsTable(odds, m.odds?.updated);
    view.innerHTML = html;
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
  const NBA_TABS = [["resumen", "Resumen"], ["jugadores", "Jugadores"], ["h2h", "H2H"], ["forma", "Forma"], ["cuotas", "Cuotas"]];
  const NBA_STAT = { pts: "Puntos", reb: "Rebotes", ast: "Asistencias", fg3m: "Triples" };

  async function renderNba(id, tab) {
    const data = await load("nba");
    const g = data.games.find((x) => x.id === id);
    if (!g) { view.innerHTML = `<div class="empty">Partido no encontrado.</div>`; return; }
    enterDetail("nba", `${g.away.abbr} @ ${g.home.abbr}`);
    const mo = M.nba(g);
    const odds = analyseOdds(g, mo, M.nbaSel);
    let html = "";
    html += `<div class="hero"><div class="when">NBA · ${esc(fullDate(g.tipoff))}</div>
      <div class="vs"><div class="team">${esc(g.away.name)}<br><small class="rec">${esc(g.away.record)}</small></div><div class="x">@</div>
      <div class="team">${esc(g.home.name)}<br><small class="rec">${esc(g.home.record)}</small></div></div>
      <div class="xg">Marcador esperado <b>${Math.round(mo.ea)}</b> – <b>${Math.round(mo.eh)}</b></div></div>`;
    html += tabsHtml(`#/n/${encodeURIComponent(id)}`, NBA_TABS, tab);

    if (tab === "resumen") {
      const tl = Math.round(mo.total) + 0.5;
      html += `<div class="card"><h3>Ganador</h3>${probRow(`Gana ${esc(g.away.name)}`, mo.pAway)}${probRow(`Gana ${esc(g.home.name)}`, mo.pHome)}</div>`;
      html += `<div class="card"><h3>Puntos totales <small>· esperado ${Math.round(mo.total)}</small></h3>
        ${[-10, -5, 0, 5, 10].map((d) => { const l = tl + d; const p = M.normOver(l, mo.total, 18); return probRow(`Más de ${line(l)} puntos`, p, `Menos: ${pct(1 - p)} · cuota justa ${fair(p)}`); }).join("")}</div>`;
      html += valueCard(odds);
      const props = [...mo.players.home, ...mo.players.away].flatMap((p) => ["pts", "reb", "ast", "fg3m"].map((k) => ({ p, k, ...p.props[k] })))
        .filter((x) => x.over >= 0.55 && x.over <= 0.9).sort((a, b) => b.over - a.over).slice(0, 6);
      html += `<div class="card"><h3>Props de jugador más claras</h3>${props.map((x) => probRow(`${esc(x.p.name)}: más de ${line(x.line)} ${NBA_STAT[x.k].toLowerCase()}`, x.over, `Media ${num(x.avg)} · cuota justa ${fair(x.over)}`)).join("")}</div>`;
    }

    if (tab === "jugadores") {
      for (const side of ["away", "home"]) {
        html += `<div class="card"><h3>${esc(g[side].name)}</h3><div class="hint">Probabilidad de superar la línea indicada (media ± variación reciente).</div>`;
        for (const p of mo.players[side]) {
          const c = (k) => { const x = p.props[k]; return `<span class="pchip${x.over >= 0.6 ? " hi" : ""}">${NBA_STAT[k]} +${line(x.line)} <b>${pct(x.over)}</b></span>`; };
          html += `<div class="player"><div class="pname"><span>${esc(p.name)}</span><small>${num(p.avg.min)} min</small></div>
            <div class="pchips">${c("pts")}${c("reb")}${c("ast")}${c("fg3m")}</div>
            <div class="last5">Medias: ${num(p.avg.pts)} pts · ${num(p.avg.reb)} reb · ${num(p.avg.ast)} ast · ${num(p.avg.fg3m)} triples<br>
            Últimos 5 (pts): ${p.last5.map((x) => x.pts).join(" · ")}</div></div>`;
        }
        html += `</div>`;
      }
    }

    if (tab === "h2h") {
      html += `<div class="card"><h3>Últimos enfrentamientos</h3>
        ${g.h2h.map((x) => `<div class="res-row"><span class="d">${shortDate(x.date)}</span><span>${esc(x.away)} @ ${esc(x.home)}</span><span class="s">${x.ap}-${x.hp}</span></div>`).join("")}</div>`;
    }

    if (tab === "forma") {
      for (const side of ["away", "home"]) {
        const f = g.form[side];
        html += `<div class="card"><h3>${esc(g[side].name)} <small>· últimos ${f.length}</small></h3>
          <div class="form">${f.map((r) => `<span class="${r.res}">${r.res}</span>`).join("")}</div>
          ${f.map((r) => `<div class="res-row"><span class="d">${shortDate(r.date)}</span><span>${r.venue === "C" ? "vs" : "en"} ${esc(r.opp)}</span><span class="s">${r.pf}-${r.pa}</span></div>`).join("")}</div>`;
      }
      html += `<div class="card"><h3>Medias por partido</h3><table class="cmp">
        <tr><th></th><th>${esc(g.away.abbr)}</th><th>${esc(g.home.abbr)}</th></tr>
        <tr><td>Puntos a favor</td><td>${num(g.stats.away.pts_for)}</td><td>${num(g.stats.home.pts_for)}</td></tr>
        <tr><td>Puntos en contra</td><td>${num(g.stats.away.pts_against)}</td><td>${num(g.stats.home.pts_against)}</td></tr></table></div>`;
    }

    if (tab === "cuotas") html += oddsTable(odds, g.odds?.updated);
    view.innerHTML = html;
  }

  /* -------------------------------------------------------------- rutas */
  async function route() {
    const parts = (location.hash || "#/football").slice(2).split("/").map(decodeURIComponent);
    try {
      if (parts[0] === "f" && parts[1]) await renderFootball(parts[1], parts[2] || "resumen");
      else if (parts[0] === "n" && parts[1]) await renderNba(parts[1], parts[2] || "resumen");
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

  if ("serviceWorker" in navigator) navigator.serviceWorker.register("sw.js").catch(() => {});
  route();
})();
