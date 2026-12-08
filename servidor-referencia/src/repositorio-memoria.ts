import type { EstadoNotificacion, Latido, MedioPago, NotificacionGuardada, Pedido, Repositorio } from './tipos.ts';

/**
 * Implementación en memoria, para pruebas. Cada método comprueba y escribe sin
 * "await" en medio: en Node eso equivale a una operación atómica, igual que el
 * UPDATE … WHERE o el INSERT … ON CONFLICT de la base de datos.
 */
export class RepositorioMemoria implements Repositorio {
  notificaciones = new Map<string, NotificacionGuardada>();
  pedidos = new Map<string, Pedido>();
  reservas = new Map<string, { pedidoId: string; liberaEn: Date }>();
  latidos = new Map<string, Latido>();

  private clave(medio: MedioPago, monto: number) {
    return `${medio}|${monto}`;
  }

  async reservarMonto(medio: MedioPago, monto: number, pedidoId: string, liberaEn: Date, ahora: Date) {
    const k = this.clave(medio, monto);
    const actual = this.reservas.get(k);
    if (actual && actual.liberaEn > ahora) return false;
    this.reservas.set(k, { pedidoId, liberaEn });
    return true;
  }
  async montosReservados(medio: MedioPago, ahora: Date) {
    return [...this.reservas.entries()]
      .filter(([k, r]) => k.startsWith(`${medio}|`) && r.liberaEn > ahora)
      .map(([k]) => Number(k.split('|')[1]));
  }
  async pedidoPorReserva(medio: MedioPago, monto: number, ahora: Date) {
    const r = this.reservas.get(this.clave(medio, monto));
    return r && r.liberaEn > ahora ? (this.pedidos.get(r.pedidoId) ?? null) : null;
  }
  async insertarPedido(p: Pedido) {
    this.pedidos.set(p.id, structuredClone(p));
  }
  async obtenerPedido(id: string) {
    const p = this.pedidos.get(id);
    return p ? structuredClone(p) : null;
  }

  async insertarNotificacionSiNueva(n: NotificacionGuardada) {
    if (this.notificaciones.has(n.id)) return false;
    this.notificaciones.set(n.id, structuredClone(n));
    return true;
  }
  async obtenerNotificacion(id: string) {
    const n = this.notificaciones.get(id);
    return n ? structuredClone(n) : null;
  }
  async reclamarNotificacion(id: string, desde: EstadoNotificacion[], abandonadaAntesDe: Date) {
    const n = this.notificaciones.get(id);
    if (!n) return false;
    const abandonada = n.estado === 'procesando' && n.actualizadaEn < abandonadaAntesDe;
    if (!desde.includes(n.estado) && !abandonada) return false;
    n.estado = 'procesando';
    n.actualizadaEn = new Date();
    return true;
  }
  async actualizarNotificacion(id: string, cambios: Partial<NotificacionGuardada>) {
    const n = this.notificaciones.get(id);
    if (n) Object.assign(n, cambios);
  }

  async pedidosCandidatos(medio: MedioPago, monto: number, instante: Date, toleranciaMs: number) {
    const t = instante.getTime();
    return [...this.pedidos.values()]
      .filter(
        (p) =>
          p.estado === 'pendiente' &&
          p.medio === medio &&
          Math.abs(p.monto - monto) < 0.001 &&
          t >= p.creadoEn.getTime() - toleranciaMs &&
          t <= p.venceEn.getTime(),
      )
      .map((p) => structuredClone(p));
  }
  async marcarPedidoPagado(pedidoId: string, notificacionId: string, desde: Pedido['estado'][], por: string, ahora: Date) {
    const p = this.pedidos.get(pedidoId);
    if (!p || !desde.includes(p.estado)) return false;
    if ([...this.pedidos.values()].some((o) => o.notificacionId === notificacionId)) return false; // UNIQUE
    Object.assign(p, { estado: 'pagado', notificacionId, pagadoEn: ahora, confirmadoPor: por });
    return true;
  }
  async pedidoPagadoCon(notificacionId: string) {
    const p = [...this.pedidos.values()].find((o) => o.notificacionId === notificacionId);
    return p ? structuredClone(p) : null;
  }

  async guardarLatido(l: Latido) {
    this.latidos.set(l.dispositivo, l);
  }
  async ultimoLatido(dispositivo: string) {
    return this.latidos.get(dispositivo) ?? null;
  }
  async secuenciasRecibidas(instalacion: string) {
    return [...this.notificaciones.values()].filter((n) => n.instalacion === instalacion).map((n) => n.secuencia);
  }
  async instalacionesDe(dispositivo: string) {
    const deNotis = [...this.notificaciones.values()].filter((n) => n.dispositivo === dispositivo).map((n) => n.instalacion);
    const l = this.latidos.get(dispositivo);
    return [...new Set([...deNotis, ...(l ? [l.instalacion] : [])])];
  }
  async dispositivos() {
    return [...new Set([...[...this.notificaciones.values()].map((n) => n.dispositivo), ...this.latidos.keys()])];
  }
}
