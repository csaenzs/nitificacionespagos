/**
 * Clasificador de notificaciones. ESTE ARCHIVO Y Clasificador.kt DEBEN HACER
 * EXACTAMENTE LO MISMO: el de Kotlin corre en el servicio (sin JS) y este en
 * la pantalla, para el probador y la vista previa. Si cambias uno, cambia el
 * otro y agrega el caso a test/casos-clasificador.json.
 *
 * Las reglas son frases, no expresiones regulares, para que cualquiera pueda
 * escribirlas desde la app:
 *   - Se ignoran mayúsculas, tildes y signos: "¡Te envió!" = "te envio".
 *   - Las palabras deben aparecer seguidas y completas: "te envio".
 *   - Un * al final de una palabra acepta cualquier terminación: "rechaz*"
 *     encaja con "rechazada", "rechazo"...
 */

export type Clasificacion = 'ingreso' | 'egreso' | 'otro' | 'dudosa';

export type Regla = {
  paquete: string;
  nombre: string;
  /** Cómo llamará el servidor a este medio de pago (nequi, daviplata…). */
  medio: string;
  /** Frases que indican un pago RECIBIDO. */
  ingreso: string[];
  /** Frases que descartan: pagos enviados, solicitudes, promociones, fallos… */
  excluir: string[];
  /**
   * Solo para apps de SMS: números que pueden enviar pagos, uno por entrada,
   * opcionalmente con su medio: "85540=bancolombia". Vacío = no se filtra.
   * Un SMS de otro remitente queda 'otro': nunca confirma un pago.
   */
  remitentes?: string[];
};

export type ResultadoClasificacion = {
  clasificacion: Clasificacion;
  /** Solo cuando es 'ingreso' con un único monto. */
  monto: number | null;
  /** Todos los montos encontrados en el texto. */
  montos: number[];
  pagador: string | null;
  motivo: string;
  /** Medio del remitente autorizado ("85540=bancolombia"); si es null, se usa el de la regla. */
  medio: string | null;
  /** SMS de un remitente no autorizado (personal): el teléfono no lo envía ni lo guarda. */
  descartar?: boolean;
};

/** "85540=bancolombia" → { clave: "85540", medio: "bancolombia" }. */
export function leerRemitente(entrada: string): { clave: string; medio: string | null } {
  const [numero = '', medio = ''] = entrada.split('=');
  return { clave: palabras(numero).join(''), medio: medio.trim() || null };
}

export function palabras(texto: string, conComodin = false): string[] {
  return texto
    .normalize('NFD')
    .replace(/\p{M}+/gu, '')
    .toLowerCase()
    .replace(conComodin ? /[^a-z0-9*]+/g : /[^a-z0-9]+/g, ' ')
    .trim()
    .split(' ')
    .filter(Boolean);
}

export function contieneFrase(textoPalabras: string[], frase: string): boolean {
  const f = palabras(frase, true);
  if (f.length === 0) return false;
  for (let i = 0; i + f.length <= textoPalabras.length; i++) {
    let ok = true;
    for (let j = 0; j < f.length && ok; j++) {
      const t = textoPalabras[i + j]!;
      const p = f[j]!;
      ok = p.endsWith('*') ? p.length > 1 && t.startsWith(p.slice(0, -1)) : t === p;
    }
    if (ok) return true;
  }
  return false;
}

/** Si tras el último separador hay exactamente 3 dígitos, es separador de miles. */
export function normalizarMonto(crudo: string): number | null {
  const sep = Math.max(crudo.lastIndexOf('.'), crudo.lastIndexOf(','));
  let n: number;
  if (sep === -1) n = Number(crudo);
  else if (crudo.length - sep - 1 === 3) n = Number(crudo.replace(/[.,]/g, ''));
  else n = Number(`${crudo.slice(0, sep).replace(/[.,]/g, '')}.${crudo.slice(sep + 1)}`);
  return Number.isFinite(n) ? n : null;
}

/**
 * Montos con $ o COP delante, sin repetir, en orden de aparición. También el
 * número justo después de "te envió" sin $: Nequi a Nequi dice
 * "YAMILET PAEZ te envió 2000, ¡lo mejor!".
 */
export function extraerMontos(texto: string): number[] {
  const salida: number[] = [];
  const patrones = [
    /(?:\$|\bCOP\b)\s?([0-9][0-9.,]*[0-9]|[0-9])/gi,
    /\bte (?:envi[oó]|transfiri[oó]|consign[oó]|pag[oó])\s+([0-9][0-9.,]*[0-9]|[0-9])(?![0-9])/gi,
  ];
  for (const patron of patrones) {
    for (const m of texto.matchAll(patron)) {
      const n = normalizarMonto(m[1]!);
      if (n != null && n > 0 && !salida.includes(n)) salida.push(n);
    }
  }
  return salida;
}

