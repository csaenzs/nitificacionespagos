package expo.modules.reenviador

import org.json.JSONArray
import org.json.JSONObject
import java.text.Normalizer

/**
 * Copia exacta de modules/reenviador/clasificador.ts (allí están las pruebas,
 * con test/casos-clasificador.json). Si cambias uno, cambia el otro.
 */
internal data class Regla(
  val paquete: String,
  val nombre: String,
  val medio: String,
  val ingreso: List<String>,
  val excluir: List<String>,
  /** Solo SMS: "85540=bancolombia". Vacía = no se filtra por remitente. */
  val remitentes: List<String> = emptyList(),
) {
  companion object {
    fun desdeJson(o: JSONObject): Regla {
      fun lista(clave: String): List<String> {
        val a = o.optJSONArray(clave) ?: JSONArray()
        return (0 until a.length()).map { a.getString(it) }
      }
      return Regla(
        paquete = o.getString("paquete"),
        nombre = o.optString("nombre", o.getString("paquete")),
        medio = o.optString("medio", ""),
        ingreso = lista("ingreso"),
        excluir = lista("excluir"),
        remitentes = lista("remitentes"),
      )
    }
  }
}

internal data class ResultadoClasificacion(
  val clasificacion: String,
  val monto: Double?,
  val montos: List<Double>,
  val pagador: String?,
  val motivo: String,
  /** Medio del remitente autorizado; null = el de la regla. */
  val medio: String? = null,
  /** SMS de un remitente no autorizado (personal): no sale del teléfono. */
  val descartar: Boolean = false,
)

internal object Clasificador {
  private val marcas = Regex("""\p{M}+""")
  private val espacios = Regex("""\s+""")
  private val espaciosDuros = Regex("[\u00a0\u2007\u202f]")
  private val noPalabra = Regex("[^a-z0-9]+")
  private val noPalabraComodin = Regex("[^a-z0-9*]+")
  private val patronMonto = Regex("""(?:\$|\bCOP\b)\s?([0-9][0-9.,]*[0-9]|[0-9])""", RegexOption.IGNORE_CASE)
  private val pagadorTras = Regex("""\$\s?[0-9.,]+\s+de\s+([^!.,;]{2,60}?)(?=\s+(?:en|a|por|con|el|desde)\s|[!.,;]|$)""")
  private val pagadorDePor = Regex("""\b(?:transferencia|plata|dinero|pago|consignaci[oó]n|giro) de\s+([^!.,;$]{2,60}?)\s+por\s+\$""", RegexOption.IGNORE_CASE)
  private val patronMontoSinSigno = Regex("""\bte (?:envi[oó]|transfiri[oó]|consign[oó]|pag[oó])\s+([0-9][0-9.,]*[0-9]|[0-9])(?![0-9])""", RegexOption.IGNORE_CASE)
  private val saltoLinea = Regex("""\s*\n\s*""")
  private val pagadorAntes = Regex("""(?:^|[.!¡]\s*)([^.!¡]{2,60}?)\s+te (?:envió|envio|transfirió|transfirio)(?!\p{L})""")

  fun palabras(texto: String, conComodin: Boolean = false): List<String> =
    Normalizer.normalize(texto, Normalizer.Form.NFD)
      .replace(marcas, "")
      .lowercase()
      .replace(if (conComodin) noPalabraComodin else noPalabra, " ")
      .trim()
      .split(" ")
      .filter { it.isNotEmpty() }

  fun contieneFrase(texto: List<String>, frase: String): Boolean {
    val f = palabras(frase, true)
    if (f.isEmpty()) return false
    var i = 0
    while (i + f.size <= texto.size) {
      var ok = true
      var j = 0
      while (j < f.size && ok) {
        val t = texto[i + j]
        val p = f[j]
        ok = if (p.endsWith("*")) p.length > 1 && t.startsWith(p.dropLast(1)) else t == p
        j++
      }
      if (ok) return true
      i++
    }
    return false
  }

