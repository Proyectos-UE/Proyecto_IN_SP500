// Interfaz sin frameworks. La API y esta página se sirven desde el mismo dominio.
const elemento = (id) => document.getElementById(id);
const POR_PAGINA = 10;
let empresas = [];
let filtradas = [];
let pagina = 0;
let tickerSeleccionado = null;
let peticionDetalle = 0; // Evita que una respuesta antigua sustituya la selección nueva.
let actualizando = false;

const numero = (valor, decimales = 2) => valor == null || !Number.isFinite(valor)
  ? "—"
  : new Intl.NumberFormat("es-ES", { maximumFractionDigits: decimales, minimumFractionDigits: decimales }).format(valor);

function fecha(valor) {
  if (!valor) return "—";
  const [anio, mes, dia] = valor.slice(0, 10).split("-");
  return `${dia}/${mes}/${anio}`;
}

function mostrarMensaje(texto = "", error = false) {
  elemento("mensaje").textContent = texto;
  elemento("mensaje").hidden = !texto;
  elemento("mensaje").classList.toggle("error", error);
}

async function consultarAPI(ruta) {
  const control = new AbortController();
  const temporizador = setTimeout(() => control.abort(), 20000);
  try {
    const respuesta = await fetch(ruta, {
      headers: { "x-origen": "web" },
      signal: control.signal,
      cache: "no-store"
    });
    if (!respuesta.ok) {
      const errores = {
        404: "No se encuentra la empresa seleccionada.",
        422: "Revisa los parámetros de la consulta.",
        503: "La API no puede servir los datos. Comprueba la ingesta y la base de eventos."
      };
      throw new Error(errores[respuesta.status] || `Error de la API (${respuesta.status}).`);
    }
    return await respuesta.json();
  } catch (error) {
    if (error.name === "AbortError") throw new Error("La API tarda demasiado en responder. Vuelve a intentarlo.");
    if (error instanceof TypeError) throw new Error("No se pudo conectar con la API. Comprueba que está arrancada.");
    throw error;
  } finally {
    clearTimeout(temporizador);
  }
}

// Los datos de la API se insertan como texto, nunca como HTML.
function celda(fila, texto) {
  const td = document.createElement("td");
  td.textContent = texto;
  fila.append(td);
  return td;
}

function filaVacia(id, texto) {
  const cuerpo = elemento(id);
  cuerpo.replaceChildren();
  const fila = document.createElement("tr");
  celda(fila, texto).colSpan = 3;
  cuerpo.append(fila);
}

function filtrarEmpresas() {
  const busqueda = elemento("busqueda").value.trim().toLowerCase();
  const sector = elemento("selector-sector").value;
  filtradas = empresas.filter((empresa) => {
    const coincideTexto = `${empresa.ticker} ${empresa.name || ""}`.toLowerCase().includes(busqueda);
    return coincideTexto && (!sector || empresa.sector === sector);
  });
  pagina = 0;
  mostrarEmpresas();
}

function mostrarEmpresas() {
  const cuerpo = elemento("tabla-empresas");
  cuerpo.replaceChildren();
  const inicio = pagina * POR_PAGINA;
  for (const empresa of filtradas.slice(inicio, inicio + POR_PAGINA)) {
    const fila = document.createElement("tr");
    fila.classList.toggle("seleccionada", empresa.ticker === tickerSeleccionado);
    const boton = document.createElement("button");
    boton.type = "button";
    boton.className = "ticker";
    boton.textContent = empresa.ticker;
    boton.disabled = actualizando;
    boton.setAttribute("aria-label", `Ver ${empresa.name || empresa.ticker}`);
    boton.setAttribute("aria-pressed", String(empresa.ticker === tickerSeleccionado));
    boton.addEventListener("click", () => seleccionarEmpresa(empresa.ticker));
    celda(fila, "").append(boton);
    celda(fila, empresa.name || "No disponible");
    celda(fila, empresa.sector || "Sin sector");
    cuerpo.append(fila);
  }
  if (!filtradas.length) filaVacia("tabla-empresas", "No hay empresas que coincidan con el filtro.");
  const paginas = Math.ceil(filtradas.length / POR_PAGINA);
  elemento("total-empresas").textContent = `${filtradas.length} ${filtradas.length === 1 ? "empresa" : "empresas"}`;
  elemento("pagina").textContent = `Página ${paginas ? pagina + 1 : 0} de ${paginas}`;
  elemento("anterior").disabled = actualizando || pagina === 0;
  elemento("siguiente").disabled = actualizando || pagina + 1 >= paginas;
}

