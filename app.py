"""Río Inteligente · Módulo Mapa interactivo (API Flask).

Muestra las incidencias en el mapa y, para usuarios con sesión, permite
registrar puntos nuevos y cambiar su estado (con historial y fotos).
"""
import base64
import csv
import hashlib
import io
import json
import os
import re
import secrets
import time
import threading
from datetime import date, datetime
from functools import wraps
from xml.sax.saxutils import escape
from zoneinfo import ZoneInfo

import psycopg
from psycopg.rows import dict_row
from dotenv import load_dotenv
from flask import Flask, Response, abort, jsonify, redirect, request, send_from_directory, session
from werkzeug.security import check_password_hash
from werkzeug.middleware.proxy_fix import ProxyFix
from markupsafe import escape as escapar_html

load_dotenv()

DATABASE_URL = os.getenv("DATABASE_URL")
MODO_DEMO = os.getenv("MODO_DEMO") == "1"
DIAS_VERIFICADO_VISIBLE = 60
MAX_FOTO_BYTES = 300 * 1024          # RNF-02: fotos de máximo 300 KB
DISTANCIA_MAX_TRAMO_M = 400          # un punto se asigna al tramo más cercano si está a menos de esto
DISTANCIA_MAX_CAUCE_M = 150

CATEGORIAS = {
    "BAS": "Basura sólida",
    "VOL": "Residuos voluminosos",
    "DES": "Descarga de agua residual",
    "ERO": "Erosión o daño en la orilla",
    "TIR": "Tiradero clandestino",
    "OTR": "Otro",
}
ESTADOS = ("Detectado", "Programado", "Limpiado", "Verificado")
PRIORIDADES = ("Alta", "Media", "Baja")
FOLIO_RE = re.compile(r"^INC-\d{4}$")

COORD = {"Coordinador", "Administrador"}
TODOS = {"Brigadista", "Coordinador", "Administrador"}
# Cambios de estado permitidos: estado actual -> {nuevo estado: roles que pueden hacerlo}
TRANSICIONES = {
    "Detectado": {"Programado": COORD, "Limpiado": TODOS},
    "Programado": {"Limpiado": TODOS, "Detectado": COORD},
    "Limpiado": {"Verificado": COORD, "Detectado": COORD},
    "Verificado": {"Detectado": COORD},
}
ESTADOS_CON_FOTO = {"Limpiado"}      # la brigada debe dejar foto del "después"

FIRMAS_IMAGEN = {
    b"\xff\xd8\xff": "image/jpeg",
    b"\x89PNG\r\n\x1a\n": "image/png",
    b"RIFF": "image/webp",
}

app = Flask(__name__, static_folder="static", static_url_path="/static")
app.wsgi_app = ProxyFix(app.wsgi_app, x_for=1, x_proto=1, x_host=1)
app.json.ensure_ascii = False
app.config.update(
    SECRET_KEY=os.getenv("SECRET_KEY") or secrets.token_hex(32),
    SESSION_COOKIE_HTTPONLY=True,
    SESSION_COOKIE_SAMESITE="Lax",
    SESSION_COOKIE_SECURE=os.getenv("PRODUCCION") == "1",
    MAX_CONTENT_LENGTH=1 * 1024 * 1024,
)
if not os.getenv("SECRET_KEY"):
    app.logger.warning("Falta SECRET_KEY en .env: las sesiones se cerrarán al reiniciar el servidor")

app.add_url_rule("/favicon.ico", "favicon", lambda: redirect("/static/favicon.svg"))


class ErrorCliente(Exception):
    """Error en los datos que mandó el usuario (responde 400 o el código indicado)."""

    def __init__(self, mensaje, codigo=400):
        super().__init__(mensaje)
        self.codigo = codigo


def conectar():
    if not DATABASE_URL:
        raise RuntimeError("Falta DATABASE_URL en el archivo .env")
    return psycopg.connect(DATABASE_URL, row_factory=dict_row, connect_timeout=10)


# ---------------------------------------------------------------- sesión

def usuario_actual():
    """Usuario con sesión iniciada o None."""
    if "usuario_id" not in session:
        return None
    return {"id": session["usuario_id"], "nombre": session["nombre"], "rol": session["rol"]}


def requiere_rol(roles):
    def decorador(fn):
        @wraps(fn)
        def envoltura(*args, **kwargs):
            u = usuario_actual()
            if not u:
                raise ErrorCliente("Inicia sesión para hacer esto", 401)
            if u["rol"] not in roles:
                raise ErrorCliente("Tu rol no tiene permiso para hacer esto", 403)
            return fn(u, *args, **kwargs)
        return envoltura
    return decorador


def es_publico() -> bool:
    # Sin sesión siempre es vista pública; con sesión se puede forzar con ?publico=1
    return usuario_actual() is None or request.args.get("publico") in ("1", "true", "si")


# ---------------------------------------------------------------- utilidades

def leer_fecha(nombre):
    valor = request.args.get(nombre)
    if not valor:
        return None
    try:
        return date.fromisoformat(valor)
    except ValueError:
        raise ErrorCliente(f"La fecha '{nombre}' debe tener el formato AAAA-MM-DD")


def leer_opcion(nombre, permitidos):
    valor = request.args.get(nombre)
    if not valor:
        return None
    if valor not in permitidos:
        raise ErrorCliente(f"Valor no válido para '{nombre}': {valor}")
    return valor


def cuerpo_json():
    datos = request.get_json(silent=True)
    if not isinstance(datos, dict):
        raise ErrorCliente("Datos no válidos")
    return datos


def texto(datos, campo, maximo, obligatorio=False):
    valor = (datos.get(campo) or "").strip()
    if obligatorio and not valor:
        raise ErrorCliente(f"Falta el campo '{campo}'")
    if len(valor) > maximo:
        raise ErrorCliente(f"'{campo}' es demasiado largo (máximo {maximo} caracteres)")
    return valor or None


