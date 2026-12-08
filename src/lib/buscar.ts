/** Para buscar sin importar mayúsculas ni tildes: "Davíplata" encuentra "daviplata". */
export function normalizar(texto: string): string {
  return texto
    .normalize('NFD')
    .replace(/\p{M}+/gu, '')
    .toLowerCase()
    .trim();
}

/** Todas las palabras de la búsqueda deben aparecer en alguno de los campos. */
export function coincide(busqueda: string, ...campos: (string | null | undefined)[]): boolean {
  const q = normalizar(busqueda);
  if (!q) return true;
  const texto = normalizar(campos.filter(Boolean).join(' '));
  return q.split(/\s+/).every((p) => texto.includes(p));
}
