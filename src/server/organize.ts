import { Configuration, Field, Product, Section, currency, normalizedName } from '../shared/contracts';
import { AppError } from './errors';

export interface Group { title: string; products: Product[] }
export const fieldValue = (product: Product, field: Field): string | number => {
  if (field === 'peso') return product.peso_gramas;
  if (field === 'preco') return product.preco_centavos;
  return product[field];
};
export const fieldText = (product: Product, field: Field): string => {
  if (field === 'peso') return `${product.peso_gramas} g`;
  if (field === 'preco') return currency(product.preco_centavos);
  return product[field];
};
function matches(product: Product, section: Section): boolean {
  return section.filtros.every(filter => {
    const value = fieldValue(product, filter.campo);
    return typeof value === 'string' && typeof filter.valor === 'string'
      ? normalizedName(value) === normalizedName(filter.valor) : value === filter.valor;
  });
}
export function organize(products: Product[], ids: number[], config: Configuration): Group[] {
  if (ids.length === 0) throw new AppError(422, 'EMPTY_SELECTION', 'Selecione pelo menos um produto.');
  if (ids.length > 20) throw new AppError(422, 'ITEM_LIMIT', 'O limite deste modelo é de 20 produtos.');
  if (new Set(ids).size !== ids.length) throw new AppError(422, 'DUPLICATE_PRODUCT', 'Um produto foi selecionado mais de uma vez.');
  const byId = new Map(products.map(product => [product.id, product]));
  const selected = ids.map(id => byId.get(id));
  if (selected.some(product => !product || !product.ativo)) {
    throw new AppError(422, 'UNAVAILABLE_PRODUCT', 'Há produtos removidos ou inativos na seleção. Atualize o catálogo.');
  }
  const ordered = selected as Product[];
  const names = new Set<string>();
  const duplicates: string[] = [];
  for (const product of ordered) {
    const name = normalizedName(product.nome);
    if (names.has(name)) duplicates.push(product.nome);
    names.add(name);
  }
  if (duplicates.length) throw new AppError(422, 'DUPLICATE_NAME', 'Cada nome de produto deve aparecer apenas uma vez no cardápio.', duplicates);
  const { campo, direcao } = config.ordenacao;
  if (campo !== 'manual') {
    const collator = new Intl.Collator('pt-BR', { numeric: true, sensitivity: 'base' });
    ordered.sort((a, b) => {
      const left = fieldValue(a, campo), right = fieldValue(b, campo);
      const comparison = typeof left === 'number' && typeof right === 'number'
        ? left - right : collator.compare(String(left), String(right));
      return (direcao === 'desc' ? -comparison : comparison) || ids.indexOf(a.id) - ids.indexOf(b.id);
    });
  } else if (direcao === 'desc') ordered.reverse();
  if (config.modo === 'livre') return [{ title: '', products: ordered }];

  const sections = [...config.secoes].sort((a, b) => a.ordem - b.ordem);
  const assignments = new Map<Section, Product[]>(sections.map(section => [section, []]));
  const conflicts: string[] = [];
  for (const product of ordered) {
    const eligible = sections.filter(section => matches(product, section));
    if (eligible.length !== 1) {
      conflicts.push(`${product.nome}: ${eligible.length === 0 ? 'nenhuma seção atende às regras' : 'corresponde a mais de uma seção'}.`);
    } else assignments.get(eligible[0])!.push(product);
  }
  if (conflicts.length) throw new AppError(422, 'SECTION_CONFLICT', 'Revise as regras das seções antes de gerar.', conflicts);
  const result: Group[] = [];
  for (const section of sections) {
    const groups = new Map<string, Product[]>();
    for (const product of assignments.get(section)!) {
      const key = JSON.stringify(section.agruparPor.map(field => fieldValue(product, field)));
      if (!groups.has(key)) groups.set(key, []);
      groups.get(key)!.push(product);
    }
    for (const products of groups.values()) {
      const title = section.camposSubtitulo.map(field => field === 'tituloSecao' ? section.titulo : fieldText(products[0], field)).filter(Boolean).join(' • ');
      result.push({ title, products });
    }
  }
  return result;
}