def guardar_foto(con, foto_b64, usuario_id):
    """Guarda una foto en base64 (data URL o base64 simple) y devuelve su URL."""
    if not foto_b64:
        return None
    if "," in foto_b64[:100]:
        foto_b64 = foto_b64.split(",", 1)[1]
    try:
        datos = base64.b64decode(foto_b64, validate=True)
    except (ValueError, TypeError):
        raise ErrorCliente("La foto no es válida")
    if len(datos) > MAX_FOTO_BYTES:
        raise ErrorCliente("La foto pesa más de 300 KB")
    tipo = next((t for firma, t in FIRMAS_IMAGEN.items() if datos.startswith(firma)), None)
    if not tipo or (tipo == "image/webp" and datos[8:12] != b"WEBP"):
        raise ErrorCliente("La foto debe ser JPG, PNG o WEBP")
    fila = con.execute(
        "INSERT INTO foto (tipo, datos, subida_por) VALUES (%s, %s, %s) RETURNING id",
        (tipo, datos, usuario_id),
    ).fetchone()
    return f"/api/fotos/{fila['id']}"


def acciones_permitidas(estado, rol):
    return [nuevo for nuevo, roles in TRANSICIONES.get(estado, {}).items() if rol in roles]


# Fecha en que la incidencia pasó a Verificado (o su fecha de registro si no hay historial).
SQL_FECHA_VERIFICADO = """
    COALESCE((SELECT max(h.fecha) FROM historial_estado h
              WHERE h.folio_incidencia = i.folio AND h.estado = 'Verificado'), i.fecha)
"""


# ---------------------------------------------------------------- páginas

def servir_pagina(nombre):
    with open(os.path.join(app.static_folder, nombre), encoding="utf-8") as archivo:
        html = archivo.read()
    return Response(html.replace("{{BASE_URL}}", str(escapar_html(request.host_url.rstrip("/")))),
                    content_type="text/html; charset=utf-8")


@app.get("/")
def inicio():
    if "folio" in request.args:
        return redirect("/mapa?" + request.query_string.decode("ascii"))
    return servir_pagina("inicio.html")


@app.get("/mapa")
def pagina_mapa():
    return servir_pagina("index.html")


@app.get("/<pagina>")
def pagina_portal(pagina):
    if pagina not in ("quejas", "donar", "nosotros"):
        abort(404)
    return servir_pagina(pagina + ".html")


@app.get("/reporte")
def pagina_reporte():
    return servir_pagina("reporte.html")


# ---------------------------------------------------------------- autenticación

@app.post("/api/auth/login")
def login():
    datos = cuerpo_json()
    correo = (datos.get("correo") or "").strip().lower()
    password = datos.get("password") or ""
    if not correo or not password:
        raise ErrorCliente("Escribe tu correo y tu contraseña")
    with conectar() as con:
        u = con.execute(
            "SELECT id, nombre, rol, password_hash, activo FROM usuario WHERE lower(correo) = %s",
            (correo,),
        ).fetchone()
    if not u or not u["activo"] or not u["password_hash"] or not check_password_hash(u["password_hash"], password):
        raise ErrorCliente("Correo o contraseña incorrectos", 401)
    session.clear()
    session.update(usuario_id=u["id"], nombre=u["nombre"], rol=u["rol"])
    session.permanent = True
    return jsonify(usuario_actual())


@app.post("/api/auth/demo")
def login_demo():
    if not MODO_DEMO:
        raise ErrorCliente("Modo demo desactivado", 404)
    rol = cuerpo_json().get("rol")
    if not isinstance(rol, str) or rol not in TODOS:
        raise ErrorCliente("Rol no válido")
    with conectar() as con:
        u = con.execute("SELECT id, nombre, rol FROM usuario WHERE rol = %s AND activo ORDER BY id LIMIT 1", (rol,)).fetchone()
    if not u:
        raise ErrorCliente("No hay usuarios activos con ese rol", 404)
    session.clear()
    session.update(usuario_id=u["id"], nombre=u["nombre"], rol=u["rol"])
    session.permanent = True
    return jsonify(usuario_actual())


@app.post("/api/auth/logout")
def logout():
    session.clear()
    return jsonify({"ok": True})


@app.get("/api/auth/yo")
def yo():
    return jsonify({"usuario": usuario_actual(), "modo_demo": MODO_DEMO})


# ---------------------------------------------------------------- lectura del mapa

def filtros_incidencias():
    filtros = [
        f"NOT (i.estado = 'Verificado' AND {SQL_FECHA_VERIFICADO} < now() - interval '{DIAS_VERIFICADO_VISIBLE} days')"
    ]
    params = []

    estado = leer_opcion("estado", ESTADOS)
    categoria = leer_opcion("categoria", CATEGORIAS)
    prioridad = leer_opcion("prioridad", PRIORIDADES)
    desde, hasta = leer_fecha("desde"), leer_fecha("hasta")
    tramo = request.args.get("tramo")
    cauce = request.args.get("cauce")

    if estado:
        filtros.append("i.estado = %s"); params.append(estado)
    if categoria:
        filtros.append("i.categoria = %s"); params.append(categoria)
    if prioridad:
        filtros.append("i.prioridad = %s"); params.append(prioridad)
    if desde:
        filtros.append("i.fecha::date >= %s"); params.append(desde)
    if hasta:
        filtros.append("i.fecha::date <= %s"); params.append(hasta)
    if tramo:
        if not tramo.isdigit():
            raise ErrorCliente("El tramo debe ser un número")
        filtros.append("i.tramo = %s"); params.append(int(tramo))
    if cauce:
        if not cauce.isdigit():
            raise ErrorCliente("El cauce debe ser un número")
        filtros.append("i.cauce = %s"); params.append(int(cauce))

    return filtros, params


def consultar_incidencias(con):
    filtros, params = filtros_incidencias()
    sql = f"""
        SELECT i.folio, i.categoria, i.estado, i.prioridad, i.fecha, i.foto_url,
               i.tramo, i.cauce, i.latitud, i.longitud, t.nombre AS tramo_nombre,
               c.nombre AS cauce_nombre, c.tipo AS cauce_tipo
        FROM incidencia i
        LEFT JOIN tramo t ON t.id = i.tramo
        LEFT JOIN cauce c ON c.id = i.cauce
        WHERE {' AND '.join(filtros)}
        ORDER BY i.fecha DESC
    """
    return con.execute(sql, params).fetchall()


