# cardapioFURB

Aplicação da Doce Luna para cadastrar produtos, selecionar os que entram em uma
montagem e baixar um cardápio em PDF usando a arte fornecida. O MVP permite lista
livre, seções automáticas e configurações reutilizáveis com label. O acesso é
público, com catálogo compartilhado e sem histórico dos PDFs gerados.

## Estado atual

O MVP está implementado e integrado ao PostgreSQL local. A publicação e a
homologação no Render ainda não foram realizadas.

- Backend TypeScript com Express, interface Vite e contratos Zod compartilhados.
- PostgreSQL 18 para produtos, configurações e regras de seção.
- Modelos base definidos no código; PDF original e fontes em `assets/`.
- Cadastro, edição, ativação/desativação, seleção e ordenação de produtos.
- Agrupamento automático por igualdade, campos configuráveis e personalização.
- Prévia e download do mesmo arquivo PDF, limitado a uma folha.
- Migrations automáticas antes de abrir a porta HTTP.
- Health checks, limites de requisições e encerramento controlado.

Validações locais concluídas:

- **38 testes** de contratos, domínio, APIs, geração, bootstrap e schema.
- **1 teste de integração com PostgreSQL real**, cobrindo inicialização
  simultânea, produtos, edição parcial, configurações, PDF e persistência após
  reiniciar o servidor.
- Backup e restauração com `pg_dump`/`pg_restore`, incluindo dados, configurações,
  seções e sequências de IDs, em bancos temporários.
- Interrupção do PostgreSQL com readiness `503`, processo vivo e recuperação
  automática para `200`, preservando os dados.
- Dois exemplos de PDF, livre e cookies, renderizados e conferidos visualmente.
- Teste manual da interface pelo usuário; não há suíte automatizada de navegador.

Os testes de integração e recuperação removem seus bancos temporários. O volume
persistente local é `cardapio-postgres-data`; ele é externo ao ciclo de vida dos
contêineres e deve ser mantido para preservar o catálogo.

## Continuar sem Docker ou PostgreSQL local

Execute `npm run preview:demo` (no PowerShell, `npm.cmd run preview:demo`). O comando
compila e abre a aplicação em `http://localhost:8080` com produtos de exemplo e
armazenamento temporário em memória. Cadastro, configurações, agrupamento,
prévia e download funcionam nesse modo. Os dados são descartados ao encerrar.
Ele não lê `.env`, não usa `DATABASE_URL` e não é um fallback de produção.
Se necessário, defina `PREVIEW_PORT` para usar outra porta.

PostgreSQL continua sendo o banco de produção. O modo de demonstração é separado
dos testes de integração real e recuperação descritos abaixo.

## Execução

Requer Node.js 24 e uma instância PostgreSQL já criada (local ou Render Postgres).

1. Instale as dependências com `npm ci`.
2. Na primeira execução, copie `.env.example` para `.env` e ajuste `DATABASE_URL`.
   Se `.env` já existir, preserve suas configurações.
3. Execute `npm run build` para compilar a API e a interface.
4. Execute `npm start`. No PowerShell com scripts bloqueados, use `npm.cmd start`.

Para desenvolvimento com recarga automática, use `npm run dev`. A API e o Vite
compartilham a porta `PORT` (8080 por padrão). Também é possível iniciar um banco
com `docker volume create cardapio-postgres-data` e `docker compose up -d --wait`.
A criação do volume é idempotente e o Compose reutiliza esse volume externo,
inclusive o criado pelo comando Docker inicial. Se o contêiner `cardapio-postgres` criado
anteriormente já usa a porta 5432, mantenha esse banco em vez de subir outro.

Com a porta padrão, acesse `http://localhost:8080` e
`http://localhost:8080/produtos`. Se aparecer `listen EACCES`, a porta pode estar
reservada pelo Windows; escolha outra porta livre em `PORT` no `.env`.
O comando `netsh interface ipv4 show excludedportrange protocol=tcp` lista as
faixas reservadas. Para uma porta ocupada, o Node informa `EADDRINUSE`.

O comando carrega `.env`, quando existir. No Render, configure `DATABASE_URL` e
`PORT` nas variáveis de ambiente do serviço. Use a URL interna do Postgres quando
os serviços estiverem na mesma região. Opções de SSL podem ser informadas na URL
de conexão, conforme o ambiente; elas são interpretadas pelo driver `pg`.

