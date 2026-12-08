import { Stack } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { SafeAreaProvider, SafeAreaView } from 'react-native-safe-area-context';

import { Reenviador } from '../../modules/reenviador';
import { CrearPin, Desbloqueo } from '@/components/PantallaBloqueo';
import { Tarjeta, estilos } from '@/components/ui';
import { ProveedorBloqueo, useBloqueo } from '@/lib/bloqueo';
import { ProveedorReenviador } from '@/lib/reenviador';
import { colores } from '@/lib/tema';

export default function Layout() {
  return (
    <SafeAreaProvider>
      <StatusBar style="light" />
      {Reenviador ? (
        <ProveedorBloqueo>
          <ProveedorReenviador modulo={Reenviador}>
            <Puerta />
          </ProveedorReenviador>
        </ProveedorBloqueo>
      ) : (
        <SinModulo />
      )}
    </SafeAreaProvider>
  );
}

/**
 * La app se monta tras el primer desbloqueo y el bloqueo se pinta ENCIMA: al
 * volver a bloquear no se pierde la pestaña ni lo que estabas escribiendo.
 */
function Puerta() {
  const { estado, abrir, restablecer } = useBloqueo();
  const [yaAbrio, setYaAbrio] = useState(false);
  if (estado === 'abierto' && !yaAbrio) setYaAbrio(true);

  if (estado === 'cargando') return <View style={estilos.pantalla} />;
  if (estado === 'crear') return <CrearPin alTerminar={abrir} />;

  const borrarSecreto = () => Reenviador?.guardarConfig({ secreto: '' });
  const bloqueo = <Desbloqueo alAbrir={abrir} alOlvidar={() => void restablecer(borrarSecreto)} />;
  if (!yaAbrio && estado === 'bloqueado') return bloqueo;

  return (
    <View style={{ flex: 1 }}>
      <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: colores.fondo } }}>
        <Stack.Screen name="(tabs)" />
        <Stack.Screen name="reglas" options={{ animation: 'slide_from_right' }} />
      </Stack>
      {estado === 'bloqueado' && <View style={StyleSheet.absoluteFill}>{bloqueo}</View>}
    </View>
  );
}

function SinModulo() {
  return (
    <SafeAreaView style={[estilos.pantalla, { padding: 16 }]}>
      <Tarjeta titulo="Reenvía Pagos" icono="info">
        <Text style={estilos.parrafo}>
          Esta app lee notificaciones con un servicio nativo de Android, así que no funciona en Expo Go ni en
          web. Instala el APK (ver README).
        </Text>
      </Tarjeta>
    </SafeAreaView>
  );
}