def datos_reporte(con):
    filtros, params = filtros_incidencias()
    return con.execute(f"""
        SELECT i.folio, i.categoria, i.prioridad, i.estado, i.fecha,
               i.latitud, i.longitud, COALESCE(t.nombre, 'Sin tramo') AS tramo_nombre,
               COALESCE(h.ultimo_cambio, i.fecha) AS ultimo_cambio,
               h.detectado, h.limpiado,
               ((now() AT TIME ZONE 'America/Mexico_City')::date - i.fecha::date) AS dias
        FROM incidencia i LEFT JOIN tramo t ON t.id = i.tramo
        LEFT JOIN LATERAL (
            SELECT max(fecha) AS ultimo_cambio,
                   min(fecha) FILTER (WHERE estado = 'Detectado') AS detectado,
                   min(fecha) FILTER (WHERE estado = 'Limpiado') AS limpiado
            FROM historial_estado WHERE folio_incidencia = i.folio
        ) h ON true
        WHERE {' AND '.join(filtros)} ORDER BY i.fecha, i.folio
    """, params).fetchall()


@app.get('/api/mapa/reporte')
@requiere_rol(COORD)
def reporte(u):
    desde, hasta = leer_fecha('desde'), leer_fecha('hasta')
    with conectar() as con:
        filas = datos_reporte(con)
        filtros, params = filtros_incidencias()
        condiciones = ["h.estado = 'Limpiado'"]
        if desde:
            condiciones.append('h.fecha::date >= %s'); params.append(desde)
        if hasta:
            condiciones.append('h.fecha::date <= %s'); params.append(hasta)
        limpiados = con.execute(f"""
            SELECT count(DISTINCT i.folio) AS total FROM incidencia i
            JOIN historial_estado h ON h.folio_incidencia = i.folio
            WHERE {' AND '.join(filtros)} AND {' AND '.join(condiciones)}
        """, params).fetchone()['total']

    totales = {estado: 0 for estado in ESTADOS}
    tramos, categorias, pendientes, tiempos = {}, {}, [], []
    for f in filas:
        totales[f['estado']] += 1
        tramo = tramos.setdefault(f['tramo_nombre'], {'nombre': f['tramo_nombre'], **{e: 0 for e in ESTADOS}, 'pendientes': 0})
        tramo[f['estado']] += 1
        categoria = CATEGORIAS.get(f['categoria'], f['categoria'])
        categorias[categoria] = categorias.get(categoria, 0) + 1
        if f['estado'] in ('Detectado', 'Programado'):
            tramo['pendientes'] += 1
            if f['prioridad'] == 'Alta':
                pendientes.append({'folio': f['folio'], 'categoria': categoria, 'tramo': f['tramo_nombre'], 'dias_desde_deteccion': f['dias']})
        if f['detectado'] and f['limpiado'] and f['limpiado'] >= f['detectado']:
            tiempos.append((f['limpiado'] - f['detectado']).total_seconds() / 86400)
    totales['total'] = len(filas)
    return jsonify({
        'periodo': {'desde': desde.isoformat() if desde else None, 'hasta': hasta.isoformat() if hasta else None,
                    'generado': datetime.now(ZoneInfo('America/Mexico_City')).isoformat(), 'generado_por': u['nombre']},
        'totales': totales, 'por_tramo': sorted(tramos.values(), key=lambda t: t['nombre']),
        'por_categoria': [{'categoria_nombre': k, 'total': v} for k, v in sorted(categorias.items())],
        'pendientes_alta': pendientes, 'tiempo_promedio_limpieza_dias': round(sum(tiempos) / len(tiempos), 2) if tiempos else None,
        'limpiados_en_periodo': limpiados,
    })


@app.get('/api/mapa/reporte.csv')
@requiere_rol(COORD)
def reporte_csv(u):
    with conectar() as con:
        filas = datos_reporte(con)
    salida = io.StringIO(newline='')
    escritor = csv.writer(salida)
    escritor.writerow(['Folio', 'Categoría', 'Prioridad', 'Estado', 'Tramo', 'Latitud', 'Longitud', 'Fecha detección', 'Fecha último cambio'])
    def seguro(valor):
        if not isinstance(valor, str):
            return valor if valor is not None else ''
        s = str(valor) if valor is not None else ''
        return "'" + s if s.lstrip().startswith(('=', '+', '-', '@', '\t', '\r')) else s
    for f in filas:
        escritor.writerow([seguro(v) for v in (f['folio'], CATEGORIAS.get(f['categoria'], f['categoria']), f['prioridad'], f['estado'], f['tramo_nombre'], f['latitud'], f['longitud'], f['fecha'].isoformat(), f['ultimo_cambio'].isoformat())])
    hoy = datetime.now(ZoneInfo('America/Mexico_City')).date().isoformat()
    return Response(salida.getvalue().encode('utf-8-sig'), content_type='text/csv; charset=utf-8', headers={'Content-Disposition': f'attachment; filename="reporte-rio-{hoy}.csv"'})


@app.get("/api/mapa/incidencias")
def listar_incidencias():
    with conectar() as con:
        filas = consultar_incidencias(con)

    features = [
        {
            "type": "Feature",
            "geometry": {"type": "Point", "coordinates": [float(f["longitud"]), float(f["latitud"])]},
            "properties": {
                "folio": f["folio"],
                "categoria": f["categoria"],
                "categoria_nombre": CATEGORIAS.get(f["categoria"], f["categoria"]),
                "estado": f["estado"],
                "prioridad": f["prioridad"],
                "fecha": f["fecha"].isoformat(),
                "foto_url": f["foto_url"],
                "tramo": f["tramo"],
                "cauce": f["cauce"],
            },
        }
        for f in filas
    ]
    return jsonify({"type": "FeatureCollection", "features": features})


@app.post("/api/mapa/visitas")
def registrar_visita():
    tipo = "publica" if es_publico() else "interna"
    with conectar() as con:
        con.execute("""INSERT INTO visita_mapa (fecha, tipo, total)
                       VALUES ((now() AT TIME ZONE 'America/Mexico_City')::date, %s, 1)
                       ON CONFLICT (fecha, tipo) DO UPDATE SET total = visita_mapa.total + 1""", (tipo,))
    return "", 204


@app.get("/api/mapa/visitas")
@requiere_rol(COORD)
def listar_visitas(u):
    with conectar() as con:
        filas = con.execute("""
            WITH meses AS (
                SELECT generate_series(date_trunc('month', now() AT TIME ZONE 'America/Mexico_City') - interval '11 months',
                                       date_trunc('month', now() AT TIME ZONE 'America/Mexico_City'),
                                       interval '1 month') AS mes
            )
            SELECT to_char(m.mes, 'YYYY-MM') AS mes,
                   COALESCE(sum(v.total) FILTER (WHERE v.tipo = 'publica'), 0) AS publica,
                   COALESCE(sum(v.total) FILTER (WHERE v.tipo = 'interna'), 0) AS interna
            FROM meses m LEFT JOIN visita_mapa v ON v.fecha >= m.mes AND v.fecha < m.mes + interval '1 month'
            GROUP BY m.mes ORDER BY m.mes DESC
        """).fetchall()
    return jsonify(filas)


