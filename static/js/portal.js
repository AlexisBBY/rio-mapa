(() => {
  'use strict';
  const {$, esc, avisar, pedir, prepararCampoFoto, iniciarSesion} = Comun;
  const pagina = document.body.dataset.pagina;
  const main = $('contenido');
  let usuario = null;
  const coord = () => usuario && ['Coordinador','Administrador'].includes(usuario.rol);
  const fecha = f => f ? new Date(f).toLocaleString('es-MX', {dateStyle:'medium', timeStyle:'short'}) : 'Sin fecha';
  const categorias = '<option value="">Elige una categoría</option><option value="BAS">Basura sólida</option><option value="VOL">Residuos voluminosos</option><option value="DES">Descarga de agua residual</option><option value="ERO">Erosión o daño en la orilla</option><option value="TIR">Tiradero clandestino</option><option value="OTR">Otro</option>';
  const estados = ['Recibida','En revisión','Atendida','Descartada'];
  const opcionesEstado = actual => estados.map(e => `<option${e === actual ? ' selected' : ''}>${e}</option>`).join('');
  let refrescarSesion = () => {};
  const sesion = iniciarSesion(u => { usuario = u; refrescarSesion(); });
  // Los botones de rol son creados por comun.js; el portal usa iconos Tabler.
  $('login-roles').querySelectorAll('button').forEach((b, i) => {
    const iconos = ['compass', 'users', 'settings'];
    b.textContent = b.textContent.replace(/^\S+\s*/, '');
    const icono = document.createElement('i');
    icono.className = `ti ti-${iconos[i]}`;
    icono.setAttribute('aria-hidden', 'true');
    b.prepend(icono, ' ');
  });
  const header = document.querySelector('.portal-header');
  const menu = $('menu-portal'), panelMenu = $('menu-movil');
  menu.onclick = () => {
    panelMenu.hidden = !panelMenu.hidden;
    menu.setAttribute('aria-expanded', String(!panelMenu.hidden));
  };
  document.addEventListener('keydown', e => {
    if (e.key === 'Escape') { panelMenu.hidden = true; menu.setAttribute('aria-expanded', 'false'); }
  });
  const cambiarBarra = () => header.classList.toggle('con-fondo', scrollY > 30 || pagina !== 'inicio');
  addEventListener('scroll', cambiarBarra, {passive:true}); cambiarBarra();
  $('pie-portal').innerHTML = `<div class="pie-interior"><div><a class="pie-marca" href="/"><img src="/static/favicon.svg" alt=""> Río Inteligente</a><p>Un río más limpio empieza con todos.</p></div><nav aria-label="Enlaces del pie"><a href="/">Inicio</a><a href="/mapa">Mapa</a><a href="/quejas">Quejas</a><a href="/donar">Donar</a><a href="/nosotros">Nosotros</a></nav><div><p>Proyecto Río Inteligente · UTTT</p><button id="acceso-brigadas" type="button">Acceso brigadas</button></div></div>`;
  $('acceso-brigadas').onclick = () => sesion.abrirLogin(true);
  const onda = `<svg class="onda" viewBox="0 0 1440 85" preserveAspectRatio="none" aria-hidden="true"><path d="M0 55C235 5 420 88 700 47S1160 15 1440 50V85H0Z"/></svg>`;
  const reducido = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const observador = !reducido && 'IntersectionObserver' in window ? new IntersectionObserver(entradas => {
    entradas.forEach(e => { if (e.isIntersecting) { e.target.classList.add('visible'); observador.unobserve(e.target); } });
  }, {threshold:0.12}) : null;
  function revelar(contenedor = document) {
    contenedor.querySelectorAll('.revelar:not([data-observado])').forEach((el, i) => {
      el.dataset.observado = '1';
      if (observador) { el.style.setProperty('--retraso', `${Math.min(i % 4, 3) * 80}ms`); observador.observe(el); }
      else el.classList.add('visible');
    });
  }
  const tituloPagina = (titulo, subtitulo) => `<section class="cabecera-pagina"><div class="contenedor"><span class="eyebrow">Río Inteligente · Comunidad</span><h1>${titulo}</h1><p>${subtitulo}</p></div>${onda}</section>`;

  if (pagina === 'donar') {
    main.innerHTML = `${tituloPagina('Donar o ayudar','Tu participación hace la diferencia para el río.')}<div class="contenedor contenido-pagina">
      <div class="tarjeta"><h2>Voluntariado</h2><p>Únete a las próximas jornadas de limpieza.</p><a class="boton" href="/?tipo=Jornada#feed">Ver jornadas</a></div>
      <div class="tarjeta"><h2>Donación en especie</h2><p>Puedes apoyar con bolsas, guantes, costales y herramientas.</p></div>
      <div class="tarjeta"><h2>Donación económica</h2><p>Banco: [Banco]<br>Titular: [Titular]<br>CLABE: [CLABE]</p><p>El comité informará cómo se utilizan las aportaciones. Confirma los datos antes de donar.</p></div>
      <a class="boton" href="mailto:[correo]">Contactar al comité</a></div>`;
  }
  if (pagina === 'nosotros') {
    main.innerHTML = `${tituloPagina('Somos Río Inteligente','Una herramienta comunitaria para organizar la limpieza del río, dar seguimiento a cada problema y mostrar los avances a todos.')}
      <section class="contenedor seccion revelar"><span class="sobretitulo">NUESTRO HOGAR</span><h2>El lugar</h2><p class="nosotros-texto">Santa María Quelites es una de las principales comunidades del municipio de Tepeji del Río de Ocampo, Hidalgo, junto con San Ignacio Nopala, Santa Ana Atzcapozaltongo y Santa María Magdalena. El nombre Tepeji viene de Tepexic, «en los peñascos o despeñaderos», en alusión a su ubicación a la orilla del río del mismo nombre.</p><div class="nosotros-cifras">${[['80,612','habitantes'],['393.4','km² de superficie'],['1558','fundación · 8 de octubre']].map(([n,t]) => `<div class="tarjeta"><strong>${n}</strong><span>${t}</span></div>`).join('')}</div></section>
      <section class="nosotros-fondo"><div class="contenedor seccion revelar"><span class="sobretitulo">EL AGUA QUE NOS UNE</span><h2>Nuestro río</h2><p class="nosotros-texto">La cuenca del río Tepeji se divide en dos: la alta, cuyas aguas bajan a la presa Taxhimay, en el Estado de México, donde el río principal es el San Jerónimo; y la baja, donde varios ríos se unen para formar el río Tepeji, que llega a la presa Requena. Ambas presas se construyeron para riego.</p><p class="nosotros-texto">La presa Taxhimay aporta gran parte del caudal. En temporada de lluvias el río puede desbordarse, por eso mantenerlo limpio también ayuda a prevenir inundaciones.</p>
      <div class="recorrido" aria-label="Recorrido: presa Taxhimay, río Tepeji, presa Requena"><svg viewBox="0 0 800 170" role="img" aria-label="Presa Taxhimay, río Tepeji y presa Requena"><path d="M145 55 C250 0 325 110 400 55 S550 0 655 55" fill="none" stroke="#3fa7d6" stroke-width="5" stroke-dasharray="8 6"/><circle cx="145" cy="55" r="25" fill="#1e6fb8"/><circle cx="400" cy="55" r="25" fill="#0f6e56"/><circle cx="655" cy="55" r="25" fill="#1e6fb8"/><path d="M133 54q6-6 12 0t12 0m-24 8q6-6 12 0t12 0M388 54q6-6 12 0t12 0m-24 8q6-6 12 0t12 0M643 54q6-6 12 0t12 0m-24 8q6-6 12 0t12 0" fill="none" stroke="white" stroke-width="2.5"/><g text-anchor="middle" fill="#10372f" font-size="17" font-weight="700"><text x="145" y="112">Presa Taxhimay</text><text x="400" y="112">Río Tepeji</text><text x="655" y="112">Presa Requena</text></g><text x="400" y="139" text-anchor="middle" fill="#49665b" font-size="12">Santa María Quelites · San Ignacio Nopala · Santiago Tlapanaloya</text></svg></div></div></section>
      <section class="contenedor seccion"><div class="revelar"><span class="sobretitulo">DE LA IDEA A LA ACCIÓN</span><h2>Qué hacemos</h2></div><div class="nosotros-rejilla">${[['map-2','Mapeamos los problemas','Ubicamos los puntos que necesitan atención.'],['calendar-event','Organizamos jornadas','Reunimos a la comunidad para limpiar el río.'],['camera-check','Damos seguimiento con evidencia','Registramos los avances con fotos y estados.'],['speakerphone','Informamos a la comunidad','Compartimos noticias, resultados y oportunidades para ayudar.']].map(([i,t,d]) => `<div class="tarjeta revelar"><i class="ti ti-${i}"></i><h3>${t}</h3><p>${d}</p></div>`).join('')}</div><a class="boton" href="/mapa"><i class="ti ti-map-2"></i> Ver mapa</a></section>
      <section class="nosotros-fondo"><div class="contenedor seccion"><div class="revelar"><span class="sobretitulo">UN SISTEMA PARA TODOS</span><h2>Los 7 módulos del sistema</h2></div><div class="nosotros-rejilla">${[['map-2','Mapa interactivo'],['message-report','Reportes ciudadanos'],['clipboard-list','Gestión de incidencias'],['calendar-event','Jornadas comunitarias'],['circle-check','Seguimiento y verificación'],['news','Información y publicaciones'],['heart-handshake','Colaboración y apoyo']].map(([i,t],n) => `<div class="tarjeta revelar"><i class="ti ti-${i}"></i><h3>${t}</h3>${n === 0 ? '<span class="tipo Logro">Este módulo</span>' : ''}</div>`).join('')}</div></div></section>
      <section class="contenedor seccion revelar"><span class="sobretitulo">LAS PERSONAS DETRÁS</span><h2>Equipo</h2><p>Equipo de desarrollo · Universidad Tecnológica de Tula-Tepeji (UTTT)</p><div class="nosotros-rejilla equipo-rejilla">${[['AB','Ángel Alexis Blas Castillo','23300065'],['JO','Jesús Enrique Olguín Martínez','25300691'],['DE','Didier Emilio Eisele Martínez','25301100'],['JL','Julio César Lugo Rodríguez','25300664']].map(([iniciales,nombre,matricula]) => `<div class="tarjeta equipo"><span class="avatar-equipo">${iniciales}</span><div><strong>${nombre}</strong><p>Matrícula ${matricula}</p></div></div>`).join('')}</div></section>
      <section class="contenedor seccion revelar"><div class="jornada-destacada"><div><span class="sobretitulo">HABLEMOS</span><h2>Contacto</h2><p>[correo]</p><a class="boton boton-calido" href="/quejas"><i class="ti ti-message-report"></i> Reportar un problema</a></div></div><div class="fuentes"><strong>Fuentes</strong> · <a href="https://www.ecured.cu/Tepeji_del_R%C3%ADo" target="_blank" rel="noopener noreferrer">EcuRed</a> · <a href="https://es.wikipedia.org/wiki/Tepeji_del_R%C3%ADo_de_Ocampo" target="_blank" rel="noopener noreferrer">Wikipedia</a> · <a href="https://tesiunam.dgb.unam.mx/" target="_blank" rel="noopener noreferrer">Tesis UNAM sobre la cuenca del río Tepeji (buscar en TESIUNAM)</a></div></section>`;
  }
  if (pagina === 'inicio') {
    main.innerHTML = `<section class="hero"><div id="hero-mapa" aria-hidden="true"></div><div class="hero-degradado"></div><div class="contenedor hero-contenido">
      <span class="eyebrow"><i class="ti ti-map-pin" aria-hidden="true"></i> Santa María Quelites · Tepeji del Río</span>
      <h1>Cuidemos juntos <em>nuestro río</em></h1><p>Un río más vivo comienza con una comunidad que se une.</p>
      <div class="hero-acciones"><a class="boton boton-claro" href="/mapa"><i class="ti ti-map-2"></i> Ver mapa del río</a><a class="boton boton-calido" href="/quejas"><i class="ti ti-alert-triangle"></i> Reportar un problema</a></div>
      </div><span class="hero-nota"><i class="ti ti-droplet"></i> Un esfuerzo de todos</span>${onda}</section>
      <section class="impacto contenedor revelar" aria-label="Nuestro impacto"><div id="resumen" class="estadisticas"><p>Cargando cifras…</p></div></section>
      <section class="contenedor seccion revelar"><div id="jornada" class="jornada-destacada"><p>Cargando próxima jornada…</p></div></section>
      <section id="antes-despues" class="contenedor seccion revelar" hidden><div class="seccion-titulo"><div><span class="sobretitulo">EL CAMBIO ES VISIBLE</span><h2>Antes y después</h2><p>Juntos transformamos los espacios que compartimos.</p></div><div class="comparador-flechas"><button id="anterior-par" aria-label="Comparación anterior"><i class="ti ti-arrow-left"></i></button><button id="siguiente-par" aria-label="Comparación siguiente"><i class="ti ti-arrow-right"></i></button></div></div>
      <div class="comparacion" id="comparacion"><img id="foto-antes" alt="Antes de la limpieza"><div class="capa-despues" id="capa-despues"><img id="foto-despues" alt="Después de la limpieza"></div><span class="etiqueta-antes">Antes</span><span class="etiqueta-despues">Después</span><div class="linea-comparacion" id="linea-comparacion"><span><i class="ti ti-arrows-horizontal"></i></span></div><input id="control-comparacion" type="range" min="0" max="100" value="50" aria-label="Revelar foto después de la limpieza"></div>
      <div class="comparacion-pie"><div><strong id="par-folio"></strong><span id="par-tramo"></span></div><a id="par-enlace" class="enlace-flecha" href="/mapa">Ver en el mapa <i class="ti ti-arrow-up-right"></i></a></div></section>
      <section class="contenedor seccion revelar"><span class="sobretitulo">NUESTRO PROGRESO</span><h2>Así avanza el río</h2><p>Los últimos seis meses de trabajo en comunidad.</p><div class="grafica-tarjeta"><div class="grafica-leyenda"><span><i class="leyenda-detectados"></i> Detectados</span><span><i class="leyenda-limpiados"></i> Limpiados</span></div><div id="grafica-avance"><p>Cargando gráfica…</p></div><p id="avance-resumen"></p></div></section>
      <section class="como-funciona"><div class="contenedor seccion"><div class="seccion-titulo revelar"><div><span class="sobretitulo">PASO A PASO</span><h2>Así cuidamos el río</h2><p>De un reporte a un lugar limpio, cada acción cuenta.</p></div></div><div class="pasos">${[['01','search','Se detecta','Identificamos el problema.','detectado'],['02','calendar-event','Se programa','Organizamos la jornada.','programado'],['03','sparkles','Se limpia','Trabajamos en equipo.','limpiado'],['04','circle-check','Se verifica','Cuidamos que siga limpio.','verificado']].map(([n,i,t,d,c]) => `<article class="paso revelar ${c}"><span class="paso-numero">${n}</span><div class="paso-icono"><i class="ti ti-${i}"></i></div><h3>${t}</h3><p>${d}</p></article>`).join('')}</div></div></section>
      <section id="feed" class="contenedor seccion"><div class="seccion-titulo revelar"><div><span class="sobretitulo">LO QUE PASA EN EL RÍO</span><h2>Noticias de la comunidad</h2><p>Historias, avisos y oportunidades para participar.</p></div><button id="nueva" class="accion" hidden><i class="ti ti-plus"></i> Nueva publicación</button></div><div class="chips" id="chips"></div><div id="publicaciones" class="feed-rejilla"></div><div class="centrado"><button id="mas" class="accion cargar-mas" hidden>Cargar más <i class="ti ti-arrow-down"></i></button></div></section>
      <section class="participa"><div class="contenedor seccion"><div class="seccion-titulo revelar"><div><span class="sobretitulo">HAGAMOS EQUIPO</span><h2>Hay muchas formas de ayudar</h2><p>Elige cómo quieres formar parte del cambio.</p></div></div><div class="participa-rejilla">
      <a class="participa-tarjeta revelar" href="/?tipo=Jornada#feed" id="ir-jornadas"><i class="ti ti-calendar-event"></i><h3>Únete a una jornada</h3><p>Comparte tu tiempo y transforma la ribera.</p><span>Ver jornadas <i class="ti ti-arrow-up-right"></i></span></a>
      <a class="participa-tarjeta revelar" href="/donar"><i class="ti ti-heart-handshake"></i><h3>Dona material o apoyo</h3><p>Los pequeños aportes hacen grandes cambios.</p><span>Cómo ayudar <i class="ti ti-arrow-up-right"></i></span></a>
      <a class="participa-tarjeta revelar" href="/nosotros"><i class="ti ti-users-group"></i><h3>Conoce el proyecto</h3><p>Descubre quiénes somos y qué nos mueve.</p><span>Sobre nosotros <i class="ti ti-arrow-up-right"></i></span></a></div></div></section>
      <div id="modal-publicacion" class="modal" hidden><form id="form-publicacion" class="modal-caja"><h2>Publicación</h2>
      <label>Tipo<select name="tipo"><option>Aviso</option><option>Jornada</option><option>Logro</option><option>Noticia</option></select></label>
      <label>Título<input name="titulo" maxlength="120" required></label><label>Contenido<textarea name="contenido" maxlength="10000" required></textarea></label>
      <label>Foto opcional<input id="pub-foto" type="file" accept="image/*"></label><img id="pub-previa" class="foto-previa" hidden alt="Vista previa">
      <div id="pub-jornada"><label>Fecha de la jornada<input name="fecha_evento" type="datetime-local"></label><label>Lugar<input name="lugar" maxlength="120"></label></div>
      <label><input name="fijada" type="checkbox"> Fijada</label><div class="panel-acciones"><button type="button" id="cancelar-pub" class="btn-secundario">Cancelar</button><button class="btn-primario">Guardar</button></div></form></div>
      <div id="modal-asistentes" class="modal" role="dialog" aria-modal="true" aria-labelledby="titulo-asistentes" hidden><div class="modal-caja"><h2 id="titulo-asistentes">Personas apuntadas</h2><div id="lista-asistentes"></div><button id="cerrar-asistentes" type="button" class="btn-secundario">Cerrar</button></div></div>`;
    const inscritosMemoria = new Set();
    function estaInscrito(id) {
      try { return localStorage.getItem('asistencia-' + id) === '1' || inscritosMemoria.has(id); } catch(e) { return inscritosMemoria.has(id); }
    }
    function guardarInscrito(id, inscrito) {
      if (inscrito) inscritosMemoria.add(id); else inscritosMemoria.delete(id);
      try { if (inscrito) localStorage.setItem('asistencia-' + id, '1'); else localStorage.removeItem('asistencia-' + id); } catch(e) { /* almacenamiento opcional */ }
    }
    function avatares(n) {
      return Array.from({length:Math.min(5,n)}, (_,i) => `<span class="avatar-asistencia avatar-${i}"><i class="ti ti-user"></i></span>`).join('') + (n > 5 ? `<span class="avatar-asistencia avatar-extra">+${n-5}</span>` : '');
    }
    function asistenciaHTML(j, oscuro = false) {
      const n = Number(j.asistentes) || 0, futura = j.fecha_evento && new Date(j.fecha_evento).getTime() > Date.now();
      return `<div class="asistencia ${oscuro ? 'asistencia-oscura' : ''}" data-asistencia="${j.id}" data-futura="${!!futura}"><div class="asistencia-resumen"><span class="avatares" aria-hidden="true">${avatares(n)}</span><span><strong class="asistencia-numero" ${n === 0 ? 'hidden' : ''}>${n}</strong><span class="asistencia-mensaje">${n === 0 ? 'Sé el primero en apuntarte' : n === 1 ? ' vecino va a ir' : ' vecinos van a ir'}</span></span></div>${futura ? `<button type="button" class="accion asistencia-boton">${estaInscrito(j.id) ? '<i class="ti ti-check"></i> Ya estás apuntado ✓ · Cancelar' : '<i class="ti ti-hand-stop"></i> Me apunto'}</button><form class="asistencia-form" hidden><label>¿Tu nombre? (opcional)<input name="nombre" maxlength="60" autocomplete="name"></label><button class="accion" type="submit">Confirmar</button><button class="asistencia-cerrar" type="button">Cerrar</button></form>` : ''}${coord() ? '<button type="button" class="asistencia-lista">Ver lista</button>' : ''}</div>`;
    }
    function actualizarAsistencia(id, n) {
      document.querySelectorAll(`[data-asistencia="${id}"]`).forEach(el => {
        const numero = el.querySelector('.asistencia-numero'), anterior = Number(numero.textContent) || 0;
        const mensaje = el.querySelector('.asistencia-mensaje');
        function mostrarNumero(valor) {
          numero.textContent = valor;
          numero.hidden = valor === 0;
          mensaje.textContent = valor === 0 ? 'Sé el primero en apuntarte' : valor === 1 ? ' vecino va a ir' : ' vecinos van a ir';
        }
        el.querySelector('.avatares').innerHTML = avatares(n);
        const boton = el.querySelector('.asistencia-boton');
        if (boton) boton.innerHTML = estaInscrito(id) ? '<i class="ti ti-check"></i> Ya estás apuntado ✓ · Cancelar' : '<i class="ti ti-hand-stop"></i> Me apunto';
        const form = el.querySelector('.asistencia-form'); if (form) form.hidden = true;
        if (reducido || anterior === n) mostrarNumero(n);
        else { let inicio; function paso(t) { if (!inicio) inicio = t; const p = Math.min((t-inicio)/450,1); mostrarNumero(Math.round(anterior+(n-anterior)*p)); if (p < 1 && numero.isConnected) requestAnimationFrame(paso); } requestAnimationFrame(paso); }
      });
      const publicacion = publicaciones.find(p => p.id === id); if (publicacion) publicacion.asistentes = n;
    }
    main.addEventListener('click', async e => {
      const el = e.target.closest('[data-asistencia]'); if (!el) return;
      const id = Number(el.dataset.asistencia);
      if (e.target.closest('.asistencia-cerrar')) { el.querySelector('.asistencia-form').hidden = true; return; }
      if (e.target.closest('.asistencia-boton')) {
        if (!estaInscrito(id)) { el.querySelector('.asistencia-form').hidden = false; el.querySelector('input').focus(); return; }
        const boton = el.querySelector('.asistencia-boton'); boton.disabled = true;
        try { const r = await pedir(`/api/feed/${id}/asistir`, {method:'DELETE'}); guardarInscrito(id,false); actualizarAsistencia(id,r.asistentes); }
        catch(err) { avisar(err.message,true); } finally { boton.disabled = false; }
      }
      if (e.target.closest('.asistencia-lista')) {
        try { const lista = await pedir(`/api/feed/${id}/asistentes`); $('lista-asistentes').innerHTML = lista.length ? `<ul>${lista.map(a => `<li>${esc(a.nombre || 'Sin nombre')} · ${esc(fecha(a.fecha))}</li>`).join('')}</ul>` : '<p>Aún no hay personas apuntadas.</p>'; $('modal-asistentes').hidden = false; }
        catch(err) { avisar(err.message,true); }
      }
    });
    main.addEventListener('submit', async e => {
      if (!e.target.matches('.asistencia-form')) return;
      e.preventDefault(); const form = e.target, el = form.closest('[data-asistencia]'), id = Number(el.dataset.asistencia), boton = form.querySelector('[type=submit]');
      boton.disabled = true;
      try { const r = await pedir(`/api/feed/${id}/asistir`, {body:{nombre:form.elements.nombre.value}}); guardarInscrito(id,true); actualizarAsistencia(id,r.asistentes); avisar(r.ya_registrado ? 'Ya estabas apuntado' : 'Te apuntaste a la jornada'); }
      catch(err) { avisar(err.message,true); } finally { boton.disabled = false; }
    });
    $('cerrar-asistentes').onclick = () => { $('modal-asistentes').hidden = true; };
    const mapaHero = L.map('hero-mapa', {zoomControl:false, attributionControl:false, dragging:false, scrollWheelZoom:false, doubleClickZoom:false, boxZoom:false, keyboard:false, touchZoom:false, tap:false}).setView([19.8531,-99.3478], 14);
    L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {maxZoom:19}).addTo(mapaHero);
    L.control.attribution({position:'bottomright', prefix:false}).addAttribution('&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>').addTo(mapaHero);
    pedir('/api/mapa/cauces').then(datos => {
      const capa = L.geoJSON(datos, {style:f => ({color:f.properties.tipo === 'Río' ? '#1E6FB8':'#3FA7D6', weight:f.properties.tipo === 'Río' ? 6:3, opacity:.9})}).addTo(mapaHero);
      if (capa.getBounds().isValid()) mapaHero.fitBounds(capa.getBounds(), {padding:[35,35], maxZoom:15, animate:false});
    }).catch(() => {});
    pedir('/api/mapa/incidencias').then(datos => {
      const colores = {Detectado:'#C62828', Programado:'#FB8C00', Limpiado:'#1E88E5', Verificado:'#43A047'};
      L.geoJSON(datos, {pointToLayer:(f,ll) => L.circleMarker(ll,{radius:5,color:'#fff',weight:1.5,fillColor:colores[f.properties.estado] || '#777',fillOpacity:1,interactive:false})}).addTo(mapaHero);
    }).catch(() => {});
    pedir('/api/portal/resumen').then(r => {
      $('resumen').innerHTML = [['limpiados_mes','Limpiados este mes','sparkles','limpiado'],['pendientes','Pendientes','alert-circle','programado'],['verificados_total','Verificados','circle-check','verificado'],['puntos_total','Puntos registrados','map-pin','detectado']].map(([k,t,i,c]) => `<div class="impacto-dato ${c}"><span class="impacto-icono"><i class="ti ti-${i}"></i></span><div><strong class="numero" data-numero="${Number(r[k]) || 0}">0</strong><span>${t}</span></div></div>`).join('');
      const numeros = $('resumen').querySelectorAll('[data-numero]');
      function contar() { numeros.forEach(el => { const fin = Number(el.dataset.numero); if (reducido) { el.textContent = fin; return; } let inicio; const paso = tiempo => { if (!inicio) inicio = tiempo; const p = Math.min((tiempo-inicio)/1100,1); el.textContent = Math.round(fin*(1-Math.pow(1-p,3))).toLocaleString('es-MX'); if (p < 1) requestAnimationFrame(paso); }; requestAnimationFrame(paso); }); }
      if ('IntersectionObserver' in window && !reducido) { const io = new IntersectionObserver(es => { if (es.some(e => e.isIntersecting)) { contar(); io.disconnect(); } }); io.observe($('resumen')); } else contar();
      mostrarJornada(r.proxima_jornada);
    }).catch(() => { $('resumen').textContent = 'No fue posible cargar las cifras.'; $('jornada').innerHTML = '<p>No fue posible cargar la próxima jornada. Consulta el feed para conocer novedades.</p>'; });
    function mostrarJornada(j) {
      if (!j) {
        $('jornada').innerHTML = `<div><span class="sobretitulo">NOS ENCONTRAMOS PRONTO</span><h2>La próxima jornada empieza contigo</h2><p>Aún no hay una jornada programada. Sigue el feed para enterarte de las novedades.</p><a href="#feed" class="boton boton-calido">Ver noticias <i class="ti ti-arrow-right"></i></a></div><i class="ti ti-calendar-event jornada-ilustracion"></i>`;
        return;
      }
      $('jornada').innerHTML = `<div class="jornada-info"><span class="sobretitulo">LA PRÓXIMA JORNADA</span><h2>${esc(j.titulo)}</h2><p><i class="ti ti-calendar-event"></i> ${esc(fecha(j.fecha_evento))}</p><p><i class="ti ti-map-pin"></i> ${esc(j.lugar || 'Lugar por confirmar')}</p>${asistenciaHTML(j,true)}<div class="jornada-acciones"><button class="boton boton-claro" id="calendario"><i class="ti ti-calendar-plus"></i> Agregar a mi calendario</button><a class="boton boton-contorno" id="whatsapp-jornada" target="_blank" rel="noopener noreferrer"><i class="ti ti-brand-whatsapp"></i> Compartir por WhatsApp</a></div></div><div class="cuenta"><span>FALTAN</span><div id="reloj-jornada" aria-live="off"></div></div>`;
      const fechaEvento = new Date(j.fecha_evento);
      function reloj() {
        const minutos = Math.max(0, Math.floor((fechaEvento - Date.now()) / 60000));
        $('reloj-jornada').innerHTML = [[Math.floor(minutos/1440),'días'],[Math.floor(minutos%1440/60),'horas'],[minutos%60,'min']].map(([n,t]) => `<div><strong>${String(n).padStart(2,'0')}</strong><small>${t}</small></div>`).join('');
      }
      reloj(); setInterval(reloj, 60000);
      $('whatsapp-jornada').href = 'https://wa.me/?text=' + encodeURIComponent(`${j.titulo} · ${fecha(j.fecha_evento)} · ${j.lugar || 'Lugar por confirmar'}\n${location.origin}/?tipo=Jornada#feed`);
      $('calendario').onclick = () => {
        const inicio = new Date(j.fecha_evento), fin = new Date(inicio.getTime() + 2 * 3600000);
        const utc = d => d.toISOString().replace(/[-:]/g,'').replace(/\.\d{3}/,'');
        const ics = s => String(s || '').replace(/\\/g,'\\\\').replace(/\n/g,'\\n').replace(/,/g,'\\,').replace(/;/g,'\\;');
        const contenido = ['BEGIN:VCALENDAR','VERSION:2.0','PRODID:-//Rio Inteligente//Jornadas//ES','BEGIN:VEVENT',`UID:jornada-${j.id}@rio-inteligente`,`DTSTAMP:${utc(new Date())}`,`DTSTART:${utc(inicio)}`,`DTEND:${utc(fin)}`,`SUMMARY:${ics(j.titulo)}`,`LOCATION:${ics(j.lugar)}`,`DESCRIPTION:${ics('Jornada comunitaria. Duración estimada: 2 horas.')}`,'END:VEVENT','END:VCALENDAR'].join('\r\n');
        const url = URL.createObjectURL(new Blob([contenido], {type:'text/calendar;charset=utf-8'}));
        const enlace = document.createElement('a'); enlace.href = url; enlace.download = 'jornada-rio.ics'; document.body.append(enlace); enlace.click(); enlace.remove(); setTimeout(() => URL.revokeObjectURL(url),1000);
      };
    }
    pedir('/api/portal/antes-despues').then(pares => {
      if (!pares.length) return;
      $('antes-despues').hidden = false;
      let indice = 0;
      function mostrarPar() {
        const p = pares[indice];
        $('foto-antes').src = p.foto_antes; $('foto-despues').src = p.foto_despues;
        $('foto-antes').alt = `Antes de la limpieza: ${p.categoria_nombre}`;
        $('foto-despues').alt = `Después de la limpieza: ${p.categoria_nombre}`;
        $('par-folio').textContent = `${p.folio} · ${p.categoria_nombre}`;
        $('par-tramo').textContent = p.tramo_nombre || 'Sin tramo asignado';
        $('par-enlace').href = '/mapa?folio=' + encodeURIComponent(p.folio);
        $('anterior-par').disabled = $('siguiente-par').disabled = pares.length < 2;
      }
      $('anterior-par').onclick = () => { indice = (indice + pares.length - 1) % pares.length; mostrarPar(); };
      $('siguiente-par').onclick = () => { indice = (indice + 1) % pares.length; mostrarPar(); };
      $('control-comparacion').oninput = e => $('comparacion').style.setProperty('--posicion', `${e.target.value}%`);
      mostrarPar();
    }).catch(() => {});
    pedir('/api/portal/avance').then(meses => {
      if (!meses.length) { $('grafica-avance').textContent = 'Sin datos disponibles.'; return; }
      const maximo = Math.max(1, ...meses.flatMap(m => [m.detectados,m.limpiados]));
      const etiquetas = ['ene','feb','mar','abr','may','jun','jul','ago','sep','oct','nov','dic'];
      const descripcion = meses.map(m => `${m.mes}: ${m.detectados} detectados, ${m.limpiados} limpiados`).join('; ');
      const barras = meses.map((m,i) => {
        const x = 65+i*110;
        return [['detectados','#e88787'],['limpiados','#1e88e5']].map(([k,color],j) => {
          const valor = Number(m[k]) || 0, alto = valor/maximo*150, bx = x+j*28;
          return `<rect class="barra-avance" x="${bx}" y="${190-alto}" width="22" height="${alto}" rx="4" fill="${color}"/><text x="${bx+11}" y="${180-alto}" text-anchor="middle">${valor}</text>`;
        }).join('') + `<text x="${x+25}" y="220" text-anchor="middle">${etiquetas[Number(m.mes.slice(5,7))-1]}</text>`;
      }).join('');
      $('grafica-avance').innerHTML = `<svg class="grafica-svg" viewBox="0 0 740 235" role="img" aria-label="${esc(descripcion)}"><line x1="40" y1="190" x2="720" y2="190" stroke="#cedfd5"/>${barras}</svg>`;
      $('avance-resumen').textContent = `Este mes se limpiaron ${meses[meses.length-1].limpiados} puntos`;
      const grafica = $('grafica-avance');
      if (!reducido && 'IntersectionObserver' in window) {
        const io = new IntersectionObserver(es => { if (es.some(e => e.isIntersecting)) { grafica.classList.add('animar'); io.disconnect(); } }, {threshold:.2}); io.observe(grafica);
      } else grafica.classList.add('animar');
    }).catch(() => { $('grafica-avance').textContent = 'No fue posible cargar la gráfica.'; });
    const tipos = ['Todos','Jornada','Logro','Aviso','Noticia'];
    const iconosTipo = {Todos:'layout-grid', Jornada:'calendar-event', Logro:'trophy', Aviso:'speakerphone', Noticia:'news'};
    let tipo = tipos.includes(new URLSearchParams(location.search).get('tipo')) ? new URLSearchParams(location.search).get('tipo') : 'Todos', paginaFeed = 1, publicaciones = [], versionFeed = 0;
    function chips() {
      $('chips').innerHTML = tipos.map(t => `<button type="button" data-tipo="${t}" class="${tipo === t ? 'activo' : ''}" aria-pressed="${tipo === t}"><i class="ti ti-${iconosTipo[t]}"></i> ${t}</button>`).join('');
      $('chips').querySelectorAll('button').forEach(b => b.onclick = () => { tipo = b.dataset.tipo; paginaFeed = 1; publicaciones = []; chips(); cargar(); });
    }
    const relativa = f => { const dias = Math.max(0, Math.floor((Date.now() - new Date(f)) / 86400000)); return dias ? `hace ${dias} día${dias === 1 ? '' : 's'}` : 'hoy'; };
    function pintar() {
      $('publicaciones').innerHTML = publicaciones.map(p => {
        const enlace = location.origin + '/#feed';
        const whatsapp = 'https://wa.me/?text=' + encodeURIComponent(`${p.titulo}\n${enlace}`);
        return `<article class="feed-tarjeta revelar ${p.fijada ? 'feed-destacada' : ''}">
          ${p.foto_url ? `<img class="feed-imagen" loading="lazy" src="${esc(p.foto_url)}" alt="Foto de la publicación">` : '<img class="feed-imagen" loading="lazy" src="/static/img/ejemplo/feed-jornada.svg" alt="Ilustración de un río y su comunidad">'}
          <div class="feed-cuerpo"><div class="feed-meta"><span class="tipo ${esc(p.tipo)}">${esc(p.tipo)}</span><small>${p.fijada ? '<i class="ti ti-pinned"></i> Fijada · ' : ''}${esc(relativa(p.fecha))}</small></div><h3>${esc(p.titulo)}</h3>
          ${p.autor ? `<small class="feed-autor">${esc(p.autor)}</small>` : ''}<p class="contenido-recortado">${esc(p.contenido)}</p><button class="enlace-texto" type="button" data-ver aria-expanded="false" hidden>Leer más</button>
          ${p.tipo === 'Jornada' ? `<div class="feed-evento"><span><i class="ti ti-calendar-event"></i> ${esc(fecha(p.fecha_evento))}</span><span><i class="ti ti-map-pin"></i> ${esc(p.lugar || 'Lugar por confirmar')}</span></div>${asistenciaHTML(p)}` : ''}
          <div class="feed-pie"><a href="${esc(whatsapp)}" target="_blank" rel="noopener noreferrer"><i class="ti ti-brand-whatsapp"></i> Compartir</a>${coord() ? `<div><button data-editar="${p.id}">Editar</button> <button data-ocultar="${p.id}">Ocultar</button></div>` : ''}</div></div></article>`;
      }).join('') || '<p>No hay publicaciones.</p>';
      $('publicaciones').querySelectorAll('[data-ver]').forEach(b => b.onclick = () => { const p = b.previousElementSibling; p.classList.toggle('contenido-recortado'); p.classList.toggle('contenido-completo'); const abierto = p.classList.contains('contenido-completo'); b.textContent = abierto ? 'Leer menos' : 'Leer más'; b.setAttribute('aria-expanded', String(abierto)); });
      $('publicaciones').querySelectorAll('[data-editar]').forEach(b => b.onclick = () => editar(publicaciones.find(p => p.id === Number(b.dataset.editar))));
      $('publicaciones').querySelectorAll('[data-ocultar]').forEach(b => b.onclick = async () => { if (!confirm('¿Ocultar esta publicación?')) return; try { await pedir(`/api/feed/${b.dataset.ocultar}`, {method:'DELETE'}); paginaFeed = 1; publicaciones = []; await cargar(); } catch(e) { avisar(e.message,true); } });
      revelar($('publicaciones'));
      requestAnimationFrame(actualizarLectura);
    }
    function actualizarLectura() {
      $('publicaciones').querySelectorAll('[data-ver]').forEach(b => {
        const texto = b.previousElementSibling;
        if (!texto.classList.contains('contenido-completo')) b.hidden = texto.scrollHeight <= texto.clientHeight;
      });
    }
    window.addEventListener('resize', actualizarLectura);
    if (document.fonts) document.fonts.ready.then(actualizarLectura);
    async function cargar() {
      const version = ++versionFeed, paginaSolicitada = paginaFeed, tipoSolicitado = tipo;
      $('mas').disabled = true;
      try {
        const r = await pedir(`/api/feed?pagina=${paginaSolicitada}${tipoSolicitado === 'Todos' ? '' : '&tipo=' + encodeURIComponent(tipoSolicitado)}`);
        if (version !== versionFeed) return;
        publicaciones.push(...r.publicaciones); pintar(); $('mas').hidden = !r.hay_mas;
      } catch(e) { if (version === versionFeed) { if (paginaSolicitada > 1) paginaFeed--; avisar(e.message,true); } }
      finally { if (version === versionFeed) $('mas').disabled = false; }
    }
    $('mas').onclick = () => { paginaFeed++; cargar(); };
    const form = $('form-publicacion'), leerFoto = prepararCampoFoto($('pub-foto'), $('pub-previa'));
    let editando = null;
    function mostrarCampos() { $('pub-jornada').hidden = form.elements.tipo.value !== 'Jornada'; }
    form.elements.tipo.onchange = mostrarCampos;
    function editar(p = null) {
      editando = p; form.reset(); $('pub-previa').hidden = true;
      if (p) {
        for (const k of ['tipo','titulo','contenido','lugar']) form.elements[k].value = p[k] || '';
        form.elements.fijada.checked = !!p.fijada;
        if (p.fecha_evento) { const d = new Date(p.fecha_evento); form.elements.fecha_evento.value = new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0,16); }
      }
      mostrarCampos(); $('modal-publicacion').hidden = false;
    }
    $('nueva').onclick = () => editar();
    $('cancelar-pub').onclick = () => { $('modal-publicacion').hidden = true; };
    form.onsubmit = async e => {
      e.preventDefault();
      const d = Object.fromEntries(new FormData(form)); d.fijada = form.elements.fijada.checked;
      delete d['']; d.foto = $('pub-foto').files.length ? leerFoto() : null;
      if ($('pub-foto').files.length && !d.foto) { avisar('Espera a que se prepare la foto',true); return; }
      try { await pedir(editando ? `/api/feed/${editando.id}` : '/api/feed', {method:editando ? 'PUT':'POST',body:d}); $('modal-publicacion').hidden = true; paginaFeed = 1; publicaciones = []; await cargar(); avisar('Publicación guardada'); } catch(err) { avisar(err.message,true); }
    };
    refrescarSesion = () => { $('nueva').hidden = !coord(); pintar(); document.querySelectorAll('#jornada [data-asistencia]').forEach(el => { let b = el.querySelector('.asistencia-lista'); if (coord() && !b) { b = document.createElement('button'); b.type = 'button'; b.className = 'asistencia-lista'; b.textContent = 'Ver lista'; el.append(b); } else if (!coord() && b) b.remove(); }); };
    $('ir-jornadas').onclick = e => { e.preventDefault(); tipo = 'Jornada'; paginaFeed = 1; publicaciones = []; chips(); cargar(); $('feed').scrollIntoView({behavior:reducido ? 'auto' : 'smooth'}); };
    chips(); cargar();
  }
  if (pagina === 'quejas') {
    main.innerHTML = `${tituloPagina('Reportar un problema','Cuéntanos qué sucede. No necesitas iniciar sesión.')}<div class="contenedor contenido-pagina"><form id="form-queja" class="tarjeta">
      <label>Categoría<select name="categoria" required>${categorias}</select></label><label>Descripción<textarea name="descripcion" minlength="10" maxlength="1000" required></textarea></label>
      <label>Foto opcional<input type="file" id="queja-foto" accept="image/*"></label><img id="queja-previa" class="foto-previa" alt="Vista previa" hidden>
      <p>El minimapa muestra los reportes registrados. Para reportar basura, indica la ubicación: usa tu ubicación o toca el mapa y arrastra el marcador. En otras categorías es opcional. Los reportes con ubicación aparecen en el mapa público junto con su descripción y foto; no incluyas datos personales en ellos.</p><button id="ubicacion" class="accion" type="button">Usar mi ubicación</button><div id="mini-mapa"></div><p id="coords">Sin ubicación seleccionada para el nuevo reporte</p><button id="quitar-ubicacion" type="button">Quitar ubicación</button>
      <label>Nombre (opcional)<input name="nombre" maxlength="80"></label><label>Contacto (opcional)<input name="contacto" maxlength="120"></label><small>Estos datos solo los verá el coordinador.</small>
      <label class="trampa" aria-hidden="true">Sitio web<input name="sitio_web" tabindex="-1" autocomplete="off"></label><p><button class="accion">Enviar reporte</button></p></form>
      <div id="resultado-queja" class="tarjeta" hidden></div><section class="tarjeta"><h2>Consultar mi reporte</h2><form id="form-consulta"><label>Folio<input name="folio" placeholder="QJ-0001" required></label><button class="accion">Consultar</button></form><div id="consulta"></div></section>
      <section id="panel-quejas" hidden><h2>Quejas recibidas</h2><label>Filtrar por estado <select id="filtro-quejas"><option value="">Todas</option>${opcionesEstado('')}</select></label><div id="lista-quejas"></div></section></div>`;
    const mapa = L.map('mini-mapa').setView([19.8531,-99.3478], 14);
    L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {maxZoom:19, attribution:'&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>'}).addTo(mapa);
    const reportesMapa = L.layerGroup().addTo(mapa);
    async function cargarReportesMapa() {
      try {
        const datos = await pedir('/api/mapa/incidencias?publico=1');
        reportesMapa.clearLayers();
        datos.features.forEach(f => {
          const [lng, lat] = f.geometry.coordinates, p = f.properties;
          L.circleMarker([lat, lng], {
            radius: 8, weight: 2, color: '#fff',
            fillColor: {Detectado:'#c62828', Programado:'#d77906', Limpiado:'#1e88e5', Verificado:'#43a047'}[p.estado] || '#0f6e56',
            fillOpacity: 0.9,
          }).bindPopup(`<strong>${esc(p.folio)}</strong><br>${esc(p.categoria_nombre)} · ${esc(p.estado)}<br><a href="/mapa?folio=${encodeURIComponent(p.folio)}">Ver reporte</a>`).addTo(reportesMapa);
        });
      } catch (err) { avisar('No se pudieron cargar los reportes en el minimapa', true); }
    }
    cargarReportesMapa();
    let marca = null;
    function colocar(ll) {
      if (!marca) { marca = L.marker(ll, {draggable:true}).addTo(mapa); marca.on('dragend', () => colocar(marca.getLatLng())); }
      else marca.setLatLng(ll);
      $('coords').textContent = `${ll.lat.toFixed(6)}, ${ll.lng.toFixed(6)}`;
    }
    mapa.on('click', e => colocar(e.latlng));
    $('ubicacion').onclick = () => {
      if (!navigator.geolocation) { avisar('Tu navegador no permite obtener la ubicación',true); return; }
      navigator.geolocation.getCurrentPosition(p => { const ll = L.latLng(p.coords.latitude,p.coords.longitude); colocar(ll); mapa.setView(ll,17); }, () => avisar('No se pudo obtener tu ubicación',true), {enableHighAccuracy:true,timeout:10000});
    };
    $('quitar-ubicacion').onclick = () => { if (marca) mapa.removeLayer(marca); marca = null; $('coords').textContent = 'Sin ubicación seleccionada para el nuevo reporte'; };
    const leerFoto = prepararCampoFoto($('queja-foto'), $('queja-previa'));
    $('form-queja').onsubmit = async e => {
      e.preventDefault(); const form = e.currentTarget, d = Object.fromEntries(new FormData(form));
      d.foto = $('queja-foto').files.length ? leerFoto() : null; if ($('queja-foto').files.length && !d.foto) { avisar('Espera a que se prepare la foto',true); return; }
      if (marca) { d.latitud = marca.getLatLng().lat; d.longitud = marca.getLatLng().lng; }
      if (d.categoria === 'BAS' && !marca) { avisar('Marca la ubicación de la basura en el mapa',true); return; }
      const btn = form.querySelector('[type=submit],button:not([type])'); btn.disabled = true;
      try { const r = await pedir('/api/quejas',{body:d}); $('resultado-queja').hidden = false; $('resultado-queja').innerHTML = `<p>Tu folio es <strong>${esc(r.folio)}</strong>. Guárdalo para consultar tu reporte abajo.</p>${r.folio_incidencia ? `<a class="boton" href="/mapa?folio=${encodeURIComponent(r.folio_incidencia)}">Ver reporte en el mapa</a>` : '<p>Sin ubicación, el reporte no aparece en el mapa.</p>'}`; form.reset(); $('queja-previa').hidden = true; $('quitar-ubicacion').click(); if (r.folio_incidencia) cargarReportesMapa(); if (coord()) cargarQuejas(); } catch(err) { avisar(err.message,true); } finally { btn.disabled = false; }
    };
    $('form-consulta').onsubmit = async e => {
      e.preventDefault();
      try { const q = await pedir('/api/quejas/' + encodeURIComponent(e.currentTarget.elements.folio.value.trim())); $('consulta').innerHTML = `<p><strong>${esc(q.folio)}</strong> · ${esc(q.categoria)} · ${esc(q.estado)}</p><p>${esc(q.respuesta || 'Aún no hay respuesta.')}</p><small>${esc(fecha(q.fecha))}</small>${q.folio_incidencia ? `<p><a href="/mapa?folio=${encodeURIComponent(q.folio_incidencia)}">Ver en el mapa</a></p>` : ''}`; } catch(err) { avisar(err.message,true); }
    };
    async function cargarQuejas() {
      try {
        const qs = await pedir('/api/quejas?estado=' + encodeURIComponent($('filtro-quejas').value));
        $('lista-quejas').innerHTML = qs.map(q => `<article class="tarjeta" data-folio="${esc(q.folio)}"><h3>${esc(q.folio)} · ${esc(q.categoria)}</h3><p>${esc(q.descripcion)}</p><p>${esc(q.nombre || 'Sin nombre')} · ${esc(q.contacto || 'Sin contacto')} · ${esc(fecha(q.fecha))}</p><p>${q.latitud === null ? 'Sin ubicación' : `${esc(q.latitud)}, ${esc(q.longitud)}`}</p>${q.foto_url ? `<img class="foto-publicacion" src="${esc(q.foto_url)}" alt="Foto del reporte">` : ''}<label>Estado<select class="estado">${opcionesEstado(q.estado)}</select></label><label>Respuesta<textarea class="respuesta">${esc(q.respuesta || '')}</textarea></label><button class="accion guardar">Responder / cambiar estado</button> ${q.folio_incidencia ? `<a href="/mapa?folio=${encodeURIComponent(q.folio_incidencia)}">${esc(q.folio_incidencia)}</a>` : `<button class="convertir" ${q.latitud === null ? 'disabled title="Necesita ubicación"' : ''}>Convertir en punto del mapa</button>`}</article>`).join('') || '<p>No hay quejas.</p>';
        $('lista-quejas').querySelectorAll('article').forEach(el => {
          el.querySelector('.guardar').onclick = async () => { try { await pedir('/api/quejas/' + encodeURIComponent(el.dataset.folio), {method:'PATCH',body:{estado:el.querySelector('.estado').value,respuesta:el.querySelector('.respuesta').value}}); avisar('Queja actualizada'); cargarQuejas(); } catch(e) { avisar(e.message,true); } };
          const b = el.querySelector('.convertir'); if (b) b.onclick = async () => { try { const r = await pedir('/api/quejas/' + encodeURIComponent(el.dataset.folio) + '/convertir',{body:{}}); avisar(`Punto ${r.folio_incidencia} creado`); cargarQuejas(); } catch(e) { avisar(e.message,true); } };
        });
      } catch(e) { avisar(e.message,true); }
    }
    $('filtro-quejas').onchange = cargarQuejas;
    refrescarSesion = () => { $('panel-quejas').hidden = !coord(); if (coord()) cargarQuejas(); };
  }
  revelar();
})();
