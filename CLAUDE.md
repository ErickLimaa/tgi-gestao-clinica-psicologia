# Sistema de Gestão para Clínicas de Psicologia (TGI)

Trabalho de graduação (TGI-2), Universidade Cruzeiro do Sul.
Backend em Python com FastAPI e PostgreSQL, frontend em React com TypeScript, em `frontend/` (em andamento, ver seção "Frontend").

Responda sempre em português do Brasil.

## Regra número um

**Não invente requisito.** Se algo não estiver definido aqui ou em `docs/`, pare,
explique a lacuna, proponha uma alternativa e pergunte. Vale especialmente para:
tabela, coluna, regra de negócio, biblioteca nova e mudança de arquitetura.

## Nenhuma chamada real a serviço externo sem autorização

**Nunca faça chamadas reais a serviços externos (Groq, Google, e-mail) sem a
autorização do Erick antes**, nem mesmo de teste e sem dados de paciente. Quando for
preciso confirmar um comportamento real, peça ao Erick, e ele faz o teste.

## O banco é a fonte da verdade

- O modelo está em `backend/sql/001_criacao_banco.sql`: 15 tabelas, 19 chaves
  estrangeiras, 3 funções de trigger, 5 triggers e 12 índices adicionais.
- **Nunca altere esse arquivo sem aprovação explícita do Erick.** Se uma regra não
  couber no modelo atual, pare e apresente o problema.
- Mudanças aprovadas no banco entram como migrações numeradas, aplicadas em ordem
  depois do `001`, que não muda. A `002_senha_provisoria.sql` (F6, aprovada pelo Erick)
  acrescenta `usuario.senha_provisoria boolean NOT NULL DEFAULT false`. A
  `003_psicologo_administrativo.sql` (F6, aprovada pelo Erick) dá acesso administrativo aos
  psicólogos atuais e cria a `ck_usuario_psicologo_administrativo`
  (`perfil <> 'psicologo' OR acesso_administrativo`). Os testes e o README aplicam o `001`,
  o `002` e o `003`, nessa ordem.
- Não existe tabela `psicologo`: o psicólogo é um `usuario` com `perfil = 'psicologo'`,
  mais os campos `acesso_administrativo` e `crp`.
- `interacao_ia` não tem e não terá ligação com `sessao`, `paciente` ou `prontuario`.

## Arquitetura

- **Orientada a objetos**, com serviço e repositório separados.
- **Um repositório por tabela** (`RepositorioX`), que só faz SQL, e **um serviço por
  módulo** (`ServicoX`), que aplica as regras. Ambos herdam de `RepositorioBase` e
  `ServicoBase`, em `backend/app/base/`.
- Rotas são funções (exigência do FastAPI) e apenas chamam o serviço.
- Cada módulo fica em `backend/app/modulos/<nome>/` com `router.py`, `schemas.py`,
  `servico.py` e `repositorio.py`.
- **Sem ORM.** SQL escrito à mão com `psycopg` 3.
- **Sem camada de entidades de domínio.** Os dados circulam como dicionário ou schema
  do Pydantic.
- **Dependência entre módulos:** um módulo pode importar o **repositório** de outro,
  nunca o **serviço**. Assim não há import circular. Exemplos: o `ServicoAgenda` usa
  o `RepositorioPaciente`, o `RepositorioUsuario` e o `RepositorioCobranca`; o
  `ServicoPaciente` usa o `RepositorioAgendamento`. Regra compartilhada entre módulos
  fica em arquivo de funções puras, sem banco, como `financeiro/regras.py`, que a
  agenda também importa.
- **Exceção do router (D-E10-6):** o router pode orquestrar dois serviços quando há um
  commit entre eles, como a agenda faz com o Google: `ServicoAgenda`, `efetivar()` e
  `ServicoIntegracaoGoogle`. Um serviço continua sem poder importar outro serviço.
- **Conexão nas rotas:** sempre `conexao: Conexao`, o apelido de `app/db.py`, com
  `scope="function"` (D-E10-5). Nunca `Depends(obter_conexao)` direto.
- **Leitura com JOIN:** consultas de leitura podem fazer JOIN com outras tabelas para
  montar a resposta, como o nome do paciente na lista de prontuários. Cada repositório
  só **escreve** na própria tabela.
- **Versão** (`VERSAO` em `app/main.py`): conta entregas, não o número da etapa. A
  Etapa 10 foi a `0.10.0`, a Etapa 7, entregue depois dela, a `0.11.0`, a Etapa 9,
  a `0.12.0`, a Etapa 8, a `0.13.0`, a Etapa 11, a `0.14.0`, e a etapa RS
  (recuperação de senha), a `0.15.0`. A F3 (agenda no frontend), que acrescentou
  ao backend o nome do paciente na listagem e a lista de psicólogos, a `0.16.0`, e a
  F3.1 (ajustes da agenda), com a rota de horários livres, a `0.17.0`, e a F4
  (prontuário, sessão e sessão por inatividade), a `0.18.0`, e a F5 (financeiro), a
  `0.19.0`, e a F6 (configurações, usuários, auditoria, senha provisória e o retorno do
  Google pela tela), a `0.20.0`, e a F7 (assistente de IA no frontend), a `0.21.0`, com
  os ajustes do teste real com o Groq (períodos, aviso e termos) na `0.21.1`, a nova
  frase fixa de fora de escopo na `0.21.2` e o filtro por paciente nas funções da IA na
  `0.22.0`, e a F8 (ajustes visuais e do assistente, com o nome sem `@` recusado e os
  atendimentos por mês do paciente), a `0.23.0`, com a correção do `paciente` nulo nas
  funções da IA e o log do erro do Groq na `0.23.1` e o resumo dos horários livres em uma
  frase na `0.23.2`, e a Etapa 12.1 (dados de demonstração), a `0.24.0`, e as correções
  da busca pelo nome social, dos campos de hora e de data, do texto final do assistente e
  do período padrão nas perguntas sem período, a `0.25.0`.
- **Datas no fuso da clínica:** `hoje()` e `no_fuso_da_clinica()` ficam em
  `app/tempo.py`, compartilhadas pelos módulos.

## Decisões técnicas fechadas

| Item | Decisão |
|---|---|
| Linguagem | Python 3.13 |
| Banco | PostgreSQL, acesso com `psycopg` 3, SQL explícito |
| Estilo | **Síncrono** (`def`), sem `async` |
| Login | JWT no cabeçalho `Authorization: Bearer`, validade de 30 min renovada enquanto há uso, com limite de 12 h desde o login (DF4-6, que revisou a D2) |
| Senha | Argon2id, com `argon2-cffi` |
| Dados clínicos | Cifrados com Fernet (`cryptography`), usando MultiFernet |
| IA | API compatível com OpenAI, provedor Groq, chamada com `httpx` |
| Testes | `pytest`, com schema temporário no banco |
| Fuso | `America/Sao_Paulo`, via `zoneinfo` mais `tzdata` |
| Dia da semana | ISO 8601: 1 = segunda, 7 = domingo |

**Bibliotecas aprovadas:** fastapi, uvicorn, psycopg[binary], tzdata, argon2-cffi,
cryptography, PyJWT, httpx, pytest.
**Não aprovadas:** SQLAlchemy, Alembic, passlib, python-jose, Celery, Redis,
psycopg-pool, pydantic-settings. Para usar qualquer outra, peça aprovação antes,
explicando o problema que resolve e o impacto na complexidade.

## Regras que todo código deve respeitar

1. **SQL sempre com parâmetros** (`%s` e tupla), nunca junção de texto. Isso é
   inegociável: é a proteção contra injeção de SQL.
2. **`atualizado_em = now()`** em todo UPDATE. Não existe trigger para isso.
3. **Controle otimista:** o UPDATE usa `WHERE id = %s AND atualizado_em = %s`. Se
   nenhuma linha mudar, levante `Conflito`.
4. **Auditoria na mesma transação** da ação, por `ServicoBase.registrar_auditoria`.
   O log nunca guarda conteúdo de registro, só quem, o quê, quando, de onde e por
   qual caminho.
5. **Nenhuma chamada externa** (Google, IA) com transação aberta. Primeiro o commit,
   depois a chamada. O commit da dependência da conexão só acontece depois de a
   função da rota terminar, então quem chama um serviço externo usa
   `ServicoBase.efetivar()` antes, e toda leitura feita antes da chamada também
   termina com `efetivar()`.
6. **Erros do banco** são traduzidos em `app/erros_banco.py`. Rotas e serviços só
   lidam com os erros de negócio de `app/erros.py`.
7. **Texto opcional vazio vira `NULL`**, porque os CHECKs recusam string vazia.
8. **E-mail em minúsculas** e **CPF com 11 dígitos**, sem máscara.
9. **Nada é apagado de verdade:** paciente e usuário são desativados, cobrança é
   cancelada com motivo.
10. **Cada etapa entrega os próprios testes.**
11. **Formato único de erro.** Todo erro sai como `{"detalhe": "..."}`. O erro de
    validação (422) acrescenta a lista `erros`, para o frontend destacar o campo:
    `{"detalhe": "primeira mensagem", "erros": [{"campo": "senha", "mensagem": "..."}]}`.
    O corpo do erro pode trazer outros campos estruturados além do `detalhe`, como o
    `erros` da validação e o `ocorrencias` da série recusada (D-E6-6), passados pelos
    `extras` do `ErroNegocio`. O `detalhe` vem sempre, com a frase geral, para que um
    tratamento genérico no frontend funcione sem conhecer os campos extras.
    Falha de criptografia (chave trocada ou dado corrompido) responde 500 com
    "Não foi possível ler os dados protegidos. Avise o suporte do sistema.", e o log
    do servidor registra só o tipo do erro, nunca conteúdo nem chave.
    Os erros HTTP do próprio Starlette também saem nesse formato, com mensagem em
    português escolhida pelo código: 404 "Endereço não encontrado.", 405 "Esta
    operação não é permitida neste endereço." e, nos demais, "Não foi possível atender
    a requisição.". O texto original, em inglês, não vai para a resposta.
    No corpo que não é JSON válido, o `campo` é `"corpo"`, e não a posição do erro no texto.
    O tratador está em `app/main.py`, e as mensagens são escritas para o usuário.

## Regras de negócio já decididas

- **V1.** Falta ou cancelamento pelo paciente sem cobrança significa que o psicólogo
  decidiu não cobrar. A decisão é definitiva: não se cria cobrança depois.
