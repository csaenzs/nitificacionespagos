import { router } from 'expo-router';
import { useMemo, useState } from 'react';
import { Pressable, ScrollView, Text, View } from 'react-native';

import { PAQUETES_SMS } from '../../../modules/reenviador';
import { SelectBuscable, type Opcion } from '@/components/SelectBuscable';
import {
  Aviso,
  Boton,
  Buscador,
  Chip,
  Encabezado,
  EstadoVacio,
  Icono,
  Interruptor,
  Pantalla,
  Tarjeta,
  estilos,
  type NombreIcono,
} from '@/components/ui';
import { APPS_DE_MENSAJES } from '@/lib/apps-sugeridas';
import { coincide } from '@/lib/buscar';
import { haceCuanto } from '@/lib/formato';
import { useReenviador, type FilaApp } from '@/lib/reenviador';
import { colores } from '@/lib/tema';

type Filtro = 'activas' | 'todas' | 'sugeridas' | 'detectadas';

const PAQUETE_VALIDO = /^[A-Za-z][\w]*(\.[A-Za-z_][\w]*)+$/;

function iconoDe(a: FilaApp): NombreIcono {
  if (PAQUETES_SMS.includes(a.paquete)) return 'sms';
  if (APPS_DE_MENSAJES.includes(a.paquete)) return 'chat';
  if (a.sugerida) return 'account_balance_wallet';
  return 'apps';
}

export default function Apps() {
  const { apps, config, alternarApp, mensajesSinFiltro, nombreDe } = useReenviador();
  const [q, setQ] = useState('');
  const activas = apps.filter((a) => a.activa).length;
  const [filtro, setFiltro] = useState<Filtro>(activas > 0 ? 'activas' : 'sugeridas');

  const conteo: Record<Filtro, number> = {
    activas,
    todas: apps.length,
    sugeridas: apps.filter((a) => a.sugerida).length,
    detectadas: apps.filter((a) => a.vista).length,
  };

  const visibles = apps.filter((a) => {
    if (filtro === 'activas' && !a.activa) return false;
    if (filtro === 'sugeridas' && !a.sugerida) return false;
    if (filtro === 'detectadas' && !a.vista) return false;
    return coincide(q, a.nombre, a.paquete);
  });

  // Para el select de "Agregar": las que aún no están activas, detectadas primero.
  const opciones: Opcion[] = useMemo(
    () =>
      apps
        .filter((a) => !a.activa)
        .sort((a, b) => Number(!!b.vista) - Number(!!a.vista))
        .map((a) => ({
          valor: a.paquete,
          etiqueta: a.nombre,
          detalle: `${a.paquete}${a.vista ? ` · detectada ${haceCuanto(a.vista.ultimaVez)}` : ''}`,
          icono: iconoDe(a),
          seccion: a.vista ? 'Detectadas en este teléfono' : 'Sugeridas',
        })),
    [apps],
  );

  return (
    <Pantalla>
      <Encabezado titulo="Apps" subtitulo={`${activas} activa${activas === 1 ? '' : 's'} · se reenvía todo lo que publiquen`} />

      <Buscador valor={q} alCambiar={setQ} placeholder="Buscar por nombre o paquete" />

      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8 }}>
        <Chip texto="Activas" conteo={conteo.activas} activo={filtro === 'activas'} alPulsar={() => setFiltro('activas')} />
        <Chip texto="Bancos" conteo={conteo.sugeridas} activo={filtro === 'sugeridas'} alPulsar={() => setFiltro('sugeridas')} />
        <Chip
          texto="Detectadas"
          conteo={conteo.detectadas}
          activo={filtro === 'detectadas'}
          alPulsar={() => setFiltro('detectadas')}
        />
        <Chip texto="Todas" conteo={conteo.todas} activo={filtro === 'todas'} alPulsar={() => setFiltro('todas')} />
      </ScrollView>

      {mensajesSinFiltro.length > 0 && (
        <Aviso tono="error">
          {mensajesSinFiltro.map(nombreDe).join(', ')} no tiene remitentes autorizados: cualquiera podría escribirte
          &quot;Recibiste $50.000&quot;. Entra a sus reglas y agrega los números de tus bancos.
        </Aviso>
      )}

      <Tarjeta>
        {visibles.length === 0 ? (
          <EstadoVacio
            icono={q ? 'search' : 'apps'}
            titulo={q ? 'Sin resultados' : filtro === 'activas' ? 'No hay apps activas' : 'Nada por aquí'}
            detalle={
              q
                ? `Ninguna app coincide con "${q}".`
                : filtro === 'activas'
                  ? 'Agrega Nequi, Bancolombia o Mensajes (SMS) para empezar.'
                  : undefined
            }
          />
        ) : (
          visibles.map((a, i) => (
            <View key={a.paquete} style={[estilos.fila, i === visibles.length - 1 && { borderBottomWidth: 0 }]}>
              <View style={[estilos.circuloIcono, a.activa && { backgroundColor: colores.acentoSuave }]}>
                <Icono nombre={iconoDe(a)} color={a.activa ? colores.acento : colores.tenue} tamano={20} />
              </View>
              <View style={{ flex: 1 }}>
                <Text style={estilos.etiqueta}>{a.nombre}</Text>
                <Text style={estilos.detalle} numberOfLines={1}>
                  {a.paquete}
                </Text>
                <Text style={estilos.detalle}>
                  {a.vista ? `Detectada ${haceCuanto(a.vista.ultimaVez)} · ${a.vista.conteo} notif.` : 'Aún no detectada'}
                </Text>
                {a.activa && (
                  <Pressable
                    onPress={() => router.push({ pathname: '/reglas', params: { paquete: a.paquete } })}
                    style={{ flexDirection: 'row', alignItems: 'center', gap: 4, marginTop: 6 }}
                    hitSlop={6}
                  >
                    <Icono nombre="tune" color={colores.acento} tamano={16} />
                    <Text style={estilos.enlace}>
                      Reglas
                      {config.reglas.find((r) => r.paquete === a.paquete)?.remitentes?.length
                        ? ` · ${config.reglas.find((r) => r.paquete === a.paquete)!.remitentes!.length} remitentes`
                        : ''}
                    </Text>
                  </Pressable>
                )}
              </View>
              <Interruptor valor={a.activa} alCambiar={(v) => alternarApp(a.paquete, v)} />
            </View>
          ))
        )}
      </Tarjeta>

      <SelectBuscable
        titulo="Agregar app"
        opciones={opciones}
        buscarPlaceholder="Nombre o paquete (com.banco.app)"
        alElegir={(p) => {
          alternarApp(p, true);
          setFiltro('activas');
        }}
        libre={{ texto: (p) => `Agregar paquete "${p}"`, valido: (p) => PAQUETE_VALIDO.test(p) }}
        disparador={(abrir) => <Boton texto="Agregar app" icono="add" variante="secundario" ancho alPulsar={abrir} />}
      />

      <Text style={[estilos.detalle, { textAlign: 'center' }]}>
        ¿No aparece tu banco? Pide que te envíen $1: su app quedará como &quot;detectada&quot; con el paquete real.
      </Text>
    </Pantalla>
  );
}
