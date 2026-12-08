import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { AppState } from 'react-native';

import {
  Reenviador,
  reglaInicial,
  type AppVista,
  type ConfigReenvio,
  type EntradaHistorial,
  type EstadoServicio,
} from '../../modules/reenviador';
import { APPS_DE_MENSAJES, APPS_SUGERIDAS } from '@/lib/apps-sugeridas';

export type Modulo = NonNullable<typeof Reenviador>;

export type FilaApp = { paquete: string; nombre: string; activa: boolean; sugerida: boolean; vista?: AppVista };

type Valor = {
  modulo: Modulo;
  config: ConfigReenvio;
  permiso: boolean;
  bateriaLibre: boolean;
  vistas: AppVista[];
  historial: EntradaHistorial[];
  estado: EstadoServicio;
  /** Hora del último refresco: el render no llama a Date.now(). */
  ahora: number;
  refrescar: () => void;
  guardar: (cambios: Partial<ConfigReenvio>) => void;
  alternarApp: (paquete: string, incluir: boolean) => void;
  nombreDe: (paquete: string) => string;
  /** Sugeridas + detectadas + elegidas, sin repetir: activas primero, luego las vistas más recientes. */
  apps: FilaApp[];
  /** Apps de mensajes activas SIN remitentes autorizados: cualquiera podría colar un pago falso. */
  mensajesSinFiltro: string[];
  listo: boolean;
  pendientes: Pendiente[];
};

export type Pendiente = { texto: string; destino: 'ajustes' | 'apps' };

const Contexto = createContext<Valor | null>(null);

export function ProveedorReenviador({ modulo, children }: { modulo: Modulo; children: ReactNode }) {
  const [config, setConfig] = useState<ConfigReenvio>(() => modulo.obtenerConfig());
  const [permiso, setPermiso] = useState(() => modulo.tienePermiso());
  const [bateriaLibre, setBateriaLibre] = useState(() => modulo.bateriaSinRestriccion());
  const [vistas, setVistas] = useState<AppVista[]>(() => modulo.appsVistas());
  const [historial, setHistorial] = useState<EntradaHistorial[]>(() => modulo.historial());
  const [estado, setEstado] = useState<EstadoServicio>(() => modulo.estado());
  const [ahora, setAhora] = useState(() => Date.now());

  const refrescar = useCallback(() => {
    setAhora(Date.now());
    setConfig(modulo.obtenerConfig());
    setPermiso(modulo.tienePermiso());
    setBateriaLibre(modulo.bateriaSinRestriccion());
    setVistas(modulo.appsVistas());
    setHistorial(modulo.historial());
    setEstado(modulo.estado());
  }, [modulo]);

  useEffect(() => {
    const sub = modulo.addListener('onCambio', refrescar);
    // Al volver de los ajustes de Android hay que releer permisos y estado.
    const app = AppState.addEventListener('change', (e) => e === 'active' && refrescar());
    const reloj = setInterval(refrescar, 15_000);
    return () => {
      sub.remove();
      app.remove();
      clearInterval(reloj);
    };
  }, [modulo, refrescar]);

  const guardar = useCallback(
    (cambios: Partial<ConfigReenvio>) => {
      modulo.guardarConfig(cambios);
      setConfig(modulo.obtenerConfig());
    },
    [modulo],
  );

  const nombreDe = useCallback(
    (paquete: string) =>
      // El nombre de las sugeridas gana: Android a veces reporta "Sistema Android" para Mensajes.
      APPS_SUGERIDAS.find((a) => a.paquete === paquete)?.nombre ??
      vistas.find((v) => v.paquete === paquete)?.nombre ??
      paquete,
    [vistas],
  );

  const alternarApp = useCallback(
    (paquete: string, incluir: boolean) => {
      const actual = modulo.obtenerConfig();
      const resto = actual.paquetes.filter((p) => p !== paquete);
      // Al activar una app sin reglas, arranca con las predeterminadas.
      const reglas = actual.reglas.some((r) => r.paquete === paquete)
        ? actual.reglas
        : [...actual.reglas, reglaInicial(paquete, nombreDe(paquete))];
      guardar({ paquetes: incluir ? [...resto, paquete] : resto, reglas });
    },
    [modulo, guardar, nombreDe],
  );

  const apps = useMemo(() => {
    const filas = new Map<string, FilaApp>();
    const activa = (p: string) => config.paquetes.includes(p);
    for (const s of APPS_SUGERIDAS) filas.set(s.paquete, { ...s, activa: activa(s.paquete), sugerida: true });
    for (const v of vistas) {
      const previa = filas.get(v.paquete);
      filas.set(v.paquete, {
        paquete: v.paquete,
        nombre: previa?.nombre ?? v.nombre,
        activa: activa(v.paquete),
        sugerida: previa?.sugerida ?? false,
        vista: v,
      });
    }
    for (const p of config.paquetes) {
      if (!filas.has(p)) filas.set(p, { paquete: p, nombre: p, activa: true, sugerida: false });
    }
    return [...filas.values()].sort(
      (a, b) => Number(b.activa) - Number(a.activa) || (b.vista?.ultimaVez ?? 0) - (a.vista?.ultimaVez ?? 0),
    );
  }, [vistas, config.paquetes]);

  const mensajesSinFiltro = config.paquetes.filter(
    (p) => APPS_DE_MENSAJES.includes(p) && !config.reglas.find((r) => r.paquete === p)?.remitentes?.length,
  );

  const pendientes: Pendiente[] = [];
  if (!permiso) pendientes.push({ texto: 'Dar acceso a las notificaciones', destino: 'ajustes' });
  else if (!estado.escuchaConectada) pendientes.push({ texto: 'Reconectar el servicio de escucha', destino: 'ajustes' });
  if (!bateriaLibre) pendientes.push({ texto: 'Quitar el ahorro de batería', destino: 'ajustes' });
  if (!config.activo) pendientes.push({ texto: 'Encender el reenvío', destino: 'ajustes' });
  if (config.paquetes.length === 0) pendientes.push({ texto: 'Elegir las apps a escuchar', destino: 'apps' });
  if (mensajesSinFiltro.length > 0) pendientes.push({ texto: 'Poner remitentes autorizados a los SMS', destino: 'apps' });
  if (config.url === '') pendientes.push({ texto: 'Poner la URL de tu servidor', destino: 'ajustes' });
  if (config.secreto.length < 16) pendientes.push({ texto: 'Poner el secreto de firma (16+ caracteres)', destino: 'ajustes' });
  const listo = pendientes.length === 0;

  const valor: Valor = {
    modulo,
    config,
    permiso,
    bateriaLibre,
    vistas,
    historial,
    estado,
    ahora,
    refrescar,
    guardar,
    alternarApp,
    nombreDe,
    apps,
    mensajesSinFiltro,
    listo,
    pendientes,
  };
  return <Contexto.Provider value={valor}>{children}</Contexto.Provider>;
}

export function useReenviador(): Valor {
  const v = useContext(Contexto);
  if (!v) throw new Error('useReenviador fuera de ProveedorReenviador');
  return v;
}
