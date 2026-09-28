# Etapa 4 — Configuração de atendimento e horários

Objetivo: cada psicólogo passa a ter parâmetros de atendimento e uma grade
semanal de horários. É a base que a Etapa 6 vai usar para validar agendamento.

Leia antes o `CLAUDE.md` e, se precisar do detalhe do modelo, o
`docs/ANALISE_BACKEND.md`.

## Bibliotecas

**Nenhuma biblioteca nova.** Tudo é feito com o que já está no
`backend/requirements.txt`.

## O que o banco já garante

Não reimplemente estas regras, apenas traduza o erro:

| Tabela | Restrição | Garantia |
|---|---|---|
| `configuracao_atendimento` | `uq_configuracao_atendimento_psicologo` | uma configuração por psicólogo |
| `configuracao_atendimento` | `ck_..._duracao` | duração maior que zero |
| `configuracao_atendimento` | `ck_..._antecedencia` | antecedência maior ou igual a zero |
| `horario_atendimento` | `uq_horario_atendimento_inicio` | não repete o mesmo início no mesmo dia |
| `horario_atendimento` | `ck_horario_atendimento_dia` | dia entre 1 e 7 |
| `horario_atendimento` | `ck_horario_atendimento_periodo` | hora final maior que a inicial |

**Atenção:** o banco **não** impede blocos sobrepostos. Ele só recusa dois
blocos com o mesmo horário de início. Isso é regra de backend, decidida abaixo.

## Arquivos a criar

| Arquivo | Conteúdo |
|---|---|
| `app/modulos/configuracao/__init__.py` | pacote |
| `app/modulos/configuracao/repositorio.py` | `RepositorioConfiguracaoAtendimento` e `RepositorioHorarioAtendimento` |
| `app/modulos/configuracao/servico.py` | `ServicoConfiguracao` |
| `app/modulos/configuracao/schemas.py` | schemas do Pydantic |
| `app/modulos/configuracao/router.py` | rotas |
| `tests/test_configuracao.py` | testes da etapa |

Configuração e horários formam **um único módulo**, com dois repositórios, um
por tabela, e um serviço só, conforme a arquitetura já definida.

## Arquivos a alterar

| Arquivo | Alteração |
|---|---|
| `app/main.py` | registrar o router novo, versão `0.4.0` |
| `app/modulos/usuarios/servico.py` | criar a configuração ao criar psicólogo (ver abaixo) |
| `app/criar_admin.py` | idem, quando o primeiro usuário for psicólogo |
| `CLAUDE.md` | registrar as quatro decisões novas |
| `docs/PLANO_BACKEND.md` | registrar a Etapa 4 e as decisões |

## Decisões aprovadas pelo Erick nesta etapa

Estas quatro foram decididas agora e valem daqui para a frente:

**D-E4-1. Sobreposição de blocos é recusada pelo backend.** Dois blocos do mesmo
psicólogo no mesmo dia não podem se sobrepor. Blocos encostados são aceitos:
08:00 às 12:00 e 12:00 às 18:00 convivem, mesma lógica do intervalo `[)` usado
na agenda. Resposta em caso de sobreposição: `Conflito` (409).

**D-E4-2. A configuração nasce junto com o psicólogo.** Ao criar um usuário com
perfil `psicologo`, o backend grava também a configuração de atendimento, na
mesma transação, com estes valores iniciais:

| Campo | Valor inicial |
|---|---|
| `duracao_sessao_minutos` | 60 |
| `antecedencia_cancelamento_horas` | 3 |
| `cobra_cancelamento_tardio` | verdadeiro |
| `cobra_falta` | verdadeiro |

Assim nunca existe psicólogo sem configuração. O mesmo vale quando um usuário
existente passa a ter perfil `psicologo` por um `PATCH`: se ainda não houver
configuração, crie com esses valores. Quando um psicólogo deixa de ser
psicólogo, **a configuração é mantida**, e volta a ser usada se ele voltar ao
perfil. Não apague.

**D-E4-3. Bloco de horário pode ser excluído de verdade.** Bloco de horário é
configuração, não histórico, então o `DELETE` é físico. A exclusão é gravada na
auditoria com a ação `excluir`. Agendamentos já marcados não são afetados: a
grade define o que se pode marcar, não o que já foi marcado.

**D-E4-4. Leitura é liberada para qualquer usuário autenticado.** Qualquer
usuário logado lê a configuração e a grade de qualquer psicólogo, porque a
secretária precisa disso para marcar atendimento e não há dado clínico nem
pessoal sensível nessas tabelas. A **escrita** continua pela V6.

## Regras de negócio

**Permissão de escrita (V6):**
- O psicólogo edita a própria configuração e os próprios horários.
- Quem tem `acesso_administrativo` edita os de qualquer psicólogo.
- Qualquer outro caso é `AcessoNegado` (403). A secretária só lê.

**Alvo da operação:**
- O usuário indicado na rota precisa existir e ter perfil `psicologo`. Não tendo,
  responda `RegraViolada` (422) com mensagem clara. Usuário inexistente é
  `NaoEncontrado` (404).
- Não é preciso que o psicólogo esteja ativo: um administrador pode ajustar a
  configuração de alguém desativado.

**Configuração de atendimento:**
- A escrita é um `PUT` que substitui os quatro campos de uma vez. Não existe
  `POST`, porque a configuração já nasce com o psicólogo, nem `DELETE`.
