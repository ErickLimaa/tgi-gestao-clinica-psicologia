# Plano do frontend

Sistema de Gestão para Clínicas de Psicologia (TGI) · Versão 1 · 05/10/2026

O backend está completo, com todas as funcionalidades das Etapas 1 a 11. Este
plano organiza o frontend do mesmo jeito que o backend foi organizado: decisões
registradas, bibliotecas propostas antes de entrar, uma etapa por vez e testes
em cada etapa.

Marcações: **[REQUISITO]** já definido; **[SUGESTÃO]** proposta; **[DECISÃO
NECESSÁRIA]** precisa de aprovação; **[IMPLEMENTAÇÃO]** pode ser feito sem nova
decisão.

---

## 1. Decisões aprovadas (05/10/2026)

**[REQUISITO]** React no frontend, definido desde o artigo inicial.

- **F-1. TypeScript.** A API tem dezenas de rotas, e os tipos fazem o editor
  apontar na hora um campo com nome errado.
- **F-2. MUI (Material UI)** para os componentes visuais: tabelas, formulários,
  botões, diálogos e seletor de datas, no estilo Material Design.
- **F-3. FullCalendar** para a agenda, só com as visões gratuitas (dia, semana
  e mês, licença MIT). As visões pagas de linha do tempo não serão usadas.
- **F-4. Token do login no `sessionStorage`.** Sobrevive ao F5 e some ao fechar
  a aba. Nenhum outro dado vai para o armazenamento do navegador.
  *Ajustada em 05/10/2026 (seção 8): o "Lembrar meu e-mail" guarda só o e-mail
  no `localStorage`. O token continua só no `sessionStorage`.*

---

## 2. Bibliotecas

### 2.1 Já decididas

| Biblioteca | Para quê |
|---|---|
| `react`, `react-dom` | a base |
| `typescript` | F-1 |
| `@mui/material` e o que ele exige (`@emotion/react`, `@emotion/styled`) | F-2 |
| `@fullcalendar/react` e as visões `daygrid`, `timegrid` e `interaction` | F-3 |

### 2.2 Propostas e aprovadas pelo Erick (05/10/2026)

As quatro abaixo foram aprovadas. Cada uma com o problema que resolve,
vantagens, desvantagens e se é necessária ou opcional.

| # | Biblioteca | Problema que resolve | Vantagens | Desvantagens | Classificação |
|---|---|---|---|---|---|
| L1 | `vite` | criar, rodar e empacotar o projeto React | padrão atual, rápido, recomendado pela própria documentação do React | nenhuma relevante | **Necessária** (algum empacotador é obrigatório) |
| L2 | `react-router` | navegar entre telas com endereço próprio (`/agenda`, `/pacientes/:id`) e proteger telas por perfil | padrão de fato em React; F5 continua na mesma tela | um conceito a mais | **Necessária** para um sistema com várias telas |
| L3 | `@mui/x-date-pickers` + `dayjs` | escolher datas e horários nos formulários, no fuso da clínica | seletor pronto e no mesmo visual do MUI; `dayjs` é pequeno | duas dependências | **Recomendada** (a alternativa é o campo de data do navegador, que varia entre navegadores) |
| L4 | `vitest` + `@testing-library/react` (só para desenvolvimento) | testar componentes e a camada de acesso à API | integrado ao Vite; mesmo papel do `pytest` no backend | testes de tela são mais lentos de escrever | **Recomendada**, para manter a regra de cada etapa ter testes |

### 2.3 Aprovadas na Etapa F1 (05/10/2026)

| # | Biblioteca | Problema que resolve | Classificação |
|---|---|---|---|
| L5 | `@mui/icons-material` | ícones no mesmo visual do MUI (menu, sair e os das próximas telas) | aprovada desde já, em vez de desenhar os ícones à mão, porque as próximas etapas vão precisar de muitos |
| L6 | `@vitejs/plugin-react` (desenvolvimento) | plugin oficial do Vite para React: JSX e recarga rápida das telas | **Necessária** |
| L7 | `@types/react`, `@types/react-dom` (desenvolvimento) | tipos do React para o TypeScript conferir os componentes (F-1) | **Necessária** |
| L8 | `@testing-library/dom`, `jsdom` (desenvolvimento) | dependência obrigatória do `@testing-library/react` e o navegador simulado dos testes | **Necessária** para a L4 |

Também decidido na F1: fuso fixo `America/Sao_Paulo` em
`src/utilitarios/datas.ts` (nenhuma rota informa o fuso) e fonte do sistema no
tema, sem pacote de fonte nem chamada externa.

**Não recomendadas agora:**

| Biblioteca | Motivo |
|---|---|
| `axios` | o `fetch` do navegador basta; uma função própria trata token, erros e o formato `{"detalhe"}` |
| `@tanstack/react-query`, Redux e similares | gerenciamento de estado e cache que o projeto não precisa; um gancho (hook) simples por tela basta |
| `react-hook-form`, `formik` | os formulários são pequenos; o estado do próprio React basta |
| Playwright, Cypress | testes de ponta a ponta no navegador ficam para a Etapa 12, se houver tempo |

---

## 3. Regras para o frontend

Valem para todas as etapas e vão para o `CLAUDE.md`, numa seção nova.

1. **O backend é a fonte da verdade.** A tela não reimplementa regra de
   negócio: valida o básico para ajudar o usuário (campo obrigatório, formato) e
   mostra a mensagem que o backend devolver.
2. **Erros:** toda resposta de erro vem no formato da regra 11
   (`{"detalhe": ..., "erros": [{"campo", "mensagem"}]}`). A tela mostra o
   `detalhe` e destaca o campo pelo nome. Nunca mostra texto técnico em inglês.
3. **401:** apaga o token e volta para o login com a mensagem "Sua sessão
   expirou. Entre novamente.". Nas telas clínicas, abre o diálogo de reentrada (DF4-3).
   O token é renovado enquanto há uso e sai por inatividade (DF4-6, revisão da D2).
4. **Controle otimista:** toda edição envia o `atualizado_em` lido. No 409,
   a tela avisa que outra pessoa alterou o registro e recarrega os dados.
5. **Permissões:** o menu e os botões aparecem conforme o perfil e o
   `acesso_administrativo`, mas isso é só conveniência. Quem garante é o backend.
6. **Dado clínico:** nunca vai para `console.log`, para a URL, para o
   `sessionStorage` nem para mensagens de erro. Só aparece na tela do
   psicólogo responsável.
7. **Nenhum segredo no frontend.** O endereço da API vem de uma variável
   (`VITE_API_URL`). Chave do Groq, segredo do Google e qualquer outra chave
   ficam só no backend.
8. **Datas** aparecem no fuso e no formato brasileiro (`dd/mm/aaaa`, 24 horas).
   Dinheiro aparece como `R$ 1.234,56`, a partir do valor em texto que a API
   devolve, sem converter para número de ponto flutuante.
9. **Tipos:** os tipos TypeScript das respostas seguem os schemas da API, e o
   nome dos campos é o mesmo do backend.

---

## 4. Telas

| Tela | Quem acessa | Rotas do backend usadas |
|---|---|---|
| Login | todos | `auth/login` |
| Agenda (calendário) | psicólogo, secretária, administrador (D-E6-5) | agendamentos, recorrentes, transições, sugestão de cobrança |
| Pacientes (lista, cadastro, detalhe, responsáveis) | todos | pacientes, responsáveis |
| Prontuário e sessões | só o psicólogo responsável | prontuários, sessões, adendos |
| Financeiro (cobranças e pagamentos) | secretária e psicólogo (D-E8-2) | cobranças, pagamentos |
| Minha configuração e horários | psicólogo | configuração, horários |
| Integração com o Google | psicólogo | integrações |
| Assistente | psicólogo (V11) | ia |
| Usuários | acesso administrativo | usuários |
| Auditoria | acesso administrativo | auditoria |

