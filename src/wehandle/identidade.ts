/**
 * Normalização das identidades que a WeHandle manda, que chegam em formatos
 * diferentes conforme o webhook (formatado, 13 dígitos, 14 dígitos).
 */

/** Forma canônica de qualquer documento. */
export function apenasDigitos(valor: string | number | null | undefined): string {
  if (valor === null || valor === undefined) return "";
  return String(valor).replace(/\D/g, "");
}

/**
 * CNPJ em 14 dígitos, recuperando zeros à esquerda perdidos por quem guardou o
 * número como inteiro. O preenchimento só vale até 3 dígitos faltando; abaixo
 * disso completar com zeros inventaria um documento.
 */
export function normalizarCnpj(valor: string | number | null | undefined): string {
  const digitos = apenasDigitos(valor);
  if (digitos.length === 0) return "";
  if (digitos.length > 14) return digitos;
  if (digitos.length >= 11) return digitos.padStart(14, "0");
  return digitos;
}

/** CPF em 11 dígitos, com zeros à esquerda recuperados. */
export function normalizarCpf(valor: string | number | null | undefined): string {
  const digitos = apenasDigitos(valor);
  if (digitos.length === 0) return "";
  if (digitos.length > 11) return digitos;
  if (digitos.length >= 8) return digitos.padStart(11, "0");
  return digitos;
}

/**
 * O par `identidadeFiscal` + `tipoIdentidade` que a WeHandle usa para documento
 * de empresa. O tipo existe porque a plataforma atende empresa de fora do
 * Brasil (NIF), e só o que é CNPJ é normalizado.
 */
export interface IdentidadeFiscal {
  /** Como chegou, sem tratamento. */
  original: string;
  /** Pronta para comparar e para guardar. */
  normalizada: string;
  tipo: string;
}

export function normalizarIdentidade(
  identidade: string | number | null | undefined,
  tipo: string | null | undefined,
): IdentidadeFiscal {
  const original = identidade === null || identidade === undefined ? "" : String(identidade);
  const tipoLimpo = (tipo ?? "").trim().toUpperCase();

  if (tipoLimpo === "CNPJ" || tipoLimpo === "") {
    // Tipo ausente é tratado como CNPJ, que é o único formato que aparece nos
    // payloads; o `original` fica guardado para correção posterior.
    return { original, normalizada: normalizarCnpj(original), tipo: tipoLimpo || "CNPJ" };
  }

  return { original, normalizada: original.trim(), tipo: tipoLimpo };
}

/**
 * Identificadores chegam ora número, ora texto, para o mesmo campo. Texto é a
 * forma canônica: sem ela `12345 !== "12345"` passa em silêncio.
 */
export function normalizarId(valor: unknown): string | null {
  if (valor === null || valor === undefined) return null;
  if (typeof valor === "number") {
    return Number.isFinite(valor) ? String(valor) : null;
  }
  if (typeof valor === "string") {
    const limpo = valor.trim();
    return limpo.length > 0 ? limpo : null;
  }
  return null;
}
