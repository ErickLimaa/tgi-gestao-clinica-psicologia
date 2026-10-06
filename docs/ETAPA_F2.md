# Etapa F2: Pacientes e responsáveis legais

Objetivo: telas para listar, cadastrar, consultar, editar, desativar e reativar
pacientes, e para cuidar dos responsáveis legais. Usa as rotas da Etapa 5, que
já estão prontas e testadas.

Leia antes o `CLAUDE.md`, o `docs/PLANO_FRONTEND.md` e o `docs/ETAPA5.md` (ou a
seção da Etapa 5 no `PLANO_BACKEND.md`). As regras da seção 3 do plano do
frontend valem integralmente.

## Bibliotecas

**Nenhuma biblioteca nova.** Tudo com o que entrou na F1: MUI, X Date Pickers,
dayjs, React Router e os ícones do MUI. Máscara de CPF, conversão de valor e
atraso da busca são feitos com código próprio, pequeno e testado.

## Backend

**Nenhuma mudança esperada.** Antes do plano, confira no código:

- os nomes exatos dos campos de entrada e saída de `POST`, `PATCH` e `GET` de
  paciente e de responsável;
- o nome do parâmetro de busca e do filtro `ativo` em `GET /api/pacientes`
  (um parâmetro só, que procura no CPF quando, sem ponto, traço e espaço,
  sobram só dígitos, e no nome nos outros casos);
- como o `campo` aparece na regra 11 para erros dentro da lista de
  responsáveis do `POST` (por exemplo `responsaveis.0.nome`).

Se alguma tela exigir mudança no backend, proponha no plano antes de fazer.

## O que o backend já garante

A tela não reimplementa estas regras, só ajuda o usuário e mostra o `detalhe`:
menor de idade exige responsável (D-E5-1), não se exclui o último responsável de
um menor, não se desativa paciente com agendamento futuro em aberto (D-E5-3),
CPF com 11 dígitos e sem repetição, data de nascimento não futura, contato de
emergência completo ou vazio, valor da sessão não negativo, controle otimista
por `atualizado_em`.

## Decisões desta etapa (aprovar antes de enviar)

**DF2-1. Cadastro e edição em página própria**, e não em diálogo. O formulário é
longo e, para menor de idade, inclui os responsáveis. Uma página tem endereço,
funciona no F5 e cabe melhor em tela estreita. O mesmo componente de formulário
serve para novo e para editar.

**DF2-2. Busca sem botão, com atraso de digitação.** A lista consulta a API
cerca de 400 ms depois que a pessoa para de digitar, com `setTimeout`, sem
biblioteca. A busca e o filtro ficam só no estado da tela, **nunca no endereço
do navegador**, porque nome e CPF são dados pessoais (regra 6 do plano, aplicada
também a dado cadastral).

**DF2-3. A lista não mostra CPF.** Mostra nome, data de nascimento com idade,
telefone e situação. O CPF aparece só no detalhe, formatado. A busca por CPF
continua funcionando. É a minimização da LGPD: a lista fica aberta na recepção.

**DF2-4. Nome social em primeiro plano.** Quando o paciente tem `nome_social`,
a lista e o cabeçalho do detalhe mostram o nome social em destaque e o nome
completo menor, logo abaixo. É a forma respeitosa de tratamento e não muda nada
no backend.

## Telas e rotas do frontend

| Endereço | Tela |
|---|---|
| `/pacientes` | lista |
| `/pacientes/novo` | cadastro |
| `/pacientes/:id` | detalhe, com os responsáveis |
| `/pacientes/:id/editar` | edição dos dados cadastrais |

Entrada "Pacientes" no menu, em `layout/telas.tsx`, para todos os perfis
(D-E5-2). O `:id` é o UUID, que não é dado pessoal.

### Lista

- Campo de busca "Buscar por nome ou CPF" e filtro de situação: Ativos (padrão),
  Inativos, Todos.
- Tabela do MUI com as colunas da DF2-3; clicar na linha abre o detalhe.
- Paginação na própria tela (`TablePagination` do MUI, 25 por página), porque a
  rota não pagina. Para o volume de uma clínica, isso basta.
- Botão "Novo paciente".
- Lista vazia: "Nenhum paciente encontrado." Carregando: indicador do MUI.

### Formulário (novo e editar)

Campos, com os nomes de tela:

- Nome completo*, Nome social, Data de nascimento*, CPF, Telefone*, E-mail;
- Contato de emergência: Nome e Telefone (os dois ou nenhum);
- Valor da sessão acordado.

Regras de ajuda, sem substituir o backend:

- **Data de nascimento** com o seletor do X Date Pickers, sem data futura,
  enviada como `AAAA-MM-DD`.
- **CPF** com máscara `000.000.000-00` na digitação, enviado **só com dígitos**.
  O dígito verificador não é conferido na tela; isso é do backend (D-E5-4).
- **Telefone** é texto livre, como no banco. Sem máscara, para não inventar
  formato.
- **Valor da sessão** digitado no formato brasileiro (`150` ou `150,50`),
  convertido para o texto `"150.50"` **por manipulação de texto, sem número de
  ponto flutuante**. Até 8 dígitos antes da vírgula e 2 depois, pelo
  `numeric(10,2)`.
- Campo opcional vazio vai como `null`.
- **Menor de idade:** com a data preenchida, a tela calcula a idade no fuso da
  clínica. Se for menor de 18, mostra o aviso "Paciente menor de idade: informe
  ao menos um responsável legal." e a seção de responsáveis passa a ser
  obrigatória no cadastro. Isso é só ajuda: quem garante é o backend.
