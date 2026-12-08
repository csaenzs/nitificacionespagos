package expo.modules.reenviador

import android.content.Context
import android.os.BatteryManager
import android.util.Log
import org.json.JSONObject
import java.net.HttpURLConnection
import java.net.URL
import java.util.UUID
import java.util.concurrent.Executors
import java.util.concurrent.ScheduledFuture
import java.util.concurrent.TimeUnit
import javax.crypto.Mac
import javax.crypto.spec.SecretKeySpec

internal data class Respuesta(val ok: Boolean, val estado: Int, val error: String?)

/**
 * Envía la cola en orden, en un solo hilo.
 *
 * Regla para no perder nada: un item solo sale de la cola cuando el servidor
 * responde 2xx, o 409 (ya lo tenía). Cualquier otra cosa (sin red, 5xx, 401
 * por secreto mal puesto, 400…) se reintenta sin límite de tiempo, con espera
 * creciente de 5 s a 15 min. Así, cuando se arregle la causa, llega todo.
 */
internal object Enviador {
  private const val ESPERA_MAXIMA_MS = 15L * 60 * 1000
  private const val CADA_LATIDO_MIN = 5L
  const val VERSION = "1.3.1"

  private val hilo = Executors.newSingleThreadScheduledExecutor()
  private var siguiente: ScheduledFuture<*>? = null
  private var latidos: ScheduledFuture<*>? = null

  fun vaciar(ctx: Context, forzar: Boolean = false) {
    val app = ctx.applicationContext
    hilo.execute {
      if (forzar) Almacen.reprogramarTodo(app)
      procesar(app)
    }
  }

  // ---------- Latido ----------

  /** Arranca (una sola vez por proceso) el latido periódico. */
  @Synchronized
  fun iniciarLatidos(ctx: Context) {
    if (latidos != null) return
    val app = ctx.applicationContext
    latidos = hilo.scheduleWithFixedDelay(Runnable { latido(app) }, 0, CADA_LATIDO_MIN, TimeUnit.MINUTES)
  }

  fun latidoAhora(ctx: Context) {
    val app = ctx.applicationContext
    hilo.execute { latido(app) }
  }

  /**
   * El latido le dice al servidor "sigo vivo, escuchando, y la última
   * notificación que capturé es la N". Si deja de llegar, el teléfono está
   * apagado, sin red o Android mató el servicio: el servidor debe alertar.
   * No se encola: un latido viejo no sirve de nada.
   */
  private fun latido(ctx: Context) {
    // Si Android soltó el servicio mientras el proceso seguía vivo, lo recupera.
    try {
      EscuchaNotificacionesService.asegurarConexion(ctx, "latido")
    } catch (e: Exception) {
      Log.w("ReenviaPagos", "No se pudo revisar la conexión en el latido", e)
    }
    try {
      val cfg = Almacen.config(ctx)
      if (cfg.url.isBlank()) return
      val estado = Almacen.estado(ctx)
      val bm = ctx.getSystemService(Context.BATTERY_SERVICE) as BatteryManager
      val cuerpo = JSONObject().apply {
        put("id", UUID.randomUUID().toString())
        put("tipo", "latido")
        put("dispositivo", cfg.dispositivo)
        put("instalacion", estado["instalacion"])
        put("ultimaSecuencia", (estado["ultimaSecuencia"] as Double).toLong())
        put("colaPendiente", estado["colaPendiente"])
        put("escuchaConectada", EscuchaNotificacionesService.conectada)
        put("reenvioActivo", cfg.activo)
        put("paquetes", org.json.JSONArray(cfg.paquetes.toList()))
        put("bateria", bm.getIntProperty(BatteryManager.BATTERY_PROPERTY_CAPACITY))
        put("cargando", bm.isCharging)
        put("version", VERSION)
        put("enviadoEn", Formato.iso(System.currentTimeMillis()))
      }
      val r = publicar(cfg, cuerpo.toString())
      Almacen.registrarLatido(ctx, r.ok, if (r.ok) "HTTP ${r.estado}" else r.error ?: "HTTP ${r.estado}")
      ReenviadorModule.emitir("estado")
      // Si volvió la red, aprovecha para vaciar lo pendiente.
      if (r.ok) procesar(ctx)
    } catch (e: Exception) {
      Almacen.registrarLatido(ctx, false, e.javaClass.simpleName)
    }
  }

  // ---------- Prueba ----------

  fun enviarPrueba(ctx: Context, alTerminar: (Respuesta) -> Unit) {
    val app = ctx.applicationContext
    hilo.execute {
      val cfg = Almacen.config(app)
      val cuerpo = JSONObject().apply {
        put("id", UUID.randomUUID().toString())
        put("tipo", "prueba")
        put("dispositivo", cfg.dispositivo)
        put("instalacion", Almacen.instalacion(app))
        put("paquete", app.packageName)
        put("app", "Reenvía Pagos")
        put("titulo", "Prueba de conexión")
        put("texto", "Prueba: esto no es un pago")
        put("capturadaEn", Formato.iso(System.currentTimeMillis()))
      }
      alTerminar(publicar(cfg, cuerpo.toString()))
    }
  }

