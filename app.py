"""Río Inteligente · Módulo Mapa interactivo (API Flask).

Muestra las incidencias en el mapa y, para usuarios con sesión, permite
registrar puntos nuevos y cambiar su estado (con historial y fotos).
"""
import base64
import csv
import io
import json
import os
import re
import secrets
from datetime import date, datetime
from functools import wraps
from xml.sax.saxutils import escape
from zoneinfo import ZoneInfo

import psycopg
from psycopg.rows import dict_row
from dotenv import load_dotenv
from flask import Flask, Response, jsonify, redirect, request, send_from_directory, session
from werkzeug.security import check_password_hash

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

@app.get("/")
def inicio():
    return send_from_directory(app.static_folder, "index.html")


@app.get("/reporte")
def pagina_reporte():
    return send_from_directory(app.static_folder, "reporte.html")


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
            foto_url = guardar_foto(con, datos["foto"], u["id"])
            con.execute(
                """INSERT INTO incidencia (folio, categoria, descripcion, foto_url, latitud, longitud,
                                          tramo, cauce, prioridad, estado, origen, registrado_por)
                   VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s, 'Detectado', 'recorrido', %s)""",
                (folio, categoria, descripcion, foto_url, round(lat, 6), round(lng, 6),
                 tramo["id"] if tramo else None, cauce["id"] if cauce else None, prioridad, u["id"]),
            )
            con.execute(
                """INSERT INTO historial_estado (folio_incidencia, estado, usuario, comentario, foto_url)
                   VALUES (%s, 'Detectado', %s, 'Punto registrado en recorrido.', %s)""",
                (folio, u["id"], foto_url),
            )
    return jsonify({"folio": folio}), 201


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
    return e


@app.errorhandler(Exception)
def error_general(e):
    if hasattr(e, "code") and isinstance(getattr(e, "code"), int):
        return e
    app.logger.exception("Error inesperado")
    return jsonify({"error": "Ocurrió un error, intenta de nuevo"}), 500


if __name__ == "__main__":
    app.run(debug=True, port=int(os.getenv("PORT", 5050)))