- O schema valida `duracao_sessao_minutos` maior que zero e
  `antecedencia_cancelamento_horas` maior ou igual a zero, com mensagem em
  português, antes de o banco recusar.
- Controle otimista por `atualizado_em`, como em todo `UPDATE` do sistema.

**Grade de horários:**
- Cada bloco tem dia da semana, hora de início e hora de fim.
- Dia da semana em ISO 8601: 1 é segunda-feira e 7 é domingo. Já está no
  `CLAUDE.md`.
- Bloco não cruza a meia-noite, porque o banco exige hora final maior que a
  inicial. Quem atende das 22h à 1h cadastra dois blocos, em dias diferentes.
- **Sobreposição:** antes de gravar, o serviço lê os blocos do mesmo psicólogo
  naquele dia da semana com `SELECT ... FOR UPDATE`, dentro da mesma transação, e
  recusa se houver interseção. O bloqueio evita que duas requisições simultâneas
  criem uma sobreposição que nenhuma das duas viu. Na alteração, o próprio bloco
  é excluído da comparação.
- Blocos encostados são aceitos. A comparação é a mesma da agenda: dois
  intervalos se sobrepõem quando `inicio_a < fim_b` e `inicio_b < fim_a`.
- Alterar usa controle otimista por `atualizado_em`.
- O início repetido no mesmo dia já é recusado pelo banco, com `23505`. Confirme
  que a tradução devolve 409 com mensagem compreensível, e acrescente a mensagem
  de `uq_horario_atendimento_inicio` em `erros_banco.py` se ainda não existir.

**Auditoria:** grave na mesma transação da operação, como sempre.

| Operação | Ação | Entidade |
|---|---|---|
| Configuração criada junto com o psicólogo | `criar` | `configuracao_atendimento` |
| Configuração alterada | `editar` | `configuracao_atendimento` |
| Bloco criado | `criar` | `horario_atendimento` |
| Bloco alterado | `editar` | `horario_atendimento` |
| Bloco excluído | `excluir` | `horario_atendimento` |

Os dois nomes de entidade já constam do `CHECK` de `log_auditoria`, não precisa
alterar o banco.

## Rotas

| Método e caminho | Quem pode | O que faz |
|---|---|---|
| `GET /api/usuarios/{id}/configuracao` | autenticado | Lê a configuração do psicólogo |
| `PUT /api/usuarios/{id}/configuracao` | próprio ou administrativo | Substitui a configuração |
| `GET /api/usuarios/{id}/horarios` | autenticado | Lista a grade, ordenada por dia e hora |
| `POST /api/usuarios/{id}/horarios` | próprio ou administrativo | Cria um bloco |
| `PATCH /api/horarios/{id}` | próprio ou administrativo | Altera dia, início ou fim |
| `DELETE /api/horarios/{id}` | próprio ou administrativo | Exclui o bloco |

O `{id}` das três primeiras é o identificador do usuário psicólogo. Não use a
palavra `eu` nessas rotas: o frontend já conhece o próprio identificador, porque
`GET /api/usuarios/eu` o devolve.

Nas rotas de bloco individual, o serviço carrega o bloco, descobre de qual
psicólogo ele é e só então aplica a permissão.

## Testes

No mínimo, além de manter os 103 já existentes passando:

**Criação automática:** criar usuário com perfil `psicologo` cria a configuração
com os quatro valores iniciais; criar `secretaria` ou `administrador` não cria
nada; alterar um usuário para `psicologo` cria a configuração se não houver;
tirar o perfil `psicologo` não apaga a configuração; a auditoria registra a
criação.

**Configuração:** o psicólogo altera a própria; outro psicólogo recebe 403; quem
tem acesso administrativo altera a de qualquer um; a secretária recebe 403 na
escrita e 200 na leitura; duração zero ou negativa e antecedência negativa dão
422; `atualizado_em` desatualizado dá 409; usuário que não é psicólogo dá 422;
usuário inexistente dá 404.

**Grade:** cria bloco; dia fora de 1 a 7 dá 422; hora final menor ou igual à
inicial dá 422; bloco sobreposto dá 409; bloco encostado é aceito; mesmo horário
de início no mesmo dia dá 409; a listagem vem ordenada por dia e hora.

**Alteração e exclusão:** `PATCH` altera; `PATCH` que criaria sobreposição dá
409; `PATCH` que mantém o mesmo horário do próprio bloco é aceito, ou seja, o
bloco não conflita consigo mesmo; `atualizado_em` desatualizado dá 409; `DELETE`
remove e grava auditoria com ação `excluir`; a secretária recebe 403 nas três
operações.

Ao terminar, rode `pytest -v` e informe o resultado.

## Pontos que precisam de decisão do Erick

Se algum destes aparecer durante a implementação, pergunte antes de decidir:

1. Limite máximo para `duracao_sessao_minutos`. Hoje só existe o mínimo, que é
   maior que zero. Uma sessão de 600 minutos seria aceita. Ainda não foi
   definido teto, e inventar um é mudar requisito.
2. Quantidade máxima de blocos por dia ou por semana. Não existe regra.
3. Validar se a duração da sessão cabe dentro dos blocos cadastrados, por
   exemplo um bloco de 30 minutos com sessão de 60. Faz sentido, mas é regra
   nova, e provavelmente pertence à Etapa 6, junto da validação de agendamento.
