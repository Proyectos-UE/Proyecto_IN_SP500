// Interfaz sin frameworks; conserva las rutas y el contrato HTTP de la API.
// La página separa datos, estado de la interfaz y funciones de renderizado.
const $ = (id) => document.getElementById(id);
const POR_PAGINA = 10;
// Traducción visual de los sectores. El filtro sigue usando el valor original.
const SECTORES = {
  "Basic Materials": "Materiales básicos",
  "Communication Services": "Servicios de comunicación",
  "Consumer Cyclical": "Consumo cíclico",
  "Consumer Defensive": "Consumo defensivo",
  Energy: "Energía",
  "Financial Services": "Servicios financieros",
  Healthcare: "Salud",
  Industrials: "Industria",
  "Real Estate": "Inmobiliario",
  Technology: "Tecnología",
  Utilities: "Servicios públicos",
};
// Estado de la aplicación. Los campos _trend* se añaden a cada empresa para
// conservar la tendencia cargada y evitar peticiones repetidas.
let empresas = [],
  filtradas = [],
  pagina = 0,
  seleccionado = null,
  preciosActuales = [],
  comparado = null,
  preciosComparados = [],
  orden = { campo: "ticker", direccion: 1 },
  favoritos = new Set(
    JSON.parse(localStorage.getItem("sp500-favoritos") || "[]"),
  ),
  peticion = 0,
  peticionTendencias = 0,
  rangoActual = "initial",
  chartMode = "area",
  actualizando = false;
const EXPLICACIONES_KPI = {
  close: {
    titulo: "Último cierre",
    texto:
      "Es el precio de cierre de la última sesión disponible dentro del periodo. No es una cotización en tiempo real ni una orden de compra.",
  },
  "market-cap": {
    titulo: "Capitalización",
    texto:
      "Estima el valor total de mercado de la empresa: acciones en circulación multiplicadas por su precio. El dato procede de los fundamentales del dataset.",
  },
  pe: {
    titulo: "PER histórico",
    texto:
      "Relaciona el precio de la acción con el beneficio por acción. Un PER alto puede reflejar expectativas de crecimiento; siempre conviene compararlo con empresas del mismo sector.",
  },
  change: {
    titulo: "Variación del periodo",
    texto:
      "Mide el cambio porcentual entre el primer y el último cierre del periodo visible: (último cierre ÷ primer cierre − 1) × 100.",
  },
};
// Formateadores comunes para números y fechas del dataset.
const numero = (v, d = 2) =>
  v == null || !Number.isFinite(Number(v))
    ? "—"
    : new Intl.NumberFormat("es-ES", {
        minimumFractionDigits: d,
        maximumFractionDigits: d,
      }).format(Number(v));