O menu lateral mostra só as telas do perfil de quem entrou.

---

## 5. Etapas do frontend

Cada etapa tem especificação própria, plano do agent antes do código, testes e
commit, como no backend.

| Etapa | Conteúdo |
|---|---|
| **F1** (concluída) | Base: projeto Vite com TypeScript, MUI com tema e português, roteamento, camada de acesso à API (token, erros, 401), login, layout com menu por perfil e tela inicial |
| **RS** (concluída) | Recuperação de senha por e-mail, no backend e no frontend: telas `/esqueci-senha` e `/redefinir-senha` (`docs/ETAPA_RECUPERACAO_SENHA.md`) |
| **F2** (concluída) | Pacientes e responsáveis: lista com busca, cadastro, detalhe, edição, desativar e reativar, e responsáveis legais (`docs/ETAPA_F2.md`; decisões na seção 9) |
| **F3** (concluída) | Agenda: calendário, criar, editar, recorrência, remarcar arrastando e transições, inclusive a decisão de cobrança com a sugestão; divisão do pacote por tela (`docs/ETAPA_F3.md`; decisões na seção 10) |
| **F3.1** (concluída) | Ajustes da agenda: novo visual, dias sem grade ocultos e escolha de data e depois de horário livre (`docs/ETAPA_F3_1.md`; decisões na seção 11) |
| **F4** (concluída) | Prontuário, sessões, adendos, encerramento e reabertura; as cinco sugestões do `SUGESTOES.md`; sessão por inatividade (`docs/ETAPA_F4.md`; decisões na seção 12) |
| **F5** (concluída) | Financeiro: lista com filtros e totais, detalhe da cobrança com pagamentos e ações, atalhos na agenda, no paciente e na tela inicial (`docs/ETAPA_F5.md`; decisões na seção 13) |
| **F6** (concluída) | Configurações (atendimento, grade de horários e Google), Minha conta, usuários com senha provisória e auditoria (`docs/ETAPA_F6.md`; decisões na seção 14) |
| **F7** (concluída) | Assistente de IA, com menção `@`, pseudonimização, aprovação de sugestões e o cartão da tela inicial (`docs/ETAPA_F7.md`; decisões na seção 15) |
| **F8** (concluída) | Ajustes visuais (largura, colunas, botões, menus, telefone e cadastro sem preenchimento automático) e do assistente (nome sem `@` recusado, "Agendar" nos horários livres e exemplos), e os atendimentos por mês no paciente (`docs/ETAPA_F8.md`; decisões na seção 16) |
| **F8.1** (concluída) | Ajuste visual pelos mockups: texto maior, fundo cinza com cartões brancos, indicadores na tela inicial, assistente em cartão, botões no rodapé dos formulários e menu com o item ativo marcado (decisões na seção 17) |

A ordem segue a dependência das telas e deixa a IA por último, porque ela usa a
agenda pronta para aprovar sugestões.

**Na F6:** o callback do Google, que devolvia JSON, passou a redirecionar para a
tela de configurações, como previsto na Etapa 10 (seção 14).

---

## 6. Ambiente

- **Node.js**, versão LTS atual, instalado a partir do site oficial. Conferir
  com `node --version` e `npm --version`.
- O projeto fica na pasta `frontend/`, na raiz do repositório, ao lado de
  `backend/`.
- Em desenvolvimento, o frontend roda em `http://localhost:5173` e o backend em
  `http://localhost:8000`. O `CORS_ORIGENS` do `.env` do backend precisa incluir
  `http://localhost:5173`.
- O `.env` do frontend tem só o `VITE_API_URL`, que não é segredo. Mesmo assim,
  segue a regra do projeto: o `.env` não vai para o repositório, e existe um
  `.env.example`.

---

## 7. Fora do frontend

- Dados de demonstração (Etapa 12): podem ser feitos a qualquer momento, e
  ajudam nos prints do artigo.
- Publicação no servidor Linux (Etapa 13).

---

## 8. Identidade visual

Aprovada pelo Erick em 05/10/2026.

- **Nome:** MindCare.
- **Slogan:** "Gestão Inteligente para Clínicas de Psicologia".
- **Cores:** `#28958A` (principal) e `#101D2B` (texto escuro).
- **Cor acessível:** `#207A71`, versão escura da principal, no fundo dos
  botões e em todo texto branco sobre a cor. Motivo: o branco sobre `#28958A`
  tem contraste de cerca de 3,6:1, abaixo dos 4,5:1 que a recomendação de
  acessibilidade (WCAG AA) pede para texto de tamanho normal; sobre `#207A71`,
  tem 5,1:1. O `#28958A` continua como cor da marca nos destaques e nos fundos
  claros. Aprovada pelo Erick em 05/10/2026.
- **Onde ficam:** nome, slogan, as três cores, o logo e o ícone ficam só em
  `frontend/src/marca.ts`.
- **Logo e ícone:** recortados do banner do TGI-1, em versões comprimidas
  (`mindcare_logo.png` e `mindcare_icone.png`, em `frontend/src/assets/`). O
  ícone também é o favicon. O slogan já está desenhado no logo, e por isso
  aparece na tela só no texto alternativo da imagem, sem repetir a frase.
- **Tela de login:** segue o protótipo do banner, em duas colunas. À esquerda,
  o logo, o slogan, o texto de apresentação e quatro destaques com ícone
  (agenda integrada, prontuário eletrônico, controle financeiro e assistente
  IA). À direita, o formulário de login, com o aviso de proteção de dados pela
  LGPD no rodapé. Em tela estreita, só o formulário, com o logo no topo.

**Alterações em relação ao protótipo, aprovadas pelo Erick** (as duas foram
revistas logo depois; ver "Revisão da tela de login", abaixo):

1. **"Lembrar meu acesso" retirado**, porque contraria a F-4: o token fica no
   `sessionStorage` e some ao fechar a aba.
2. **"Esqueci minha senha" trocado pelo texto "Esqueceu a senha? Procure o
   administrador da clínica."**, sem link, porque o backend não tem
   recuperação de senha.

**Revisão da tela de login, aprovada pelo Erick (05/10/2026, antes do commit da F1):**

1. **"Lembrar meu e-mail"**, à esquerda, na mesma linha do link "Esqueci minha
   senha", entre o campo de senha e o botão "Entrar", como no protótipo.
   Guarda **só o e-mail**: marcada, depois de um login bem-sucedido, grava o
   e-mail no `localStorage`, na chave `clinica.email`; desmarcada, apaga a
   chave. Ao abrir o login com e-mail guardado, o campo vem preenchido e a
   caixa, marcada. A senha e o token nunca vão para o `localStorage`, e o token
   continua no `sessionStorage` (F-4).
2. **A senha fica a cargo do gerenciador de senhas do navegador.** Os campos
   usam `autocomplete="username"` e `autocomplete="current-password"`, para o
   navegador oferecer salvar a senha.
3. **"Esqueci minha senha" passa a ter recuperação por e-mail, na etapa RS**,
   logo depois da F1. Até lá, o link leva à tela provisória `/esqueci-senha`,
   com o texto "A recuperação de senha por e-mail está em preparação." e um
   botão para voltar ao login. O texto "Esqueceu a senha? Procure o
   administrador da clínica." foi retirado.
   *Concluída na etapa RS: a tela provisória deu lugar ao pedido do link, e o
   link do e-mail abre `/redefinir-senha`, com o token no fragmento (`#token=`).*

---

## 9. Decisões da Etapa F2 (pacientes e responsáveis)

Aprovadas pelo Erick em 06/10/2026. Especificação em `docs/ETAPA_F2.md`. Nenhuma
biblioteca nova e nenhuma mudança no backend.

