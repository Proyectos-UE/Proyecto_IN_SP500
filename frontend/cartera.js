const porId = id => document.getElementById(id);
const formulario = porId("formulario");
const filas = porId("filas");
const empresas = [];
let resultado;
const numero = (valor, decimales = 2) => valor.toLocaleString("es-ES", {
  minimumFractionDigits: decimales, maximumFractionDigits: decimales, useGrouping: "always"
});
const usd = valor => numero(valor) + " USD";
const fecha = texto => texto.split("-").reverse().join("/");
const signo = valor => valor < 0 ? "negativo" : "positivo";

async function consultar(ruta, opciones = {}) {
  const respuesta = await fetch(ruta, { ...opciones, signal: AbortSignal.timeout(30000) });
  const datos = await respuesta.json();
  if (!respuesta.ok) {
    const detalle = Array.isArray(datos.detail)
      ? datos.detail.map(error => error.msg).join(" · ") : datos.detail;
    throw new Error(detalle || "Error de API " + respuesta.status);
  }
  return datos;
}

function actualizar() {
  const suma = [...filas.querySelectorAll("input")].reduce(
    (total, campo) => total + Math.round(Number(campo.value) * 100), 0
  );
  porId("total").textContent = "Asignado " + numero(suma / 100) + " % de 100 %";
  porId("total").className = suma === 10000 ? "positivo" : "negativo";
  porId("agregar").disabled = filas.children.length >= empresas.length;
  for (const boton of filas.querySelectorAll("button")) boton.disabled = filas.children.length === 1;
  porId("resultado").hidden = true;
  porId("espera").hidden = false;
  porId("estado").textContent = "";
  return suma;
}

function agregar(ticker, peso) {
  const fila = document.createElement("div");
  fila.className = "fila";
  const selector = document.createElement("select");
  selector.setAttribute("aria-label", "Empresa");
  for (const empresa of empresas) {
    selector.add(new Option(empresa.ticker + " · " + (empresa.name || empresa.ticker), empresa.ticker));
  }
  selector.value = ticker;
  const campo = document.createElement("input");
  Object.assign(campo, { type:"number", min:"0.01", max:"100", step:"0.01", required:true, value:peso });
  campo.setAttribute("aria-label", "Peso en porcentaje");
  const quitar = document.createElement("button");
  quitar.type = "button";
  quitar.textContent = "×";
  quitar.setAttribute("aria-label", "Eliminar posición");
  quitar.onclick = () => {
    fila.remove();
    actualizar();
  };
  const nombre = document.createElement("small");
  const mostrarNombre = () => {
    nombre.textContent = selector.selectedOptions[0].textContent;
  };
  selector.onchange = mostrarNombre;
  mostrarNombre();
  const porcentaje = document.createElement("span");
  porcentaje.textContent = "%";
  fila.append(selector, campo, porcentaje, quitar, nombre);
  filas.append(fila);
  actualizar();
}

porId("agregar").onclick = () => {
  const usados = new Set([...filas.querySelectorAll("select")].map(campo => campo.value));
  const libre = empresas.find(empresa => !usados.has(empresa.ticker));
  if (libre) agregar(libre.ticker, "");
};
formulario.oninput = actualizar;

async function iniciar() {
  for (let offset = 0; ; offset += 100) {
    const lote = await consultar("/v1/companies?limit=100&offset=" + offset);
    empresas.push(...lote);
    if (lote.length < 100) break;
  }
  if (!empresas.length) throw new Error("No hay empresas disponibles.");
  restablecer();
  porId("reiniciar").disabled = false;
  porId("repartir").disabled = false;
}

function restablecer() {
  formulario.reset();
  filas.replaceChildren();
  const ejemplo = ["AAPL","MSFT"].every(t => empresas.some(e => e.ticker === t));
  if (ejemplo) {
    agregar("AAPL", 50);
    agregar("MSFT", 50);
  } else agregar(empresas[0].ticker, 100);
  porId("enviar").disabled = false;
}