const fecha = (s) => {
  if (!s) return "—";
  const [y, m, d] = s.slice(0, 10).split("-");
  return `${d}/${m}/${y}`;
};
function mensaje(texto = "", error = false) {
  $("mensaje").textContent = texto;
  $("mensaje").hidden = !texto;
  $("mensaje").classList.toggle("error", error);
}
// Todas las peticiones incluyen el origen exigido por la API y un tiempo
// máximo para que la interfaz no quede bloqueada si el backend no responde.
async function api(path) {
  const c = new AbortController(),
    t = setTimeout(() => c.abort(), 20000);
  try {
    const r = await fetch(path, {
      headers: { "x-origen": "web" },
      signal: c.signal,
      cache: "no-store",
    });
    if (!r.ok)
      throw Error(
        {
          404: "Empresa no encontrada.",
          422: "Parámetros de consulta inválidos.",
          503: "API sin datos disponibles o no pudo registrar la petición.",
        }[r.status] || `Error de API (${r.status}).`,
      );
    return await r.json();
  } catch (e) {
    if (e.name === "AbortError")
      throw Error("La API tarda demasiado en responder.");
    if (e instanceof TypeError) throw Error("No se pudo conectar con la API.");
    throw e;
  } finally {
    clearTimeout(t);
  }
}
function cell(row, text, cls = "") {
  const td = document.createElement("td");
  td.textContent = text;
  td.className = cls;
  row.append(td);
  return td;
}
// Muestra una carga provisional mientras se consulta el catálogo o el detalle.
function showSkeleton() {
  document
    .querySelectorAll(".kpi dd,.kpi small")
    .forEach((e) => e.classList.add("skeleton"));
  $("grafico").setAttribute("hidden", "");
  const b = $("tabla-empresas");
  b.replaceChildren();
  for (let i = 0; i < 7; i++) {
    const tr = document.createElement("tr");
    tr.className = "skeleton-row";
    const td = cell(tr, "Cargando…");
    td.colSpan = 7;
    b.append(tr);
  }
}
function clearSkeleton() {
  document
    .querySelectorAll(".skeleton")
    .forEach((e) => e.classList.remove("skeleton"));
}
// Aplica búsqueda, sector, favoritos y ordenación antes de mostrar la página.
function filter({ cargarTendencias = true } = {}) {
  const q = $("busqueda").value.trim().toLowerCase(),
    s = $("selector-sector").value;
  filtradas = empresas.filter(
    (e) =>
      `${e.ticker} ${e.name || ""}`.toLowerCase().includes(q) &&
      (!s || e.sector === s),
  );
  const val = (e) =>
    ({
      ticker: e.ticker,
      name: e.name || "",
      sector: e.sector || "",
      price: e.current_price ?? -Infinity,
      change: e._change ?? -Infinity,
    })[orden.campo];
  filtradas.sort((a, b) => {
    const fav =
      Number(favoritos.has(b.ticker)) - Number(favoritos.has(a.ticker));
    if (fav) return fav;
    return (
      String(val(a)).localeCompare(String(val(b)), "es", { numeric: true }) *
      orden.direccion
    );
  });
  pagina = 0;
  renderRows({ cargarTendencias });
}
// Dibuja una mini-gráfica SVG con la serie de cierres de una empresa.
function appendSparkline(td, values, cargando = false) {
  if (cargando) {
    td.textContent = "…";
    td.classList.add("tendencia-cargando");
    return;
  }
  if (values.length < 2) {
    td.textContent = "—";
    return;
  }
  const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  svg.setAttribute("class", "mini");
  svg.setAttribute("viewBox", "0 0 64 24");
  svg.setAttribute("role", "img");
  svg.setAttribute("aria-label", "Tendencia reciente");
  const lo = Math.min(...values),
    hi = Math.max(...values),
    span = hi - lo || 1,
    line = document.createElementNS("http://www.w3.org/2000/svg", "polyline");
  line.setAttribute("fill", "none");
  line.setAttribute(
    "stroke",
    values.at(-1) >= values[0] ? "#087653" : "#bd493f",
  );
  line.setAttribute("stroke-width", "2");
  line.setAttribute(
    "points",
    values
      .map(
        (v, i) =>
          `${(i * 64) / (values.length - 1)},${21 - ((v - lo) / span) * 18}`,
      )
      .join(" "),
  );
  svg.append(line);
  td.append(svg);
}
// Renderiza las empresas visibles y conecta sus botones de selección y favoritos.
function renderRows({ cargarTendencias = true } = {}) {
  const body = $("tabla-empresas");
  body.replaceChildren();
  const start = pagina * POR_PAGINA;
  for (const e of filtradas.slice(start, start + POR_PAGINA)) {
    const tr = document.createElement("tr");
    if (e.ticker === seleccionado) tr.classList.add("fila-activa");
    const ticker = document.createElement("button");
    ticker.className = "ticker";
    ticker.textContent = e.ticker;
    ticker.setAttribute("aria-label", `Ver ${e.name || e.ticker}`);
    ticker.setAttribute("aria-pressed", String(e.ticker === seleccionado));
    ticker.onclick = () => selectCompany(e.ticker);
    cell(tr, "").append(ticker);
    cell(tr, e.name || "No disponible", "company-name");
    cell(tr, SECTORES[e.sector] || e.sector || "Sin sector");
    cell(
      tr,
      e.current_price == null ? "—" : numero(e.current_price),
      "numeric",
    );
    cell(
      tr,
      e._change == null
        ? "—"
        : `${e._change >= 0 ? "+" : ""}${numero(e._change)}%`,
      `numeric ${e._change > 0 ? "positive" : e._change < 0 ? "negative" : ""}`,
    );
    appendSparkline(cell(tr, ""), e._spark || [], e._trendLoading);
    const star = document.createElement("button");
    star.className = `fav ${favoritos.has(e.ticker) ? "active" : ""}`;
    star.textContent = favoritos.has(e.ticker) ? "★" : "☆";
    star.setAttribute(
      "aria-label",
      favoritos.has(e.ticker)
        ? `Quitar ${e.ticker} de favoritos`
        : `Añadir ${e.ticker} a favoritos`,
    );
    star.onclick = () => toggleFav(e.ticker);
    cell(tr, "").append(star);
    body.append(tr);
  }
  if (!filtradas.length) {
    const tr = document.createElement("tr");
    cell(tr, "No hay coincidencias.").colSpan = 7;
    body.append(tr);
  }
  const pages = Math.ceil(filtradas.length / POR_PAGINA);
  $("total-empresas").textContent = `${filtradas.length} empresas`;
  $("pagina").textContent = `Página ${pages ? pagina + 1 : 0} de ${pages}`;
  $("anterior").disabled = pagina === 0;
  $("siguiente").disabled = pagina + 1 >= pages;
  if (cargarTendencias) cargarTendenciasVisibles();
}
// Usa los mismos parámetros para el gráfico principal y las mini-gráficas.
// Máx utiliza el límite superior permitido por la API.
function parametrosPeriodo() {
  const from = $("desde").value,
    to = $("hasta").value,
    limit = rangoActual === "MAX" || from || to ? "5000" : "30",
    params = new URLSearchParams({ limit });
  if (from) params.set("start", from);
  if (to) params.set("end", to);
  return params;
}
// Evita reutilizar una tendencia calculada para otro periodo.
function clavePeriodo() {
  return `${rangoActual}|${$("desde").value}|${$("hasta").value}`;
}
// Bloquea las fechas durante una selección y las habilita al cargar el detalle.
function activarFechas(activar) {
  ["desde", "hasta", "aplicar"].forEach((id) => ($(id).disabled = !activar));
}
// Solicita en paralelo el histórico de las empresas visibles.
async function cargarTendenciasVisibles() {
  const visibles = filtradas.slice(
    pagina * POR_PAGINA,
    pagina * POR_PAGINA + POR_PAGINA,
  );
  if (!visibles.length) return;
  const clave = clavePeriodo(),
    request = ++peticionTendencias;
  visibles.forEach((empresa) => {
    empresa._trendLoading = empresa._trendKey !== clave;
  });
  renderRows({ cargarTendencias: false });
  await Promise.all(
    visibles.map(async (empresa) => {
      if (empresa._trendKey === clave) return;
      try {
        const respuesta = await api(
          `/v1/companies/${encodeURIComponent(empresa.ticker)}/prices?${parametrosPeriodo()}`,
        );
        const precios = respuesta.prices || [];
        empresa._spark = precios.map((precio) => precio.close);
        empresa._change =
          precios.length > 1
            ? (precios.at(-1).close / precios[0].close - 1) * 100
            : null;
        empresa._trendKey = clave;
        empresa._trendError = false;
      } catch {
        empresa._spark = [];
        empresa._change = null;
        empresa._trendError = true;
        empresa._trendKey = clave;
      } finally {
        empresa._trendLoading = false;
      }
    }),
  );
  if (request === peticionTendencias) renderRows({ cargarTendencias: false });
}
// Alterna un favorito y lo persiste en el navegador.
function toggleFav(t) {
  favoritos.has(t) ? favoritos.delete(t) : favoritos.add(t);
  localStorage.setItem("sp500-favoritos", JSON.stringify([...favoritos]));
  filter();
}
// Limpia el detalle cuando una consulta falla o no devuelve sesiones.
function emptyPrices(msg) {
  preciosActuales = [];
  $("mensaje-precios").textContent = msg;
  $("grafico").replaceChildren();
  $("grafico").setAttribute("hidden", "");
  $("tabla-precios").innerHTML = `<tr><td colspan="4">${msg}</td></tr>`;
  $("exportar-csv").disabled = true;
  $("numero-precios").textContent = "";
  $("ultimo-cierre").textContent = "—";
  $("variacion").textContent = "—";
  $("var-contexto").textContent = "—";
  $("kpi-variacion").classList.remove("positive", "negative");
}
// Carga los fundamentales y, en paralelo, los precios de la empresa y las
// tendencias visibles de la tabla.
async function selectCompany(t) {
  seleccionado = t;
  comparado = null;
  preciosComparados = [];
  $("comparador").hidden = true;
  $("desde").value = "";
  $("hasta").value = "";
  rangoActual = "initial";
  document
    .querySelectorAll("[data-range]")
    .forEach((b) => b.classList.remove("active"));
  $("ticker-empresa").textContent = t;
  $("nombre-empresa").textContent = "Cargando…";
  activarFechas(false);
  showSkeleton();
  const req = ++peticion;
  try {
    const c = await api(`/v1/companies/${encodeURIComponent(t)}`);
    if (req !== peticion) return;
    $("nombre-empresa").textContent = c.name || t;
    $("descripcion-empresa").textContent = [
      SECTORES[c.sector] || c.sector,
      c.industry,
      c.country,
    ]
      .filter(Boolean)
      .join(" · ");
    $("capitalizacion").textContent =
      c.market_cap == null
        ? "—"
        : new Intl.NumberFormat("es-ES", {
            notation: "compact",
            maximumFractionDigits: 2,
          }).format(c.market_cap);
    $("cap-contexto").textContent = "Valor de mercado reportado";
    $("per").textContent = numero(c.trailing_pe);
    $("per-contexto").textContent =
      c.trailing_pe == null ? "No disponible" : "Veces beneficio por acción";
    $("fecha-datos").textContent =
      `Ficha descargada: ${fecha(c.updated_at)}. Datos no intradía.`;
    $("comparar").disabled = false;
    activarFechas(true);
    await Promise.all([loadPrices(), cargarTendenciasVisibles()]);
    if (req === peticion) renderRows();
  } catch (e) {
    if (req === peticion) {
      clearSkeleton();
      emptyPrices(e.message);
      mensaje(e.message, true);
    }
  }
}
// Actualiza KPI, tabla, gráfico y la mini-gráfica de la empresa seleccionada.
async function loadPrices() {
  if (!seleccionado) return;
  const from = $("desde").value,
    to = $("hasta").value;
  if (from && to && from > to) {
    $("mensaje-precios").textContent =
      "La fecha inicial debe ser anterior a la final.";
    return;
  }
  const req = ++peticion;
  $("mensaje-precios").textContent = "Cargando gráfico…";
  $("grafico").removeAttribute("hidden");
  $("grafico").innerHTML =
    '<rect class="skeleton-chart" x="0" y="0" width="760" height="300"/>';
  $("tabla-precios").innerHTML = "";
  try {
    const params = parametrosPeriodo();
    const r = await api(
      `/v1/companies/${encodeURIComponent(seleccionado)}/prices?${params}`,
    );
    if (req !== peticion) return;
    preciosActuales = r.prices;
    const e = empresas.find((x) => x.ticker === seleccionado);
    renderKPIs();
    renderHistory();
    drawChart();
    if (e) {
      e._spark = preciosActuales.map((p) => p.close);
      e._change =
        preciosActuales.length > 1
          ? (preciosActuales.at(-1).close / preciosActuales[0].close - 1) * 100
          : null;
      e._trendKey = clavePeriodo();
      e._trendLoading = false;
      renderRows({ cargarTendencias: false });
    }
    if (comparado) await loadCompare();
  } catch (err) {
    if (req === peticion) emptyPrices(err.message);
  }
}
// Los KPI respetan siempre el primer y último cierre del periodo visible.
function renderKPIs() {
  clearSkeleton();
  if (!preciosActuales.length) {
    emptyPrices("No hay precios disponibles en este periodo.");
    return;
  }
  const first = preciosActuales[0],
    last = preciosActuales.at(-1),
    abs = last.close - first.close,
    pct = first.close ? (abs / first.close) * 100 : null;
  $("ultimo-cierre").textContent = numero(last.close);
  $("cierre-contexto").textContent = `Último dato: ${fecha(last.date)}`;
  $("variacion").textContent =
    pct == null ? "—" : `${pct >= 0 ? "+" : ""}${numero(pct)}%`;
  $("var-contexto").textContent =
    `${abs >= 0 ? "+" : ""}${numero(abs)} USD desde ${fecha(first.date)}`;
  $("kpi-variacion").classList.toggle("positive", pct >= 0);
  $("kpi-variacion").classList.toggle("negative", pct < 0);
  $("mensaje-precios").textContent =
    `${preciosActuales.length} sesiones · ${fecha(first.date)} — ${fecha(last.date)}`;
  $("numero-precios").textContent = `(${preciosActuales.length})`;
}
// Muestra la tabla en orden descendente y calcula la variación diaria.
function renderHistory() {
  const b = $("tabla-precios");
  b.replaceChildren();
  for (let i = preciosActuales.length - 1; i >= 0; i--) {
    const p = preciosActuales[i],
      prev = preciosActuales[i - 1],
      tr = document.createElement("tr");
    cell(tr, fecha(p.date));
    cell(tr, numero(p.close), "numeric");
    cell(
      tr,
      prev
        ? `${p.close >= prev.close ? "+" : ""}${numero((p.close / prev.close - 1) * 100)}%`
        : "—",
      "numeric",
    );
    cell(tr, numero(p.volume, 0), "numeric");
    b.append(tr);
  }
  $("exportar-csv").disabled = !preciosActuales.length;
}
// Dibuja el gráfico SVG sin librerías externas: área, línea o velas OHLC.
function drawChart() {
  const svg = $("grafico");
  svg.replaceChildren();
  const ns = "http://www.w3.org/2000/svg",
    add = (tag, attrs = {}, text = "") => {
      const n = document.createElementNS(ns, tag);
      for (const [k, v] of Object.entries(attrs)) n.setAttribute(k, v);
      n.textContent = text;
      svg.append(n);
      return n;
    };
  const W = 760,
    L = 68,
    R = 18,
    T = 24,
    priceBottom = 286,
    vals = preciosActuales.map((p) => p.close),
    maximos = preciosActuales.map((p) => p.high ?? p.close),
    minimos = preciosActuales.map((p) => p.low ?? p.close),
    lo = Math.min(...(chartMode === "candles" ? minimos : vals)),
    hi = Math.max(...(chartMode === "candles" ? maximos : vals)),
    pad = (hi - lo) * 0.1 || Math.max(hi * 0.01, 1),
    y0 = lo - pad,
    y1 = hi + pad,
    t0 = Date.parse(preciosActuales[0].date),
    t1 = Date.parse(preciosActuales.at(-1).date) || t0,
    x = (t) =>
      t1 === t0
        ? (W - L - R) / 2 + L
        : L + ((t - t0) / (t1 - t0)) * (W - L - R),
    // La escala se adapta al rango visible para hacer legibles sus variaciones.
    y = (v) => priceBottom - ((v - y0) / (y1 - y0)) * (priceBottom - T),
    positive = vals.at(-1) >= vals[0],
    color = positive ? "#087653" : "#c64f47";
  if (chartMode === "area") {
    const defs = add("defs");
    defs.innerHTML = `<linearGradient id="areaFill" x1="0" x2="0" y1="0" y2="1"><stop offset="0%" stop-color="${color}" stop-opacity=".22"/><stop offset="100%" stop-color="${color}" stop-opacity=".01"/></linearGradient>`;
  }
  for (let i = 0; i < 4; i++) {
    const v = y0 + ((y1 - y0) * i) / 3,
      yy = y(v);
    add("line", { x1: L, x2: W - R, y1: yy, y2: yy, stroke: "#e3e9ea" });
    add(
      "text",
      {
        x: L - 8,
        y: yy + 4,
        "text-anchor": "end",
        fill: "#465a62",
        "font-size": 11,
      },
      numero(v),
    );
  }
  const pts = preciosActuales
      .map((p) => `${x(Date.parse(p.date))},${y(p.close)}`)
      .join(" "),
    area = `${L},${priceBottom} ${pts} ${x(t1)},${priceBottom}`;
  if (chartMode === "area") {
    add("polygon", { points: area, fill: "url(#areaFill)" });
  }
  add("line", {
    x1: L,
    x2: W - R,
    y1: y(vals[0]),
    y2: y(vals[0]),
    stroke: "#7b898d",
    "stroke-dasharray": "5 4",
  });
  if (chartMode !== "candles") {
    add("polyline", {
      points: pts,
      fill: "none",
      stroke: color,
      "stroke-width": 2.7,
      "stroke-linejoin": "round",
    });
  } else {
    preciosActuales.forEach((precio, i) => {
      const xx = x(Date.parse(precio.date)),
        open = precio.open ?? precio.close,
        close = precio.close,
        high = precio.high ?? Math.max(open, close),
        low = precio.low ?? Math.min(open, close),
        ancho = Math.max(2, ((W - L - R) / preciosActuales.length) * 0.55),
        alcista = close >= open,
        cuerpoY = Math.min(y(open), y(close)),
        cuerpoH = Math.max(1.5, Math.abs(y(close) - y(open)));
      add("line", {
        x1: xx,
        x2: xx,
        y1: y(high),
        y2: y(low),
        stroke: alcista ? "#087653" : "#c64f47",
        "stroke-width": 1.4,
      });
      add("rect", {
        x: xx - ancho / 2,
        y: cuerpoY,
        width: ancho,
        height: cuerpoH,
        fill: alcista ? "#087653" : "#c64f47",
        rx: 1,
      });
    });
  }
  if (comparado && preciosComparados.length > 1) {
    const base = preciosComparados[0].close,
      map = new Map(
        preciosComparados.map((p) => [p.date, (p.close / base - 1) * 100]),
      );
    const shared = preciosActuales.filter((p) => map.has(p.date));
    if (shared.length > 1) {
      const norm = shared.map((p) => map.get(p.date)),
        nlo = Math.min(0, ...norm),
        nhi = Math.max(0, ...norm),
        ny = (v) =>
          priceBottom - ((v - nlo) / (nhi - nlo || 1)) * (priceBottom - T);
      add("polyline", {
        points: shared
          .map((p) => `${x(Date.parse(p.date))},${ny(map.get(p.date))}`)
          .join(" "),
        fill: "none",
        stroke: "#5679b7",
        "stroke-width": 2,
        "stroke-dasharray": "6 3",
      });
    }
  }
  const max = Math.max(...vals),
    min = Math.min(...vals),
    imax = vals.indexOf(max),
    imin = vals.indexOf(min);
  for (const [i, v, label] of [
    [imax, max, "Máx"],
    [imin, min, "Mín"],
  ]) {
    add("circle", {
      cx: x(Date.parse(preciosActuales[i].date)),
      cy: y(v),
      r: 4,
      fill: color,
      stroke: "white",
      "stroke-width": 2,
    });
    add(
      "text",
      {
        x: x(Date.parse(preciosActuales[i].date)) + 6,
        y: y(v) - 7,
        fill: "#354b52",
        "font-size": 10,
      },
      `${label} ${numero(v)}`,
    );
  }
  const baseY = y(vals[0]);
  add(
    "text",
    {
      x: W - R,
      y: baseY - 5,
      "text-anchor": "end",
      fill: "#465a62",
      "font-size": 10,
    },
    "Precio inicial",
  );
  const step = (W - L - R) / Math.max(1, preciosActuales.length);
  preciosActuales.forEach((p, i) => {
    const xx = x(Date.parse(p.date));
    const hit = add("rect", {
      x: xx - step / 2,
      y: T,
      width: Math.max(4, step),
      height: priceBottom - T,
      "data-index": i,
      fill: "transparent",
      class: "hit",
    });
    hit.addEventListener("pointerenter", () => showTooltip(i));
    hit.addEventListener("pointermove", (ev) => positionTooltip(ev));
    hit.addEventListener("pointerleave", () => ($("tooltip").hidden = true));
  });
  add(
    "text",
    { x: L, y: priceBottom + 38, fill: "#465a62", "font-size": 10 },
    fecha(preciosActuales[0].date),
  );
  add(
    "text",
    {
      x: W - R,
      y: priceBottom + 38,
      "text-anchor": "end",
      fill: "#465a62",
      "font-size": 10,
    },
    fecha(preciosActuales.at(-1).date),
  );
  svg.setAttribute(
    "aria-label",
    `Precio de ${seleccionado}; curva ${positive ? "positiva" : "negativa"}${comparado ? `, comparación normalizada con ${comparado}` : ""}`,
  );
  svg.removeAttribute("hidden");
}
// El tooltip funciona como una regla de medición: muestra fecha, cierre,
// variación diaria y, en velas, los valores OHLC.
function showTooltip(i) {
  const p = preciosActuales[i],
    prev = preciosActuales[i - 1],
    d = prev ? (p.close / prev.close - 1) * 100 : null;
  const detalle =
    chartMode === "candles"
      ? `A ${numero(p.open)} · Máx ${numero(p.high)} · Mín ${numero(p.low)} · C ${numero(p.close)}`
      : `Cierre $${numero(p.close)}`;
  $("tooltip").textContent =
    `${fecha(p.date)} · ${detalle} · Día ${d == null ? "—" : `${d >= 0 ? "+" : ""}${numero(d)}%`} · Vol. ${numero(p.volume, 0)}`;
  $("tooltip").hidden = false;
}
// Mantiene el tooltip junto al punto sobre el que se mueve el cursor.
function positionTooltip(ev) {
  const r = $("grafico").getBoundingClientRect();
  $("tooltip").style.left = `${Math.max(0, ev.clientX - r.left + 8)}px`;
  $("tooltip").style.top = `${Math.max(0, ev.clientY - r.top - 40)}px`;
}
// Carga la serie comparada con el mismo rango y la dibuja normalizada.
async function loadCompare() {
  if (!comparado) return;
  try {
    const params = new URLSearchParams({ limit: "5000" });
    if ($("desde").value) params.set("start", $("desde").value);
    if ($("hasta").value) params.set("end", $("hasta").value);
    const r = await api(
      `/v1/companies/${encodeURIComponent(comparado)}/prices?${params}`,
    );
    preciosComparados = r.prices;
    drawChart();
  } catch (e) {
    $("mensaje-precios").textContent += ` Comparación: ${e.message}`;
  }
}
// Convierte los botones de rango en fechas que entiende la API.
function setRange(code) {
  if (!preciosActuales.length) return;
  const end = preciosActuales.at(-1).date,
    d = new Date(`${end}T12:00:00Z`);
  if (code === "MAX" || code === "30") {
    $("desde").value = "";
    $("hasta").value = "";
  } else {
    if (code === "1S") d.setUTCDate(d.getUTCDate() - 7);
    if (code === "1M") d.setUTCMonth(d.getUTCMonth() - 1);
    if (code === "3M") d.setUTCMonth(d.getUTCMonth() - 3);
    if (code === "6M") d.setUTCMonth(d.getUTCMonth() - 6);
    if (code === "1A") d.setUTCFullYear(d.getUTCFullYear() - 1);
    if (code === "YTD") {
      d.setUTCDate(1);
      d.setUTCMonth(0);
    }
    $("desde").value = d.toISOString().slice(0, 10);
    $("hasta").value = end;
  }
  rangoActual = code;
  document
    .querySelectorAll("[data-range]")
    .forEach((b) => b.classList.toggle("active", b.dataset.range === code));
  Promise.all([loadPrices(), cargarTendenciasVisibles()]);
}
// Exporta exactamente el periodo visible, sin incluir la serie comparada.
function exportCSV() {
  if (!preciosActuales.length) return;
  const rows = [
    ["fecha", "ticker", "cierre_usd", "variacion_diaria_pct", "volumen"],
  ];
  preciosActuales.forEach((p, i) => {
    const prev = preciosActuales[i - 1],
      change = prev ? (p.close / prev.close - 1) * 100 : "";
    rows.push([p.date, seleccionado, p.close, change, p.volume ?? ""]);
  });
  const csv =
      "\ufeff" +
      rows
        .map((row) =>
          row.map((v) => `"${String(v).replaceAll('"', '""')}"`).join(","),
        )
        .join("\r\n"),
    url = URL.createObjectURL(
      new Blob([csv], { type: "text/csv;charset=utf-8" }),
    ),
    a = document.createElement("a");
  a.href = url;
  a.download = `${seleccionado}_precios.csv`;
  a.click();
  URL.revokeObjectURL(url);
}
// Carga salud, sectores y catálogo por lotes de 100 empresas.
async function iniciar() {
  if (actualizando) return;
  actualizando = true;
  $("estado-api").textContent = "Actualizando catálogo…";
  showSkeleton();
  mensaje("Cargando empresas…");
  try {
    const health = await api("/health");
    if (!health.data_loaded)
      throw Error("API disponible, pero no hay datos cargados.");
    $("version").textContent = health.data_version
      ? `Versión: ${health.data_version}`
      : "Versión: CSV sin versionar";
    const sectors = await api("/v1/sectors");
    let catalog = [];
    for (let offset = 0; ; offset += 100) {
      const part = await api(`/v1/companies?limit=100&offset=${offset}`);
      catalog.push(...part);
      if (part.length < 100) break;
    }
    empresas = catalog.sort((a, b) => a.ticker.localeCompare(b.ticker));
    const s = $("selector-sector");
    s.replaceChildren(new Option("Todos los sectores", ""));
    sectors.forEach((x) =>
      s.add(
        new Option(
          `${SECTORES[x.sector] || x.sector} (${x.companies})`,
          x.sector,
        ),
      ),
    );
    $("busqueda").disabled = false;
    s.disabled = false;
    $("estado-api").textContent =
      `API conectada · ${empresas.length} empresas disponibles`;
    mensaje();
    actualizando = false;
    filter({ cargarTendencias: false });
    if (empresas.length)
      await selectCompany(
        seleccionado && empresas.some((e) => e.ticker === seleccionado)
          ? seleccionado
          : filtradas[0]?.ticker,
      );
  } catch (e) {
    empresas = [];
    filtradas = [];
    renderRows();
    $("estado-api").textContent = "Datos no disponibles";
    mensaje(e.message, true);
    clearSkeleton();
  } finally {
    actualizando = false;
  }
}

