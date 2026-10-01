# Etapa 7: Prontuário e sessão

Objetivo: registrar o atendimento clínico. Prontuário do paciente, sessões com
rascunho e finalização, adendos, encerramento e reabertura do prontuário, com
todo o conteúdo clínico cifrado e acesso restrito ao psicólogo responsável.

É a etapa mais sensível do sistema. Leia antes o `CLAUDE.md` e, se precisar do
detalhe do modelo, o `docs/ANALISE_BACKEND.md`. As regras V4, V5 e a D-E6-7 do
`CLAUDE.md` valem integralmente aqui.

## Bibliotecas

**Nenhuma biblioteca nova.** A cifragem usa o `app/seguranca/cripto.py`, criado
na Etapa 10 justamente para ser reaproveitado aqui.

## O que o banco já garante

Não reimplemente estas regras como garantia final, apenas traduza o erro:

| Objeto | Garantia |
|---|---|
| `uq_prontuario_paciente` | um prontuário por paciente |
| `ck_prontuario_situacao` | `em_acompanhamento` ou `encerrado` |
| `ck_prontuario_encerramento_motivo` | `alta`, `encaminhamento`, `desistencia` ou `outro` |
| `trg_prontuario_encerramento_somente_insercao` | encerramento não é alterado nem excluído |
| `uq_sessao_agendamento` | uma sessão por agendamento |
| `ck_sessao_situacao` | `rascunho` ou `finalizado` |
| `ck_sessao_finalizacao` | rascunho sem `finalizado_por`/`finalizado_em`; finalizada com `registro_evolucao`, `finalizado_por` e `finalizado_em` preenchidos e `anotacoes_topicos` vazio |
| `trg_sessao_regras` | sessão só nasce de agendamento `realizado`; finalizada não muda nem é excluída; `agendamento_id` nunca muda |
| `trg_agendamento_com_sessao` | agendamento com sessão não muda paciente, psicólogo, horário nem status (já vale desde a Etapa 6) |
| `trg_sessao_adendo_somente_insercao` | adendo não é alterado nem excluído |

Os gatilhos levantam erro sem nome de restrição: o de sessão em agendamento não
realizado usa `check_violation` (23514), e os de alteração proibida usam
`restrict_violation` (23001). Confira se o `erros_banco.py` traduz esses casos
com mensagem clara, e acrescente o que faltar. Mesmo assim, o serviço confere as
condições antes, para dar a mensagem certa; o gatilho é a garantia final.

**Colunas cifradas** (`bytea`): `prontuario.demanda_inicial`,
`prontuario.objetivos_trabalho`, `prontuario_encerramento.observacoes`,
`sessao.anotacoes_topicos`, `sessao.registro_evolucao` e `sessao_adendo.texto`.
O `motivo` do encerramento é texto comum, porque é uma categoria, não conteúdo
clínico.

## Arquivos a criar

| Arquivo | Conteúdo |
|---|---|
| `app/modulos/clinico/__init__.py` | pacote |
| `app/modulos/clinico/repositorio.py` | `RepositorioProntuario`, `RepositorioProntuarioEncerramento`, `RepositorioSessao` e `RepositorioSessaoAdendo` |
| `app/modulos/clinico/servico.py` | `ServicoClinico` |
| `app/modulos/clinico/schemas.py` | schemas do Pydantic |
| `app/modulos/clinico/router.py` | rotas |
| `tests/test_clinico.py` | testes da etapa |

Um módulo, quatro repositórios (um por tabela) e um serviço, como nas etapas
anteriores.

## Arquivos a alterar

| Arquivo | Alteração |
|---|---|
| `app/main.py` | registrar o router e subir a versão. A `0.10.0` já foi usada pela Etapa 10, então use a seguinte, e não `0.7.0` |
| `app/modulos/agenda/repositorio.py` | remover a consulta de prontuário encerrado, que se muda para o `RepositorioProntuario` (pendência registrada na Etapa 6) |
| `app/modulos/agenda/servico.py` | passar a usar o método do `RepositorioProntuario`, agora com bloqueio (ver V4 adiante) |
| `app/erros_banco.py` | mensagens das restrições e dos gatilhos destas tabelas |
| `CLAUDE.md` | registrar D-E7-1 a D-E7-4 e marcar a Etapa 7 |
| `docs/PLANO_BACKEND.md` | registrar a Etapa 7, as decisões e a limitação da troca de responsável |
| `backend/README.md` | etapa atual e a pasta nova na árvore |

