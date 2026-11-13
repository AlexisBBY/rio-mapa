(() => {
  'use strict';
  const $ = (id) => document.getElementById(id);
  const esc = (t) => String(t ?? '').replace(/[&<>"']/g, (c) => (
    { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const filtros = new URLSearchParams();
  const parametros = new URLSearchParams(location.search);
  for (const clave of ['estado', 'categoria', 'prioridad', 'tramo', 'desde', 'hasta']) {
    if (parametros.has(clave)) filtros.set(clave, parametros.get(clave));
  }
  $('csv').href = `/api/mapa/reporte.csv?${filtros}`;
  $('imprimir').addEventListener('click', () => window.print());
  async function pedir(url) {
    const r = await fetch(url, { credentials: 'same-origin', headers: { Accept: 'application/json' } });
    const datos = await r.json().catch(() => ({}));
    if (!r.ok) { const error = new Error(datos.error || 'No se pudo cargar el reporte'); error.status = r.status; throw error; }
    return datos;
  }
  function tabla(id, filas, claves) {
    $(id).innerHTML = filas.length ? filas.map((fila) => `<tr>${claves.map((k) => `<td>${esc(fila[k])}</td>`).join('')}</tr>`).join('') : `<tr><td colspan="${claves.length}">Sin resultados</td></tr>`;
  }
  async function cargar() {
    try {
      const d = await pedir(`/api/mapa/reporte?${filtros}`);
      $('periodo').textContent = `Periodo de detección: ${d.periodo.desde || 'sin inicio'} — ${d.periodo.hasta || 'sin fin'}`;
      $('generado').textContent = `Generado: ${new Date(d.periodo.generado).toLocaleString('es-MX', { timeZone: 'America/Mexico_City' })} · ${d.periodo.generado_por}`;
      const estados = ['Detectado', 'Programado', 'Limpiado', 'Verificado'];
      $('tarjetas').innerHTML = estados.map((e) => `<div class="tarjeta ${e}"><strong>${esc(d.totales[e])}</strong><span>${e}</span></div>`).join('');
      $('total').textContent = `Total general: ${d.totales.total}`;
      tabla('tramos', d.por_tramo, ['nombre', ...estados, 'pendientes']);
      tabla('categorias', d.por_categoria, ['categoria_nombre', 'total']);
      tabla('pendientes', d.pendientes_alta, ['folio', 'categoria', 'tramo', 'dias_desde_deteccion']);
      $('promedio').textContent = `Tiempo promedio de limpieza: ${d.tiempo_promedio_limpieza_dias == null ? 'Sin datos' : `${d.tiempo_promedio_limpieza_dias} días`}`;
      $('limpiados').textContent = `Limpiados en el periodo: ${d.limpiados_en_periodo}`;
      $('mensaje').hidden = true;
      $('contenido').hidden = false;
    } catch (e) {
      if (e.status === 401 || e.status === 403) $('mensaje').innerHTML = 'Inicia sesión como coordinador. <a href="/">Ir al inicio</a>';
      else $('mensaje').textContent = e.message;
      document.querySelector('.acciones').hidden = true;
    }
  }
  cargar();
})();
