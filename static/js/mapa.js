/* Río Inteligente · Módulo Mapa interactivo (frontend) */
(() => {
  'use strict';

  // ---------- Configuración ----------
  const CENTRO = [19.8531, -99.3478]; // Santa María Quelites, Tepeji del Río, Hgo.
  const ZOOM_INICIAL = 15;
  const API = '/api/mapa';
  const ROLES_LOGIN = [
    { rol: 'Coordinador', correo: 'coordinacion@rio.local', icono: '🧭' },
    { rol: 'Brigadista', correo: 'brigada1@rio.local', icono: '🧹' },
    { rol: 'Administrador', correo: 'admin@rio.local', icono: '⚙️' },
  ];
  const ORDEN_ESTADO = ['Detectado', 'Programado', 'Limpiado', 'Verificado'];
  const COLOR_GRUPO = { Detectado: 'rojo', Programado: 'naranja', Limpiado: 'azul', Verificado: 'verde' };
  const MAX_FOTO = 300 * 1024; // RNF-02
  const TEXTO_ACCION = {
    Programado: 'Programar jornada',
    Limpiado: 'Marcar como limpiado',
    Verificado: 'Verificar que sigue limpio',
    Detectado: 'Regresar a Detectado',
  };
  const AYUDA_ACCION = {
    Programado: 'Indica la fecha o jornada en el comentario.',
    Limpiado: 'La foto de cómo quedó el lugar es obligatoria.',
    Verificado: 'Confirma que el lugar sigue limpio.',
    Detectado: 'Explica por qué el punto vuelve a estar pendiente.',
  };

  const params = new URLSearchParams(location.search);
  const FORZAR_PUBLICO = ['1', 'true', 'si'].includes(params.get('publico'));
  const folioInicial = params.get('folio');
  let usuario = null; // { id, nombre, rol } cuando hay sesión
  let modoDemo = false;

  const vistaPublica = () => FORZAR_PUBLICO || !usuario;
  const puedeEditar = () => !vistaPublica();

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
  $('aviso').addEventListener('click', (e) => { e.currentTarget.hidden = true; });

  async function pedir(url, opciones = {}) {
    const conf = { headers: { Accept: 'application/json' }, credentials: 'same-origin', ...opciones };
    if (opciones.body !== undefined) {
      conf.method = conf.method || 'POST';
      conf.headers['Content-Type'] = 'application/json';
      conf.body = JSON.stringify(opciones.body);
    }
    const r = await fetch(url, conf);
    const datos = await r.json().catch(() => ({}));
    if (!r.ok) {
      const e = new Error(datos.error || 'No se pudo completar la acción');
      e.status = r.status;
      if (r.status === 401 && usuario) { usuario = null; actualizarSesionUI(); }
      throw e;
    }
    return datos;
  }

  const conPublico = (url) => (FORZAR_PUBLICO ? url + (url.includes('?') ? '&' : '?') + 'publico=1' : url);

  // Comprime la foto en el celular antes de enviarla (máx. 300 KB)
  async function comprimirFoto(archivo) {
    if (!archivo.type.startsWith('image/')) throw new Error('El archivo debe ser una imagen');
    const url = URL.createObjectURL(archivo);
    try {
      const img = await new Promise((ok, mal) => {
        const i = new Image();
        i.onload = () => ok(i);
        i.onerror = () => mal(new Error('No se pudo leer la foto'));
        i.src = url;
      });
      let lado = 1280;
      for (let intento = 0; intento < 8; intento++) {
        const escala = Math.min(1, lado / Math.max(img.width, img.height));
        const c = document.createElement('canvas');
        c.width = Math.round(img.width * escala);
        c.height = Math.round(img.height * escala);
        c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
        for (const calidad of [0.8, 0.65, 0.5]) {
          const dataUrl = c.toDataURL('image/jpeg', calidad);
          const bytes = Math.ceil((dataUrl.length - dataUrl.indexOf(',') - 1) * 3 / 4);
          if (bytes <= MAX_FOTO) return dataUrl;
        }
        lado = Math.round(lado * 0.75);
      }
      throw new Error('No se pudo reducir la foto a 300 KB');
    } finally {
      URL.revokeObjectURL(url);
    }
  }

  // Campo de foto con vista previa; devuelve una función que entrega la foto comprimida
  function prepararCampoFoto(input, previa) {
    let foto = null;
    input.addEventListener('change', async () => {
      foto = null;
      previa.hidden = true;
      const archivo = input.files[0];
      if (!archivo) return;
      try {
        foto = await comprimirFoto(archivo);
        previa.src = foto;
        previa.hidden = false;
      } catch (e) {
        avisar(e.message, true);
        input.value = '';
      }
    });
    return () => foto;
  }

  // Ajusta el alto real de la barra (cambia según el ancho del celular)
  function ajustarBarra() {
    const alto = document.querySelector('.barra').offsetHeight;
    document.documentElement.style.setProperty('--barra-alto', alto + 'px');
  }

  function ajustarLeyenda() {
    document.documentElement.style.setProperty('--leyenda-alto', document.querySelector('.leyenda').offsetHeight + 'px');
  }

  // ---------- Mapa base ----------
  ajustarBarra();
  ajustarLeyenda();
  const mapa = L.map('mapa', { zoomControl: false, zoomSnap: 0.5 }).setView(CENTRO, ZOOM_INICIAL);
  L.control.zoom({ position: 'topleft' }).addTo(mapa);
  L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
    maxZoom: 19,
    attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>',
  }).addTo(mapa);
  window.addEventListener('load', ajustarLeyenda);
  window.addEventListener('resize', () => { ajustarBarra(); ajustarLeyenda(); mapa.invalidateSize(); });

  // ---------- Capas ----------
  mapa.createPane('tramos');
  mapa.getPane('tramos').style.zIndex = 350;
  mapa.createPane('cauces');
  mapa.getPane('cauces').style.zIndex = 400;
  const capaCauces = L.layerGroup().addTo(mapa);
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

  // ---------- Sesión ----------
  let rolLogin = null;
  let loginEnCurso = false;
  function actualizarBotonLogin() {
    $('btn-login-entrar').disabled = loginEnCurso || !$('login-correo').value.trim() || !$('login-password').value;
  }
  function seleccionarRol(rol, enfocar = true) {
    rolLogin = rol;
    for (const boton of $('login-roles').children) boton.setAttribute('aria-pressed', String(boton.dataset.rol === rol.rol));
    $('login-correo').value = rol.correo;
    $('login-correo-campo').hidden = true;
    $('login-password-campo').hidden = false;
    actualizarBotonLogin();
    if (enfocar) $('login-password').focus();
  }
  for (const rol of ROLES_LOGIN) {
    const boton = document.createElement('button');
    boton.type = 'button';
    boton.className = 'login-rol';
    boton.dataset.rol = rol.rol;
    boton.setAttribute('aria-pressed', 'false');
    boton.textContent = `${rol.icono} ${rol.rol}`;
    boton.addEventListener('click', async () => {
      if (!modoDemo) { seleccionarRol(rol); return; }
      if (loginEnCurso) return;
      loginEnCurso = true;
      actualizarBotonLogin();
      $('login-error').hidden = true;
      try {
        usuario = await pedir('/api/auth/demo', { body: { rol: rol.rol } });
        try { localStorage.setItem('ultimo-rol', rol.rol); } catch (e) { /* almacenamiento no disponible */ }
        abrirLogin(false);
        actualizarSesionUI();
        avisar(`Entraste como ${rol.rol} (modo demo)`);
        if (marcadorResaltado) abrirFicha(marcadorResaltado);
      } catch (e) {
        $('login-error').textContent = e.message;
        $('login-error').hidden = false;
      } finally {
        loginEnCurso = false;
        actualizarBotonLogin();
      }
    });
    $('login-roles').appendChild(boton);
  }
  $('login-otro-correo').addEventListener('click', () => {
    rolLogin = null;
    for (const boton of $('login-roles').children) boton.setAttribute('aria-pressed', 'false');
    $('login-correo').value = '';
    $('login-correo-campo').hidden = false;
    $('login-password-campo').hidden = false;
    actualizarBotonLogin();
    $('login-correo').focus();
  });
  $('login-correo').addEventListener('input', actualizarBotonLogin);
  $('login-password').addEventListener('input', actualizarBotonLogin);

  function actualizarSesionUI() {
    const etiqueta = $('etiqueta-vista');
    if (usuario) {
      etiqueta.textContent = FORZAR_PUBLICO ? 'Vista pública' : `${usuario.nombre.split(' ')[0]} · ${usuario.rol}`;
      $('btn-sesion').textContent = 'Salir';
    } else {
      etiqueta.textContent = 'Vista pública';
      $('btn-sesion').textContent = 'Entrar';
    }
    etiqueta.hidden = false;
    $('etiqueta-demo').hidden = !usuario || !modoDemo;
    $('btn-agregar').hidden = !puedeEditar();
    $('btn-visitas').hidden = !usuario || !['Coordinador', 'Administrador'].includes(usuario.rol);
    $('btn-reporte').hidden = !usuario || !['Coordinador', 'Administrador'].includes(usuario.rol);
    if (!usuario) $('modal-visitas').hidden = true;
    if (!puedeEditar()) salirModoAgregar();
    ajustarBarra();
  }

  function abrirLogin(abrir) {
    $('modal-login').hidden = !abrir;
    $('login-error').hidden = true;
    if (abrir) {
      let ultimoRol;
      try { ultimoRol = localStorage.getItem('ultimo-rol'); } catch (e) { /* almacenamiento no disponible */ }
      const rol = ROLES_LOGIN.find((r) => r.rol === ultimoRol);
      if (rol && !modoDemo) seleccionarRol(rol, false);
      actualizarBotonLogin();
      setTimeout(() => (rol && !modoDemo ? $('login-password') : $('login-roles').firstElementChild).focus(), 50);
    }
  }

  $('btn-sesion').addEventListener('click', async () => {
    if (!usuario) { abrirLogin(true); return; }
    try { await pedir('/api/auth/logout', { body: {} }); } catch (e) { /* sin importancia */ }
    usuario = null;
    actualizarSesionUI();
    mostrarFicha(false);
    avisar('Cerraste sesión');
  });
  $('btn-login-cancelar').addEventListener('click', () => abrirLogin(false));
  $('modal-login').addEventListener('click', (e) => { if (e.target.id === 'modal-login') abrirLogin(false); });

  $('form-login').addEventListener('submit', async (ev) => {
    ev.preventDefault();
    loginEnCurso = true;
    actualizarBotonLogin();
    try {
      usuario = await pedir('/api/auth/login', {
        body: { correo: $('login-correo').value, password: $('login-password').value },
      });
      if (rolLogin) {
        try { localStorage.setItem('ultimo-rol', rolLogin.rol); } catch (e) { /* almacenamiento no disponible */ }
      }
      $('login-password').value = '';
      abrirLogin(false);
      actualizarSesionUI();
      avisar(`Hola, ${usuario.nombre.split(' ')[0]}`);
      if (marcadorResaltado) abrirFicha(marcadorResaltado);
    } catch (e) {
      $('login-error').textContent = e.message;
      $('login-error').hidden = false;
    } finally {
      loginEnCurso = false;
      actualizarBotonLogin();
    }
  });

  // ---------- Filtros ----------
  $('btn-visitas').addEventListener('click', async () => {
    try {
      const filas = await pedir(`${API}/visitas`);
      const actual = filas[0];
      $('visitas-actual').textContent = actual ? `Mes actual (${actual.mes}): ${actual.publica + actual.interna} visitas` : 'Sin visitas';
      $('visitas-filas').innerHTML = filas.map((f) => `<tr><td>${esc(f.mes)}</td><td>${esc(f.publica)}</td><td>${esc(f.interna)}</td></tr>`).join('');
      $('modal-visitas').hidden = false;
    } catch (e) { avisar(e.message, true); }
  });
  $('btn-cerrar-visitas').addEventListener('click', () => { $('modal-visitas').hidden = true; });
  $('modal-visitas').addEventListener('click', (e) => { if (e.target.id === 'modal-visitas') e.currentTarget.hidden = true; });

  const campos = {
    estado: $('f-estado'), categoria: $('f-categoria'), prioridad: $('f-prioridad'),
    tramo: $('f-tramo'), cauce: $('f-cauce'), desde: $('f-desde'), hasta: $('f-hasta'),
  };

  function leerFiltros() {
    const q = new URLSearchParams();
    for (const [k, el] of Object.entries(campos)) if (el.value) q.set(k, el.value);
    return q;
  }

  $('btn-reporte').addEventListener('click', () => {
    window.open(`/reporte?${leerFiltros()}`, '_blank', 'noopener');
  });

  for (const formato of ['kml', 'geojson']) {
    $(`btn-${formato}`).addEventListener('click', () => {
      const q = leerFiltros();
      q.set('formato', formato);
      location.href = `${API}/exportar?${q}`;
    });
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
          icon: iconoEstado(p.estado, p.folio === marcadorResaltado), estado: p.estado, folio: p.folio,
          title: `${p.folio} · ${p.categoria_nombre}`, keyboard: true,
        });
        m.on('click', () => { if (!modoAgregar) abrirFicha(p.folio); });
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

  // ---------- Cauces ----------
  const pantallaMovil = window.matchMedia('(max-width: 599px)');
  let limitesCauces = L.latLngBounds([]);
  let limitesArroyos = L.latLngBounds([]);

  // Punto al 25 % de la longitud de la línea, no del número de vértices.
  function puntoCuarto(coordenadas) {
    if (!coordenadas.length) return null;
    const longitudes = coordenadas.slice(1).map((p, i) => (
      Math.hypot(p[0] - coordenadas[i][0], p[1] - coordenadas[i][1])
    ));
    const cuarto = longitudes.reduce((total, longitud) => total + longitud, 0) / 4;
    let recorrido = 0;
    for (let i = 0; i < longitudes.length; i++) {
      if (recorrido + longitudes[i] >= cuarto && longitudes[i] > 0) {
        const proporcion = (cuarto - recorrido) / longitudes[i];
        const a = coordenadas[i];
        const b = coordenadas[i + 1];
        return [a[1] + (b[1] - a[1]) * proporcion, a[0] + (b[0] - a[0]) * proporcion];
      }
      recorrido += longitudes[i];
    }
    return [coordenadas[0][1], coordenadas[0][0]];
  }

  async function cargarCauces() {
    try {
      const datos = await pedir(`${API}/cauces`);
      capaCauces.clearLayers();
      limitesCauces = L.latLngBounds([]);
      limitesArroyos = L.latLngBounds([]);
      const seleccionado = campos.cauce.value;
      const opciones = ['<option value="">Todos</option>'];
      L.geoJSON(datos, {
        pane: 'cauces',
        style: (f) => ({
          color: f.properties.tipo === 'Río' ? '#1E6FB8' : f.properties.tipo === 'Arroyo' ? '#3FA7D6' : '#5C8FA8',
          weight: f.properties.tipo === 'Río' ? 5 : 3,
          dashArray: f.properties.tipo === 'Río' ? null : '6 6',
        }),
        onEachFeature: (f, capa) => {
          const p = f.properties;
          opciones.push(`<option value="${p.id}">${esc(p.nombre)} · ${esc(p.tipo)}</option>`);
          limitesCauces.extend(capa.getBounds());
          if (p.tipo === 'Arroyo') limitesArroyos.extend(capa.getBounds());
          const cuarto = puntoCuarto(f.geometry.coordinates);
          if (cuarto && !pantallaMovil.matches) {
            L.tooltip({
              permanent: true, direction: p.tipo === 'Río' ? 'right' : 'center',
              offset: p.tipo === 'Río' ? [12, 0] : [0, 0], className: 'etiqueta-cauce',
            }).setLatLng(cuarto).setContent(esc(p.nombre)).addTo(capaCauces);
          }
          capa.bindTooltip(`${esc(p.nombre)} · ${esc(p.tipo)} · ${p.puntos_pendientes} pendientes`,
            pantallaMovil.matches ? { sticky: false, className: 'etiqueta-cauce' } : {});
          capa.on('click', (e) => { if (!modoAgregar) capa.openTooltip(e.latlng); });
        },
      }).addTo(capaCauces);
      campos.cauce.innerHTML = opciones.join('');
      campos.cauce.value = seleccionado;
    } catch (e) {
      avisar('No se pudieron cargar los cauces', true);
    }
  }
  $('btn-cauces').addEventListener('click', (ev) => {
    const visible = mapa.hasLayer(capaCauces);
    if (visible) mapa.removeLayer(capaCauces);
    else {
      mapa.addLayer(capaCauces);
      if (limitesCauces.isValid()) mapa.flyToBounds(limitesCauces, {
        paddingTopLeft: [30, 30], paddingBottomRight: [30, 80],
      });
    }
    ev.currentTarget.classList.toggle('activo', !visible);
    ev.currentTarget.setAttribute('aria-pressed', String(!visible));
  });

  // ---------- Tramos del río ----------
  let limitesTramos = L.latLngBounds([]);
  async function cargarTramos() {
    try {
      const datos = await pedir(`${API}/tramos`);
      capaTramos.clearLayers();
      limitesTramos = L.latLngBounds([]);
      const seleccionado = campos.tramo.value;
      const opciones = ['<option value="">Todos</option>'];
      L.geoJSON(datos, {
        pane: 'tramos',
        style: (f) => ({
          color: f.properties.detectados > 0 ? '#C62828' : '#0F6E56',
          weight: 10, opacity: 0.25, lineCap: 'round',
        }),
        onEachFeature: (f, capa) => {
          const p = f.properties;
          limitesTramos.extend(capa.getBounds());
          opciones.push(`<option value="${p.id}">${esc(p.nombre)}</option>`);
          const etiqueta = `${esc(p.nombre)}<br>${p.pendientes} pendiente${p.pendientes === 1 ? '' : 's'}`;
          if (pantallaMovil.matches) {
            capa.bindTooltip(etiqueta, { sticky: false, className: 'etiqueta-tramo' });
          } else {
            // Etiqueta al inicio del tramo para no tapar los puntos
            const inicio = f.geometry.coordinates[0];
            L.tooltip({ permanent: true, direction: 'bottom', offset: [0, 14], className: 'etiqueta-tramo' })
              .setLatLng([inicio[1], inicio[0]])
              .setContent(etiqueta)
              .addTo(capaTramos);
          }
          capa.on('click', () => {
            if (modoAgregar) return;
            campos.tramo.value = String(p.id);
            cargarPuntos(true);
          });
        },
      }).addTo(capaTramos);
      campos.tramo.innerHTML = opciones.join('');
      campos.tramo.value = seleccionado;
    } catch (e) {
      avisar('No se pudieron cargar los tramos del río', true);
    }
  }

  pantallaMovil.addEventListener('change', () => {
    cargarTramos();
    cargarCauces();
  });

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
  function obtenerUbicacion() {
    return new Promise((ok, mal) => {
      if (!navigator.geolocation) { mal(new Error('Tu navegador no permite ver la ubicación')); return; }
      navigator.geolocation.getCurrentPosition(
        ({ coords }) => ok(coords),
        (err) => mal(new Error(err.code === 1 ? 'Permite el acceso a tu ubicación para usar esta opción'
          : 'No se pudo obtener tu ubicación')),
        { enableHighAccuracy: true, timeout: 10000, maximumAge: 30000 },
      );
    });
  }
  function mostrarYo(coords) {
    const pos = [coords.latitude, coords.longitude];
    if (!marcadorYo) {
      marcadorYo = L.marker(pos, {
        icon: L.divIcon({ html: '<div class="yo"></div>', className: '', iconSize: [18, 18] }),
        zIndexOffset: 1000, title: 'Tu ubicación', interactive: false,
      }).addTo(mapa);
      circuloYo = L.circle(pos, { radius: coords.accuracy, weight: 1, color: '#1A73E8', fillOpacity: 0.08, interactive: false }).addTo(mapa);
    } else {
      marcadorYo.setLatLng(pos);
      circuloYo.setLatLng(pos).setRadius(coords.accuracy);
    }
    return pos;
  }
  $('btn-ubicacion').addEventListener('click', async () => {
    avisar('Buscando tu ubicación…');
    try {
      const pos = mostrarYo(await obtenerUbicacion());
      mapa.setView(pos, Math.max(mapa.getZoom(), 17));
      $('aviso').hidden = true;
    } catch (e) { avisar(e.message, true); }
  });

  // ---------- Ficha (hoja inferior) ----------
  const ficha = $('ficha');
  function mostrarFicha(abrir) {
    ficha.classList.toggle('abierta', abrir);
    ficha.setAttribute('aria-hidden', String(!abrir));
    $('fondo-ficha').hidden = !abrir;
    if (!abrir) {
      if (marcadorResaltado) {
        const m = marcadores.get(marcadorResaltado);
        if (m) m.setIcon(iconoEstado(m.options.estado));
        marcadorResaltado = null;
      }
      if (marcadorNuevo) { mapa.removeLayer(marcadorNuevo); marcadorNuevo = null; }
    }
  }
  $('btn-cerrar-ficha').addEventListener('click', () => mostrarFicha(false));
  $('fondo-ficha').addEventListener('click', () => mostrarFicha(false));
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') { mostrarFicha(false); abrirFiltros(false); abrirLogin(false); $('modal-visitas').hidden = true; salirModoAgregar(); }
  });

  function resaltar(folio) {
    if (marcadorResaltado && marcadorResaltado !== folio) {
      const ant = marcadores.get(marcadorResaltado);
      if (ant) ant.setIcon(iconoEstado(ant.options.estado));
    }
    const m = marcadores.get(folio);
    if (m) m.setIcon(iconoEstado(m.options.estado, true));
    marcadorResaltado = folio;
  }

  function marcarFotosRotas(contenedor) {
    contenedor.querySelectorAll('img').forEach((img) => {
      img.addEventListener('error', () => img.classList.add('sin-foto'), { once: true });
    });
  }

  // ---------- Ficha del punto (RF-M03 / RF-M08) ----------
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

    let acciones = '';
    if (puedeEditar()) {
      acciones = d.acciones.length
        ? `<h3>Cambiar estado</h3>
           <div class="acciones">${d.acciones.map((a) =>
             `<button type="button" class="btn-estado ${esc(a)}" data-estado="${esc(a)}">${esc(TEXTO_ACCION[a] || a)}</button>`).join('')}
           </div>
           <div id="zona-form-estado"></div>`
        : `<p class="nota-permiso">Tu rol no puede cambiar el estado de este punto.</p>`;
    }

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
        <div class="dato"><dt>Cauce</dt><dd>${d.cauce_nombre ? `${esc(d.cauce_nombre)} · ${esc(d.cauce_tipo)}` : 'Sin cauce'}</dd></div>
        <div class="dato"><dt>Descripción</dt><dd>${esc(d.descripcion || 'Sin descripción')}</dd></div>
        ${registro}
      </dl>
      ${acciones}
      <h3>Historial</h3>
      <ul class="historial">${historial || '<li>Sin movimientos</li>'}</ul>`;
  }

  async function abrirFicha(folio, centrar = false) {
    $('ficha-folio').textContent = folio;
    $('ficha-contenido').innerHTML = '<p style="color:var(--gris)">Cargando…</p>';
    mostrarFicha(true);
    resaltar(folio);
    try {
      const d = await pedir(conPublico(`${API}/incidencias/${encodeURIComponent(folio)}`));
      $('ficha-contenido').innerHTML = htmlFicha(d);
      marcarFotosRotas($('ficha-contenido'));
      $('ficha-contenido').querySelectorAll('.btn-estado').forEach((b) => {
        b.addEventListener('click', () => mostrarFormEstado(d.folio, b.dataset.estado));
      });
      if (centrar) mapa.setView([d.latitud, d.longitud], 18);
      return d;
    } catch (e) {
      mostrarFicha(false);
      throw e;
    }
  }

  // ---------- Cambiar estado ----------
  function mostrarFormEstado(folio, estado) {
    const zona = $('zona-form-estado');
    const fotoObligatoria = estado === 'Limpiado';
    zona.innerHTML = `
      <form class="form-ficha" id="form-estado" novalidate>
        <p class="nota-permiso">${esc(AYUDA_ACCION[estado] || '')}</p>
        <label>Comentario ${estado === 'Detectado' ? '' : '(opcional)'}
          <textarea id="estado-comentario" maxlength="300" placeholder="Ej. Se retiraron 4 llantas"></textarea>
        </label>
        <label class="foto-input">📷 ${fotoObligatoria ? 'Tomar foto de cómo quedó' : 'Agregar foto (opcional)'}
          <input id="estado-foto" type="file" accept="image/*" capture="environment">
        </label>
        <img id="estado-previa" class="foto-previa" alt="Vista previa" hidden>
        <p id="estado-error" class="error-form" hidden></p>
        <div class="panel-acciones">
          <button type="button" id="estado-cancelar" class="btn-secundario">Cancelar</button>
          <button type="submit" id="estado-guardar" class="btn-estado ${esc(estado)}">Guardar: ${esc(estado)}</button>
        </div>
      </form>`;
    const leerFoto = prepararCampoFoto($('estado-foto'), $('estado-previa'));
    zona.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    $('estado-cancelar').addEventListener('click', () => { zona.innerHTML = ''; });
    $('form-estado').addEventListener('submit', async (ev) => {
      ev.preventDefault();
      const error = $('estado-error');
      const comentario = $('estado-comentario').value.trim();
      const foto = leerFoto();
      error.hidden = true;
      if (fotoObligatoria && !foto) { error.textContent = 'La foto es obligatoria para marcar como limpiado'; error.hidden = false; return; }
      if (estado === 'Detectado' && !comentario) { error.textContent = 'Escribe por qué vuelve a Detectado'; error.hidden = false; return; }
      const btn = $('estado-guardar');
      btn.disabled = true;
      btn.textContent = 'Guardando…';
      try {
        await pedir(`${API}/incidencias/${encodeURIComponent(folio)}/estado`, {
          body: { estado, comentario, foto },
        });
        avisar(`${folio} ahora está en ${estado}`);
        await Promise.all([cargarPuntos(), cargarTramos(), cargarCauces()]);
        await abrirFicha(folio);
      } catch (e) {
        error.textContent = e.message;
        error.hidden = false;
        btn.disabled = false;
        btn.textContent = `Guardar: ${estado}`;
      }
    });
  }

  // ---------- Agregar punto ----------
  let modoAgregar = false;
  let marcadorNuevo = null;

  function entrarModoAgregar() {
    modoAgregar = true;
    mostrarFicha(false);
    abrirFiltros(false);
    $('banner-agregar').hidden = false;
    $('mapa').classList.add('modo-agregar');
  }
  function salirModoAgregar() {
    modoAgregar = false;
    $('banner-agregar').hidden = true;
    $('mapa').classList.remove('modo-agregar');
  }

  $('btn-agregar').addEventListener('click', () => (modoAgregar ? salirModoAgregar() : entrarModoAgregar()));
  $('btn-agregar-cancelar').addEventListener('click', salirModoAgregar);
  $('btn-agregar-gps').addEventListener('click', async () => {
    avisar('Buscando tu ubicación…');
    try {
      const pos = mostrarYo(await obtenerUbicacion());
      mapa.setView(pos, 18);
      $('aviso').hidden = true;
      colocarPuntoNuevo(L.latLng(pos));
    } catch (e) { avisar(e.message, true); }
  });
  mapa.on('click', (e) => { if (modoAgregar) colocarPuntoNuevo(e.latlng); });

  function colocarPuntoNuevo(latlng) {
    salirModoAgregar();
    if (marcadorNuevo) mapa.removeLayer(marcadorNuevo);
    marcadorNuevo = L.marker(latlng, {
      draggable: true, zIndexOffset: 2000, title: 'Nuevo punto (puedes arrastrarlo)',
      icon: L.divIcon({ html: '<div class="marcador-nuevo"></div>', className: '', iconSize: [30, 30], iconAnchor: [15, 30] }),
    }).addTo(mapa);
    marcadorNuevo.on('dragend', () => {
      const c = $('nuevo-coords');
      if (c) c.textContent = textoCoords(marcadorNuevo.getLatLng());
    });
    abrirFormNuevo();
  }

  const textoCoords = (ll) => `📍 ${ll.lat.toFixed(5)}, ${ll.lng.toFixed(5)} · puedes arrastrar el marcador`;

  function abrirFormNuevo() {
    $('ficha-folio').textContent = 'Nuevo punto';
    $('ficha-contenido').innerHTML = `
      <form class="form-ficha" id="form-nuevo" novalidate>
        <p id="nuevo-coords" class="coords">${textoCoords(marcadorNuevo.getLatLng())}</p>
        <label class="foto-input">📷 Tomar foto del problema
          <input id="nuevo-foto" type="file" accept="image/*" capture="environment">
        </label>
        <img id="nuevo-previa" class="foto-previa" alt="Vista previa" hidden>
        <div class="fila-dos">
          <label>Categoría
            <select id="nuevo-categoria">
              <option value="">Elige…</option>
              <option value="BAS">Basura sólida</option>
              <option value="VOL">Residuos voluminosos</option>
              <option value="DES">Descarga de agua residual</option>
              <option value="ERO">Erosión o daño en la orilla</option>
              <option value="TIR">Tiradero clandestino</option>
              <option value="OTR">Otro</option>
            </select>
          </label>
          <label>Prioridad
            <select id="nuevo-prioridad">
              <option>Alta</option><option selected>Media</option><option>Baja</option>
            </select>
          </label>
        </div>
        <label>Descripción
          <textarea id="nuevo-descripcion" maxlength="500" placeholder="Ej. Llantas y escombro junto al puente"></textarea>
        </label>
        <p id="nuevo-error" class="error-form" hidden></p>
        <div class="panel-acciones">
          <button type="button" id="nuevo-cancelar" class="btn-secundario">Cancelar</button>
          <button type="submit" id="nuevo-guardar" class="btn-primario">Guardar punto</button>
        </div>
      </form>`;
    mostrarFicha(true);
    $('form-nuevo').addEventListener('input', () => { $('nuevo-error').hidden = true; });
    const leerFoto = prepararCampoFoto($('nuevo-foto'), $('nuevo-previa'));
    // Las descargas de agua residual son prioridad alta por regla del catálogo
    $('nuevo-categoria').addEventListener('change', (e) => { if (e.target.value === 'DES') $('nuevo-prioridad').value = 'Alta'; });
    $('nuevo-cancelar').addEventListener('click', () => mostrarFicha(false));
    $('form-nuevo').addEventListener('submit', async (ev) => {
      ev.preventDefault();
      const error = $('nuevo-error');
      const categoria = $('nuevo-categoria').value;
      const descripcion = $('nuevo-descripcion').value.trim();
      const foto = leerFoto();
      const faltan = [!foto && 'la foto', !categoria && 'la categoría', !descripcion && 'la descripción'].filter(Boolean);
      if (faltan.length) { error.textContent = `Falta ${faltan.join(', ')}`; error.hidden = false; return; }
      error.hidden = true;
      const btn = $('nuevo-guardar');
      btn.disabled = true;
      btn.textContent = 'Guardando…';
      const { lat, lng } = marcadorNuevo.getLatLng();
      try {
        const r = await pedir(`${API}/incidencias`, {
          body: { categoria, prioridad: $('nuevo-prioridad').value, descripcion, foto, latitud: lat, longitud: lng },
        });
        mapa.removeLayer(marcadorNuevo);
        marcadorNuevo = null;
        avisar(`Punto ${r.folio} registrado`);
        await Promise.all([cargarPuntos(), cargarTramos(), cargarCauces()]);
        await abrirFicha(r.folio);
      } catch (e) {
        error.textContent = e.message;
        error.hidden = false;
        btn.disabled = false;
        btn.textContent = 'Guardar punto';
      }
    });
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
    salirModoAgregar();
    try {
      const d = await abrirFicha(folio, true);
      if (!marcadores.has(folio)) avisar(`${folio} no coincide con los filtros actuales`);
      const m = marcadores.get(folio);
      if (m) grupoPuntos.zoomToShowLayer(m, () => mapa.setView([d.latitud, d.longitud], Math.max(mapa.getZoom(), 18)));
    } catch (e) {
      avisar(e.status === 404 ? `No existe el punto ${folio}` : e.message, true);
    }
  });

  // ---------- Inicio ----------
  async function iniciar() {
    try {
      const sesion = await pedir('/api/auth/yo');
      usuario = sesion.usuario;
      modoDemo = sesion.modo_demo;
    } catch (e) { usuario = null; }
    actualizarSesionUI();
    await Promise.all([cargarTramos(), cargarCauces()]);
    if (!folioInicial) {
      const limites = L.latLngBounds([]);
      if (limitesTramos.isValid()) limites.extend(limitesTramos);
      if (limitesArroyos.isValid()) limites.extend(limitesArroyos);
      if (limites.isValid()) mapa.fitBounds(limites, {
        paddingTopLeft: [30, 60], paddingBottomRight: [30, 80],
      });
    }
    await cargarPuntos(false);
    // Permite abrir un punto directo con ?folio=INC-0012 (útil para el QR o el portal)
    if (folioInicial) {
      const f = normalizarFolio(folioInicial);
      if (f) abrirFicha(f, true).catch((e) => avisar(e.message, true));
    }
    try {
      if (!sessionStorage.getItem('visita-registrada')) {
        await pedir(conPublico(`${API}/visitas`), { method: 'POST' });
        sessionStorage.setItem('visita-registrada', '1');
      }
    } catch (e) { /* El contador no debe impedir usar el mapa. */ }
  }
  iniciar();
})();