def url_foto_absoluta(url):
    return request.host_url.rstrip('/') + url if url and url.startswith('/') else url


def generar_kml(puntos, tramos, cauces):
    colores = {'Detectado': 'ff3539e5', 'Programado': 'ff008cfb',
               'Limpiado': 'ffe5881e', 'Verificado': 'ff47a043'}
    partes = ['<?xml version="1.0" encoding="UTF-8"?>',
              '<kml xmlns="http://www.opengis.net/kml/2.2"><Document>']
    for estado, color in colores.items():
        partes.append(f'<Style id="{estado}"><IconStyle><color>{color}</color>'
                      '<Icon><href>https://maps.google.com/mapfiles/kml/paddle/wht-circle.png</href></Icon>'
                      '</IconStyle></Style>')
    partes.append('<Style id="tramo"><LineStyle><color>ff566e0f</color><width>4</width></LineStyle></Style>')
    for estado in ESTADOS:
        partes.append(f'<Folder><name>{escape(estado)}</name>')
        for f in puntos:
            if f['estado'] != estado:
                continue
            foto = url_foto_absoluta(f['foto_url'])
            # La descripción es HTML dentro de texto XML: escapar en ambos niveles.
            descripcion = '<br/>'.join(f'{etiqueta}: {escape(str(valor or "Sin dato"))}' for etiqueta, valor in (
                ('Categoría', CATEGORIAS.get(f['categoria'], f['categoria'])),
                ('Prioridad', f['prioridad']), ('Estado', f['estado']),
                ('Fecha', f['fecha'].strftime('%d/%m/%Y')), ('Tramo', f['tramo_nombre']),
                ('Cauce', f['cauce_nombre'])))
            if foto:
                descripcion += '<br/><img src="' + escape(foto, {'"': '&quot;'}) + '" />'
            partes.append(f'<Placemark><name>{escape(f["folio"])}</name><description>{escape(descripcion)}</description>'
                          f'<styleUrl>#{estado}</styleUrl><Point><coordinates>{float(f["longitud"])},{float(f["latitud"])},0'
                          '</coordinates></Point></Placemark>')
        partes.append('</Folder>')
    partes.append('<Folder><name>Tramos del río</name>')
    for t in tramos:
        coords = ' '.join(f'{float(c[0])},{float(c[1])},0' for c in t['geom']['coordinates'])
        partes.append(f'<Placemark><name>{escape(t["nombre"])}</name><styleUrl>#tramo</styleUrl>'
                      f'<LineString><coordinates>{coords}</coordinates></LineString></Placemark>')
    partes.append('</Folder><Folder><name>Cauces</name>')
    for c in cauces:
        coords = ' '.join(f'{float(p[0])},{float(p[1])},0' for p in c['geom']['coordinates'])
        partes.append(f'<Placemark><name>{escape(c["nombre"])}</name>'
                      f'<description>{escape(c["tipo"])}</description>'
                      f'<LineString><coordinates>{coords}</coordinates></LineString></Placemark>')
    partes.append('</Folder></Document></kml>')
    return ''.join(partes)


@app.get('/api/mapa/exportar')
def exportar_mapa():
    formato = leer_opcion('formato', ('kml', 'geojson'))
    if not formato:
        raise ErrorCliente('Elige el formato kml o geojson')
    with conectar() as con:
        puntos = consultar_incidencias(con)
        tramos = con.execute('SELECT nombre, ST_AsGeoJSON(geometria)::json AS geom FROM tramo ORDER BY id').fetchall()
        cauces = con.execute('SELECT id, nombre, tipo, ST_AsGeoJSON(geometria)::json AS geom FROM cauce ORDER BY id').fetchall()
    if formato == 'kml':
        contenido = generar_kml(puntos, tramos, cauces)
        mimetype = 'application/vnd.google-earth.kml+xml'
    else:
        features = [{'type': 'Feature', 'geometry': {'type': 'Point', 'coordinates': [float(f['longitud']), float(f['latitud'])]},
                     'properties': {'folio': f['folio'], 'categoria_nombre': CATEGORIAS.get(f['categoria'], f['categoria']),
                                    'estado': f['estado'], 'prioridad': f['prioridad'], 'fecha': f['fecha'].isoformat(),
                                     'tramo': f['tramo_nombre'], 'cauce': f['cauce'],
                                     'cauce_nombre': f['cauce_nombre'], 'cauce_tipo': f['cauce_tipo'],
                                     'foto_url': url_foto_absoluta(f['foto_url'])}} for f in puntos]
        features += [{'type': 'Feature', 'geometry': t['geom'], 'properties': {'tipo': 'tramo', 'nombre': t['nombre']}} for t in tramos]
        features += [{'type': 'Feature', 'geometry': c['geom'], 'properties': {'grupo': 'Cauces', 'id': c['id'], 'tipo': c['tipo'], 'nombre': c['nombre']}} for c in cauces]
        contenido = json.dumps({'type': 'FeatureCollection', 'features': features}, ensure_ascii=False)
        mimetype = 'application/geo+json'
    respuesta = Response(contenido, mimetype=mimetype)
    respuesta.headers['Content-Disposition'] = f'attachment; filename="rio-inteligente-{date.today().isoformat()}.{formato}"'
    return respuesta