- **Responsáveis no cadastro:** lista com acrescentar e remover. Campos: Nome*,
  Telefone*, Vínculo* (Mãe, Pai, Tutor, Curador, Outro, gravados como `mae`,
  `pai`, `tutor`, `curador`, `outro`), CPF, Data da autorização do atendimento.
  Na edição, os responsáveis não aparecem no formulário: são tratados no
  detalhe, porque têm rotas próprias.
- **Erros:** o `detalhe` aparece no topo e cada item de `erros` marca o campo
  pelo nome, inclusive dentro da lista de responsáveis.
- **Editar** envia o `atualizado_em` lido. **No 409 do controle otimista**, a
  tela mostra "Outra pessoa alterou este cadastro. Os dados foram recarregados."
  e recarrega. O 409 de CPF repetido só mostra o `detalhe`. Diferencie os dois
  pelo que o backend devolve; se não houver como, proponha no plano.
- Sucesso: vai para o detalhe com a mensagem "Paciente cadastrado." ou
  "Cadastro atualizado.".

### Detalhe

- Cabeçalho com o nome (DF2-4), a idade e a situação (Ativo ou Inativo).
- Dados cadastrais com CPF formatado, valor em `R$` pelo utilitário da F1 e
  datas no formato brasileiro.
- Botões "Editar", e "Desativar" ou "Reativar", conforme a situação. Desativar
  pede confirmação num diálogo. O 409 de agendamentos em aberto mostra o
  `detalhe` do backend, que já informa a quantidade.
- **Responsáveis:** lista em ordem de cadastro (o backend ordena por
  `criado_em`), com acrescentar, editar e excluir. Acrescentar e editar num
  diálogo pequeno, com os mesmos campos do cadastro; editar envia o
  `atualizado_em`. Excluir pede confirmação; o 409 do último responsável de um
  menor mostra o `detalhe`.
- Nada de prontuário, agenda ou financeiro nesta etapa. Essas ligações entram
  nas etapas próprias.

## Componentes compartilhados

Crie só o que esta etapa usa e que as próximas vão repetir. Proponha no plano
onde ficam:

- diálogo de confirmação genérico;
- função que distribui os `erros` da regra 11 pelos campos de um formulário;
- utilitários de CPF (máscara, só dígitos, formatar) e de valor (texto
  brasileiro para texto da API);
- cálculo de idade no fuso da clínica, ao lado dos utilitários de data da F1.

## Testes

Com Vitest e Testing Library, com a API simulada, no mínimo:

**Utilitários:** máscara e limpeza de CPF; `150`, `150,5` e `1.234,56` viram
`"150.00"`, `"150.50"` e `"1234.56"`; valor com três casas, letras ou negativo é
recusado; idade correta na véspera e no dia do aniversário de 18 anos, inclusive
perto da meia-noite em UTC.

**Lista:** consulta a API depois da pausa de digitação, e não a cada tecla; a
busca não aparece no endereço do navegador; o filtro de situação chega à API;
nome social em destaque; o CPF não aparece na tabela; lista vazia mostra a
mensagem.

**Formulário:** obrigatórios vazios não são enviados; CPF vai só com dígitos;
valor vai como texto com ponto; opcional vazio vai como `null`; menor sem
responsável mostra o aviso e não envia; maior sem responsável envia; erro do
backend aparece no campo certo, inclusive dentro de um responsável; editar envia
o `atualizado_em`; 409 do controle otimista recarrega com o aviso.

**Detalhe:** desativar pede confirmação e chama a rota; 409 de agendamentos
mostra o `detalhe`; reativar; acrescentar, editar e excluir responsável; 409 do
último responsável de um menor mostra o `detalhe`.

**Segurança:** depois de buscar, abrir e editar um paciente, o `sessionStorage`
contém só o token, o `localStorage` contém no máximo o `clinica.email`, nenhum
dado do paciente vai para o `console` e o endereço do navegador não contém nome
nem CPF.

Ao terminar, rode `npm test` e `npm run build` e informe os resultados. Se o
backend não mudou, a suíte dele não precisa rodar. Não faça commit.

## Documentação

- `docs/PLANO_FRONTEND.md`: marcar a F2 como concluída e registrar DF2-1 a
  DF2-4.
- `frontend/README.md`: passo a passo do teste manual abaixo.

## Teste manual, feito pelo Erick

Entrar como secretária e cadastrar um adulto; cadastrar um menor sem responsável
e ver a recusa; cadastrar com responsável; buscar pelo início do nome e pelo
CPF; editar; acrescentar e excluir responsável; tentar excluir o último
responsável do menor; desativar e reativar. Entrar como psicólogo e confirmar
que ele vê os mesmos pacientes.

## Limitação registrada para a Etapa 13

A busca vai para a API como parâmetro de consulta, e o log de acesso do servidor
grava o endereço completo, com o nome ou o CPF buscado. Em desenvolvimento, o
log fica só na máquina. Na publicação, desligar o log de acesso ou não gravar o
parâmetro de busca.

## Pontos que precisam de decisão do Erick

1. Qualquer biblioteca nova, inclusive de máscara de campo.
2. Qualquer mudança no backend, inclusive paginação na listagem.
3. Mostrar o CPF na lista, ou mascarado, contrariando a DF2-3.
4. Máscara ou formato obrigatório de telefone.
