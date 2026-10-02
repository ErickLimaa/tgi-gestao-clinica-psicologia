# Etapa 8: Cobranças e pagamentos

Objetivo: criar a parte financeira. Cobrança gerada pelas transições do
agendamento, decisão de cobrar ou não uma falta ou um cancelamento pelo
paciente, registro de pagamentos parciais e situação financeira calculada.

Leia antes o `CLAUDE.md` e, se precisar do detalhe, as seções 5.7, R1 a R5 e a
matriz da R8 do `docs/ANALISE_BACKEND.md`. As regras V1, V2, V3 e V7 do
`CLAUDE.md` valem integralmente aqui. Esta etapa também fecha a pendência da
D-E6-3: as transições `realizado`, `falta` e cancelamento pelo paciente passam a
tratar a cobrança na mesma transação.

## Bibliotecas

**Nenhuma biblioteca nova.** Valores em dinheiro usam `Decimal`, nunca `float`.

## O que o banco já garante

| Restrição | Garantia |
|---|---|
| `uq_cobranca_agendamento` | no máximo uma cobrança por agendamento |
| `ck_cobranca_valor` | valor da cobrança maior ou igual a zero |
| `ck_cobranca_motivo` | `isencao`, `cancelamento_no_prazo`, `cancelamento_pelo_profissional`, `erro_lancamento` ou `outro` |
| `ck_cobranca_cancelamento` | `cancelada` e `motivo_cancelamento` sempre coerentes |
| `ck_pagamento_valor` | valor do pagamento maior que zero |
| `ck_pagamento_forma` | `pix`, `dinheiro`, `cartao_debito`, `cartao_credito` ou `transferencia` |
| `ix_cobranca_vencimento_ativa` | índice de vencimento só das cobranças ativas |
| `ix_pagamento_cobranca`, `ix_pagamento_data` | índices de pagamento |

**O que o banco não garante**, e por isso é trabalho desta etapa: que a soma dos
pagamentos não passe do valor da cobrança, que uma cobrança cancelada não
receba pagamento e que o valor nunca fique abaixo do que já foi pago.

A cobrança **não tem coluna de situação**. Pendente, parcial e quitada são
calculadas a partir da soma dos pagamentos. Não proponha coluna nova.

## Arquivos

Crie o módulo `app/modulos/financeiro/`, com `__init__.py`, `repositorio.py`
(`RepositorioCobranca` e `RepositorioPagamento`), `servico.py`
(`ServicoFinanceiro`), `schemas.py` e `router.py`, e o arquivo
`tests/test_financeiro.py`.

Altere o módulo da agenda (`servico.py`, `schemas.py` e `router.py`), porque as
transições passam a tratar a cobrança; `app/erros_banco.py`; `app/main.py`
(router e versão `0.13.0`); `CLAUDE.md`; `docs/PLANO_BACKEND.md`; e
`backend/README.md`.

**Regra de dependência:** o `ServicoAgenda` não pode importar o
`ServicoFinanceiro`. Ele usa o `RepositorioCobranca` diretamente, como manda o
`CLAUDE.md`. A regra de cálculo do valor da cobrança, usada pela agenda e pelo
financeiro, não pode ficar duplicada. Proponha no plano onde ela fica.

## Decisões aprovadas pelo Erick nesta etapa

**D-E8-1. Marcar `realizado` cria a cobrança automaticamente.** Na mesma
transação da mudança de status. O valor é o `valor_sessao_acordado` do
paciente, copiado no momento da criação. O psicólogo pode informar outro valor
na própria requisição. Se o paciente não tem valor acordado e nenhum valor foi
informado, a requisição é recusada com 422, pedindo o valor. A data de
vencimento é opcional.

**D-E8-2. Acesso ao financeiro, como na matriz da R8 e na V7.**
- **Secretária:** vê todas as cobranças, registra, corrige e exclui pagamentos,
  e altera a data de vencimento. **Não decide** cobrança: não altera valor, não
  cancela cobrança e não marca falta nem cancelamento pelo paciente.
- **Psicólogo:** vê só as cobranças dos próprios atendimentos. É o único que
  decide: cobrar ou não, valor e cancelamento da cobrança. Também registra,
  corrige e exclui pagamentos dos próprios atendimentos.
- **Administrador sem CRP:** nenhum acesso ao financeiro (403), apesar da
  D-E6-5, que vale só para a agenda.
- `acesso_administrativo` não amplia o acesso financeiro. O psicólogo autônomo
  com a flag acessa como psicólogo.

**D-E8-3. O backend sugere a decisão de cobrança.** Uma rota de consulta
calcula, para um agendamento em aberto, a sugestão que a tela usa para deixar a
decisão pré-marcada (opção (i) da P3). A sugestão **nunca decide nada**: a
decisão continua sendo o campo `cobrar`, obrigatório, enviado pelo psicólogo.

- Falta: sugere cobrar se `cobra_falta` for verdadeiro.
- Cancelamento pelo paciente: é tardio se faltarem menos de
  `antecedencia_cancelamento_horas` até o início, contando a partir de agora;
  sugere cobrar se for tardio e `cobra_cancelamento_tardio` for verdadeiro.
