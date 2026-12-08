package expo.modules.reenviador

import android.content.Context
import android.content.SharedPreferences
import android.os.Build
import org.json.JSONArray
import org.json.JSONObject
import java.util.UUID

internal data class Config(
  val url: String,
  val secreto: String,
  val dispositivo: String,
  val activo: Boolean,
  val paquetes: Set<String>,
  /** Reglas de clasificación por paquete, editables desde la app. */
  val reglas: Map<String, Regla>,
)

/**
 * Todo lo persistente vive en SharedPreferences como JSON: el servicio corre
 * sin la parte JS, así que la configuración, la cola y el historial deben
 * leerse y escribirse desde nativo. Los métodos van sincronizados porque el
 * servicio (hilo principal) y el enviador (hilo propio) escriben a la vez, y
 * cada operación se guarda con commit() para sobrevivir a un cierre brusco.
 */
internal object Almacen {
  private const val PREFS = "reenviador"
  private const val MAX_HISTORIAL = 200
  private const val MAX_COLA = 2000
  private const val MAX_VISTAS = 100
  private const val MAX_HUELLAS = 3000
  private const val VIDA_HUELLA_MS = 7L * 24 * 60 * 60 * 1000

  private fun prefs(ctx: Context): SharedPreferences =
    ctx.applicationContext.getSharedPreferences(PREFS, Context.MODE_PRIVATE)

  private fun lista(json: String?): List<String> {
    val arr = JSONArray(json ?: "[]")
    return (0 until arr.length()).map { arr.getString(it) }
  }

  private fun arreglo(p: SharedPreferences, clave: String) = JSONArray(p.getString(clave, "[]") ?: "[]")
  private fun objeto(p: SharedPreferences, clave: String) = JSONObject(p.getString(clave, "{}") ?: "{}")

  // ---------- Configuración ----------

  @Synchronized
  fun config(ctx: Context): Config {
    val p = prefs(ctx)
    return Config(
      url = p.getString("url", "") ?: "",
      secreto = p.getString("secreto", "") ?: "",
      dispositivo = p.getString("dispositivo", null)?.takeIf { it.isNotBlank() }
        ?: Build.MODEL ?: "android",
      activo = p.getBoolean("activo", false),
      paquetes = lista(p.getString("paquetes", "[]")).toSet(),
      reglas = arreglo(p, "reglas").let { a ->
        (0 until a.length()).map { Regla.desdeJson(a.getJSONObject(it)) }.associateBy { it.paquete }
      },
    )
  }

  @Synchronized
  fun guardarConfig(ctx: Context, cambios: Map<String, Any?>) {
    val e = prefs(ctx).edit()
    (cambios["url"] as? String)?.let { e.putString("url", it.trim()) }
    (cambios["secreto"] as? String)?.let { e.putString("secreto", it.trim()) }
    (cambios["dispositivo"] as? String)?.let { e.putString("dispositivo", it.trim()) }
    (cambios["activo"] as? Boolean)?.let { e.putBoolean("activo", it) }
    (cambios["paquetes"] as? List<*>)?.let { l ->
      e.putString("paquetes", JSONArray(l.mapNotNull { it?.toString()?.trim() }.filter { it.isNotEmpty() }.distinct()).toString())
    }
    (cambios["reglas"] as? List<*>)?.let { l ->
      val reglas = JSONArray()
      for (r in l) if (r is Map<*, *>) reglas.put(JSONObject(r))
      e.putString("reglas", reglas.toString())
    }
    e.commit()
  }

  /**
   * Identifica esta instalación. La secuencia vuelve a 1 si se reinstala la
   * app, así que el servidor debe contar los huecos por instalación.
   */
  @Synchronized
  fun instalacion(ctx: Context): String {
    val p = prefs(ctx)
    return p.getString("instalacion", null) ?: UUID.randomUUID().toString().also {
      p.edit().putString("instalacion", it).commit()
    }
  }

  // ---------- Apps que han mostrado notificaciones ----------

