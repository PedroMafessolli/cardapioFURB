import { mkdir, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import assert from 'node:assert/strict';
import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs';
const require = createRequire(import.meta.url);
const { preparePdf } = require('../dist/server/pdf');
const { organize } = require('../dist/server/organize');
const { cookieConfiguration, defaultConfiguration } = require('../dist/shared/contracts');
const directory = new URL('../tmp/pdfs/qa/', import.meta.url);
await mkdir(directory, { recursive: true });
const names = ['Chocolate belga', 'Baunilha e gotas', 'Red velvet', 'Chocolate branco', 'Café com cacau', 'Aveia e mel', 'Doce de leite', 'Pistache', 'Brigadeiro', 'Creme de avelã'];
const products = names.map((nome, index) => ({ id: index + 1, nome, descricao: 'Receita artesanal, preparada com ingredientes selecionados.', preco_centavos: index < 6 ? 1200 : 1500, peso_gramas: index < 6 ? 100 : 150, ativo: true }));
for (const [name, configuration, selected] of [
  ['cookies', cookieConfiguration, products],
  ['lista', defaultConfiguration, products.slice(0, 4)],
]) {
  const prepared = await preparePdf(organize(selected, selected.map(product => product.id), configuration), configuration);
  const bytes = await prepared.bytes();
  await writeFile(new URL(`${name}.pdf`, directory), bytes);
  const loading = getDocument({ data: new Uint8Array(bytes), useWasm: false, disableWorkerRendering: true });
  const document = await loading.promise;
  assert.equal(document.numPages, 1);
  const page = await document.getPage(1);
  const text = (await page.getTextContent()).items.map(item => item.str ?? '').join(' ');
  assert.ok(text.includes('Fornada'));
  assert.ok(text.includes(selected[0].nome));
  if (name === 'cookies') assert.ok(text.includes('Sem recheio'));
  const viewport = page.getViewport({ scale: 1.5 });
  const { canvas } = document.canvasFactory.create(Math.ceil(viewport.width), Math.ceil(viewport.height));
  await page.render({ canvas, viewport }).promise;
  // Text extraction alone did not detect the missing-glyph subset regression.
  // Require visible brown ink in the body as well, with a tolerant density bound.
  const scale = 1.5;
  const body = canvas.getContext('2d').getImageData(Math.ceil(128 * scale), Math.ceil(294 * scale), Math.floor(339 * scale), Math.floor(436 * scale));
  let ink = 0;
  for (let index = 0; index < body.data.length; index += 4) {
    if (body.data[index] < 160 && body.data[index + 1] < 120 && body.data[index + 2] < 90) ink += 1;
  }
  const letters = (await page.getTextContent()).items.filter(item => item.transform && item.transform[5] < 548 && item.transform[5] > 111)
    .map(item => item.str ?? '').join('').replace(/\s/g, '').length;
  assert.ok(ink > letters * 12, `Too little visible text ink in ${name}: ${ink} pixels for ${letters} characters`);
  await writeFile(new URL(`${name}.png`, directory), canvas.toBuffer('image/png'));
  await loading.destroy();
  console.log(JSON.stringify({ sample: name, pages: 1, products: selected.length, usedHeight: prepared.report.usedHeight, pdfBytes: bytes.length, visibleInkPixels: ink }));
}
