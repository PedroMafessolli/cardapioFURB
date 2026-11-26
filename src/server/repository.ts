import type { Pool, PoolClient } from 'pg';
import { Configuration, Product, ProductInput, SavedConfiguration, configurationSchema } from '../shared/contracts';
import { AppError } from './errors';

export function repository(database: Pool) {
  const query = (sql: string, values?: unknown[]) => database.query(sql, values);
  const mapConfiguration = (row: any, sections: any[]): SavedConfiguration => ({
    ...configurationSchema.parse({
      ...row.configuracao, label: row.label, modelo_base: row.modelo_base, modo: row.modo,
      secoes: sections.filter(section => section.cardapio_id === row.id).map(section => ({
        titulo: section.titulo, ordem: section.ordem,
        filtros: section.regras.filtros ?? [], agruparPor: section.regras.agruparPor ?? [], camposSubtitulo: section.campos_subtitulo,
      })),
    }), id: row.id, updated_at: row.updated_at instanceof Date ? row.updated_at.toISOString() : row.updated_at,
  });
  return {
    async products(search = '', includeInactive = true): Promise<Product[]> {
      return (await query(`SELECT * FROM public.produtos
        WHERE ($1::text = '' OR nome ILIKE $2) AND ($3::boolean OR ativo)
        ORDER BY updated_at DESC, id DESC LIMIT 500`, [search, `%${search}%`, includeInactive])).rows;
    },
    async productsByIds(ids: number[]): Promise<Product[]> {
      return (await query('SELECT * FROM public.produtos WHERE id = ANY($1::integer[])', [ids])).rows;
    },
    async createProduct(input: ProductInput): Promise<Product> {
      return (await query(`INSERT INTO public.produtos (nome, descricao, preco_centavos, peso_gramas, ativo)
        VALUES ($1, $2, $3, $4, $5) RETURNING *`, [input.nome, input.descricao, input.preco_centavos, input.peso_gramas, input.ativo])).rows[0];
    },
    async updateProduct(id: number, input: Partial<ProductInput>): Promise<Product> {
      const allowed = ['nome', 'descricao', 'preco_centavos', 'peso_gramas', 'ativo'];
      const entries = Object.entries(input).filter(([key]) => allowed.includes(key));
      if (!entries.length) throw new AppError(422, 'EMPTY_UPDATE', 'Informe pelo menos um campo para atualizar.');
      const result = await query(`UPDATE public.produtos SET
        ${entries.map(([key], index) => `${key} = $${index + 1}`).join(', ')}, updated_at = CURRENT_TIMESTAMP
        WHERE id = $${entries.length + 1} RETURNING *`, [...entries.map(([, value]) => value), id]);
      if (!result.rows.length) throw new AppError(404, 'NOT_FOUND', 'Produto não encontrado.');
      return result.rows[0];
    },
    async configurations(): Promise<SavedConfiguration[]> {
      const masters = (await query('SELECT * FROM public.cardapios ORDER BY updated_at DESC, id DESC LIMIT 200')).rows;
      if (!masters.length) return [];
      const sections = (await query('SELECT * FROM public.secoes_cardapio WHERE cardapio_id = ANY($1::integer[]) ORDER BY ordem', [masters.map(row => row.id)])).rows;
      return masters.map(row => mapConfiguration(row, sections));
    },
    async configuration(id: number): Promise<SavedConfiguration> {
      const masters = (await query('SELECT * FROM public.cardapios WHERE id = $1', [id])).rows;
      if (!masters.length) throw new AppError(404, 'NOT_FOUND', 'Configuração não encontrada.');
      const sections = (await query('SELECT * FROM public.secoes_cardapio WHERE cardapio_id = $1 ORDER BY ordem', [id])).rows;
      return mapConfiguration(masters[0], sections);
    },
    async saveConfiguration(config: Configuration, id?: number): Promise<SavedConfiguration> {
      const client: PoolClient = await database.connect();
      try {
        await client.query('BEGIN');
        const { secoes, label, modelo_base, modo, ...settings } = config;
        const values: unknown[] = [label, modelo_base, modo, JSON.stringify(settings)];
        const master = id === undefined
          ? await client.query('INSERT INTO public.cardapios (label, modelo_base, modo, configuracao) VALUES ($1,$2,$3,$4) RETURNING *', values)
          : await client.query('UPDATE public.cardapios SET label=$1, modelo_base=$2, modo=$3, configuracao=$4, updated_at=CURRENT_TIMESTAMP WHERE id=$5 RETURNING *', [...values, id]);
        if (!master.rows.length) throw new AppError(404, 'NOT_FOUND', 'Configuração não encontrada.');
        const row = master.rows[0];
        await client.query('DELETE FROM public.secoes_cardapio WHERE cardapio_id = $1', [row.id]);
        for (const section of secoes) {
          await client.query(`INSERT INTO public.secoes_cardapio (cardapio_id, titulo, ordem, regras, campos_subtitulo)
            VALUES ($1,$2,$3,$4,$5)`, [row.id, section.titulo, section.ordem,
            JSON.stringify({ filtros: section.filtros, agruparPor: section.agruparPor }), JSON.stringify(section.camposSubtitulo)]);
        }
        await client.query('COMMIT');
        return { ...config, id: row.id, updated_at: row.updated_at instanceof Date ? row.updated_at.toISOString() : row.updated_at };
      } catch (error) {
        try { await client.query('ROLLBACK'); } catch { /* keep original failure */ }
        throw error;
      } finally { client.release(); }
    },
  };
}
