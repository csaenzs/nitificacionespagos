import { randomUUID } from 'node:crypto';

import { asignarMonto, coincidePagador, extraerMontos, type OpcionesMonto } from './montos.ts';
import {
  ESTADOS_EN_REVISION,
  type CuerpoEntrante,
  type EstadoNotificacion,
  type LatidoEntrante,
  type MedioPago,
  type NotificacionEntrante,
  type Pedido,
  type Repositorio,
} from './tipos.ts';

export type OpcionesConciliador = {
  /** Únicas apps cuyas notificaciones pueden confirmar pagos, y su medio. */
  paquetesPermitidos: Record<string, MedioPago>;
  /** Dispositivos autorizados (nombre configurado en la app). Vacío = cualquiera con firma válida. */
  dispositivosPermitidos?: string[];
  /** Cuánto tiempo tiene el usuario para pagar antes de que la intención venza. */
  vigenciaMs?: number;
  /**
   * Cuánto tiempo queda reservado el monto único, aunque la intención venza.
   * Debe ser mucho mayor que la vigencia: así un pago tardío nunca cae en la
   * intención de OTRO usuario que recibió el mismo monto.
   */
  reservaMs?: number;
  monto?: OpcionesMonto;
  /** Se acepta una notificación publicada hasta este tiempo ANTES de crear la intención (relojes). */
  toleranciaMs?: number;
  /** Pago tardío (tras vencer) de un monto aún reservado: ¿confirmarlo solo? Por defecto va a revisión. */
  confirmarTardios?: boolean;
  /** Una notificación 'procesando' más vieja que esto se considera abandonada. */
  procesandoMaxMs?: number;
  /** Sin latido durante este tiempo = teléfono caído. */
  latidoMaxMs?: number;
  ahora?: () => Date;
  azar?: () => number;
};

export type Resultado =
  | { http: 200; resultado: 'prueba' | 'latido' }
  | { http: 200; resultado: 'duplicada'; estado: EstadoNotificacion; pedido: Pedido | null }
  | { http: 200; resultado: EstadoNotificacion; pedido: Pedido | null; decision: string }
  | { http: 400 | 403; resultado: 'invalida'; motivo: string };

export type AuditoriaDispositivo = {
  dispositivo: string;
  ultimoLatido: Date | null;
  caido: boolean;
  escuchaConectada: boolean | null;
  colaPendiente: number | null;
  /** Secuencias que el teléfono capturó y nunca llegaron, por instalación. */
  huecos: { instalacion: string; faltan: number[] }[];
  alertas: string[];
};

/**
 * Garantías:
 * 1. Idempotente: el id de la notificación es la clave primaria y cada paso
 *    crítico es un UPDATE condicional. Repetir el mismo POST N veces da el
 *    mismo resultado y nunca paga dos intenciones.
 * 2. Sin falsos positivos: solo confirma sola si la app está en la lista
 *    blanca, el teléfono la etiquetó 'ingreso', el monto aparece en el texto y
 *    EXACTAMENTE una intención vigente encaja. Todo lo demás va a revisión.
 * 3. Identifica al usuario: cada intención tiene un monto único reservado, así
 *    que el monto lleva a la intención, y la intención al usuario.
 * 4. Nada se escapa en silencio: auditar() reporta huecos y teléfonos caídos.
 */
export class Conciliador {
  private readonly o: Required<Omit<OpcionesConciliador, 'dispositivosPermitidos'>> & { dispositivosPermitidos: string[] };

  constructor(
    private readonly repo: Repositorio,
    opciones: OpcionesConciliador,
  ) {
    this.o = {
      dispositivosPermitidos: [],
      vigenciaMs: 30 * 60_000,
      reservaMs: 24 * 60 * 60_000,
      monto: { modo: 'descuento', maximo: 999 },
      toleranciaMs: 2 * 60_000,
      confirmarTardios: false,
      procesandoMaxMs: 2 * 60_000,
      latidoMaxMs: 12 * 60_000,
      ahora: () => new Date(),
      azar: Math.random,
      ...opciones,
    };
  }

  // =====================================================================
  // 1) El usuario pulsa "Comprar": se crea su intención con un monto único.
  // =====================================================================

