import { useState } from 'react';
import { Alert, ScrollView } from 'react-native';

import type { Clasificacion } from '../../../modules/reenviador';
import { Movimiento } from '@/components/Movimiento';
import { SelectBuscable } from '@/components/SelectBuscable';
import { Boton, Buscador, Chip, Encabezado, EstadoVacio, Pantalla, Tarjeta } from '@/components/ui';
import { coincide } from '@/lib/buscar';
import { formatearPesos } from '@/lib/formato';
import { useReenviador } from '@/lib/reenviador';

type Filtro = 'todas' | Clasificacion | 'sin_enviar';

const FILTROS: { valor: Filtro; texto: string }[] = [
  { valor: 'todas', texto: 'Todas' },
  { valor: 'ingreso', texto: 'Pagos' },
  { valor: 'dudosa', texto: 'Revisión' },
  { valor: 'egreso', texto: 'No ingreso' },
  { valor: 'otro', texto: 'Otros' },
  { valor: 'sin_enviar', texto: 'Sin enviar' },
];

export default function Historial() {
  const { historial, modulo, refrescar, nombreDe, estado } = useReenviador();
  const [q, setQ] = useState('');
  const [filtro, setFiltro] = useState<Filtro>('todas');
  const [app, setApp] = useState('');
  const [abierta, setAbierta] = useState<string | null>(null);

  const cumple = (f: Filtro) => (h: (typeof historial)[number]) =>
    f === 'todas' ? true : f === 'sin_enviar' ? h.estado !== 'enviado' : h.clasificacion === f;

  const porApp = historial.filter((h) => !app || h.paquete === app);
  const visibles = porApp.filter(
    (h) => cumple(filtro)(h) && coincide(q, nombreDe(h.paquete), h.contenido, h.titulo, h.texto, formatearPesos(h.monto), String(h.monto ?? '')),
  );

  const paquetes = [...new Set(historial.map((h) => h.paquete))];
  const opcionesApp = paquetes.map((p) => ({
    valor: p,
    etiqueta: nombreDe(p),
    detalle: `${p} · ${historial.filter((h) => h.paquete === p).length} movimientos`,
    icono: 'apps' as const,
  }));

  const borrar = () =>
    Alert.alert('Borrar historial', 'Se borra la lista de este teléfono. Lo que está en cola se sigue enviando.', [
      { text: 'Cancelar', style: 'cancel' },
      {
        text: 'Borrar',
        style: 'destructive',
        onPress: () => {
          modulo.borrarHistorial();
          refrescar();
        },
      },
    ]);

  return (
    <Pantalla>
      <Encabezado titulo="Historial" subtitulo={`${historial.length} capturadas · aunque deslices la notificación`} />

      <Buscador valor={q} alCambiar={setQ} placeholder="Buscar texto, nombre o monto" />

      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8 }}>
        {FILTROS.map((f) => (
          <Chip
            key={f.valor}
            texto={f.texto}
            conteo={porApp.filter(cumple(f.valor)).length}
            activo={filtro === f.valor}
            alPulsar={() => setFiltro(f.valor)}
          />
        ))}
      </ScrollView>

      {paquetes.length > 1 && (
        <SelectBuscable
          titulo="Filtrar por app"
          opciones={opcionesApp}
          valor={app}
          alElegir={setApp}
          opcionVacia="Todas las apps"
          buscarPlaceholder="Buscar app"
        />
      )}

      <Tarjeta>
        {visibles.length === 0 ? (
          <EstadoVacio
            icono={historial.length === 0 ? 'receipt_long' : 'search'}
            titulo={historial.length === 0 ? 'Todavía no se ha capturado nada' : 'Sin resultados'}
            detalle={
              historial.length === 0
                ? 'Activa tus apps de pago en la pestaña Apps.'
                : 'Prueba con otro filtro o búsqueda.'
            }
          />
        ) : (
          visibles.map((h, i) => (
            <Movimiento
              key={h.id}
              h={h}
              nombreApp={nombreDe(h.paquete)}
              expandida={abierta === h.id}
              ultima={i === visibles.length - 1}
              alTocar={() => setAbierta(abierta === h.id ? null : h.id)}
            />
          ))
        )}
      </Tarjeta>

      {historial.length > 0 && (
        <>
          <Boton
            texto={estado.colaPendiente > 0 ? `Reintentar ${estado.colaPendiente} en cola` : 'Nada en cola'}
            icono="sync"
            variante="secundario"
            ancho
            desactivado={estado.colaPendiente === 0}
            alPulsar={() => modulo.reintentarPendientes()}
          />
          <Boton texto="Borrar historial" icono="delete" variante="peligro" ancho alPulsar={borrar} />
        </>
      )}
    </Pantalla>
  );
}
