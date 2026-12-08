/**
 * Utilidades de montos y nombres. extraerMontos/normalizarMonto son copia de
 * las del teléfono (modules/reenviador/clasificador.ts): el servidor las usa
 * para comprobar que el monto que dice el teléfono aparece en el texto.
 */
export function normalizarMonto(crudo: string): number | null {
  const sep = Math.max(crudo.lastIndexOf('.'), crudo.lastIndexOf(','));
  let n: number;
  if (sep === -1) n = Number(crudo);
  else if (crudo.length - sep - 1 === 3) n = Number(crudo.replace(/[.,]/g, ''));
  else n = Number(`${crudo.slice(0, sep).replace(/[.,]/g, '')}.${crudo.slice(sep + 1)}`);
  return Number.isFinite(n) ? n : null;
}

export function extraerMontos(original: string): number[] {
  const texto = original.replace(/[\u00a0\u2007\u202f]/g, ' ');
  const salida: number[] = [];
  for (const m of texto.matchAll(/(?:\$|\bCOP\b)\s?([0-9][0-9.,]*[0-9]|[0-9])/gi)) {
    const n = normalizarMonto(m[1]!);
    if (n != null && n > 0 && !salida.includes(n)) salida.push(n);
  }
  return salida;
}

function palabrasNombre(s: string): string[] {
  return s
    .normalize('NFD')
    .replace(/\p{M}+/gu, '')
    .toLowerCase()
    .split(/[^a-z]+/)
    .filter((p) => p.length >= 3);
}

/** Coinciden al menos dos palabras del nombre esperado (o la única, si tiene una). */
export function coincidePagador(esperado: string, detectado: string): boolean {
  const e = palabrasNombre(esperado);
  const d = new Set(palabrasNombre(detectado));
  if (e.length === 0 || d.size === 0) return false;
  return e.filter((p) => d.has(p)).length >= Math.min(2, e.length);
}

export type OpcionesMonto = {
  /** 'descuento': $50.000 → $49.963 (el cliente paga un poco menos). 'recargo': → $50.037. */
  modo: 'descuento' | 'recargo';
  /** Mayor ajuste permitido en pesos. 999 = hasta 999 intenciones simultáneas por precio. */
  maximo: number;
};

/**
 * Elige un monto libre cercano al precio. Es aleatorio (no 49.999, 49.998…)
 * para que dos servidores a la vez casi nunca elijan el mismo; aun así la
 * reserva en base de datos es la que garantiza que no se repita.
 */
export function asignarMonto(
  base: number,
  ocupados: Iterable<number>,
  opciones: OpcionesMonto = { modo: 'descuento', maximo: 999 },
  azar: () => number = Math.random,
): number {
  const usados = new Set(ocupados);
  const libres: number[] = [];
  for (let ajuste = 1; ajuste <= opciones.maximo; ajuste++) {
    const m = opciones.modo === 'descuento' ? base - ajuste : base + ajuste;
    if (m > 0 && !usados.has(m)) libres.push(m);
  }
  if (libres.length === 0) {
    throw new Error(`No quedan montos libres para ${base}: sube "maximo" o usa otra cuenta receptora`);
  }
  return libres[Math.floor(azar() * libres.length)]!;
}
