import { useMemo, useState, type ReactNode } from 'react';
import { FlatList, Modal, Pressable, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { Buscador, EstadoVacio, Icono, estilos, vibrar, type NombreIcono } from '@/components/ui';
import { coincide } from '@/lib/buscar';
import { colores } from '@/lib/tema';

export type Opcion = { valor: string; etiqueta: string; detalle?: string; icono?: NombreIcono; seccion?: string };

type Props = {
  /** Título de la hoja que se abre. */
  titulo: string;
  opciones: Opcion[];
  valor?: string | null;
  alElegir: (valor: string) => void;
  /** Etiqueta del campo (si no hay disparador propio). */
  etiqueta?: string;
  placeholder?: string;
  buscarPlaceholder?: string;
  /** Permite usar lo escrito como valor nuevo (p. ej. un paquete que no está en la lista). */
  libre?: { texto: (q: string) => string; valido?: (q: string) => boolean };
  /** Opción "Todas" / "Ninguna" arriba de la lista. */
  opcionVacia?: string;
  /** Reemplaza el campo por un botón propio. */
  disparador?: (abrir: () => void) => ReactNode;
};

/**
 * Select con búsqueda: un campo que abre una hoja con buscador. Busca sin
 * importar tildes ni mayúsculas en etiqueta, detalle y valor.
 */
export function SelectBuscable(props: Props) {
  const [abierto, setAbierto] = useState(false);
  const [q, setQ] = useState('');

  const filtradas = useMemo(
    () => props.opciones.filter((o) => coincide(q, o.etiqueta, o.detalle, o.valor)),
    [props.opciones, q],
  );
  const elegida = props.opciones.find((o) => o.valor === props.valor);
  const libreValido = props.libre && q.trim() !== '' && (props.libre.valido?.(q.trim()) ?? true);
  const yaExiste = props.opciones.some((o) => o.valor === q.trim());

  const abrir = () => {
    setQ('');
    setAbierto(true);
  };
  const elegir = (v: string) => {
    vibrar();
    setAbierto(false);
    props.alElegir(v);
  };

  return (
    <>
      {props.disparador ? (
        props.disparador(abrir)
      ) : (
        <View style={{ marginBottom: 12 }}>
          {props.etiqueta ? <Text style={estilos.etiquetaCampo}>{props.etiqueta}</Text> : null}
          <Pressable onPress={abrir} style={[estilos.caja, { paddingHorizontal: 12, paddingVertical: 11, gap: 8 }]}>
            {elegida?.icono && <Icono nombre={elegida.icono} color={colores.acento} tamano={20} />}
            <Text style={[estilos.etiqueta, { flex: 1, fontWeight: '500' }, !elegida && !props.valor && { color: colores.tenue }]}>
              {elegida?.etiqueta ?? (props.valor || props.opcionVacia || props.placeholder || 'Elegir…')}
            </Text>
            <Icono nombre="expand_more" color={colores.tenue} />
          </Pressable>
        </View>
      )}

      <Modal visible={abierto} animationType="slide" onRequestClose={() => setAbierto(false)}>
        <SafeAreaView style={[estilos.pantalla, { padding: 16, gap: 12 }]}>
          <View style={estilos.encabezado}>
            <Text style={[estilos.titulo, { flex: 1, fontSize: 22 }]}>{props.titulo}</Text>
            <Pressable onPress={() => setAbierto(false)} hitSlop={12} style={estilos.botonIcono} accessibilityLabel="Cerrar">
              <Icono nombre="close" />
            </Pressable>
          </View>
          <Buscador valor={q} alCambiar={setQ} placeholder={props.buscarPlaceholder} autoFoco />

          <FlatList
            data={filtradas}
            keyExtractor={(o) => o.valor}
            keyboardShouldPersistTaps="handled"
            ListHeaderComponent={
              <>
                {props.opcionVacia && q === '' && (
                  <FilaOpcion etiqueta={props.opcionVacia} icono="filter_list" elegida={!props.valor} alTocar={() => elegir('')} />
                )}
                {libreValido && !yaExiste && (
                  <FilaOpcion etiqueta={props.libre!.texto(q.trim())} icono="add" acento alTocar={() => elegir(q.trim())} />
                )}
              </>
            }
            renderItem={({ item, index }) => (
              <>
                {item.seccion && item.seccion !== filtradas[index - 1]?.seccion && (
                  <Text style={[estilos.etiquetaCampo, { marginTop: 14, textTransform: 'uppercase' }]}>{item.seccion}</Text>
                )}
                <FilaOpcion
                  etiqueta={item.etiqueta}
                  detalle={item.detalle}
                  icono={item.icono}
                  elegida={item.valor === props.valor}
                  alTocar={() => elegir(item.valor)}
                />
              </>
            )}
            ListEmptyComponent={
              libreValido ? null : (
                <EstadoVacio icono="search" titulo="Sin resultados" detalle={q ? `Nada coincide con "${q}".` : undefined} />
              )
            }
          />
        </SafeAreaView>
      </Modal>
    </>
  );
}

function FilaOpcion(props: {
  etiqueta: string;
  detalle?: string;
  icono?: NombreIcono;
  elegida?: boolean;
  acento?: boolean;
  alTocar: () => void;
}) {
  return (
    <Pressable onPress={props.alTocar} style={({ pressed }) => [estilos.fila, pressed && { opacity: 0.6 }]}>
      <View style={estilos.circuloIcono}>
        <Icono nombre={props.icono ?? 'apps'} color={props.acento ? colores.acento : colores.tenue} tamano={20} />
      </View>
      <View style={{ flex: 1 }}>
        <Text style={[estilos.etiqueta, props.acento && { color: colores.acento }]}>{props.etiqueta}</Text>
        {props.detalle ? <Text style={estilos.detalle}>{props.detalle}</Text> : null}
      </View>
      {props.elegida && <Icono nombre="check_circle" color={colores.acento} />}
    </Pressable>
  );
}
