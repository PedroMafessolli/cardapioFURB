import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { PDFDocument, PDFFont, rgb } from 'pdf-lib';
import fontkit from '@pdf-lib/fontkit';
import { Configuration, Field, Product, fonts } from '../shared/contracts';
import { Group, fieldText } from './organize';
import { AppError } from './errors';

export const model = {
  id: 'doce_luna', label: 'Fornada do dia', maxItems: 20,
  width: 595.44, height: 841.92,
  body: { x: 128, top: 294, width: 339, height: 436 },
};
const assets = path.resolve(__dirname, '../../assets');
let assetPromise: Promise<{ template: Buffer; fonts: Record<string, Buffer> }> | undefined;
async function loadAssets() {
  assetPromise ??= Promise.all([
    readFile(path.join(assets, 'templates/doce-luna.pdf')),
    Promise.all(fonts.map(async name => [name, await readFile(path.join(assets, 'fonts', `${name}.ttf`))] as const)),
  ]).then(([template, entries]) => ({ template, fonts: Object.fromEntries(entries) }));
  return assetPromise;
}
export async function getTemplate(): Promise<Buffer> { return (await loadAssets()).template; }
interface TextLine { text: string; x: number; y: number; size: number; font: PDFFont }
export interface LayoutReport { itemCount: number; groupCount: number; usedHeight: number; availableHeight: number; maxItems: number }
function wrapText(text: string, font: PDFFont, size: number, width: number): string[] {
  const lines: string[] = [];
  for (const paragraph of text.normalize('NFC').replace(/[\u0000-\u0008\u000B-\u001F\u007F]/g, '').split(/\r?\n/)) {
    let current = '';
    for (const word of paragraph.trim().split(/\s+/).filter(Boolean)) {
      const candidate = current ? `${current} ${word}` : word;
      if (font.widthOfTextAtSize(candidate, size) <= width) { current = candidate; continue; }
      if (current) lines.push(current);
      current = '';
      for (const character of word) {
        if (current && font.widthOfTextAtSize(current + character, size) > width) {
          lines.push(current); current = '';
        }
        current += character;
      }
    }
    if (current) lines.push(current);
  }
  return lines;
}
function productTextRows(product: Product, fields: Field[]): { text: string; primary: boolean }[] {
  const rows: { text: string; primary: boolean }[] = [];
  let numeric: string[] = [];
  const flush = () => {
    if (numeric.length) rows.push({ text: numeric.join(' • '), primary: rows.length === 0 });
    numeric = [];
  };
  for (const field of fields) {
    if (field === 'peso' || field === 'preco') { numeric.push(fieldText(product, field)); continue; }
    flush();
    const text = fieldText(product, field);
    if (text.trim()) rows.push({ text, primary: field === 'nome' });
  }
  flush();
  return rows;
}
export async function preparePdf(groups: Group[], config: Configuration) {
  const source = await loadAssets();
  const document = await PDFDocument.load(source.template);
  document.registerFontkit(fontkit);
  const page = document.getPage(0);
  // Keep the supplied TrueType glyph IDs: fontkit subsetting drops visible glyphs
  // in these Baloo 2 files even though PDF text extraction still looks correct.
  const bodyFont = await document.embedFont(source.fonts[config.estilo.fonte], { subset: false });
  const titleFont = config.estilo.fonteSubtitulo === config.estilo.fonte ? bodyFont
    : await document.embedFont(source.fonts[config.estilo.fonteSubtitulo], { subset: false });
  const lines: TextLine[] = [];
  let top = model.body.top;
  const supported = new Map<PDFFont, Set<number>>();
  function add(text: string, font: PDFFont, size: number) {
    if (!supported.has(font)) supported.set(font, new Set(font.getCharacterSet()));
    const missing = [...new Set(Array.from(text.normalize('NFC')).filter(char => !/\s/.test(char) && !supported.get(font)!.has(char.codePointAt(0)!)))];
    if (missing.length) throw new AppError(422, 'UNSUPPORTED_CHARACTERS', 'A fonte escolhida não possui todos os caracteres utilizados.', [`Substitua os caracteres: ${missing.join(' ')}`]);
    for (const line of wrapText(text, font, size, model.body.width)) {
      const textWidth = font.widthOfTextAtSize(line, size);
      const offset = config.estilo.alinhamento === 'center' ? (model.body.width - textWidth) / 2
        : config.estilo.alinhamento === 'right' ? model.body.width - textWidth : 0;
      lines.push({ text: line, x: model.body.x + offset, y: page.getHeight() - top - size, size, font });
      top += size * 1.5;
    }
  }
  for (const [index, group] of groups.entries()) {
    if (index) top += 10;
    if (group.title) { add(group.title, titleFont, config.estilo.tamanhoSubtitulo); top += 6; }
    for (const product of group.products) {
      const rows = productTextRows(product, config.camposProduto);
      if (!rows.length) throw new AppError(422, 'EMPTY_PRODUCT_CONTENT', 'Um produto está sem conteúdo nos campos escolhidos.', [product.nome]);
      for (const row of rows) add(row.text, bodyFont, row.primary ? config.estilo.tamanho : config.estilo.tamanhoDescricao);
      top += config.estilo.espacamento;
    }
  }
  const usedHeight = top - model.body.top - config.estilo.espacamento;
  if (usedHeight > model.body.height) {
    throw new AppError(422, 'PAGE_OVERFLOW', 'O conteúdo não cabe em uma folha.', [
      `O conteúdo ocupa ${Math.ceil(usedHeight)} pontos; o espaço disponível é ${model.body.height}.`,
      'Selecione menos produtos, reduza os campos, o tamanho da fonte ou os espaçamentos.',
    ]);
  }
  const report: LayoutReport = {
    itemCount: groups.reduce((sum, group) => sum + group.products.length, 0), groupCount: groups.length,
    usedHeight: Math.round(usedHeight), availableHeight: model.body.height, maxItems: model.maxItems,
  };
  return {
    report,
    async bytes() {
      for (const line of lines) page.drawText(line.text, { x: line.x, y: line.y, size: line.size, font: line.font, color: rgb(95 / 255, 53 / 255, 23 / 255) });
      document.setTitle(config.label); document.setAuthor('Doce Luna');
      document.setSubject('Cardápio gerado com produtos selecionados');
      return Buffer.from(await document.save());
    },
  };
}
