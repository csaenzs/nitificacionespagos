import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Alert, Pressable, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { Boton, Icono, estilos as e, vibrar } from '@/components/ui';
import {
  LARGO_PIN,
  activarBiometria,
  biometriaActiva,
  biometriaDisponible,
  crearPin,
  esperaHasta,
  pedirBiometria,
  verificarPin,
} from '@/lib/seguridad';
import { colores } from '@/lib/tema';

/** Puntos que muestran cuántos dígitos van. */
export function Puntos({ cantidad, error }: { cantidad: number; error?: boolean }) {
  return (
    <View style={s.puntos}>
      {Array.from({ length: LARGO_PIN }, (_, i) => (
        <View
          key={i}
          style={[
            s.punto,
            i < cantidad && { backgroundColor: error ? colores.error : colores.acento, borderColor: 'transparent' },
          ]}
        />
      ))}
    </View>
  );
}

function Tecla(props: { children?: ReactNode; alPulsar?: () => void; etiqueta: string; desactivado?: boolean }) {
  const activa = !!props.alPulsar && !props.desactivado;
  return (
    <Pressable
      onPress={() => {
        if (!activa) return;
        vibrar();
        props.alPulsar?.();
      }}
      accessibilityLabel={props.etiqueta}
      style={({ pressed }) => [
        s.tecla,
        !props.alPulsar && { backgroundColor: 'transparent' },
        pressed && activa && { backgroundColor: colores.tarjetaAlta },
      ]}
    >
      {props.children}
    </Pressable>
  );
}

/** Teclado numérico grande; la tecla izquierda es opcional (huella). */
export function Teclado(props: {
  alDigito: (d: string) => void;
  alBorrar: () => void;
  izquierda?: { icono: 'fingerprint'; alPulsar: () => void; etiqueta: string };
  desactivado?: boolean;
}) {
  const filas = [['1', '2', '3'], ['4', '5', '6'], ['7', '8', '9']];
  const d = props.desactivado;
  return (
    <View style={[s.teclado, d && { opacity: 0.4 }]}>
      {filas.map((f) => (
        <View key={f[0]} style={s.filaTeclado}>
          {f.map((n) => (
            <Tecla key={n} etiqueta={n} desactivado={d} alPulsar={() => props.alDigito(n)}>
              <Text style={s.textoTecla}>{n}</Text>
            </Tecla>
          ))}
        </View>
      ))}
      <View style={s.filaTeclado}>
        <Tecla etiqueta={props.izquierda?.etiqueta ?? ''} desactivado={d} alPulsar={props.izquierda?.alPulsar}>
          {props.izquierda && <Icono nombre={props.izquierda.icono} color={colores.acento} tamano={30} />}
        </Tecla>
        <Tecla etiqueta="0" desactivado={d} alPulsar={() => props.alDigito('0')}>
          <Text style={s.textoTecla}>0</Text>
        </Tecla>
        <Tecla etiqueta="Borrar" desactivado={d} alPulsar={props.alBorrar}>
          <Icono nombre="backspace" color={colores.tenue} tamano={26} />
        </Tecla>
      </View>
    </View>
  );
}

function Marco({ titulo, detalle, children }: { titulo: string; detalle: string; children: ReactNode }) {
  return (
    <SafeAreaView style={[e.pantalla, s.marco]}>
      <View style={s.cabeza}>
        <View style={s.logo}>
          <Icono nombre="lock" color={colores.acento} tamano={30} />
        </View>
        <Text style={[e.titulo, { textAlign: 'center' }]}>{titulo}</Text>
        <Text style={[e.subtituloPantalla, { textAlign: 'center' }]}>{detalle}</Text>
      </View>
      {children}
    </SafeAreaView>
  );
}

/** Desbloqueo con PIN o huella. */
export function Desbloqueo({ alAbrir, alOlvidar }: { alAbrir: () => void; alOlvidar: () => void }) {
  const [pin, setPin] = useState('');
  const [mensaje, setMensaje] = useState<string | null>(null);
  const [espera, setEspera] = useState<number | null>(null);
  const [conHuella, setConHuella] = useState(false);
  const [ahora, setAhora] = useState(() => Date.now());
  const pidio = useRef(false);

  useEffect(() => {
    void (async () => {
      setEspera(await esperaHasta());
      const activa = (await biometriaActiva()) && (await biometriaDisponible());
      setConHuella(activa);
      // Al abrir, pide la huella una sola vez; si la cancelan, queda el PIN.
      if (activa && !pidio.current) {
        pidio.current = true;
        if (await pedirBiometria()) alAbrir();
      }
    })();
  }, [alAbrir]);

  useEffect(() => {
    if (!espera) return;
    const t = setInterval(() => {
      const n = Date.now();
      setAhora(n);
      if (n >= espera) {
        setEspera(null);
        setMensaje(null);
      }
    }, 500);
    return () => clearInterval(t);
  }, [espera]);

  const digito = (d: string) => {
    if (pin.length >= LARGO_PIN) return;
    const nuevo = pin + d;
    setPin(nuevo);
    setMensaje(null);
    if (nuevo.length === LARGO_PIN) {
      void verificarPin(nuevo).then((r) => {
        if (r.ok) return alAbrir();
        setPin('');
        if (r.esperaHasta) {
          setEspera(r.esperaHasta);
          setAhora(Date.now());
        } else {
          setMensaje(`PIN incorrecto. Te quedan ${r.intentosRestantes} intentos.`);
        }
      });
    }
  };

  const segundos = espera ? Math.max(0, Math.ceil((espera - ahora) / 1000)) : 0;

  return (
    <Marco titulo="Reenvía Pagos" detalle="Ingresa tu PIN para continuar">
      <Puntos cantidad={pin.length} error={!!mensaje} />
      <Text style={[s.mensaje, { color: espera ? colores.aviso : colores.error }]}>
        {espera ? `Demasiados intentos. Espera ${segundos} s.` : (mensaje ?? ' ')}
      </Text>
      <Teclado
        alDigito={digito}
        alBorrar={() => setPin((p) => p.slice(0, -1))}
        desactivado={!!espera}
        izquierda={
          conHuella
            ? { icono: 'fingerprint', etiqueta: 'Usar huella', alPulsar: () => void pedirBiometria().then((ok) => ok && alAbrir()) }
            : undefined
        }
      />
      <Boton
        texto="Olvidé mi PIN"
        variante="texto"
        alPulsar={() =>
          Alert.alert(
            'Restablecer PIN',
            'Por seguridad se borrará el secreto de firma del webhook y tendrás que escribirlo otra vez. ' +
              'El historial, las apps y las reglas se conservan, y el reenvío sigue funcionando.',
            [
              { text: 'Cancelar', style: 'cancel' },
              { text: 'Restablecer', style: 'destructive', onPress: alOlvidar },
            ],
          )
        }
      />
    </Marco>
  );
}

