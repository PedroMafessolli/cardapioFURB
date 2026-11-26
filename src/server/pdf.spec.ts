import { expect, it } from 'vitest';
import { PDFDocument } from 'pdf-lib';
import { Product, cookieConfiguration, defaultConfiguration } from '../shared/contracts';
import { preparePdf } from './pdf';
import { organize } from './organize';
function product(id: number, nome = `Produto ${id}`, peso_gramas = 100, preco_centavos = 1200): Product {
  return { id, nome, peso_gramas, preco_centavos, descricao: '', ativo: true, created_at: '', updated_at: '' };
}

it('gera uma página A4 com os dez itens do modelo de cookies', async () => {
  const products = Array.from({ length: 10 }, (_, index) => product(index + 1, `Sabor ${index + 1}`, index < 6 ? 100 : 150, index < 6 ? 1200 : 1500));
  const config = structuredClone(cookieConfiguration);
  const prepared = await preparePdf(organize(products, products.map(item => item.id), config), config);
  const bytes = await prepared.bytes();
  expect(bytes.subarray(0, 5).toString()).toBe('%PDF-');
  const document = await PDFDocument.load(bytes);
  expect(document.getPageCount()).toBe(1);
  expect(document.getPage(0).getWidth()).toBeCloseTo(595.44);
  expect(prepared.report.usedHeight).toBeLessThanOrEqual(436);
  expect(prepared.report.itemCount).toBe(10);
});
it('rejeita conteúdo que ultrapassa a folha, sem reduzir fontes silenciosamente', async () => {
  const config = structuredClone(defaultConfiguration);
  config.estilo.tamanho = 24;
  const products = Array.from({ length: 20 }, (_, index) => ({ ...product(index + 1), descricao: 'Descrição extensa de um produto especial com ingredientes selecionados para uma receita artesanal.'.repeat(2) }));
  await expect(preparePdf(organize(products, products.map(item => item.id), config), config)).rejects.toMatchObject({ code: 'PAGE_OVERFLOW' });
});
it('informa quando um caractere não está disponível na fonte', async () => {
  const config = structuredClone(defaultConfiguration);
  await expect(preparePdf([{ title: '', products: [product(1, 'Cookie 🧁')] }], config)).rejects.toMatchObject({ code: 'UNSUPPORTED_CHARACTERS' });
});
it('não permite gerar produtos sem conteúdo nos campos escolhidos', async () => {
  const config = structuredClone(defaultConfiguration); config.camposProduto = ['descricao'];
  await expect(preparePdf([{ title: '', products: [product(1)] }], config)).rejects.toMatchObject({ code: 'EMPTY_PRODUCT_CONTENT' });
});