  async crearIntencion(datos: {
    usuarioId: string;
    referencia: string;
    medio: MedioPago;
    montoBase: number;
    pagadorEsperado?: string | null;
  }): Promise<Pedido> {
    const ahora = this.o.ahora();
    const ocupados = await this.repo.montosReservados(datos.medio, ahora);
    const id = randomUUID();
    // La reserva es atómica en la base de datos; si otro servidor ganó el
    // mismo monto en el mismo instante, se prueba con otro.
    for (let intento = 0; intento < 8; intento++) {
      const monto = asignarMonto(datos.montoBase, ocupados, this.o.monto, this.o.azar);
      const liberaEn = new Date(ahora.getTime() + this.o.reservaMs);
      if (await this.repo.reservarMonto(datos.medio, monto, id, liberaEn, ahora)) {
        const pedido: Pedido = {
          id,
          usuarioId: datos.usuarioId,
          referencia: datos.referencia,
          medio: datos.medio,
          montoBase: datos.montoBase,
          monto,
          creadoEn: ahora,
          venceEn: new Date(ahora.getTime() + this.o.vigenciaMs),
          estado: 'pendiente',
          pagadorEsperado: datos.pagadorEsperado ?? null,
          notificacionId: null,
        };
        await this.repo.insertarPedido(pedido);
        return pedido;
      }
      ocupados.push(monto);
    }
    throw new Error('No se pudo reservar un monto único; reintenta');
  }

  // =====================================================================
  // 2) Llega algo del teléfono (firma ya verificada).
  // =====================================================================

  async recibir(cuerpo: unknown): Promise<Resultado> {
    const error = validar(cuerpo);
    if (error) return { http: 400, resultado: 'invalida', motivo: error };
    const c = cuerpo as CuerpoEntrante;

    const permitidos = this.o.dispositivosPermitidos;
    if (permitidos.length > 0 && !permitidos.includes(c.dispositivo)) {
      return { http: 403, resultado: 'invalida', motivo: `dispositivo no autorizado: ${c.dispositivo}` };
    }

    if (c.tipo === 'prueba') return { http: 200, resultado: 'prueba' };
    if (c.tipo === 'latido') {
      await this.repo.guardarLatido({ ...(c as LatidoEntrante), recibidoEn: this.o.ahora() });
      return { http: 200, resultado: 'latido' };
    }
    return this.recibirNotificacion(c);
  }