## Decisões aprovadas pelo Erick nesta etapa

**D-E7-1. O prontuário nasce na primeira sessão.** Não existe rota para abrir
prontuário. Ao registrar a primeira sessão de um paciente, o serviço cria o
prontuário na mesma transação, como diz o comentário da tabela no próprio banco.
O responsável é o psicólogo do agendamento, a `data_abertura` é a data local do
início desse agendamento, e a situação nasce `em_acompanhamento`. Demanda inicial
e objetivos começam vazios e são preenchidos depois.

Para não haver corrida entre duas primeiras sessões simultâneas do mesmo
paciente, crie com `INSERT ... ON CONFLICT (paciente_id) DO NOTHING` e, em
seguida, leia o prontuário. Assim, a segunda transação reaproveita o prontuário
criado pela primeira, em vez de receber erro.

Prontuário nunca é excluído. Se a única sessão em rascunho for excluída, o
prontuário continua existindo, sem sessões.

**D-E7-2. Só o psicólogo responsável acessa o conteúdo clínico.** Ler, criar,
alterar, finalizar, excluir, adendar, encerrar e reabrir: tudo é do psicólogo
responsável pelo prontuário, e de mais ninguém.

- Secretária e administrador recebem 403 em todas as rotas desta etapa.
- `acesso_administrativo` não dá acesso clínico (D-E6-7). Um psicólogo com
  acesso administrativo que não é o responsável recebe 403.
- Se o paciente já tem prontuário de outro psicólogo, registrar sessão é recusado
  com `RegraViolada` (422), com mensagem dizendo que o prontuário está sob
  responsabilidade de outro profissional. A transferência de responsável fica
  fora desta versão e vai para o plano como limitação conhecida.
- Só o psicólogo do agendamento registra a sessão daquele agendamento.

**D-E7-3. A leitura de conteúdo clínico fica registrada na auditoria.** Abrir o
prontuário ou uma sessão grava `visualizar` no `log_auditoria`, na mesma
transação da leitura. Se a gravação do log falhar, a leitura falha junto: não
existe leitura de conteúdo clínico sem registro. Listagens que não trazem
conteúdo clínico não gravam.

**D-E7-4. O prontuário encerrado pode ser reaberto, e o adendo continua
permitido.** O responsável reabre o prontuário, que volta a
`em_acompanhamento`. O histórico de encerramentos fica preservado, porque a
tabela só aceita inclusão. O adendo é aceito mesmo com o prontuário encerrado,
porque corrige um registro antigo e não é um novo atendimento. Exigir reabertura
para corrigir criaria uma reabertura falsa no histórico.

## Regras de negócio

### Cifragem

- Todo texto clínico é cifrado com o `cripto.py` antes do `INSERT`/`UPDATE`, e
  decifrado só na resposta ao responsável.
- Texto clínico que chegar vazio ou só com espaços vira `NULL` (regra 7 do
  `CLAUDE.md`).
- Conteúdo clínico **nunca** aparece em log de aplicação, mensagem de erro,
  `log_auditoria` ou resposta de outra rota. A auditoria guarda só quem, o quê,
  qual entidade e quando.
- Sem `CHAVES_CRIPTOGRAFIA` configurada, as rotas desta etapa respondem
  `ServicoIndisponivel` (503), como as da integração com o Google.
- Falha ao decifrar, por exemplo com chave trocada, responde 500 com mensagem
  genérica, sem expor detalhe.

### Prontuário

- Criado só pela primeira sessão (D-E7-1).
- `PATCH /api/prontuarios/{id}` altera `demanda_inicial` e `objetivos_trabalho`.
  Só com o prontuário `em_acompanhamento`; encerrado responde 409. Controle
  otimista por `atualizado_em`.
- Leitura com conteúdo: devolve demanda, objetivos, situação, data de abertura,
  o histórico de encerramentos (com observações decifradas) e a lista das
  sessões **sem conteúdo** (id, data do atendimento, situação e
  `finalizado_em`). Grava `visualizar` / `prontuario`.
- Listagem dos prontuários do psicólogo logado: sem conteúdo clínico (paciente,
  situação, data de abertura). Não grava auditoria. Usa o índice
  `ix_prontuario_psicologo_responsavel`.

### Encerramento e reabertura

- Encerrar: só com o prontuário `em_acompanhamento` (senão 409) e **sem sessão
  em rascunho** (V5; senão 409, dizendo quantas existem).
