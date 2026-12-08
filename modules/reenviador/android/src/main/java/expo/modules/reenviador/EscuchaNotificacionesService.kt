package expo.modules.reenviador

import android.app.Notification
import android.content.ComponentName
import android.content.Context
import android.content.pm.ApplicationInfo
import android.content.pm.PackageManager
import android.os.Build
import android.os.Bundle
import android.service.notification.NotificationListenerService
import android.service.notification.StatusBarNotification
import android.util.Log
import org.json.JSONObject

/**
 * Android mantiene vivo este servicio mientras el usuario le dé "Acceso a
 * notificaciones", aunque la app esté cerrada. Por eso el filtrado y el envío
 * se hacen aquí, en nativo, sin depender de que la parte JS esté corriendo.
 */
class EscuchaNotificacionesService : NotificationListenerService() {
  companion object {
    @Volatile
    var conectada: Boolean = false

    /**
     * requestRebind solo no basta: tras actualizar la app (y en HyperOS) el
     * sistema lo ignora. Apagar y encender el componente obliga a Android a
     * soltar la conexión vieja y volver a enlazar el servicio.
     */
    fun tienePermiso(ctx: Context): Boolean {
      val habilitados = android.provider.Settings.Secure.getString(ctx.contentResolver, "enabled_notification_listeners").orEmpty()
      return habilitados.split(":").mapNotNull { ComponentName.unflattenFromString(it) }
        .any { it.packageName == ctx.packageName }
    }

    /**
     * Si el usuario dio el permiso pero el servicio no está enlazado, lo
     * reconecta. Sin permiso no hace nada (no se puede, y no hay que insistir).
     */
    fun asegurarConexion(ctx: Context, motivo: String) {
      if (conectada || !tienePermiso(ctx)) return
      Log.i("ReenviaPagos", "Servicio desconectado ($motivo): reconectando")
      forzarReconexion(ctx)
    }

    fun forzarReconexion(ctx: Context) {
      val componente = ComponentName(ctx, EscuchaNotificacionesService::class.java)
      val pm = ctx.packageManager
      try {
        pm.setComponentEnabledSetting(componente, PackageManager.COMPONENT_ENABLED_STATE_DISABLED, PackageManager.DONT_KILL_APP)
        pm.setComponentEnabledSetting(componente, PackageManager.COMPONENT_ENABLED_STATE_DEFAULT, PackageManager.DONT_KILL_APP)
      } catch (e: Exception) {
        Log.w("ReenviaPagos", "No se pudo reiniciar el componente del servicio", e)
      }
      try {
        requestRebind(componente)
      } catch (e: Exception) {
        Log.w("ReenviaPagos", "requestRebind falló", e)
      }
    }
  }

  override fun onListenerConnected() {
    conectada = true
    AlActualizar.programar(this)
    Enviador.iniciarLatidos(this)
    // Lo que llegó mientras el servicio estaba caído (reinicio del teléfono,
    // Android lo mató, se actualizó la app…) y sigue en la bandeja. Lo ya
    // capturado se descarta solo porque el id es el mismo.
    try {
      activeNotifications?.forEach { procesarSeguro(it, "bandeja") }
    } catch (e: Exception) {
      Log.w("ReenviaPagos", "No se pudo leer la bandeja al reconectar", e)
    }
    Enviador.vaciar(this)
    Enviador.latidoAhora(this)
    ReenviadorModule.emitir("estado")
  }

  override fun onListenerDisconnected() {
    conectada = false
    Enviador.latidoAhora(this)
    ReenviadorModule.emitir("estado")
    // Pide al sistema que vuelva a conectarnos en cuanto pueda.
    requestRebind(ComponentName(this, EscuchaNotificacionesService::class.java))
  }

  override fun onNotificationPosted(sbn: StatusBarNotification?) {
    if (sbn != null) procesarSeguro(sbn, "en_vivo")
  }

  private fun procesarSeguro(sbn: StatusBarNotification, origen: String) {
    if (sbn.packageName == packageName) return
    try {
      procesar(sbn, origen)
    } catch (e: Exception) {
      Log.w("ReenviaPagos", "No se pudo procesar una notificación", e)
    }
  }

