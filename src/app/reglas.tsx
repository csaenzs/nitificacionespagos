import { router, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { Text, View } from 'react-native';

import { PAQUETES_SMS, clasificar, leerRemitente, reglaInicial, type Regla } from '../../modules/reenviador';
import { SelectBuscable, type Opcion } from '@/components/SelectBuscable';
import {
  Aviso,
  Boton,
  Campo,
  ChipClasificacion,
  Encabezado,
  EstadoVacio,
  Insignia,
  Pantalla,
  Tarjeta,
  estilos,
} from '@/components/ui';
import { formatearPesos, horaLocal } from '@/lib/formato';
import { useReenviador } from '@/lib/reenviador';
import { colores } from '@/lib/tema';

const aLineas = (frases: string[]) => frases.join('\n');
const deLineas = (texto: string) =>
  texto
    .split('\n')
    .map((f) => f.trim())
    .filter(Boolean);

const MEDIOS: Opcion[] = [
  { valor: 'nequi', etiqueta: 'Nequi', icono: 'account_balance_wallet' },
  { valor: 'daviplata', etiqueta: 'Daviplata', icono: 'account_balance_wallet' },
  { valor: 'bancolombia', etiqueta: 'Bancolombia', icono: 'account_balance' },
  { valor: 'davivienda', etiqueta: 'Davivienda', icono: 'account_balance' },
  { valor: 'bancodebogota', etiqueta: 'Banco de Bogotá', icono: 'account_balance' },
  { valor: 'sms', etiqueta: 'SMS (el medio lo pone cada remitente)', icono: 'sms' },
];

export default function Reglas() {
  const { paquete = '', texto = '' } = useLocalSearchParams<{ paquete?: string; texto?: string }>();
  const { modulo, config, historial, nombreDe, refrescar } = useReenviador();

  const [inicial] = useState(
    () => config.reglas.find((r) => r.paquete === paquete) ?? reglaInicial(paquete, nombreDe(paquete)),
  );
  const [nombre, setNombre] = useState(inicial.nombre);
  const [medio, setMedio] = useState(inicial.medio);
  const [ingreso, setIngreso] = useState(aLineas(inicial.ingreso));
  const [excluir, setExcluir] = useState(aLineas(inicial.excluir));
  const [remitentes, setRemitentes] = useState(aLineas(inicial.remitentes ?? []));
  const esSms = PAQUETES_SMS.includes(paquete) || (inicial.remitentes?.length ?? 0) > 0;
  const [prueba, setPrueba] = useState(texto);
  const [guardadoOk, setGuardadoOk] = useState(false);

  if (!paquete) {
    return (
      <Pantalla>
        <Encabezado titulo="Reglas" alVolver={() => router.back()} />
        <EstadoVacio icono="tune" titulo="No hay app seleccionada" />
      </Pantalla>
    );
  }

  const borrador: Regla = {
    paquete,
    nombre: nombre.trim() || paquete,
    medio: medio.trim(),
    ingreso: deLineas(ingreso),
    excluir: deLineas(excluir),
    remitentes: deLineas(remitentes),
  };
  const listaRemitentes = borrador.remitentes!.map(leerRemitente).filter((r) => r.clave);

  const resultado = prueba.trim() ? clasificar(prueba, borrador) : null;

  // Cómo quedarían las últimas notificaciones reales de esta app con el borrador.
  const previa = historial
    .filter((h) => h.paquete === paquete)
    .slice(0, 25)
    .map((h) => ({ h, nueva: clasificar(h.contenido || `${h.titulo}\n${h.texto}`, borrador, h.titulo) }));
  const cambian = previa.filter((p) => p.nueva.clasificacion !== p.h.clasificacion).length;

  const editar = (fn: (v: string) => void) => (v: string) => {
    fn(v);
    setGuardadoOk(false);
  };

  const guardar = () => {
    const actual = modulo.obtenerConfig();
    modulo.guardarConfig({ reglas: [...actual.reglas.filter((r) => r.paquete !== paquete), borrador] });
    refrescar();
    setGuardadoOk(true);
  };

  const restaurar = () => {
    const base = reglaInicial(paquete, nombre);
    setMedio(base.medio);
    setIngreso(aLineas(base.ingreso));
    setExcluir(aLineas(base.excluir));
    setRemitentes(aLineas(base.remitentes ?? []));
    setGuardadoOk(false);
  };

  return (
    <Pantalla>
      <Encabezado titulo={nombre || paquete} subtitulo={paquete} alVolver={() => router.back()} />

      <Aviso tono="neutro" icono="info">
        Todo lo que llega de esta app se reenvía igual; las reglas solo lo etiquetan. Solo un{' '}
        <Text style={{ color: colores.acento, fontWeight: '700' }}>pago recibido</Text> (frase de ingreso, ninguna de
        descarte y un solo monto) puede confirmar un pago solo. Lo dudoso va a revisión.
      </Aviso>

      <Tarjeta titulo="Probador" icono="science">
        <Campo
          etiqueta="Pega el texto de una notificación"
          valor={prueba}
          alCambiar={setPrueba}
          placeholder={esSms ? '85540\nBancolombia: recibiste una transferencia…' : '¡Recibiste $50.000 de JUAN PÉREZ!'}
          multilinea
          ayuda={esSms ? 'En SMS la primera línea es el remitente (el número que envía).' : undefined}
        />
        {resultado && (
          <View style={{ gap: 6 }}>
            <ChipClasificacion valor={resultado.clasificacion} />
            <Text style={estilos.detalle}>Por qué: {resultado.motivo}</Text>
            <Text style={estilos.detalle}>
              Monto: {formatearPesos(resultado.monto) ?? '—'}
              {resultado.montos.length > 1 ? ` (encontrados: ${resultado.montos.join(', ')})` : ''}
              {'   '}Pagador: {resultado.pagador ?? '—'}
              {'   '}Medio: {resultado.medio ?? (borrador.medio || '—')}
            </Text>
          </View>
        )}
      </Tarjeta>

      <Tarjeta titulo="Datos de la app" icono="badge">
        <Campo etiqueta="Nombre" valor={nombre} alCambiar={editar(setNombre)} />
        <SelectBuscable
          titulo="Medio de pago"
          etiqueta="Medio de pago (como lo llama tu servidor)"
          opciones={MEDIOS}
          valor={medio}
          alElegir={editar(setMedio)}
          buscarPlaceholder="Buscar o escribir uno nuevo"
          libre={{ texto: (q) => `Usar "${q}"`, valido: (q) => /^[a-z0-9_-]+$/i.test(q) }}
        />
      </Tarjeta>

      <Tarjeta titulo="Remitentes autorizados (SMS)" icono="verified_user">
        <Text style={estilos.parrafo}>
          Cualquiera puede mandarte un SMS que diga &quot;Recibiste $50.000&quot;; el número corto del banco es lo
          difícil de falsificar. Uno por línea, con su medio después de =. Un SMS de otro número queda como
          &quot;otro&quot; y nunca confirma un pago. Déjalo vacío en apps que no son de SMS.
        </Text>
        {esSms && listaRemitentes.length === 0 && (
          <View style={{ marginBottom: 10 }}>
            <Aviso tono="error">App de SMS sin remitentes: cualquier mensaje podría pasar como pago.</Aviso>
          </View>
        )}
        {listaRemitentes.length > 0 && (
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginBottom: 10 }}>
            {listaRemitentes.map((r) => (
              <Insignia key={r.clave} texto={`${r.clave}${r.medio ? ` · ${r.medio}` : ''}`} tono="ok" />
            ))}
          </View>
        )}
        <Campo
          etiqueta="Uno por línea"
          valor={remitentes}
          alCambiar={editar(setRemitentes)}
          placeholder="85540=bancolombia"
          multilinea
        />
      </Tarjeta>

      <Tarjeta titulo="Frases de pago recibido" icono="add_card">
        <Campo
          etiqueta="Una por línea"
          valor={ingreso}
          alCambiar={editar(setIngreso)}
          multilinea
          ayuda='Da igual mayúsculas, tildes y signos. Un * al final acepta cualquier terminación: "rechaz*".'
        />
      </Tarjeta>

      <Tarjeta titulo="Frases que descartan" icono="block">
        <Text style={estilos.parrafo}>
          Pagos que TÚ enviaste, solicitudes, promociones, reversos, códigos… Si una notificación tiene una de estas
          y una de pago recibido, queda en revisión.
        </Text>
        <Campo etiqueta="Una por línea" valor={excluir} alCambiar={editar(setExcluir)} multilinea />
      </Tarjeta>

      <Tarjeta titulo={`Vista previa (${previa.length})`} icono="preview">
        {previa.length === 0 ? (
          <EstadoVacio icono="notifications" titulo="Aún no hay notificaciones de esta app" />
        ) : (
          <Text style={[estilos.parrafo, { color: cambian > 0 ? colores.aviso : colores.tenue }]}>
            {cambian > 0 ? `${cambian} cambiarían de etiqueta con estas reglas (arriba, resaltadas).` : 'Ninguna cambia de etiqueta.'}
          </Text>
        )}
        {[...previa]
          .sort((a, b) => Number(b.nueva.clasificacion !== b.h.clasificacion) - Number(a.nueva.clasificacion !== a.h.clasificacion))
          .map(({ h, nueva }, i, l) => {
            const cambia = nueva.clasificacion !== h.clasificacion;
            return (
              <View
                key={h.id}
                style={[
                  estilos.fila,
                  { flexDirection: 'column', alignItems: 'stretch', gap: 4 },
                  cambia && { backgroundColor: colores.avisoSuave, borderRadius: 10, paddingHorizontal: 8 },
                  i === l.length - 1 && { borderBottomWidth: 0 },
                ]}
              >
                <View style={[estilos.filaEntre, { justifyContent: 'flex-start' }]}>
                  <ChipClasificacion valor={nueva.clasificacion} />
                  {cambia && <Text style={estilos.detalle}>antes: {h.clasificacion}</Text>}
                </View>
                <Text style={estilos.detalle} numberOfLines={3}>
                  {h.contenido || h.texto}
                </Text>
                <Text style={estilos.detalle}>
                  {horaLocal(h.capturadaEn)} · {nueva.motivo}
                </Text>
              </View>
            );
          })}
      </Tarjeta>

      <View style={estilos.botones}>
        <Boton
          texto={guardadoOk ? 'Guardado' : 'Guardar reglas'}
          icono={guardadoOk ? 'check_circle' : 'save'}
          alPulsar={guardar}
          desactivado={guardadoOk}
        />
        <Boton texto="Restaurar predeterminadas" icono="restart_alt" variante="secundario" alPulsar={restaurar} />
      </View>
      <Text style={estilos.detalle}>
        Las reglas aplican a lo que llegue desde ahora. Lo ya enviado conserva su etiqueta.
      </Text>
    </Pantalla>
  );
}