porId("reiniciar").onclick = restablecer;
porId("repartir").onclick = () => {
  const camposPeso = filas.querySelectorAll("input");
  // Repartimos las centésimas sobrantes para sumar exactamente el 100 %.
  const base = Math.floor(10000 / camposPeso.length);
  const resto = 10000 % camposPeso.length;
  camposPeso.forEach((campo, indice) => {
    campo.value = ((base + (indice < resto ? 1 : 0)) / 100).toFixed(2);
  });
  actualizar();
};

formulario.onsubmit = async evento => {
  evento.preventDefault();
  const estado = porId("estado");
  try {
    if (actualizar() !== 10000) throw new Error("Los pesos deben sumar el 100 %.");
    const pesos = Object.create(null);
    for (const fila of filas.children) {
      const ticker = fila.querySelector("select").value;
      if (ticker in pesos) throw new Error("Empresa repetida: " + ticker);
      pesos[ticker] = fila.querySelector("input").valueAsNumber;
    }
    const solicitud = {
      capital: porId("capital").valueAsNumber, pesos,
      fecha_inicio: porId("inicio").value, fecha_fin: porId("fin").value
    };
    if (solicitud.fecha_inicio >= solicitud.fecha_fin) throw new Error("Revisa el orden de las fechas.");
    formulario.inert = true;
    porId("enviar").textContent = "Calculando…";
    resultado = await consultar("/v1/portfolio/simulate", {
      method:"POST", headers:{"Content-Type":"application/json"}, body:JSON.stringify(solicitud)
    });
    mostrar();
  } catch (error) {
    estado.textContent = error.message;
  } finally {
    formulario.inert = false;
    porId("enviar").textContent = "Simular cartera";
  }
};

function mostrar() {
  porId("espera").hidden = true;
  porId("resultado").hidden = false;
  porId("referencia").textContent = "Capital inicial · " + usd(resultado.capital_inicial);
  porId("saldo").textContent = usd(resultado.capital_final);
  porId("periodo").textContent = fecha(resultado.fecha_inicio) + " – " + fecha(resultado.fecha_fin)
    + " · " + resultado.sesiones + " sesiones comunes";
  const metricas = porId("metricas");
  metricas.replaceChildren();
  for (const [titulo, valor, unidad] of [
    ["Resultado", resultado.beneficio, " USD"], ["Rentabilidad", resultado.rentabilidad, " %"],
    ["Volatilidad anual", resultado.volatilidad_anual, " %"], ["Máxima caída", resultado.max_drawdown, " %"]
  ]) {
    const bloque = document.createElement("div");
    const etiqueta = document.createElement("dt");
    etiqueta.textContent = titulo;
    const dato = document.createElement("dd");
    dato.textContent = valor == null ? "—" : numero(valor) + unidad;
    if (titulo !== "Volatilidad anual") dato.className = signo(valor);
    bloque.append(etiqueta, dato);
    metricas.append(bloque);
  }
  const detalle = porId("detalle");
  detalle.replaceChildren();
  porId("barras").replaceChildren();
  const mayor = Math.max(0.01, ...resultado.detalle.map(e => Math.abs(e.beneficio)));
  const segmentos = [];
  let acumulado = 0;
  resultado.detalle.forEach((empresa, indice) => {
    const color = "hsl(" + ((165 + indice * 67) % 360) + " 55% 38%)";
    segmentos.push(color + " " + acumulado + "% " + (acumulado + empresa.peso) + "%");
    acumulado += empresa.peso;
    const barra = document.createElement("div");
    barra.className = "barra";
    const marca = document.createElement("b");
    marca.style.color = color;
    marca.textContent = "● " + empresa.ticker + " · " + numero(empresa.peso) + " %";
    const tramo = document.createElement("i");
    tramo.style.background = empresa.beneficio < 0 ? "#be4943" : "#087653";
    tramo.style.width = 100 * Math.abs(empresa.beneficio) / mayor + "%";
    barra.append(marca, "   " + usd(empresa.beneficio), tramo);
    porId("barras").append(barra);
    const fila = detalle.insertRow();
    fila.insertCell().textContent = empresa.ticker;
    for (const clave of campos.slice(1)) {
      const celda = fila.insertCell();
      celda.textContent = numero(empresa[clave], clave === "acciones" ? 6 : 2);
      if (clave === "peso" || clave === "rentabilidad") celda.append(" %");
      if (clave === "beneficio" || clave === "rentabilidad") celda.className = signo(empresa[clave]);
    }
  });
  porId("anillo").style.background = "conic-gradient(" + segmentos.join(",") + ")";
  porId("sesion").max = resultado.evolucion.length - 1;
  porId("sesion").value = porId("sesion").max;
  dibujar();
}

