# Etapa 6 — Agendamentos e recorrência

Objetivo: montar a agenda, que é o centro do sistema. Criar, editar, confirmar e
cancelar agendamentos, marcar realizado e falta, e gerar séries semanais ou
quinzenais.

Leia antes o `CLAUDE.md` e, se precisar do detalhe do modelo, o
`docs/ANALISE_BACKEND.md`. As regras V2, V4, V8 e V12 do `CLAUDE.md` valem
integralmente aqui.

## Bibliotecas

**Nenhuma biblioteca nova.** Datas e fuso com `datetime` e `zoneinfo`.

## O que o banco já garante

Não reimplemente estas regras, apenas traduza o erro:

| Restrição | Garantia |
|---|---|
| `ex_agendamento_sobreposicao` | o mesmo psicólogo não tem dois agendamentos sobrepostos; intervalo `[)`, então encostados são aceitos; cancelados liberam o horário e faltas continuam ocupando |
| `ck_agendamento_periodo` | fim depois do início |
| `ck_agendamento_modalidade` | `presencial` ou `online` |
| `ck_agendamento_status` | os cinco estados |
| `ck_agendamento_cancelamento` | `cancelado_em` e `origem_cancelamento` preenchidos se, e somente se, o status for `cancelado` |
| `trg_agendamento_com_sessao` | agendamento com sessão não muda paciente, psicólogo, horário nem status |

A sobreposição é a garantia mais importante, e já está no banco. **Não faça
checagem prévia de sobreposição no agendamento único**: deixe o `INSERT` tentar
e traduza o 23P01. A única exceção é a série recorrente, explicada adiante.

Os campos `google_event_id` e `google_sincronizado_em` ficam intocados nesta
etapa. São da Etapa 10.

## Arquivos a criar

| Arquivo | Conteúdo |
|---|---|
| `app/modulos/agenda/__init__.py` | pacote |
| `app/modulos/agenda/repositorio.py` | `RepositorioAgendamento` |
| `app/modulos/agenda/servico.py` | `ServicoAgenda` |
| `app/modulos/agenda/recorrencia.py` | geração das datas de uma série |
| `app/modulos/agenda/schemas.py` | schemas do Pydantic |
| `app/modulos/agenda/router.py` | rotas |
| `tests/test_agenda.py` | testes da etapa |

## Arquivos a alterar

| Arquivo | Alteração |
|---|---|
| `app/main.py` | registrar o router, versão `0.6.0` |
| `app/modulos/pacientes/repositorio.py` | remover `contar_agendamentos_futuros_em_aberto`, que se muda para o `RepositorioAgendamento` |
| `app/modulos/pacientes/servico.py` | passar a usar o método no `RepositorioAgendamento` |
| `app/erros_banco.py` | conferir as mensagens das restrições da tabela; acrescentar as que faltarem |
| `CLAUDE.md` | registrar D-E6-1 a D-E6-5, a regra de dependência entre módulos e marcar a Etapa 6 |
| `docs/PLANO_BACKEND.md` | registrar a Etapa 6, as decisões e as pendências para as Etapas 7 e 8 |
| `backend/README.md` | etapa atual e a pasta nova na árvore |

**Regra de dependência entre módulos**, a registrar no `CLAUDE.md`: um módulo
pode importar o **repositório** de outro, nunca o **serviço**. O `ServicoAgenda`
usa o `RepositorioPaciente` e o `RepositorioUsuario`; o `ServicoPaciente` usa o
`RepositorioAgendamento`. Assim não há import circular, como já foi feito na
Etapa 4.

Se a `hoje()` que ficou no `schemas.py` de pacientes também for necessária aqui,
mova-a para um lugar compartilhado, como foi combinado na Etapa 5.

## Decisões aprovadas pelo Erick nesta etapa