  @Synchronized
  fun registrarVista(ctx: Context, paquete: String, nombre: String): Boolean {
    val p = prefs(ctx)
    val vistas = objeto(p, "vistas")
    val nueva = !vistas.has(paquete)
    val previa = vistas.optJSONObject(paquete)
    vistas.put(paquete, JSONObject().apply {
      put("nombre", nombre)
      put("ultimaVez", System.currentTimeMillis())
      put("conteo", (previa?.optInt("conteo") ?: 0) + 1)
    })
    if (vistas.length() > MAX_VISTAS) {
      val masVieja = vistas.keys().asSequence().minByOrNull { vistas.getJSONObject(it).optLong("ultimaVez") }
      if (masVieja != null) vistas.remove(masVieja)
    }
    p.edit().putString("vistas", vistas.toString()).commit()
    return nueva
  }

  @Synchronized
  fun vistas(ctx: Context): List<Map<String, Any?>> {
    val vistas = objeto(prefs(ctx), "vistas")
    return vistas.keys().asSequence().map { k ->
      val o = vistas.getJSONObject(k)
      mapOf(
        "paquete" to k,
        "nombre" to o.optString("nombre", k),
        "ultimaVez" to o.optLong("ultimaVez").toDouble(),
        "conteo" to o.optInt("conteo"),
      )
    }.sortedByDescending { it["ultimaVez"] as Double }.toList()
  }

  // ---------- Captura (atómica) ----------

  /**
   * En una sola escritura: comprueba que el id no se haya visto, le asigna el
   * siguiente número de secuencia, lo mete en la cola y en el historial.
   * Devuelve false si ya se había capturado (re-publicación de la misma
   * notificación, o la relectura de la bandeja al reconectar).
   */
  @Synchronized
  fun capturar(ctx: Context, cuerpo: JSONObject, resumen: JSONObject): Boolean {
    val p = prefs(ctx)
    val id = cuerpo.getString("id")
    val ahora = System.currentTimeMillis()

    val huellas = objeto(p, "huellas")
    huellas.keys().asSequence().toList().forEach {
      if (ahora - huellas.optLong(it) > VIDA_HUELLA_MS) huellas.remove(it)
    }
    if (huellas.has(id)) return false
    if (huellas.length() >= MAX_HUELLAS) {
      huellas.keys().asSequence().toList()
        .sortedBy { huellas.optLong(it) }
        .take(huellas.length() - MAX_HUELLAS + 1)
        .forEach { huellas.remove(it) }
    }
    huellas.put(id, ahora)

    val secuencia = p.getLong("secuencia", 0L) + 1
    cuerpo.put("secuencia", secuencia)
    cuerpo.put("instalacion", instalacion(ctx))

    val cola = arreglo(p, "cola")
    cola.put(JSONObject().apply {
      put("id", id)
      put("cuerpo", cuerpo.toString())
      put("intentos", 0)
      put("proximo", 0L)
      put("creado", ahora)
    })
    // Si se llegara a desbordar, el hueco en la secuencia lo delata en el servidor.
    while (cola.length() > MAX_COLA) cola.remove(0)

    val historial = JSONArray().put(resumen.put("id", id).put("secuencia", secuencia).put("estado", "pendiente"))
    val previo = arreglo(p, "historial")
    for (i in 0 until minOf(previo.length(), MAX_HISTORIAL - 1)) historial.put(previo.get(i))

    p.edit()
      .putString("huellas", huellas.toString())
      .putLong("secuencia", secuencia)
      .putString("cola", cola.toString())
      .putString("historial", historial.toString())
      .commit()
    return true
  }

  // ---------- Cola de envío ----------

  @Synchronized
  fun cola(ctx: Context): List<JSONObject> {
    val cola = arreglo(prefs(ctx), "cola")
    return (0 until cola.length()).map { cola.getJSONObject(it) }
  }

  /** Reemplaza el item con ese id; si [item] es null lo saca de la cola. */
  @Synchronized
  fun actualizarEnCola(ctx: Context, id: String, item: JSONObject?) {
    val p = prefs(ctx)
    val cola = arreglo(p, "cola")
    val nueva = JSONArray()
    for (i in 0 until cola.length()) {
      val o = cola.getJSONObject(i)
      if (o.optString("id") == id) { if (item != null) nueva.put(item) } else nueva.put(o)
    }
    p.edit().putString("cola", nueva.toString()).commit()
  }

