import { NativeModule, requireOptionalNativeModule } from 'expo';

import type { Clasificacion, Regla } from './clasificador';

export * from './clasificador';

/** Nada se descarta: lo que no se entrega queda 'reintentando' hasta que el servidor responda 2xx o 409. */
export type EstadoEnvio = 'pendiente' | 'enviado' | 'reintentando';

export type ConfigReenvio = {
  /** URL https que recibe un POST JSON por cada notificación. */
  url: string;
  /** Clave para firmar con HMAC-SHA256 (cabecera X-Reenvia-Firma). */
  secreto: string;
  /** Nombre de este teléfono, viaja en cada envío. */
  dispositivo: string;
  activo: boolean;
  /** Paquetes Android cuyas notificaciones se reenvían. */
  paquetes: string[];
  /** Cómo se clasifica cada app. Se reenvía todo; la regla solo etiqueta. */
  reglas: Regla[];
};

export type AppVista = { paquete: string; nombre: string; ultimaVez: number; conteo: number };

export type EntradaHistorial = {
  id: string;
  /** Consecutivo por instalación: el servidor lo usa para detectar huecos. */
  secuencia: number;
  paquete: string;
  app: string;
  titulo: string;
  texto: string;
  /** Título + texto completo: lo que se clasificó. */
  contenido: string;
  clasificacion: Clasificacion;
  motivo: string;
  monto: number | null;
  /** en_vivo: llegó al momento. bandeja: se recuperó al reconectar el servicio. */
  origen: 'en_vivo' | 'bandeja';
  capturadaEn: string;
  estado: EstadoEnvio;
  detalle: string | null;
};

export type EstadoServicio = {
  instalacion: string;
  ultimaSecuencia: number;
  colaPendiente: number;
  escuchaConectada: boolean;
  /** ms epoch; 0 = nunca */
  ultimoLatido: number;
  ultimoLatidoOk: boolean;
  ultimoLatidoDetalle: string | null;
  /** SMS personales (remitente no autorizado) que el teléfono descartó sin enviar. */
  smsDescartados: number;
  /** Números de los últimos remitentes descartados (sin el texto), el más reciente primero. */
  remitentesDescartados: string[];
};

export type ResultadoPrueba = { ok: boolean; estado: number; error: string | null };

type Eventos = {
  onCambio(evento: { tipo: 'historial' | 'vistas' | 'permiso' | 'estado' }): void;
};

declare class ReenviadorModule extends NativeModule<Eventos> {
  tienePermiso(): boolean;
  abrirAjustesPermiso(): void;
  bateriaSinRestriccion(): boolean;
  abrirAjustesBateria(): void;
  reconectar(): void;
  obtenerConfig(): ConfigReenvio;
  guardarConfig(cambios: Partial<ConfigReenvio>): void;
  appsVistas(): AppVista[];
  estado(): EstadoServicio;
  historial(): EntradaHistorial[];
  borrarHistorial(): void;
  reintentarPendientes(): void;
  enviarPrueba(): Promise<ResultadoPrueba>;
}

/** null en web o en Expo Go: el módulo solo existe en un build nativo de Android. */
export const Reenviador = requireOptionalNativeModule<ReenviadorModule>('Reenviador');
