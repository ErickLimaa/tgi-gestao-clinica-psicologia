# Etapa F5: Financeiro

Objetivo: as telas de cobranças e pagamentos, usando as rotas da Etapa 8, e as
pendências financeiras na tela inicial. A cobrança já nasce na agenda (F3);
aqui ela é acompanhada, recebida, corrigida ou cancelada.

Leia antes o `CLAUDE.md`, o `docs/PLANO_FRONTEND.md` e, no `PLANO_BACKEND.md`
ou no documento da Etapa 8, as regras V1, V3, V7 e D-E8-1 a D-E8-4. As regras
da seção 3 do plano do frontend valem integralmente, em especial a regra 8
(dinheiro sem ponto flutuante).

## Bibliotecas

**Nenhuma biblioteca nova.**

## Backend

**Nenhuma mudança esperada.** Confira no código, antes do plano: o formato de
`GET /api/cobrancas` (filtros, nomes dos campos, se traz o nome social do
paciente) e de `GET /api/cobrancas/{id}`, o corpo de cada rota de escrita e as
mensagens de 409 e 422. Se faltar algo para as telas abaixo, proponha a menor
mudança possível no plano.

## O que o backend já garante

A tela não reimplementa, só ajuda e mostra o `detalhe`: quem vê e quem faz o
quê (D-E8-2: a secretária vê tudo, recebe, corrige pagamentos e muda
vencimento; o psicólogo vê só os próprios atendimentos e é o único que muda
valor e cancela; administrador sem CRP não acessa), pagamento acima do saldo,
pagamento com data futura (D-E8-4), valor abaixo do já pago, cancelamento só
sem pagamentos e definitivo, situação calculada, controle otimista e
bloqueios de concorrência.

## Decisões desta etapa (aprovar antes de enviar)

**DF5-1. Tela "Financeiro" com lista e totais.** Menu "Financeiro" para
secretária e psicólogo; administrador sem CRP não vê o item (o backend já
recusa). Filtros: período do atendimento (padrão: mês atual, com setas para o
mês anterior e o seguinte), situação (Pendente, Parcial, Quitada, Cancelada,
Todas), "Só vencidas", paciente (o campo de busca da F3) e, para a secretária,
psicólogo. Acima da tabela, três totais do que está filtrado: **Cobrado**,
**Recebido** e **Em aberto**, sem contar as canceladas. Os filtros ficam no
estado da tela, não no endereço.

**DF5-2. Somas em centavos inteiros.** Os totais são calculados na tela a
partir dos valores em texto da API, convertidos para centavos inteiros (por
exemplo, `"150.50"` vira `15050`) por manipulação de texto, somados e
formatados de volta com o utilitário da F1. Nunca por número de ponto
flutuante.

**DF5-3. Detalhe da cobrança em página própria** (`/financeiro/:id`), com os
pagamentos e as ações. O `:id` é UUID.

**DF5-4. Atalhos.**
- No detalhe do agendamento (F3), quando há `cobranca_id`: link "Ver cobrança"
  para a secretária e para o psicólogo do atendimento.
- No detalhe do paciente (F2): link "Ver cobranças", que abre o Financeiro já
  filtrado por aquele paciente (filtro passado pelo estado da navegação, não
  pelo endereço), para secretária e psicólogo.
- Na tela inicial (F4): cartão "Cobranças vencidas", com a quantidade e o valor
  em aberto, e o link para o Financeiro com "Só vencidas" marcado. Para a
  secretária, de todos os psicólogos; para o psicólogo, só as dele;
  administrador sem CRP não vê o cartão.

## Telas

### Lista (`/financeiro`)

- Colunas: data do atendimento, paciente (nome social em destaque, DF2-4),
  psicólogo (só para a secretária), valor, pago, saldo, vencimento e situação.
- Situação com texto e cor (Pendente, Parcial, Quitada, Cancelada), e "Vencida"
  marcada quando o vencimento passou e ainda há saldo. Cor nunca sozinha.
- Clicar na linha abre o detalhe. Lista vazia: "Nenhuma cobrança encontrada.".
- Paginação na própria tela, como na F2, se a rota não paginar.

### Detalhe (`/financeiro/:id`)

- Cabeçalho: paciente (link para o cadastro), psicólogo, data e horário do
  atendimento (link para a agenda naquele dia, se simples), valor, pago, saldo,
  vencimento e situação. Cancelada: motivo do cancelamento.
- **Pagamentos:** data, valor, forma e quem registrou.
- **Ações**, conforme perfil e situação (só conveniência, regra 5):

