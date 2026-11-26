import { z } from 'zod';

export const fields = ['nome', 'descricao', 'peso', 'preco'] as const;
export type Field = typeof fields[number];
export const fieldLabels: Record<Field, string> = { nome: 'Nome', descricao: 'Descrição', peso: 'Peso', preco: 'Preço' };
export const fonts = ['Baloo2-Regular', 'Baloo2-Medium', 'Baloo2-SemiBold', 'Baloo2-Bold', 'Baloo2-ExtraBold', 'FredokaOne-Regular'] as const;
export const fontLabels: Record<typeof fonts[number], string> = {
  'Baloo2-Regular': 'Baloo 2 Regular', 'Baloo2-Medium': 'Baloo 2 Medium',
  'Baloo2-SemiBold': 'Baloo 2 SemiBold', 'Baloo2-Bold': 'Baloo 2 Bold',
  'Baloo2-ExtraBold': 'Baloo 2 ExtraBold', 'FredokaOne-Regular': 'Fredoka One',
};
const unique = (values: readonly string[]) => new Set(values).size === values.length;
export const productSchema = z.object({
  nome: z.string().trim().min(1, 'Informe o nome.').max(100, 'Use até 100 caracteres no nome.'),
  descricao: z.string().trim().max(300, 'Use até 300 caracteres na descrição.').default(''),
  preco_centavos: z.number().int().positive().max(100000000),
  peso_gramas: z.number().int().positive().max(1000000),
  ativo: z.boolean().default(true),
}).strict();
export type ProductInput = z.infer<typeof productSchema>;
// Zod defaults are appropriate for creation, not for PATCH: omitted fields must
// remain untouched (including an inactive product's state and its description).
export const productPatchSchema = productSchema.omit({ descricao: true, ativo: true }).partial().extend({
  descricao: z.string().trim().max(300).optional(), ativo: z.boolean().optional(),
}).strict();
export interface Product extends ProductInput { id: number; created_at: string; updated_at: string }
export const styleSchema = z.object({
  fonte: z.enum(fonts).default('Baloo2-Medium'),
  tamanho: z.number().min(12).max(24).default(18),
  tamanhoDescricao: z.number().min(10).max(18).default(12),
  fonteSubtitulo: z.enum(fonts).default('Baloo2-ExtraBold'),
  tamanhoSubtitulo: z.number().min(12).max(26).default(20),
  alinhamento: z.enum(['left', 'center', 'right']).default('center'),
  espacamento: z.number().min(0).max(16).default(5),
}).strict();
const fieldList = z.array(z.enum(fields)).max(4).refine(unique, 'Um campo só pode aparecer uma vez.');
export const sectionSchema = z.object({
  titulo: z.string().trim().min(1, 'Informe o título da seção.').max(60),
  ordem: z.number().int().min(1).max(8),
  filtros: z.array(z.object({
    campo: z.enum(fields), valor: z.union([z.string().trim().min(1).max(100), z.number().int().nonnegative().max(100000000)]),
  }).strict()).max(4).default([]),
  agruparPor: fieldList.default(['peso', 'preco']),
  camposSubtitulo: z.array(z.enum(['nome', 'descricao', 'peso', 'preco', 'tituloSecao'])).min(1).max(5)
    .refine(unique, 'Não repita campos no subtítulo.').default(['peso', 'tituloSecao', 'preco']),
}).strict().superRefine((section, context) => {
  for (const field of section.camposSubtitulo) {
    if (field !== 'tituloSecao' && !section.agruparPor.includes(field)) {
      context.addIssue({ code: 'custom', path: ['agruparPor'], message: `Inclua ${fieldLabels[field]} no agrupamento para exibi-lo no subtítulo.` });
    }
  }
  if (new Set(section.filtros.map(filter => filter.campo)).size !== section.filtros.length) {
    context.addIssue({ code: 'custom', path: ['filtros'], message: 'Use um único critério por campo na seção.' });
  }
  for (const filter of section.filtros) {
    const numeric = filter.campo === 'peso' || filter.campo === 'preco';
    if (numeric !== (typeof filter.valor === 'number')) {
      context.addIssue({ code: 'custom', path: ['filtros'], message: 'Peso e preço usam números; nome e descrição usam texto.' });
    }
  }
});
export type Section = z.infer<typeof sectionSchema>;
export const configurationSchema = z.object({
  schemaVersion: z.literal(1).default(1),
  label: z.string().trim().min(1, 'Dê um nome à configuração.').max(80),
  modelo_base: z.literal('doce_luna').default('doce_luna'),
  modo: z.enum(['livre', 'secoes']).default('livre'),
  camposProduto: fieldList.refine(value => value.length > 0, 'Selecione pelo menos um campo.'),
  ordenacao: z.object({ campo: z.enum(['manual', 'nome', 'peso', 'preco']), direcao: z.enum(['asc', 'desc']) }).strict(),
  estilo: styleSchema,
  secoes: z.array(sectionSchema).max(8).default([]),
}).strict().superRefine((configuration, context) => {
  if (configuration.modo === 'secoes' && configuration.secoes.length === 0) {
    context.addIssue({ code: 'custom', path: ['secoes'], message: 'Crie pelo menos uma seção para usar o modo agrupado.' });
  }
  if (new Set(configuration.secoes.map(section => section.ordem)).size !== configuration.secoes.length) {
    context.addIssue({ code: 'custom', path: ['secoes'], message: 'Cada seção precisa de uma posição diferente.' });
  }
});
export type Configuration = z.infer<typeof configurationSchema>;
export interface SavedConfiguration extends Configuration { id: number; updated_at: string }
export const generationSchema = z.object({
  produtoIds: z.array(z.number().int().positive()).min(1, 'Selecione pelo menos um produto.').max(20, 'Selecione no máximo 20 produtos.'),
  configuracao: configurationSchema,
}).strict();
export interface ApiError { error: { code: string; message: string; details?: string[] } }
export const defaultConfiguration: Configuration = configurationSchema.parse({
  label: 'Meu cardápio', modo: 'livre', camposProduto: ['nome', 'descricao', 'peso', 'preco'],
  ordenacao: { campo: 'manual', direcao: 'asc' }, estilo: {}, secoes: [],
});
export const cookieConfiguration: Configuration = configurationSchema.parse({
  ...defaultConfiguration, label: 'Cookies', modo: 'secoes', camposProduto: ['nome'],
  secoes: [
    { titulo: 'Sem recheio', ordem: 1, filtros: [{ campo: 'peso', valor: 100 }], agruparPor: ['peso', 'preco'], camposSubtitulo: ['peso', 'tituloSecao', 'preco'] },
    { titulo: 'Com recheio', ordem: 2, filtros: [{ campo: 'peso', valor: 150 }], agruparPor: ['peso', 'preco'], camposSubtitulo: ['peso', 'tituloSecao', 'preco'] },
  ],
});
export const currency = (centavos: number) => new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(centavos / 100);
export const normalizedName = (name: string) => name.normalize('NFC').trim().replace(/\s+/g, ' ').toLocaleLowerCase('pt-BR');