function activarFechas(activar) {
  for (const id of ["desde", "hasta", "aplicar", "restablecer"]) elemento(id).disabled = !activar;
}

function limpiarPrecios(texto) {
  elemento("ultimo-cierre").textContent = "—";
  elemento("variacion").textContent = "—";
  elemento("variacion").className = "";
  elemento("grafico").setAttribute("hidden", "");
  elemento("grafico").replaceChildren();
  elemento("numero-precios").textContent = "";
  elemento("mensaje-precios").textContent = texto;
  filaVacia("tabla-precios", texto);
}

async function seleccionarEmpresa(ticker) {
  tickerSeleccionado = ticker;
  const peticion = ++peticionDetalle;
  elemento("desde").value = "";
  elemento("hasta").value = "";
  elemento("ticker-empresa").textContent = ticker;
  elemento("nombre-empresa").textContent = "Cargando empresa…";
  elemento("descripcion-empresa").textContent = "";
  elemento("capitalizacion").textContent = "—";
  elemento("per").textContent = "—";
  elemento("fecha-datos").textContent = "Los datos no son cotizaciones en tiempo real.";
  activarFechas(false);
  limpiarPrecios("Cargando precios…");
  mostrarEmpresas();
  try {
    const empresa = await consultarAPI(`/v1/companies/${encodeURIComponent(ticker)}`);
    if (peticion !== peticionDetalle) return;
    elemento("nombre-empresa").textContent = empresa.name || ticker;
    elemento("descripcion-empresa").textContent = [empresa.sector, empresa.industry, empresa.country].filter(Boolean).join(" · ");
    elemento("capitalizacion").textContent = empresa.market_cap == null ? "—" :
      new Intl.NumberFormat("es-ES", { notation: "compact", maximumFractionDigits: 2 }).format(empresa.market_cap);
    elemento("per").textContent = numero(empresa.trailing_pe);
    elemento("fecha-datos").textContent = `Ficha descargada: ${fecha(empresa.updated_at)}. Precios no disponibles en tiempo real.`;
    await cargarPrecios();
  } catch (error) {
    if (peticion !== peticionDetalle) return;
    elemento("nombre-empresa").textContent = "No se pudo cargar la empresa";
    limpiarPrecios(error.message);
  }
}