| Ação | Quem vê | Quando |
|---|---|---|
| Registrar pagamento | secretária e psicólogo do atendimento | ativa e com saldo |
| Corrigir pagamento (data e forma) | secretária e psicólogo do atendimento | ativa |
| Excluir pagamento | secretária e psicólogo do atendimento | ativa |
| Alterar vencimento | secretária e psicólogo do atendimento | ativa |
| Alterar valor | só o psicólogo do atendimento | ativa |
| Cancelar cobrança | só o psicólogo do atendimento | ativa e sem pagamentos |

- **Registrar pagamento:** valor preenchido com o saldo (editável), data de hoje
  (sem data futura), forma (Pix, Dinheiro, Cartão de débito, Cartão de crédito,
  Transferência, gravadas como `pix`, `dinheiro`, `cartao_debito`,
  `cartao_credito`, `transferencia`). O 422 de valor acima do saldo mostra o
  `detalhe`.
- **Corrigir pagamento:** só data e forma, com `atualizado_em`. Valor errado se
  corrige excluindo e lançando de novo; a tela explica isso no diálogo.
- **Excluir pagamento:** confirmação.
- **Alterar valor e vencimento:** diálogo com `atualizado_em`; 409 segue a
  DF2-5; o 422 de valor abaixo do pago mostra o `detalhe`.
- **Cancelar cobrança:** motivo (Isenção, Cancelamento no prazo, Cancelamento
  pelo profissional, Erro de lançamento, Outro, gravados como `isencao`,
  `cancelamento_no_prazo`, `cancelamento_pelo_profissional`,
  `erro_lancamento`, `outro`) e o aviso "O cancelamento é definitivo. Valor
  errado se corrige com Alterar valor.". O 409 de cobrança com pagamento mostra
  o `detalhe`.
- Depois de cada ação, o detalhe é lido de novo e a mensagem de sucesso aparece
  no Snackbar.

## Testes

Com a API simulada.

**Dinheiro (DF5-2):** `"0.10"` + `"0.20"` dá `"0,30"` exato; somas grandes; valor
zero; os três totais ignoram canceladas.

**Lista:** filtros chegam à API; o mês padrão é o atual e as setas trocam o
período; "Só vencidas"; a coluna de psicólogo só para a secretária; situação
com texto; "Vencida" marcada; filtros não vão para o endereço; abrir pelo link
do paciente já vem filtrado.

**Detalhe:** a matriz de ações por perfil e situação; registrar pagamento com o
saldo preenchido e o corpo certo (valor com ponto, data, forma); 422 de saldo
mostra o `detalhe`; corrigir não envia valor; excluir pede confirmação;
alterar valor envia `atualizado_em`; secretária não vê Alterar valor nem
Cancelar; cancelar envia o motivo e mostra o aviso de definitivo.

**Atalhos e tela inicial:** "Ver cobrança" na agenda só para quem pode; cartão
de vencidas com quantidade e valor; administrador sem CRP sem menu e sem
cartão.

**Segurança:** depois de navegar pelo financeiro, o `sessionStorage` contém só
o token, o `localStorage` no máximo o `clinica.email`, e o endereço não contém
nome de paciente nem valores.

Ao terminar, rode `npm test` e `npm run build` (e a suíte do backend, se ele
mudar) e informe os resultados. Não faça commit.

## Documentação

- `docs/PLANO_FRONTEND.md`: marcar a F5 e registrar DF5-1 a DF5-4.
- `frontend/README.md`: o teste manual abaixo.

## Teste manual, feito pelo Erick

1. Como psicólogo, marcar um atendimento como realizado (cria a cobrança) e
   abrir "Ver cobrança" pela agenda.
2. Como secretária, abrir o Financeiro, conferir os totais do mês, registrar um
   pagamento parcial e ver a situação "Parcial"; tentar pagar acima do saldo e
   ver a recusa; quitar e ver "Quitada".
3. Corrigir a forma de um pagamento; excluir um pagamento e ver a situação
   voltar.
4. Conferir que a secretária não vê "Alterar valor" nem "Cancelar cobrança".
5. Como psicólogo, alterar o valor de uma cobrança sem pagamento; tentar
   reduzir abaixo do já pago em outra e ver a recusa; cancelar uma cobrança sem
   pagamento com motivo "Isenção".
6. Mudar o vencimento de uma cobrança para ontem e conferir "Vencida" na lista
   e o cartão da tela inicial.
7. Abrir "Ver cobranças" pelo cadastro de um paciente.

## Pontos que precisam de decisão do Erick

1. Recibo ou exportação dos pagamentos (por exemplo, para o Receita Saúde).
   Hoje não existe.
2. Relatório financeiro por período além dos três totais.
3. Qualquer mudança no backend.
4. Qualquer biblioteca nova.
