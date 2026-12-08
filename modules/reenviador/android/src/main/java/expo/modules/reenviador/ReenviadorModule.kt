package expo.modules.reenviador

import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.os.PowerManager
import android.provider.Settings
import android.service.notification.NotificationListenerService
import expo.modules.kotlin.Promise
import expo.modules.kotlin.exception.Exceptions
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import java.lang.ref.WeakReference

class ReenviadorModule : Module() {
  companion object {
    @Volatile
    private var oyente: ((String) -> Unit)? = null

    /** Avisa a la pantalla (si está abierta) de que algo cambió. */
    internal fun emitir(tipo: String) {
      oyente?.invoke(tipo)
    }
  }

  private val ctx: Context
    get() = appContext.reactContext ?: throw Exceptions.ReactContextLost()

  private fun componente() = ComponentName(ctx, EscuchaNotificacionesService::class.java)

  private fun abrir(accion: String) {
    ctx.startActivity(Intent(accion).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
  }

  override fun definition() = ModuleDefinition {
    Name("Reenviador")

    // Cada vez que se abre la app: deja programado el vigilante y, si el
    // servicio quedó suelto, lo reconecta sin que nadie tenga que pulsar nada.
    OnCreate {
      try {
        AlActualizar.programar(ctx)
        EscuchaNotificacionesService.asegurarConexion(ctx, "app abierta")
      } catch (e: Exception) {
        android.util.Log.w("ReenviaPagos", "No se pudo revisar la conexión al abrir", e)
      }
    }

    Events("onCambio")

    OnStartObserving("onCambio") {
      val modulo = WeakReference(this@ReenviadorModule)
      oyente = { tipo -> modulo.get()?.sendEvent("onCambio", mapOf("tipo" to tipo)) }
    }

    OnStopObserving("onCambio") {
      oyente = null
    }

    Function("tienePermiso") {
      EscuchaNotificacionesService.tienePermiso(ctx)
    }

    Function("abrirAjustesPermiso") {
      abrir(Settings.ACTION_NOTIFICATION_LISTENER_SETTINGS)
    }

    Function("bateriaSinRestriccion") {
      val pm = ctx.getSystemService(Context.POWER_SERVICE) as PowerManager
      pm.isIgnoringBatteryOptimizations(ctx.packageName)
    }

    Function("abrirAjustesBateria") {
      abrir(Settings.ACTION_IGNORE_BATTERY_OPTIMIZATION_SETTINGS)
    }

    Function("reconectar") {
      EscuchaNotificacionesService.forzarReconexion(ctx)
    }

    Function("obtenerConfig") {
      val c = Almacen.config(ctx)
      mapOf(
        "url" to c.url,
        "secreto" to c.secreto,
        "dispositivo" to c.dispositivo,
        "activo" to c.activo,
        "paquetes" to c.paquetes.toList(),
        "reglas" to c.reglas.values.map { r ->
          mapOf("paquete" to r.paquete, "nombre" to r.nombre, "medio" to r.medio, "ingreso" to r.ingreso, "excluir" to r.excluir, "remitentes" to r.remitentes)
        },
      )
    }

    Function("guardarConfig") { cambios: Map<String, Any?> ->
      Almacen.guardarConfig(ctx, cambios)
    }

    Function("appsVistas") {
      Almacen.vistas(ctx)
    }

    Function("estado") {
      Almacen.estado(ctx)
    }

    Function("historial") {
      Almacen.historial(ctx)
    }

    Function("borrarHistorial") {
      Almacen.borrarHistorial(ctx)
    }

    Function("reintentarPendientes") {
      Enviador.vaciar(ctx, forzar = true)
    }

    AsyncFunction("enviarPrueba") { promise: Promise ->
      Enviador.enviarPrueba(ctx) { r ->
        promise.resolve(mapOf("ok" to r.ok, "estado" to r.estado, "error" to r.error))
      }
    }
  }
}