## Parar e retomar o ambiente

Para parar a aplicação ou a demonstração, pressione **Ctrl+C** no terminal em que
ela está sendo executada. Em seguida, pare apenas o PostgreSQL deste projeto:

```powershell
docker compose stop db
```

O comando mantém o contêiner e o volume de dados. Para verificar o estado sem
iniciar nada, execute `docker compose ps -a`.

Para retomar com os dados persistentes, abra o Docker Desktop, aguarde o engine
ficar pronto e execute na raiz do projeto:

```powershell
docker compose up -d --wait
npm.cmd start
```

Se o código tiver mudado desde o último build, execute `npm.cmd run build` antes
de `npm.cmd start`. Acesse `http://localhost:8080`. Produtos e configurações
salvos no PostgreSQL permanecem entre reinicializações; os exemplos do modo de
demonstração ficam separados do catálogo persistente.

Para retomar somente a demonstração, sem Docker, execute:

```powershell
npm.cmd run preview:demo
```

Esse modo cria novamente os exemplos e descarta os dados ao encerrar. Para usar a
execução com PostgreSQL, encerre a demonstração antes de iniciar `npm.cmd start`,
pois ambos utilizam a porta 8080 por padrão.

## Inicialização automática do banco

Antes de abrir a porta HTTP, a aplicação conecta ao PostgreSQL e executa as
migrations pendentes da pasta `migrations/`, em ordem numérica.

- Cria `produtos`, `cardapios` e `secoes_cardapio` se ainda não existirem.
- Registra versões e checksums em `schema_migrations` para evitar reaplicação.
- Usa uma transação e um advisory lock para coordenar inicializações simultâneas.
- Em falhas de conexão, SQL ou incompatibilidade de colunas, encerra a inicialização
  sem aceitar requisições e desfaz as alterações da transação.
- Não cria a instância ou o database PostgreSQL: o banco da `DATABASE_URL` deve
  existir e o usuário deve ter permissão para criar tabelas no schema `public`.

Migrations aplicadas não devem ser editadas. Para evoluir a estrutura, adicione
um novo arquivo, como `002_nova_alteracao.sql`. A inicialização não converte
automaticamente tabelas antigas com outra estrutura nem apaga dados existentes.

`cardapios` armazena configurações reutilizáveis com label; `secoes_cardapio`
armazena suas regras. Seleções de produtos e PDFs gerados não têm histórico.

## Produtos

- `GET /produtos`: lista os produtos, com `preco_centavos` e `peso_gramas`.
- `POST /produtos`: recebe `nome`, `descricao` opcional, `preco_centavos` e
  `peso_gramas`. Também aceita `preco` em reais (como `"12,50"`) e `peso` em gramas
  para manter os campos do cadastro inicial. Após o cadastro, redireciona à lista.

Preços e pesos são inteiros positivos no banco. A unicidade de nomes é verificada
na seleção para geração, sem restrição global no cadastro. A comparação ignora
diferenças de caixa e espaços repetidos: dois produtos com o mesmo nome não podem
entrar juntos na seleção, mesmo que tenham preços diferentes.

## Verificação

Execute `npm test` para compilar e validar contratos, agrupamento, geração, APIs,
bootstrap e regras do schema.
Os testes usam PostgreSQL embarcado via PGlite, apenas como dependência de
desenvolvimento. Eles não acessam o banco da `DATABASE_URL` e não exigem Docker.

Para validar a integração com PostgreSQL real, execute `npm run test:postgres`
(ou `npm.cmd run test:postgres`). Ele usa `TEST_DATABASE_URL`, se informada,
ou `DATABASE_URL`, e requer permissão para criar um banco temporário. As tabelas
e os dados da aplicação não são modificados: o teste cria um database exclusivo
e o remove ao terminar. A validação cobre inicializações simultâneas, criação das
tabelas, cadastro por HTTP e persistência após reiniciar o servidor.

Para verificar backup, restauração e reconexão com o Compose local, execute
`npm run test:recovery`. O comando cria dois databases temporários, usa `pg_dump`
e `pg_restore` dentro do contêiner, compara dados/configurações/sequências,
interrompe brevemente o serviço `db` e verifica os health checks e a recuperação.
Os databases e o arquivo de backup temporários são removidos ao terminar.
O teste não modifica as tabelas do catálogo, mas interrompe momentaneamente as
conexões do PostgreSQL local; não o execute contra ambiente compartilhado ou de
produção. O volume de dados não é removido.

