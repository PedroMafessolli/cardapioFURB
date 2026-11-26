function parsePositiveInteger(value) {
    const number = typeof value === 'string' && /^\d+$/.test(value) ? Number(value) : value;
    return Number.isInteger(number) && number > 0 && number <= 2147483647 ? number : null;
}

function parsePrice(body) {
    if (body.preco_centavos !== undefined) return parsePositiveInteger(body.preco_centavos);
    if (typeof body.preco !== 'string' && typeof body.preco !== 'number') return null;
    const match = String(body.preco).trim().match(/^(\d+)(?:[.,](\d{1,2}))?$/);
    if (!match) return null;
    return parsePositiveInteger(Number(match[1]) * 100 + Number((match[2] || '').padEnd(2, '0')));
}

function createProdutoController(pool) {
    return {
        async listarProdutos(req, res) {
            try {
                const resultado = await pool.query('SELECT * FROM public.produtos ORDER BY id ASC');
                res.json(resultado.rows);
            } catch (error) {
                console.error('Erro ao listar produtos:', error.message);
                res.status(500).send('Erro no servidor');
            }
        },

        async cadastrarProdutos(req, res) {
            const body = req.body || {};
            const nome = typeof body.nome === 'string' ? body.nome.trim() : '';
            const descricao = body.descricao === undefined ? '' : body.descricao;
            const precoCentavos = parsePrice(body);
            const pesoGramas = parsePositiveInteger(body.peso_gramas ?? body.peso);

            if (!nome || typeof descricao !== 'string' || precoCentavos === null || pesoGramas === null) {
                return res.status(400).json({
                    erro: 'Informe nome, descrição textual, preço positivo com até duas casas decimais e peso inteiro positivo em gramas.',
                });
            }

            try {
                await pool.query(
                    `INSERT INTO public.produtos (nome, descricao, preco_centavos, peso_gramas)
                     VALUES ($1, $2, $3, $4)`,
                    [nome, descricao, precoCentavos, pesoGramas],
                );
                res.redirect('/produtos');
            } catch (error) {
                console.error('Erro ao cadastrar produto:', error.message);
                res.status(500).send('Erro no servidor');
            }
        },
    };
}

module.exports = createProdutoController;
