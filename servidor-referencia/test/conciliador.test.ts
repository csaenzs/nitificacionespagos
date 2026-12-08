import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';

import { Conciliador, type OpcionesConciliador } from '../src/conciliador.ts';
import { RepositorioMemoria } from '../src/repositorio-memoria.ts';
import { verificarFirma } from '../src/firma.ts';
import { asignarMonto, coincidePagador, extraerMontos } from '../src/montos.ts';
import type { NotificacionEntrante, Pedido } from '../src/tipos.ts';

const T0 = new Date('2026-12-08T15:00:00Z');
const min = (m: number) => new Date(T0.getTime() + m * 60_000);
const fmt = (n: number) => '$' + n.toLocaleString('es-CO');

/** Reloj controlable: la mayoría de pruebas crea la intención en T0 y recibe a los 10 min. */
function montar(extra: Partial<OpcionesConciliador> = {}) {
  const repo = new RepositorioMemoria();
  let ahora = T0;
  const c = new Conciliador(repo, {
    paquetesPermitidos: { 'com.nequi.MobileApp': 'nequi', 'com.davivienda.daviplataapp': 'daviplata' },
    ahora: () => ahora,
    ...extra,
  });
  return { repo, c, reloj: (d: Date) => (ahora = d) };
}

let sec = 0;
/** Notificación de PAGO RECIBIDO tal como la manda el teléfono ya clasificada. */
function pago(monto: number, extra: Partial<NotificacionEntrante> = {}): NotificacionEntrante {
  sec++;
  return {
    id: `notif-${String(sec).padStart(6, '0')}`,
    tipo: 'notificacion',
    dispositivo: 'caja-1',
    instalacion: 'inst-a',
    secuencia: sec,
    paquete: 'com.nequi.MobileApp',
    app: 'Nequi',
    titulo: 'Nequi',
    texto: `¡Recibiste ${fmt(monto)} de ANA RUIZ!`,
    clasificacion: 'ingreso',
    motivo: 'dice "recibiste"',
    monto,
    montos: [monto],
    pagador: 'ANA RUIZ',
    publicadaEn: min(5).toISOString(),
    capturadaEn: min(5).toISOString(),
    ...extra,
  };
}

async function intencion(c: Conciliador, usuarioId: string, montoBase = 50000, extra: { pagadorEsperado?: string } = {}) {
  return c.crearIntencion({ usuarioId, referencia: 'pase-mensual', medio: 'nequi', montoBase, ...extra });
}

// ---------------------------------------------------------------------------
// Suscripciones del mismo precio e identificación del usuario
// ---------------------------------------------------------------------------

test('SUSCRIPCIONES: 50 usuarios compran el mismo pase y cada pago va a su dueño', async () => {
  const { repo, c, reloj } = montar();
  const intenciones: Pedido[] = [];
  for (let i = 0; i < 50; i++) intenciones.push(await intencion(c, `usuario-${i}`));

  assert.equal(new Set(intenciones.map((p) => p.monto)).size, 50, 'todos los montos distintos');
  for (const p of intenciones) assert.ok(p.monto < 50000 && p.monto >= 49001, `descuento: ${p.monto}`);

  reloj(min(10));
  // Pagan en desorden.
  for (const p of [...intenciones].reverse()) {
    const r = await c.recibir(pago(p.monto));
    assert.equal(r.resultado, 'conciliada');
    assert.ok('pedido' in r && r.pedido?.usuarioId === p.usuarioId, 'el pago llega al usuario correcto');
  }
  assert.ok([...repo.pedidos.values()].every((p) => p.estado === 'pagado'));
});