## Plano de implementação e aceite

1. **Base TypeScript:** API Express, interface Vite, contratos Zod compartilhados,
   scripts de build e compatibilidade com o bootstrap existente.
2. **Domínio e persistência:** catálogo público, seleção temporária, regras por
   igualdade, ordenação e configurações reutilizáveis com label.
3. **PDF:** preservar o modelo original, incorporar fontes completas, calcular
   quebras e altura e impedir conteúdo que ultrapasse uma página.
4. **Interface:** catálogo, seleção e ordenação, montagem rápida, personalização,
   configurações salvas, prévia do próprio arquivo e download.
5. **Operação e validação:** testes automatizados e PostgreSQL real, inspeção dos
   PDFs renderizados, revisão em navegador, health checks, limites de requisições,
   encerramento controlado, CI e manifesto do Render.

O aceite do MVP exige cadastro e edição, seleção sem nomes repetidos, distribuição
automática sem ambiguidades, reutilização de configuração com outra seleção e
download de PDF legível em uma única página. O acesso é público e os cadastros são
compartilhados. Não há contas nem histórico de arquivos gerados.

## Usando a aplicação

- **Produtos:** cadastre, edite, ative ou desative produtos.
- **Montar cardápio:** selecione até 20 produtos e use a configuração inicial para
  gerar rapidamente. A ordem manual segue a seleção, com controles para ajustar.
- **Conteúdo:** escolha lista livre ou seções e quais campos serão apresentados.
- **Aparência:** escolha fontes, tamanhos, alinhamento e espaçamentos.
- **Seções:** critérios de entrada são combinados por igualdade. Cada produto
  deve corresponder a exatamente uma seção; dentro dela, características iguais
  formam grupos, mesmo quando os produtos não eram adjacentes na seleção.
- **Subtítulos:** todo campo compartilhado exibido deve fazer parte do agrupamento.
  O título da seção é texto fixo, sem classificação implícita dos produtos.
- **Configurações:** salve a apresentação com label e carregue com novos produtos.
  A seleção e o PDF não são persistidos.
- **Prévia:** alterações exigem nova geração; o download usa os mesmos bytes da
  prévia. Caracteres ausentes nas fontes e excesso de conteúdo geram mensagens.

O limite de 20 itens não garante que todo conteúdo caiba. Descrições, subtítulos,
fontes e espaçamentos são medidos antes do desenho. O app não corta itens nem
reduz fontes silenciosamente. A arte mantém o título fixo "Fornada do dia".

## API do MVP

| Método | Rota | Operação |
| --- | --- | --- |
| GET | `/api/modelos` | Modelos, fontes e presets iniciais |
| GET | `/api/produtos` | Catálogo; aceita `q` e `inativos=false` |
| POST | `/api/produtos` | Cadastrar produto |
| PATCH | `/api/produtos/:id` | Editar campos ou situação |
| GET | `/api/configuracoes` | Listar configurações salvas |
| GET | `/api/configuracoes/:id` | Carregar configuração |
| POST | `/api/configuracoes` | Salvar nova configuração |
| PUT | `/api/configuracoes/:id` | Atualizar configuração e seções em transação |
| POST | `/api/geracoes/validar` | Conferir regras e altura |
| POST | `/api/geracoes` | Retornar PDF em memória |
| GET | `/health/live` | Verificar processo |
| GET | `/health/ready` | Verificar prontidão e PostgreSQL |

A geração recebe `{ "produtoIds": [1, 2], "configuracao": { ... } }`. O servidor
consulta os valores atuais no banco. Erros são JSON em `error`, com `code`,
`message` e `details`. As rotas antigas `/produtos` continuam compatíveis.

## Verificação visual

Após o build, `npm run test:render` gera amostras livre e cookies em
`tmp/pdfs/qa`, renderiza PNGs e confere página e texto. Essa pasta é ignorada no
Git. As fontes Baloo 2 são incorporadas integralmente: reduzir o subset dessas
fontes com fontkit fazia algumas letras desaparecerem na renderização.

Os resultados ficam disponíveis para inspeção local; o script também verifica
que o texto foi extraído e que há pixels de texto visível na área útil, evitando
que o problema de fontes seja ocultado por uma extração de texto aparentemente
correta.

## Render

