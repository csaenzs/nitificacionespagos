import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { clasificar, contieneFrase, normalizarMonto, palabras, REGLAS_PREDETERMINADAS } from '../modules/reenviador/clasificador.ts';

type Caso = { texto: string; esperado: string; monto?: number; pagador?: string };
const casos: Caso[] = JSON.parse(readFileSync('test/casos-clasificador.json', 'utf8'));
const nequi = REGLAS_PREDETERMINADAS[0]!;

for (const c of casos) {
  test(`clasifica: ${c.texto.replace(/\n/g, ' | ')}`, () => {
    const r = clasificar(c.texto, nequi);
    assert.equal(r.clasificacion, c.esperado, r.motivo);
    if (c.monto !== undefined) assert.equal(r.monto, c.monto);
    if (c.pagador !== undefined) assert.equal(r.pagador, c.pagador);
  });
}

test('frases: sin tildes, palabras completas y comodín', () => {
  const t = palabras('¡JUAN te envió $5.000!');
  assert.ok(contieneFrase(t, 'te envio'));
  assert.ok(contieneFrase(t, 'Te Envió'));
  assert.ok(!contieneFrase(t, 'te env'));
  assert.ok(contieneFrase(t, 'te env*'));
  assert.ok(!contieneFrase(palabras('enviaste'), 'envia'));
  assert.ok(!contieneFrase(t, '*'));
});

test('sin regla nunca da ingreso', () => {
  assert.equal(clasificar('Recibiste $50.000', null).clasificacion, 'dudosa');
});

test('montos colombianos', () => {
  assert.equal(normalizarMonto('50.000'), 50000);
  assert.equal(normalizarMonto('50.000,50'), 50000.5);
  assert.equal(normalizarMonto('25,000.00'), 25000);
  assert.equal(normalizarMonto('1.250.000'), 1250000);
});

test('SMS: solo cuentan los remitentes autorizados', () => {
  const sms = REGLAS_PREDETERMINADAS.find((r) => r.paquete === 'com.google.android.apps.messaging')!;
  const texto = 'Bancolombia: ANA, recibiste una transferencia de ANA MARIA RUIZ LOPEZ por $2,000.00 en tu cuenta *5678';

  const real = clasificar(`85540\n${texto}`, sms);
  assert.equal(real.clasificacion, 'ingreso', real.motivo);
  assert.equal(real.monto, 2000);
  assert.equal(real.medio, 'bancolombia');

  const conTitulo = clasificar(texto, sms, '85540');
  assert.equal(conTitulo.clasificacion, 'ingreso');

  // El mismo texto desde un celular cualquiera o un contacto llamado "Bancolombia".
  for (const falso of ['3001234567', '+57 300 123 4567', 'Bancolombia', '855400', '']) {
    const r = clasificar(texto, sms, falso);
    assert.equal(r.clasificacion, 'otro', `remitente ${falso}`);
    assert.equal(r.monto, null);
    assert.equal(r.descartar, true, 'un SMS personal no debe salir del teléfono');
  }
  assert.notEqual(real.descartar, true);
});

test('SMS de banco autorizado que no es pago se envía (no se descarta)', () => {
  const sms = REGLAS_PREDETERMINADAS.find((r) => r.paquete === 'com.google.android.apps.messaging')!;
  const r = clasificar('Bancolombia: tu clave dinamica es 123456', sms, '85540');
  assert.notEqual(r.descartar, true);
});

test('apps sin lista de remitentes nunca descartan', () => {
  assert.notEqual(clasificar('Hola, ¿cómo vas?', nequi, 'mamá').descartar, true);
});

test('SMS: número autorizado sin medio usa el de la regla', () => {
  const r = clasificar('Te enviaron $3.000', { ingreso: ['te enviaron'], excluir: [], remitentes: ['891333', ' 85540 = bancolombia '] }, '891333');
  assert.equal(r.clasificacion, 'ingreso');
  assert.equal(r.medio, null);
  assert.equal(clasificar('x $1', { ingreso: [], excluir: [], remitentes: [' 85540 = bancolombia '] }, '85540').medio, 'bancolombia');
});

test('apps sin lista de remitentes no se filtran', () => {
  assert.equal(clasificar('Te enviaron $3.000', nequi, 'cualquiera').clasificacion, 'ingreso');
});

test('SMS real de Davivienda desde el 87188', () => {
  const sms = REGLAS_PREDETERMINADAS.find((r) => r.paquete === 'com.google.android.apps.messaging')!;
  const texto = 'DAVIVIENDA   Abono   Transferencia a su llave $4,000,Cta de Ahorros *1234,Hora 09:20,Lugar Llaves Bre-B.';
  const r = clasificar(texto, sms, '87188');
  assert.equal(r.clasificacion, 'ingreso', r.motivo);
  assert.equal(r.monto, 4000);
  assert.equal(r.medio, 'davivienda');
  assert.equal(clasificar(texto, sms, '87189').clasificacion, 'otro');
});