  fun normalizarMonto(crudo: String): Double? {
    val sep = maxOf(crudo.lastIndexOf('.'), crudo.lastIndexOf(','))
    val n = when {
      sep == -1 -> crudo.toDoubleOrNull()
      crudo.length - sep - 1 == 3 -> crudo.replace(".", "").replace(",", "").toDoubleOrNull()
      else -> "${crudo.substring(0, sep).replace(".", "").replace(",", "")}.${crudo.substring(sep + 1)}".toDoubleOrNull()
    }
    return n?.takeIf { it.isFinite() }
  }

  fun extraerMontos(texto: String): List<Double> {
    val salida = mutableListOf<Double>()
    // Nequi a Nequi no pone $: "YAMILET PAEZ te envió 2000, ¡lo mejor!"
    for (patron in listOf(patronMonto, patronMontoSinSigno)) {
      for (m in patron.findAll(texto)) {
        val n = normalizarMonto(m.groupValues[1])
        if (n != null && n > 0 && n !in salida) salida.add(n)
      }
    }
    return salida
  }

  fun extraerPagador(texto: String): String? {
    // El salto de línea (título/texto) corta el nombre.
    val t = texto.replace(saltoLinea, ". ").replace(espacios, " ")
    pagadorTras.find(t)?.let { return it.groupValues[1].trim() }
    // Bancolombia: "recibiste una transferencia de NOMBRE por $5,000.00"
    pagadorDePor.find(t)?.let { return it.groupValues[1].trim() }
    return pagadorAntes.find(t)?.groupValues?.get(1)?.trim()
  }

  /** "85540=bancolombia" → ("85540", "bancolombia"). */
  fun leerRemitente(entrada: String): Pair<String, String?> {
    val partes = entrada.split("=")
    val medio = partes.getOrNull(1)?.trim()?.takeIf { it.isNotEmpty() }
    return palabras(partes[0]).joinToString("") to medio
  }

  /** remitente: título de la notificación (en SMS, el número). */
  fun clasificar(original: String, regla: Regla?, remitente: String? = null): ResultadoClasificacion {
    val permitidos = regla?.remitentes.orEmpty().map { leerRemitente(it) }.filter { it.first.isNotEmpty() }
    if (permitidos.isNotEmpty()) {
      val quien = (remitente ?: original.substringBefore('\n')).trim()
      val clave = palabras(quien).joinToString("")
      val autorizado = permitidos.firstOrNull { it.first == clave }
        ?: return ResultadoClasificacion("otro", null, extraerMontos(original), null, "remitente \"$quien\" no está autorizado", descartar = true)
      return clasificarTexto(original, regla).copy(medio = autorizado.second)
    }
    return clasificarTexto(original, regla)
  }

  private fun clasificarTexto(original: String, regla: Regla?): ResultadoClasificacion {
    val texto = original.replace(espaciosDuros, " ")
    val t = palabras(texto)
    val montos = extraerMontos(texto)
    val pagador = extraerPagador(texto)
    val positivo = regla?.ingreso?.firstOrNull { contieneFrase(t, it) }
    val negativo = regla?.excluir?.firstOrNull { contieneFrase(t, it) }

    if (positivo != null && negativo != null) {
      return ResultadoClasificacion("dudosa", null, montos, pagador, "dice \"$positivo\" y también \"$negativo\"")
    }
    if (positivo != null) {
      if (montos.size == 1) return ResultadoClasificacion("ingreso", montos[0], montos, pagador, "dice \"$positivo\"")
      return ResultadoClasificacion(
        "dudosa", null, montos, pagador,
        if (montos.isEmpty()) "dice \"$positivo\" pero no trae monto" else "dice \"$positivo\" pero trae varios montos",
      )
    }
    if (negativo != null) return ResultadoClasificacion("egreso", null, montos, null, "dice \"$negativo\"")
    if (montos.isNotEmpty()) return ResultadoClasificacion("dudosa", null, montos, pagador, "trae monto pero ninguna frase conocida")
    return ResultadoClasificacion("otro", null, montos, null, "sin monto ni frases conocidas")
  }
}