- **V2.** Só o psicólogo do atendimento marca `realizado`, `falta` e cancelamento pelo
  paciente. A secretária cria, edita, confirma e cancela pelo profissional.
- **V3.** No pagamento, só data e forma podem ser editadas. A exclusão é registrada na
  auditoria. Não existe estorno lógico nem crédito.
- **V4.** O backend impede marcar `realizado` quando o prontuário está encerrado.
- **V5.** Não se encerra prontuário com sessão em rascunho.
- **V6.** O psicólogo edita a própria configuração e os próprios horários. Quem tem
  `acesso_administrativo` edita os de qualquer psicólogo. A secretária só lê. Desde a F6,
  todo psicólogo tem `acesso_administrativo` (migração 003).
- **V7.** A secretária vê cobranças e registra pagamentos, mas não decide cobrança e
  não acessa dado clínico.
- **V8.** `agendado` e `confirmado` podem ir para `realizado`, `falta` ou `cancelado`.
  Esses três são finais.
- **V9.** O primeiro usuário é criado por comando de terminal.
- **V11.** Só o psicólogo usa a IA. As funções são `resumo_atendimentos`,
  `resumo_financeiro`, `cobrancas_pendentes`, `horarios_livres` e `faltas_no_periodo`.
- **V12.** Recorrência semanal ou quinzenal, com data final inclusiva.
- **Acesso clínico:** apenas o psicólogo responsável pelo prontuário. Secretária e
  administrador nunca acessam. `acesso_administrativo` não dá acesso clínico.
- **Pagamento acima do valor da cobrança:** o banco aceita, e o backend recusa, com
  bloqueio na cobrança (`SELECT ... FOR UPDATE`).
- **Senha:** mínimo de 10 caracteres, com pelo menos uma letra maiúscula, uma
  minúscula, um número e um caractere especial. Validada no schema do Pydantic, com
  mensagem dizendo o que falta.
- **Ninguém desativa a si mesmo nem remove o próprio acesso administrativo:** 409 com
  "Você não pode desativar o próprio usuário." ou "Você não pode remover o próprio
  acesso administrativo.". Evita o sistema ficar sem administrador.

### Decisões da Etapa 4 (configuração e horários)

- **D-E4-1.** Dois blocos de horário do mesmo psicólogo no mesmo dia não podem se
  sobrepor (409). Blocos encostados são aceitos, como no intervalo `[)` da agenda:
  08:00 às 12:00 e 12:00 às 18:00 convivem. A regra é do backend, o banco só recusa
  início repetido. Antes de gravar, o serviço bloqueia a linha do psicólogo em
  `usuario` com `FOR UPDATE` e lê os blocos do dia com `FOR UPDATE`: o bloqueio em
  `usuario` cobre o dia ainda vazio e a mudança de dia, que o outro não alcança.
- **D-E4-2.** A configuração de atendimento nasce junto com o psicólogo, na mesma
  transação, com duração 60, antecedência 3, `cobra_cancelamento_tardio` e
  `cobra_falta` verdadeiros. Vale ao criar e ao alterar um usuário cujo perfil
  final seja `psicologo` sem configuração. Deixar de ser psicólogo não apaga a
  configuração. O `PUT` da configuração também cria, quando ela não existe: aí o
  `atualizado_em` é dispensado e a auditoria registra `criar`. É o caminho de
  conserto dos psicólogos anteriores à Etapa 4. O `GET` sem configuração dá 404 e
  não grava nada.
- **D-E4-3.** Bloco de horário é excluído de verdade, com auditoria `excluir`, e o
  `DELETE` não exige `atualizado_em`. Agendamentos já marcados não são afetados.
- **D-E4-4.** Qualquer usuário autenticado lê a configuração e a grade de qualquer
  psicólogo. A escrita segue a V6.

### Decisões da Etapa 5 (pacientes e responsáveis)

- **D-E5-1.** Menor de 18 anos exige responsável legal no próprio cadastro: o
  `POST` recebe o paciente e a lista de responsáveis, gravados na mesma transação.
  A idade é calculada com a data de hoje no fuso configurado. Maior de idade pode
  ter responsável (vínculo `curador`). Também são recusados: alterar a data de
  nascimento tornando o paciente menor sem responsável (422) e excluir o último
  responsável de um menor (409).
- **D-E5-2.** Qualquer usuário autenticado lê e escreve o cadastro de qualquer
  paciente. São dados cadastrais, não clínicos.
- **D-E5-3.** Não se desativa paciente com agendamento futuro `agendado` ou
  `confirmado` (409, com a quantidade). Alterar, desativar e excluir responsável
  bloqueiam a linha do paciente com `FOR UPDATE` antes de contar.
- **D-E5-4.** O dígito verificador do CPF é conferido só com
  `VALIDAR_DIGITO_CPF=true` (padrão `false`). Ligada, recusa também CPF com todos
  os dígitos iguais. O CPF é opcional e gravado só com dígitos.
- **Busca de pacientes:** um parâmetro, `busca`, sempre por início do texto. Se,
  sem ponto, traço e espaço, tiver só dígitos, procura no CPF. Senão, procura no
  nome completo **e no nome social** (desde a 0.25.0), com `LIKE` escapado: a paciente
  "Juliana Pereira Campos", com nome social "Caio Campos", é achada por "Juliana" e por
  "Caio", e não por "Campos". Vale em todos os lugares que buscam paciente, porque todos
  usam `GET /api/pacientes`: a tela Pacientes, a menção com @ do assistente e o
  `CampoBuscaPaciente` (Novo agendamento, filtro do Financeiro e edição da sugestão). O índice `ix_paciente_nome_completo` não atende o
  `LIKE` na collation `en_US.UTF-8`, mas atende a ordenação da listagem. Não o
  remova, e não altere o script do banco por isso.
- **E-mail do paciente** em minúsculas: a tabela `paciente` não tem `CHECK` para
  isso, então a regra é garantida só pelo backend.

### Decisões da Etapa 6 (agenda)

- **D-E6-1.** Agendamento fora da grade é recusado (422). Ele precisa caber inteiro
  num único bloco de `horario_atendimento` do psicólogo, comparando no horário local
  da clínica, e início e fim precisam cair na mesma data local. A mensagem diz o dia
  e o horário recusados.
- **D-E6-2.** Série recorrente é tudo ou nada: se alguma ocorrência colidir, cair fora
  da grade ou estiver no passado, nenhuma é gravada, e a resposta lista cada data com
  o motivo. É o único lugar com checagem prévia de sobreposição, contra a agenda e
  entre as ocorrências. O `EXCLUDE` continua sendo a garantia final.
- **D-E6-3.** `realizado`, `falta` e cancelamento pelo paciente funcionam desde a
  Etapa 6. Desde a Etapa 8, tratam a cobrança na mesma transação (D-E8-1 e V1).
- **D-E6-4.** Não se cria nem se remarca agendamento com início no passado.
  `realizado` e `falta` só depois do horário de início. Ambos 422. Confirmar e
  cancelar não têm restrição de tempo.
- **D-E6-5.** O administrador tem, na agenda, o mesmo acesso da secretária: cria,
  edita, confirma, cancela pelo profissional e troca o psicólogo. Não marca
  `realizado`, `falta` nem cancelamento pelo paciente.
- **D-E6-6.** A série recusada responde 422, sempre, com a frase geral no `detalhe`
  e a lista estruturada em `ocorrencias`: `[{"inicio": "...", "motivo": "..."}]`.
- **D-E6-7.** Acesso administrativo dá poder administrativo, nunca clínico. Na agenda,
  o psicólogo com `acesso_administrativo` faz na agenda de qualquer psicólogo o que a
  secretária faz. Marcar `realizado`, `falta` e cancelamento pelo paciente continua
  exclusivo do psicólogo do atendimento, com ou sem acesso administrativo. Desde a F6,
  todo psicólogo tem a flag (migração 003).
- **D-E6-8.** Os filtros `de` e `ate` da listagem são data e hora, em intervalo
  semiaberto: `inicio >= de` e `inicio < ate`. Sem fuso, valem no fuso da clínica.
- **Sobreposição é do banco.** No agendamento único não há checagem prévia: o
  `EXCLUDE` recusa, e o erro vira 409.
- **Bloqueios na criação e na edição:** `SELECT ... FOR SHARE` na linha do paciente
  (fecha a corrida com a desativação, que usa `FOR UPDATE`) e na linha do psicólogo
  em `usuario` (a grade não muda no meio da checagem). As transições leem o
  agendamento com `FOR UPDATE` e não exigem `atualizado_em`.
- **Recorrência** soma 7 ou 14 dias no horário local e só depois aplica o fuso, em
  `app/modulos/agenda/recorrencia.py`, função pura testada sem banco.

### Decisões da Etapa 10 (Google Calendar)

- **D-E10-1.** Chamadas ao Google com `httpx` direto, sem o SDK do Google. Tudo o que
  sai para o Google passa por `app/modulos/integracoes/google.py`, que recebe o
  `httpx.Client` de fora. Nos testes, o Google é simulado com `httpx.MockTransport`, e
  nenhum teste chama o Google de verdade.
- **D-E10-2.** Agenda dedicada "Clínica - Atendimentos", com o escopo mínimo
  `calendar.app.created`: o sistema nunca vê os compromissos pessoais do psicólogo.
- **D-E10-3.** A sincronização acontece logo após o commit, na mesma requisição.
  Sincronização só de ida. O evento leva só título genérico (`Atendimento (modalidade)`)
  e horário: nenhum dado do paciente, sem descrição, local nem convidados. Série vira
  eventos avulsos. Se o Google falha, o agendamento vale e fica pendente.
- **D-E10-4.** Ao conectar, os agendamentos futuros em aberto do psicólogo são enviados.
- **D-E10-5.** A conexão das rotas usa `Depends(obter_conexao, scope="function")`, pelo
  apelido `Conexao`, e o `requirements.txt` exige `fastapi>=0.121`. Sem isso, o commit
  acontecia depois de a resposta ser montada, e um commit que falhasse chegava ao
  cliente como sucesso.
- **D-E10-6.** O router pode orquestrar dois serviços quando há um commit entre eles.
- **D-E10-7.** O campo `google` das respostas da agenda é `{"situacao": "sincronizado"}`,
  `{"situacao": "falhou", "motivo": "..."}` ou `{"situacao": "sem_integracao",
  "motivo": "..."}`, e `null` em confirmar, realizado e falta. O frontend só alerta em
  `falhou`. Google não configurado no servidor é `sem_integracao`.
- **D-E10-8.** Nas rotas da integração, Google não configurado responde 503
  (`ServicoIndisponivel`). Na agenda, só o campo `google`, sem erro.
