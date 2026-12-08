import { Tabs } from 'expo-router';
import type { ColorValue } from 'react-native';

import { Icono, type NombreIcono } from '@/components/ui';
import { useReenviador } from '@/lib/reenviador';
import { colores } from '@/lib/tema';

const icono = (nombre: NombreIcono) =>
  function IconoPestana({ color }: { color: ColorValue }) {
    return <Icono nombre={nombre} color={color} tamano={24} />;
  };

export default function Pestanas() {
  const { listo } = useReenviador();
  return (
    <Tabs
      screenOptions={{
        headerShown: false,
        tabBarActiveTintColor: colores.acento,
        tabBarInactiveTintColor: colores.tenue,
        tabBarStyle: { backgroundColor: colores.superficie, borderTopColor: colores.borde, height: 64, paddingTop: 6 },
        tabBarLabelStyle: { fontSize: 11, fontWeight: '600', marginBottom: 6 },
        tabBarBadgeStyle: { backgroundColor: colores.aviso, color: colores.fondo, fontSize: 10, fontWeight: '700' },
        sceneStyle: { backgroundColor: colores.fondo },
      }}
    >
      <Tabs.Screen
        name="index"
        options={{ title: 'Inicio', tabBarIcon: icono('home'), tabBarBadge: listo ? undefined : '!' }}
      />
      <Tabs.Screen name="apps" options={{ title: 'Apps', tabBarIcon: icono('apps') }} />
      <Tabs.Screen name="historial" options={{ title: 'Historial', tabBarIcon: icono('receipt_long') }} />
      <Tabs.Screen name="ajustes" options={{ title: 'Ajustes', tabBarIcon: icono('settings') }} />
    </Tabs>
  );
}