- Campos: `motivo` (obrigatório), `data_encerramento` (opcional; sem ela, a data
  de hoje no fuso configurado) e `observacoes` (opcional, cifrada).
- `data_encerramento` não pode estar no futuro nem antes da `data_abertura`
  (422).
- Na mesma transação: grava a linha em `prontuario_encerramento`, com
  `registrado_por` igual ao usuário logado, e muda `prontuario.situacao` para
  `encerrado`, atualizando `atualizado_em`.
- Reabrir: só com o prontuário `encerrado` (senão 409). Muda a situação para
  `em_acompanhamento`. O histórico não é tocado.
- As duas ações leem o prontuário com `SELECT ... FOR UPDATE` e não exigem
  `atualizado_em`, como as transições de status da Etapa 6.

### Sessão

- Criar: `POST /api/sessoes`, com `agendamento_id` e, opcionalmente,
  `anotacoes_topicos` e `registro_evolucao`.
- Condições: o agendamento existe e está `realizado` (senão 422); o usuário é o
  psicólogo do agendamento (senão 403); o prontuário, se já existe, é desse
  psicólogo (D-E7-2) e está `em_acompanhamento` (senão 422, dizendo que é
  preciso reabrir); o agendamento ainda não tem sessão (senão 409).
- Paciente inativo não impede o registro: o atendimento já aconteceu.
- A sessão nasce `rascunho`.
- Alterar (`PATCH`): só em rascunho, `anotacoes_topicos` e `registro_evolucao`,
  com controle otimista. Finalizada responde 409, com mensagem dizendo que a
  correção é feita por adendo.
- Finalizar: só em rascunho, com `registro_evolucao` já preenchido (senão 422).
  Grava `situacao_registro = 'finalizado'`, `finalizado_por`, `finalizado_em` e
  **apaga `anotacoes_topicos`**, como exige o `CHECK` e o comentário da coluna.
  Exige `atualizado_em`, para o psicólogo finalizar exatamente a versão que viu.
- Excluir: só em rascunho. Finalizada responde 409. Exclusão real, registrada na
  auditoria.
- Leitura de uma sessão: devolve o conteúdo decifrado e os adendos, em ordem de
  `criado_em`. Grava `visualizar` / `sessao`.

### Adendo

- `POST /api/sessoes/{id}/adendos`, com `texto` obrigatório.
- Só em sessão **finalizada**. Em rascunho, responde 409: o rascunho se corrige
  editando.
- Aceito com o prontuário encerrado (D-E7-4).
- `autor_id` é o usuário logado. Não há alteração nem exclusão de adendo.

### Bloqueios

O objetivo é que encerrar o prontuário nunca conviva com uma sessão em rascunho
nem com um atendimento marcado como realizado depois do encerramento.

- **Encerrar** lê o prontuário com `FOR UPDATE`.
- **Criar sessão** lê o prontuário com `FOR SHARE` depois de garantir que ele
  existe. Se o encerramento chegou antes, a criação espera e depois vê
  `encerrado`; se a criação chegou antes, o encerramento espera e depois conta o
  rascunho.
- **V4 (marcar `realizado`):** a consulta que hoje está no
  `RepositorioAgendamento`, sem bloqueio, muda para o `RepositorioProntuario` e
  passa a ler o prontuário com `FOR SHARE`. Isso fecha a pendência da Etapa 6.
- Deixe um comentário curto em cada bloqueio explicando o motivo.

### Auditoria

Sempre na mesma transação da ação:

| Operação | Ação | Entidade |
|---|---|---|
| Prontuário criado pela primeira sessão | `criar` | `prontuario` |
| Prontuário alterado, encerrado ou reaberto | `editar` | `prontuario` |
| Encerramento gravado | `criar` | `prontuario_encerramento` |
| Sessão criada | `criar` | `sessao` |
| Sessão alterada ou finalizada | `editar` | `sessao` |
| Sessão excluída | `excluir` | `sessao` |
| Adendo criado | `criar` | `sessao_adendo` |
| Prontuário lido com conteúdo | `visualizar` | `prontuario` |
| Sessão lida com conteúdo | `visualizar` | `sessao` |

Todos os nomes já constam dos `CHECK` de `log_auditoria`.

## Rotas

Todas exigem o psicólogo responsável, salvo indicação.