- **D-E10-9.** Depois do envio, `google_event_id` e `google_sincronizado_em` são gravados
  numa transação curta, com `WHERE atualizado_em = <valor enviado>`, e
  `google_sincronizado_em` e `atualizado_em` recebem o **mesmo** `now()` do banco, no
  mesmo comando. A resposta devolve o agendamento relido depois disso.
- **State do OAuth:** JWT com o `JWT_SEGREDO`, `finalidade = google_oauth` e 10 minutos.
  O token de login recusa qualquer token com `finalidade`, e o state exige a finalidade
  certa: um não serve no lugar do outro.
- **Criptografia:** `app/seguranca/cripto.py`, com `MultiFernet` e as chaves de
  `CHAVES_CRIPTOGRAFIA`. A chave **nunca** é gerada automaticamente; é obrigatória em
  produção.
- **Permissões:** tudo na integração é do próprio psicólogo. Quem não tem perfil
  `psicologo` recebe 403.
- **D-E10-10.** Quando o agendamento vira `falta`, o evento continua no Google, como
  está. Só o cancelamento tira o evento.
- **D-E10-11.** A primeira conexão envia só os agendamentos futuros em aberto. Os
  passados não vão para o Google.
- **D-E10-12.** O administrador não vê o estado da integração de outros psicólogos.
  Cada psicólogo vê só o próprio.
- **Limitação conhecida:** na troca de psicólogo, se a exclusão do evento na agenda do
  anterior falhar, o agendamento fica pendente, e o reenvio cria o evento na agenda do
  novo, mas o evento antigo sobra na agenda do anterior, que pode apagá-lo à mão. O
  modelo não guarda em qual agenda cada evento está.

### Decisões da Etapa 7 (prontuário e sessão)

- **D-E7-1.** O prontuário nasce na primeira sessão, na mesma transação, com
  `INSERT ... ON CONFLICT (paciente_id) DO NOTHING` seguido da leitura: a segunda de
  duas primeiras sessões simultâneas reaproveita o prontuário da outra. Responsável é
  o psicólogo do agendamento, `data_abertura` é a data local do início dele. Não existe
  rota para abrir prontuário, e prontuário nunca é excluído.
- **D-E7-2.** Só o psicólogo responsável pelo prontuário lê ou escreve conteúdo
  clínico. Secretária e administrador recebem 403 em todas as rotas, e
  `acesso_administrativo` não dá acesso clínico. Paciente com prontuário de outro
  psicólogo: registrar sessão dá 422. Só o psicólogo do agendamento registra a sessão
  dele.
- **D-E7-3.** Ler prontuário ou sessão com conteúdo grava `visualizar` na mesma
  transação; se a gravação falhar, a leitura falha junto. Listagens sem conteúdo não
  gravam.
- **D-E7-4.** O prontuário encerrado pode ser reaberto, e o histórico de encerramentos
  fica. O adendo é aceito com o prontuário encerrado.
- **Cifragem:** as seis colunas `bytea` clínicas são cifradas no `ServicoClinico` com o
  `cripto.py`; os repositórios só veem `bytes`. Texto vazio vira `NULL`. Sem chave, as
  rotas clínicas respondem 503.
- **A sessão não aponta para o prontuário:** a ligação é sessão, agendamento, paciente,
  prontuário. A V5 e a lista de sessões do prontuário passam pelo agendamento.
- **Bloqueios:** encerrar e reabrir leem o prontuário com `FOR UPDATE`; criar sessão e
  marcar `realizado` (V4) o leem com `FOR SHARE`, pelo `RepositorioProntuario`.
- **Limitação conhecida:** não existe transferência do prontuário para outro psicólogo.

### Decisões da Etapa 8 (cobranças e pagamentos)

- **D-E8-1.** `realizado` cria a cobrança na mesma transação da mudança de status, com
  o `valor` informado ou, sem ele, o `valor_sessao_acordado` do paciente, copiado.
  Sem nenhum dos dois, 422 pedindo o valor, e o status não muda. Vencimento opcional.
- **Falta e cancelamento pelo paciente** exigem `cobrar`. Com `true`, cria a cobrança
  pela mesma regra; com `false`, não cria, e a decisão é definitiva (V1): não há rota
  para criar cobrança depois. `valor` ou `data_vencimento` com `cobrar = false`: 422.
  Cancelamento pelo profissional nunca cobra; enviar `cobrar`, `valor` ou vencimento
  dá 422. Status, cobrança e as duas auditorias (`editar` / `agendamento` e `criar` /
  `cobranca`) ficam na mesma transação.
- **`cobranca_id`** vem em toda resposta de agendamento e reflete o banco: `null` quer
  dizer que não existe cobrança. Vem de uma subconsulta no `COLUNAS` do
  `RepositorioAgendamento`, que serve aos SELECT, aos `FOR UPDATE` e aos `RETURNING`.
- **Regra do valor:** `app/modulos/financeiro/regras.py`, funções puras usadas pela
  agenda e pelo financeiro (`valor_da_cobranca`, `cancelamento_tardio`,
  `sugerir_cobranca`). A agenda importa esse arquivo e o `RepositorioCobranca`, nunca o
  `ServicoFinanceiro`.
- **D-E8-2.** Secretária: vê todas as cobranças, registra, corrige e exclui pagamentos
  e altera o vencimento; não altera valor nem cancela (403). Psicólogo: só as dos
  próprios atendimentos, e é o único que decide (valor e cancelamento). Administrador
  sem CRP: 403 em tudo. `acesso_administrativo` não amplia o acesso financeiro.
- **D-E8-3.** `GET /api/agendamentos/{id}/sugestao-cobranca`, no router do financeiro:
  só o psicólogo do agendamento, só em `agendado` ou `confirmado` (senão 409), sem
  auditoria. Responde `valor_sugerido`, os três campos da configuração,
  `falta.cobrar` e `cancelamento_pelo_paciente.tardio` e `.cobrar`. Tardio: faltam
  menos de `antecedencia_cancelamento_horas` até o início. Sem configuração: os campos
  da configuração e o `tardio` vêm `null`, e nada é cobrado.
- **D-E8-4.** Pagamento com data no futuro, no fuso da clínica: 422, ao criar e ao
  corrigir. Data passada é aceita sem limite, e o vencimento aceita qualquer data.
- **Situação calculada só no SQL** (`SQL_COBRANCA_COMPLETA` do repositório):
  `cancelada`; senão `quitada` (pago maior ou igual ao valor, o que inclui valor zero),
  `parcial` ou `pendente`. O saldo da cancelada é zero. `vencidas=true` traz pendentes
  e parciais com vencimento antes de `hoje()`, passado pelo serviço; `false` não
  filtra. A listagem é ordenada pela data do atendimento, do mais antigo para o mais
  recente.
- **Bloqueios:** registrar pagamento, excluir pagamento, alterar valor e cancelar leem
  a cobrança com `FOR UPDATE OF c` antes de conferir. Cancelar a cobrança e excluir
  pagamento não exigem `atualizado_em`; alterar a cobrança e o pagamento exigem.
- **Valores** em `Decimal`, com no máximo duas casas e até 99.999.999,99, conferidos no
  schema, porque o `numeric(10,2)` arredonda em silêncio. A cobrança aceita zero; o
  pagamento, só maior que zero.
- **Limitação conhecida:** faltas e cancelamentos pelo paciente gravados antes da
  Etapa 8 ficam sem decisão de cobrança registrada (D-E6-3). Não há migração.

### Decisões da Etapa 9 (consulta do log de auditoria)

- **Repositório:** a consulta fica no `RepositorioAuditoria`, em
  `app/modulos/auditoria/repositorio.py`, o mesmo que já grava o log desde a Etapa 2.
  O nome foi mantido. Os `Literal` de `acao`, `entidade` e `origem` são montados das
  tuplas desse arquivo, que repetem os `CHECK` do banco.
- **Permissão:** `GET /api/auditoria` só para o **perfil administrador** (revisto na F6;
  antes, qualquer um com `acesso_administrativo`). Secretária e psicólogo, com ou sem a
  flag: 403, pela dependência `usuario_administrador`. Não existe rota de escrita (405).
- **D-E9-1.** Cada consulta grava `visualizar` / `log_auditoria`, com `entidade_id`
  nulo, na mesma transação e **depois** da leitura: a consulta aparece só na seguinte.
- **D-E9-2.** Quem consulta vê todas as linhas, inclusive as de prontuário e sessão.
  As linhas não têm conteúdo clínico.
- **D-E9-3.** Cada linha traz `id`, `nome` e `email` de quem fez a ação, por
  `LEFT JOIN` com `usuario` (`null` em `login_falho`). Nunca nome de paciente nem de
  outro registro: só `entidade` e `entidade_id`.
- **Filtros:** `usuario_id`, `acao`, `entidade`, `entidade_id`, `origem`, `de` e `ate`,
  com período semiaberto como na D-E6-8. `ate` antes de `de` dá 422, só na auditoria
  (a agenda continua sem essa checagem).
- **Paginação por cursor:** ordem por `id` decrescente, `antes_de` traz `id` menor
  que ele, `limite` de 1 a 200 (padrão 50). O serviço busca `limite + 1` linhas para
  saber se há página seguinte; `proximo` é o `id` da última linha devolvida, ou `null`.
  Sem `OFFSET` e sem `count(*)`.
- **Limitação conhecida (ordem por `id`):** o `id` é reservado no INSERT, mas a linha
  só fica visível no commit, então a ordem dos ids não é a ordem em que as linhas
  aparecem. Exemplo: a transação A recebe o id 100 e demora a fazer o commit; a
  transação B recebe o 101 e faz o commit antes. Quem consulta nesse intervalo vê o
  101 e não vê o 100. Se a navegação já desceu abaixo de 100 quando A fizer o commit,
  o 100 não aparece nas páginas seguintes, só numa consulta nova. Pelo mesmo motivo,
  `ocorrido_em` (o `now()` do início da transação) pode ficar fora de ordem em relação
  ao `id`. O risco se limita a transações em andamento durante a consulta, e as do
  sistema são curtas. O `OFFSET` teria o mesmo problema, além de repetir e pular
  linhas. Não há correção prevista.
- **Pontos em aberto, para decisão do Erick:** exportar o log (a R11 diz que não
  agora), prazo de guarda do log e cada usuário ver as próprias ações.

### Decisões da Etapa 11 (assistente de IA)