  private fun procesar(sbn: StatusBarNotification, origen: String) {
    val n = sbn.notification ?: return
    // El resumen de grupo ("3 movimientos nuevos") repite lo que ya trajeron
    // las notificaciones hijas; reenviarlo contaría el pago dos veces.
    if (n.flags and Notification.FLAG_GROUP_SUMMARY != 0) return

    val extras = n.extras ?: Bundle()
    val paquete = sbn.packageName
    val nombreApp = nombreDeApp(paquete, extras)
    if (Almacen.registrarVista(this, paquete, nombreApp)) ReenviadorModule.emitir("vistas")

    val cfg = Almacen.config(this)
    if (!cfg.activo || paquete !in cfg.paquetes) return

    val titulo = extras.getCharSequence(Notification.EXTRA_TITLE)?.toString().orEmpty()
    val texto = extras.getCharSequence(Notification.EXTRA_TEXT)?.toString().orEmpty()
    val textoGrande = extras.getCharSequence(Notification.EXTRA_BIG_TEXT)?.toString()
    val subTexto = extras.getCharSequence(Notification.EXTRA_SUB_TEXT)?.toString()
    val lineas = extras.getCharSequenceArray(Notification.EXTRA_TEXT_LINES)?.joinToString("\n")
    val contenido = listOfNotNull(titulo, textoGrande ?: texto, lineas).joinToString("\n").trim()
    if (contenido.isEmpty()) return

    // Se reenvía TODO lo de las apps elegidas, ya clasificado: así el servidor
    // ve la secuencia completa y un cambio de texto del banco no hace que un
    // pago se quede en el teléfono sin que nadie lo sepa.
    val regla = cfg.reglas[paquete]
    val c = Clasificador.clasificar(contenido, regla, titulo)

    // Excepción: SMS de remitentes que no son bancos autorizados (mensajes
    // personales, códigos, publicidad). No salen del teléfono ni se guardan en
    // el historial, y no consumen número de secuencia (no dejan huecos).
    if (c.descartar) {
      Almacen.contarDescartado(this, titulo)
      ReenviadorModule.emitir("estado")
      return
    }

    // Id determinístico: la misma notificación da siempre el mismo id, aunque
    // se re-publique, se relea de la bandeja o se reinstale la app. El
    // servidor deduplica con él. Un pago nuevo trae otro "when" y otro id.
    val instante = if (n.`when` > 0) n.`when` else sbn.postTime
    val id = Formato.sha256("$paquete|${sbn.key}|$instante|$contenido")

    val ahora = System.currentTimeMillis()
    val cuerpo = JSONObject().apply {
      put("id", id)
      put("tipo", "notificacion")
      put("origen", origen)
      put("dispositivo", cfg.dispositivo)
      put("paquete", paquete)
      put("app", nombreApp)
      put("titulo", titulo)
      put("texto", texto)
      put("textoGrande", textoGrande ?: JSONObject.NULL)
      put("subTexto", subTexto ?: JSONObject.NULL)
      put("lineas", lineas ?: JSONObject.NULL)
      put("clasificacion", c.clasificacion)
      put("motivo", c.motivo)
      put("monto", c.monto ?: JSONObject.NULL)
      put("montos", org.json.JSONArray(c.montos))
      put("pagador", c.pagador ?: JSONObject.NULL)
      put("medio", c.medio ?: regla?.medio?.takeIf { it.isNotBlank() } ?: JSONObject.NULL)
      put("publicadaEn", Formato.iso(sbn.postTime))
      put("capturadaEn", Formato.iso(ahora))
    }
    val resumen = JSONObject().apply {
      put("paquete", paquete)
      put("app", nombreApp)
      put("titulo", titulo)
      put("texto", textoGrande ?: texto)
      put("contenido", contenido)
      put("clasificacion", c.clasificacion)
      put("motivo", c.motivo)
      put("monto", c.monto ?: JSONObject.NULL)
      put("origen", origen)
      put("capturadaEn", Formato.iso(ahora))
    }
    if (Almacen.capturar(this, cuerpo, resumen)) {
      ReenviadorModule.emitir("historial")
      Enviador.vaciar(this)
    }
  }

  private fun nombreDeApp(paquete: String, extras: Bundle): String {
    // Desde Android 11 no se pueden consultar otras apps sin QUERY_ALL_PACKAGES,
    // pero la notificación trae su ApplicationInfo en "android.appInfo".
    val info: ApplicationInfo? = try {
      if (Build.VERSION.SDK_INT >= 33) {
        extras.getParcelable("android.appInfo", ApplicationInfo::class.java)
      } else {
        @Suppress("DEPRECATION")
        extras.getParcelable<ApplicationInfo>("android.appInfo")
      }
    } catch (e: Exception) { null }
    return try {
      (info ?: packageManager.getApplicationInfo(paquete, 0)).loadLabel(packageManager).toString()
    } catch (e: Exception) {
      paquete
    }
  }
}