- Valor sugerido: o `valor_sessao_acordado` do paciente, ou `null`.
- Psicólogo sem configuração: sugere não cobrar, e os campos da configuração
  vêm `null`.
- Só para agendamento `agendado` ou `confirmado`; nos outros, 409. Só o
  psicólogo do agendamento consulta. Não grava auditoria.

**D-E8-4. Pagamento com data no futuro é recusado** com 422, na criação e na
correção.

## Regras de negócio

### Transições da agenda (alteração da Etapa 6)

As rotas continuam as mesmas. Mantenha os campos atuais do corpo e acrescente:

| Rota | Campos novos | Efeito |
|---|---|---|
| `POST /api/agendamentos/{id}/realizado` | `valor` e `data_vencimento`, opcionais | cria a cobrança (D-E8-1) |
| `POST /api/agendamentos/{id}/falta` | `cobrar`, **obrigatório**; `valor` e `data_vencimento`, opcionais | com `cobrar = true`, cria a cobrança; com `false`, não cria |
| `POST /api/agendamentos/{id}/cancelar`, origem `paciente` | `cobrar`, **obrigatório**; `valor` e `data_vencimento`, opcionais | igual à falta |
| `POST /api/agendamentos/{id}/cancelar`, origem `profissional` | nenhum | nunca cria cobrança; enviar `cobrar` dá 422 |

- **V1:** falta ou cancelamento pelo paciente sem cobrança significa que o
  psicólogo decidiu não cobrar. A decisão é **definitiva**: não existe rota para
  criar cobrança depois. A auditoria `editar` / `agendamento` registra quem
  decidiu e quando.
- Com `cobrar = true`, o valor segue a mesma regra da D-E8-1.
- `valor` ou `data_vencimento` enviados com `cobrar = false` dão 422.
- A mudança de status, a cobrança e as duas linhas de auditoria ficam na
  **mesma transação**. Se a cobrança falhar, o status não muda.
- A resposta da transição passa a trazer o id da cobrança criada, ou `null`.
- Faltas e cancelamentos gravados antes desta etapa ficam sem decisão
  registrada, como previsto na D-E6-3. Não crie migração para eles.

### Cobrança

- Nasce **só** pelas transições acima. Não há rota de criação manual.
- `PATCH /api/cobrancas/{id}`: `valor` (só o psicólogo do atendimento) e
  `data_vencimento` (psicólogo ou secretária). Só em cobrança ativa; cancelada
  dá 409. Controle otimista por `atualizado_em`.
- O valor nunca fica abaixo do total já pago (422, informando o total pago). A
  alteração lê a cobrança com `SELECT ... FOR UPDATE`, o mesmo bloqueio do
  pagamento.
- `POST /api/cobrancas/{id}/cancelar`: só o psicólogo do atendimento, com
  `motivo` da lista do banco. Só sem pagamentos (V3); com pagamento, 409. O
  cancelamento é **definitivo**: não há reativação, e o `uq_cobranca_agendamento`
  impede criar outra para o mesmo agendamento. Valor errado se corrige editando,
  não cancelando. Também usa `FOR UPDATE`.
- **Situação calculada:** `cancelada`; senão `quitada` (total pago igual ao
  valor), `parcial` (pago maior que zero e menor que o valor) ou `pendente`
  (nada pago). Uma cobrança de valor zero sai como `quitada`.

### Pagamento

- `POST /api/cobrancas/{id}/pagamentos`: `valor`, `data_pagamento` e
  `forma_pagamento`. `registrado_por` é o usuário logado.
- Processamento, na mesma transação (R3): ler a cobrança com
  `SELECT ... FOR UPDATE`; recusar se cancelada (409); somar os pagamentos
  existentes; recusar se a soma mais o novo valor passar do valor da cobrança
  (422, informando o saldo restante); gravar o pagamento e a auditoria.
- `PATCH /api/pagamentos/{id}`: só `data_pagamento` e `forma_pagamento` (V3),
  com controle otimista. Valor errado se corrige excluindo e lançando de novo.
- `DELETE /api/pagamentos/{id}`: exclusão real, com o mesmo `FOR UPDATE` na
  cobrança e auditoria `excluir`. Limitação conhecida, já registrada na V3: o
  log guarda o id, mas não o valor apagado.
- Paciente inativo não impede pagamento.

### Listagem e detalhe

- `GET /api/cobrancas`: filtros opcionais por `paciente_id`, `psicologo_id`,
  `situacao`, `vencidas` (vencimento antes de hoje, no fuso da clínica, e
  situação `pendente` ou `parcial`) e período do atendimento, com `de` e `ate`
  no formato da D-E6-8. Para o psicólogo, o filtro pelo próprio id é aplicado
  sempre, mesmo que ele envie outro. Ordem por data do atendimento.
- Cada item traz: cobrança, `agendamento_id`, data do atendimento, status do
  agendamento, paciente (id e nome), psicólogo (id e nome), `valor`,
  `total_pago`, `saldo`, `situacao`, `data_vencimento`, `cancelada` e
  `motivo_cancelamento`. A soma vem do banco, por `JOIN` (regra da leitura).
