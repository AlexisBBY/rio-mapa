/* Río Inteligente · Módulo Mapa interactivo (frontend) */
(() => {
  'use strict';

  // ---------- Configuración ----------
  const CENTRO = [19.8531, -99.3478]; // Santa María Quelites, Tepeji del Río, Hgo.
  const ZOOM_INICIAL = 15;
  const API = '/api/mapa';
  const ORDEN_ESTADO = ['Detectado', 'Programado', 'Limpiado', 'Verificado'];
  const COLOR_GRUPO = { Detectado: 'rojo', Programado: 'naranja', Limpiado: 'azul', Verificado: 'verde' };

  const params = new URLSearchParams(location.search);
  const PUBLICO = ['1', 'true', 'si'].includes(params.get('publico'));
  const ROL = (params.get('rol') || '').toLowerCase();
  const folioInicial = params.get('folio');
  const PUEDE_EDITAR = !PUBLICO && ['brigadista', 'coordinador'].includes(ROL);

  // ---------- Utilidades ----------
  const $ = (id) => document.getElementById(id);
  const esc = (t) => String(t ?? '').replace(/[&<>"']/g, (c) => (
    { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const fechaCorta = (iso) => new Date(iso).toLocaleDateString('es-MX', { day: '2-digit', month: '2-digit', year: 'numeric' });

  let temporizadorAviso;
  // Los errores se quedan en pantalla hasta que el usuario los toca
  function avisar(texto, error = false) {
    const el = $('aviso');
    el.textContent = error ? `${texto} (toca para cerrar)` : texto;
    el.classList.toggle('error', error);
    el.classList.toggle('fijo', error);
    el.hidden = false;
    clearTimeout(temporizadorAviso);
    if (!error) temporizadorAviso = setTimeout(() => { el.hidden = true; }, 3500);
  }
  document.getElementById('aviso').addEventListener('click', (e) => { e.currentTarget.hidden = true; });

  async function pedir(url) {
    const r = await fetch(url, { headers: { Accept: 'application/json' } });
    const datos = await r.json().catch(() => ({}));
    if (!r.ok) {
      const e = new Error(datos.error || 'No se pudo cargar la información');
      e.status = r.status;
      throw e;
    }
    return datos;
  }

  function conPublico(url) {
    if (!PUBLICO) return url;
    return url + (url.includes('?') ? '&' : '?') + 'publico=1';
  }

  // Ajusta el alto real de la barra (cambia según el ancho del celular)
  function ajustarBarra() {
    const alto = document.querySelector('.barra').offsetHeight;
    document.documentElement.style.setProperty('--barra-alto', alto + 'px');
  }

  // ---------- Mapa base ----------
  ajustarBarra();
  const mapa = L.map('mapa', { zoomControl: false, zoomSnap: 0.5 }).setView(CENTRO, ZOOM_INICIAL);
  L.control.zoom({ position: 'topleft' }).addTo(mapa);
  L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
    maxZoom: 19,
    attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>',
  }).addTo(mapa);
  window.addEventListener('resize', () => { ajustarBarra(); mapa.invalidateSize(); });

  if (PUBLICO) { $('etiqueta-vista').textContent = 'Vista pública'; $('etiqueta-vista').hidden = false; }
  else if (ROL) { $('etiqueta-vista').textContent = ROL[0].toUpperCase() + ROL.slice(1); $('etiqueta-vista').hidden = false; }

  // ---------- Capas ----------
  const grupoPuntos = L.markerClusterGroup({
    showCoverageOnHover: false,
    maxClusterRadius: 45,
    spiderfyOnMaxZoom: true,
    iconCreateFunction(cluster) {
      // El color del grupo es el del estado más urgente que contiene
      const estados = cluster.getAllChildMarkers().map((m) => m.options.estado);
      const peor = ORDEN_ESTADO.find((e) => estados.includes(e)) || 'Detectado';
      return L.divIcon({
        html: `<div class="grupo ${COLOR_GRUPO[peor]}">${cluster.getChildCount()}</div>`,
        className: '', iconSize: [40, 40],
      });
    },
  }).addTo(mapa);

  const capaTramos = L.layerGroup().addTo(mapa);
  const marcadores = new Map(); // folio -> marcador
  let marcadorResaltado = null;

  function iconoEstado(estado, resaltado = false) {
    return L.divIcon({
      html: `<div class="marcador ${esc(estado)}${resaltado ? ' resaltado' : ''}"></div>`,
      className: '', iconSize: [22, 22], iconAnchor: [11, 11],
    });
  }

  // ---------- Filtros ----------
  const campos = {
    estado: $('f-estado'), categoria: $('f-categoria'), prioridad: $('f-prioridad'),
    tramo: $('f-tramo'), desde: $('f-desde'), hasta: $('f-hasta'),
  };

  function leerFiltros() {
    const q = new URLSearchParams();
    for (const [k, el] of Object.entries(campos)) if (el.value) q.set(k, el.value);
    return q;
  }

  function actualizarContador() {
    const n = [...leerFiltros().keys()].length;
    $('contador-filtros').textContent = n;
    $('contador-filtros').hidden = n === 0;
  }

  function abrirFiltros(abrir) {
    $('panel-filtros').hidden = !abrir;
    $('btn-filtros').setAttribute('aria-expanded', String(abrir));
  }

  $('btn-filtros').addEventListener('click', () => abrirFiltros($('panel-filtros').hidden));
  $('btn-aplicar').addEventListener('click', () => {
    if (campos.desde.value && campos.hasta.value && campos.desde.value > campos.hasta.value) {
      avisar('La fecha "Desde" no puede ser después de "Hasta"', true);
      return;
    }
    abrirFiltros(false);
    cargarPuntos(true);
  });
  $('btn-limpiar').addEventListener('click', () => {
    Object.values(campos).forEach((el) => { el.value = ''; });
    abrirFiltros(false);
    cargarPuntos(true);
  });

  // ---------- Carga de puntos ----------
  let peticionActual = 0;
  async function cargarPuntos(ajustarVista = false) {
    const id = ++peticionActual;
    $('cargando').hidden = false;
    actualizarContador();
    try {
      const datos = await pedir(conPublico(`${API}/incidencias?${leerFiltros()}`));
      if (id !== peticionActual) return; // llegó una respuesta más nueva
      grupoPuntos.clearLayers();
      marcadores.clear();
      const lista = datos.features.map((f) => {
        const [lng, lat] = f.geometry.coordinates;
        const p = f.properties;
        const m = L.marker([lat, lng], {
          icon: iconoEstado(p.estado), estado: p.estado, folio: p.folio,
          title: `${p.folio} · ${p.categoria_nombre}`, keyboard: true,
        });
        m.on('click', () => abrirFicha(p.folio));
        marcadores.set(p.folio, m);
        return m;
      });
      grupoPuntos.addLayers(lista);
      const n = lista.length;
      $('total-puntos').textContent = `${n} punto${n === 1 ? '' : 's'}`;
      if (n === 0) avisar('No hay puntos con esos filtros');
      else if (ajustarVista) mapa.fitBounds(grupoPuntos.getBounds(), { padding: [40, 40], maxZoom: 17 });
    } catch (e) {
      avisar(e.message || 'No se pudieron cargar los puntos', true);
    } finally {
      if (id === peticionActual) $('cargando').hidden = true;
    }
  }

  // ---------- Tramos del río ----------
  async function cargarTramos() {
    try {
      const datos = await pedir(`${API}/tramos`);
      capaTramos.clearLayers();
      const opciones = ['<option value="">Todos</option>'];
      L.geoJSON(datos, {
        style: (f) => ({
          color: f.properties.detectados > 0 ? '#C62828' : '#0F6E56',
          weight: 6, opacity: 0.55, lineCap: 'round',
        }),
        onEachFeature: (f, capa) => {
          const p = f.properties;
          opciones.push(`<option value="${p.id}">${esc(p.nombre)}</option>`);
          // Etiqueta al inicio del tramo para no tapar los puntos
          const inicio = f.geometry.coordinates[0];
          L.tooltip({ permanent: true, direction: 'top', offset: [0, -28], className: 'etiqueta-tramo' })
            .setLatLng([inicio[1], inicio[0]])
            .setContent(`${esc(p.nombre)}<br>${p.pendientes} pendiente${p.pendientes === 1 ? '' : 's'}`)
            .addTo(capaTramos);
          capa.on('click', () => {
            campos.tramo.value = String(p.id);
            cargarPuntos(true);
          });
        },
      }).addTo(capaTramos);
      campos.tramo.innerHTML = opciones.join('');
      // Primera carga: encuadra todo el río (si no se pidió un folio directo)
      if (!folioInicial && capaTramos.getLayers().length) {
        const limites = L.featureGroup(capaTramos.getLayers().filter((c) => c.getBounds)).getBounds();
        if (limites.isValid()) mapa.fitBounds(limites, { padding: [24, 24] });
      }
    } catch (e) {
      avisar('No se pudieron cargar los tramos del río', true);
    }
  }

  $('btn-tramos').addEventListener('click', (ev) => {
    const btn = ev.currentTarget;
    const visible = mapa.hasLayer(capaTramos);
    if (visible) mapa.removeLayer(capaTramos); else mapa.addLayer(capaTramos);
    btn.classList.toggle('activo', !visible);
    btn.setAttribute('aria-pressed', String(!visible));
  });

  // ---------- Mi ubicación (RF-M07) ----------
  let marcadorYo = null;
  let circuloYo = null;
  $('btn-ubicacion').addEventListener('click', () => {
    if (!navigator.geolocation) { avisar('Tu navegador no permite ver la ubicación', true); return; }
    avisar('Buscando tu ubicación…');
    navigator.geolocation.getCurrentPosition(
      ({ coords }) => {
        const pos = [coords.latitude, coords.longitude];
        if (!marcadorYo) {
          marcadorYo = L.marker(pos, {
            icon: L.divIcon({ html: '<div class="yo"></div>', className: '', iconSize: [18, 18] }),
            zIndexOffset: 1000, title: 'Tu ubicación',
          }).addTo(mapa);
          circuloYo = L.circle(pos, { radius: coords.accuracy, weight: 1, color: '#1A73E8', fillOpacity: 0.08 }).addTo(mapa);
        } else {
          marcadorYo.setLatLng(pos);
          circuloYo.setLatLng(pos).setRadius(coords.accuracy);
        }
        mapa.setView(pos, Math.max(mapa.getZoom(), 17));
        $('aviso').hidden = true;
      },
      (err) => avisar(err.code === 1 ? 'Permite el acceso a tu ubicación para usar esta opción'
        : 'No se pudo obtener tu ubicación', true),
      { enableHighAccuracy: true, timeout: 10000, maximumAge: 30000 },
    );
  });

  // ---------- Ficha del punto (RF-M03 / RF-M08) ----------
  const ficha = $('ficha');
  function mostrarFicha(abrir) {
    ficha.classList.toggle('abierta', abrir);
    ficha.setAttribute('aria-hidden', String(!abrir));
    $('fondo-ficha').hidden = !abrir;
    if (!abrir && marcadorResaltado) {
      const m = marcadores.get(marcadorResaltado);
      if (m) m.setIcon(iconoEstado(m.options.estado));
      marcadorResaltado = null;
    }
  }
  $('btn-cerrar-ficha').addEventListener('click', () => mostrarFicha(false));
  $('fondo-ficha').addEventListener('click', () => mostrarFicha(false));
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape') { mostrarFicha(false); abrirFiltros(false); } });

  function resaltar(folio) {
    if (marcadorResaltado && marcadorResaltado !== folio) {
      const ant = marcadores.get(marcadorResaltado);
      if (ant) ant.setIcon(iconoEstado(ant.options.estado));
    }
    const m = marcadores.get(folio);
    if (m) m.setIcon(iconoEstado(m.options.estado, true));
    marcadorResaltado = folio;
  }

  function htmlFicha(d) {
    const fotoAntes = d.historial.find((h) => h.estado === 'Detectado' && h.foto_url)?.foto_url || d.foto_url;
    const fotoDespues = [...d.historial].reverse().find((h) => ['Limpiado', 'Verificado'].includes(h.estado) && h.foto_url)?.foto_url;

    const fotos = fotoDespues
      ? `<div class="antes-despues">
           <figure><img src="${esc(fotoAntes)}" alt="Antes" loading="lazy"><figcaption>Antes</figcaption></figure>
           <figure><img src="${esc(fotoDespues)}" alt="Después" loading="lazy"><figcaption>Después</figcaption></figure>
         </div>`
      : `<img class="ficha-foto" src="${esc(d.foto_url)}" alt="Foto del punto ${esc(d.folio)}" loading="lazy">`;

    const historial = d.historial.map((h) => `
      <li class="${esc(h.estado)}">
        <div class="h-titulo">${esc(h.estado)}</div>
        <div class="h-fecha">${fechaCorta(h.fecha)}${h.usuario ? ' · ' + esc(h.usuario) : ''}</div>
        ${h.comentario ? `<div class="h-coment">${esc(h.comentario)}</div>` : ''}
      </li>`).join('');

    const registro = d.registrado_por
      ? `<div class="dato"><dt>Registró</dt><dd>${esc(d.registrado_por)} · ${d.origen === 'reporte' ? 'Reporte ciudadano' : 'Recorrido'}</dd></div>`
      : '';

    const boton = PUEDE_EDITAR
      ? `<a class="btn-registro" href="/incidencias/${encodeURIComponent(d.folio)}">Abrir en Registro de incidencias</a>`
      : '';

    return `
      ${fotos}
      <dl>
        <div class="dato"><dt>Categoría</dt><dd>${esc(d.categoria_nombre)}</dd></div>
        <div class="datos-dos">
          <div class="dato"><dt>Estado</dt><dd><span class="chip ${esc(d.estado)}">${esc(d.estado)}</span></dd></div>
          <div class="dato"><dt>Prioridad</dt><dd class="prioridad-${esc(d.prioridad)}">${esc(d.prioridad)}</dd></div>
        </div>
        <div class="datos-dos">
          <div class="dato"><dt>Fecha</dt><dd>${fechaCorta(d.fecha)}</dd></div>
          <div class="dato"><dt>Tramo</dt><dd>${esc(d.tramo_nombre || 'Sin tramo')}</dd></div>
        </div>
        <div class="dato"><dt>Descripción</dt><dd>${esc(d.descripcion || 'Sin descripción')}</dd></div>
        ${registro}
      </dl>
      <h3>Historial</h3>
      <ul class="historial">${historial || '<li>Sin movimientos</li>'}</ul>
      ${boton}`;
  }

  async function abrirFicha(folio, centrar = false) {
    $('ficha-folio').textContent = folio;
    $('ficha-contenido').innerHTML = '<p style="color:var(--gris)">Cargando…</p>';
    mostrarFicha(true);
    resaltar(folio);
    try {
      const d = await pedir(conPublico(`${API}/incidencias/${encodeURIComponent(folio)}`));
      $('ficha-contenido').innerHTML = htmlFicha(d);
      $('ficha-contenido').querySelectorAll('img').forEach((img) => {
        img.addEventListener('error', () => img.classList.add('sin-foto'), { once: true });
      });
      if (centrar) mapa.setView([d.latitud, d.longitud], 18);
      return d;
    } catch (e) {
      mostrarFicha(false);
      throw e;
    }
  }

  // ---------- Búsqueda por folio (RF-M05) ----------
  function normalizarFolio(texto) {
    const t = texto.trim().toUpperCase();
    const num = t.match(/(\d{1,4})$/);
    if (!num) return null;
    return 'INC-' + num[1].padStart(4, '0');
  }

  $('form-buscar').addEventListener('submit', async (ev) => {
    ev.preventDefault();
    const entrada = $('buscar-folio');
    const folio = normalizarFolio(entrada.value);
    if (!folio) { avisar('Escribe un folio, por ejemplo INC-0012', true); return; }
    entrada.value = folio;
    entrada.blur();
    abrirFiltros(false);
    try {
      const d = await abrirFicha(folio, true);
      // Si el punto está oculto por los filtros, se avisa
      if (!marcadores.has(folio)) avisar(`${folio} no coincide con los filtros actuales`);
      // Abre el grupo si el marcador está agrupado
      const m = marcadores.get(folio);
      if (m) grupoPuntos.zoomToShowLayer(m, () => mapa.setView([d.latitud, d.longitud], Math.max(mapa.getZoom(), 18)));
    } catch (e) {
      avisar(e.status === 404 ? `No existe el punto ${folio}` : e.message, true);
    }
  });

  // ---------- Inicio ----------
  cargarTramos();
  cargarPuntos(false);

  // Permite abrir un punto directo con ?folio=INC-0012 (útil para el QR o el portal)
  if (folioInicial) {
    const f = normalizarFolio(folioInicial);
    if (f) abrirFicha(f, true).catch((e) => avisar(e.message, true));
  }
})();