@app.get("/api/mapa/incidencias/<folio>")
def detalle_incidencia(folio):
    folio = folio.upper()
    if not FOLIO_RE.match(folio):
        raise ErrorCliente("El folio debe tener la forma INC-0001")
    publico = es_publico()

    with conectar() as con:
        inc = con.execute(
            """
            SELECT i.folio, i.categoria, i.descripcion, i.foto_url, i.latitud, i.longitud,
                   i.tramo, t.nombre AS tramo_nombre, i.cauce, c.nombre AS cauce_nombre,
                   c.tipo AS cauce_tipo, i.prioridad, i.estado, i.origen, i.fecha,
                   u.nombre AS registrado_por
            FROM incidencia i
            LEFT JOIN tramo t ON t.id = i.tramo
            LEFT JOIN cauce c ON c.id = i.cauce
            LEFT JOIN usuario u ON u.id = i.registrado_por
            WHERE i.folio = %s
            """,
            (folio,),
        ).fetchone()
        if not inc:
            return jsonify({"error": f"No existe el punto {folio}"}), 404

        historial = con.execute(
            """
            SELECT h.estado, h.fecha, h.comentario, h.foto_url, u.nombre AS usuario
            FROM historial_estado h
            LEFT JOIN usuario u ON u.id = h.usuario
            WHERE h.folio_incidencia = %s
            ORDER BY h.fecha, h.id
            """,
            (folio,),
        ).fetchall()

    datos = {
        "folio": inc["folio"],
        "categoria": inc["categoria"],
        "categoria_nombre": CATEGORIAS.get(inc["categoria"], inc["categoria"]),
        "descripcion": inc["descripcion"],
        "foto_url": inc["foto_url"],
        "latitud": float(inc["latitud"]),
        "longitud": float(inc["longitud"]),
        "tramo": inc["tramo"],
        "tramo_nombre": inc["tramo_nombre"],
        "cauce": inc["cauce"],
        "cauce_nombre": inc["cauce_nombre"],
        "cauce_tipo": inc["cauce_tipo"],
        "prioridad": inc["prioridad"],
        "estado": inc["estado"],
        "fecha": inc["fecha"].isoformat(),
        "historial": [
            {
                "estado": h["estado"],
                "fecha": h["fecha"].isoformat(),
                "comentario": h["comentario"],
                "foto_url": h["foto_url"],
                **({} if publico else {"usuario": h["usuario"]}),
            }
            for h in historial
        ],
        "acciones": [],
    }
    # RF-M09 / RNF-04: la vista pública nunca muestra quién registró el punto
    if not publico:
        u = usuario_actual()
        datos["registrado_por"] = inc["registrado_por"]
        datos["origen"] = inc["origen"]
        datos["acciones"] = acciones_permitidas(inc["estado"], u["rol"])
    return jsonify(datos)


@app.get("/api/mapa/tramos")
def listar_tramos():
    with conectar() as con:
        filas = con.execute(
            """
            SELECT t.id, t.nombre, ST_AsGeoJSON(t.geometria)::json AS geom,
                   COUNT(i.folio) FILTER (WHERE i.estado IN ('Detectado','Programado')) AS pendientes,
                   COUNT(i.folio) FILTER (WHERE i.estado = 'Detectado') AS detectados
            FROM tramo t
            LEFT JOIN incidencia i ON i.tramo = t.id
            GROUP BY t.id
            ORDER BY t.id
            """
        ).fetchall()
    return jsonify({
        "type": "FeatureCollection",
        "features": [
            {
                "type": "Feature",
                "geometry": f["geom"],
                "properties": {
                    "id": f["id"],
                    "nombre": f["nombre"],
                    "pendientes": f["pendientes"],
                    "detectados": f["detectados"],
                },
            }
            for f in filas
        ],
    })


@app.get("/api/mapa/cauces")
def listar_cauces():
    with conectar() as con:
        filas = con.execute("""
            SELECT c.id, c.nombre, c.tipo, ST_AsGeoJSON(c.geometria)::json AS geom,
                   COUNT(i.folio) FILTER (WHERE i.estado IN ('Detectado', 'Programado')) AS puntos_pendientes
            FROM cauce c LEFT JOIN incidencia i ON i.cauce = c.id
            GROUP BY c.id ORDER BY c.id
        """).fetchall()
    return jsonify({"type": "FeatureCollection", "features": [
        {"type": "Feature", "geometry": f["geom"],
         "properties": {"id": f["id"], "nombre": f["nombre"], "tipo": f["tipo"],
                        "puntos_pendientes": f["puntos_pendientes"]}}
        for f in filas
    ]})


@app.get("/api/fotos/<int:foto_id>")
def ver_foto(foto_id):
    with conectar() as con:
        f = con.execute("SELECT tipo, datos FROM foto WHERE id = %s", (foto_id,)).fetchone()
    if not f:
        return jsonify({"error": "Foto no encontrada"}), 404
    resp = Response(bytes(f["datos"]), mimetype=f["tipo"])
    resp.headers["Cache-Control"] = "public, max-age=31536000, immutable"
    return resp


# ---------------------------------------------------------------- escritura

@app.post("/api/mapa/incidencias")
@requiere_rol(TODOS)
def crear_incidencia(u):
    datos = cuerpo_json()
    categoria = datos.get("categoria")
    if categoria not in CATEGORIAS:
        raise ErrorCliente("Elige una categoría")
    prioridad = datos.get("prioridad") or ("Alta" if categoria == "DES" else "Media")
    if prioridad not in PRIORIDADES:
        raise ErrorCliente("Prioridad no válida")
    descripcion = texto(datos, "descripcion", 500, obligatorio=True)
    try:
        lat, lng = float(datos.get("latitud")), float(datos.get("longitud"))
    except (TypeError, ValueError):
        raise ErrorCliente("Marca el punto en el mapa")
    if not (-90 <= lat <= 90 and -180 <= lng <= 180):
        raise ErrorCliente("Las coordenadas no son válidas")
    if not datos.get("foto"):
        raise ErrorCliente("Agrega una foto del problema")

    with conectar() as con:
        with con.transaction():
            foto_url = guardar_foto(con, datos["foto"], u["id"])
            folio = insertar_incidencia(con, categoria, descripcion, lat, lng, foto_url, prioridad, u["id"])
    return jsonify({"folio": folio}), 201