function dibujar() {
  if (porId("resultado").hidden) return;
  const lienzo = porId("curva");
  const ancho = lienzo.clientWidth;
  const escala = window.devicePixelRatio || 1;
  lienzo.width = ancho * escala;
  lienzo.height = 220 * escala;
  const ctx = lienzo.getContext("2d");
  ctx.scale(escala, escala);
  const datos = resultado.evolucion;
  const valores = datos.map(dia => dia.valor);
  const minimo = Math.min(...valores);
  const maximo = Math.max(...valores);
  const margen = (maximo - minimo) * 0.1 || 1;
  const rango = maximo - minimo + 2 * margen;
  ctx.font = "12px system-ui";
  const izquierda = ctx.measureText(numero(maximo + margen)).width + 14;
  const espacio = ancho - izquierda - 9;
  const x = i => izquierda + i * espacio / (datos.length - 1);
  const y = valor => 200 - (valor - minimo + margen) * 180 / rango;
  for (let i = 0; i <= 4; i++) {
    const valor = minimo - margen + rango * i / 4;
    ctx.fillStyle = "#526771";
    ctx.fillText(numero(valor), 0, y(valor) + 4);
    ctx.fillStyle = "#e1eaec";
    ctx.fillRect(izquierda, y(valor), espacio, 1);
  }
  ctx.save();
  ctx.strokeStyle = "#697e89";
  ctx.setLineDash([5, 4]);
  ctx.beginPath();
  const inicial = y(resultado.capital_inicial);
  ctx.moveTo(izquierda, inicial);
  ctx.lineTo(ancho - 9, inicial);
  ctx.stroke();
  ctx.restore();
  ctx.beginPath();
  datos.forEach((dia,i) => ctx.lineTo(x(i), y(dia.valor)));
  ctx.strokeStyle = resultado.beneficio < 0 ? "#ac3936" : "#087653";
  ctx.lineWidth = 2.5;
  ctx.stroke();
  const indice = porId("sesion").valueAsNumber;
  const dia = datos[indice];
  ctx.fillStyle = "#10364a";
  ctx.beginPath();
  ctx.arc(x(indice), y(dia.valor), 5, 0, Math.PI * 2);
  ctx.fill();
  porId("lectura").textContent = fecha(dia.fecha) + " · " + usd(dia.valor);
  lienzo.onpointermove = evento => {
    porId("sesion").value = Math.round((evento.offsetX - izquierda) / espacio * (datos.length - 1));
    dibujar();
  };
}
porId("sesion").oninput = dibujar;
window.addEventListener("resize", dibujar);

const campos = ["ticker","peso","inversion_inicial","acciones","precio_inicial","precio_final","valor_final","beneficio","rentabilidad"];
porId("csv").onclick = () => {
  const lineas = [
    ["tipo","fecha","valor_cartera_usd",...campos],
    ...resultado.evolucion.map(dia => ["sesion", dia.fecha, dia.valor, ...campos.map(() => "")]),
    ...resultado.detalle.map(posicion => ["posicion", "", "", ...campos.map(campo => posicion[campo])])
  ];
  const texto = lineas.map(fila => fila.map(valor =>
    typeof valor === "number" ? String(valor).replace(".", ",") : valor
  ).join(";")).join("\r\n");
  const enlace = document.createElement("a");
  enlace.href = URL.createObjectURL(new Blob(["\uFEFF",texto], {type:"text/csv;charset=utf-8"}));
  enlace.download = "cartera-" + resultado.fecha_fin + ".csv";
  enlace.click();
  setTimeout(() => URL.revokeObjectURL(enlace.href), 1000);
};
iniciar().catch(error => porId("estado").textContent = error.message);

