import { REGLAS_PREDETERMINADAS } from '../../modules/reenviador/clasificador';

/**
 * Paquetes conocidos de billeteras y bancos en Colombia, para no tener que
 * esperar a la primera notificación. Si alguno no coincide con tu versión de
 * la app, usa la lista de "apps detectadas", que toma el paquete real.
 */
export const APPS_SUGERIDAS = REGLAS_PREDETERMINADAS.map(({ paquete, nombre }) => ({ paquete, nombre }));

/**
 * Apps donde cualquiera puede escribirte un texto como "Recibiste $50.000":
 * activarlas abre la puerta a pagos falsos. Solo se avisa, no se bloquea.
 */
export const APPS_DE_MENSAJES = [
  'com.whatsapp',
  'com.whatsapp.w4b',
  'org.telegram.messenger',
  'com.facebook.orca',
  'com.instagram.android',
  'com.google.android.apps.messaging',
  'com.samsung.android.messaging',
  'com.android.mms',
  'com.google.android.gm',
];
