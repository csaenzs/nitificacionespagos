export type MedioPago = string; // 'nequi' | 'daviplata' | …

export type Clasificacion = 'ingreso' | 'egreso' | 'otro' | 'dudosa';

/** Lo que manda el teléfono por cada notificación (ver README de la app). */
export type NotificacionEntrante = {
  id: string;
  tipo: 'notificacion';
  origen?: 'en_vivo' | 'bandeja';
  dispositivo: string;
  instalacion: string;
  secuencia: number;
  paquete: string;
  app: string;
  titulo: string;
  texto: string;
  textoGrande?: string | null;
  subTexto?: string | null;
  lineas?: string | null;
  /** Clasificación hecha en el teléfono con las reglas que configuró el usuario. */
  clasificacion?: Clasificacion;
  motivo?: string;
  monto?: number | null;
  montos?: number[];
  pagador?: string | null;
  medio?: string | null;
  publicadaEn: string;
  capturadaEn: string;
};

export type LatidoEntrante = {
  id: string;
  tipo: 'latido';
  dispositivo: string;
  instalacion: string;
  ultimaSecuencia: number;
  colaPendiente: number;
  escuchaConectada: boolean;
  reenvioActivo: boolean;
  paquetes: string[];
  bateria: number;
  cargando: boolean;
  version: string;
  enviadoEn: string;
};

export type PruebaEntrante = { id: string; tipo: 'prueba'; dispositivo: string };

export type CuerpoEntrante = NotificacionEntrante | LatidoEntrante | PruebaEntrante;

export type EstadoNotificacion =
  | 'recibida' //    guardada, aún sin procesar
  | 'procesando' //  un proceso la reclamó
  | 'conciliada' //  pagó exactamente una intención
  | 'sin_pedido' //  ingreso válido pero ninguna intención encaja → revisión
  | 'ambigua' //     más de una intención encaja → revisión, NO se confirma
  | 'dudosa' //      el texto no es claro → revisión
  | 'ignorada'; //   no es ingreso, o app no permitida

export const ESTADOS_EN_REVISION: EstadoNotificacion[] = ['sin_pedido', 'ambigua', 'dudosa', 'ignorada'];

export type NotificacionGuardada = NotificacionEntrante & {
  medioServidor: MedioPago | null;
  estado: EstadoNotificacion;
  pedidoId: string | null;
  candidatos: string[];
  decision: string | null;
  recibidaEn: Date;
  actualizadaEn: Date;
};

/**
 * Intención de pago: lo que une un pago con un USUARIO. Se crea cuando el
 * usuario pulsa "Comprar", antes de pagar.
 */
export type Pedido = {
  id: string;
  usuarioId: string;
  /** Qué compra: "pase-mensual", "suscripcion-pro"… */
  referencia: string;
  medio: MedioPago;
  /** Precio del producto. */
  montoBase: number;
  /** Lo que se le pide transferir: único entre las intenciones reservadas. */
  monto: number;
  creadoEn: Date;
  /** Hasta cuándo se confirma sola. Después, un pago con este monto va a revisión. */
  venceEn: Date;
  estado: 'pendiente' | 'pagado' | 'vencido' | 'cancelado';
  /** Opcional: nombre con el que el usuario dijo que pagaría. */
  pagadorEsperado?: string | null;
  notificacionId?: string | null;
  pagadoEn?: Date | null;
  /** 'automatico' o el id del administrador que lo asignó a mano. */
  confirmadoPor?: string | null;
};

export type Latido = LatidoEntrante & { recibidoEn: Date };

/**
 * Lo que el conciliador necesita de la base de datos. Las operaciones
 * ATÓMICAS son las que garantizan idempotencia y que un pago no se cuente dos
 * veces; el README muestra cómo hacerlas en Prisma/Postgres.
 */
export interface Repositorio {
  // ---- Intenciones y reserva de montos ----
  /**
   * ATÓMICA. Reserva (medio, monto) hasta liberaEn. Falla si otra intención lo
   * tiene reservado y su reserva no ha vencido.
   */
  reservarMonto(medio: MedioPago, monto: number, pedidoId: string, liberaEn: Date, ahora: Date): Promise<boolean>;
  montosReservados(medio: MedioPago, ahora: Date): Promise<number[]>;
  /** Intención dueña de la reserva vigente de ese monto, si la hay. */
  pedidoPorReserva(medio: MedioPago, monto: number, ahora: Date): Promise<Pedido | null>;
  insertarPedido(p: Pedido): Promise<void>;
  obtenerPedido(id: string): Promise<Pedido | null>;

  // ---- Notificaciones ----
  /** ATÓMICA. INSERT … ON CONFLICT (id) DO NOTHING. true si la insertó. */
  insertarNotificacionSiNueva(n: NotificacionGuardada): Promise<boolean>;
  obtenerNotificacion(id: string): Promise<NotificacionGuardada | null>;
  /**
   * ATÓMICA. Pasa a 'procesando' si está en uno de [desde], o si quedó
   * 'procesando' desde antes de [abandonadaAntesDe] (el servidor se cayó a mitad).
   */
  reclamarNotificacion(id: string, desde: EstadoNotificacion[], abandonadaAntesDe: Date): Promise<boolean>;
  actualizarNotificacion(id: string, cambios: Partial<NotificacionGuardada>): Promise<void>;

  // ---- Conciliación ----
  /** Intenciones 'pendiente' de ese medio y monto cuya ventana contiene el instante. */
  pedidosCandidatos(medio: MedioPago, monto: number, instante: Date, toleranciaMs: number): Promise<Pedido[]>;
  /**
   * ATÓMICA. UPDATE pedido SET estado='pagado', notificacionId, pagadoEn, confirmadoPor
   * WHERE id=$1 AND estado IN ($desde). Y notificacionId es UNIQUE: una notificación paga una sola intención.
   */
  marcarPedidoPagado(pedidoId: string, notificacionId: string, desde: Pedido['estado'][], por: string, ahora: Date): Promise<boolean>;
  pedidoPagadoCon(notificacionId: string): Promise<Pedido | null>;

  // ---- Latidos y auditoría ----
  guardarLatido(l: Latido): Promise<void>;
  ultimoLatido(dispositivo: string): Promise<Latido | null>;
  secuenciasRecibidas(instalacion: string): Promise<number[]>;
  instalacionesDe(dispositivo: string): Promise<string[]>;
  dispositivos(): Promise<string[]>;
}