**D-E6-1. Agendamento fora da grade é recusado.** O agendamento precisa caber
inteiro dentro de um único bloco de `horario_atendimento` do psicólogo, no dia da
semana correspondente. A comparação é feita no horário local de São Paulo:
converta início e fim para o fuso configurado, pegue o dia da semana ISO e
confira se existe um bloco com `hora_inicio <= início local` e
`hora_fim >= fim local`. Início e fim precisam cair na mesma data local. Fora da
grade responde `RegraViolada` (422), com mensagem dizendo o dia e o horário
recusados.

**D-E6-2. Série recorrente é tudo ou nada.** Se qualquer ocorrência colidir com
outro agendamento, cair fora da grade ou estiver no passado, **nenhuma** é
gravada, e a resposta lista cada data com problema e o motivo. Não havendo
problema, todas são gravadas na mesma transação, com o mesmo
`grupo_recorrencia_id`.

Aqui, e só aqui, é preciso checar sobreposição antes de gravar, porque o
`EXCLUDE` recusaria na primeira colisão e não permitiria listar todas. Faça a
checagem prévia de cada ocorrência contra a agenda existente e também das
ocorrências entre si. O `EXCLUDE` continua sendo a garantia final: se, apesar da
checagem, o `INSERT` falhar por corrida, traduza o erro e desfaça tudo.

**D-E6-3. As três transições finais funcionam desde já, sem cobrança.**
`realizado`, `falta` e cancelamento pelo paciente são implementados nesta etapa,
porque a Etapa 7 precisa de agendamento realizado para criar sessão. A cobrança,
e a decisão de cobrar ou não da V1, entram na Etapa 8, que voltará nessas
transições para gravar a cobrança na mesma transação. Deixe um comentário em
cada uma dizendo isso.

Registre como pendência da Etapa 8: faltas e cancelamentos pelo paciente
gravados antes dela não terão decisão de cobrança. No banco de desenvolvimento
isso não importa.

**D-E6-4. Regras de tempo.** Não se cria agendamento com início no passado, nem
se altera um agendamento para um início no passado. `realizado` e `falta` só
podem ser marcados depois do horário de início. As duas recusas respondem
`RegraViolada` (422). Não há restrição de tempo para confirmar nem cancelar.

**D-E6-5. O administrador tem, na agenda, o mesmo acesso da secretária.** O
perfil `administrador` existe para quem gerencia o sistema e dá suporte aos
usuários, e precisa conseguir corrigir um agendamento. Ele cria, edita, confirma
e cancela pelo profissional, e pode trocar o psicólogo de um agendamento. Como a
secretária, **não** marca `realizado`, `falta` nem cancelamento pelo paciente,
que são decisões clínicas do psicólogo pela V2, e não tem acesso a dado clínico.

## Regras de negócio

**Criação de agendamento único:**
- Campos: `paciente_id`, `psicologo_id`, `inicio`, `modalidade` e, opcionalmente,
  `fim`.
- Sem `fim`, ele é calculado como `inicio` mais a `duracao_sessao_minutos` da
  configuração do psicólogo. Com `fim` informado, vale o informado, desde que
  depois do início.
- Datas sem fuso são interpretadas no fuso configurado. Datas com fuso são
  aceitas como vieram.
- O paciente precisa existir e estar **ativo**. Paciente inativo é recusado com
  `RegraViolada` (422).
- O psicólogo precisa existir, ter perfil `psicologo` e estar ativo.
- O status nasce `agendado`.

**Bloqueios na criação**, dentro da mesma transação:
- A linha do paciente é lida com `SELECT ... FOR SHARE`. Isso fecha a corrida
  registrada na Etapa 5: a desativação bloqueia o paciente com `FOR UPDATE`, que
  conflita com o `FOR SHARE`, então ou o agendamento espera a desativação, ou a
  desativação espera o agendamento e depois o conta. Várias criações para o mesmo
  paciente não se bloqueiam entre si.
- A linha do psicólogo em `usuario` é lida com `SELECT ... FOR SHARE`, pelo mesmo
  raciocínio: as escritas na grade, da Etapa 4, bloqueiam essa linha com
  `FOR UPDATE`, então a grade não muda no meio da checagem.