/** "… $50.000 de JUAN PÉREZ" o "JUAN PÉREZ te envió …". El salto de línea (título/texto) corta el nombre. */
export function extraerPagador(texto: string): string | null {
  const t = texto.replace(/\s*\n\s*/g, '. ').replace(/\s+/g, ' ');
  const tras = /\$\s?[0-9.,]+\s+de\s+([^!.,;]{2,60}?)(?=\s+(?:en|a|por|con|el|desde)\s|[!.,;]|$)/.exec(t);
  if (tras) return tras[1]!.trim();
  // Bancolombia: "recibiste una transferencia de NOMBRE por $5,000.00"
  const dePor = /\b(?:transferencia|plata|dinero|pago|consignaci[oó]n|giro) de\s+([^!.,;$]{2,60}?)\s+por\s+\$/i.exec(t);
  if (dePor) return dePor[1]!.trim();
  const antes = /(?:^|[.!¡]\s*)([^.!¡]{2,60}?)\s+te (?:envió|envio|transfirió|transfirio)(?!\p{L})/u.exec(t);
  return antes ? antes[1]!.trim() : null;
}

/**
 * Regla conservadora: ante cualquier duda, 'dudosa' (revisión manual), nunca
 * 'ingreso'. Una notificación de una app sin reglas da 'dudosa' u 'otro'.
 */
export function clasificar(
  original: string,
  regla: Pick<Regla, 'ingreso' | 'excluir' | 'remitentes'> | null,
  /** Título de la notificación; en SMS es el número. Si falta, la primera línea del texto. */
  remitente?: string | null,
): ResultadoClasificacion {
  const permitidos = (regla?.remitentes ?? []).map(leerRemitente).filter((r) => r.clave !== '');
  if (permitidos.length > 0) {
    const quien = (remitente ?? original.split('\n')[0] ?? '').trim();
    const clave = palabras(quien).join('');
    const autorizado = permitidos.find((p) => p.clave === clave);
    if (!autorizado) {
      return {
        clasificacion: 'otro',
        monto: null,
        montos: extraerMontos(original),
        pagador: null,
        medio: null,
        motivo: `remitente "${quien}" no está autorizado`,
        descartar: true,
      };
    }
    return { ...clasificarTexto(original, regla), medio: autorizado.medio };
  }
  return { ...clasificarTexto(original, regla), medio: null };
}

function clasificarTexto(
  original: string,
  regla: Pick<Regla, 'ingreso' | 'excluir'> | null,
): Omit<ResultadoClasificacion, 'medio'> {
  const texto = original.replace(/[\u00a0\u2007\u202f]/g, ' ');
  const t = palabras(texto);
  const montos = extraerMontos(texto);
  const pagador = extraerPagador(texto);
  const positivo = regla?.ingreso.find((f) => contieneFrase(t, f)) ?? null;
  const negativo = regla?.excluir.find((f) => contieneFrase(t, f)) ?? null;

  if (positivo != null && negativo != null) {
    return { clasificacion: 'dudosa', monto: null, montos, pagador, motivo: `dice "${positivo}" y también "${negativo}"` };
  }
  if (positivo != null) {
    if (montos.length === 1) return { clasificacion: 'ingreso', monto: montos[0]!, montos, pagador, motivo: `dice "${positivo}"` };
    return {
      clasificacion: 'dudosa',
      monto: null,
      montos,
      pagador,
      motivo: montos.length === 0 ? `dice "${positivo}" pero no trae monto` : `dice "${positivo}" pero trae varios montos`,
    };
  }
  if (negativo != null) return { clasificacion: 'egreso', monto: null, montos, pagador: null, motivo: `dice "${negativo}"` };
  if (montos.length > 0) return { clasificacion: 'dudosa', monto: null, montos, pagador, motivo: 'trae monto pero ninguna frase conocida' };
  return { clasificacion: 'otro', monto: null, montos, pagador: null, motivo: 'sin monto ni frases conocidas' };
}