/** Primera vez (o tras olvidar el PIN): crear, confirmar y ofrecer la huella. */
export function CrearPin({ alTerminar, titulo = 'Protege la app' }: { alTerminar: () => void; titulo?: string }) {
  const [paso, setPaso] = useState<'nuevo' | 'confirmar' | 'huella'>('nuevo');
  const [primero, setPrimero] = useState('');
  const [pin, setPin] = useState('');
  const [error, setError] = useState<string | null>(null);

  const digito = (d: string) => {
    if (pin.length >= LARGO_PIN) return;
    const nuevo = pin + d;
    setPin(nuevo);
    setError(null);
    if (nuevo.length < LARGO_PIN) return;
    if (paso === 'nuevo') {
      setPrimero(nuevo);
      setPin('');
      setPaso('confirmar');
    } else if (nuevo !== primero) {
      setPin('');
      setPrimero('');
      setPaso('nuevo');
      setError('Los PIN no coinciden. Empieza de nuevo.');
    } else {
      void (async () => {
        await crearPin(nuevo);
        if (await biometriaDisponible()) setPaso('huella');
        else alTerminar();
      })();
    }
  };

  if (paso === 'huella') {
    return (
      <Marco titulo="¿Usar tu huella?" detalle="Desbloquea más rápido. El PIN siempre sirve como respaldo.">
        <View style={{ gap: 12, alignSelf: 'stretch', paddingHorizontal: 8 }}>
          <View style={[s.logo, { alignSelf: 'center', width: 96, height: 96, borderRadius: 48 }]}>
            <Icono nombre="fingerprint" color={colores.acento} tamano={56} />
          </View>
          <Boton
            texto="Activar huella"
            icono="fingerprint"
            ancho
            alPulsar={() =>
              void pedirBiometria('Confirma tu huella').then(async (ok) => {
                if (ok) await activarBiometria(true);
                alTerminar();
              })
            }
          />
          <Boton texto="Ahora no" variante="texto" ancho alPulsar={alTerminar} />
        </View>
      </Marco>
    );
  }

  return (
    <Marco
      titulo={paso === 'nuevo' ? titulo : 'Confirma tu PIN'}
      detalle={paso === 'nuevo' ? `Crea un PIN de ${LARGO_PIN} dígitos para abrir Reenvía Pagos` : 'Escríbelo otra vez'}
    >
      <Puntos cantidad={pin.length} error={!!error} />
      <Text style={[s.mensaje, { color: colores.error }]}>{error ?? ' '}</Text>
      <Teclado alDigito={digito} alBorrar={() => setPin((p) => p.slice(0, -1))} />
      <View style={{ height: 44 }} />
    </Marco>
  );
}

const s = StyleSheet.create({
  marco: { justifyContent: 'space-between', alignItems: 'center', paddingVertical: 24, paddingHorizontal: 16 },
  cabeza: { alignItems: 'center', gap: 8, marginTop: 24 },
  logo: {
    width: 64,
    height: 64,
    borderRadius: 32,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colores.acentoSuave,
    marginBottom: 8,
  },
  puntos: { flexDirection: 'row', gap: 18, marginTop: 8 },
  punto: { width: 16, height: 16, borderRadius: 8, borderWidth: 2, borderColor: colores.tenue },
  mensaje: { fontSize: 13, minHeight: 18, textAlign: 'center' },
  teclado: { gap: 14, alignSelf: 'stretch', paddingHorizontal: 24 },
  filaTeclado: { flexDirection: 'row', justifyContent: 'space-between' },
  tecla: {
    width: 76,
    height: 76,
    borderRadius: 38,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colores.tarjeta,
  },
  textoTecla: { color: colores.texto, fontSize: 30, fontWeight: '500' },
});
