import { describe, expect, it } from 'vitest';
import { Configuration, Product, configurationSchema, cookieConfiguration, defaultConfiguration } from '../shared/contracts';
import { organize } from './organize';

export function product(id: number, nome = `Produto ${id}`, peso_gramas = 100, preco_centavos = 1200): Product {
  return { id, nome, peso_gramas, preco_centavos, descricao: '', ativo: true, created_at: '', updated_at: '' };
}
const config = (changes: Partial<Configuration> = {}) => configurationSchema.parse({ ...structuredClone(defaultConfiguration), ...changes });
describe('seleção e ordenação', () => {
  it('preserva a ordem manual mesmo quando o banco retorna em outra ordem', () => {
    const result = organize([product(1), product(2), product(3)], [3, 1, 2], config());
    expect(result[0].products.map(item => item.id)).toEqual([3, 1, 2]);
  });
  it('aceita nomes diferentes com preços iguais', () => {
    expect(organize([product(1, 'Cenoura'), product(2, 'Banana')], [1, 2], config())[0].products).toHaveLength(2);
  });
  it('rejeita nomes iguais com preços diferentes e normaliza caixa e espaços', () => {
    expect(() => organize([product(1, ' Bolo de cenoura ', 100, 2000), product(2, 'BOLO  DE CENOURA', 100, 1000)], [1, 2], config())).toThrowError(expect.objectContaining({ code: 'DUPLICATE_NAME' }));
  });
  it('rejeita IDs repetidos, inativos, ausentes e seleção vazia', () => {
    expect(() => organize([product(1)], [1, 1], config())).toThrowError(expect.objectContaining({ code: 'DUPLICATE_PRODUCT' }));
    expect(() => organize([{ ...product(1), ativo: false }], [1], config())).toThrowError(expect.objectContaining({ code: 'UNAVAILABLE_PRODUCT' }));
    expect(() => organize([], [999], config())).toThrowError(expect.objectContaining({ code: 'UNAVAILABLE_PRODUCT' }));
    expect(() => organize([], [], config())).toThrowError(expect.objectContaining({ code: 'EMPTY_SELECTION' }));
  });
  it('ordena preço numericamente e mantém o desempate estável', () => {
    const result = organize([product(1, 'A', 100, 900), product(2, 'B', 100, 10000), product(3, 'C', 100, 900)], [3, 2, 1], config({ ordenacao: { campo: 'preco', direcao: 'asc' } }));
    expect(result[0].products.map(item => item.id)).toEqual([3, 1, 2]);
  });
  it('ordena nomes com a localidade portuguesa', () => {
    const result = organize([product(1, 'Banana'), product(2, 'Abacaxi')], [1, 2], config({ ordenacao: { campo: 'nome', direcao: 'desc' } }));
    expect(result[0].products.map(item => item.nome)).toEqual(['Banana', 'Abacaxi']);
  });
});
describe('seções automáticas', () => {
  it('agrupa itens não adjacentes pelas mesmas características', () => {
    const products = [product(1, 'A'), product(2, 'B', 150, 1500), product(3, 'C')];
    const groups = organize(products, [1, 2, 3], structuredClone(cookieConfiguration));
    expect(groups).toHaveLength(2);
    expect(groups[0].products.map(item => item.id)).toEqual([1, 3]);
    expect(groups[0].title).toContain('Sem recheio');
    expect(groups[1].title).toContain('Com recheio');
  });
  it('cria outro bloco quando o preço muda dentro da mesma seção', () => {
    const groups = organize([product(1), product(2, 'Outro', 100, 1600)], [1, 2], structuredClone(cookieConfiguration));
    expect(groups).toHaveLength(2);
    expect(groups[0].title).not.toEqual(groups[1].title);
  });
  it('não interpreta o título como classificação do produto', () => {
    const configuration = structuredClone(cookieConfiguration);
    configuration.secoes[0].titulo = 'Texto escolhido livremente';
    expect(organize([product(1, 'Qualquer nome')], [1], configuration)[0].title).toContain('Texto escolhido livremente');
  });
  it('rejeita produtos sem regra ou com mais de uma regra', () => {
    expect(() => organize([product(1, 'Peso sem regra', 200)], [1], structuredClone(cookieConfiguration))).toThrowError(expect.objectContaining({ code: 'SECTION_CONFLICT' }));
    const configuration = structuredClone(cookieConfiguration);
    configuration.secoes[1].filtros = [];
    expect(() => organize([product(1)], [1], configuration)).toThrowError(expect.objectContaining({ code: 'SECTION_CONFLICT' }));
  });
  it('não gera uma seção vazia', () => {
    expect(organize([product(1)], [1], structuredClone(cookieConfiguration))).toHaveLength(1);
  });
});
describe('contratos de configuração', () => {
  it('exige igualdade em todo campo de produto exibido no subtítulo', () => {
    const configuration = structuredClone(cookieConfiguration);
    configuration.secoes[0].agruparPor = ['peso'];
    expect(configurationSchema.safeParse(configuration).success).toBe(false);
  });
  it('não aceita caminhos arbitrários de fontes nem campos duplicados', () => {
    const configuration = structuredClone(defaultConfiguration);
    expect(configurationSchema.safeParse({ ...configuration, estilo: { ...configuration.estilo, fonte: '../../secret' } }).success).toBe(false);
    expect(configurationSchema.safeParse({ ...configuration, camposProduto: ['nome', 'nome'] }).success).toBe(false);
  });
});