test('un monto sigue reservado 24 h aunque la intención venza: nunca se repite ese día', async () => {
  const { c, reloj } = montar({ monto: { modo: 'descuento', maximo: 3 } });
  const a = await intencion(c, 'A');
  reloj(min(60)); // la de A ya venció (30 min)
  const b = await intencion(c, 'B');
  const d = await intencion(c, 'D');
  assert.equal(new Set([a.monto, b.monto, d.monto]).size, 3);
  await assert.rejects(intencion(c, 'E'), /No quedan montos libres/);
  reloj(min(24 * 60 + 1)); // pasó la reserva de A
  assert.ok(await intencion(c, 'E'));
});

test('pago TARDÍO: no cae en otro usuario; se sabe de quién es y va a revisión', async () => {
  const { repo, c, reloj } = montar();
  const a = await intencion(c, 'A');
  reloj(min(90));
  const r = await c.recibir(pago(a.monto, { publicadaEn: min(85).toISOString() }));
  assert.equal(r.resultado, 'sin_pedido');
  assert.ok('decision' in r && r.decision.includes('usuario A'));
  assert.deepEqual(repo.notificaciones.get(`notif-${String(sec).padStart(6, '0')}`)!.candidatos, [a.id]);
  assert.equal(repo.pedidos.get(a.id)!.estado, 'pendiente');
});

test('pago tardío con confirmarTardios=true se acredita solo al dueño', async () => {
  const { c, reloj } = montar({ confirmarTardios: true });
  const a = await intencion(c, 'A');
  reloj(min(90));
  const r = await c.recibir(pago(a.monto, { publicadaEn: min(85).toISOString() }));
  assert.equal(r.resultado, 'conciliada');
  assert.ok('pedido' in r && r.pedido?.usuarioId === 'A');
});

test('pagó el precio redondo ($50.000 en vez del monto único) → revisión, y el admin lo asigna', async () => {
  const { repo, c, reloj } = montar();
  const a = await intencion(c, 'A');
  reloj(min(10));
  const n = pago(50000);
  assert.equal((await c.recibir(n)).resultado, 'sin_pedido');

  const r = await c.asignarManual(n.id, a.id, 'admin-carlos');
  assert.ok(r.ok, r.motivo);
  assert.equal(r.pedido!.usuarioId, 'A');
  assert.equal(repo.pedidos.get(a.id)!.confirmadoPor, 'admin-carlos');
  // No se puede usar la misma notificación dos veces.
  const b = await intencion(c, 'B');
  assert.equal((await c.asignarManual(n.id, b.id, 'admin-carlos')).ok, false);
});

test('asignación manual a una intención ya pagada falla y deja la notificación como estaba', async () => {
  const { repo, c, reloj } = montar();
  const a = await intencion(c, 'A');
  reloj(min(10));
  await c.recibir(pago(a.monto));
  const extra = pago(50000);
  await c.recibir(extra);
  const r = await c.asignarManual(extra.id, a.id, 'admin');
  assert.equal(r.ok, false);
  assert.equal(repo.notificaciones.get(extra.id)!.estado, 'sin_pedido');
});

test('el nombre del pagador, si se pidió, también debe coincidir', async () => {
  const { c, reloj } = montar();
  const a = await intencion(c, 'A', 50000, { pagadorEsperado: 'Carlos Gómez' });
  reloj(min(10));
  const r = await c.recibir(pago(a.monto, { pagador: 'ANA RUIZ' }));
  assert.notEqual(r.resultado, 'conciliada');
});

// ---------------------------------------------------------------------------
// Idempotencia
// ---------------------------------------------------------------------------

test('IDEMPOTENCIA: el mismo POST repetido devuelve la misma decisión', async () => {
  const { repo, c, reloj } = montar();
  const a = await intencion(c, 'A');
  reloj(min(10));
  const n = pago(a.monto);
  const r1 = await c.recibir(n);
  const r2 = await c.recibir(structuredClone(n));
  assert.equal(r1.resultado, 'conciliada');
  assert.equal(r2.resultado, 'duplicada');
  assert.ok('pedido' in r2 && r2.pedido?.usuarioId === 'A');
  assert.equal(repo.notificaciones.size, 1);
});

