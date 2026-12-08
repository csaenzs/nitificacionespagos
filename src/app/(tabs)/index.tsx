import { router } from 'expo-router';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { Movimiento } from '@/components/Movimiento';
import { Boton, Encabezado, EstadoVacio, Fila, Icono, Pantalla, Tarjeta, estilos } from '@/components/ui';
import { useBloqueo } from '@/lib/bloqueo';
import { formatearPesos, haceCuanto } from '@/lib/formato';
import { useReenviador } from '@/lib/reenviador';
import { colores, radio } from '@/lib/tema';

export default function Inicio() {
  const { modulo, config, estado, historial, ahora, listo, pendientes, nombreDe } = useReenviador();
  const { bloquear } = useBloqueo();

  const hoy = new Date(ahora).toDateString();
  const deHoy = historial.filter((h) => new Date(h.capturadaEn).toDateString() === hoy);
  const ingresos = deHoy.filter((h) => h.clasificacion === 'ingreso');
  const total = ingresos.reduce((s, h) => s + (h.monto ?? 0), 0);
  const revision = deHoy.filter((h) => h.clasificacion === 'dudosa').length;
  const latidoViejo = estado.ultimoLatido === 0 || ahora - estado.ultimoLatido > 11 * 60_000;

  return (
    <Pantalla>
      <Encabezado
        titulo="Reenvía Pagos"
        subtitulo={config.dispositivo ? `Este teléfono: ${config.dispositivo}` : undefined}
        derecha={
          <Pressable onPress={bloquear} hitSlop={10} style={estilos.botonIcono} accessibilityLabel="Bloquear ahora">
            <Icono nombre="lock" color={colores.tenue} />
          </Pressable>
        }
      />

      {/* Estado general */}
      <View style={[s.hero, { borderColor: listo ? colores.acento : colores.aviso }]}>
        <View style={[s.heroIcono, { backgroundColor: listo ? colores.acentoSuave : colores.avisoSuave }]}>
          <Icono nombre={listo ? 'check_circle' : 'warning'} color={listo ? colores.acento : colores.aviso} tamano={30} />
        </View>
        <View style={{ flex: 1 }}>
          <Text style={s.heroTitulo}>{listo ? 'Reenviando pagos' : 'Falta configurar'}</Text>
          <Text style={estilos.detalle}>
            {listo
              ? `Escuchando ${config.paquetes.length} app${config.paquetes.length === 1 ? '' : 's'}`
              : `${pendientes.length} paso${pendientes.length === 1 ? '' : 's'} pendiente${pendientes.length === 1 ? '' : 's'}`}
          </Text>
        </View>
      </View>

      {!listo && (
        <Tarjeta titulo="Para empezar" icono="checklist">
          {pendientes.map((p, i) => (
            <Fila
              key={p.texto}
              icono="radio_button_unchecked"
              tono="aviso"
              texto={p.texto}
              ultima={i === pendientes.length - 1}
              alTocar={() => router.navigate(p.destino === 'apps' ? '/apps' : '/ajustes')}
            />
          ))}
        </Tarjeta>
      )}

      {/* Resumen del día */}
      <View style={s.resumen}>
        <Dato titulo="Pagos hoy" valor={String(ingresos.length)} detalle={formatearPesos(total) ?? '$0'} color={colores.acento} />
        <Dato titulo="En revisión" valor={String(revision)} detalle="hoy" color={revision ? colores.aviso : colores.texto} />
        <Dato
          titulo="En cola"
          valor={String(estado.colaPendiente)}
          detalle="por enviar"
          color={estado.colaPendiente ? colores.aviso : colores.texto}
        />
      </View>

      {/* Salud */}
      <Tarjeta titulo="Salud del servicio" icono="monitor_heart">
        <Fila
          icono="hearing"
          tono={estado.escuchaConectada ? 'ok' : 'error'}
          texto={estado.escuchaConectada ? 'Escuchando notificaciones' : 'Servicio desconectado'}
          detalle={estado.escuchaConectada ? 'El servicio nativo está activo' : 'Se reconecta solo en segundos; si no, pulsa Reconectar'}
          derecha={
            estado.escuchaConectada ? undefined : (
              <Boton texto="Reconectar" variante="secundario" alPulsar={() => modulo.reconectar()} />
            )
          }
        />
        <Fila
          icono="favorite"
          tono={estado.ultimoLatidoOk && !latidoViejo ? 'ok' : 'aviso'}
          texto="Latido al servidor"
          detalle={
            estado.ultimoLatido === 0
              ? 'Aún no se ha enviado (cada 5 min)'
              : `${haceCuanto(estado.ultimoLatido)} · ${estado.ultimoLatidoOk ? 'OK' : 'falló'}${
                  estado.ultimoLatidoDetalle ? ` (${estado.ultimoLatidoDetalle})` : ''
                }`
          }
        />
        <Fila
          icono="cloud_upload"
          tono={estado.colaPendiente === 0 ? 'ok' : 'aviso'}
          texto={estado.colaPendiente === 0 ? 'Todo enviado' : `${estado.colaPendiente} en cola`}
          detalle={`Última secuencia: #${estado.ultimaSecuencia}`}
          ultima={!estado.smsDescartados}
          derecha={
            estado.colaPendiente > 0 ? (
              <Boton texto="Reintentar" variante="secundario" alPulsar={() => modulo.reintentarPendientes()} />
            ) : undefined
          }
        />
        {estado.smsDescartados ? (
          <Fila
            icono="shield_lock"
            tono="ok"
            texto={`${estado.smsDescartados} SMS personales filtrados`}
            detalle={`No salieron del teléfono. Últimos remitentes: ${(estado.remitentesDescartados ?? []).slice(0, 5).join(', ') || '—'}. Si alguno es de un banco, agrégalo en Apps → Mensajes → Reglas.`}
            ultima
          />
        ) : null}
      </Tarjeta>

      {/* Últimos movimientos */}
      <Tarjeta
        titulo="Últimos movimientos"
        icono="receipt_long"
        derecha={
          historial.length > 0 ? (
            <Pressable onPress={() => router.navigate('/historial')} hitSlop={8}>
              <Text style={estilos.enlace}>Ver todo</Text>
            </Pressable>
          ) : undefined
        }
      >
        {historial.length === 0 ? (
          <EstadoVacio
            icono="notifications"
            titulo="Aún no hay movimientos"
            detalle="Cuando llegue una notificación de una app activada, aparecerá aquí."
          />
        ) : (
          historial
            .slice(0, 4)
            .map((h, i, l) => (
              <Movimiento
                key={h.id}
                h={h}
                nombreApp={nombreDe(h.paquete)}
                ultima={i === l.length - 1}
                alTocar={() => router.navigate('/historial')}
              />
            ))
        )}
      </Tarjeta>
    </Pantalla>
  );
}

function Dato(props: { titulo: string; valor: string; detalle: string; color: string }) {
  return (
    <View style={s.dato}>
      <Text style={estilos.detalle}>{props.titulo}</Text>
      <Text style={[s.datoValor, { color: props.color }]}>{props.valor}</Text>
      <Text style={estilos.detalle} numberOfLines={1}>
        {props.detalle}
      </Text>
    </View>
  );
}

const s = StyleSheet.create({
  hero: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
    padding: 16,
    borderRadius: radio.grande,
    borderWidth: 1,
    backgroundColor: colores.tarjeta,
  },
  heroIcono: { width: 56, height: 56, borderRadius: 28, alignItems: 'center', justifyContent: 'center' },
  heroTitulo: { color: colores.texto, fontSize: 20, fontWeight: '800' },
  resumen: { flexDirection: 'row', gap: 10 },
  dato: {
    flex: 1,
    backgroundColor: colores.tarjeta,
    borderColor: colores.borde,
    borderWidth: 1,
    borderRadius: radio.grande,
    padding: 12,
  },
  datoValor: { fontSize: 26, fontWeight: '800', marginTop: 2 },
});