- **D-E11-1.** Modelo `openai/gpt-oss-120b`, pelo `IA_MODELO`. Configuração nova:
  `IA_URL_BASE`, `IA_CHAVE_API` e `IA_MODELO`. Sem a chave, as três rotas respondem 503
  (depois da checagem de perfil), e o resto do sistema funciona.
- **D-E11-2.** `httpx` direto, sem SDK. Tudo o que sai para o Groq passa por
  `app/modulos/ia/groq.py`, com 20 s de tempo limite. Nos testes, o Groq é sempre o
  simulado (`GroqFalso`, com `httpx.MockTransport`).
- **D-E11-3.** A sugestão volta com uma proposta assinada (JWT, finalidade `sugestao_ia`,
  1 hora), com a proposta original, só com ids, o id da interação e o do usuário. Nada da
  proposta fica no banco. Iguais aos dados enviados, `aprovado`; diferentes,
  `aprovado_com_edicao`. No agendamento, contam `paciente_id`, `inicio` e `modalidade`, e
  enviar `fim` é edição. No cancelamento, só o `agendamento_id`: `origem` e `cobrar` são
  decisão humana. Erros do token: adulterado, de outra interação, de outro usuário, de
  login ou de outro tipo, 422 ("A sugestão não é válida..."), nunca 401; vencido, 409.
  Sugestão de outro psicólogo, 403; consulta ou id inexistente, 404.
- **D-E11-4.** Cada pergunta é independente, sem histórico.
- **Fluxo:** validação (com o `solicitado_em` lido do `now()` do banco, para nunca ficar
  depois do `decidido_em`), `efetivar()`, primeira chamada, função em leitura curta,
  `efetivar()`, segunda chamada, gravação. Falha do Groq grava `erro`, faz `efetivar()` e
  só então responde 503. A instrução de sistema leva a data e o dia da semana de hoje no
  fuso da clínica, calculados com `hoje()` a cada pergunta e nunca guardados.
- **Registro:** em `erro`, `funcao_chamada` é sempre `NULL`, como diz o `COMMENT` do 001,
  mesmo quando o erro veio depois de uma função. Sugestão que não se concretiza (marcador
  fora do mapa ou cancelamento sem agendamento em aberto) fica `consulta_gestao` /
  `respondido`, com `funcao_chamada` preenchida.
- **Funções:** `de` e `ate` são datas, as duas inclusivas, no fuso da clínica, convertidas
  no intervalo semiaberto da D-E6-8. `resumo_financeiro` filtra pela data do atendimento:
  recebido é o total pago dessas cobranças, e em aberto, o saldo. `faltas_no_periodo`
  conta "com cobrança" só a cobrança não cancelada. `horarios_livres` devolve intervalos
  livres (grade menos agendamentos não cancelados e o que já passou), não horários do
  tamanho de uma sessão, com período máximo de 31 dias; acima disso, o modelo recebe o
  aviso e a interação fica `respondido`. Argumento fora do formato ou função desconhecida
  contam como resposta inválida: `erro`.
- **Aprovação:** orquestrada pelo router (D-E10-6), na mesma transação:
  `conferir_aprovacao` (sugestão com `FOR UPDATE`), `ServicoAgenda` com
  `origem = 'assistente_ia'` e `registrar_decisao` (`WHERE resultado = 'pendente'`).
  Depois, `sincronizar_com_google`, o mesmo do formulário. Se a agenda recusar, a
  sugestão continua `pendente`.
  O corpo é um de dois tipos, escolhido pelo campo `tipo`. No 422 dessa rota, o
  tratador de `app/main.py` tira o tipo do caminho do erro, e o campo sai só com o nome
  (`cobrar`, e não `cancelamento.cobrar`), como no resto do sistema. As outras rotas não
  são afetadas.
- **Sem tabela clínica:** o módulo `ia` não importa o módulo clínico, e um teste roda as
  sete funções com uma conexão que anota o SQL e confere que nenhuma tabela clínica é lida.
- **Regra H (nova).** A pergunta tem no máximo 500 caracteres (422), por causa do limite
  de tokens por minuto do Groq.
- **Limitação conhecida (reduzida na F8, DF8-9):** se o usuário digitar o nome do paciente
  por extenso, sem usar a menção com `@`, a pergunta é recusada antes de ir ao modelo.
  Continua indo ao modelo o que não chega a duas palavras seguidas de um nome, como o
  nome social de uma palavra só. A retenção zero de dados ativada no Groq reduz o risco.
- **Teste manual:** o Groq aceitou `parallel_tool_calls: false` no `gpt-oss-120b`, e a
  resposta trouxe a contagem certa. A recusa de duas funções continua também pelo backend.
- **Pontos em aberto, para decisão do Erick:** funções novas, uso pela secretária,
  qualquer gravação de texto da conversa e limite de perguntas por usuário.

### Decisões da etapa RS (recuperação de senha por e-mail)

Especificação em `docs/ETAPA_RECUPERACAO_SENHA.md`. Vale para os usuários do sistema;
paciente não tem login.

- **RS-1.** Recuperação por e-mail, e não só pelo administrador. **RS-2.** Os e-mails
  saem de uma conta Gmail criada só para o sistema, com senha de app, por SMTP com SSL
  (porta 465), com `smtplib` e `email`, da biblioteca padrão. Configuração nova:
  `SMTP_SERVIDOR`, `SMTP_PORTA`, `SMTP_USUARIO`, `SMTP_SENHA`, `EMAIL_REMETENTE_NOME` e
  `FRONTEND_URL`. Sem usuário e senha, o pedido responde 503; a redefinição não depende
  do SMTP.
- **Rotas:** `POST /api/auth/esqueci-senha` (`email`; 202 com `{"mensagem": "..."}`) e
  `POST /api/auth/redefinir-senha` (`token` e `senha_nova`, o mesmo nome do resto do
  projeto; 204). O e-mail do pedido é normalizado como no login, em minúsculas e sem
  espaços nas pontas, sem checagem de formato.
- **Token:** JWT com o `JWT_SEGREDO`, finalidade `redefinir_senha`, 30 minutos, com o id
  do usuário e a impressão do `senha_hash` (16 caracteres hexadecimais do SHA-256),
  em `app/seguranca/token.py`. **Uso único sem tabela nova:** a redefinição lê o usuário
  com `FOR UPDATE` e confere a impressão contra o hash atual. Como o Argon2id sorteia um
  sal a cada hash, qualquer troca de senha (por este link, pela troca da própria senha,
  pelo administrador ou pelo rehash do login) invalida os links pendentes. Dois usos
  simultâneos: o segundo espera o bloqueio, lê o hash novo e é recusado. O `ler_token`
  recusa o token de redefinição, e o `ler_token_redefinicao` recusa login, state do
  Google e proposta da IA. Toda falha (assinatura, finalidade, validade, impressão,
  usuário inexistente ou inativo) é 422 com "O link de redefinição é inválido ou
  expirou. Peça um novo.", inclusive o token vencido.
- **Resposta igual para e-mail cadastrado e não cadastrado, também no tempo:** o 503 é
  conferido antes do banco (depende só do servidor). Depois, o caminho é o mesmo nos três
  casos (ativo, inativo e inexistente): a mesma consulta, um token assinado sempre (com
  id e hash fictícios quando não há a quem enviar) e uma tarefa agendada sempre no
  `BackgroundTasks`, que roda depois da resposta e, sem destinatário, não faz nada. O
  envio não usa a conexão do banco, então nenhuma transação fica aberta durante ele
  (regra 5).
- **Falha no envio:** a tarefa captura qualquer erro e registra só o tipo
  (`Falha ao enviar o e-mail de redefinição de senha (SMTPAuthenticationError).`), nunca
  o endereço, o token ou a senha de app. O pedido não grava auditoria; a redefinição
  grava `editar` / `usuario`, com o próprio usuário como autor, na mesma transação.
- **O e-mail:** texto simples, assunto "MindCare: redefinição de senha", só com o link.
  Montado em `app/modulos/auth/email.py`, que concentra tudo o que sai por e-mail. O
  enviador é a dependência `obter_enviador_email`; nos testes, é o `EnviadorFalso`, e o
  `conftest.py` bloqueia qualquer conexão SMTP real.
- **Token no fragmento (`#token=`), e não na query (`?token=`):** o navegador nunca envia
  o fragmento ao servidor, então o token não chega ao servidor do frontend nem aos logs
  de acesso dele. A tela `/redefinir-senha` lê o token uma vez, guarda só na memória e
  tira o fragmento da barra de endereço com `navigate(..., { replace: true })`, sem
  recarregar a página.
- **Limitação conhecida (histórico do navegador):** o histórico global do navegador
  (como o `chrome://history`) registra a URL visitada, com o fragmento, antes de qualquer
  código da página rodar. Tirar o token da barra impede que ele apareça na tela e no
  botão "voltar", mas não o apaga desse histórico. O uso único e os 30 minutos limitam o
  risco.
- **Limitação conhecida (sessão aberta):** redefinir a senha não derruba sessões já
  abertas. Um token de login emitido antes continua valendo até vencer, em no máximo 60
  minutos, como na limitação do "sair".
- **Limitação conhecida (limite de pedidos):** não há limite de pedidos por e-mail ou por
  origem. Cada link só serve uma vez e vence em 30 minutos.
- **Pontos em aberto, para decisão do Erick:** limite de pedidos, e-mail em HTML com o
  logo e qualquer biblioteca de envio de e-mail.

### Sessão por inatividade (DF4-6, revisão da D2)

A D2 previa token de 60 minutos sem renovação. Revista pelo Erick em 07/10/2026, na F4:

- **Validade igual ao tempo de inatividade:** `JWT_EXPIRACAO_MINUTOS`, agora com padrão
  `30`. Mesmo sem o frontend, um token esquecido morre nesse prazo.
- **Renovação enquanto há uso:** `POST /api/auth/renovar` recebe o token de login
  válido e devolve um novo, no formato do login. Recusa (401) token vencido, token com
  `finalidade` (redefinição de senha, state do Google, proposta da IA), usuário
  desativado e a requisição sem token.