def insertar_incidencia(con, categoria, descripcion, lat, lng, foto_url, prioridad, usuario_id, origen="recorrido"):
            # Evita folios repetidos si dos personas registran al mismo tiempo
            con.execute("LOCK TABLE incidencia IN SHARE ROW EXCLUSIVE MODE")
            folio = con.execute(
                """SELECT 'INC-' || lpad((COALESCE(max(substring(folio FROM 5)::int), 0) + 1)::text, 4, '0') AS f
                   FROM incidencia"""
            ).fetchone()["f"]
            tramo = con.execute(
                """SELECT id FROM tramo
                   WHERE ST_DWithin(geometria::geography, ST_SetSRID(ST_MakePoint(%s, %s), 4326)::geography, %s)
                   ORDER BY geometria::geography <-> ST_SetSRID(ST_MakePoint(%s, %s), 4326)::geography
                   LIMIT 1""",
                (lng, lat, DISTANCIA_MAX_TRAMO_M, lng, lat),
            ).fetchone()
            cauce = con.execute(
                """SELECT id FROM cauce
                   WHERE ST_DWithin(geometria::geography, ST_SetSRID(ST_MakePoint(%s, %s), 4326)::geography, %s)
                   ORDER BY geometria::geography <-> ST_SetSRID(ST_MakePoint(%s, %s), 4326)::geography, id
                   LIMIT 1""",
                (lng, lat, DISTANCIA_MAX_CAUCE_M, lng, lat),
            ).fetchone()
            con.execute(
                """INSERT INTO incidencia (folio, categoria, descripcion, foto_url, latitud, longitud,
                                          tramo, cauce, prioridad, estado, origen, registrado_por)
                   VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s, 'Detectado', %s, %s)""",
                (folio, categoria, descripcion, foto_url, round(lat, 6), round(lng, 6),
                 tramo["id"] if tramo else None, cauce["id"] if cauce else None, prioridad, origen, usuario_id),
            )
            con.execute(
                """INSERT INTO historial_estado (folio_incidencia, estado, usuario, comentario, foto_url)
                   VALUES (%s, 'Detectado', %s, %s, %s)""",
                (folio, usuario_id, "Punto registrado desde una queja." if origen == "reporte" else "Punto registrado en recorrido.", foto_url),
            )
            return folio


@app.post("/api/mapa/incidencias/<folio>/estado")
@requiere_rol(TODOS)
def cambiar_estado(u, folio):
    folio = folio.upper()
    if not FOLIO_RE.match(folio):
        raise ErrorCliente("Folio no válido")
    datos = cuerpo_json()
    nuevo = datos.get("estado")
    if nuevo not in ESTADOS:
        raise ErrorCliente("Estado no válido")
    comentario = texto(datos, "comentario", 300)

    with conectar() as con:
        with con.transaction():
            inc = con.execute(
                "SELECT estado FROM incidencia WHERE folio = %s FOR UPDATE", (folio,)
            ).fetchone()
            if not inc:
                raise ErrorCliente(f"No existe el punto {folio}", 404)
            if nuevo not in acciones_permitidas(inc["estado"], u["rol"]):
                raise ErrorCliente(
                    f"No puedes pasar de {inc['estado']} a {nuevo} con el rol {u['rol']}", 403
                )
            if nuevo in ESTADOS_CON_FOTO and not datos.get("foto"):
                raise ErrorCliente("Agrega la foto de cómo quedó el lugar")
            foto_url = guardar_foto(con, datos.get("foto"), u["id"])
            con.execute("UPDATE incidencia SET estado = %s WHERE folio = %s", (nuevo, folio))
            con.execute(
                """INSERT INTO historial_estado (folio_incidencia, estado, usuario, comentario, foto_url)
                   VALUES (%s, %s, %s, %s, %s)""",
                (folio, nuevo, u["id"], comentario, foto_url),
            )
    return jsonify({"folio": folio, "estado": nuevo})


# ---------------------------------------------------------------- otros

TIPOS_FEED = ("Aviso", "Jornada", "Logro", "Noticia")
ESTADOS_QUEJA = ("Recibida", "En revisión", "Atendida", "Descartada")
limites_quejas = {}
cerrojo_quejas = threading.Lock()


@app.get("/api/portal/resumen")
def resumen_portal():
    with conectar() as con:
        resumen = con.execute("""SELECT count(*) AS puntos_total,
            count(*) FILTER (WHERE estado IN ('Detectado','Programado')) AS pendientes,
            count(*) FILTER (WHERE estado = 'Verificado') AS verificados_total FROM incidencia""").fetchone()
        resumen["limpiados_mes"] = con.execute("""SELECT count(DISTINCT folio_incidencia) AS total
            FROM historial_estado WHERE estado = 'Limpiado' AND fecha >= now() - interval '30 days'""").fetchone()["total"]
        resumen["proxima_jornada"] = con.execute("""SELECT p.id,p.titulo,p.fecha_evento,p.lugar,
            (SELECT count(*) FROM asistencia a WHERE a.publicacion_id=p.id) AS asistentes
            FROM publicacion p WHERE p.activa AND p.tipo='Jornada' AND p.fecha_evento > now()
            ORDER BY p.fecha_evento LIMIT 1""").fetchone()
    return jsonify(resumen)


@app.get("/api/portal/avance")
def avance_portal():
    with conectar() as con:
        filas = con.execute("""
            WITH meses AS (
                SELECT generate_series(
                    date_trunc('month', now() AT TIME ZONE 'America/Mexico_City') - interval '5 months',
                    date_trunc('month', now() AT TIME ZONE 'America/Mexico_City'),
                    interval '1 month') AS mes
            ), historia AS (
                SELECT date_trunc('month', fecha AT TIME ZONE 'America/Mexico_City') AS mes,
                       folio_incidencia, estado
                FROM historial_estado WHERE estado IN ('Detectado','Limpiado')
            )
            SELECT to_char(m.mes, 'YYYY-MM') AS mes,
                   count(DISTINCT h.folio_incidencia) FILTER (WHERE h.estado='Detectado') AS detectados,
                   count(DISTINCT h.folio_incidencia) FILTER (WHERE h.estado='Limpiado') AS limpiados
            FROM meses m LEFT JOIN historia h ON h.mes=m.mes
            GROUP BY m.mes ORDER BY m.mes
        """).fetchall()
    return jsonify(filas)


@app.get("/api/portal/antes-despues")
def antes_despues_portal():
    with conectar() as con:
        filas = con.execute("""
            SELECT i.folio, i.categoria, t.nombre AS tramo_nombre,
                   antes.foto_url AS foto_antes, despues.foto_url AS foto_despues
            FROM incidencia i
            LEFT JOIN tramo t ON t.id = i.tramo
            JOIN LATERAL (
                SELECT foto_url FROM historial_estado
                WHERE folio_incidencia = i.folio AND estado = 'Detectado' AND foto_url IS NOT NULL
                ORDER BY fecha, id LIMIT 1
            ) antes ON true
            JOIN LATERAL (
                SELECT foto_url, fecha FROM historial_estado
                WHERE folio_incidencia = i.folio AND estado IN ('Limpiado','Verificado') AND foto_url IS NOT NULL
                ORDER BY fecha DESC, id DESC LIMIT 1
            ) despues ON true
            WHERE i.estado IN ('Limpiado','Verificado')
            ORDER BY despues.fecha DESC, i.folio LIMIT 6
        """).fetchall()
    for fila in filas:
        fila["categoria_nombre"] = CATEGORIAS.get(fila.pop("categoria"), "Otro")
    return jsonify(filas)