  // ---------- Cola ----------

  private fun procesar(ctx: Context) {
    siguiente?.cancel(false)
    siguiente = null
    val cfg = Almacen.config(ctx)
    var proxima = Long.MAX_VALUE

    for (item in Almacen.cola(ctx)) {
      val id = item.getString("id")
      val ahora = System.currentTimeMillis()
      val cuando = item.optLong("proximo")
      if (cuando > ahora) { proxima = minOf(proxima, cuando); continue }

      val r = if (cfg.url.isBlank()) Respuesta(false, 0, "Falta la URL de destino")
              else publicar(cfg, item.getString("cuerpo"))

      if (r.ok || r.estado == 409) {
        Almacen.actualizarEnCola(ctx, id, null)
        Almacen.actualizarHistorial(ctx, id, "enviado", if (r.estado == 409) "Ya lo tenía el servidor" else "HTTP ${r.estado}")
      } else {
        val intentos = item.optInt("intentos") + 1
        val espera = minOf(5_000L shl minOf(intentos - 1, 12), ESPERA_MAXIMA_MS)
        val otraVez = System.currentTimeMillis() + espera
        Almacen.actualizarEnCola(ctx, id, item.put("intentos", intentos).put("proximo", otraVez))
        Almacen.actualizarHistorial(ctx, id, "reintentando", "Intento $intentos: ${r.error ?: "HTTP ${r.estado}"}")
        proxima = minOf(proxima, otraVez)
        // Si el servidor no responde, no tiene sentido martillarlo con el resto
        // de la cola ahora: se conserva el orden y se sigue en el próximo turno.
        if (r.estado == 0 || r.estado >= 500) break
      }
      ReenviadorModule.emitir("historial")
    }

    if (proxima == Long.MAX_VALUE && Almacen.cola(ctx).isNotEmpty()) proxima = System.currentTimeMillis() + 5_000
    if (proxima != Long.MAX_VALUE) {
      val espera = maxOf(proxima - System.currentTimeMillis(), 1_000L)
      siguiente = hilo.schedule(Runnable { procesar(ctx) }, espera, TimeUnit.MILLISECONDS)
    }
    ReenviadorModule.emitir("estado")
  }

  private fun publicar(cfg: Config, cuerpo: String): Respuesta {
    if (cfg.url.isBlank()) return Respuesta(false, 0, "Falta la URL de destino")
    return try {
      val con = URL(cfg.url).openConnection() as HttpURLConnection
      con.requestMethod = "POST"
      con.connectTimeout = 10_000
      con.readTimeout = 15_000
      con.doOutput = true
      con.setRequestProperty("Content-Type", "application/json; charset=utf-8")
      con.setRequestProperty("User-Agent", "ReenviaPagos/$VERSION")
      val id = runCatching { JSONObject(cuerpo).optString("id") }.getOrNull()
      if (!id.isNullOrEmpty()) con.setRequestProperty("X-Reenvia-Id", id)
      if (cfg.secreto.isNotEmpty()) {
        val marca = (System.currentTimeMillis() / 1000).toString()
        con.setRequestProperty("X-Reenvia-Marca", marca)
        con.setRequestProperty("X-Reenvia-Firma", "sha256=" + hmac(cfg.secreto, "$marca.$cuerpo"))
      }
      con.outputStream.use { it.write(cuerpo.toByteArray(Charsets.UTF_8)) }
      val estado = con.responseCode
      runCatching { (if (estado < 400) con.inputStream else con.errorStream)?.close() }
      con.disconnect()
      Respuesta(estado in 200..299, estado, null)
    } catch (e: Exception) {
      Respuesta(false, 0, e.javaClass.simpleName + (e.message?.let { ": $it" } ?: ""))
    }
  }

  private fun hmac(secreto: String, datos: String): String {
    val mac = Mac.getInstance("HmacSHA256")
    mac.init(SecretKeySpec(secreto.toByteArray(Charsets.UTF_8), "HmacSHA256"))
    return mac.doFinal(datos.toByteArray(Charsets.UTF_8)).joinToString("") { "%02x".format(it) }
  }
}

internal object Formato {
  private val formateador = java.text.SimpleDateFormat("yyyy-MM-dd'T'HH:mm:ss.SSS'Z'", java.util.Locale.US).apply {
    timeZone = java.util.TimeZone.getTimeZone("UTC")
  }

  @Synchronized
  fun iso(ms: Long): String = formateador.format(java.util.Date(ms))

  fun sha256(texto: String): String =
    java.security.MessageDigest.getInstance("SHA-256")
      .digest(texto.toByteArray(Charsets.UTF_8))
      .joinToString("") { "%02x".format(it) }
}
