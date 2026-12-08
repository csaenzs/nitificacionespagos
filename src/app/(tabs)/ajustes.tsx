import Constants from 'expo-constants';
import { useEffect, useState } from 'react';
import { Modal, Pressable, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import type { ResultadoPrueba } from '../../../modules/reenviador';
import { CrearPin, Puntos, Teclado } from '@/components/PantallaBloqueo';
import { Aviso, Boton, Campo, Encabezado, Fila, Icono, Interruptor, Pantalla, Tarjeta, estilos } from '@/components/ui';
import { useBloqueo } from '@/lib/bloqueo';
import { useReenviador } from '@/lib/reenviador';
import {
  LARGO_PIN,
  activarBiometria,
  biometriaActiva,
  biometriaDisponible,
  pedirBiometria,
  verificarPin,
} from '@/lib/seguridad';
import { colores } from '@/lib/tema';

export default function Ajustes() {
  const { modulo, config, permiso, bateriaLibre, estado, guardar } = useReenviador();
  const { bloquear } = useBloqueo();

  // Borradores: se guardan al pulsar "Guardar".
  const [url, setUrl] = useState(config.url);
  const [secreto, setSecreto] = useState(config.secreto);
  const [dispositivo, setDispositivo] = useState(config.dispositivo);
  const [verSecreto, setVerSecreto] = useState(false);
  const [probando, setProbando] = useState(false);
  const [prueba, setPrueba] = useState<ResultadoPrueba | null>(null);

  const [huellaPosible, setHuellaPosible] = useState(false);
  const [huella, setHuella] = useState(false);
  const [cambiandoPin, setCambiandoPin] = useState(false);

  useEffect(() => {
    void (async () => {
      setHuellaPosible(await biometriaDisponible());
      setHuella(await biometriaActiva());
    })();
  }, []);

  const cambios = url.trim() !== config.url || secreto.trim() !== config.secreto || dispositivo.trim() !== config.dispositivo;
  const guardarTextos = () => guardar({ url: url.trim(), secreto: secreto.trim(), dispositivo: dispositivo.trim() });

  const probar = async () => {
    if (cambios) guardarTextos();
    setProbando(true);
    setPrueba(null);
    try {
      setPrueba(await modulo.enviarPrueba());
    } finally {
      setProbando(false);
    }
  };

  const alternarHuella = async (v: boolean) => {
    if (v && !(await pedirBiometria('Confirma tu huella'))) return;
    await activarBiometria(v);
    setHuella(v);
  };

  const errorUrl = url.trim().startsWith('http://') ? 'Android bloquea http:// en producción. Usa https://.' : null;
  const errorSecreto =
    secreto.trim().length > 0 && secreto.trim().length < 16
      ? 'Mínimo 16 caracteres.'
      : secreto.trim().length === 0
        ? 'Obligatorio: sin firma, cualquiera que conozca la URL podría enviarte pagos falsos.'
        : null;

  return (
    <Pantalla>
      <Encabezado titulo="Ajustes" />

      <Tarjeta titulo="Servicio" icono="hearing">
        <Fila
          icono="power_settings_new"
          tono={config.activo ? 'ok' : 'aviso'}
          texto="Reenvío activo"
          detalle={config.activo ? 'Se capturan y envían las notificaciones' : 'Pausado: no se captura nada'}
          derecha={<Interruptor valor={config.activo} alCambiar={(activo) => guardar({ activo })} />}
        />
        <Fila
          icono="notifications"
          tono={permiso ? (estado.escuchaConectada ? 'ok' : 'error') : 'error'}
          texto="Acceso a notificaciones"
          detalle={
            !permiso
              ? 'Necesario para leer las notificaciones'
              : estado.escuchaConectada
                ? 'Concedido y escuchando'
                : 'Concedido, pero Android desconectó el servicio'
          }
          derecha={
            <Boton
              texto={permiso ? 'Reconectar' : 'Dar acceso'}
              variante={permiso && estado.escuchaConectada ? 'texto' : 'secundario'}
              alPulsar={() => (permiso ? modulo.reconectar() : modulo.abrirAjustesPermiso())}
            />
          }
        />
        <Fila
          icono="battery_charging_full"
          tono={bateriaLibre ? 'ok' : 'aviso'}
          texto="Sin ahorro de batería"
          detalle={bateriaLibre ? 'Android no pausará el servicio' : 'Elige "Sin restricciones" para esta app'}
          ultima
          derecha={
            bateriaLibre ? undefined : (
              <Boton texto="Abrir" variante="secundario" alPulsar={() => modulo.abrirAjustesBateria()} />
            )
          }
        />
        <Aviso tono="neutro" icono="info">
          En Xiaomi también activa Ajustes → Apps → Reenvía Pagos → Inicio automático, y bloquea la app en
          Recientes con el candado.
        </Aviso>
      </Tarjeta>

      <Tarjeta titulo="Destino (webhook)" icono="link">
        <Campo
          etiqueta="URL que recibe el POST"
          valor={url}
          alCambiar={setUrl}
          placeholder="https://mi-api.com/pagos/notificacion"
          teclado="url"
          error={errorUrl}
        />
        <Campo
          etiqueta="Secreto para firmar (HMAC-SHA256)"
          valor={secreto}
          alCambiar={setSecreto}
          placeholder="una clave larga que también tenga tu servidor"
          oculto={!verSecreto}
          error={errorSecreto}
          derecha={
            <Pressable
              onPress={() => setVerSecreto((v) => !v)}
              hitSlop={8}
              style={{ paddingHorizontal: 10 }}
              accessibilityLabel={verSecreto ? 'Ocultar secreto' : 'Mostrar secreto'}
            >
              <Icono nombre={verSecreto ? 'visibility_off' : 'visibility'} color={colores.tenue} tamano={20} />
            </Pressable>
          }
        />
        <Campo
          etiqueta="Nombre de este teléfono"
          valor={dispositivo}
          alCambiar={setDispositivo}
          placeholder="caja-1"
          ayuda="Viaja en cada envío para saber de qué teléfono vino el pago."
        />
        <View style={estilos.botones}>
          <Boton texto="Guardar" icono="done" alPulsar={guardarTextos} desactivado={!cambios} />
          <Boton
            texto="Probar envío"
            icono="send"
            variante="secundario"
            alPulsar={probar}
            cargando={probando}
            desactivado={url.trim() === ''}
          />
        </View>
        {prueba && (
          <View style={{ marginTop: 12 }}>
            <Aviso tono={prueba.ok ? 'ok' : 'error'}>
              {prueba.ok
                ? `Tu servidor respondió ${prueba.estado}. ¡Funciona!`
                : `Falló: ${prueba.error ?? `HTTP ${prueba.estado}`}`}
            </Aviso>
          </View>
        )}
      </Tarjeta>

      <Tarjeta titulo="Seguridad" icono="shield">
        <Fila icono="pin" texto="Cambiar PIN" detalle={`PIN de ${LARGO_PIN} dígitos`} alTocar={() => setCambiandoPin(true)} />
        {huellaPosible && (
          <Fila
            icono="fingerprint"
            tono={huella ? 'ok' : 'neutro'}
            texto="Desbloquear con huella"
            detalle="El PIN siempre sirve como respaldo"
            derecha={<Interruptor valor={huella} alCambiar={(v) => void alternarHuella(v)} />}
          />
        )}
        <Fila icono="lock" texto="Bloquear ahora" detalle="También se bloquea sola tras 30 s fuera de la app" alTocar={bloquear} ultima />
      </Tarjeta>

      <Tarjeta titulo="Acerca de" icono="info">
        <Fila icono="new_releases" texto="Versión" detalle={Constants.expoConfig?.version ?? '—'} />
        <Fila icono="smartphone" texto="ID de instalación" detalle={estado.instalacion || '—'} />
        <Fila icono="tag" texto="Última secuencia" detalle={`#${estado.ultimaSecuencia}`} ultima />
      </Tarjeta>

      <CambiarPin visible={cambiandoPin} alCerrar={() => setCambiandoPin(false)} />
    </Pantalla>
  );
}

/** Pide el PIN actual y luego el nuevo. */
function CambiarPin({ visible, alCerrar }: { visible: boolean; alCerrar: () => void }) {
  const [paso, setPaso] = useState<'actual' | 'nuevo'>('actual');
  const [pin, setPin] = useState('');
  const [error, setError] = useState<string | null>(null);

  const cerrar = () => {
    setPaso('actual');
    setPin('');
    setError(null);
    alCerrar();
  };

  const digito = (d: string) => {
    if (pin.length >= LARGO_PIN) return;
    const nuevo = pin + d;
    setPin(nuevo);
    setError(null);
    if (nuevo.length === LARGO_PIN) {
      void verificarPin(nuevo).then((r) => {
        setPin('');
        if (r.ok) setPaso('nuevo');
        else setError(r.esperaHasta ? 'Demasiados intentos. Espera 30 s.' : 'PIN incorrecto.');
      });
    }
  };

  return (
    <Modal visible={visible} animationType="slide" onRequestClose={cerrar}>
      {paso === 'nuevo' ? (
        <CrearPin titulo="Nuevo PIN" alTerminar={cerrar} />
      ) : (
        <SafeAreaView style={[estilos.pantalla, { padding: 16, alignItems: 'center', justifyContent: 'space-between' }]}>
          <View style={{ alignSelf: 'stretch' }}>
            <Encabezado titulo="Cambiar PIN" subtitulo="Primero escribe tu PIN actual" alVolver={cerrar} />
          </View>
          <Puntos cantidad={pin.length} error={!!error} />
          <Text style={{ color: colores.error, minHeight: 18 }}>{error ?? ' '}</Text>
          <Teclado alDigito={digito} alBorrar={() => setPin((p) => p.slice(0, -1))} />
          <View style={{ height: 24 }} />
        </SafeAreaView>
      )}
    </Modal>
  );
}
