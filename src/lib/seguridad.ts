import * as Crypto from 'expo-crypto';
import * as LocalAuthentication from 'expo-local-authentication';
import * as SecureStore from 'expo-secure-store';

/**
 * Bloqueo local de la app: PIN (guardado como hash con sal en el Keystore de
 * Android vía SecureStore) y, si el usuario quiere, huella o rostro.
 *
 * Solo protege la INTERFAZ: el servicio que escucha notificaciones es nativo y
 * sigue reenviando aunque la app esté bloqueada.
 */

const CLAVE_HASH = 'pin_hash';
const CLAVE_SAL = 'pin_sal';
const CLAVE_BIOMETRIA = 'pin_biometria';
const CLAVE_FALLOS = 'pin_fallos';
const CLAVE_ESPERA = 'pin_espera_hasta';

export const LARGO_PIN = 4;
const FALLOS_ANTES_DE_ESPERAR = 5;
const ESPERA_MS = 30_000;

async function hashDe(pin: string, sal: string): Promise<string> {
  return Crypto.digestStringAsync(Crypto.CryptoDigestAlgorithm.SHA256, `${sal}:${pin}`);
}

export async function tienePin(): Promise<boolean> {
  return (await SecureStore.getItemAsync(CLAVE_HASH)) != null;
}

export async function crearPin(pin: string): Promise<void> {
  const sal = Crypto.randomUUID();
  await SecureStore.setItemAsync(CLAVE_SAL, sal);
  await SecureStore.setItemAsync(CLAVE_HASH, await hashDe(pin, sal));
  await SecureStore.deleteItemAsync(CLAVE_FALLOS);
  await SecureStore.deleteItemAsync(CLAVE_ESPERA);
}

export type ResultadoPin = { ok: true } | { ok: false; esperaHasta: number | null; intentosRestantes: number };

/** Hasta cuándo hay que esperar por demasiados intentos (ms epoch), o null. */
export async function esperaHasta(): Promise<number | null> {
  const v = Number(await SecureStore.getItemAsync(CLAVE_ESPERA));
  return v > Date.now() ? v : null;
}

export async function verificarPin(pin: string): Promise<ResultadoPin> {
  const espera = await esperaHasta();
  if (espera) return { ok: false, esperaHasta: espera, intentosRestantes: 0 };

  const [hash, sal] = await Promise.all([SecureStore.getItemAsync(CLAVE_HASH), SecureStore.getItemAsync(CLAVE_SAL)]);
  if (hash && sal && (await hashDe(pin, sal)) === hash) {
    await SecureStore.deleteItemAsync(CLAVE_FALLOS);
    return { ok: true };
  }
  const fallos = Number(await SecureStore.getItemAsync(CLAVE_FALLOS)) + 1;
  if (fallos >= FALLOS_ANTES_DE_ESPERAR) {
    const hasta = Date.now() + ESPERA_MS;
    await SecureStore.setItemAsync(CLAVE_ESPERA, String(hasta));
    await SecureStore.deleteItemAsync(CLAVE_FALLOS);
    return { ok: false, esperaHasta: hasta, intentosRestantes: 0 };
  }
  await SecureStore.setItemAsync(CLAVE_FALLOS, String(fallos));
  return { ok: false, esperaHasta: null, intentosRestantes: FALLOS_ANTES_DE_ESPERAR - fallos };
}

export async function borrarPin(): Promise<void> {
  await Promise.all(
    [CLAVE_HASH, CLAVE_SAL, CLAVE_BIOMETRIA, CLAVE_FALLOS, CLAVE_ESPERA].map((c) => SecureStore.deleteItemAsync(c)),
  );
}

/** El teléfono tiene huella/rostro y al menos uno registrado. */
export async function biometriaDisponible(): Promise<boolean> {
  try {
    return (await LocalAuthentication.hasHardwareAsync()) && (await LocalAuthentication.isEnrolledAsync());
  } catch {
    return false;
  }
}

export async function biometriaActiva(): Promise<boolean> {
  return (await SecureStore.getItemAsync(CLAVE_BIOMETRIA)) === '1';
}

export async function activarBiometria(activa: boolean): Promise<void> {
  if (activa) await SecureStore.setItemAsync(CLAVE_BIOMETRIA, '1');
  else await SecureStore.deleteItemAsync(CLAVE_BIOMETRIA);
}

export async function pedirBiometria(motivo = 'Desbloquear Reenvía Pagos'): Promise<boolean> {
  try {
    const r = await LocalAuthentication.authenticateAsync({
      promptMessage: motivo,
      cancelLabel: 'Usar PIN',
      disableDeviceFallback: true,
    });
    return r.success;
  } catch {
    return false;
  }
}
