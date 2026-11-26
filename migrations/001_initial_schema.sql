CREATE TABLE IF NOT EXISTS public.produtos (
    id INTEGER GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    nome TEXT NOT NULL CHECK (btrim(nome) <> ''),
    descricao TEXT NOT NULL DEFAULT '',
    preco_centavos INTEGER NOT NULL CHECK (preco_centavos > 0),
    peso_gramas INTEGER NOT NULL CHECK (peso_gramas > 0),
    ativo BOOLEAN NOT NULL DEFAULT TRUE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS public.cardapios (
    id INTEGER GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    label TEXT NOT NULL CHECK (btrim(label) <> ''),
    modelo_base TEXT NOT NULL DEFAULT 'doce_luna' CHECK (btrim(modelo_base) <> ''),
    modo TEXT NOT NULL DEFAULT 'livre' CHECK (modo IN ('livre', 'secoes')),
    configuracao JSONB NOT NULL DEFAULT '{}'::jsonb
        CHECK (jsonb_typeof(configuracao) = 'object'),
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS public.secoes_cardapio (
    id INTEGER GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    cardapio_id INTEGER NOT NULL REFERENCES public.cardapios(id) ON DELETE CASCADE,
    titulo TEXT NOT NULL CHECK (btrim(titulo) <> ''),
    ordem INTEGER NOT NULL CHECK (ordem > 0),
    regras JSONB NOT NULL DEFAULT '{}'::jsonb CHECK (jsonb_typeof(regras) = 'object'),
    campos_subtitulo JSONB NOT NULL DEFAULT '["peso", "tituloSecao", "preco"]'::jsonb
        CHECK (jsonb_typeof(campos_subtitulo) = 'array'),
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    UNIQUE (cardapio_id, ordem)
);