- **DF2-1. Cadastro e edição em página própria**, e não em diálogo:
  `/pacientes/novo` e `/pacientes/:id/editar`, com o mesmo componente
  (`TelaFormularioPaciente`). O formulário é longo e, para menor de idade,
  inclui os responsáveis. Uma página tem endereço, funciona no F5 e cabe melhor
  em tela estreita. Na edição, os responsáveis ficam no detalhe, que tem rotas
  próprias.
- **DF2-2. Busca sem botão, com atraso de digitação.** A lista consulta a API
  400 ms depois que a pessoa para de digitar (`useValorComAtraso`, em
  `src/utilitarios/atraso.ts`, com `setTimeout`) e cancela a consulta anterior
  com `AbortController`. A busca e o filtro ficam só no estado da tela, nunca
  no endereço do navegador, porque nome e CPF são dados pessoais.
- **DF2-3. A lista não mostra CPF.** Mostra nome, data de nascimento com
  idade, telefone e situação. O CPF aparece só no detalhe, formatado. A busca
  por CPF continua funcionando. É a minimização da LGPD: a lista fica aberta
  na recepção.
- **DF2-4. Nome social em primeiro plano.** Com `nome_social`, a lista e o
  cabeçalho do detalhe mostram o nome social em destaque e o nome completo
  menor, logo abaixo (`NomePaciente`).
- **DF2-5. O 409 é diferenciado no frontend.** O backend devolve o mesmo
  `Conflito`, só com `detalhe`, para o controle otimista e para o CPF
  repetido. No 409 da edição, a tela relê o registro e compara o
  `atualizado_em`: se mudou, é o controle otimista, e a tela recarrega os
  dados com "Outra pessoa alterou este cadastro. Os dados foram
  recarregados."; se não mudou, é outro conflito, e a tela mostra só o
  `detalhe`, mantendo o que a pessoa digitou. O diálogo do responsável faz o
  mesmo, relendo o paciente, com "Outra pessoa alterou este responsável. Os
  dados foram recarregados.". Não depende do texto da mensagem.
- **DF2-6. Rotas internas fora do menu.** O tipo `Tela`, em
  `src/layout/telas.tsx`, tem o campo opcional `menu: false`. A rota continua
  protegida pela `RotaProtegida`, mas não aparece no menu. "Pacientes" fica
  destacado no menu também nas rotas internas.
- **DF2-7. Pasta `src/componentes/`** para componentes visuais genéricos,
  usados por mais de uma tela. Começa com o `DialogoConfirmacao`.
- **DF2-8. Ponto no valor só como separador de milhar bem formado**
  (`1.234,56`). Nos demais casos, como `150.50`, a tela recusa com "Use
  vírgula para separar os centavos.", em vez de adivinhar.

**Componentes e utilitários compartilhados criados na F2:**

| Onde | O quê |
|---|---|
| `src/componentes/DialogoConfirmacao.tsx` | Diálogo de confirmação, com o erro do backend dentro dele |
| `src/api/errosDeCampo.ts` | `errosPorCampo(erro, prefixo?)`: distribui os `erros` do 422 pelos campos; com o prefixo `responsaveis.0.`, os de um item da lista |
| `src/utilitarios/cpf.ts` | Máscara na digitação, só dígitos para a API e formatação na exibição |
| `src/utilitarios/dinheiro.ts` | `valorParaApi` (`"1.234,56"` vira `"1234.56"`, só com texto, até `99.999.999,99`) e `valorParaCampo` |
| `src/utilitarios/datas.ts` | `hojeNaClinica`, `idadeEm`, `idadeHoje` e `dataParaApi` |
| `src/utilitarios/atraso.ts` | `useValorComAtraso`, para as buscas |

**Outros pontos da implementação:**

- A edição envia todos os campos, com `null` nos opcionais vazios, e não só os
  que mudaram.
- A mensagem de sucesso ("Paciente cadastrado.", "Cadastro atualizado.") vai
  para o detalhe no `state` da navegação, que não entra no endereço, e sai do
  histórico logo depois de lida.
- O erro de campo dentro da lista de responsáveis chega como
  `responsaveis.0.nome`, porque o tratador do backend junta o caminho com
  ponto.
- Nos testes, o `findBy` do Testing Library espera até 5 s
  (`src/testes/preparacao.ts`), porque a primeira renderização de uma tela com
  tabela e seletor de data passa de 1 s com a suíte inteira em paralelo.

**Limitação registrada para a Etapa 13:** a busca vai para a API como
parâmetro de consulta, e o log de acesso do servidor grava o endereço
completo, com o nome ou o CPF buscado. Em desenvolvimento, o log fica só na
máquina. Na publicação, desligar o log de acesso ou não gravar o parâmetro de
busca.

---

## 10. Decisões da Etapa F3 (agenda)

Aprovadas pelo Erick em 06/10/2026. Especificação em `docs/ETAPA_F3.md`. Entraram os
cinco pacotes do FullCalendar, aprovados na F-3, e duas mudanças pequenas no backend
(DF3-6 e DF3-7, versão `0.16.0`).

- **DF3-1. Fuso sem plugin.** O FullCalendar roda com `timeZone="UTC"` e recebe a
  "hora de relógio" de São Paulo, sem deslocamento: mostra os números como vieram,
  em qualquer computador. Na volta, a hora de relógio é lida no fuso da clínica e vai
  à API com o deslocamento. O "agora" do calendário também vem em hora de relógio.
  As funções ficam em `src/utilitarios/relogio.ts`, testadas com o ambiente em UTC.
  Os seletores de data e hora do formulário recebem `timezone="America/Sao_Paulo"`.
- **DF3-2. Uma agenda por vez.** O psicólogo vê a própria. A secretária e o
  administrador escolhem o psicólogo num seletor; a escolha fica só no estado da tela.
- **DF3-3. Remarcar arrastando, com confirmação** (decisão do Erick, 06/10/2026). Ao
  soltar, um diálogo mostra "De" e "Para" e só então envia o `PATCH` com início, fim
  (mesma duração) e `atualizado_em`. Cancelar, ou qualquer erro, devolve o evento ao
  lugar. Sem redimensionar pela borda. Arrastar só para quem edita aquele agendamento,
  em `agendado` ou `confirmado` e no futuro. O 409 segue a DF2-5.
- **DF3-4. Cancelados escondidos por padrão,** com a caixa "Mostrar cancelados".
- **DF3-5. Divisão do pacote por tela,** com `React.lazy` e `Suspense`. O FullCalendar
  fica só no pedaço da agenda (conferido no `src/pacote.test.ts` e no `npm run build`).
- **DF3-6. Nome do paciente só na listagem** do backend (`SQL_LISTAR` e
  `AgendamentoListado`), sem tocar no `COLUNAS` nem na IA.
- **DF3-7. `GET /api/usuarios/psicologos`,** só `id` e `nome` de psicólogos ativos, para
  qualquer usuário logado.
- **DF3-8. FullCalendar 6.1.21,** fixo nos cinco pacotes (`@fullcalendar/react`,
  `core`, `daygrid`, `timegrid` e `interaction`). A 7.1.1 saiu no próprio dia 06/10 e
  exige duas bibliotecas novas (`temporal-polyfill` e `@full-ui/headless-calendar`).
  A 6.1.21 traz, dentro do `@fullcalendar/core`, o `preact` como dependência interna;
  nenhum código do projeto o importa.
- **DF3-9. Psicólogo com `acesso_administrativo` vê o seletor,** começando na própria
  agenda, e, na agenda de outro, tem os botões da secretária (D-E6-7). Realizado, falta
  e cancelamento pelo paciente continuam só do psicólogo do atendimento.
- **DF3-10. Cores dos status,** sempre com o texto junto (no detalhe e no rótulo
  acessível do evento): Agendado `#207A71`, Confirmado `#1565C0`, Realizado `#5F7A76`
  e Falta `#B85C00`, com texto branco a pelo menos 4,5:1; cancelados em cinza claro
  `#F1F3F4`, com borda tracejada e texto escuro.