| Método e caminho | O que faz |
|---|---|
| `GET /api/prontuarios` | Lista os prontuários do psicólogo logado, sem conteúdo |
| `GET /api/pacientes/{id}/prontuario` | Prontuário do paciente, com conteúdo; grava `visualizar` |
| `PATCH /api/prontuarios/{id}` | Altera demanda inicial e objetivos |
| `POST /api/prontuarios/{id}/encerrar` | Encerra |
| `POST /api/prontuarios/{id}/reabrir` | Reabre |
| `POST /api/sessoes` | Cria a sessão de um agendamento realizado; cria o prontuário se for a primeira (psicólogo do agendamento) |
| `GET /api/sessoes/{id}` | Sessão com conteúdo e adendos; grava `visualizar` |
| `PATCH /api/sessoes/{id}` | Altera o rascunho |
| `POST /api/sessoes/{id}/finalizar` | Finaliza |
| `DELETE /api/sessoes/{id}` | Exclui o rascunho |
| `POST /api/sessoes/{id}/adendos` | Acrescenta um adendo |

## Testes

No mínimo, além de manter os 380 existentes passando:

**Cifragem:** depois de criar uma sessão com um texto marcador, uma consulta
direta ao banco mostra que a coluna não contém o texto em claro, e decifrar com a
chave devolve o original. Vale para todas as seis colunas cifradas. Esse teste é
evidência para o artigo, como o de conteúdo do Google na Etapa 10.

**Nada clínico vaza:** nenhuma linha de `log_auditoria` e nenhuma mensagem de
erro contém o texto marcador; as listagens não trazem conteúdo.

**Prontuário:** a primeira sessão cria o prontuário com o responsável, a data de
abertura e a situação certos; a segunda sessão do mesmo paciente reaproveita o
prontuário; alterar demanda e objetivos funciona e grava cifrado;
`atualizado_em` desatualizado dá 409; alterar prontuário encerrado dá 409.

**Sessão:** cria em agendamento realizado; recusa agendamento agendado,
confirmado, falta e cancelado; recusa segunda sessão no mesmo agendamento (409);
altera o rascunho; finaliza apagando as anotações; finalizar sem registro de
evolução dá 422; alterar ou excluir sessão finalizada dá 409; exclui rascunho;
recusa sessão com prontuário encerrado; aceita paciente inativo.

**Adendo:** cria em sessão finalizada; recusa em rascunho; aceita com
prontuário encerrado; os adendos voltam em ordem na leitura da sessão.

**Encerramento:** encerra gravando a linha de histórico e a situação; recusa
com sessão em rascunho (V5); recusa data futura e data anterior à abertura;
recusa encerrar o que já está encerrado; reabre e mantém o histórico; encerra de
novo e o histórico passa a ter duas linhas; reabrir o que não está encerrado dá
409.

**Acesso:** secretária, administrador e psicólogo com acesso administrativo que
não é o responsável recebem 403 em todas as rotas; outro psicólogo não registra
sessão para paciente com prontuário de outro (422); um psicólogo não registra
sessão de agendamento de outro (403).

**Auditoria:** cada operação da tabela grava a linha certa; ler prontuário e
sessão grava `visualizar`; listar não grava.

**V4 com o novo repositório:** marcar `realizado` com prontuário encerrado
continua dando 422, e com prontuário reaberto funciona.

**Concorrência**, com duas transações, como nas etapas anteriores, e com
controle negativo (retirar o bloqueio por um momento e ver o teste falhar):
- encerrar o prontuário e criar sessão ao mesmo tempo não termina com prontuário
  encerrado e sessão em rascunho;
- encerrar o prontuário e marcar `realizado` ao mesmo tempo não termina com
  agendamento realizado depois do encerramento;
- duas primeiras sessões simultâneas do mesmo paciente terminam com um único
  prontuário e as duas sessões ligadas a ele.

**Sem chave de criptografia:** as rotas desta etapa respondem 503, e o resto do
sistema continua funcionando.

Ao terminar, rode `pytest -v` no banco local e informe o resultado. Não há mais
rodada no banco remoto.

## Pontos que precisam de decisão do Erick

Se algum destes aparecer durante a implementação, pergunte antes de decidir:

1. Transferir o prontuário para outro psicólogo. Hoje não existe; fica como
   limitação conhecida.
2. Limite de tamanho para os textos clínicos. Hoje não há.
3. Desativar paciente com prontuário em acompanhamento. Hoje não há regra.
4. Exportar o prontuário. A ação `exportar` existe no `log_auditoria`, mas não
   está prevista nesta etapa.