  private async recibirNotificacion(n: NotificacionEntrante): Promise<Resultado> {
    const ahora = this.o.ahora();
    const medio = this.o.paquetesPermitidos[n.paquete] ?? null;

    // Guardar. Si ya existía es un reintento o un duplicado: no pasa nada.
    await this.repo.insertarNotificacionSiNueva({
      ...n,
      medioServidor: medio,
      estado: 'recibida',
      pedidoId: null,
      candidatos: [],
      decision: null,
      recibidaEn: ahora,
      actualizadaEn: ahora,
    });

    // Solo UN proceso la trabaja. Si otro ya decidió, se devuelve esa decisión.
    if (!(await this.repo.reclamarNotificacion(n.id, ['recibida'], new Date(ahora.getTime() - this.o.procesandoMaxMs)))) {
      const previa = await this.repo.obtenerNotificacion(n.id);
      const pedido = previa?.pedidoId ? await this.repo.obtenerPedido(previa.pedidoId) : null;
      return { http: 200, resultado: 'duplicada', estado: previa?.estado ?? 'procesando', pedido };
    }

    const cerrar = async (estado: EstadoNotificacion, decision: string, pedido: Pedido | null = null, candidatos: string[] = []) => {
      await this.repo.actualizarNotificacion(n.id, {
        estado,
        decision,
        pedidoId: pedido?.id ?? null,
        candidatos,
        actualizadaEn: this.o.ahora(),
      });
      return { http: 200 as const, resultado: estado, pedido, decision };
    };

    // Si un intento anterior alcanzó a pagar la intención y se cayó antes de cerrar, se respeta.
    const yaPagado = await this.repo.pedidoPagadoCon(n.id);
    if (yaPagado) return cerrar('conciliada', 'recuperada tras un corte', yaPagado);

    if (!medio) return cerrar('ignorada', `app no permitida en el servidor: ${n.paquete}`);
    if (!n.clasificacion) return cerrar('dudosa', 'el teléfono no envió clasificación (¿versión vieja de la app?)');
    if (n.clasificacion === 'egreso' || n.clasificacion === 'otro') return cerrar('ignorada', `teléfono: ${n.motivo ?? n.clasificacion}`);
    if (n.clasificacion === 'dudosa' || n.monto == null) return cerrar('dudosa', `teléfono: ${n.motivo ?? 'dudosa'}`);

    // Doble control: el monto debe aparecer tal cual en el texto, y ser el único.
    const contenido = [n.titulo, n.textoGrande || n.texto, n.lineas].filter(Boolean).join('\n');
    const montosTexto = extraerMontos(contenido);
    if (montosTexto.length !== 1 || Math.abs(montosTexto[0]! - n.monto) > 0.001) {
      return cerrar('dudosa', `monto del teléfono (${n.monto}) no coincide con el texto (${montosTexto.join(', ') || 'ninguno'})`);
    }

    // Buscar la intención con la hora en que el BANCO publicó la notificación,
    // no la de llegada: si el teléfono estuvo apagado, llega tarde pero vale.
    const instante = new Date(n.publicadaEn);
    let candidatos = await this.repo.pedidosCandidatos(medio, n.monto, instante, this.o.toleranciaMs);
    candidatos = candidatos.filter(
      (p) => !p.pagadorEsperado || (n.pagador != null && coincidePagador(p.pagadorEsperado, n.pagador)),
    );

    if (candidatos.length > 1) {
      return cerrar('ambigua', `${candidatos.length} intenciones encajan`, null, candidatos.map((p) => p.id));
    }
    if (candidatos.length === 1) {
      const pedido = candidatos[0]!;
      if (await this.repo.marcarPedidoPagado(pedido.id, n.id, ['pendiente'], 'automatico', this.o.ahora())) {
        return cerrar('conciliada', 'monto único dentro de la vigencia', await this.repo.obtenerPedido(pedido.id));
      }
      return cerrar('sin_pedido', `la intención ${pedido.id} dejó de estar pendiente mientras se procesaba`, null, [pedido.id]);
    }

    // Nada vigente. ¿Es un pago TARDÍO de un monto aún reservado? Entonces se
    // sabe de quién es; por defecto lo decide una persona.
    const reservado = await this.repo.pedidoPorReserva(medio, n.monto, ahora);
    if (
      reservado &&
      (reservado.estado === 'vencido' || reservado.estado === 'pendiente') &&
      instante.getTime() >= reservado.creadoEn.getTime() - this.o.toleranciaMs
    ) {
      if (this.o.confirmarTardios && (await this.repo.marcarPedidoPagado(reservado.id, n.id, ['pendiente', 'vencido'], 'automatico-tardio', this.o.ahora()))) {
        return cerrar('conciliada', 'pago tardío de un monto reservado', await this.repo.obtenerPedido(reservado.id));
      }
      return cerrar('sin_pedido', `pago tardío: probablemente de la intención ${reservado.id} (usuario ${reservado.usuarioId})`, null, [reservado.id]);
    }

    return cerrar('sin_pedido', `ninguna intención ${medio} de ${n.monto} a esa hora (¿pagó otro monto?)`);
  }

  // =====================================================================
  // 3) Revisión manual: un administrador asigna una notificación a una intención.
  // =====================================================================

  async asignarManual(notificacionId: string, pedidoId: string, adminId: string): Promise<{ ok: boolean; motivo: string; pedido?: Pedido }> {
    const ahora = this.o.ahora();
    const n = await this.repo.obtenerNotificacion(notificacionId);
    if (!n) return { ok: false, motivo: 'la notificación no existe' };
    const estadoPrevio = n.estado;
    if (!ESTADOS_EN_REVISION.includes(estadoPrevio)) return { ok: false, motivo: `la notificación está ${estadoPrevio}` };
    if (!(await this.repo.reclamarNotificacion(notificacionId, ESTADOS_EN_REVISION, new Date(0)))) {
      return { ok: false, motivo: 'otra persona la está asignando' };
    }
    if (!(await this.repo.marcarPedidoPagado(pedidoId, notificacionId, ['pendiente', 'vencido'], adminId, ahora))) {
      await this.repo.actualizarNotificacion(notificacionId, { estado: estadoPrevio, actualizadaEn: ahora });
      return { ok: false, motivo: 'la intención ya está pagada o cancelada' };
    }
    const pedido = (await this.repo.obtenerPedido(pedidoId))!;
    await this.repo.actualizarNotificacion(notificacionId, {
      estado: 'conciliada',
      pedidoId,
      decision: `asignada a mano por ${adminId}`,
      actualizadaEn: ahora,
    });
    return { ok: true, motivo: 'asignada', pedido };
  }