const EXCLUIR_COMUN = [
  'enviaste', 'recibio tu', 'el envio', 'envio de plata', 'envio exitoso', 'pagaste', 'transferiste', 'retiraste', 'compraste', 'consignaste', 'recargaste',
  'te pidio', 'te pide', 'solicit*', 'te cobr*', 'cobro',
  'compra', 'retiro', 'debito', 'pago de servicio*',
  'rechaz*', 'fallid*', 'no se pudo', 'no pudimos', 'revers*', 'devolucion', 'devuelt*', 'cancelad*',
  'promo*', 'gana', 'ganate', 'sorteo', 'descuento*', 'cashback', 'oferta*', 'aprovecha', 'participa', 'prestamo*', 'preaprobad*',
  'recordatorio', 'vence', 'programad*', 'pendiente*',
  'codigo', 'clave', 'otp', 'inicio de sesion', 'ingreso a tu cuenta',
];

const INGRESO_COMUN = [
  'recibiste', 'has recibido', 'recibio', 'te envio', 'te enviaron', 'te transfirio', 'te transfirieron',
  'te consigno', 'te consignaron', 'te llego', 'te llegaron', 'te pago', 'te pagaron',
  'pago recibido', 'transferencia recibida', 'abono a tu', 'abono transferencia', 'transferencia a su llave',
];

/**
 * Punto de partida. Los textos reales cambian: ajústalos desde la app con el
 * probador y tus notificaciones del historial.
 */
/**
 * Bancos que avisan por SMS. Solo cuentan los remitentes autorizados: agrega
 * aquí (o desde la app) el número de cada banco con su medio. Solo códigos
 * publicados por el banco o por la CRC (revisado dic-2026):
 *   - Bancolombia 85540 (visto en SMS reales) y 85630: carta de Bancolombia a la CRC.
 *   - Nequi 85954: Nequi dice que es su único número para reportar transacciones.
 *   - Banco de Bogotá 85264, 899090, 87850, 899950: publicados por el banco.
 *   - Davivienda 87188: remitente de un SMS real de abono (verificado por el usuario, dic-2026).
 * Si falta un banco, tómalo del primer SMS real (queda en el historial como
 * "remitente no autorizado").
 */
const REMITENTES_SMS = [
  '85540=bancolombia',
  '85630=bancolombia',
  '85954=nequi',
  '87188=davivienda',
  '85264=bancodebogota',
  '899090=bancodebogota',
  '87850=bancodebogota',
  '899950=bancodebogota',
];

export const REGLAS_PREDETERMINADAS: Regla[] = [
  { paquete: 'com.nequi.MobileApp', nombre: 'Nequi', medio: 'nequi', ingreso: INGRESO_COMUN, excluir: EXCLUIR_COMUN },
  { paquete: 'com.davivienda.daviplataapp', nombre: 'Daviplata', medio: 'daviplata', ingreso: INGRESO_COMUN, excluir: EXCLUIR_COMUN },
  { paquete: 'co.com.bancolombia.personas.superapp', nombre: 'Bancolombia', medio: 'bancolombia', ingreso: INGRESO_COMUN, excluir: EXCLUIR_COMUN },
  { paquete: 'com.google.android.apps.messaging', nombre: 'Mensajes (SMS)', medio: 'sms', ingreso: INGRESO_COMUN, excluir: EXCLUIR_COMUN, remitentes: REMITENTES_SMS },
  { paquete: 'com.samsung.android.messaging', nombre: 'Mensajes Samsung (SMS)', medio: 'sms', ingreso: INGRESO_COMUN, excluir: EXCLUIR_COMUN, remitentes: REMITENTES_SMS },
  { paquete: 'com.android.mms', nombre: 'Mensajes Xiaomi (SMS)', medio: 'sms', ingreso: INGRESO_COMUN, excluir: EXCLUIR_COMUN, remitentes: REMITENTES_SMS },
];

/** Apps de SMS: sin lista de remitentes, cualquiera podría escribir "Recibiste $50.000". */
export const PAQUETES_SMS = ['com.google.android.apps.messaging', 'com.samsung.android.messaging', 'com.android.mms'];

export function reglaInicial(paquete: string, nombre: string): Regla {
  const conocida = REGLAS_PREDETERMINADAS.find((r) => r.paquete === paquete);
  if (conocida) {
    return {
      ...conocida,
      ingreso: [...conocida.ingreso],
      excluir: [...conocida.excluir],
      ...(conocida.remitentes ? { remitentes: [...conocida.remitentes] } : {}),
    };
  }
  const medio = nombre.toLowerCase().normalize('NFD').replace(/[^a-z0-9]+/g, '') || paquete;
  return { paquete, nombre, medio, ingreso: [...INGRESO_COMUN], excluir: [...EXCLUIR_COMUN] };
}