- Deixe um comentário curto explicando os dois bloqueios.

**Edição (`PATCH`):**
- Permitida só com status `agendado` ou `confirmado`. Em estado final, 409.
- Campos editáveis: `inicio`, `fim`, `modalidade`, `paciente_id` e `psicologo_id`.
- Mudando horário ou psicólogo, revalide a grade e as regras de tempo. Mudando o
  paciente, revalide que ele está ativo. Os mesmos bloqueios da criação valem.
- A sobreposição, de novo, fica com o `EXCLUDE`.
- Controle otimista por `atualizado_em`.

**Transições de status**, pela V8:

| De | Para | Quem pode | Condições |
|---|---|---|---|
| `agendado` | `confirmado` | secretária ou o psicólogo do agendamento | nenhuma |
| `agendado` ou `confirmado` | `cancelado`, origem `profissional` | secretária ou o psicólogo do agendamento | nenhuma |
| `agendado` ou `confirmado` | `cancelado`, origem `paciente` | só o psicólogo do agendamento | nenhuma |
| `agendado` ou `confirmado` | `falta` | só o psicólogo do agendamento | depois do início |
| `agendado` ou `confirmado` | `realizado` | só o psicólogo do agendamento | depois do início; prontuário do paciente não encerrado (V4) |

- `realizado`, `falta` e `cancelado` são finais. Qualquer transição a partir deles
  responde 409.
- Cancelar grava `cancelado_em` e `origem_cancelamento` juntos com o status, para
  respeitar o `CHECK`.
- As transições leem o agendamento com `SELECT ... FOR UPDATE` e conferem o status
  atual dentro da transação. Não exigem `atualizado_em`.
- **V4:** se o paciente tiver prontuário com `situacao = 'encerrado'`, marcar
  `realizado` é recusado com 422. Sem prontuário, é permitido. A tabela
  `prontuario` já existe, mas o módulo só nasce na Etapa 7: coloque a consulta no
  `RepositorioAgendamento`, com um comentário dizendo que ela se muda para o
  `RepositorioProntuario` na Etapa 7. Nos testes, grave o prontuário direto por
  SQL, como a Etapa 5 fez com agendamentos.

**Permissões:**
- Leitura liberada a qualquer usuário autenticado, coerente com a D-E5-2: horário
  e nome do paciente são dados cadastrais, não clínicos.
- Criação e edição: a secretária e o administrador, para qualquer psicólogo; o
  psicólogo, só na própria agenda. Só a secretária e o administrador podem trocar
  o psicólogo de um agendamento (D-E6-5).
- Onde a tabela de transições diz "secretária", leia "secretária ou
  administrador".

**Recorrência (V12):**
- Campos: os da criação única, mais `frequencia` (`semanal` ou `quinzenal`) e
  `data_final`, inclusiva.
- A primeira ocorrência é a data e hora informadas. As seguintes somam 7 ou 14
  dias **no horário local**, mantendo o mesmo horário de relógio, e só então são
  convertidas para `timestamptz`. Isso protege a série de qualquer mudança de
  fuso horário.
- A geração das datas fica em `recorrencia.py`, como função pura, sem banco, para
  ser testada isoladamente.
- Sem teto de quantidade, conforme a V12.

**Listagem:** filtros opcionais por `psicologo_id`, `paciente_id`, `status`, e por
período, com `de` e `ate`. Ordenada por `inicio`. Os índices
`ix_agendamento_psicologo_inicio` e `ix_agendamento_paciente_inicio` atendem esses
filtros.

**Auditoria**, sempre na mesma transação:

| Operação | Ação | Entidade |
|---|---|---|
| Agendamento criado, inclusive cada ocorrência de uma série | `criar` | `agendamento` |
| Edição e qualquer transição de status | `editar` | `agendamento` |

## Rotas

