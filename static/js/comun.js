/* Utilidades y sesión compartidas por el portal. */
(() => {
  'use strict';
  const $ = id => document.getElementById(id);
  const esc = t => String(t ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  let temporizador;
  function avisar(texto, error = false) {
    const el = $('aviso');
    el.textContent = error ? `${texto} (toca para cerrar)` : texto;
    el.classList.toggle('error', error);
    el.classList.toggle('fijo', error);
    el.hidden = false;
    clearTimeout(temporizador);
    if (!error) temporizador = setTimeout(() => { el.hidden = true; }, 3500);
  }
  $('aviso').addEventListener('click', e => { e.currentTarget.hidden = true; });
  async function pedir(url, opciones = {}) {
    const conf = {headers: {Accept: 'application/json'}, credentials: 'same-origin', ...opciones};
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
      if (r.status === 401) window.dispatchEvent(new Event('sesion-expirada'));
      throw e;
    }
    return datos;
  }
  async function comprimirFoto(archivo) {
    if (!archivo.type.startsWith('image/')) throw new Error('El archivo debe ser una imagen');
    const url = URL.createObjectURL(archivo);
    try {
      const img = await new Promise((ok, mal) => {
        const i = new Image(); i.onload = () => ok(i); i.onerror = () => mal(new Error('No se pudo leer la foto')); i.src = url;
      });
      let lado = 1280;
      for (let intento = 0; intento < 8; intento++) {
        const escala = Math.min(1, lado / Math.max(img.width, img.height));
        const c = document.createElement('canvas');
        c.width = Math.round(img.width * escala); c.height = Math.round(img.height * escala);
        c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
        for (const calidad of [0.8, 0.65, 0.5]) {
          const data = c.toDataURL('image/jpeg', calidad);
          if (Math.ceil((data.length - data.indexOf(',') - 1) * 3 / 4) <= 300 * 1024) return data;
        }
        lado = Math.round(lado * 0.75);
      }
      throw new Error('No se pudo reducir la foto a 300 KB');
    } finally { URL.revokeObjectURL(url); }
  }
  function prepararCampoFoto(input, previa) {
    let foto = null, version = 0;
    input.addEventListener('change', async () => {
      const actual = ++version; foto = null; previa.hidden = true;
      if (!input.files[0]) return;
      try {
        const resultado = await comprimirFoto(input.files[0]);
        if (actual !== version) return;
        foto = resultado; previa.src = foto; previa.hidden = false;
      } catch (e) { avisar(e.message, true); input.value = ''; }
    });
    return () => foto;
  }
  function iniciarSesion(cambio) {
    let usuario = null, demo = false, elegido = null, enCurso = false;
    const roles = [
      {rol:'Coordinador', correo:'coordinacion@rio.local', icono:'🧭'},
      {rol:'Brigadista', correo:'brigada1@rio.local', icono:'🧹'},
      {rol:'Administrador', correo:'admin@rio.local', icono:'⚙️'},
    ];
    function actualizar() { $('btn-sesion').textContent = usuario ? 'Salir' : 'Entrar'; cambio(usuario, demo); }
    function abrir(si) { $('modal-login').hidden = !si; $('login-error').hidden = true; }
    async function entrar(url, body) {
      if (enCurso) return;
      enCurso = true;
      try {
        usuario = await pedir(url, {body}); abrir(false); $('login-password').value = '';
        if (elegido) { try { localStorage.setItem('ultimo-rol', elegido.rol); } catch (e) { /* opcional */ } }
        actualizar(); avisar(`Hola, ${usuario.nombre.split(' ')[0]}`);
      } catch (e) { $('login-error').textContent = e.message; $('login-error').hidden = false; }
      finally { enCurso = false; }
    }
    roles.forEach(rol => {
      const b = document.createElement('button'); b.type = 'button'; b.className = 'login-rol'; b.textContent = `${rol.icono} ${rol.rol}`;
      b.setAttribute('aria-pressed', 'false');
      b.onclick = () => {
        for (const otro of $('login-roles').children) otro.setAttribute('aria-pressed', String(otro === b));
        if (demo) { elegido = rol; entrar('/api/auth/demo', {rol:rol.rol}); return; }
        elegido = rol; $('login-correo').value = rol.correo;
        $('login-correo-campo').hidden = true; $('login-password-campo').hidden = false; $('login-password').focus();
      };
      $('login-roles').appendChild(b);
    });
    $('login-otro-correo').onclick = () => { elegido = null; $('login-correo').value = ''; $('login-correo-campo').hidden = false; $('login-password-campo').hidden = false; $('login-correo').focus(); };
    $('form-login').onsubmit = e => { e.preventDefault(); entrar('/api/auth/login', {correo:$('login-correo').value, password:$('login-password').value}); };
    $('btn-login-cancelar').onclick = () => abrir(false);
    $('modal-login').onclick = e => { if (e.target.id === 'modal-login') abrir(false); };
    $('btn-sesion').onclick = async () => {
      if (!usuario) { abrir(true); return; }
      try { await pedir('/api/auth/logout', {body:{}}); } catch (e) { avisar(e.message, true); return; }
      usuario = null; actualizar(); avisar('Cerraste sesión');
    };
    window.addEventListener('sesion-expirada', () => { usuario = null; actualizar(); });
    const lista = pedir('/api/auth/yo').then(s => { usuario = s.usuario; demo = s.modo_demo; actualizar(); }).catch(e => { actualizar(); avisar(e.message, true); });
    return {abrirLogin: abrir, lista};
  }
  window.Comun = { $, esc, avisar, pedir, comprimirFoto, prepararCampoFoto, iniciarSesion };
})();