test('IDEMPOTENCIA: tres POST simultáneos del mismo id pagan una sola vez', async () => {
  const { repo, c, reloj } = montar();
  const a = await intencion(c, 'A');
  reloj(min(10));
  const n = pago(a.monto);
  const rs = await Promise.all([c.recibir(n), c.recibir(structuredClone(n)), c.recibir(structuredClone(n))]);
  assert.equal(rs.filter((r) => r.resultado === 'conciliada').length, 1);
  assert.equal([...repo.pedidos.values()].filter((p) => p.estado === 'pagado').length, 1);
});

test('IDEMPOTENCIA: si el servidor se cayó a mitad, el reintento termina el trabajo', async () => {
  const { repo, c, reloj } = montar();
  const a = await intencion(c, 'A');
  reloj(min(20));
  const n = pago(a.monto);
  await repo.insertarNotificacionSiNueva({
    ...n, medioServidor: 'nequi', estado: 'procesando', pedidoId: null, candidatos: [], decision: null,
    recibidaEn: min(15), actualizadaEn: min(15),
  });
  assert.equal((await c.recibir(n)).resultado, 'conciliada');
});

// ---------------------------------------------------------------------------
// Falsos positivos
// ---------------------------------------------------------------------------

test('NO confirma lo que el teléfono etiquetó como egreso, otro o dudosa', async () => {
  const { repo, c, reloj } = montar();
  const a = await intencion(c, 'A');
  reloj(min(10));
  for (const clasificacion of ['egreso', 'otro', 'dudosa'] as const) {
    const r = await c.recibir(pago(a.monto, { clasificacion }));
    assert.notEqual(r.resultado, 'conciliada', clasificacion);
  }
  assert.equal(repo.pedidos.get(a.id)!.estado, 'pendiente');
});

test('NO confirma si el monto declarado no está en el texto (regla mal configurada o manipulada)', async () => {
  const { c, reloj } = montar();
  const a = await intencion(c, 'A');
  reloj(min(10));
  const r = await c.recibir(pago(a.monto, { texto: 'Recibiste $1.000 de ANA' }));
  assert.equal(r.resultado, 'dudosa');
});

test('NO confirma desde una app fuera de la lista blanca del servidor', async () => {
  const { c, reloj } = montar();
  const a = await intencion(c, 'A');
  reloj(min(10));
  assert.equal((await c.recibir(pago(a.monto, { paquete: 'com.whatsapp' }))).resultado, 'ignorada');
});

test('NO confirma con otro medio (Daviplata para una intención Nequi)', async () => {
  const { c, reloj } = montar();
  const a = await intencion(c, 'A');
  reloj(min(10));
  assert.equal((await c.recibir(pago(a.monto, { paquete: 'com.davivienda.daviplataapp' }))).resultado, 'sin_pedido');
});

test('NO confirma un pago publicado antes de crear la intención', async () => {
  const { c, reloj } = montar();
  const a = await intencion(c, 'A');
  reloj(min(10));
  assert.equal((await c.recibir(pago(a.monto, { publicadaEn: min(-60).toISOString() }))).resultado, 'sin_pedido');
});

test('versión vieja de la app sin clasificación → dudosa', async () => {
  const { c } = montar();
  assert.equal((await c.recibir(pago(1000, { clasificacion: undefined }))).resultado, 'dudosa');
});

test('rechaza cuerpos mal formados y dispositivos no autorizados', async () => {
  const { c } = montar({ dispositivosPermitidos: ['caja-1'] });
  assert.equal((await c.recibir({ tipo: 'notificacion' })).http, 400);
  assert.equal((await c.recibir(pago(1000, { dispositivo: 'intruso' }))).http, 403);
});

// ---------------------------------------------------------------------------
// Teléfono apagado y huecos
// ---------------------------------------------------------------------------