// Explicaciones accesibles por clic, Enter o barra espaciadora sobre cada KPI.
function mostrarExplicacionKPI(kpi) {
  const explicacion = EXPLICACIONES_KPI[kpi];
  if (!explicacion) return;
  $("kpi-explicacion").innerHTML =
    `<strong>${explicacion.titulo}</strong><span>${explicacion.texto}</span>`;
  document
    .querySelectorAll(".kpi")
    .forEach((tarjeta) =>
      tarjeta.classList.toggle("seleccionado", tarjeta.dataset.kpi === kpi),
    );
}
// Cambia la representación sin volver a consultar la API.
function cambiarModoGrafico(modo) {
  chartMode = modo;
  const nombres = {
    area: "Área de cierre",
    line: "Línea de cierre",
    candles: "Velas OHLC",
  };
  $("chart-mode-description").textContent = nombres[modo];
  document
    .querySelectorAll("[data-chart-mode]")
    .forEach((boton) =>
      boton.classList.toggle("active", boton.dataset.chartMode === modo),
    );
  if (preciosActuales.length) drawChart();
}

// Eventos de los KPI y del selector de visualización.
document.querySelectorAll("[data-kpi]").forEach((tarjeta) => {
  tarjeta.addEventListener("click", () =>
    mostrarExplicacionKPI(tarjeta.dataset.kpi),
  );
  tarjeta.addEventListener("keydown", (event) => {
    if (event.key === "Enter" || event.key === " ") {
      event.preventDefault();
      mostrarExplicacionKPI(tarjeta.dataset.kpi);
    }
  });
});
document.querySelectorAll("[data-chart-mode]").forEach((boton) => {
  boton.addEventListener("click", () =>
    cambiarModoGrafico(boton.dataset.chartMode),
  );
});