**Onde ficam:**

| Onde | O quê |
|---|---|
| `src/utilitarios/relogio.ts` | Conversão da DF3-1 |
| `src/componentes/CampoBuscaPaciente.tsx` | Busca de paciente ativo com sugestões, sem CPF, para a agenda, o financeiro e o assistente |
| `src/telas/agenda/status.ts` | Rótulos e cores dos status |
| `src/telas/agenda/permissoesAgenda.ts` | A matriz de botões e quem arrasta, em funções puras |
| `src/telas/agenda/eventos.ts` | Agendamento para evento, grade para expediente, faixa de horas e o arraste |
| `src/telas/agenda/sugestao.ts` e `recorrencia.ts` | Motivo da sugestão de cobrança e quantidade de ocorrências da série |
| `src/api/agenda.ts`, `usuarios.ts` e `configuracao.ts` | As rotas usadas pela agenda |

**Outros pontos da implementação:**

- **Seleção e arraste:** só dentro da grade (`selectConstraint` e `eventConstraint`
  em `businessHours`) e no futuro. No mês, clicar num dia abre o dia. É ajuda; quem
  recusa é o backend.
- **Motivo da sugestão:** montado na tela a partir dos campos da sugestão, como "A
  configuração prevê cobrança de falta." ou "Cancelamento com menos de 24 horas de
  antecedência.". Sem configuração: "O psicólogo não tem configuração de
  atendimento.".
- **Valor no realizado:** pré-preenchido com o `valor_sugerido` da mesma rota de
  sugestão.
- **Aviso do Google:** só quando alguma resposta traz `falhou`, inclusive numa
  ocorrência da série.
- O `DialogoConfirmacao` ganhou o modo `somenteFechar`, usado depois do erro no
  arraste, quando o evento já voltou ao lugar.
- **Testes:** cada teste tem até 30 s (`testTimeout` no `vite.config.ts`), porque os
  de tela são lentos no jsdom com a suíte em paralelo. Os testes esperam a tela
  aparecer, já que ela é carregada sob demanda, e acham os eventos do calendário pelo
  `aria-label`, com seletor, porque a busca por papel é lenta com a grade inteira. O
  arraste de verdade não roda no jsdom: a lógica é testada pelo `remarcacaoDoArraste`
  e pelo `DialogoRemarcar`.

**Em aberto, para decisão do Erick:** operações sobre a série inteira (cancelar esta e
as próximas) e redimensionar o evento pela borda.

---

## 11. Decisões da Etapa F3.1 (ajustes da agenda)

Aprovadas pelo Erick em 07/10/2026, a partir do teste manual da F3. Especificação em
`docs/ETAPA_F3_1.md`, com os desenhos `docs/mockup_agenda_semana.png` e
`docs/mockup_novo_agendamento.png`. Nenhuma biblioteca nova e nenhuma regra de negócio
nova. No backend, só a rota de horários livres (versão `0.17.0`).

- **DF3.1-1. Novo visual da agenda.**
  - Linhas de 44 px por meia hora, com a meia hora tracejada.
  - Cartão claro na cor do status, com a faixa de 4 px à esquerda na cor do status;
    nome do paciente em negrito (nome social em destaque); na segunda linha, o ícone
    da modalidade e o horário; em eventos de uma hora ou mais, uma terceira linha com
    o status. Cancelados, quando exibidos: sem fundo e com borda tracejada.
  - **Todo texto do cartão em `#101D2B`**, inclusive o status. No desenho, o status
    aparece escrito na cor do status, mas essa combinação não passa dos 4,5:1 sobre o
    fundo claro (cerca de 4,46:1 no agendado). A cor fica só na faixa e na legenda
    (decisão do Erick, 07/10/2026).
  - Fundos claros: agendado `#E3F2F0`, confirmado `#E3EEFA`, realizado `#ECF0EF` e falta
    `#FBEEDF`. Dia de hoje em `#E6F4F2`, com o número num círculo `#207A71`.
  - Legenda das cores acima do calendário; o cancelado aparece como "Cancelado
    (oculto)" com a caixa desmarcada.
  - Cabeçalho próprio, com componentes do MUI (`CabecalhoAgenda.tsx`): setas, "Hoje",
    o título e o grupo Dia, Semana e Mês, pela API do calendário. O cabeçalho do
    FullCalendar fica desligado.
  - Título por extenso (`titulo.ts`): "5 a 9 de outubro de 2026" na semana, do
    primeiro ao último dia visível; "quarta-feira, 7 de outubro de 2026" no dia;
    "outubro de 2026" no mês. Colunas "seg 5".
  - O `tema.test.ts` confere o contraste de todas as combinações de texto e fundo.
- **DF3.1-2. Dias sem grade ocultos** na semana e no mês (`diasOcultos.ts`), com o
  `hiddenDays` do FullCalendar. Um dia sem grade com agendamento à vista no período
  aparece. Sem grade nenhuma, todos os dias aparecem. A busca usa o período inteiro da
  visão, e não só os dias visíveis, para achar o agendamento num dia oculto.
- **DF3.1-3. Escolher a data e depois o horário livre** (`EscolhaDeHorario.tsx`).
  - `DateCalendar` com dias passados e sem grade desativados (os sem grade, riscados).
  - Os inícios vêm da rota `GET /api/usuarios/{id}/horarios-livres`, o mesmo cálculo do
    assistente: de 30 em 30 minutos, em :00 e :30, só onde a sessão inteira cabe num
    intervalo livre, separados em Manhã, Tarde e Noite (`horariosOferecidos.ts`).
  - "Termina às 15:00 (60 min)": "alterar" mostra um `TimeField` para o fim, e o novo
    fim define a duração em uso; a lista é recalculada com ela. Um início que deixa de
    caber passa para "Outro horário".
  - "Outro horário": `TimeField` para um início exato, fora dos botões.
  - Na edição, o intervalo atual do agendamento volta para os livres, sem atravessar a
    divisa entre blocos (D-E6-1), e aparece marcado.
  - O clique num horário do calendário abre com a data e o horário: marcado, se estiver
    na lista; em "Outro horário", se não estiver.
  - Modalidade em dois botões; "Repetir" no rodapé, à esquerda, como na F3.

**Outros pontos da implementação:**

- Os seletores de hora usam a hora de relógio da clínica como UTC (`timezone="UTC"`),
  para os números não mudarem com o fuso do computador (DF3-1).
- Sem configuração de atendimento, a lista usa passos de 30 minutos e pede o fim.
- Nos testes, o `simularApi` passa o endereço às respostas que são funções, para a rota
  de horários livres responder conforme a data.

**Limitação conhecida:** a falta continua ocupando o horário, por regra do banco (o
`EXCLUDE` e o cálculo de livres só desconsideram o cancelado). O "encaixe após falta"
fica para trabalho futuro e depende de decisão do Erick.

---

## 12. Decisões da Etapa F4 (prontuário, sessão e ajustes sugeridos)

Aprovadas pelo Erick em 07/10/2026. Especificação em `docs/ETAPA_F4.md`; sugestões em
`docs/SUGESTOES.md`. Nenhuma biblioteca nova. No backend, versão `0.18.0` (ver o
`PLANO_BACKEND.md`).

- **DF4-1. Telas.** Menu "Prontuários", só para psicólogo, com os próprios prontuários
  (paciente, situação, data de abertura), sem conteúdo e com filtro de situação na
  própria tela. `/pacientes/:id/prontuario` (botão "Prontuário" no detalhe do paciente,
  só para psicólogo) e `/sessoes/:id`. As duas rotas ficam abertas a todos os perfis,
  para o endereço digitado direto mostrar a recusa do backend (403, D-E7-2).