test('teléfono apagado: la notificación llega 2 h tarde pero vale por la hora del banco', async () => {
  const { c, reloj } = montar();
  const a = await intencion(c, 'A');
  reloj(min(120));
  const r = await c.recibir(pago(a.monto, { publicadaEn: min(8).toISOString(), origen: 'bandeja' }));
  assert.equal(r.resultado, 'conciliada');
});

test('AUDITORÍA: detecta notificaciones que nunca llegaron (huecos de secuencia)', async () => {
  const { c } = montar();
  await c.recibir(pago(1000, { id: 'auditoria-0001', secuencia: 1, instalacion: 'X', clasificacion: 'otro' }));
  await c.recibir(pago(1000, { id: 'auditoria-0003', secuencia: 3, instalacion: 'X', clasificacion: 'otro' }));
  await c.recibir({
    id: 'latido-0001', tipo: 'latido', dispositivo: 'caja-1', instalacion: 'X', ultimaSecuencia: 5, colaPendiente: 0,
    escuchaConectada: true, reenvioActivo: true, paquetes: [], bateria: 80, cargando: true, version: '1.2.0', enviadoEn: '',
  });
  const [a] = await c.auditar();
  assert.deepEqual(a!.huecos, [{ instalacion: 'X', faltan: [2, 4, 5] }]);
  assert.equal(a!.caido, false);
});

test('AUDITORÍA: sin latido = caído, y no hay cobertura para dar por no pagada una intención', async () => {
  const { c, reloj } = montar();
  const a = await intencion(c, 'A');
  await c.recibir({
    id: 'latido-0002', tipo: 'latido', dispositivo: 'caja-1', instalacion: 'X', ultimaSecuencia: 0, colaPendiente: 0,
    escuchaConectada: true, reenvioActivo: true, paquetes: [], bateria: 80, cargando: true, version: '1.2.0', enviadoEn: '',
  });
  reloj(min(45));
  const [au] = await c.auditar();
  assert.equal(au!.caido, true);
  assert.equal(await c.coberturaCompleta(a, 'caja-1'), false);
});

// ---------------------------------------------------------------------------
// Utilidades
// ---------------------------------------------------------------------------

test('asignarMonto: descuento o recargo, nunca repite ni baja de 1', () => {
  assert.equal(asignarMonto(50000, [49999, 49998], { modo: 'descuento', maximo: 3 }), 49997);
  assert.equal(asignarMonto(50000, [], { modo: 'recargo', maximo: 1 }), 50001);
  assert.throws(() => asignarMonto(2, [1], { modo: 'descuento', maximo: 5 }));
});

test('extraerMontos y coincidePagador', () => {
  assert.deepEqual(extraerMontos('Recibiste $49.963 de ANA'), [49963]);
  assert.deepEqual(extraerMontos('Recibiste $ 1.250.000,50'), [1250000.5]);
  assert.ok(coincidePagador('Juan Pérez Gómez', 'JUAN PEREZ'));
  assert.ok(!coincidePagador('Juan Pérez', 'JUAN RODRIGUEZ'));
});

test('firma: válida, alterada, vieja y sin secreto', () => {
  const secreto = 'una-clave-bien-larga-123';
  const cuerpo = '{"id":"x"}';
  const marca = String(Math.floor(T0.getTime() / 1000));
  const firma = 'sha256=' + createHmac('sha256', secreto).update(`${marca}.${cuerpo}`).digest('hex');
  assert.ok(verificarFirma(cuerpo, marca, firma, secreto, T0.getTime()).ok);
  assert.ok(!verificarFirma(cuerpo.replace('x', 'y'), marca, firma, secreto, T0.getTime()).ok);
  assert.ok(!verificarFirma(cuerpo, marca, firma, secreto, min(10).getTime()).ok);
  assert.ok(!verificarFirma(cuerpo, marca, firma, 'corto', T0.getTime()).ok);
});
