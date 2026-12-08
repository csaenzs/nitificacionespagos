import * as Haptics from 'expo-haptics';
import { SymbolView, type AndroidSymbol } from 'expo-symbols';
import type { ReactNode } from 'react';
import {
  ActivityIndicator,
  Pressable,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  TextInput,
  View,
  type ColorValue,
  type StyleProp,
  type ViewStyle,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import type { Clasificacion } from '../../modules/reenviador';
import { colores, radio } from '@/lib/tema';

export type NombreIcono = AndroidSymbol;

export const vibrar = () => void Haptics.selectionAsync().catch(() => undefined);

export function Icono({ nombre, color = colores.texto, tamano = 22 }: { nombre: NombreIcono; color?: ColorValue; tamano?: number }) {
  return <SymbolView name={{ android: nombre, web: nombre }} tintColor={color} size={tamano} />;
}

/** Pantalla con margen seguro arriba (el menú inferior ya cubre abajo). */
export function Pantalla({ children, sinScroll }: { children: ReactNode; sinScroll?: boolean }) {
  return (
    <SafeAreaView style={estilos.pantalla} edges={['top', 'left', 'right']}>
      {sinScroll ? (
        <View style={[estilos.contenido, { flex: 1 }]}>{children}</View>
      ) : (
        <ScrollView contentContainerStyle={estilos.contenido} keyboardShouldPersistTaps="handled">
          {children}
        </ScrollView>
      )}
    </SafeAreaView>
  );
}

export function Encabezado(props: { titulo: string; subtitulo?: string; derecha?: ReactNode; alVolver?: () => void }) {
  return (
    <View style={estilos.encabezado}>
      {props.alVolver && (
        <Pressable onPress={props.alVolver} hitSlop={12} style={estilos.botonIcono} accessibilityLabel="Volver">
          <Icono nombre="arrow_back" />
        </Pressable>
      )}
      <View style={{ flex: 1 }}>
        <Text style={estilos.titulo} numberOfLines={1}>
          {props.titulo}
        </Text>
        {props.subtitulo ? <Text style={estilos.subtituloPantalla}>{props.subtitulo}</Text> : null}
      </View>
      {props.derecha}
    </View>
  );
}

export function Tarjeta(props: {
  titulo?: string;
  icono?: NombreIcono;
  derecha?: ReactNode;
  children: ReactNode;
  estilo?: StyleProp<ViewStyle>;
}) {
  return (
    <View style={[estilos.tarjeta, props.estilo]}>
      {(props.titulo || props.derecha) && (
        <View style={estilos.cabezaTarjeta}>
          {props.icono && <Icono nombre={props.icono} color={colores.acento} tamano={20} />}
          <Text style={[estilos.subtitulo, { flex: 1 }]}>{props.titulo}</Text>
          {props.derecha}
        </View>
      )}
      {props.children}
    </View>
  );
}

export type Tono = 'ok' | 'aviso' | 'error' | 'neutro';
const colorTono: Record<Tono, string> = { ok: colores.acento, aviso: colores.aviso, error: colores.error, neutro: colores.tenue };
const fondoTono: Record<Tono, string> = {
  ok: colores.acentoSuave,
  aviso: colores.avisoSuave,
  error: colores.errorSuave,
  neutro: colores.tarjetaAlta,
};

/** Fila de lista: ícono en círculo, texto, detalle y algo a la derecha (botón, interruptor, flecha). */
export function Fila(props: {
  icono?: NombreIcono;
  tono?: Tono;
  texto: string;
  detalle?: string;
  derecha?: ReactNode;
  alTocar?: () => void;
  ultima?: boolean;
}) {
  const tono = props.tono ?? 'neutro';
  const contenido = (
    <>
      {props.icono && (
        <View style={[estilos.circuloIcono, { backgroundColor: fondoTono[tono] }]}>
          <Icono nombre={props.icono} color={colorTono[tono]} tamano={20} />
        </View>
      )}
      <View style={{ flex: 1 }}>
        <Text style={estilos.etiqueta}>{props.texto}</Text>
        {props.detalle ? <Text style={estilos.detalle}>{props.detalle}</Text> : null}
      </View>
      {props.derecha}
      {props.alTocar && !props.derecha && <Icono nombre="chevron_right" color={colores.tenue} />}
    </>
  );
  const estilo = [estilos.fila, props.ultima && { borderBottomWidth: 0 }];
  return props.alTocar ? (
    <Pressable onPress={props.alTocar} style={({ pressed }) => [estilo, pressed && { opacity: 0.6 }]}>
      {contenido}
    </Pressable>
  ) : (
    <View style={estilo}>{contenido}</View>
  );
}

export function Interruptor({ valor, alCambiar }: { valor: boolean; alCambiar: (v: boolean) => void }) {
  return (
    <Switch
      value={valor}
      onValueChange={(v) => {
        vibrar();
        alCambiar(v);
      }}
      trackColor={{ true: colores.acento, false: colores.borde }}
      thumbColor={valor ? colores.texto : colores.tenue}
    />
  );
}

export function Campo(props: {
  etiqueta: string;
  valor: string;
  alCambiar: (v: string) => void;
  placeholder?: string;
  oculto?: boolean;
  teclado?: 'url';
  multilinea?: boolean;
  ayuda?: string;
  error?: string | null;
  derecha?: ReactNode;
}) {
  return (
    <View style={{ marginBottom: 12 }}>
      <Text style={estilos.etiquetaCampo}>{props.etiqueta}</Text>
      <View style={[estilos.caja, props.error ? { borderColor: colores.error } : null]}>
        <TextInput
          style={[estilos.input, props.multilinea && { minHeight: 96, textAlignVertical: 'top' }]}
          value={props.valor}
          onChangeText={props.alCambiar}
          placeholder={props.placeholder}
          placeholderTextColor={colores.tenue}
          secureTextEntry={props.oculto}
          autoCapitalize="none"
          autoCorrect={false}
          multiline={props.multilinea}
          keyboardType={props.teclado === 'url' ? 'url' : 'default'}
        />
        {props.derecha}
      </View>
      {props.error ? (
        <Text style={[estilos.ayuda, { color: colores.error }]}>{props.error}</Text>
      ) : props.ayuda ? (
        <Text style={estilos.ayuda}>{props.ayuda}</Text>
      ) : null}
    </View>
  );
}

export function Buscador(props: { valor: string; alCambiar: (v: string) => void; placeholder?: string; autoFoco?: boolean }) {
  return (
    <View style={[estilos.caja, estilos.buscador]}>
      <Icono nombre="search" color={colores.tenue} tamano={20} />
      <TextInput
        style={[estilos.input, { paddingHorizontal: 8 }]}
        value={props.valor}
        onChangeText={props.alCambiar}
        placeholder={props.placeholder ?? 'Buscar'}
        placeholderTextColor={colores.tenue}
        autoCapitalize="none"
        autoCorrect={false}
        autoFocus={props.autoFoco}
        returnKeyType="search"
      />
      {props.valor !== '' && (
        <Pressable onPress={() => props.alCambiar('')} hitSlop={10} accessibilityLabel="Borrar búsqueda">
          <Icono nombre="close" color={colores.tenue} tamano={20} />
        </Pressable>
      )}
    </View>
  );
}

type Variante = 'primario' | 'secundario' | 'texto' | 'peligro';

export function Boton(props: {
  texto: string;
  alPulsar: () => void;
  variante?: Variante;
  /** Igual a variante="secundario". */
  secundario?: boolean;
  icono?: NombreIcono;
  desactivado?: boolean;
  cargando?: boolean;
  ancho?: boolean;
}) {
  const v: Variante = props.variante ?? (props.secundario ? 'secundario' : 'primario');
  const colorTexto = v === 'primario' ? colores.fondo : v === 'peligro' ? colores.error : colores.acento;
  return (
    <Pressable
      onPress={() => {
        vibrar();
        props.alPulsar();
      }}
      disabled={props.desactivado || props.cargando}
      style={({ pressed }) => [
        estilos.boton,
        v === 'secundario' && estilos.botonSecundario,
        v === 'texto' && estilos.botonTexto,
        v === 'peligro' && estilos.botonPeligro,
        props.ancho && { alignSelf: 'stretch' },
        (pressed || props.desactivado) && { opacity: 0.5 },
      ]}
    >
      {props.cargando ? (
        <ActivityIndicator color={colorTexto} size="small" />
      ) : (
        props.icono && <Icono nombre={props.icono} color={colorTexto} tamano={18} />
      )}
      <Text style={[estilos.textoBoton, { color: colorTexto }]}>{props.texto}</Text>
    </Pressable>
  );
}

/** Chip de filtro: se marca al elegirlo. */
export function Chip(props: { texto: string; activo: boolean; alPulsar: () => void; conteo?: number; icono?: NombreIcono }) {
  return (
    <Pressable
      onPress={() => {
        vibrar();
        props.alPulsar();
      }}
      style={[estilos.chipFiltro, props.activo && estilos.chipFiltroActivo]}
    >
      {props.icono && <Icono nombre={props.icono} color={props.activo ? colores.fondo : colores.tenue} tamano={16} />}
      <Text style={[estilos.textoChip, props.activo && { color: colores.fondo }]}>
        {props.texto}
        {props.conteo != null ? ` · ${props.conteo}` : ''}
      </Text>
    </Pressable>
  );
}

export function Insignia({ texto, tono = 'neutro' }: { texto: string; tono?: Tono }) {
  return (
    <View style={[estilos.insignia, { backgroundColor: fondoTono[tono] }]}>
      <Text style={[estilos.textoInsignia, { color: colorTono[tono] }]}>{texto}</Text>
    </View>
  );
}

const tonoClasificacion: Record<Clasificacion, Tono> = { ingreso: 'ok', egreso: 'neutro', otro: 'neutro', dudosa: 'aviso' };
export const nombreClasificacion: Record<Clasificacion, string> = {
  ingreso: 'Pago recibido',
  egreso: 'No es ingreso',
  otro: 'Otro',
  dudosa: 'Revisión',
};

export function ChipClasificacion({ valor }: { valor: Clasificacion | '' }) {
  if (!valor) return null;
  return <Insignia texto={nombreClasificacion[valor]} tono={tonoClasificacion[valor]} />;
}

export function EstadoVacio(props: { icono: NombreIcono; titulo: string; detalle?: string; accion?: ReactNode }) {
  return (
    <View style={estilos.vacio}>
      <View style={[estilos.circuloIcono, { width: 56, height: 56, borderRadius: 28 }]}>
        <Icono nombre={props.icono} color={colores.tenue} tamano={28} />
      </View>
      <Text style={[estilos.etiqueta, { textAlign: 'center' }]}>{props.titulo}</Text>
      {props.detalle ? <Text style={[estilos.detalle, { textAlign: 'center' }]}>{props.detalle}</Text> : null}
      {props.accion}
    </View>
  );
}

/** Aviso destacado dentro de una tarjeta o pantalla. */
export function Aviso({ tono = 'aviso', icono, children }: { tono?: Tono; icono?: NombreIcono; children: ReactNode }) {
  const nombre = icono ?? (tono === 'error' ? 'error' : tono === 'ok' ? 'check_circle' : tono === 'neutro' ? 'info' : 'warning');
  return (
    <View style={[estilos.aviso, { backgroundColor: fondoTono[tono], borderColor: colorTono[tono] }]}>
      <Icono nombre={nombre} color={colorTono[tono]} tamano={20} />
      <Text style={estilos.textoAviso}>{children}</Text>
    </View>
  );
}

export const estilos = StyleSheet.create({
  pantalla: { flex: 1, backgroundColor: colores.fondo },
  contenido: { padding: 16, paddingBottom: 32, gap: 14 },
  encabezado: { flexDirection: 'row', alignItems: 'center', gap: 12, marginBottom: 2 },
  titulo: { color: colores.texto, fontSize: 26, fontWeight: '800' },
  subtituloPantalla: { color: colores.tenue, fontSize: 13, marginTop: 2 },
  subtitulo: { color: colores.texto, fontSize: 16, fontWeight: '700' },
  cabezaTarjeta: { flexDirection: 'row', alignItems: 'center', gap: 8, marginBottom: 8 },
  tarjeta: {
    backgroundColor: colores.tarjeta,
    borderColor: colores.borde,
    borderWidth: 1,
    borderRadius: radio.grande,
    padding: 14,
  },
  parrafo: { color: colores.tenue, fontSize: 13, lineHeight: 19, marginBottom: 8 },
  etiqueta: { color: colores.texto, fontSize: 15, fontWeight: '600' },
  etiquetaCampo: { color: colores.tenue, fontSize: 12, fontWeight: '600', marginBottom: 6 },
  detalle: { color: colores.tenue, fontSize: 12, marginTop: 2, lineHeight: 17 },
  ayuda: { color: colores.tenue, fontSize: 12, marginTop: 6, lineHeight: 17 },
  enlace: { color: colores.acento, fontSize: 13, fontWeight: '600' },
  filaEntre: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  fila: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingVertical: 11,
    borderBottomColor: colores.borde,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  circuloIcono: {
    width: 38,
    height: 38,
    borderRadius: 19,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colores.tarjetaAlta,
  },
  botonIcono: {
    width: 40,
    height: 40,
    borderRadius: 20,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colores.tarjeta,
  },
  caja: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: colores.superficie,
    borderColor: colores.borde,
    borderWidth: 1,
    borderRadius: radio.medio,
    paddingHorizontal: 4,
  },
  input: { flex: 1, color: colores.texto, paddingHorizontal: 10, paddingVertical: 11, fontSize: 15 },
  buscador: { paddingHorizontal: 12, borderRadius: radio.total },
  botones: { flexDirection: 'row', gap: 10, marginTop: 6, alignItems: 'center', flexWrap: 'wrap' },
  boton: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    backgroundColor: colores.acento,
    borderRadius: radio.medio,
    paddingHorizontal: 16,
    paddingVertical: 11,
  },
  botonSecundario: { backgroundColor: 'transparent', borderWidth: 1, borderColor: colores.acento },
  botonTexto: { backgroundColor: 'transparent', paddingHorizontal: 6 },
  botonPeligro: { backgroundColor: colores.errorSuave },
  textoBoton: { fontWeight: '700', fontSize: 14 },
  chipFiltro: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: radio.total,
    borderWidth: 1,
    borderColor: colores.borde,
    backgroundColor: colores.tarjeta,
  },
  chipFiltroActivo: { backgroundColor: colores.acento, borderColor: colores.acento },
  textoChip: { color: colores.texto, fontSize: 13, fontWeight: '600' },
  insignia: { alignSelf: 'flex-start', borderRadius: radio.total, paddingHorizontal: 8, paddingVertical: 3 },
  textoInsignia: { fontSize: 11, fontWeight: '700' },
  vacio: { alignItems: 'center', gap: 6, paddingVertical: 28, paddingHorizontal: 16 },
  aviso: {
    flexDirection: 'row',
    gap: 10,
    alignItems: 'flex-start',
    borderWidth: 1,
    borderRadius: radio.medio,
    padding: 12,
  },
  textoAviso: { flex: 1, fontSize: 13, lineHeight: 19, color: colores.texto },
});