- **Limite absoluto da sessão:** `JWT_LIMITE_SESSAO_HORAS`, padrão `12`, que não pode
  ser menor que a validade. O token leva `auth_time`, a hora do login original, que a
  renovação mantém. Nenhum token vale além do limite (a validade é cortada nele), e a
  renovação depois dele é recusada com 401 ("Sua sessão chegou ao tempo máximo. Entre
  novamente."). Token sem `auth_time`, emitido antes da DF4-6, conta o login pela
  emissão.
- **`validade_segundos`** no login e na renovação, além do `expira_em`: o frontend conta
  a validade a partir de quando recebe a resposta, sem depender do relógio do
  computador.
- **Auditoria:** o login continua gravando `login`; a renovação **não grava**, porque é
  a continuação da mesma sessão.
- **No frontend:** no F5, a tela entra pela renovação (e não pelo `/api/usuarios/eu`).
  A atividade (teclado, mouse, toque e rolagem, sem guardar o que foi digitado) faz a
  renovação na metade da validade. Sem atividade pelo tempo da validade, a sessão
  termina com "Sua sessão foi encerrada por inatividade.". Com texto clínico não salvo,
  a inatividade e o 401 (inclusive o do limite absoluto) abrem o diálogo de reentrada,
  com o e-mail travado. A validade fica só na memória (F-4).

### Decisões da F4 no backend (prontuário e sessão)

- **`sessao_id` só na listagem de agendamentos** (`SQL_LISTAR` e `AgendamentoListado`),
  como a DF3-6: nada que toque `sessao` entra no `COLUNAS`, que a IA usa. Minimização no
  SQL: o id vem só para o psicólogo do agendamento; para os outros perfis (inclusive o
  psicólogo com acesso administrativo na agenda de outro), `null`. Nunca conteúdo.
- **`sem_sessao=true`** na listagem traz só os agendamentos do próprio psicólogo logado
  ainda sem sessão; para os outros perfis, nada.
- **`paciente_nome_social`** na lista de prontuários (`GET /api/prontuarios`), para o
  nome em destaque da DF2-4.

### Decisões da F5 no backend (financeiro)

- **Nome social nas cobranças:** o `paciente` das respostas de cobrança traz `id`, `nome` (o completo)
  e `nome_social`, para o destaque da DF2-4.
- **Quem registrou o pagamento:** no detalhe da cobrança, cada pagamento traz o
  `registrado_por_nome` (`PagamentoDetalhado`). As respostas de criar e corrigir pagamento
  continuam sem ele; a tela relê o detalhe depois de cada ação.

### Decisões da F6 no backend (senha provisória, perfis e retorno do Google)

- **DF6-3. Senha provisória.** A senha definida pelo administrador, na criação
  (`POST /api/usuarios`) ou na redefinição (`POST /api/usuarios/{id}/senha`), grava
  `senha_provisoria = true`. A troca da própria senha e a redefinição pelo link do e-mail
  gravam `false`; o primeiro administrador (`criar_admin`) nasce com `false`; o rehash do
  login mantém o valor. O `UsuarioResposta` traz o campo, e com ele o login, a renovação,
  `GET /api/usuarios/eu` e a lista de usuários.
- **Bloqueio na dependência:** `usuario_atual` recusa com 403
  `{"detalhe": "Troque a senha provisória para continuar.", "codigo": "senha_provisoria"}`
  quem tem senha provisória; vale por padrão para toda rota, inclusive as que vierem
  depois, e as administrativas (o 403 vem antes da checagem de acesso administrativo).
  Só três rotas usam `usuario_com_senha_provisoria`, sem a checagem: `GET /api/usuarios/eu`,
  `POST /api/usuarios/eu/senha` e `POST /api/auth/renovar`. Token inválido e usuário
  inativo continuam 401. **Toda rota nova usa `usuario_atual`.**
- **Troca no primeiro acesso:** com `senha_provisoria` verdadeira,
  `POST /api/usuarios/eu/senha` não exige a `senha_atual` (o login recém-feito já a
  comprovou; se vier, é ignorada), e a nova precisa ser diferente da provisória, conferida
  contra o hash atual (422, "A nova senha precisa ser diferente da senha provisória.").
  Fora do primeiro acesso, a `senha_atual` é obrigatória (422 "Informe a senha atual.",
  com o campo) e conferida (401 se errada). O administrador não redefine a própria senha
  por `POST /api/usuarios/{id}/senha` (409, "Para trocar a própria senha, use Minha
  conta."). A senha provisória não vence.
- **Todo psicólogo tem acesso administrativo** (migração 003): o backend grava `true` ao
  criar ou mudar alguém para psicólogo, mesmo que o corpo envie `false`, e o banco recusa
  o contrário. Com isso, todo psicólogo tem os poderes administrativos da V6 e da D-E6-7
  (configuração e grade de qualquer psicólogo, agenda de qualquer psicólogo como a
  secretária, gestão de usuários). O poder clínico não muda: realizado, falta e
  cancelamento pelo paciente continuam só do psicólogo do atendimento, e o acesso clínico
  só do responsável pelo prontuário.
- **Usuários do perfil administrador:** só quem é desse perfil cria usuário administrador,
  dá esse perfil a alguém na edição e edita, desativa, reativa ou redefine a senha de um
  administrador. Os demais, mesmo com acesso administrativo, recebem 403. Não há "criar
  conta" no login: novos usuários são sempre criados por quem tem acesso administrativo.
- **O acesso administrativo do psicólogo não amplia o clínico nem o financeiro:** ele
  continua vendo só as cobranças dos próprios atendimentos (D-E8-2) e não acessa o
  prontuário de que não é responsável (D-E7-2). Testes em `test_financeiro.py` e
  `test_clinico.py` conferem isso com um psicólogo com a flag.
- **Retorno do Google:** o callback responde 303 para
  `{FRONTEND_URL}/configuracoes#google=conectado&enviados=N&falhas=M` ou
  `#google=erro&motivo=<código>`, com os códigos `recusado` (sem `code`), `invalido`
  (`state` ausente, adulterado, vencido ou usuário inativo), `sem_permissao`,
  `nao_configurado`, `indisponivel` e `conflito`. Nunca o `code`, o `state`, o `error` do
  Google nem o texto do erro. `ServicoIntegracaoGoogle.retorno_da_conexao` captura o
  `ErroNegocio`, faz `rollback` (sem ele, a dependência faria commit) e devolve o código;
  `endereco_de_retorno` monta a URL. O schema `ConexaoConcluida` saiu.

### Decisões da F7 no backend (assistente de IA no frontend)

- **Texto simples:** a instrução de sistema tem a regra `REGRA_TEXTO_SIMPLES`, em
  `ia/funcoes.py` ("Responda em texto simples e curto, sem tabelas, títulos, negrito, listas
  com marcadores nem outra marcação de Markdown."). A tela mostra a resposta como texto puro
  de qualquer forma.
- **Código nos 409 da aprovação:** proposta vencida traz `"codigo": "sugestao_vencida"`
  (`token.py`); sugestão já decidida, `"codigo": "sugestao_decidida"` (`ia/servico.py`).
  Os outros 409, como o horário ocupado, vêm só com o `detalhe`, e a sugestão continua
  pendente.
- **Nome social só para a tela:** `paciente_nome_social` entra no `para_tela` de
  `cobrancas_pendentes` e nas propostas de `sugerir_agendamento` e `sugerir_cancelamento`,
  nunca no que vai ao modelo nem no token. O teste "nada sensível vai ao Groq" procura
  também o nome social.
- **`funcao` na resposta** de `POST /api/ia/perguntas`: o mesmo valor gravado em
  `funcao_chamada`, ou `null`. A tela escolhe como mostrar os `dados` por ele.
- **Ajustes do teste real (0.21.1):**
  - **Períodos já calculados:** `periodos_de_referencia(dia)`, em `app/tempo.py`, função
    pura, devolve hoje, esta semana, semana passada, semana que vem (segunda a domingo),
    este mês e mês passado. A instrução de sistema lista esses períodos, calculados com
    `hoje()` a cada pergunta, e pede ao modelo que use exatamente essas datas
    (`REGRA_PERIODOS`). Antes, a mesma "esta semana" saía com datas diferentes.
  - **Aviso de resultado de todos os atendimentos:** o campo `aviso`, só para a tela, com
    "Este resultado considera todos os seus atendimentos, não só o paciente citado.".
    Desde a 0.22.0, aparece só quando a pergunta tem menção e uma função filtrável foi
    chamada sem o parâmetro `paciente` (o modelo esqueceu). A regra antiga, que dizia ao
    modelo que as funções não filtravam por paciente, saiu: com ela, o modelo deixava de
    chamar função.
  - **Sem termo técnico:** a instrução proíbe a palavra "marcador", exemplos como @P1 e
    marcadores inventados; se faltar o paciente, o modelo pede para "citar o paciente com
    @" (`REGRA_SEM_TERMO_TECNICO`). Quando a pergunta cita um paciente, o modelo continua
    se referindo a ele pelo marcador, que a tela troca pelo nome.
- **Frase fixa de fora de escopo (0.21.2):** sem função chamada, o texto do modelo
  continua descartado, e a resposta é "Só consigo ajudar com perguntas sobre agenda e
  finanças. Para agendar ou cancelar, cite o paciente com @ e informe o dia e o horário."
  (`RESPOSTA_FORA_DE_ESCOPO`). A segunda parte orienta quem pede um agendamento sem citar
  o paciente: no teste real, o modelo pedia o paciente sem chamar função, e a frase antiga
  confundia.
- **Filtro por paciente (0.22.0, trazido da F8):** `resumo_atendimentos`,
  `resumo_financeiro`, `faltas_no_periodo` e `cobrancas_pendentes`
  (`FUNCOES_COM_FILTRO_DE_PACIENTE`) ganham o parâmetro opcional `paciente`, o marcador
  (P1), trocado pelo id como nas sugestões. As consultas dos repositórios recebem
  `paciente_id` opcional (`%s::uuid IS NULL OR paciente_id = %s::uuid`) e continuam
  filtrando pelo psicólogo logado. O modelo recebe só os mesmos números; a tela recebe
  também `paciente` (`id`, `nome_completo` e `nome_social`) e mostra o nome junto do
  período. A instrução diz que o paciente citado vai no parâmetro
  (`REGRA_PACIENTE_NO_PARAMETRO`) e que pedido de agendamento ou cancelamento sempre chama
  a sugestão, mesmo sem paciente (`REGRA_SUGESTAO_SEMPRE`).
- **Textos fixos sem a segunda chamada ao Groq (0.22.0):** em `sugerir_agendamento` e
  `sugerir_cancelamento`, o `paciente` passou a ser opcional. Sem ele, nada é sugerido, a
  situação é `paciente_nao_informado` e o texto é do backend ("Para sugerir o agendamento,
  cite o paciente com @ e informe o dia e o horário." ou "Para sugerir o cancelamento,
  cite o paciente com @ e informe o dia e o horário do atendimento."). Marcador fora do
  mapa, nas seis funções que recebem paciente, dá `paciente_nao_identificado` e "Não
  encontrei o paciente citado. Digite @ e escolha o paciente na lista.". Nos dois casos,
  o modelo não é chamado de novo, e o registro fica `consulta_gestao` / `respondido`, com
  a função preenchida.

### Decisões da F8 no backend (ajustes do assistente e atendimentos por mês)

- **DF8-9. Nome sem `@` recusado.** Em `perguntar`, depois da checagem das menções e antes
  do `efetivar()`, o serviço lê os nomes de todos os pacientes, ativos e inativos
  (`RepositorioPaciente.listar_nomes`, nome completo e social), e compara em Python, com as
  funções puras de `app/modulos/ia/nomes.py`: sem acento e sem diferença de maiúsculas,
  palavras de até 2 letras ignoradas, recusa quando a pergunta tem duas palavras seguidas
  de algum nome. Os marcadores `@P1` saem antes. Achou: 422 (`RegraViolada`) no campo
  `texto`, "Use @ para citar o paciente. A pergunta não foi enviada ao serviço de IA.". O
  Groq não é chamado, nada é gravado em `interacao_ia` e o nome não vai para o log.
  **Limitação conhecida:** nome social de uma palavra só não é bloqueado, porque uma
  palavra sozinha não bloqueia (para não recusar perguntas com palavras comuns). O mesmo
  vale para quem digita só o primeiro nome.
- **DF8-10. Instrução de sistema:** `REGRA_ATENDIMENTOS_REALIZADOS` (atendimentos são os
  realizados) e `REGRA_CANCELAMENTOS` (cancelamentos em geral pela `resumo_atendimentos`;
  `faltas_no_periodo` só para faltas e cancelamentos pelo paciente), em `ia/funcoes.py`,
  com as descrições das duas funções ajustadas.
- **DF8-13. Atendimentos por mês:** `GET /api/pacientes/{id}/atendimentos-por-mes`, os
  últimos 12 meses, do mais recente para o mais antigo, com `mes` (`AAAA-MM`, no fuso da
  clínica), `realizados`, `faltas` e `cancelados`, pelo status do agendamento
  (`RepositorioAgendamento.contar_por_mes_do_paciente`), sem tabela clínica; mês sem
  atendimento vem com zeros. Secretária: todos os atendimentos do paciente. Psicólogo: só
  os dele com o paciente, como no financeiro (D-E8-2). Administrador: 403. Paciente
  inexistente: 404. **Exceção à D-E5-2**, decidida pelo Erick: as outras rotas de pacientes
  continuam abertas a qualquer usuário logado.

- **`paciente` nulo nas funções da IA (0.23.1).** O modelo mandava `"paciente": null` em
  `cobrancas_pendentes` sem paciente citado, e o Groq recusava a chamada antes de chegar ao
  backend (400, `tool_use_failed`), que virava o 503 "O assistente não está disponível
  agora.". O `_PACIENTE` das seis funções que o recebem passou a `"type": ["string",
  "null"]`, fora do `required`. No backend (`_sem_paciente`, em `ia/funcoes.py`), ausente,
  `null`, texto vazio ou só com espaços são ausência de paciente: sem filtro nas consultas e
  `paciente_nao_informado` nas sugestões, nunca marcador inexistente. Outro tipo continua
  resposta inválida (`erro`).
- **Log do erro do Groq (0.23.1).** No status 400 ou maior, `ia/groq.py` grava uma linha
  `WARNING` "Erro do Groq: status=... tipo=... codigo=... chamada_com_funcao=sim|nao
  mensagem=...", com a mensagem do Groq cortada em 300 caracteres; na falha de conexão, só o
  tipo do erro. Nunca o corpo da requisição, a pergunta, a chave nem o `failed_generation`,
  que traz o texto gerado pelo modelo. A resposta ao usuário não muda.
- **Horários livres sem repetir a lista (0.23.2).** `REGRA_HORARIOS_LIVRES`, em
  `ia/funcoes.py`: nas respostas de `horarios_livres`, o modelo resume em uma frase (por
  exemplo, quantos dias têm horários livres) e não repete os horários no texto, porque a
  lista já aparece no quadro de dados. Na tela, um botão só, "Agendar horário", embaixo da
  lista, abre o Novo agendamento no início do primeiro intervalo (DF8-11, revista).

### Correções da 0.25.0 (busca, campos de hora e de data, texto e período do assistente)

- **Busca pelo nome social:** ver "Busca de pacientes", na Etapa 5. A ordem da listagem
  continua por `lower(nome_completo)`.
- **Texto final do assistente.** No teste real, "@P1 quantas sessões ela participou?" voltou
  com dezenas de linhas só com reticências, um "The..." e "Desculpe, parece que houve um
  erro. Vou tentar novamente.". O lixo veio no `content`: o raciocínio do gpt-oss vem em
  `message.reasoning`, que o sistema não lê. O `finish_reason` não era lido. Agora:
  - A segunda chamada envia `max_completion_tokens` = 1024
    (`LIMITE_TOKENS_SEGUNDA_CHAMADA`); a primeira, nenhum. **No gpt-oss, o raciocínio conta
    dentro desse limite:** conferido no Groq real, com 40 tokens, 38 foram de raciocínio, o
    `content` veio vazio e o `finish_reason`, `length`. O `reasoning_effort` (`low`,
    `medium`, `high`) e o `include_reasoning` existem, mas não são usados; o
    `reasoning_format` não vale para o gpt-oss.
  - `app/modulos/ia/resposta.py`, funções puras: `limpar` tira as linhas vazias ou só com
    pontos e reticências; `motivo_da_troca` devolve `vazia`, `cortada` (`finish_reason =
    "length"`), `longa` (mais de 600 caracteres depois da limpeza, `LIMITE_CARACTERES`) ou
    `frase_de_erro`. Com motivo, o texto vira "Confira o resultado no quadro abaixo."
    (`TEXTO_CONFIRA_O_QUADRO`), também nas sugestões, e a interação fica `respondido`
    (antes, o texto vazio dava 503 `erro`). Função chamada na segunda chamada continua
    `erro`. O quadro de dados não muda.
  - **Frases de erro** (`FRASES_DE_ERRO`), comparadas sem acento e sem diferença de
    maiúsculas: "houve um erro", "ocorreu um erro", "deu um erro", "parece que houve",
    "vou tentar novamente", "vou tentar de novo", "tentar novamente" e "tentar de novo".
    Só frases, **nunca a palavra "erro" sozinha**, para não trocar respostas válidas.
  - **Log:** uma linha `WARNING` "Resposta do assistente trocada pelo texto fixo:
    motivo=...", no padrão do "Erro do Groq", só com o motivo, nunca o texto do modelo.
    Sem coluna nova no banco.
- **Pergunta sem período.** "@P1 teve quantas faltas?" caía em fora de escopo: com `de` e
  `ate` obrigatórios, o modelo pedia o período em vez de chamar a função. Agora `de` e `ate`
  são opcionais e aceitam `null` em `resumo_atendimentos`, `resumo_financeiro`,
  `faltas_no_periodo` e `horarios_livres`. Ausentes, `null` ou vazios, o backend usa o
  `PERIODO_PADRAO`: "este mês" nas três primeiras e "próximos 7 dias" (hoje até hoje mais
  6, novo em `periodos_de_referencia`) em `horarios_livres`, calculados no dia de hoje no
  fuso da clínica. Só uma das duas datas continua resposta inválida (`erro`). O `periodo`
  do resultado ganhou `padrao` (o nome do período padrão, ou `null`), que vai ao modelo e à
  tela; a regra `REGRA_PERIODO_PADRAO` pede ao modelo que diga o período usado, e o quadro
  mostra "Período: este mês, de ... a ... (a pergunta não informou o período)", sem
  depender do texto do modelo. `cobrancas_pendentes` não mudou.
- **Campos de hora e de data do MUI.** Os campos "Hora inicial" e "Hora final" do diálogo
  de horário (Configurações) usam o `TimeField` do Novo agendamento (`timezone="UTC"`,
  `ampm={false}`); o estado guarda o valor do campo, e o texto `HH:mm` é montado ao
  salvar. A hora final igual ou antes da inicial é recusada também na tela, antes de
  enviar, com a mesma mensagem do backend ("A hora final deve ser depois da hora
  inicial."), que continua validando. Os filtros "De" e "Até" da Auditoria usam o
  `DatePicker`; a data incompleta fica só no campo e não consulta. Não sobrou nenhum
  campo de data ou hora do navegador.

### Decisões da Etapa 12.1 (dados de demonstração)

Especificação em `docs/ETAPA12.md`. Comando `python -m app.dados_demo`, em `app/dados_demo.py`.

- **Psicólogo de demonstração:** Helena Vasconcelos Prado, `helena.demo@mindcare-demo.example`
  (`.example` é domínio reservado) e CRP `99/000001` (região inexistente), com
  `senha_provisoria` falso. A senha vem da `DEMO_SENHA_PSICOLOGO` (opcional para o resto do
  sistema, fora do `repr` da configuração), conferida pela regra de senha. Sem secretária.
- **Recusas sem gravar nada:** `AMBIENTE=producao`, senha vazia ou fora da regra, sem
  `CHAVES_CRIPTOGRAFIA` e o e-mail de demonstração já existente (a única leitura de dado
  existente). CPF, e-mail ou CRP repetidos são recusados pelos índices únicos, e a transação
  inteira é desfeita, com a mensagem do dado repetido, sem o valor.
- **Sem serviço:** os serviços gravam auditoria, e o script não pode, então grava pelos
  repositórios e aplica as regras ele mesmo. Regras de serviço contornadas, só de data no
  passado: criar agendamento e série com início que já passou (D-E6-4 e D-E6-2). Nenhuma
  regra do banco é contornada.
- **Datas certas por INSERT explícito:** o agendamento cancelado entra com `cancelado_em`
  antes do início, no mesmo momento usado no `cancelamento_tardio`, e a sessão finalizada,
  com `finalizado_em` 3 horas depois do fim do atendimento, porque os repositórios gravam
  `now()` nessas colunas. Os repositórios não mudam. `inativado_em` e o `criado_em` do adendo
  e do encerramento ficam com o momento do script.
- **Cobrança pela regra do sistema:** `valor_da_cobranca` e `sugerir_cobranca`, de
  `financeiro/regras.py`. Realizado sempre cobra; falta segue a sugestão (cobra), com uma
  falta sem cobrança por decisão do psicólogo (V1); cancelamento pelo paciente cobra só se
  tardio; pelo profissional, nunca. Vencimento: data do atendimento mais 7 dias.
- **Datas relativas a agora** (`planejar(agora)`, função pura): 6 semanas antes até 2
  depois, na grade de segunda a sexta (08:00 às 12:00 e 14:00 às 18:00, sessões de 50 min
  nas horas cheias). Fim até agora: realizado ou falta; início depois de agora: agendado, ou
  confirmado nos dois próximos dias; o atendimento em andamento é pulado. O último realizado
  do mês corrente vira falta com cobrança. **Limitação conhecida:** no dia 1 antes da grade,
  ou com os primeiros dias do mês no fim de semana, "este mês" só tem agendamentos futuros;
  numa sexta ou num sábado, "amanhã" não tem grade. O README recomenda rodar na véspera da
  reunião.
- **Dados:** seis pacientes fictícios (um menor com a mãe como responsável, um com nome
  social de duas palavras, um com contato de emergência, valores diferentes e um inativo com
  prontuário encerrado por alta), CPFs com dígito verificador inválido de propósito (exige
  `VALIDAR_DIGITO_CPF=false`) e textos clínicos começando com "Registro fictício de
  demonstração.", cifrados pelo `cripto.py`.
- **Começar de novo:** o script não apaga nada. O README ensina a recriar o banco pelo
  pgAdmin; no banco de desenvolvimento, os dados de demonstração ficam.

### Decisões da F3 no backend (agenda no frontend)

- **DF3-6.** Só a listagem de agendamentos traz o nome do paciente
  (`paciente_nome_completo` e `paciente_nome_social`, schema `AgendamentoListado`),
  por subconsulta no `SQL_LISTAR`. O `COLUNAS` do `RepositorioAgendamento` não tem
  nome de paciente, porque também serve à IA (Etapa 11), e as outras respostas da
  agenda continuam sem ele.
- **DF3-7.** `GET /api/usuarios/psicologos`, para qualquer usuário logado: só `id` e
  `nome` dos psicólogos ativos, em ordem de nome, para o seletor da agenda. Declarada
  antes de `/{usuario_id}` no router. A gestão de usuários continua exigindo acesso
  administrativo.
- **F3.1. Horários livres:** `GET /api/usuarios/{id}/horarios-livres?data=AAAA-MM-DD`,
  para qualquer usuário logado, devolve os intervalos livres do dia no fuso da clínica,
  sem dado de paciente. Os erros seguem a grade (404, 422 para quem não é psicólogo,
  inativo aceito). O cálculo puro fica em `app/modulos/agenda/horarios_livres.py`, e a
  função `horarios_livres` da IA importa de lá: a tela e o assistente usam o mesmo
  cálculo. A rota fica num segundo router da agenda (`router_horarios_livres`, prefixo
  `/api`).

## Etapas

A numeração é fixa. A **ordem de execução** a partir da Etapa 5 é: 5, 6, 10, 7,
9, 8, 11, 12, 13. O Google Calendar (10) foi antecipado para logo depois da agenda
(6), porque depende de autorização em serviço externo.

1. Estrutura base — **concluída**
2. Banco e conexão — **concluída**
3. Autenticação e usuários — **concluída**
4. Configuração e horários — **concluída**
5. Pacientes e responsáveis — **concluída**
6. Agendamentos e recorrência — **concluída**
7. Prontuário, sessão, adendo e encerramento — **concluída**
8. Cobranças e pagamentos — **concluída**
9. Consulta do log de auditoria — **concluída**
10. Google Calendar — **concluída**
11. IA administrativa — **concluída**
12. Dados de demonstração e testes ponta a ponta — 8ª depois da 5 — em duas partes:
    - 12.1. Dados de demonstração (`python -m app.dados_demo`) — **concluída**
    - 12.2. Consolidação e cenários ponta a ponta pela API — próxima. Testes no navegador
      só se o Erick aprovar uma biblioteca.
13. Deploy — última

Faça **uma etapa por vez**. Antes de escrever código, mostre a lista de arquivos que
vai criar ou alterar e espere a confirmação.

## Como rodar

```powershell
cd backend
pytest -v                          # testes
uvicorn app.main:app --reload      # API em http://127.0.0.1:8000/docs
```

Os testes de banco usam a `DATABASE_URL` do arquivo `backend/.env`, criam um schema
temporário, rodam o `001_criacao_banco.sql`, o `002_senha_provisoria.sql` e o
`003_psicologo_administrativo.sql` dentro dele e apagam no fim.

**Banco: só o local.** Os testes rodam apenas no PostgreSQL local. O banco do
alwaysdata não é mais usado. O sistema terá um servidor Linux próprio, que ainda será
configurado; até lá, **não existe rodada remota**: não rode a suíte contra outro banco
nem peça essa rodada ao fim de uma etapa.

**Testes independentes do `.env`.** A suíte não pode depender do `.env` de quem roda.
O `tests/conftest.py` fixa, antes de qualquer import do `app`, um valor próprio dos
testes para toda variável que muda comportamento (Google, `VALIDAR_DIGITO_CPF`,
`CHAVES_CRIPTOGRAFIA`, `JWT_SEGREDO` e as demais). A única que vem do `.env` é a
`DATABASE_URL` do banco de teste. Um teste que precise de outro valor troca a
configuração no próprio teste, com `monkeypatch`. Variável nova no `config.py` entra
também na lista do `conftest.py`, e um teste em `test_base.py` acusa se faltar.
**Nenhum teste acessa a rede:** o `conftest.py` bloqueia toda requisição HTTP real, e o
Google é sempre o simulado, com `httpx.MockTransport`.
**O `.env` nunca vai para o repositório, e a senha nunca aparece em código, log ou
mensagem.**

## Frontend

React com TypeScript, MUI e Vite, em `frontend/`. Plano e etapas em
`docs/PLANO_FRONTEND.md`. A especificação de cada etapa fica em `docs/ETAPA_F<n>.md`.
Vale o mesmo processo do backend: uma etapa por vez, plano antes do código, testes
em cada etapa.

**Decisões:** F-1 TypeScript; F-2 MUI; F-3 FullCalendar só com as visões gratuitas
(dia, semana e mês); F-4 token do login no `sessionStorage` (sobrevive ao F5 e some ao
fechar a aba). A única exceção é o "Lembrar meu e-mail": marcado, depois de um login
bem-sucedido, guarda **só o e-mail** no `localStorage`, na chave `clinica.email`
(`src/auth/emailLembrado.ts`); desmarcado, apaga a chave. A senha e o token nunca vão
para o `localStorage`: a senha fica a cargo do gerenciador de senhas do navegador, que
reconhece os campos pelo `autocomplete` (`username` e `current-password`). Nenhum
outro dado vai para o armazenamento do navegador. Fuso fixo `America/Sao_Paulo` em
`src/utilitarios/datas.ts`, igual ao `FUSO_HORARIO` do backend: nenhuma rota informa o
fuso. Fonte do sistema no tema, sem pacote de fonte nem chamada externa.

**Identidade visual** (seção 8 do plano): nome MindCare, cores `#28958A` (principal,
da marca, nos destaques e fundos claros), `#207A71` (versão acessível, com 5,1:1 de
contraste com o branco: fundo dos botões e todo texto branco sobre a cor, e a
`primary` do tema) e `#101D2B` (texto escuro). Logo e ícone em `src/assets/`, com o
ícone também como favicon. Nome, slogan, cores e imagens ficam só em `src/marca.ts`; o tema, a barra e
o login leem dali. "Esqueci minha senha" leva a `/esqueci-senha`, que pede o link por
e-mail, e o link leva a `/redefinir-senha` (etapa RS, ver "Decisões da etapa RS"). As
duas telas são públicas, e o campo e as regras de senha ficam em `src/auth/CampoSenha.tsx`
e `src/auth/RegrasSenha.tsx`, para a tela de usuários reaproveitar.

**Bibliotecas aprovadas:** react, react-dom, typescript, react-router, @mui/material,
@emotion/react, @emotion/styled, @mui/icons-material, @mui/x-date-pickers, dayjs,
@fullcalendar/react com as visões daygrid, timegrid e interaction (a partir da F3,
fixos na versão 6.1.21 com o @fullcalendar/core, DF3-8) e vite.
Só para desenvolvimento: @vitejs/plugin-react, @types/react, @types/react-dom,
vitest, @testing-library/react, @testing-library/dom e jsdom.
**Não aprovadas:** axios, @tanstack/react-query, Redux e similares, react-hook-form,
formik, Playwright, Cypress, @testing-library/user-event, msw e pacotes de fonte. Para
usar qualquer outra, peça aprovação antes, como no backend.

**Estrutura** (`frontend/src/`): `api/` (a função `requisicao`, o `ErroApi` e os tipos
das respostas), `auth/` (token, contexto do usuário logado, proteção de rotas e
login), `layout/` (barra, menu e a lista de telas em `telas.tsx`), `componentes/`
(componentes visuais genéricos, usados por mais de uma tela, como o
`DialogoConfirmacao` e o `CampoBuscaPaciente`; DF2-7), `utilitarios/` (datas, dinheiro, CPF e o atraso da
busca) e `telas/<nome>/`, uma pasta por tela. Os testes ficam ao lado do
arquivo testado (`*.test.ts` / `*.test.tsx`). Toda tela nova entra na lista `TELAS`
de `layout/telas.tsx`, com os perfis e o `administrativo`: o menu e a proteção da
rota leem dela. Rota interna de uma tela, como `/pacientes/:id`, entra com
`menu: false`: fica protegida, mas fora do menu (DF2-6). Cada tela entra na lista com
`React.lazy` e é carregada só quando aberta (DF3-5); nenhuma tela é importada de forma
estática em `telas.tsx` nem no `App.tsx`, e o FullCalendar fica só no pedaço da agenda.
**Agenda e fuso (DF3-1):** o FullCalendar roda com `timeZone="UTC"` e recebe a hora de
relógio da clínica; a conversão fica em `src/utilitarios/relogio.ts`.

**Usuário logado:** vem do `usuario` da resposta do login e, no F5, da renovação
(`POST /api/auth/renovar`, DF4-6). Fica só no estado do React, com a validade do token.
O token nunca é decodificado no frontend.

**Senha provisória (DF6-3):** com `senha_provisoria` verdadeira, a `RotaProtegida` mostra
só a tela "Crie sua senha" (`auth/TelaCrieSuaSenha.tsx`), sem menu, só com a nova senha e
a confirmação (a provisória não é pedida de novo). O 403 com `codigo = "senha_provisoria"`
de qualquer chamada (reconhecido pela `requisicao`, com `ehSenhaProvisoria`) leva a ela
também.

**Menus (F6):** o menu da esquerda fica só com Início, Agenda, Pacientes, Prontuários e
Financeiro. O menu do nome, no topo, traz Minha conta (`/minha-conta`, todos),
Configurações (`/configuracoes`, psicólogo ou acesso administrativo, com
`ouAdministrativo`), Usuários (`/usuarios`, acesso administrativo) e Auditoria
(`/auditoria`, só o perfil administrador), cada item só para quem pode, uma linha
separadora e Sair. Não há botão "Sair" solto. Na lista `TELAS`, `menu: "usuario"` põe a
tela no menu do nome (`itensDoMenuUsuario`). A auditoria consulta só por ação do usuário,
porque cada consulta grava `visualizar` (DF6-5). Na tela Usuários, o acesso administrativo
fica marcado e travado para psicólogo e administrador; quem não é do perfil administrador
não vê esse perfil entre as opções nem as ações nas linhas de administradores.

**Assistente (F7):** `/assistente`, no menu da esquerda depois de Financeiro, só para o
perfil psicólogo, e o cartão "Pergunte ao assistente" na tela inicial, que nunca chama a IA
sozinho (a pergunta vai pelo estado da navegação). **A conversa vive só no estado da
tela**: nada vai para o armazenamento, o endereço ou o console, e sair da tela ou do
sistema (inclusive por inatividade) a apaga. **Pseudonimização** em
`telas/assistente/mencoes.ts`: o campo mostra `@Nome` (nome social em destaque), e o envio
leva `@P1` e o mapa `mencoes` só com ids; editar dentro de uma menção, ou apagá-la com
Backspace, remove a menção inteira. A resposta é texto puro, com `P1` trocado pelo nome;
os `dados` aparecem pelo campo `funcao`, e o `aviso`, quando vem, aparece acima deles.
Aprovar sem editar nunca envia `fim`; o diálogo
de edição só envia `fim` se a duração mudar. O cancelamento reaproveita o
`DialogoDecisaoCobranca` (`semPreSelecao` e `enviar`), sem nada marcado. Os 409 são
tratados pelo `codigo` (`tipoDoConflito`, em `api/ia.ts`). As chamadas da IA usam
`semSairNo401` e o `comReentrada`: o 401 abre a reentrada, e a conversa continua. Sair da
tela com sugestão pendente pede confirmação (`useBlocker`).

**F8 (ajustes visuais e do assistente, decisões na seção 16 do plano):** o `Layout` põe
toda tela num `Container` `maxWidth="lg"`, e as telas não fixam largura própria. Ações destrutivas em texto vermelho, separadas; ações
secundárias de diálogo e de linha ficam no `componentes/MenuDeAcoes.tsx` ("Mais ações" no
agendamento, "Ações de <nome>" nos usuários). A reentrada segue a tela: as clínicas usam
`useReentradaClinica()` ("Entrar e salvar"); as outras, "Entrar e continuar". Campos do
paciente e do responsável com `semPreenchimento` (`utilitarios/semPreenchimento.ts`), para
o navegador não sugerir dados de quem usa o computador. Telefone exibido por
`utilitarios/telefone.ts`. No assistente, o 422 no campo `texto` (nome sem `@`) devolve a
pergunta ao campo, com o `detalhe` abaixo; "Agendar" nos horários livres abre a agenda
pelo `EstadoAgenda.novoInicio`, nunca pelo endereço; a conversa vazia mostra exemplos.

**F8.1 (ajuste visual, seção 17 do plano):** fundo `MARCA.cores.fundoPagina` com cartões
brancos de borda suave, pelo tema; `body2`, botões e células com 15 px. Tela inicial com
indicadores (`telas/inicio/Indicadores.tsx`) que usam os dados que a tela já carrega. O
assistente ocupa a largura do conteúdo, num cartão com o campo no rodapé, e as mensagens
ficam em até 70 % dela. Botões dos formulários de página no `componentes/RodapeDoCartao.tsx`,
com Cancelar antes de Salvar.

**Tela de retorno depois do login:** só na memória do `ContextoAuth`. Guardada na sessão
expirada e na saída por inatividade, com o id do usuário, e usada só se o login seguinte
devolver o mesmo id; "Sair" a limpa, e o próximo login abre a tela inicial. A
`RotaProtegida` não leva a tela anterior pela navegação.

**Roteador de dados:** as rotas ficam em `ROTAS`, no `App.tsx`, montadas com
`createBrowserRouter` no `main.tsx` e `createMemoryRouter` nos testes. É o que permite o
aviso de saída com texto clínico não salvo (`useBlocker`, em `auth/ProtecaoDeTexto.tsx`).

**Mensagens:** sucesso vai para o Snackbar (`componentes/Mensagens.tsx`, `useMensagens`),
que some em cerca de 5 s; erro e aviso continuam fixos na tela, com `Alert` (DF4-5).

**Telas clínicas:** prontuário e sessão chamam a API com `semSairNo401` e passam pelo
`comReentrada` do `ContextoAuth`: no 401, o diálogo de reentrada pede a senha e a
operação é repetida (DF4-3). Cada uma lê o conteúdo uma vez ao abrir, porque cada
leitura grava `visualizar` (D-E7-3), e usa a resposta do salvamento em vez de ler de
novo. **O 409 nelas não descarta o texto:** com versão salva mais nova (feita em outra
janela), o texto digitado fica, com o aviso e dois botões, cada um com confirmação:
"Carregar a versão salva", que substitui o texto, e "Salvar meu texto mesmo assim", que
salva com o `atualizado_em` da versão mais nova, guardado na releitura do 409. Se esse
salvamento for recusado (como a sessão finalizada na outra janela), aparece o `detalhe`,
sem reler de novo. As outras telas continuam com a DF2-5.

### Regras do frontend

1. **O backend é a fonte da verdade.** A tela não reimplementa regra de negócio:
   valida o básico para ajudar o usuário (campo obrigatório, formato) e mostra a
   mensagem que o backend devolver.
2. **Erros:** toda chamada passa pela `requisicao` de `src/api/cliente.ts`, que
   transforma a resposta da regra 11 num `ErroApi` com `status`, `detalhe`, `erros` e
   `extras`. A tela mostra o `detalhe` e destaca o campo pelo nome
   (`mensagemDoCampo`). Nunca mostra texto técnico em inglês. Falha de rede: "Não
   foi possível conectar ao servidor.".
3. **401:** apaga o token e volta para o login com a mensagem "Sua sessão expirou.
   Entre novamente.". Na requisição de login, o 401 é só o erro de e-mail ou senha.
   Nas telas de prontuário e de sessão, o 401 abre o diálogo de reentrada, sem perder
   o texto (DF4-3). O token é renovado enquanto há uso e sai por inatividade (DF4-6).
4. **Controle otimista:** toda edição envia o `atualizado_em` lido. No 409, a tela
   avisa que outra pessoa alterou o registro e recarrega os dados.
5. **Permissões:** o menu e os botões aparecem conforme o perfil e o
   `acesso_administrativo`, mas isso é só conveniência. Quem garante é o backend.
6. **Dado clínico:** nunca vai para `console.log`, para a URL, para o
   `sessionStorage` nem para mensagens de erro. Só aparece na tela do psicólogo
   responsável. A camada da API nunca escreve no console o corpo enviado nem o
   recebido.
7. **Nenhum segredo no frontend.** O endereço da API vem do `VITE_API_URL`. Chave do
   Groq, segredo do Google e qualquer outra chave ficam só no backend.
8. **Datas** aparecem no fuso da clínica e no formato brasileiro (`dd/mm/aaaa`, 24
   horas), pelas funções de `src/utilitarios/datas.ts`. Data pura (`2026-10-05`) não
   passa por fuso. **Dinheiro** aparece como `R$ 1.234,56`, por
   `src/utilitarios/dinheiro.ts`, a partir do valor em texto que a API devolve, sem
   converter para número de ponto flutuante.
9. **Tipos:** os tipos TypeScript das respostas seguem os schemas da API, e o nome
   dos campos é o mesmo do backend.

**Testes:** a suíte não depende do `.env` (o `vite.config.ts` fixa
`VITE_API_URL=http://api.teste` e `TZ=UTC`). Cada teste tem até 30 s e cada `findBy`
até 5 s, porque os testes de tela são lentos no jsdom com a suíte em paralelo. Como as
telas são carregadas sob demanda, o teste espera a tela aparecer (`findBy`) antes de
usá-la. No calendário, os eventos são achados pelo `aria-label` com seletor, e não
por papel, que é lento com a grade inteira. Nenhum teste acessa a rede: o
`src/testes/preparacao.ts` troca o `fetch` por um que falha o teste, e cada teste
simula a API com `simularApi`, de `src/testes/auxiliares.tsx`.

**Limitação conhecida (sair):** não há rota de saída no backend, e o JWT não é
revogado. "Sair" apaga o token do navegador, mas uma cópia dele continua válida até
vencer, em no máximo 30 minutos (DF4-6).

```powershell
cd frontend
npm install
npm run dev        # http://localhost:5173, com o backend em http://localhost:8000
npm test           # Vitest
npm run build      # confere os tipos e gera dist/
```

## Documentação de apoio

| Arquivo | Conteúdo |
|---|---|
| `docs/PLANO_BACKEND.md` | Decisões aprovadas, divergências, bibliotecas e plano das etapas |
| `docs/PLANO_FRONTEND.md` | Decisões, bibliotecas, regras e etapas do frontend |
| `docs/ETAPA_RECUPERACAO_SENHA.md` | Especificação da etapa RS, recuperação de senha por e-mail |
| `docs/ETAPA12.md` | Especificação da Etapa 12.1, dados de demonstração |
| `docs/ANALISE_BACKEND.md` | Análise do modelo: tabelas, relacionamentos e regras por área |
| `backend/sql/001_criacao_banco.sql` | O modelo do banco |
| `backend/sql/testes_banco.sql` | 59 testes das regras do banco, usados no artigo |
| `docs/DESEMPENHO_TESTES.md` | Medição do tempo da suíte e a anatomia de uma requisição, no banco local e no alwaysdata (medição histórica, de quando ele ainda era usado), usada no artigo |

## Estilo de escrita

Nos comentários, nas mensagens de erro e nos textos em geral: português claro, sem
travessão longo, sem emoji. Mensagem de erro é escrita para o usuário da clínica
entender, não para o programador.