@app.get("/api/feed")
def feed():
    try:
        pagina = int(request.args.get("pagina", 1))
        if pagina < 1 or pagina > 100000:
            raise ValueError()
    except ValueError:
        raise ErrorCliente("Página no válida")
    tipo = leer_opcion("tipo", TIPOS_FEED)
    with conectar() as con:
        filas = con.execute("""SELECT p.id,p.tipo,p.titulo,p.contenido,p.foto_url,p.fecha_evento,
            p.lugar,p.fijada,p.fecha,u.rol AS autor,
            CASE WHEN p.tipo='Jornada' THEN (SELECT count(*) FROM asistencia a WHERE a.publicacion_id=p.id) END AS asistentes
            FROM publicacion p LEFT JOIN usuario u ON u.id=p.autor
            WHERE p.activa AND (%s::text IS NULL OR p.tipo=%s) ORDER BY p.fijada DESC NULLS LAST,p.fecha DESC,p.id DESC
            LIMIT 11 OFFSET %s""", (tipo, tipo, (pagina - 1) * 10)).fetchall()
    return jsonify({"publicaciones": filas[:10], "hay_mas": len(filas) > 10})


def huella_asistencia():
    material = json.dumps([request.remote_addr or "", request.headers.get("User-Agent", ""),
                           app.config["SECRET_KEY"]], ensure_ascii=False)
    return hashlib.sha256(material.encode("utf-8")).hexdigest()


@app.route("/api/feed/<int:id>/asistir", methods=["POST", "DELETE"])
def asistir_jornada(id):
    datos = cuerpo_json() if request.method == "POST" and request.data else {}
    if datos.get("nombre") is not None and not isinstance(datos["nombre"], str):
        raise ErrorCliente("El nombre no es válido")
    nombre = texto(datos, "nombre", 60) if datos else None
    huella = huella_asistencia()
    with conectar() as con:
        jornada = con.execute("""SELECT id FROM publicacion WHERE id=%s AND tipo='Jornada'
            AND activa AND fecha_evento > now() FOR UPDATE""", (id,)).fetchone()
        if not jornada:
            raise ErrorCliente("La jornada no está disponible para inscripciones", 404)
        if request.method == "POST":
            creada = con.execute("""INSERT INTO asistencia (publicacion_id,nombre,huella)
                VALUES (%s,%s,%s) ON CONFLICT (publicacion_id,huella) DO NOTHING RETURNING id""",
                (id,nombre,huella)).fetchone()
        else:
            con.execute("DELETE FROM asistencia WHERE publicacion_id=%s AND huella=%s", (id,huella))
            creada = None
        total = con.execute("SELECT count(*) AS total FROM asistencia WHERE publicacion_id=%s", (id,)).fetchone()["total"]
    resultado = {"asistentes": total}
    if request.method == "POST":
        resultado["ya_registrado"] = not bool(creada)
    return jsonify(resultado)


@app.get("/api/feed/<int:id>/asistentes")
@requiere_rol(COORD)
def listar_asistentes(u, id):
    with conectar() as con:
        if not con.execute("SELECT id FROM publicacion WHERE id=%s AND tipo='Jornada'", (id,)).fetchone():
            raise ErrorCliente("Jornada no encontrada", 404)
        filas = con.execute("SELECT nombre,fecha FROM asistencia WHERE publicacion_id=%s ORDER BY fecha,id", (id,)).fetchall()
    return jsonify(filas)


def datos_publicacion(datos):
    tipo = datos.get("tipo")
    if tipo not in TIPOS_FEED:
        raise ErrorCliente("Tipo no válido")
    titulo = texto(datos, "titulo", 120, True)
    contenido = texto(datos, "contenido", 10000, True)
    lugar = texto(datos, "lugar", 120)
    fecha = datos.get("fecha_evento") or None
    if fecha:
        try:
            fecha = datetime.fromisoformat(fecha.replace("Z", "+00:00"))
            if fecha.tzinfo is None:
                fecha = fecha.replace(tzinfo=ZoneInfo("America/Mexico_City"))
        except (ValueError, TypeError, AttributeError):
            raise ErrorCliente("Fecha de jornada no válida")
    if tipo != "Jornada":
        fecha, lugar = None, None
    return tipo, titulo, contenido, fecha, lugar, bool(datos.get("fijada"))


@app.post("/api/feed")
@requiere_rol(COORD)
def crear_publicacion(u):
    datos = cuerpo_json()
    tipo, titulo, contenido, fecha, lugar, fijada = datos_publicacion(datos)
    with conectar() as con:
        foto = guardar_foto(con, datos.get("foto"), u["id"])
        fila = con.execute("""INSERT INTO publicacion (tipo,titulo,contenido,fecha_evento,lugar,fijada,foto_url,autor)
            VALUES (%s,%s,%s,%s,%s,%s,%s,%s) RETURNING id""",
            (tipo,titulo,contenido,fecha,lugar,fijada,foto,u["id"])).fetchone()
    return jsonify(fila), 201


@app.put("/api/feed/<int:id>")
@requiere_rol(COORD)
def editar_publicacion(u, id):
    datos = cuerpo_json()
    tipo, titulo, contenido, fecha, lugar, fijada = datos_publicacion(datos)
    with conectar() as con:
        foto = guardar_foto(con, datos.get("foto"), u["id"])
        fila = con.execute("""UPDATE publicacion SET tipo=%s,titulo=%s,contenido=%s,fecha_evento=%s,
            lugar=%s,fijada=%s,foto_url=COALESCE(%s,foto_url) WHERE id=%s AND activa RETURNING id""",
            (tipo,titulo,contenido,fecha,lugar,fijada,foto,id)).fetchone()
        if not fila:
            raise ErrorCliente("Publicación no encontrada", 404)
    return jsonify(fila)


@app.delete("/api/feed/<int:id>")
@requiere_rol(COORD)
def ocultar_publicacion(u, id):
    with conectar() as con:
        fila = con.execute("UPDATE publicacion SET activa=false WHERE id=%s AND activa RETURNING id", (id,)).fetchone()
        if not fila:
            raise ErrorCliente("Publicación no encontrada", 404)
    return jsonify({"ok": True})


