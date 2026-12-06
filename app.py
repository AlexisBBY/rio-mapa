"""Río Inteligente · Módulo Mapa interactivo (API Flask).

Solo lee las tablas incidencia, historial_estado y tramo; no crea información.
"""
import os
import re
from datetime import date

import psycopg
from psycopg.rows import dict_row
from dotenv import load_dotenv
from flask import Flask, jsonify, request, send_from_directory

load_dotenv()

DATABASE_URL = os.getenv("DATABASE_URL")
DIAS_VERIFICADO_VISIBLE = 60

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

app = Flask(__name__, static_folder="static", static_url_path="/static")
app.json.ensure_ascii = False


class ErrorCliente(Exception):
    """Error en los datos que mandó el usuario (responde 400)."""


def conectar():
    if not DATABASE_URL:
        raise RuntimeError("Falta DATABASE_URL en el archivo .env")
    return psycopg.connect(DATABASE_URL, row_factory=dict_row, connect_timeout=10)


def es_publico() -> bool:
    return request.args.get("publico") in ("1", "true", "si")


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


# Fecha en que la incidencia pasó a Verificado (o su fecha de registro si no hay historial).
SQL_FECHA_VERIFICADO = """
    COALESCE((SELECT max(h.fecha) FROM historial_estado h
              WHERE h.folio_incidencia = i.folio AND h.estado = 'Verificado'), i.fecha)
"""


@app.get("/")
def inicio():
    return send_from_directory(app.static_folder, "index.html")


@app.get("/api/mapa/incidencias")
def listar_incidencias():
    filtros = [
        f"NOT (i.estado = 'Verificado' AND {SQL_FECHA_VERIFICADO} < now() - interval '{DIAS_VERIFICADO_VISIBLE} days')"
    ]
    params = []

    estado = leer_opcion("estado", ESTADOS)
    categoria = leer_opcion("categoria", CATEGORIAS)
    prioridad = leer_opcion("prioridad", PRIORIDADES)
    desde, hasta = leer_fecha("desde"), leer_fecha("hasta")
    tramo = request.args.get("tramo")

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

    sql = f"""
        SELECT i.folio, i.categoria, i.estado, i.prioridad, i.fecha, i.foto_url,
               i.tramo, i.latitud, i.longitud
        FROM incidencia i
        WHERE {' AND '.join(filtros)}
        ORDER BY i.fecha DESC
    """
    with conectar() as con:
        filas = con.execute(sql, params).fetchall()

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
            },
        }
        for f in filas
    ]
    return jsonify({"type": "FeatureCollection", "features": features})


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
                   i.tramo, t.nombre AS tramo_nombre, i.prioridad, i.estado, i.origen, i.fecha,
                   u.nombre AS registrado_por
            FROM incidencia i
            LEFT JOIN tramo t ON t.id = i.tramo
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
    }
    # RF-M09 / RNF-04: la vista pública nunca muestra quién registró el punto
    if not publico:
        datos["registrado_por"] = inc["registrado_por"]
        datos["origen"] = inc["origen"]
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


@app.get("/api/salud")
def salud():
    with conectar() as con:
        con.execute("SELECT 1")
    return jsonify({"ok": True})


@app.errorhandler(ErrorCliente)
def error_cliente(e):
    return jsonify({"error": str(e)}), 400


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