  // =====================================================================
  // 4) Auditoría (cron cada pocos minutos) y cobertura.
  // =====================================================================

  async auditar(): Promise<AuditoriaDispositivo[]> {
    const ahora = this.o.ahora().getTime();
    const salida: AuditoriaDispositivo[] = [];
    for (const dispositivo of await this.repo.dispositivos()) {
      const l = await this.repo.ultimoLatido(dispositivo);
      const caido = !l || ahora - l.recibidoEn.getTime() > this.o.latidoMaxMs;
      const huecos: AuditoriaDispositivo['huecos'] = [];
      for (const instalacion of await this.repo.instalacionesDe(dispositivo)) {
        const vistas = new Set(await this.repo.secuenciasRecibidas(instalacion));
        let tope = Math.max(0, ...vistas);
        // El latido dice hasta dónde capturó el teléfono; lo que sigue en su cola no es hueco todavía.
        if (l && l.instalacion === instalacion) tope = Math.max(tope, l.ultimaSecuencia - l.colaPendiente);
        const faltan: number[] = [];
        for (let s = 1; s <= tope; s++) if (!vistas.has(s)) faltan.push(s);
        if (faltan.length > 0) huecos.push({ instalacion, faltan });
      }
      const alertas: string[] = [];
      if (caido) {
        alertas.push(l ? `sin latido desde ${l.recibidoEn.toISOString()}: teléfono apagado, sin red o servicio muerto` : 'nunca ha enviado latido');
      }
      if (l && !l.escuchaConectada) alertas.push('Android desconectó el lector de notificaciones');
      if (l && !l.reenvioActivo) alertas.push('el reenvío está desactivado en la app');
      if (l && l.colaPendiente > 0) alertas.push(`${l.colaPendiente} notificaciones en cola sin entregar`);
      if (l && l.bateria < 15 && !l.cargando) alertas.push(`batería baja (${l.bateria}%)`);
      for (const h of huecos) alertas.push(`faltan ${h.faltan.length} notificaciones (instalación ${h.instalacion.slice(0, 8)})`);
      salida.push({
        dispositivo,
        ultimoLatido: l?.recibidoEn ?? null,
        caido,
        escuchaConectada: l?.escuchaConectada ?? null,
        colaPendiente: l?.colaPendiente ?? null,
        huecos,
        alertas,
      });
    }
    return salida;
  }

  /**
   * ¿Se puede concluir "no llegó notificación ⇒ no pagó"? Solo si el teléfono
   * estuvo vivo, escuchando y con la cola vacía después de que la intención
   * venció. Si no, la intención va a revisión en vez de cancelarse.
   */
  async coberturaCompleta(pedido: Pedido, dispositivo: string): Promise<boolean> {
    const l = await this.repo.ultimoLatido(dispositivo);
    if (!l || !l.escuchaConectada || l.colaPendiente > 0) return false;
    return (
      l.recibidoEn.getTime() >= pedido.venceEn.getTime() &&
      this.o.ahora().getTime() - l.recibidoEn.getTime() <= this.o.latidoMaxMs
    );
  }
}

function validar(c: unknown): string | null {
  if (typeof c !== 'object' || c === null) return 'cuerpo no es un objeto';
  const o = c as Record<string, unknown>;
  if (typeof o.id !== 'string' || o.id.length < 8 || o.id.length > 128) return 'id inválido';
  if (typeof o.dispositivo !== 'string' || !o.dispositivo) return 'dispositivo inválido';
  if (o.tipo === 'prueba') return null;
  if (typeof o.instalacion !== 'string' || !o.instalacion) return 'instalacion inválida';
  if (o.tipo === 'latido') {
    return typeof o.ultimaSecuencia === 'number' && typeof o.colaPendiente === 'number' ? null : 'latido incompleto';
  }
  if (o.tipo !== 'notificacion') return `tipo desconocido: ${String(o.tipo)}`;
  if (!Number.isInteger(o.secuencia) || (o.secuencia as number) < 1) return 'secuencia inválida';
  if (typeof o.paquete !== 'string' || typeof o.titulo !== 'string' || typeof o.texto !== 'string') return 'texto incompleto';
  if (typeof o.publicadaEn !== 'string' || Number.isNaN(Date.parse(o.publicadaEn))) return 'publicadaEn inválida';
  if (o.monto != null && typeof o.monto !== 'number') return 'monto inválido';
  return null;
}
