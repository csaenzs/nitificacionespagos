package expo.modules.reenviador

import android.app.AlarmManager
import android.app.PendingIntent
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.os.Handler
import android.os.Looper
import android.os.SystemClock

/**
 * Vigilante del servicio de notificaciones, independiente de la app:
 *  - al instalar una versión nueva (Android desconecta el servicio),
 *  - al encender el teléfono,
 *  - y cada 15 minutos con una alarma del sistema,
 * comprueba que el servicio esté enlazado y, si no, lo reconecta solo.
 * Además vuelve a programar la alarma, que Android borra al reiniciar.
 */
class AlActualizar : BroadcastReceiver() {
  companion object {
    private const val ACCION_REVISAR = "expo.modules.reenviador.REVISAR"
    private const val CADA_MS = 15L * 60 * 1000
    // Margen para que Android enlace el servicio por su cuenta antes de forzarlo.
    // (goAsync permite unos 10 s en total).
    private const val ESPERA_MS = 5_000L

    fun programar(ctx: Context) {
      val am = ctx.getSystemService(Context.ALARM_SERVICE) as AlarmManager
      val pi = PendingIntent.getBroadcast(
        ctx, 0,
        Intent(ctx, AlActualizar::class.java).setAction(ACCION_REVISAR),
        PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
      )
      am.setInexactRepeating(
        AlarmManager.ELAPSED_REALTIME_WAKEUP,
        SystemClock.elapsedRealtime() + CADA_MS,
        CADA_MS,
        pi,
      )
    }
  }

  override fun onReceive(ctx: Context, intent: Intent) {
    val app = ctx.applicationContext
    val motivo = when (intent.action) {
      Intent.ACTION_MY_PACKAGE_REPLACED -> "actualización"
      Intent.ACTION_BOOT_COMPLETED, "android.intent.action.QUICKBOOT_POWERON" -> "encendido"
      ACCION_REVISAR -> "revisión periódica"
      else -> return
    }
    programar(app)
    val pendiente = goAsync()
    Handler(Looper.getMainLooper()).postDelayed({
      try {
        EscuchaNotificacionesService.asegurarConexion(app, motivo)
        if (EscuchaNotificacionesService.conectada) Enviador.vaciar(app)
      } finally {
        pendiente.finish()
      }
    }, ESPERA_MS)
  }
}