async function cargarPrecios() {
  if (!tickerSeleccionado) return;
  const desde = elemento("desde").value;
  const hasta = elemento("hasta").value;
  if (desde && hasta && desde > hasta) {
    elemento("mensaje-precios").textContent = "La fecha inicial no puede ser posterior a la final. No se ha aplicado el filtro.";
    return;
  }
  const peticion = ++peticionDetalle;
  const parametros = new URLSearchParams({ limit: desde || hasta ? "5000" : "30" });
  if (desde) parametros.set("start", desde);
  if (hasta) parametros.set("end", hasta);
  activarFechas(false);
  limpiarPrecios("Cargando precios…");
  try {
    const serie = await consultarAPI(`/v1/companies/${encodeURIComponent(tickerSeleccionado)}/prices?${parametros}`);
    if (peticion !== peticionDetalle) return;
    const precios = serie.prices;
    if (!precios.length) {
      limpiarPrecios("No hay precios disponibles en este periodo.");
      return;
    }
    const primero = precios[0];
    const ultimo = precios[precios.length - 1];
    elemento("ultimo-cierre").textContent = numero(ultimo.close);
    if (precios.length > 1 && primero.close > 0) {
      const cambio = (ultimo.close / primero.close - 1) * 100;
      elemento("variacion").textContent = `${cambio >= 0 ? "+" : ""}${numero(cambio)} %`;
      elemento("variacion").className = cambio >= 0 ? "positivo" : "negativo";
    }
    elemento("mensaje-precios").textContent = `${precios.length} sesiones · ${fecha(primero.date)} — ${fecha(ultimo.date)}`
      + (precios.length === 5000 ? ". Se muestran hasta 5.000 sesiones; puede haber datos anteriores." : "");
    elemento("numero-precios").textContent = `(${precios.length})`;
    const cuerpo = elemento("tabla-precios");
    cuerpo.replaceChildren();
    for (const precio of [...precios].reverse()) {
      const fila = document.createElement("tr");
      celda(fila, fecha(precio.date));
      celda(fila, numero(precio.close));
      celda(fila, numero(precio.volume, 0));
      cuerpo.append(fila);
    }
    dibujarGrafico(precios);
  } catch (error) {
    if (peticion === peticionDetalle) limpiarPrecios(error.message);
  } finally {
    if (peticion === peticionDetalle) activarFechas(true);
  }
}

// Gráfico SVG pequeño: X representa fechas reales; Y, el cierre ajustado.
// La escala vertical se adapta al periodo y no comienza necesariamente en cero.
function dibujarGrafico(precios) {
  const svg = elemento("grafico");
  svg.replaceChildren();
  function agregar(tipo, atributos, texto = "") {
    const nodo = document.createElementNS("http://www.w3.org/2000/svg", tipo);
    for (const [clave, valor] of Object.entries(atributos)) nodo.setAttribute(clave, valor);
    nodo.textContent = texto;
    svg.append(nodo);
  }
  const valores = precios.map((p) => p.close);
  const tiempos = precios.map((p) => Date.parse(p.date));
  const minimo = Math.min(...valores);
  const maximo = Math.max(...valores);
  const margen = (maximo - minimo) * 0.1 || Math.max(maximo * 0.01, 1);
  const inferior = minimo - margen;
  const superior = maximo + margen;
  const x = (t) => tiempos[0] === tiempos[tiempos.length - 1] ? 340 :
    70 + (t - tiempos[0]) / (tiempos[tiempos.length - 1] - tiempos[0]) * 550;
  const y = (v) => 190 - (v - inferior) / (superior - inferior) * 165;
  for (let i = 0; i < 4; i++) {
    const valor = inferior + (superior - inferior) * i / 3;
    agregar("line", { x1: 70, x2: 620, y1: y(valor), y2: y(valor), stroke: "#e4ebed" });
    agregar("text", { x: 62, y: y(valor) + 4, "text-anchor": "end", "font-size": 11, fill: "#576c74" }, numero(valor));
  }
  agregar("polyline", { points: precios.map((p, i) => `${x(tiempos[i])},${y(p.close)}`).join(" "), fill: "none", stroke: "#176957", "stroke-width": 2.5 });
  if (precios.length === 1) agregar("circle", { cx: x(tiempos[0]), cy: y(valores[0]), r: 4, fill: "#176957" });
  agregar("text", { x: 70, y: 216, "font-size": 11, fill: "#576c74" }, fecha(precios[0].date));
  agregar("text", { x: 620, y: 216, "text-anchor": "end", "font-size": 11, fill: "#576c74" }, fecha(precios[precios.length - 1].date));
  svg.setAttribute("aria-label", `Cierre ajustado de ${tickerSeleccionado}, desde ${fecha(precios[0].date)} hasta ${fecha(precios[precios.length - 1].date)}. Los valores exactos están en la tabla de precios.`);
  svg.removeAttribute("hidden");
}