  @Synchronized
  fun reprogramarTodo(ctx: Context) {
    val p = prefs(ctx)
    val cola = arreglo(p, "cola")
    for (i in 0 until cola.length()) cola.getJSONObject(i).put("proximo", 0L)
    p.edit().putString("cola", cola.toString()).commit()
  }

  // ---------- Latido y estado ----------

  @Synchronized
  fun registrarLatido(ctx: Context, ok: Boolean, detalle: String) {
    prefs(ctx).edit()
      .putLong("ultimoLatido", System.currentTimeMillis())
      .putBoolean("ultimoLatidoOk", ok)
      .putString("ultimoLatidoDetalle", detalle)
      .commit()
  }

  /**
   * Del SMS descartado solo queda, en el teléfono, un contador y el número del
   * remitente (los últimos 10, sin repetir), nunca el texto. Sirve para notar
   * si un banco empezó a escribir desde un número que falta en la lista.
   */
  @Synchronized
  fun contarDescartado(ctx: Context, remitente: String) {
    val p = prefs(ctx)
    val previos = p.getString("remitentesDescartados", "").orEmpty().split("\n").filter { it.isNotBlank() }
    val lista = (listOf(remitente.trim().take(40)) + previos.filter { it != remitente.trim() }).filter { it.isNotBlank() }.take(10)
    p.edit()
      .putLong("smsDescartados", p.getLong("smsDescartados", 0L) + 1)
      .putString("remitentesDescartados", lista.joinToString("\n"))
      .commit()
  }

  @Synchronized
  fun estado(ctx: Context): Map<String, Any?> {
    val p = prefs(ctx)
    return mapOf(
      "instalacion" to instalacion(ctx),
      "ultimaSecuencia" to p.getLong("secuencia", 0L).toDouble(),
      "colaPendiente" to arreglo(p, "cola").length(),
      "escuchaConectada" to EscuchaNotificacionesService.conectada,
      "ultimoLatido" to p.getLong("ultimoLatido", 0L).toDouble(),
      "ultimoLatidoOk" to p.getBoolean("ultimoLatidoOk", false),
      "ultimoLatidoDetalle" to p.getString("ultimoLatidoDetalle", null),
      "smsDescartados" to p.getLong("smsDescartados", 0L).toDouble(),
      "remitentesDescartados" to p.getString("remitentesDescartados", "").orEmpty().split("\n").filter { it.isNotBlank() },
    )
  }

  // ---------- Historial (lo que ve el usuario) ----------

  @Synchronized
  fun actualizarHistorial(ctx: Context, id: String, estado: String, detalle: String?) {
    val p = prefs(ctx)
    val h = arreglo(p, "historial")
    for (i in 0 until h.length()) {
      val o = h.getJSONObject(i)
      if (o.optString("id") == id) {
        o.put("estado", estado)
        o.put("detalle", detalle ?: JSONObject.NULL)
        break
      }
    }
    p.edit().putString("historial", h.toString()).commit()
  }

  @Synchronized
  fun historial(ctx: Context): List<Map<String, Any?>> {
    val h = arreglo(prefs(ctx), "historial")
    return (0 until h.length()).map { i ->
      val o = h.getJSONObject(i)
      mapOf(
        "id" to o.optString("id"),
        "secuencia" to o.optLong("secuencia").toDouble(),
        "paquete" to o.optString("paquete"),
        "app" to o.optString("app"),
        "titulo" to o.optString("titulo"),
        "texto" to o.optString("texto"),
        "contenido" to o.optString("contenido"),
        "clasificacion" to o.optString("clasificacion"),
        "motivo" to o.optString("motivo"),
        "monto" to (if (o.isNull("monto")) null else o.optDouble("monto")),
        "origen" to o.optString("origen"),
        "capturadaEn" to o.optString("capturadaEn"),
        "estado" to o.optString("estado"),
        "detalle" to (if (o.isNull("detalle")) null else o.optString("detalle")),
      )
    }
  }

  @Synchronized
  fun borrarHistorial(ctx: Context) {
    prefs(ctx).edit().putString("historial", "[]").commit()
  }
}