- **DF4-2. Registrar sessão a partir da agenda e da tela inicial.** No detalhe de um
  agendamento `realizado`, o psicólogo do agendamento vê "Registrar sessão" (cria o
  rascunho e abre a página) ou "Abrir sessão". Vem do `sessao_id` da listagem, que o
  backend só manda para ele.
- **DF4-3. Proteção do texto clínico.** Nada no armazenamento do navegador nem em cache
  entre telas: o texto vive na memória da tela aberta. Aviso ao trocar de tela
  (`useBlocker`, por isso o roteador de dados) e ao fechar a aba (`useBeforeUnload`).
  Nas telas clínicas, o 401 abre o diálogo de reentrada ("Sua sessão expirou. Entre
  novamente para salvar."), com o e-mail preenchido e travado; depois de entrar, a tela
  repete a operação. Fechar sem entrar avisa que o texto será perdido. Cada tela lê o
  conteúdo uma vez ao abrir, mesmo com o StrictMode montando duas vezes, e depois de
  salvar usa a resposta do salvamento, porque cada leitura grava `visualizar` (D-E7-3).
- **DF4-4. Confirmações com texto claro** para finalizar, excluir rascunho, adendo e
  encerramento (motivo, data com padrão hoje e sem data futura, observações).
- **DF4-5. As cinco sugestões do `SUGESTOES.md`:** Snackbar de sucesso que some em cerca
  de 5 s (erros fixos); texto maior nos cartões da agenda; balão nos eventos, também pelo
  foco do teclado; tela inicial com os atendimentos de hoje e, para o psicólogo, os
  realizados sem sessão (filtro `sem_sessao` do backend); nome do paciente como link no
  detalhe do agendamento. No `SUGESTOES.md`, a tela inicial estava prevista para depois
  da F6; a DF4-5 a trouxe para a F4.
- **DF4-6. Login por inatividade** (revisão da D2): validade de 30 minutos igual ao tempo
  de inatividade, renovação na metade da validade enquanto há uso, saída por inatividade
  com "Sua sessão foi encerrada por inatividade." e limite absoluto de 12 horas desde o
  login. No F5, a tela entra pela renovação. A validade fica só na memória.

**Decisões da revisão do plano (07/10/2026):** roteador de dados (`createBrowserRouter`,
e `createMemoryRouter` nos testes); `validade_segundos` além do `expira_em`; F5 pela
renovação; `paciente_nome_social` na lista de prontuários; `sem_sessao=true` só para os
agendamentos do psicólogo logado; e-mail travado na reentrada; cabeçalho da sessão com as
leituras não clínicas do agendamento e do paciente; autor do adendo e de quem finalizou
pelo nome de quem está logado, ou "Outro usuário"; limite absoluto da sessão
(`JWT_LIMITE_SESSAO_HORAS`, padrão 12).

**Outros pontos da implementação:**

- Com texto não salvo, o prontuário não deixa encerrar: "Salve as alterações antes de
  encerrar.". Finalizar uma sessão com alterações salva o rascunho antes.
- **O 409 nas telas clínicas não descarta o texto** (decisão do Erick, 07/10/2026; as
  outras telas continuam com a DF2-5). No prontuário e na sessão, se o `atualizado_em`
  mudou, o texto digitado fica na tela, com o aviso "Existe uma versão salva mais nova
  deste registro, feita em outra janela. Seu texto foi mantido." e dois botões, cada um
  com confirmação (`telas/prontuarios/AvisoVersaoMaisNova.tsx`): "Carregar a versão
  salva", que substitui o texto da tela, e "Salvar meu texto mesmo assim" ("Seu texto vai
  substituir a versão salva na outra janela. Deseja continuar?"), que salva com o
  `atualizado_em` da versão mais nova, guardado na releitura do 409. Assim não há 409
  repetido nem releituras repetidas. Se esse salvamento também for recusado (por
  exemplo, a outra janela finalizou a sessão), aparece o `detalhe` do servidor, sem
  reler de novo, e o texto continua na tela. Se o `atualizado_em` não mudou, é outro
  conflito, e aparece só o `detalhe`.
- A renovação fica fora do auxiliar `chamadas` dos testes, porque é a sessão, e não a
  tela. Os testes de tela simulam a renovação do F5 pelo `simularApiLogado`.

- **Tela de retorno depois do login:** fica só na memória do `ContextoAuth`, nunca no
  armazenamento do navegador nem no estado da navegação. É guardada na sessão expirada e
  na saída por inatividade, com o id de quem estava logado, e só vale se o login seguinte
  devolver o mesmo id; senão, e sempre depois de "Sair", o login abre a tela inicial.
  Antes, a `RotaProtegida` mandava a tela anterior no estado da navegação (`state.de`) e o
  login voltava para ela sem conferir o usuário: depois de "Sair", a tela ainda montada
  via o usuário nulo e redirecionava para o login levando o caminho dela, e quem entrasse
  em seguida, mesmo outro usuário, caía na última tela do anterior.

**Limitações conhecidas:**

- **Falta ocupa o horário,** por regra do banco (registrada na F3.1).
- **Texto digitado sem tecla:** a atividade é anotada por teclado, mouse, toque e rolagem.
  Colar texto com o mouse conta pelo clique; um ditado por voz sem nenhum desses eventos
  não conta. Nesse caso, com texto não salvo, a inatividade abre o diálogo de reentrada,
  e o texto não se perde.
- **Pontos em aberto, para decisão do Erick:** salvamento automático do rascunho,
  exportar ou imprimir o prontuário e editor de texto rico.

---

## 13. Decisões da Etapa F5 (financeiro)

Aprovadas pelo Erick em 07/10/2026. Especificação em `docs/ETAPA_F5.md`. Nenhuma
biblioteca nova. No backend, versão `0.19.0` (ver o `PLANO_BACKEND.md`).

- **DF5-1. Tela "Financeiro" com lista e totais.** Menu para secretária e psicólogo; o
  administrador não vê. Filtros no estado da tela: período do atendimento (padrão no mês
  atual, com setas, e a opção "Todo o período"), situação, "Só vencidas", paciente (o
  campo de busca da F3, incluindo inativos) e, para a secretária, psicólogo. Totais
  Cobrado, Recebido e Em aberto do que está filtrado, sem as canceladas. Paginação de 25
  na própria tela.
- **DF5-2. Somas em centavos inteiros:** `paraCentavos`, `deCentavos` e `somarValores`,
  em `utilitarios/dinheiro.ts`, por manipulação de texto, sem número decimal.
- **DF5-3. Detalhe em página própria** (`/financeiro/:id`), com os pagamentos e as ações
  conforme o perfil e a situação (`permissoesFinanceiro.ts`). Depois de cada ação, o
  detalhe é lido de novo, e o sucesso vai para o Snackbar.
- **DF5-4. Atalhos:** "Ver cobrança" no detalhe do agendamento, só para a secretária e o
  psicólogo do atendimento; "Ver cobranças" no cadastro do paciente, com o filtro pelo
  estado da navegação; cartão "Cobranças vencidas" na tela inicial, com a quantidade e o
  valor em aberto, para a secretária e o psicólogo. O link do atendimento no detalhe da
  cobrança abre a agenda naquele dia, também pelo estado da navegação.

**Decisões da revisão do plano (07/10/2026):** nome social do paciente nas cobranças e
nome de quem registrou o pagamento no detalhe (backend); "Todo o período", marcado ao
abrir pelo cartão de vencidas e por "Ver cobranças"; a data do atendimento abre a agenda
naquele dia; o `CampoBuscaPaciente` ganhou `incluirInativos`, usado só no Financeiro;
"Ver cobrança" só para a secretária e o psicólogo do atendimento.

**Outros pontos da implementação:**

- "Vencida": vencimento antes de hoje, no fuso da clínica, e situação Pendente ou
  Parcial, a mesma condição do filtro `vencidas` do backend.
- O estado da navegação (filtro do paciente, "Só vencidas", dia da agenda) é lido uma vez
  e retirado do histórico, para o nome do paciente não ficar guardado no navegador.
- Corrigir pagamento envia só data e forma, e o diálogo explica que valor errado se
  corrige excluindo e lançando de novo. Alterar valor e vencimento seguem a DF2-5 no 409.
- As cores das situações e da marca "Vencida" passam no teste de contraste.

**Pontos em aberto, para decisão do Erick:** recibo ou exportação dos pagamentos (por
exemplo, para o Receita Saúde) e relatório financeiro por período além dos três totais.

---

## 14. Decisões da Etapa F6 (configurações, usuários e auditoria)

Aprovadas pelo Erick em 08/10/2026. Especificação em `docs/ETAPA_F6.md`. Nenhuma
biblioteca nova. No backend, versão `0.20.0`, com as migrações `002_senha_provisoria.sql`
e `003_psicologo_administrativo.sql`. Os ajustes pedidos pelo Erick antes do commit
(08/10/2026) já estão incorporados abaixo.

- **DF6-1. Quatro telas novas e os menus.** O menu da esquerda fica só com Início,
  Agenda, Pacientes, Prontuários e Financeiro. As telas novas ficam no menu do nome, no
  topo, cada uma só para quem pode, seguidas de uma linha separadora e de "Sair" (não há
  mais o botão "Sair" solto): **Minha conta** (`/minha-conta`, todos os perfis): dados
  só leitura e troca da própria senha. **Configurações** (`/configuracoes`): o
  psicólogo, para a própria; quem tem acesso administrativo, para qualquer psicólogo, num
  seletor (`ouAdministrativo` na lista `TELAS`). A secretária não vê. **Usuários**
  (`/usuarios`): acesso administrativo. **Auditoria** (`/auditoria`): só o perfil
  administrador. Na lista `TELAS`, `menu: "usuario"` põe a tela no menu do nome
  (`itensDoMenuUsuario`).
- **DF6-2. Grade de horários visual.** Os sete dias, com os blocos ("08:00 às 12:00").
  Dia sem horário: "Sem atendimento" e o botão "+ Acrescentar". Dia com horário: um
  ícone "+" pequeno logo depois do último bloco, com o balão "Acrescentar outro horário",
  acessível pelo teclado e com o nome do dia no rótulo. Clicar num bloco abre a edição,
  com a exclusão (com confirmação). O aviso: "Os agendamentos já marcados não mudam; a grade vale para os
  próximos.". Sobreposição (409) e hora inválida (422) mostram o `detalhe`.
- **DF6-3. Senha provisória com troca obrigatória** (decisão do Erick, com a mudança no
  banco aprovada). A senha definida pelo administrador, na criação ou na redefinição, é
  provisória. Com `senha_provisoria` verdadeira, a `RotaProtegida` mostra só a tela
  "Crie sua senha" (`auth/TelaCrieSuaSenha.tsx`), sem menu, com "Sair", só com a nova
  senha e a confirmação: o login recém-feito já comprovou a senha provisória, e o
  backend não a exige nesse caso. Nada da senha fica guardado. O backend recusa as outras
  rotas com 403 e `codigo = "senha_provisoria"`; a `requisicao` reconhece esse código
  (`ehSenhaProvisoria`) e o `ContextoAuth` leva à tela de troca, como quando o
  administrador redefine a senha durante a sessão. Depois da troca, "Senha criada." e o
  sistema abre normalmente. A nova senha precisa ser diferente da provisória (422 do
  backend), e o administrador não redefine a própria senha pela tela de usuários (409:
  "Para trocar a própria senha, use Minha conta."). A senha provisória não vence.
- **DF6-4. Google pela tela.** Estado (conectado desde quando e os pendentes), "Conectar
  ao Google Calendar" (na mesma aba, com a URL devolvida pela API), "Reenviar pendentes"
  e "Desconectar" (com confirmação). Só na configuração do próprio psicólogo. O backend
  volta para `/configuracoes#google=conectado&enviados=N&falhas=M` ou
  `#google=erro&motivo=<código>`; a tela traduz o código (`retornoGoogle.ts`), mostra a
  mensagem e limpa o fragmento.
- **DF6-5. Auditoria sem repetir leituras.** Cada consulta grava `visualizar` (D-E9-1):
  a tela consulta ao abrir (uma vez, mesmo no modo estrito do React), a cada mudança de
  filtro e no "Carregar mais" (cursor `proximo`, sem repetir linhas). Nunca em
  intervalos. Ações, entidades e origens com rótulos em português (`rotulos.ts`); o
  usuário nulo aparece como "Tentativa de login"; o identificador do registro, abreviado,
  com o completo num balão, e o IP num balão. O período é de dia inteiro: o "até" vai
  como o início do dia seguinte.

**Outros pontos da implementação:**

- A configuração de atendimento e a edição de usuário seguem a DF2-5 no 409; o bloco de
  horário também, relendo a grade.
- Sem configuração (psicólogo anterior à Etapa 4), a tela mostra os padrões e o `PUT` a
  cria (D-E4-2).
- As travas sobre si mesmo (desativar, tirar o próprio acesso administrativo e redefinir
  a própria senha) são do backend; a tela mostra as ações e o `detalhe` da recusa.
- A troca da própria senha usa `semSairNo401`: a senha atual errada (401) é erro do
  formulário, e não sessão expirada.
- Tela inicial: o psicólogo sem grade vê "Cadastre seus horários de atendimento para usar
  a agenda.", com o link para as configurações.
- Todo psicólogo tem acesso administrativo (migração 003): na tela Usuários, a caixa
  "Acesso administrativo" fica marcada e travada para psicólogo e administrador. Quem não
  é do perfil administrador não vê esse perfil entre as opções nem as ações nas linhas de
  administradores (o backend recusa com 403 de qualquer forma).
- Não há "criar conta" na tela de login: novos usuários são sempre criados por quem tem
  acesso administrativo.
- Nos testes, a psicóloga de exemplo (`PSICOLOGA`) tem acesso administrativo. Os casos que
  conferem a leitura da flag com `false` (agenda, menu e configurações) usam uma cópia
  explícita, marcada como estado anterior à migração 003.

**Pontos em aberto, para decisão do Erick:** exportar a auditoria e validade máxima para
a senha provisória.

---

## 15. Decisões da Etapa F7 (assistente de IA)

Aprovadas pelo Erick em 08/10/2026, com as respostas ao plano em 09/10/2026.
Especificação em `docs/ETAPA_F7.md`. Nenhuma biblioteca nova. No backend, versão
`0.21.0`.

- **DF7-1. Tela "Assistente" (`/assistente`).** No menu da esquerda, depois de
  "Financeiro", só para o perfil psicólogo. Campo de pergunta fixo embaixo, com contador,
  e as respostas em cartões acima, rolando até a última. **A conversa vive só no estado da
  tela**: nada vai para o armazenamento do navegador, o endereço ou o console; sair da
  tela, sair do sistema (inclusive por inatividade) ou trocar de usuário a apaga. Botão
  "Limpar conversa" e o texto do topo sobre não acessar prontuários nem sessões.
- **DF7-2. Cartão "Pergunte ao assistente" na tela inicial**, só para o psicólogo, com um
  campo e três atalhos. A pergunta vai pelo estado da navegação, é lida uma vez e sai do
  histórico; uma marca na memória impede o envio duplo no modo estrito do React. A tela
  inicial nunca chama a IA sozinha.
- **DF7-3. Menção `@` e pseudonimização** (`telas/assistente/mencoes.ts`, funções puras).
  O campo é um textarea transparente sobre um espelho que repete o texto com as menções
  destacadas, sem biblioteca. Ao digitar `@`, abre a lista de pacientes ativos (a busca da
  F3), e a escolha põe `@Nome` no campo, com o nome social em destaque. No envio, cada
  menção vira o marcador (`@P1`, `@P2`, pela ordem; o mesmo paciente repete o marcador), e
  o mapa `mencoes` leva só os ids. **Editar dentro de uma menção, ou apagá-la com
  Backspace, remove a menção inteira** (decisão do Erick), para o nome não ir ao serviço
  de IA como texto. O contador conta o texto como será enviado, com os marcadores. Enter
  envia; Shift+Enter quebra a linha. Aviso fixo sobre nomes sem `@`.
- **DF7-4. Respostas.** Texto puro, com quebras de linha, nunca HTML nem Markdown. `P1` e
  `@P1` viram o nome, pelo mapa que a tela montou para aquela pergunta. Os `dados`
  aparecem conforme o campo `funcao` da resposta (acréscimo C): totais em reais, contagens,
  horários livres por dia e a lista de cobranças pendentes com o link `/financeiro/:id` e
  o nome social em destaque. Fora de escopo em estilo neutro. Quando a resposta traz
  `aviso` (pergunta com menção numa função que não filtra por paciente, versão `0.21.1`
  do backend), ele aparece num `Alert` informativo acima dos dados. Desde a `0.22.0`,
  com o resultado filtrado por paciente, o cartão mostra "Paciente: Nome" (nome social em
  destaque) junto do período; nas situações sem paciente, só o texto fixo do backend
  aparece, sem dados.
- **DF7-5. Sugestões** (`CartaoSugestao.tsx`). Aprovar (cheio), Editar (contorno, só no
  agendamento) e Descartar (texto vermelho, separado). Aprovar sem editar envia a proposta
  original e o token, **sem `fim`**; o diálogo de edição (paciente, a escolha de horário da
  F3 e modalidade) só envia `fim` se a duração mudar, e sem mudança envia o mesmo corpo da
  aprovação direta (acréscimo A). No cancelamento, a tela pede a origem, sem nada marcado;
  pelo paciente, usa o `DialogoDecisaoCobranca` da F3, agora com `semPreSelecao` e `enviar`
  (a decisão vai pela rota da IA). Estados: Pendente, Aprovada (com "Ver na agenda", pelo
  estado da navegação), Aprovada com edição, Descartada, Vencida e Já decidida. Os 409 são
  distinguidos pelo `codigo` do backend: `sugestao_vencida` mostra o `detalhe` e deixa só
  o Descartar; `sugestao_decidida` mostra o `detalhe` e tira os botões; sem código (como o
  horário ocupado), mostra o `detalhe`, e a sugestão continua pendente.
- **DF7-6. Aviso ao sair com sugestão pendente ou vencida**, pelo `useBlocker`, só na
  troca de tela. "Sair" do sistema não pergunta: a conversa some, como na inatividade.
- **DF7-7. Espera e falhas.** Durante a pergunta, o botão fica desativado e o cartão mostra
  "Consultando...". A camada da API não tem tempo limite, e o backend já limita cada
  chamada ao Groq a 20 s, então nada mudou nela. No 503 (e na falha de rede), o cartão
  mostra o `detalhe` do backend e "Tentar de novo", que reenvia o mesmo corpo. A pergunta
  fica no cartão mesmo com erro. As chamadas da IA usam `semSairNo401` e o `comReentrada`:
  o 401 abre o diálogo de reentrada, e a conversa continua.

**Mudanças no backend (aprovadas):** a instrução de sistema pede texto simples, sem
tabelas nem Markdown (`REGRA_TEXTO_SIMPLES`); os 409 de proposta vencida e de sugestão já
decidida trazem `codigo`; `paciente_nome_social` vai só para a tela, nas cobranças
pendentes e nas propostas (o teste "nada sensível vai ao Groq" procura também o nome
social); a resposta da pergunta traz `funcao`.

**Limitação conhecida (resolvida na F8, DF8-8):** o diálogo de reentrada da F4 dizia
"Entre novamente para salvar" e "Entrar e salvar", textos escritos para as telas
clínicas; no assistente, ele repete a pergunta ou a aprovação.

**Pontos em aberto, para decisão do Erick:** uso pela secretária, funções novas, guardar a
conversa em qualquer lugar e limite de perguntas por usuário.


## 16. Decisões da Etapa F8 (ajustes visuais e do assistente)

Especificação em `docs/ETAPA_F8.md`. Nenhuma biblioteca nova e nenhuma mudança no banco.
No backend, versão `0.23.0`: o bloqueio do nome sem `@` (DF8-9), dois ajustes na instrução
de sistema (DF8-10) e a rota dos atendimentos por mês (DF8-13).

- **DF8-1. Conteúdo centralizado.** O `Layout` põe o conteúdo de todas as telas num
  `Container` com `maxWidth="lg"` (cerca de 1200 px), e as telas deixaram as larguras
  próprias (900 px). Duas colunas a partir de telas médias (`Grid` do MUI, `md`), voltando
  a uma em telas pequenas: formulário do paciente, Minha conta (dados e troca de senha),
  Configurações (Atendimento e Google lado a lado, a grade embaixo), detalhe do paciente
  (rótulo e valor em duas colunas de pares) e prontuário (campos à esquerda, Sessões e
  Encerramentos à direita). O assistente fica centralizado em 900 px, com o campo na mesma
  largura (revisto na F8.1, DF8.1-4: largura do conteúdo, com mensagens de até 70 %). O jsdom não aplica as larguras de tela, então as colunas são conferidas no teste
  manual.
- **DF8-2. Padrão de botões.** Principal cheio, secundária com contorno, destrutiva em
  texto vermelho, separada das outras. "Limpar conversa" é botão com contorno, ao lado do
  título. O "Encerrar" do prontuário saiu do topo: fica na área "Encerrar prontuário", no
  fim da página, desativado com texto não salvo ("Salve as alterações antes de
  encerrar."). "Reabrir" continua no topo, só no prontuário encerrado. No detalhe do
  paciente, "Desativar" é texto vermelho.
- **DF8-3. Diálogo do agendamento.** Visíveis: Confirmar e Realizado (cheios, conforme o
  status e a permissão), Editar (contorno), os atalhos da F4 e da F5 e Fechar. Falta,
  Cancelar pelo paciente e Cancelar pelo profissional ficam no menu "Mais ações", com os
  cancelamentos em vermelho, depois de uma linha separadora. As regras de quem vê cada ação
  não mudaram. O menu é o `componentes/MenuDeAcoes.tsx`, usado também na tela Usuários.
- **DF8-4. Cadastro sem preenchimento automático.** O Chrome ignora `autoComplete="off"`
  quando reconhece o campo pelo nome ou pelo rótulo. Por isso, além do `autoComplete="off"`
  no formulário, cada campo do paciente e do responsável recebe um valor que o navegador
  não conhece (`autocomplete="nao-preencher"`) e um `name` neutro (`campo-` mais um código
  tirado do nome do campo), em `utilitarios/semPreenchimento.ts`. Os seletores de data
  recebem o mesmo `autocomplete`. A confirmação no Chrome é o passo 4 do teste manual.
- **DF8-5. Aviso de menor uma vez só.** Depois de tentar salvar, o aviso aparece só no
  topo: o azul e o vermelho da seção de responsáveis ficam ocultos enquanto o topo mostra o
  mesmo texto.
- **DF8-6. Telefone formatado** na lista e no detalhe do paciente (também o contato de
  emergência e os responsáveis), por `utilitarios/telefone.ts`: 11 dígitos,
  `(12) 94587-2589`; 10 dígitos, `(12) 4587-2589`; o resto, como está. Só exibição.
- **DF8-7. Usuários.** As ações de cada linha (Editar, Redefinir senha, Desativar ou
  Reativar) ficam num menu com ícone ("Ações de <nome>"), com Desativar em vermelho. A
  coluna "Acesso administrativo" saiu; a secretária com a flag ganha a etiqueta "Acesso
  administrativo" ao lado do perfil.
- **DF8-8. Textos.** A tela inicial não diz mais "Você entrou como...". A reentrada segue
  a tela: o `comReentrada` recebe `{ clinico }`, e as telas clínicas usam
  `useReentradaClinica()`, com "Entre novamente para salvar", "Entrar e salvar" e a
  confirmação "Sair sem salvar". As outras, inclusive o assistente, mostram "Entre
  novamente para continuar", "Entrar e continuar" e "Sair", que sai direto. A inatividade
  com texto clínico não salvo continua com o texto clínico.
- **DF8-9. Nome sem `@` recusado no backend.** Antes de chamar o Groq, o serviço lê os
  nomes de todos os pacientes, ativos e inativos (nome completo e social), numa leitura
  curta, e compara em Python (`ia/nomes.py`, funções puras): sem acento e sem diferença de
  maiúsculas, palavras de até 2 letras ignoradas, recusa quando a pergunta tem **duas
  palavras seguidas** de algum nome. Os marcadores `@P1` saem antes da comparação. Achou:
  422 no campo `texto`, "Use @ para citar o paciente. A pergunta não foi enviada ao serviço
  de IA.", sem chamada ao Groq, sem linha em `interacao_ia` e sem o nome no log. Na tela, a
  pergunta sai da conversa, volta para o campo (se ele ainda estiver vazio) e o `detalhe`
  aparece abaixo dele, até a próxima edição. O aviso fixo passou a ser "Use @ para citar um
  paciente. Nomes digitados sem @ são recusados.".
  **Limitação conhecida:** nome social de uma palavra só (como "Alex") não é bloqueado,
  porque uma palavra sozinha não bloqueia. O mesmo vale para quem digita só o primeiro nome.
- **DF8-10. Instrução de sistema.** `REGRA_ATENDIMENTOS_REALIZADOS` (perguntas sobre
  atendimentos contam os realizados, e a resposta pode dizer quantos estavam agendados no
  total) e `REGRA_CANCELAMENTOS` (cancelamentos em geral pela `resumo_atendimentos`;
  `faltas_no_periodo` só para faltas e cancelamentos pelo paciente). As descrições das duas
  funções dizem o mesmo.
- **DF8-11. "Agendar horário" nos horários livres.** A resposta de `horarios_livres` tem um
  botão só, "Agendar horário" (com contorno), embaixo da lista, alinhado à esquerda, que abre
  a agenda pelo estado da navegação (`EstadoAgenda.novoInicio`, hora de relógio da clínica)
  com o Novo agendamento já na data e no início do primeiro intervalo livre da lista. Sem
  intervalos livres, o botão não aparece. O paciente é escolhido pelo psicólogo. Nada vai
  para o endereço. Revisão de 27/10/2026: antes, cada intervalo tinha o próprio botão
  "Agendar".
- **DF8-12. Exemplos na conversa vazia.** Quatro perguntas clicáveis
  (`EXEMPLOS_DE_PERGUNTA`), que somem quando a conversa começa. Clicar envia a pergunta.
- **DF8-13. Atendimentos por mês no detalhe do paciente.** Rota nova
  `GET /api/pacientes/{id}/atendimentos-por-mes`: os últimos 12 meses, do mais recente
  para o mais antigo, com `mes` (`AAAA-MM`, no fuso da clínica), `realizados`, `faltas` e
  `cancelados`, pelo status do agendamento, sem tocar em dado clínico; os meses sem
  atendimento vêm com zeros. Secretária: todos os atendimentos do paciente. Psicólogo: só
  os dele com o paciente, como no financeiro (D-E8-2), e a tela avisa isso. Administrador:
  403, e a seção não aparece. **Exceção à D-E5-2:** as outras rotas de pacientes continuam
  abertas a qualquer usuário logado; só esta recusa o administrador, por decisão do Erick.
  Seção em `telas/pacientes/AtendimentosPorMes.tsx`.

**Pendente:** o tamanho do texto (item 14 do `SUGESTOES.md`) fica para depois do passo 2
do teste manual. Feito na F8.1 (DF8.1-1).


## 17. Decisões da Etapa F8.1 (ajuste visual)

Só frontend, sem biblioteca nova e sem mudar regra. Referência: os mockups
`docs/mockup_inicio.png`, `docs/mockup_assistente_vazio.png` e
`docs/mockup_assistente_conversa.png`, com dados inventados.

- **DF8.1-1. Tamanho do texto (item 14 do `SUGESTOES.md`).** No tema: `body1` continua com
  16 px; `body2`, botões e células de tabela passam a 15 px; `caption`, a 13 px. A linha
  da tabela compacta passa de cerca de 33 px para cerca de 44 px (`sizeSmall` com 10 px em
  cima e embaixo). O menu lateral tem texto de 17 px e ícones de 26 px. O conteúdo continua
  em até 1200 px, então cabe em 1366 px.
- **DF8.1-2. Fundo e cartões.** Fundo das páginas `#F4F6F6` (`MARCA.cores.fundoPagina`, o
  `background.default`), cartões brancos com borda `#E1E7E6` (`MARCA.cores.bordaCartao`) e
  cantos de 8 px, pelo `MuiPaper` com contorno no tema, em todas as telas. O `tema.test.ts`
  confere o texto escuro e o secundário sobre o fundo cinza (4,5:1), o item ativo do menu e
  as cores dos indicadores.
- **DF8.1-3. Tela inicial.** A data de hoje por extenso abaixo da saudação. Três
  indicadores no topo, com número grande e "Abrir" (`telas/inicio/Indicadores.tsx`), cada
  um só para quem já via o bloco correspondente:
  - **Atendimentos hoje** (todos), que abre a agenda;
  - **Cobranças vencidas** (secretária e psicólogo), em cor de alerta acima de zero, com o
    valor em aberto numa linha pequena abaixo do rótulo, e que abre o Financeiro já em
    "Só vencidas", pelo estado da navegação. O bloco antigo das vencidas saiu;
  - **Sessões sem registro** (psicólogo), cujo "Abrir" rola até o bloco de mesmo nome na
    própria tela e põe o foco no título dele.
  Os dados são carregados uma vez pela tela e entregues aos indicadores e aos blocos, sem
  chamada nova. Depois vêm o cartão do assistente e, a partir de telas médias,
  "Atendimentos de hoje" (com "Ver agenda") e "Sessões sem registro" lado a lado. O bloco
  "Atendimentos realizados sem sessão registrada" passou a se chamar "Sessões sem registro".
- **DF8.1-4. Assistente. Revê a DF8-1:** a conversa ocupa a largura do conteúdo (até
  1200 px), e cada mensagem fica limitada a cerca de 70 % dela em telas largas. A conversa
  fica num cartão da altura da tela, com rolagem própria e o campo fixo no rodapé do
  cartão. Conversa vazia: "Como posso ajudar?", "Escolha um exemplo ou escreva a sua
  pergunta." e os quatro exemplos em cartões, com a categoria em cima (Agenda, Agenda,
  Financeiro e Faltas). Cada resposta traz o rótulo "ASSISTENTE". As contagens do resumo de
  atendimentos e das faltas aparecem em mini cartões. "Limpar conversa", com contorno, à
  direita do título, só com conversa. O rótulo "Pergunta" do campo ficou só para leitores
  de tela, e o campo mostra a orientação sobre o `@`.
- **DF8.1-5. Formulários de página.** Os botões ficam dentro do cartão, no rodapé, à
  direita (`componentes/RodapeDoCartao.tsx`), com Cancelar (contorno) antes de Salvar:
  Novo e Editar paciente, a troca de senha em Minha conta e o "Salvar atendimento" das
  Configurações. Onde não havia Cancelar, nenhum foi criado.
- **DF8.1-6. Menu lateral.** O item ativo tem uma barra de 4 px na cor acessível à
  esquerda, fundo claro da marca (`MARCA.cores.fundoDestaque`) e texto em negrito.