async function iniciar() {
  if (actualizando) return;
  actualizando = true;
  ++peticionDetalle;
  activarFechas(false);
  elemento("actualizar").disabled = true;
  elemento("busqueda").disabled = true;
  elemento("selector-sector").disabled = true;
  elemento("estado-api").textContent = "Consultando la API…";
  mostrarEmpresas();
  mostrarMensaje("Cargando catálogo de empresas…");
  try {
    const salud = await consultarAPI("/health");
    elemento("version").textContent = salud.data_version ? `Versión: ${salud.data_version}` : "Versión: CSV sin versionar";
    if (!salud.data_loaded) {
      elemento("version").textContent = "Versión: —";
      throw new Error("La API está disponible, pero todavía no tiene datos cargados. Publica una ingesta o utiliza los CSV del checkpoint.");
    }
    const sectores = await consultarAPI("/v1/sectors");
    // La API limita cada petición a 100 empresas. Cargamos todas las páginas
    // para que la búsqueda por nombre funcione sobre el catálogo completo.
    let catalogo = [];
    for (let offset = 0; ; offset += 100) {
      const lote = await consultarAPI(`/v1/companies?limit=100&offset=${offset}`);
      catalogo = catalogo.concat(lote);
      if (lote.length < 100) break;
    }
    empresas = catalogo.sort((a, b) => a.ticker.localeCompare(b.ticker));
    const sectorAnterior = elemento("selector-sector").value;
    const selector = elemento("selector-sector");
    selector.replaceChildren(new Option("Todos los sectores", ""));
    for (const sector of sectores) selector.add(new Option(`${sector.sector} (${sector.companies})`, sector.sector));
    if (sectores.some((s) => s.sector === sectorAnterior)) selector.value = sectorAnterior;
    elemento("estado-api").textContent = `API conectada · ${empresas.length} empresas disponibles`;
    mostrarMensaje();
    actualizando = false;
    filtrarEmpresas();
    elemento("busqueda").disabled = false;
    elemento("selector-sector").disabled = false;
    const seleccion = empresas.find((e) => e.ticker === tickerSeleccionado) || filtradas[0];
    if (seleccion) await seleccionarEmpresa(seleccion.ticker);
    else limpiarPrecios("No hay empresas disponibles.");
  } catch (error) {
    empresas = [];
    filtradas = [];
    pagina = 0;
    tickerSeleccionado = null;
    elemento("estado-api").textContent = "Datos no disponibles";
    elemento("version").textContent = "Versión: no disponible";
    elemento("nombre-empresa").textContent = "Sin datos disponibles";
    elemento("ticker-empresa").textContent = "FICHA DE EMPRESA";
    elemento("descripcion-empresa").textContent = "Pulsa Actualizar datos cuando la API esté preparada.";
    elemento("capitalizacion").textContent = "—";
    elemento("per").textContent = "—";
    elemento("fecha-datos").textContent = "Los datos no son cotizaciones en tiempo real.";
    limpiarPrecios("No hay datos disponibles.");
    mostrarMensaje(error.message, true);
  } finally {
    actualizando = false;
    elemento("actualizar").disabled = false;
    mostrarEmpresas();
  }
}

elemento("actualizar").addEventListener("click", iniciar);
elemento("busqueda").addEventListener("input", filtrarEmpresas);
elemento("selector-sector").addEventListener("change", filtrarEmpresas);
elemento("anterior").addEventListener("click", () => { pagina--; mostrarEmpresas(); });
elemento("siguiente").addEventListener("click", () => { pagina++; mostrarEmpresas(); });
elemento("formulario-fechas").addEventListener("submit", (evento) => { evento.preventDefault(); cargarPrecios(); });
elemento("restablecer").addEventListener("click", () => {
  elemento("desde").value = "";
  elemento("hasta").value = "";
  cargarPrecios();
});

iniciar();
