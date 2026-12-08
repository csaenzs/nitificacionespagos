import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from 'react';
import { AppState } from 'react-native';

import { borrarPin, tienePin } from '@/lib/seguridad';

/** cargando → crear (primera vez) | bloqueado → abierto. */
export type EstadoBloqueo = 'cargando' | 'crear' | 'bloqueado' | 'abierto';

/** Tiempo en segundo plano antes de volver a pedir el PIN. Corto, pero deja ir a Ajustes de Android y volver. */
const GRACIA_MS = 30_000;

type Valor = {
  estado: EstadoBloqueo;
  abrir: () => void;
  bloquear: () => void;
  /** Olvidé el PIN: se borra el PIN y el secreto de firma (para que nadie lo lea) y se crea uno nuevo. */
  restablecer: (borrarSecreto: () => void) => Promise<void>;
};

const Contexto = createContext<Valor | null>(null);

export function ProveedorBloqueo({ children }: { children: ReactNode }) {
  const [estado, setEstado] = useState<EstadoBloqueo>('cargando');
  const fondoDesde = useRef<number | null>(null);

  useEffect(() => {
    let vivo = true;
    void tienePin().then((hay) => vivo && setEstado(hay ? 'bloqueado' : 'crear'));
    return () => {
      vivo = false;
    };
  }, []);

  useEffect(() => {
    const sub = AppState.addEventListener('change', (e) => {
      if (e === 'background') {
        fondoDesde.current = Date.now();
      } else if (e === 'active') {
        const desde = fondoDesde.current;
        fondoDesde.current = null;
        if (desde != null && Date.now() - desde > GRACIA_MS) {
          setEstado((s) => (s === 'abierto' ? 'bloqueado' : s));
        }
      }
    });
    return () => sub.remove();
  }, []);

  const abrir = useCallback(() => setEstado('abierto'), []);
  const bloquear = useCallback(() => setEstado((s) => (s === 'abierto' ? 'bloqueado' : s)), []);
  const restablecer = useCallback(async (borrarSecreto: () => void) => {
    borrarSecreto();
    await borrarPin();
    setEstado('crear');
  }, []);

  return <Contexto.Provider value={{ estado, abrir, bloquear, restablecer }}>{children}</Contexto.Provider>;
}

export function useBloqueo(): Valor {
  const v = useContext(Contexto);
  if (!v) throw new Error('useBloqueo fuera de ProveedorBloqueo');
  return v;
}