`render.yaml` declara um Web Service Node 24 e PostgreSQL 18 na mesma região.
O Web Service serve a interface compilada e a API, e usa a URL privada do banco.
O manifesto usa planos pagos; revise os planos e a região na criação do Blueprint.

### Serviço existente conectado ao repositório

Se o Web Service já foi criado no Render, configure esse serviço em **Settings**.
O `render.yaml` é a referência; um serviço criado manualmente não recebe suas
configurações apenas porque o arquivo foi enviado ao Git. Não crie outro
Blueprint para o mesmo aplicativo sem planejar a adoção dos recursos existentes.

1. Envie a implementação completa para a branch vinculada. Inclua `src/`,
   `assets/`, `config/`, `controllers/`, `database/`, `migrations/`, `scripts/`,
   testes, configurações de build e os arquivos da raiz. O `.gitignore` mantém
   `.env`, dependências, build e arquivos temporários fora do versionamento.
   Para preparar o serviço antes de disparar o deploy automático, use a mensagem
   de commit com `[skip render]` e depois faça o deploy manual:

   ```powershell
   git status
   git add .
   git commit -m "Prepara MVP para Render [skip render]"
   git push origin main
   ```

2. Crie ou selecione um Render Postgres 18 na mesma região do Web Service.
   Configure no serviço a variável `DATABASE_URL` com a **Internal Database URL**
   desse banco, usando o painel do Render.

3. Em **Settings**, deixe o Root Directory na raiz do repositório e configure:

   | Configuração | Valor |
   | --- | --- |
   | Build Command | `npm ci --include=dev && npm run build && npm prune --omit=dev` |
   | Start Command | `npm start` |
   | Health Check Path | `/health/ready` |
   | `NODE_VERSION` | `24.18.0` |
   | `NODE_ENV` | `production` |
   | `TRUST_PROXY` | `1` |

   Deixe `PORT` sob controle do Render. O endereço local da `DATABASE_URL` e o
   volume do Docker pertencem somente ao desenvolvimento local.

4. Confirme que o workflow de CI passou no repositório. No serviço, use
   **Manual Deploy → Deploy latest commit** e acompanhe os logs. O aplicativo
   executa as migrations no primeiro startup e só então abre a porta HTTP.

5. Verifique a URL HTTPS do serviço e `/health/ready`, que deve responder `200`
   com `database: "ok"`. Cadastre um produto e gere um PDF para conferir o fluxo
   no ambiente hospedado. O banco novo começa sem o catálogo local; a importação
   de dados é uma operação separada.

6. Depois da primeira homologação, habilite o deploy automático após os checks
   do CI passarem, se esse for o fluxo desejado para a branch vinculada.

- Build: `npm ci --include=dev && npm run build && npm prune --omit=dev`.
  As ferramentas de build são instaladas mesmo com `NODE_ENV=production` e
  removidas antes de executar a aplicação publicada.
- Start: `npm start`.
- Health check: `/health/ready`.
- `NODE_ENV=production` e `TRUST_PROXY=1`; confirme a quantidade de proxies no
  ambiente escolhido antes de alterar esse valor.
- Migrations continuam automáticas no startup. Alterações futuras devem ser
  compatíveis com a versão anterior durante uma troca de deploy.
- O workflow do GitHub executa build, testes, PostgreSQL real e renderização de
  amostras. O Blueprint aguarda checks bem-sucedidos para o deploy automático.
- SIGTERM/SIGINT interrompem a aceitação de conexões, aguardam requisições e
  encerram o pool. Falhas de conexões ociosas são registradas sem credenciais.

O repositório prepara a publicação; criar recursos no Render, conectar o GitHub,
selecionar cobrança e conferir HTTPS/recovery no serviço hospedado são etapas de
implantação da conta. O backup e a restauração já foram exercitados no Compose
local; a validação do serviço gerenciado no Render permanece pendente.

## Próximas validações antes de produção

- Homologar no Render com banco próprio e conferir URL privada, SSL, variáveis,
  migrações, health checks, reinícios e troca de versão.
- Executar testes de carga representativos do uso esperado no plano escolhido.
- Concluir a revisão dos fluxos em celular e em diferentes navegadores.
- Validar backup e recuperação do PostgreSQL gerenciado da conta.
- Versionar as alterações e confirmar a execução remota do workflow de CI.

O ambiente local pode permanecer parado entre essas etapas; nenhum serviço
precisa ficar em execução para manter os dados no volume.
