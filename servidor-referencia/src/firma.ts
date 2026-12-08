import { createHmac, timingSafeEqual } from 'node:crypto';

export type ResultadoFirma = { ok: true } | { ok: false; motivo: string };

/**
 * Comprueba X-Reenvia-Firma = "sha256=" + HMAC_SHA256(secreto, marca + "." + cuerpo).
 * - cuerpo: el body CRUDO, tal cual llegó (no JSON.stringify de lo parseado).
 * - ventana: tolerancia de reloj y anti-replay. El teléfono firma en cada
 *   intento, así que un reintento tardío trae marca nueva y pasa.
 */
export function verificarFirma(
  cuerpo: string,
  marca: string | undefined,
  firma: string | undefined,
  secreto: string,
  ahoraMs = Date.now(),
  ventanaSeg = 300,
): ResultadoFirma {
  if (!secreto || secreto.length < 16) return { ok: false, motivo: 'secreto del servidor no configurado' };
  if (!marca || !firma) return { ok: false, motivo: 'faltan cabeceras de firma' };
  const segundos = Number(marca);
  if (!Number.isFinite(segundos)) return { ok: false, motivo: 'marca inválida' };
  if (Math.abs(ahoraMs / 1000 - segundos) > ventanaSeg) {
    return { ok: false, motivo: 'marca fuera de ventana (¿reloj del teléfono mal?)' };
  }
  const esperada = 'sha256=' + createHmac('sha256', secreto).update(`${marca}.${cuerpo}`).digest('hex');
  const a = Buffer.from(firma);
  const b = Buffer.from(esperada);
  if (a.length !== b.length || !timingSafeEqual(a, b)) return { ok: false, motivo: 'firma inválida' };
  return { ok: true };
}
