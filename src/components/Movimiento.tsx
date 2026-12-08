import { router } from 'expo-router';
import { Pressable, Text, View } from 'react-native';

import type { Clasificacion, EntradaHistorial } from '../../modules/reenviador';
import { Boton, ChipClasificacion, Icono, Insignia, estilos, type NombreIcono, type Tono } from '@/components/ui';
import { formatearPesos, horaLocal } from '@/lib/formato';
import { colores } from '@/lib/tema';

const iconoClasificacion: Record<Clasificacion, NombreIcono> = {
  ingreso: 'payments',
  dudosa: 'help',
  egreso: 'north_east',
  otro: 'notifications',
};
const fondoClasificacion: Record<Clasificacion, string> = {
  ingreso: colores.acentoSuave,
  dudosa: colores.avisoSuave,
  egreso: colores.tarjetaAlta,
  otro: colores.tarjetaAlta,
};
const colorClasificacion: Record<Clasificacion, string> = {
  ingreso: colores.acento,
  dudosa: colores.aviso,
  egreso: colores.tenue,
  otro: colores.tenue,
};

const envio: Record<EntradaHistorial['estado'], { texto: string; tono: Tono }> = {
  enviado: { texto: 'Enviado', tono: 'ok' },
  pendiente: { texto: 'En cola', tono: 'aviso' },
  reintentando: { texto: 'Reintentando', tono: 'error' },
};

export function Movimiento(props: {
  h: EntradaHistorial;
  nombreApp: string;
  expandida?: boolean;
  alTocar?: () => void;
  ultima?: boolean;
}) {
  const { h } = props;
  const monto = formatearPesos(h.monto);
  return (
    <Pressable
      onPress={props.alTocar}
      style={({ pressed }) => [
        estilos.fila,
        { alignItems: 'flex-start' },
        props.ultima && { borderBottomWidth: 0 },
        pressed && { opacity: 0.7 },
      ]}
    >
      <View style={[estilos.circuloIcono, { backgroundColor: fondoClasificacion[h.clasificacion] }]}>
        <Icono nombre={iconoClasificacion[h.clasificacion]} color={colorClasificacion[h.clasificacion]} tamano={20} />
      </View>
      <View style={{ flex: 1, gap: 4 }}>
        <View style={estilos.filaEntre}>
          <Text style={[estilos.etiqueta, { flex: 1 }]} numberOfLines={1}>
            {props.nombreApp}
          </Text>
          {monto && (
            <Text style={[estilos.etiqueta, { color: h.clasificacion === 'ingreso' ? colores.acento : colores.texto }]}>
              {h.clasificacion === 'ingreso' ? '+' : ''}
              {monto}
            </Text>
          )}
        </View>
        <Text style={estilos.detalle} numberOfLines={props.expandida ? undefined : 2}>
          {props.expandida && h.contenido ? h.contenido : `${h.titulo ? `${h.titulo} — ` : ''}${h.texto}`}
        </Text>
        <View style={[estilos.filaEntre, { justifyContent: 'flex-start', flexWrap: 'wrap', gap: 6 }]}>
          <ChipClasificacion valor={h.clasificacion} />
          <Insignia texto={envio[h.estado].texto} tono={envio[h.estado].tono} />
          <Text style={estilos.detalle}>
            {horaLocal(h.capturadaEn)} · #{h.secuencia}
          </Text>
        </View>
        {props.expandida && (
          <View style={{ gap: 4, marginTop: 4 }}>
            {h.motivo ? <Text style={estilos.detalle}>Por qué: {h.motivo}</Text> : null}
            {h.origen === 'bandeja' ? <Text style={estilos.detalle}>Recuperada de la bandeja al reconectar.</Text> : null}
            {h.detalle ? <Text style={[estilos.detalle, { color: colores.error }]}>Envío: {h.detalle}</Text> : null}
            <Text style={estilos.detalle}>{h.paquete}</Text>
            <View style={estilos.botones}>
              <Boton
                texto="Probar reglas con este texto"
                icono="tune"
                variante="secundario"
                alPulsar={() =>
                  router.push({
                    pathname: '/reglas',
                    params: { paquete: h.paquete, texto: h.contenido || `${h.titulo}\n${h.texto}` },
                  })
                }
              />
            </View>
          </View>
        )}
      </View>
    </Pressable>
  );
}