@app.post("/api/quejas")
def crear_queja():
    datos = cuerpo_json()
    if datos.get("sitio_web"):
        return jsonify({"folio": "QJ-0000"}), 201
    ahora = time.monotonic()
    with cerrojo_quejas:
        for ip in list(limites_quejas):
            limites_quejas[ip] = [t for t in limites_quejas[ip] if ahora - t < 3600]
            if not limites_quejas[ip]:
                del limites_quejas[ip]
        ip = request.remote_addr or "desconocida"
        if len(limites_quejas.get(ip, [])) >= 5:
            raise ErrorCliente("Intenta más tarde", 429)
        limites_quejas.setdefault(ip, []).append(ahora)
    categoria = datos.get("categoria")
    if categoria not in CATEGORIAS:
        raise ErrorCliente("Elige una categoría")
    descripcion = texto(datos, "descripcion", 1000, True)
    if len(descripcion) < 10:
        raise ErrorCliente("La descripción debe tener al menos 10 caracteres")
    nombre, contacto = texto(datos, "nombre", 80), texto(datos, "contacto", 120)
    lat, lng = datos.get("latitud"), datos.get("longitud")
    if categoria == "BAS" and (lat is None or lng is None):
        raise ErrorCliente("Marca la ubicación de la basura en el mapa")
    if lat is not None or lng is not None:
        try:
            lat, lng = float(lat), float(lng)
            if not (-90 <= lat <= 90 and -180 <= lng <= 180):
                raise ValueError()
        except (ValueError, TypeError):
            raise ErrorCliente("Las coordenadas no son válidas")
    with conectar() as con:
        con.execute("LOCK TABLE queja IN SHARE ROW EXCLUSIVE MODE")
        n = con.execute("SELECT COALESCE(max(substring(folio FROM 4)::int),0)+1 AS n FROM queja").fetchone()["n"]
        if n > 9999:
            raise ErrorCliente("No hay folios disponibles", 503)
        folio = f"QJ-{n:04d}"
        foto = guardar_foto(con, datos.get("foto"), None)
        incidencia = None
        if lat is not None and lng is not None:
            incidencia = insertar_incidencia(con, categoria, descripcion, lat, lng, foto,
                                             "Alta" if categoria == "DES" else "Media", None, "reporte")
        con.execute("""INSERT INTO queja (folio,categoria,descripcion,latitud,longitud,foto_url,nombre,contacto,folio_incidencia)
            VALUES (%s,%s,%s,%s,%s,%s,%s,%s,%s)""", (folio,categoria,descripcion,lat,lng,foto,nombre,contacto,incidencia))
    return jsonify({"folio": folio, "folio_incidencia": incidencia}), 201


@app.get("/api/quejas/<folio>")
def consultar_queja(folio):
    with conectar() as con:
        fila = con.execute("SELECT folio,categoria,estado,respuesta,fecha,folio_incidencia FROM queja WHERE folio=%s", (folio.upper(),)).fetchone()
    if not fila:
        raise ErrorCliente("Queja no encontrada", 404)
    return jsonify(fila)


@app.get("/api/quejas")
@requiere_rol(COORD)
def listar_quejas(u):
    estado = leer_opcion("estado", ESTADOS_QUEJA)
    with conectar() as con:
        filas = con.execute("SELECT * FROM queja WHERE (%s::text IS NULL OR estado=%s) ORDER BY fecha DESC,id DESC", (estado, estado)).fetchall()
    return jsonify(filas)


@app.patch("/api/quejas/<folio>")
@requiere_rol(COORD)
def actualizar_queja(u, folio):
    datos = cuerpo_json()
    estado = datos.get("estado")
    if estado not in ESTADOS_QUEJA:
        raise ErrorCliente("Estado no válido")
    respuesta = texto(datos, "respuesta", 2000)
    with conectar() as con:
        fila = con.execute("UPDATE queja SET estado=%s,respuesta=%s WHERE folio=%s RETURNING folio", (estado,respuesta,folio.upper())).fetchone()
    if not fila:
        raise ErrorCliente("Queja no encontrada", 404)
    return jsonify(fila)


@app.post("/api/quejas/<folio>/convertir")
@requiere_rol(COORD)
def convertir_queja(u, folio):
    with conectar() as con:
        q = con.execute("SELECT * FROM queja WHERE folio=%s FOR UPDATE", (folio.upper(),)).fetchone()
        if not q:
            raise ErrorCliente("Queja no encontrada", 404)
        if q["folio_incidencia"]:
            raise ErrorCliente("La queja ya fue convertida", 409)
        if q["latitud"] is None or q["longitud"] is None:
            raise ErrorCliente("La queja necesita ubicación")
        f = insertar_incidencia(con, q["categoria"], q["descripcion"], float(q["latitud"]), float(q["longitud"]),
                              q["foto_url"], "Alta" if q["categoria"] == "DES" else "Media", u["id"], "reporte")
        con.execute("UPDATE queja SET folio_incidencia=%s,estado='En revisión' WHERE folio=%s", (f, folio.upper()))
    return jsonify({"folio_incidencia": f})


@app.get("/api/salud")
def salud():
    with conectar() as con:
        con.execute("SELECT 1")
    return jsonify({"ok": True})


@app.errorhandler(ErrorCliente)
def error_cliente(e):
    return jsonify({"error": str(e)}), e.codigo


@app.errorhandler(413)
def muy_grande(e):
    return jsonify({"error": "El archivo es demasiado grande"}), 413


@app.errorhandler(psycopg.OperationalError)
def error_bd(e):
    app.logger.error("Error de conexión a la base de datos: %s", e)
    return jsonify({"error": "No se pudo conectar con la base de datos"}), 503


@app.errorhandler(404)
def no_encontrado(e):
    if request.path.startswith("/api/"):
        return jsonify({"error": "Ruta no encontrada"}), 404
    return servir_pagina("404.html"), 404


@app.errorhandler(Exception)
def error_general(e):
    if hasattr(e, "code") and isinstance(getattr(e, "code"), int):
        return e
    app.logger.exception("Error inesperado")
    return jsonify({"error": "Ocurrió un error, intenta de nuevo"}), 500


if __name__ == "__main__":
    app.run(debug=True, port=int(os.getenv("PORT", 5050)))