| Método e caminho | Quem pode | O que faz |
|---|---|---|
| `GET /api/agendamentos` | autenticado | Lista, com filtros |
| `POST /api/agendamentos` | secretária, administrador ou psicólogo | Cria um agendamento |
| `POST /api/agendamentos/recorrentes` | secretária, administrador ou psicólogo | Cria uma série |
| `GET /api/agendamentos/{id}` | autenticado | Detalhe |
| `PATCH /api/agendamentos/{id}` | secretária, administrador ou psicólogo | Altera horário, modalidade, paciente ou psicólogo |
| `POST /api/agendamentos/{id}/confirmar` | secretária, administrador ou psicólogo | Confirma |
| `POST /api/agendamentos/{id}/cancelar` | depende da origem | Cancela, com `origem` no corpo |
| `POST /api/agendamentos/{id}/realizado` | psicólogo do agendamento | Marca realizado |
| `POST /api/agendamentos/{id}/falta` | psicólogo do agendamento | Marca falta |

## Testes

No mínimo, além de manter os 235 existentes passando:

**Criação:** cria dentro da grade; recusa fora da grade, antes e depois do
bloco; recusa quando o fim ultrapassa o bloco; aceita encostado no início e no fim
do bloco; recusa paciente inativo; recusa psicólogo inativo ou sem perfil de
psicólogo; recusa início no passado; calcula o fim pela duração da configuração
quando ele não vem; aceita o fim informado; interpreta data sem fuso no fuso
configurado.

**Sobreposição:** horário sobreposto dá 409 com a mensagem do banco; encostado é
aceito; horário de um cancelado pode ser reutilizado; horário de uma falta não
pode.

**Recorrência:** a função pura gera as datas certas para semanal e quinzenal, com
a data final inclusiva; a série válida grava todas as ocorrências com o mesmo
`grupo_recorrencia_id`; uma colisão no meio impede a série inteira e a resposta
lista a data; duas ocorrências da própria série colidindo entre si também
impedem; ocorrência fora da grade impede; nada fica gravado quando a série é
recusada.

**Transições:** confirma; cancela pelo profissional e pelo paciente, gravando
`cancelado_em` e `origem`; marca realizado e falta depois do início; recusa antes
do início; recusa qualquer transição a partir de estado final; realizado com
prontuário encerrado dá 422, e com prontuário em acompanhamento funciona.

**Permissões:** a secretária cria e confirma, mas não marca realizado, falta nem
cancela pelo paciente; o administrador tem exatamente o mesmo acesso da
secretária, inclusive as mesmas recusas; um psicólogo não mexe na agenda de outro;
só a secretária e o administrador trocam o psicólogo; qualquer autenticado lê.

**Edição:** altera horário revalidando grade e sobreposição; recusa edição em
estado final; `atualizado_em` desatualizado dá 409.

**Concorrência:** desativar o paciente e criar agendamento para ele, em duas
transações simultâneas, não termina com agendamento aberto para paciente
inativo. Remova o bloqueio por um momento e confirme que o teste falha, como foi
feito nas Etapas 4 e 5.

**Integração com a Etapa 5:** a desativação de paciente continua recusando
agendamento futuro em aberto, agora usando o método no `RepositorioAgendamento`.

**Auditoria:** registra criação, edição e cada transição.

Ao terminar, rode `pytest -v` no banco local e informe o resultado. Rode também
uma vez contra o banco remoto, sem alterar o `.env`, como na investigação de
desempenho.

## Pontos que precisam de decisão do Erick

Se algum destes aparecer durante a implementação, pergunte antes de decidir:

1. Operações sobre a série inteira, como cancelar esta ocorrência e as próximas.
   Hoje cada ocorrência é independente.
2. Obrigar a duração a ser igual à da configuração. Hoje o fim informado é aceito
   livremente.
3. Restrição de tempo para cancelar, por exemplo impedir cancelar um agendamento
   cujo horário já passou.
4. A classificação de cancelamento tardio, pela `antecedencia_cancelamento_horas`
   da configuração. Ela só tem efeito sobre cobrança, então fica para a Etapa 8.