// Eventos de búsqueda, ordenación, paginación, rangos, comparación y descarga.
document.querySelectorAll(".orden").forEach(
  (b) =>
    (b.onclick = () => {
      const f = b.dataset.sort;
      orden = { campo: f, direccion: orden.campo === f ? -orden.direccion : 1 };
      document
        .querySelectorAll(".orden span")
        .forEach((s) => (s.textContent = ""));
      b.querySelector("span").textContent = orden.direccion === 1 ? " ↑" : " ↓";
      filter();
    }),
);
$("busqueda").oninput = filter;
$("selector-sector").onchange = filter;
$("anterior").onclick = () => {
  pagina--;
  renderRows();
};
$("siguiente").onclick = () => {
  pagina++;
  renderRows();
};
$("formulario-fechas").onsubmit = (e) => {
  e.preventDefault();
  document
    .querySelectorAll("[data-range]")
    .forEach((b) => b.classList.remove("active"));
  rangoActual = "custom";
  Promise.all([loadPrices(), cargarTendenciasVisibles()]);
};
document
  .querySelectorAll("[data-range]")
  .forEach((b) => (b.onclick = () => setRange(b.dataset.range)));
$("comparar").onclick = () => {
  $("comparador").hidden = false;
  const s = $("selector-comparacion");
  s.replaceChildren(
    ...empresas
      .filter((e) => e.ticker !== seleccionado)
      .map((e) => new Option(`${e.ticker} · ${e.name || ""}`, e.ticker)),
  );
  comparado = s.value;
  loadCompare();
};
$("selector-comparacion").onchange = (e) => {
  comparado = e.target.value;
  loadCompare();
};
$("quitar-comparacion").onclick = () => {
  comparado = null;
  preciosComparados = [];
  $("comparador").hidden = true;
  drawChart();
};
$("exportar-csv").onclick = exportCSV;
iniciar();