- `GET /api/cobrancas/{id}`: o mesmo, com a lista de pagamentos.

### Bloqueios

Todos os caminhos que mexem em dinheiro de uma cobrança leem a linha da
cobrança com `FOR UPDATE` antes de conferir: registrar pagamento, excluir
pagamento, alterar valor e cancelar. Assim, dois pagamentos ao mesmo tempo não
passam do valor, um valor reduzido não fica abaixo de um pagamento recém-gravado
e uma cobrança não é cancelada enquanto recebe um pagamento. Comente cada
bloqueio.

### Auditoria

Sempre na mesma transação:

| Operação | Ação | Entidade |
|---|---|---|
| Cobrança criada pela transição | `criar` | `cobranca` |
| Cobrança alterada ou cancelada | `editar` | `cobranca` |
| Pagamento registrado | `criar` | `pagamento` |
| Pagamento corrigido | `editar` | `pagamento` |
| Pagamento excluído | `excluir` | `pagamento` |

A transição continua gravando `editar` / `agendamento`, como hoje.

## Rotas novas

| Método e caminho | Quem pode | O que faz |
|---|---|---|
| `GET /api/agendamentos/{id}/sugestao-cobranca` | psicólogo do agendamento | Sugestão da D-E8-3 |
| `GET /api/cobrancas` | secretária; psicólogo (só as próprias) | Lista com situação calculada |
| `GET /api/cobrancas/{id}` | secretária; psicólogo do atendimento | Detalhe com pagamentos |
| `PATCH /api/cobrancas/{id}` | valor: psicólogo; vencimento: os dois | Altera |
| `POST /api/cobrancas/{id}/cancelar` | psicólogo do atendimento | Cancela, com motivo |
| `POST /api/cobrancas/{id}/pagamentos` | secretária; psicólogo do atendimento | Registra pagamento |
| `PATCH /api/pagamentos/{id}` | secretária; psicólogo do atendimento | Corrige data e forma |
| `DELETE /api/pagamentos/{id}` | secretária; psicólogo do atendimento | Exclui |

## Testes

No mínimo, além de manter os 477 existentes passando:

**Transições:** `realizado` cria a cobrança com o valor acordado; com valor
informado, usa o informado; sem valor acordado e sem valor informado, 422 e o
status não muda; falta e cancelamento pelo paciente sem `cobrar` dão 422; com
`cobrar = true` criam a cobrança; com `false` não criam; cancelamento pelo
profissional nunca cria, e enviar `cobrar` dá 422; `valor` com `cobrar = false`
dá 422; tudo na mesma transação (se a gravação da cobrança falhar, o status não
muda); a resposta traz o id da cobrança ou `null`; auditoria das duas
entidades.

**Sugestão:** falta segue o `cobra_falta`; cancelamento é tardio dentro do prazo
e não tardio fora dele; sem configuração, sugere não cobrar; agendamento em
estado final dá 409; secretária e outro psicólogo recebem 403.

**Cobrança:** situação `pendente`, `parcial`, `quitada` e `cancelada` calculadas
certo, inclusive valor zero; alterar valor abaixo do total pago dá 422; alterar
cobrança cancelada dá 409; `atualizado_em` desatualizado dá 409; cancelar com
pagamento dá 409; cancelar sem pagamento funciona e é definitivo; motivo fora da
lista dá 422.

**Pagamento:** pagamento parcial e quitação; pagamento acima do saldo dá 422 com
o saldo restante; pagamento em cobrança cancelada dá 409; data futura dá 422
(D-E8-4); forma fora da lista dá 422; corrigir data e forma funciona; tentar
corrigir o valor dá 422; excluir funciona e a situação volta a ser recalculada.

**Listagem:** cada filtro, inclusive `vencidas` e `situacao`; o psicólogo vê só
as próprias, mesmo enviando outro `psicologo_id`; os totais batem com a soma dos
pagamentos.

**Permissões:** a matriz da D-E8-2 inteira, inclusive administrador sem CRP
recebendo 403 em todas as rotas e secretária recebendo 403 ao alterar valor,
cancelar cobrança e consultar a sugestão.

**Concorrência**, com duas transações e controle negativo (retirar o bloqueio
por um momento e ver o teste falhar):
- dois pagamentos simultâneos cuja soma passa do valor: um é recusado;
- reduzir o valor e registrar pagamento ao mesmo tempo: o total pago nunca fica
  acima do valor;
- cancelar a cobrança e registrar pagamento ao mesmo tempo: nunca termina com
  cobrança cancelada e com pagamento.

**Auditoria:** cada operação da tabela grava a linha certa.

Ao terminar, rode a suíte completa no banco local e informe o resultado.

## Pontos que precisam de decisão do Erick

Se algum destes aparecer, pergunte antes de decidir:

1. Relatórios financeiros, como total recebido por mês. A IA da Etapa 11 vai
   precisar de números agregados; não crie relatório antes disso.
2. Recibo ou integração com a Receita Saúde. Ficou fora do projeto.
3. Qualquer coluna nova, como situação da cobrança ou estorno de pagamento. O
   `001` não muda.
