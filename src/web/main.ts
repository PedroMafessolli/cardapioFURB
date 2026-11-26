import './styles.css';
import {
  Configuration, Product, SavedConfiguration, Field, Section, fields, fieldLabels, fonts, fontLabels,
  defaultConfiguration, cookieConfiguration, configurationSchema, currency,
} from '../shared/contracts';

const root = document.querySelector<HTMLDivElement>('#app')!;
const dialogs = document.querySelector<HTMLDivElement>('#dialogs')!;
const toast = document.querySelector<HTMLDivElement>('#toast')!;
const copy = <T>(value: T): T => structuredClone(value);
const html = (value: unknown) => String(value ?? '').replace(/[&<>"']/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[char]!));
const icons: Record<string, string> = {
  menu: '<rect x="5" y="3" width="14" height="18" rx="2"/><path d="M9 8h6M9 12h6M9 16h4"/>',
  box: '<path d="m3 7 9-4 9 4v10l-9 4-9-4V7Zm0 0 9 4 9-4M12 11v10M8 5l9 4"/>',
  layers: '<path d="m3 7 9-4 9 4-9 4-9-4Zm0 5 9 4 9-4M3 17l9 4 9-4"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  search: '<circle cx="10.5" cy="10.5" r="6.5"/><path d="m16 16 5 5"/>',
  download: '<path d="M12 3v12m-5-5 5 5 5-5M4 16v5h16v-5"/>',
  spark: '<path d="m12 3 2.5 6.5L21 12l-6.5 2.5L12 21l-2.5-6.5L3 12l6.5-2.5L12 3Z"/>',
  save: '<path d="M5 3h12l4 4v14H3V3h2Zm2 0v6h10V3M7 21v-8h10v8"/>',
  check: '<path d="m5 12 4 4L19 6"/>',
};
const icon = (name: string) => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${icons[name] || icons.menu}</svg>`;
type Page = 'builder' | 'catalog' | 'presets';
const state = {
  page: 'builder' as Page, tab: 'content', products: [] as Product[], presets: [] as SavedConfiguration[],
  selected: [] as number[], config: copy(defaultConfiguration), configId: undefined as number | undefined,
  search: '', catalogSearch: '', loading: true, generating: false, dirty: true,
  pdf: undefined as Blob | undefined, pdfBytes: undefined as Uint8Array | undefined, pdfUrl: '',
  baseBytes: undefined as Uint8Array | undefined, usedHeight: 0, demo: false,
};
function notify(message: string, details: string[] = [], error = false) {
  toast.className = `toast visible ${error ? 'toast-error' : ''}`;
  toast.innerHTML = `<strong>${html(message)}</strong>${details.length ? `<ul>${details.map(text => `<li>${html(text)}</li>`).join('')}</ul>` : ''}`;
  setTimeout(() => toast.classList.remove('visible'), error ? 11000 : 4500);
}
async function api<T>(url: string, options?: RequestInit): Promise<T> {
  const response = await fetch(url, { ...options, headers: { 'Content-Type': 'application/json', ...options?.headers } });
  const body = await response.json();
  if (!response.ok) {
    const failure = new Error(body.error?.message || 'Não foi possível concluir a operação.') as Error & { details: string[] };
    failure.details = body.error?.details || [];
    throw failure;
  }
  return body as T;
}
function showError(error: unknown) {
  const failure = error as Error & { details?: string[] };
  notify(failure.message || 'Verifique a conexão e tente novamente.', failure.details, true);
}
function markDirty() { state.dirty = true; updatePreviewState(); }
function updatePreviewState() {
  const status = document.querySelector('#preview-status');
  if (status) status.textContent = state.generating ? 'Gerando seu cardápio…' : state.pdf && !state.dirty ? 'Pronto para compartilhar' : state.pdf ? 'Alterações aguardando geração' : 'Seu modelo, pronto para preencher';
  document.querySelectorAll<HTMLButtonElement>('[data-action="download"]').forEach(button => button.disabled = !state.pdf || state.dirty);
}
async function load() {
  try {
    const [products, presets, metadata] = await Promise.all([api<Product[]>('/api/produtos'), api<SavedConfiguration[]>('/api/configuracoes'), api<{ demo: boolean }>('/api/modelos')]);
    state.products = products; state.presets = presets; state.demo = metadata.demo;
    const response = await fetch('/api/modelos/doce_luna/base');
    if (response.ok) state.baseBytes = new Uint8Array(await response.arrayBuffer());
  } catch (error) { showError(error); }
  finally { state.loading = false; render(); }
}
const button = (action: string, text: string, name?: string, extra = '', className = 'button') => `<button class="${className}" data-action="${action}" ${extra}>${name ? icon(name) : ''}${text}</button>`;
function render() {
  const titles = { builder: 'Montar cardápio', catalog: 'Produtos', presets: 'Configurações' };
  root.innerHTML = `
    <aside class="sidebar">
      <a class="brand" href="#" aria-label="Doce Luna, início"><img src="/assets/brand/mascot.png" alt=""/><span>Doce<span>Luna</span></span></a>
      <div class="sidebar-caption">ATELIÊ DE CARDÁPIOS</div>
      <nav aria-label="Navegação principal">${(['builder', 'catalog', 'presets'] as Page[]).map((page, index) => `<button data-page="${page}" class="nav-item ${state.page === page ? 'active' : ''}" ${state.page === page ? 'aria-current="page"' : ''}>${icon(['menu', 'box', 'layers'][index])}<span>${titles[page]}</span>${page === 'catalog' ? `<span class="nav-count">${state.products.length}</span>` : ''}</button>`).join('')}</nav>
      <div class="sidebar-note"><span class="small-flower">✳</span><strong>Feito para a sua fornada.</strong><p>Seus produtos, com a cara da Doce Luna.</p></div>
      <div class="sidebar-bottom">Doce Luna <span>·</span> Catálogo compartilhado</div>
    </aside>
    <div class="workspace">
      <header class="topbar"><div><span class="top-brand">Doce Luna</span><span class="breadcrumb-divider">/</span>${titles[state.page]}</div><span class="top-label">Feito com carinho ${icon('spark')}</span></header>
      ${state.demo ? '<div class="demo-banner">Modo demonstração <span>Produtos e configurações são temporários.</span></div>' : ''}
      <main>
        <div class="page-heading"><div><span class="eyebrow">${state.page === 'builder' ? 'DA SUA COZINHA PARA O PAPEL' : state.page === 'catalog' ? 'O SABOR COMEÇA AQUI' : 'SEU JEITO DE APRESENTAR'}</span><h1>${state.page === 'builder' ? 'Uma nova fornada, um novo cardápio.' : state.page === 'catalog' ? 'Seu catálogo de delícias.' : 'Prontos para a próxima fornada.'}</h1><p>${state.page === 'builder' ? 'Escolha seus produtos. A gente cuida da apresentação.' : state.page === 'catalog' ? 'Cadastre e organize os produtos que fazem parte da sua marca.' : 'Reutilize a apresentação que você já preparou, com novos produtos.'}</p></div>${button('new-product', 'Novo produto', 'plus', '', 'button button-outline')}</div>
        ${state.loading ? '<div class="loading-card">Preparando o ateliê…</div>' : state.page === 'builder' ? builder() : state.page === 'catalog' ? catalog() : presets()}
      </main>
      <footer class="page-footer">Doce Luna <span>Uma apresentação especial para cada receita.</span></footer>
    </div>`;
  if (state.page === 'builder') void drawPreview();
  updatePreviewState();
}
function builder() {
  const count = state.selected.length;
  return `<div class="builder-grid"><div class="editor-column">
    <section class="panel product-panel"><div class="panel-heading"><div class="panel-heading-title">${icon('box')}<h2>O que vai no cardápio?</h2></div><span class="count-pill">${count} de 20 selecionados</span></div>
    <div class="search-wrap">${icon('search')}<input id="builder-search" type="search" placeholder="Buscar um produto pelo nome…" value="${html(state.search)}" aria-label="Buscar produtos para selecionar"/></div>
    <div id="builder-products">${builderProducts()}</div>
    ${count ? `<div class="selection-footer"><span><strong>${count}</strong> ${count === 1 ? 'produto escolhido' : 'produtos escolhidos'}</span><button class="text-button" data-action="clear-selection">Limpar seleção</button></div>` : ''}</section>
    <section class="panel settings-panel"><div class="panel-heading"><div class="panel-heading-title">${icon('layers')}<h2>Do seu jeito</h2></div><span class="subtle">${html(state.config.label)}</span></div>
    <div class="tabs" role="tablist" aria-label="Personalização">${[['content', 'Conteúdo'], ['appearance', 'Aparência'], ['sections', 'Seções']].map(([id, label]) => `<button role="tab" aria-selected="${state.tab === id}" class="tab ${state.tab === id ? 'active' : ''}" data-tab="${id}">${label}</button>`).join('')}</div>
    <div class="settings-content">${state.tab === 'content' ? contentSettings() : state.tab === 'appearance' ? appearanceSettings() : sectionSettings()}</div>
    <div class="settings-footer">${button('save-config', 'Salvar configuração', 'save', '', 'button button-quiet')}<span>Use novamente em outra seleção.</span></div></section>
    </div><aside class="preview-column"><section class="preview-panel"><div class="preview-heading"><h2>Seu cardápio</h2><span class="format-tag">A4 · 1 página</span></div>
    <div class="paper-wrap"><canvas id="pdf-canvas" aria-label="Prévia do cardápio em PDF"></canvas><div id="preview-loading" class="preview-loading">Preparando a prévia…</div></div>
    <div class="preview-caption"><span class="caption-icon">${icon(state.pdf && !state.dirty ? 'check' : 'menu')}</span><span id="preview-status"></span></div>
    <div class="preview-actions">${button('generate', state.generating ? 'Gerando…' : 'Gerar cardápio', 'spark', state.generating || !count ? 'disabled' : '', 'button button-primary button-full')}
    ${button('download', 'Baixar PDF', 'download', !state.pdf || state.dirty ? 'disabled' : '', 'button button-outline button-full')}</div>
    <p class="preview-tip">O arquivo baixado é o mesmo exibido na prévia.</p>
    </section><div class="quick-note">${icon('spark')}<div><strong>Quer ir direto ao ponto?</strong><p>Selecione os produtos e clique em gerar. A configuração inicial já está pronta.</p></div></div></aside></div>`;
}
function builderProducts() {
  const products = state.products.filter(product => product.ativo && product.nome.toLocaleLowerCase('pt-BR').includes(state.search.toLocaleLowerCase('pt-BR')));
  if (!products.length) return `<div class="empty-state"><div class="empty-icon">${icon('box')}</div><h3>${state.products.some(p => p.ativo) ? 'Nenhum produto encontrado' : 'Sua primeira receita começa aqui'}</h3><p>${state.products.some(p => p.ativo) ? 'Experimente buscar por outro nome.' : 'Cadastre um produto para começar a montar o cardápio.'}</p>${!state.products.some(p => p.ativo) ? button('new-product', 'Cadastrar primeiro produto', 'plus', '', 'button button-primary') : ''}</div>`;
  return `<div class="product-options">${products.map(product => {
    const index = state.selected.indexOf(product.id);
    return `<div class="product-option ${index >= 0 ? 'selected' : ''}"><label class="product-choice"><input type="checkbox" data-select="${product.id}" ${index >= 0 ? 'checked' : ''}/><span class="product-info"><strong>${html(product.nome)}</strong><span>${html(product.descricao || 'Feito para adoçar o dia.')}</span></span></label><div class="product-values"><span class="weight">${product.peso_gramas} g</span><strong>${currency(product.preco_centavos)}</strong></div>${index >= 0 && state.config.ordenacao.campo === 'manual' ? `<div class="order-controls"><button data-action="move-product" data-id="${product.id}" data-dir="-1" title="Mover ${html(product.nome)} para cima" aria-label="Mover ${html(product.nome)} para cima" ${index === 0 ? 'disabled' : ''}>Antes</button><button data-action="move-product" data-id="${product.id}" data-dir="1" title="Mover ${html(product.nome)} para baixo" aria-label="Mover ${html(product.nome)} para baixo" ${index === state.selected.length - 1 ? 'disabled' : ''}>Depois</button></div>` : ''}</div>`;
  }).join('')}</div>`;
}
function fieldPicker(selected: readonly string[], context: string, sectionIndex?: number) {
  const available = context === 'subtitle' ? [...fields, 'tituloSecao'] : fields;
  return `<div class="field-options">${available.map(field => `<label class="field-checkbox"><input type="checkbox" data-field="${field}" data-context="${context}" ${sectionIndex === undefined ? '' : `data-section="${sectionIndex}"`} ${selected.includes(field) ? 'checked' : ''}/>${field === 'tituloSecao' ? 'Título da seção' : fieldLabels[field as Field]}</label>`).join('')}</div><div class="field-order">${selected.map((field, index) => `<div class="field-token"><span>${field === 'tituloSecao' ? 'Título da seção' : fieldLabels[field as Field]}</span><button data-action="move-field" data-context="${context}" data-section="${sectionIndex ?? ''}" data-index="${index}" data-dir="-1" aria-label="Mover ${html(field)} para antes" ${index === 0 ? 'disabled' : ''}>Antes</button><button data-action="move-field" data-context="${context}" data-section="${sectionIndex ?? ''}" data-index="${index}" data-dir="1" aria-label="Mover ${html(field)} para depois" ${index === selected.length - 1 ? 'disabled' : ''}>Depois</button></div>`).join('')}</div>`;
}
function contentSettings() {
  return `<div class="preset-shortcuts"><span>Começar com</span><button data-action="builtin" data-preset="free" class="preset-chip">Lista clássica</button><button data-action="builtin" data-preset="cookies" class="preset-chip">Cookies</button></div>
  <div class="mode-options"><label class="mode-option ${state.config.modo === 'livre' ? 'selected' : ''}"><input type="radio" name="mode" value="livre" ${state.config.modo === 'livre' ? 'checked' : ''}/><span><strong>Lista livre</strong><small>Cada produto, com os seus dados.</small></span></label><label class="mode-option ${state.config.modo === 'secoes' ? 'selected' : ''}"><input type="radio" name="mode" value="secoes" ${state.config.modo === 'secoes' ? 'checked' : ''}/><span><strong>Seções automáticas</strong><small>Características iguais, juntas.</small></span></label></div>
  <div class="form-block"><label class="label-title">O que mostrar em cada produto</label><p class="field-help">Marque os campos e ajuste a sequência.</p>${fieldPicker(state.config.camposProduto, 'product')}</div>
  <div class="form-grid"><label class="form-field">Ordenar produtos<select id="sort-field">${[['manual', 'Minha seleção'], ['nome', 'Nome'], ['preco', 'Preço'], ['peso', 'Peso']].map(([id, text]) => `<option value="${id}" ${state.config.ordenacao.campo === id ? 'selected' : ''}>${text}</option>`).join('')}</select></label><label class="form-field">Direção<select id="sort-direction"><option value="asc" ${state.config.ordenacao.direcao === 'asc' ? 'selected' : ''}>Crescente</option><option value="desc" ${state.config.ordenacao.direcao === 'desc' ? 'selected' : ''}>Decrescente</option></select></label></div>`;
}
function fontSelect(property: 'fonte' | 'fonteSubtitulo', label: string) {
  return `<label class="form-field">${label}<select data-style="${property}">${fonts.map(font => `<option value="${font}" ${state.config.estilo[property] === font ? 'selected' : ''}>${fontLabels[font]}</option>`).join('')}</select></label>`;
}
function range(property: 'tamanho' | 'tamanhoDescricao' | 'tamanhoSubtitulo' | 'espacamento', label: string, min: number, max: number) {
  return `<label class="range-field"><span>${label}<output id="output-${property}">${state.config.estilo[property]} pt</output></span><input type="range" min="${min}" max="${max}" step="1" value="${state.config.estilo[property]}" data-style="${property}"/></label>`;
}
function appearanceSettings() {
  return `<div class="appearance-sample"><span>Um toque de Doce Luna</span><strong>Feito com carinho.</strong></div>${fontSelect('fonte', 'Fonte dos produtos')}${range('tamanho', 'Tamanho principal', 12, 24)}${range('tamanhoDescricao', 'Descrição, peso e preço', 10, 18)}
  <div class="form-block"><label class="label-title">Alinhamento</label><div class="segmented">${[['left', 'À esquerda'], ['center', 'Centralizado'], ['right', 'À direita']].map(([value, text]) => `<button data-action="align" data-value="${value}" class="${state.config.estilo.alinhamento === value ? 'active' : ''}" aria-pressed="${state.config.estilo.alinhamento === value}">${text}</button>`).join('')}</div></div>
  ${range('espacamento', 'Espaço entre produtos', 0, 16)}${fontSelect('fonteSubtitulo', 'Fonte dos subtítulos')}${range('tamanhoSubtitulo', 'Tamanho dos subtítulos', 12, 26)}<p class="field-help">O tamanho final é conferido antes de gerar. Todo o conteúdo precisa caber em uma folha.</p>`;
}
function sectionSettings() {
  if (state.config.modo === 'livre') return `<div class="section-intro"><h3>Uma lista ou pequenos grupos?</h3><p>As seções reúnem produtos com características iguais. Escolha o modo agrupado para configurar as regras.</p>${button('enable-sections', 'Usar seções automáticas', 'layers', '', 'button button-outline')}</div>`;
  return `<p class="field-help section-help">Os critérios distribuem os produtos. O agrupamento reúne valores iguais; o título é um texto fixo escolhido por você.</p>${state.config.secoes.map((section, index) => `<article class="section-card"><div class="section-card-heading"><span>Seção ${index + 1}</span><div><button data-action="move-section" data-index="${index}" data-dir="-1" aria-label="Mover seção para cima" ${index === 0 ? 'disabled' : ''}>Antes</button><button data-action="move-section" data-index="${index}" data-dir="1" aria-label="Mover seção para baixo" ${index === state.config.secoes.length - 1 ? 'disabled' : ''}>Depois</button><button data-action="remove-section" data-index="${index}" class="danger-text">Remover</button></div></div>
  <label class="form-field">Título fixo<input maxlength="60" data-section-title="${index}" value="${html(section.titulo)}" placeholder="Ex.: Sem recheio"/></label>
  <div class="label-row"><label class="label-title">Critérios de entrada</label><button class="text-button" data-action="add-filter" data-index="${index}" ${section.filtros.length >= 4 ? 'disabled' : ''}>Adicionar critério</button></div><p class="field-help">Todos os critérios abaixo precisam coincidir.</p>
  ${section.filtros.length ? section.filtros.map((filter, filterIndex) => `<div class="filter-row"><select aria-label="Campo do critério" data-filter-field="${filterIndex}" data-section="${index}">${fields.map(field => `<option value="${field}" ${filter.campo === field ? 'selected' : ''}>${fieldLabels[field]}</option>`).join('')}</select><span>igual a</span><input aria-label="Valor do critério" data-filter-value="${filterIndex}" data-section="${index}" value="${html(filter.campo === 'preco' && typeof filter.valor === 'number' ? (filter.valor / 100).toFixed(2) : filter.valor)}" placeholder="${filter.campo === 'preco' ? 'Preço em reais' : filter.campo === 'peso' ? 'Peso em gramas' : 'Texto'}"/><button data-action="remove-filter" data-index="${filterIndex}" data-section="${index}" aria-label="Remover critério">×</button></div>`).join('') : '<p class="no-filters">Sem critérios: aceita todos os produtos selecionados.</p>'}
  <div class="form-block"><label class="label-title">Agrupar características iguais</label><div class="field-options">${fields.map(field => `<label class="field-checkbox"><input type="checkbox" data-group-field="${field}" data-section="${index}" ${section.agruparPor.includes(field) ? 'checked' : ''}/>${fieldLabels[field]}</label>`).join('')}</div></div>
  <div class="form-block"><label class="label-title">Subtítulo do grupo</label>${fieldPicker(section.camposSubtitulo, 'subtitle', index)}</div></article>`).join('')}
  ${button('add-section', 'Adicionar seção', 'plus', state.config.secoes.length >= 8 ? 'disabled' : '', 'button button-outline button-full')}`;
}
function catalog() {
  return `<section class="panel"><div class="catalog-toolbar"><div><h2>Produtos cadastrados <span class="count-pill">${state.products.length}</span></h2><p class="field-help">Os produtos ativos ficam disponíveis na montagem.</p></div><div class="search-wrap">${icon('search')}<input id="catalog-search" type="search" placeholder="Buscar produto…" value="${html(state.catalogSearch)}" aria-label="Buscar no catálogo"/></div></div><div id="catalog-table">${catalogTable()}</div></section>`;
}
function catalogTable() {
  const products = state.products.filter(product => product.nome.toLocaleLowerCase('pt-BR').includes(state.catalogSearch.toLocaleLowerCase('pt-BR')));
  if (!products.length) return `<div class="empty-state"><div class="empty-icon">${icon('box')}</div><h3>Seu catálogo está esperando uma delícia.</h3><p>Cadastre os produtos que vão aparecer nos seus cardápios.</p>${button('new-product', 'Cadastrar produto', 'plus', '', 'button button-primary')}</div>`;
  return `<div class="table-scroll"><table><thead><tr><th>Produto</th><th>Peso</th><th>Preço</th><th>Situação</th><th><span class="sr-only">Ações</span></th></tr></thead><tbody>${products.map(product => `<tr><td><strong>${html(product.nome)}</strong><span class="table-description">${html(product.descricao || 'Sem descrição')}</span></td><td>${product.peso_gramas} g</td><td class="table-price">${currency(product.preco_centavos)}</td><td><span class="status-tag ${product.ativo ? '' : 'inactive'}">${product.ativo ? 'Ativo' : 'Inativo'}</span></td><td><div class="table-actions"><button class="text-button" data-action="edit-product" data-id="${product.id}">Editar</button><button class="text-button subtle" data-action="toggle-product" data-id="${product.id}">${product.ativo ? 'Desativar' : 'Ativar'}</button></div></td></tr>`).join('')}</tbody></table></div>`;
}
function presets() {
  if (!state.presets.length) return `<section class="panel empty-state large-empty"><div class="empty-icon">${icon('layers')}</div><h2>A sua apresentação favorita, sempre à mão.</h2><p>Personalize um cardápio e salve a configuração com um nome.<br/>Depois, use com outra seleção de produtos.</p>${button('go-builder', 'Personalizar um cardápio', 'menu', '', 'button button-primary')}</section>`;
  return `<div class="preset-grid">${state.presets.map(preset => `<article class="preset-card"><div class="preset-art">${icon(preset.modo === 'livre' ? 'menu' : 'layers')}<span>Doce Luna</span></div><div class="preset-card-body"><span class="eyebrow">${preset.modo === 'livre' ? 'LISTA LIVRE' : 'SEÇÕES AUTOMÁTICAS'}</span><h2>${html(preset.label)}</h2><p>${preset.camposProduto.map(field => fieldLabels[field]).join(' · ')}</p><div class="preset-details"><span>${preset.secoes.length} ${preset.secoes.length === 1 ? 'seção' : 'seções'}</span><span>${new Date(preset.updated_at).toLocaleDateString('pt-BR')}</span></div>${button('load-config', 'Usar configuração', undefined, `data-id="${preset.id}"`, 'button button-outline button-full')}</div></article>`).join('')}</div>`;
}
async function drawPreview() {
  const canvas = document.querySelector<HTMLCanvasElement>('#pdf-canvas');
  const loading = document.querySelector<HTMLElement>('#preview-loading');
  const bytes = state.pdfBytes || state.baseBytes;
  if (!canvas || !bytes) { if (loading) loading.textContent = 'A prévia aparecerá aqui.'; return; }
  try {
    const { renderPdf } = await import('./pdf-preview');
    await renderPdf(bytes, canvas);
    if (canvas.isConnected && loading) loading.hidden = true;
  } catch (error) {
    if (canvas.isConnected && loading) loading.textContent = 'Não foi possível exibir a prévia. O download continua disponível.';
    console.error('preview_failed', error);
  }
}
function setConfig(config: Configuration, id?: number) {
  state.config = copy(config); state.configId = id; state.tab = 'content'; markDirty(); render();
}
function newSection(): Section {
  return { titulo: 'Nova seção', ordem: state.config.secoes.length + 1, filtros: [], agruparPor: ['peso', 'preco'], camposSubtitulo: ['peso', 'tituloSecao', 'preco'] };
}
function move<T>(values: T[], index: number, direction: number) {
  const destination = index + direction;
  if (destination < 0 || destination >= values.length) return;
  [values[index], values[destination]] = [values[destination], values[index]];
}
function openProduct(product?: Product) {
  dialogs.innerHTML = `<dialog id="product-dialog"><form id="product-form" data-id="${product?.id ?? ''}"><div class="dialog-heading"><div><span class="eyebrow">CATÁLOGO DOCE LUNA</span><h2>${product ? 'Editar produto' : 'Uma nova delícia.'}</h2></div><button type="button" data-close aria-label="Fechar">×</button></div><label class="form-field">Nome do produto<input name="nome" required maxlength="100" placeholder="Ex.: Cookie de chocolate" value="${html(product?.nome)}"/></label><label class="form-field">Descrição <span class="optional">opcional</span><textarea name="descricao" maxlength="300" rows="3" placeholder="Conte um pouco sobre essa receita…">${html(product?.descricao)}</textarea></label><div class="form-grid"><label class="form-field">Preço em reais<input name="preco" inputmode="decimal" required placeholder="12,00" value="${product ? (product.preco_centavos / 100).toFixed(2) : ''}"/></label><label class="form-field">Peso em gramas<input name="peso" type="number" min="1" max="1000000" step="1" required placeholder="100" value="${product?.peso_gramas ?? ''}"/></label></div><p class="field-help">O produto ficará disponível para novas montagens.</p><div class="dialog-footer"><button type="button" class="button button-quiet" data-close>Cancelar</button><button type="submit" class="button button-primary">${product ? 'Salvar alterações' : 'Cadastrar produto'}</button></div></form></dialog>`;
  document.querySelector<HTMLDialogElement>('#product-dialog')!.showModal();
}
function openSave() {
  dialogs.innerHTML = `<dialog id="save-dialog"><form id="save-form"><div class="dialog-heading"><div><span class="eyebrow">PARA AS PRÓXIMAS FORNADAS</span><h2>Guarde esse jeito de apresentar.</h2></div><button type="button" data-close aria-label="Fechar">×</button></div><label class="form-field">Nome da configuração<input name="label" required maxlength="80" value="${html(state.config.label)}" placeholder="Ex.: Cookies da semana"/></label><p class="field-help">Serão salvas a aparência, a ordenação e as regras. A seleção de produtos e o PDF não ficam guardados.</p>${state.configId ? '<label class="field-checkbox"><input type="checkbox" name="overwrite" checked/>Atualizar a configuração carregada</label>' : ''}<div class="dialog-footer"><button type="button" class="button button-quiet" data-close>Cancelar</button><button type="submit" class="button button-primary">Salvar configuração</button></div></form></dialog>`;
  document.querySelector<HTMLDialogElement>('#save-dialog')!.showModal();
}
async function generate() {
  if (state.generating || !state.selected.length) return;
  state.generating = true; render();
  try {
    const configuration = configurationSchema.parse(state.config);
    const response = await fetch('/api/geracoes', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ produtoIds: state.selected, configuracao: configuration }) });
    if (!response.ok) {
      const body = await response.json(); const failure = new Error(body.error?.message || 'Não foi possível gerar.') as Error & { details: string[] };
      failure.details = body.error?.details || []; throw failure;
    }
    if (state.pdfUrl) URL.revokeObjectURL(state.pdfUrl);
    state.pdfBytes = new Uint8Array(await response.arrayBuffer());
    state.pdf = new Blob([state.pdfBytes.slice().buffer], { type: 'application/pdf' });
    state.pdfUrl = URL.createObjectURL(state.pdf); state.dirty = false;
    state.usedHeight = Number(response.headers.get('X-Layout-Height') || 0);
    notify('Seu cardápio está pronto para baixar.');
  } catch (error) {
    if (error && typeof error === 'object' && 'issues' in error) notify('Revise a configuração.', (error as { issues: { message: string }[] }).issues.map(issue => issue.message), true);
    else showError(error);
  } finally { state.generating = false; render(); }
}
root.addEventListener('click', async event => {
  const target = (event.target as HTMLElement).closest<HTMLButtonElement>('button');
  if (!target || target.disabled) return;
  if (target.dataset.page) { state.page = target.dataset.page as Page; render(); return; }
  if (target.dataset.tab) { state.tab = target.dataset.tab; render(); return; }
  const action = target.dataset.action;
  const index = Number(target.dataset.index), sectionIndex = Number(target.dataset.section);
  try {
    if (action === 'new-product') openProduct();
    if (action === 'edit-product') openProduct(state.products.find(product => product.id === Number(target.dataset.id)));
    if (action === 'toggle-product') {
      const product = state.products.find(product => product.id === Number(target.dataset.id))!;
      await api(`/api/produtos/${product.id}`, { method: 'PATCH', body: JSON.stringify({ ativo: !product.ativo }) });
      state.products = await api<Product[]>('/api/produtos'); state.selected = state.selected.filter(id => state.products.some(item => item.id === id && item.ativo)); markDirty(); render();
    }
    if (action === 'clear-selection') { state.selected = []; markDirty(); render(); }
    if (action === 'move-product') { move(state.selected, state.selected.indexOf(Number(target.dataset.id)), Number(target.dataset.dir)); markDirty(); render(); }
    if (action === 'builtin') setConfig(target.dataset.preset === 'cookies' ? cookieConfiguration : defaultConfiguration);
    if (action === 'align') { state.config.estilo.alinhamento = target.dataset.value as 'left'; markDirty(); render(); }
    if (action === 'enable-sections') { state.config.modo = 'secoes'; if (!state.config.secoes.length) state.config.secoes.push(newSection()); markDirty(); render(); }
    if (action === 'add-section') { state.config.secoes.push(newSection()); markDirty(); render(); }
    if (action === 'remove-section') { state.config.secoes.splice(index, 1); state.config.secoes.forEach((section, i) => section.ordem = i + 1); markDirty(); render(); }
    if (action === 'move-section') { move(state.config.secoes, index, Number(target.dataset.dir)); state.config.secoes.forEach((section, i) => section.ordem = i + 1); markDirty(); render(); }
    if (action === 'add-filter') { state.config.secoes[index].filtros.push({ campo: 'peso', valor: 100 }); markDirty(); render(); }
    if (action === 'remove-filter') { state.config.secoes[sectionIndex].filtros.splice(index, 1); markDirty(); render(); }
    if (action === 'move-field') { const values = target.dataset.context === 'product' ? state.config.camposProduto : state.config.secoes[sectionIndex].camposSubtitulo; move(values as string[], index, Number(target.dataset.dir)); markDirty(); render(); }
    if (action === 'save-config') openSave();
    if (action === 'load-config') { const config = state.presets.find(preset => preset.id === Number(target.dataset.id))!; const { id, updated_at, ...settings } = config; state.page = 'builder'; setConfig(settings, id); notify(`Configuração “${config.label}” carregada.`); }
    if (action === 'go-builder') { state.page = 'builder'; render(); }
    if (action === 'generate') await generate();
    if (action === 'download' && state.pdfUrl && !state.dirty) { const link = document.createElement('a'); link.href = state.pdfUrl; link.download = 'cardapio-doce-luna.pdf'; link.click(); }
  } catch (error) { showError(error); }
});
root.addEventListener('change', event => {
  const input = event.target as HTMLInputElement;
  if (input.dataset.select) {
    const id = Number(input.dataset.select);
    if (input.checked && state.selected.length >= 20) { input.checked = false; notify('O limite deste modelo é de 20 produtos.', [], true); return; }
    state.selected = input.checked ? [...state.selected, id] : state.selected.filter(value => value !== id); markDirty(); render(); return;
  }
  if (input.name === 'mode') { state.config.modo = input.value as 'livre'; if (input.value === 'secoes' && !state.config.secoes.length) state.config.secoes.push(newSection()); markDirty(); render(); return; }
  if (input.id === 'sort-field') { state.config.ordenacao.campo = input.value as 'nome'; markDirty(); render(); return; }
  if (input.id === 'sort-direction') { state.config.ordenacao.direcao = input.value as 'asc'; markDirty(); return; }
  const sectionIndex = Number(input.dataset.section);
  if (input.dataset.field) {
    const field = input.dataset.field;
    if (input.dataset.context === 'product') state.config.camposProduto = input.checked ? [...state.config.camposProduto, field as Field] : state.config.camposProduto.filter(value => value !== field);
    else {
      const section = state.config.secoes[sectionIndex];
      section.camposSubtitulo = input.checked ? [...section.camposSubtitulo, field as Field] : section.camposSubtitulo.filter(value => value !== field);
      if (input.checked && field !== 'tituloSecao' && !section.agruparPor.includes(field as Field)) section.agruparPor.push(field as Field);
    }
    markDirty(); render(); return;
  }
  if (input.dataset.groupField) { const section = state.config.secoes[sectionIndex]; const field = input.dataset.groupField as Field; section.agruparPor = input.checked ? [...section.agruparPor, field] : section.agruparPor.filter(value => value !== field); markDirty(); return; }
  if (input.dataset.filterField !== undefined) { const filter = state.config.secoes[sectionIndex].filtros[Number(input.dataset.filterField)]; filter.campo = input.value as Field; filter.valor = ['peso', 'preco'].includes(input.value) ? 0 : ''; markDirty(); render(); return; }
  if (input.dataset.style && input.tagName === 'SELECT') { (state.config.estilo as unknown as Record<string, unknown>)[input.dataset.style] = input.value; markDirty(); }
});
root.addEventListener('input', event => {
  const input = event.target as HTMLInputElement;
  if (input.id === 'builder-search') { state.search = input.value; document.querySelector('#builder-products')!.innerHTML = builderProducts(); return; }
  if (input.id === 'catalog-search') { state.catalogSearch = input.value; document.querySelector('#catalog-table')!.innerHTML = catalogTable(); return; }
  if (input.dataset.sectionTitle !== undefined) { state.config.secoes[Number(input.dataset.sectionTitle)].titulo = input.value; markDirty(); return; }
  if (input.dataset.filterValue !== undefined) { const filter = state.config.secoes[Number(input.dataset.section)].filtros[Number(input.dataset.filterValue)]; filter.valor = filter.campo === 'preco' ? Math.round(Number(input.value.replace(',', '.')) * 100) : filter.campo === 'peso' ? Number(input.value) : input.value; markDirty(); return; }
  if (input.dataset.style && input.type === 'range') { (state.config.estilo as unknown as Record<string, unknown>)[input.dataset.style] = Number(input.value); const output = document.querySelector(`#output-${input.dataset.style}`); if (output) output.textContent = `${input.value} pt`; markDirty(); }
});
dialogs.addEventListener('click', event => { if ((event.target as HTMLElement).closest('[data-close]')) dialogs.querySelector('dialog')?.close(); });
dialogs.addEventListener('submit', async event => {
  event.preventDefault();
  const form = event.target as HTMLFormElement;
  const data = new FormData(form);
  const submit = form.querySelector<HTMLButtonElement>('[type="submit"]')!; submit.disabled = true;
  try {
    if (form.id === 'product-form') {
      const price = String(data.get('preco')).trim().match(/^(\d+)(?:[.,](\d{1,2}))?$/);
      if (!price) throw new Error('Informe o preço com até duas casas decimais.');
      const id = form.dataset.id;
      await api(`/api/produtos${id ? `/${id}` : ''}`, { method: id ? 'PATCH' : 'POST', body: JSON.stringify({
        nome: data.get('nome'), descricao: data.get('descricao'), preco_centavos: Number(price[1]) * 100 + Number((price[2] || '').padEnd(2, '0')), peso_gramas: Number(data.get('peso')),
      }) });
      state.products = await api<Product[]>('/api/produtos'); markDirty(); notify(id ? 'Produto atualizado.' : 'Produto cadastrado com carinho.');
    } else {
      const config = configurationSchema.parse({ ...state.config, label: data.get('label') });
      const id = data.get('overwrite') ? state.configId : undefined;
      const saved = await api<SavedConfiguration>(`/api/configuracoes${id ? `/${id}` : ''}`, { method: id ? 'PUT' : 'POST', body: JSON.stringify(config) });
      const { id: savedId, updated_at, ...settings } = saved;
      state.config = settings; state.configId = savedId; state.presets = await api<SavedConfiguration[]>('/api/configuracoes'); notify('Configuração salva para as próximas fornadas.');
    }
    dialogs.querySelector('dialog')?.close(); render();
  } catch (error) {
    if (error && typeof error === 'object' && 'issues' in error) notify('Revise a configuração.', (error as { issues: { message: string }[] }).issues.map(issue => issue.message), true);
    else showError(error);
  } finally { submit.disabled = false; }
});
render(); void load();
