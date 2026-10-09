# Plano de implementação do backend

Sistema de Gestão para Clínicas de Psicologia (TGI) · Versão 1 · 16/09/2026

**Fontes conferidas:**
- `001_criacao_banco.sql` — mesma versão de 14/09;
- `der_completo.png` — mesma versão de 14/09;
- `claude/ANALISE_BACKEND.md` (v2);
- requisitos da mensagem "Implementação do backend", seções 1 a 24;
- roteiro do TGI 2026-2, que exige a seção "Testes e Resultados" no artigo final.

**O SQL e o DER não foram alterados.** Até aqui, nada exige mudar o banco.

Todo o documento usa quatro marcações:

| Marcação | Significado |
|---|---|
| **[REQUISITO]** | Já definido por você |
| **[SUGESTÃO]** | Proposta minha |
| **[DECISÃO NECESSÁRIA]** | Precisa da sua aprovação |
| **[IMPLEMENTAÇÃO]** | Pode ser feito sem nova decisão |

---

## 0. Decisões aprovadas (16/09/2026)

**Tecnologia e ambiente**

| Item | Decisão |
|---|---|
| D1 | `psycopg` 3 com SQL explícito, sem ORM |
| D2 | JWT no cabeçalho `Authorization: Bearer`, validade de 60 min, sem *refresh token*. *Revista na F4 (DF4-6, 07/10/2026): validade de 30 min igual ao tempo de inatividade, renovação por `POST /api/auth/renovar` enquanto há uso e limite absoluto de 12 h desde o login (`JWT_LIMITE_SESSAO_HORAS`).* |
| D3 | **Síncrono**: rotas `def`, conexão síncrona do `psycopg` e cliente síncrono do `httpx`. A menção a "assíncrono" no artigo descreve um recurso do FastAPI, não uma exigência do sistema, então o artigo não precisa mudar. |
| D4 | **Python 3.13** (era 3.12; mudado em 24/09, é a versão instalada e os testes da Etapa 1 passaram nela) |
| Bibliotecas aprovadas | B1 `uvicorn`, B2 `psycopg`, B5 `argon2-cffi`, B9 `cryptography`, B10 `pytest`, B11 `httpx` |
| Bibliotecas aprovadas depois | B8 `tzdata` (24/09): sem ela o `zoneinfo` não encontra `America/Sao_Paulo` no Windows, e os testes da Etapa 1 falhavam. B9 `cryptography` entrou no `requirements.txt` na Etapa 10 (30/09), e o `httpx` passou a ser dependência de execução, não só de teste. O `requirements.txt` exige `fastapi>=0.121` (D-E10-5). |
| Bibliotecas não adicionadas | B3 `psycopg-pool` e B7 `pydantic-settings` ficam fora por enquanto. Se surgir necessidade real, apresento a justificativa antes. |
| Arquitetura | Orientada a objetos, com **serviço mais repositório** por módulo: um repositório por tabela (15) e um serviço por módulo (10), todos herdando de `RepositorioBase` e `ServicoBase` |
| Testes com banco | **Schema temporário** no **PostgreSQL local**, o único banco em uso. Desde 01/10 o banco do alwaysdata não é mais usado, e não existe rodada remota. O sistema terá um servidor Linux próprio, ainda a configurar (Etapa 13). |
| Etapa 1 | Concluída em 24/09: 16 testes aprovados na máquina do Erick |
| Etapa 4 | Concluída em 28/09: módulo `configuracao` (configuração de atendimento e grade de horários), 156 testes aprovados no total. Especificação em `docs/ETAPA4.md`. Seguem em aberto: teto da duração da sessão, limite de blocos e checagem de a sessão caber no bloco (provável Etapa 6). |
| Etapa 5 | Concluída em 28/09: módulo `pacientes` (paciente e responsável legal), 235 testes aprovados no total. Especificação em `docs/ETAPA5.md`. Seguem em aberto: quem pode desativar paciente, obrigatoriedade de `autorizacao_atendimento_em` e limites de idade. |
| Etapa 6 | Concluída em 29/09: módulo `agenda` (agendamento, série recorrente e transições), 323 testes aprovados no total no banco local (88 novos). Especificação em `docs/ETAPA6.md`. Comportamentos de implementação: na edição, se só o início vier, o fim acompanha, mantendo a duração; psicólogo sem configuração precisa informar o fim (422). A colisão entre ocorrências da mesma série é inalcançável pela API, porque a D-E6-1 prende o atendimento a um dia e o passo é de 7 ou 14 dias, então ela é testada direto na função. |
| Etapa 10 | Concluída em 30/09: módulo `integracoes` (Google Calendar), `app/seguranca/cripto.py` e a correção do momento do commit (D-E10-5), 380 testes aprovados no total no banco local (57 novos). Especificação em `docs/ETAPA10.md`. Cada proteção central foi conferida retirando-a por um momento: sem os `efetivar()`, sem o `scope="function"`, com relógios diferentes na gravação do envio e com o `ler_token` aceitando `finalidade`, o teste correspondente falha. |
| Etapa 7 | Concluída em 01/10, versão `0.11.0`: módulo `clinico` (prontuário, encerramento, sessão e adendo), com as seis colunas clínicas cifradas, e `app/tempo.py`. 424 testes aprovados no total no banco local (44 novos). Especificação em `docs/ETAPA7.md`. Também corrigidos dois testes da Etapa 10 que dependiam de o `.env` não configurar o Google; agora eles desligam o Google explicitamente. |
| Etapa 9 | Concluída em 02/10, versão `0.12.0`: consulta do log de auditoria (`GET /api/auditoria`), acrescentada ao `RepositorioAuditoria` que já gravava o log, e `no_fuso_da_clinica()` movida da agenda para `app/tempo.py`, sem mudar o comportamento. 474 testes aprovados no total no banco local (47 novos). Especificação em `docs/ETAPA9.md`. |
| Etapa 8 | Concluída em 02/10, versão `0.13.0`: módulo `financeiro` (cobrança, pagamento e sugestão de cobrança), `financeiro/regras.py` e as transições da agenda tratando a cobrança na mesma transação. 578 testes aprovados no total no banco local (101 novos). Especificação em `docs/ETAPA8.md`. Testes existentes ajustados: o paciente do cenário `c` dos testes da agenda ganhou valor acordado de 150,00, as chamadas de falta e cancelamento pelo paciente passaram a enviar `cobrar: false`, e `test_marca_realizado_e_falta_depois_do_inicio` passou a procurar o `editar` do agendamento nas duas últimas linhas da auditoria, porque o realizado agora grava depois a criação da cobrança. |
| F3 (agenda no frontend) | Concluída em 06/10, versão `0.16.0`, com duas mudanças pequenas no backend pedidas pela tela da agenda. **DF3-6:** a listagem de agendamentos (`GET /api/agendamentos`, schema `AgendamentoListado`) traz `paciente_nome_completo` e `paciente_nome_social`, por subconsulta só no `SQL_LISTAR`; o `COLUNAS` do `RepositorioAgendamento`, que também serve à IA, não mudou, e as outras respostas da agenda continuam sem nome de paciente. **DF3-7:** `GET /api/usuarios/psicologos`, para qualquer usuário logado, com só `id` e `nome` dos psicólogos ativos, em ordem de nome. 693 testes aprovados no total no banco local (9 novos), inclusive os da IA. Especificação em `docs/ETAPA_F3.md`. |
| F3.1 (ajustes da agenda) | Concluída em 07/10, versão `0.17.0`. Rota `GET /api/usuarios/{id}/horarios-livres?data=AAAA-MM-DD`, para qualquer usuário logado, com os intervalos livres do dia no fuso da clínica (`[{"inicio", "fim"}]`, sem dado de paciente). Os erros seguem a grade: inexistente 404, quem não é psicólogo 422, inativo aceito. O cálculo puro `intervalos_livres` passou de `ia/horarios.py` para `agenda/horarios_livres.py`, e a IA importa de lá; o `ServicoAgenda.horarios_livres` faz as mesmas leituras da função `horarios_livres` da IA, e um teste confere que as duas dão o mesmo resultado. A rota fica num segundo router da agenda, com prefixo `/api`. 707 testes aprovados no total no banco local (14 novos). Especificação em `docs/ETAPA_F3_1.md`. |
| F4 (prontuário e sessão no frontend) | Concluída em 07/10, versão `0.18.0`. **DF4-6, revisão da D2:** `JWT_EXPIRACAO_MINUTOS` com padrão 30, `JWT_LIMITE_SESSAO_HORAS` (padrão 12), `POST /api/auth/renovar` sem auditoria (o login continua gravando `login`), `auth_time` no token para o limite absoluto e `validade_segundos` no login e na renovação. **Agenda:** `sessao_id` só na listagem e só para o psicólogo do agendamento, e o filtro `sem_sessao`, só para os agendamentos do psicólogo logado; nada de `sessao` no `COLUNAS`, que a IA usa. **Clínico:** `paciente_nome_social` na lista de prontuários. 725 testes aprovados no total no banco local (18 novos), inclusive os da IA. Especificação em `docs/ETAPA_F4.md`. |
| F5 (financeiro no frontend) | Concluída em 07/10, versão `0.19.0`. Nas respostas de cobrança, o `paciente` traz também o `nome_social` (consulta das cobranças, que já fazia `JOIN` com `paciente`; a IA escolhe os campos um a um e não o recebe). No detalhe, cada pagamento traz o `registrado_por_nome`, por `LEFT JOIN usuario` só na consulta dos pagamentos da cobrança; as respostas de criar e corrigir pagamento não mudam. 727 testes aprovados no total no banco local (2 novos). Especificação em `docs/ETAPA_F5.md`. |
| F6 (configurações, usuários e auditoria no frontend) | Concluída em 08/10, versão `0.20.0`. Migração `sql/002_senha_provisoria.sql` (aprovada pelo Erick; o `001` não muda): coluna `usuario.senha_provisoria`. Senha definida pelo administrador é provisória; `usuario_atual` recusa com 403 e `codigo = "senha_provisoria"`, exceto `GET /api/usuarios/eu`, `POST /api/usuarios/eu/senha` e `POST /api/auth/renovar` (`usuario_com_senha_provisoria`). Nova senha diferente da provisória (422); o administrador não redefine a própria senha pela rota administrativa (409). O callback do Google responde 303 para `{FRONTEND_URL}/configuracoes#...`, só com o resultado ou um código de motivo. Ajustes antes do commit: no primeiro acesso, a troca dispensa a `senha_atual`; migração `sql/003_psicologo_administrativo.sql` (todo psicólogo com acesso administrativo, com a `ck_usuario_psicologo_administrativo`); só o perfil administrador cria, edita, desativa, reativa ou redefine a senha de administradores e dá esse perfil (403 para os demais); `GET /api/auditoria` só do perfil administrador (`usuario_administrador`). 773 testes aprovados no total no banco local (46 novos desde a F5). Especificação em `docs/ETAPA_F6.md`. |
| F7 (assistente de IA no frontend) | Concluída em 09/10, versão `0.21.0`. A instrução de sistema pede texto simples, sem tabelas nem Markdown (`REGRA_TEXTO_SIMPLES`). Os 409 da aprovação trazem `codigo`: `sugestao_vencida` e `sugestao_decidida` (o de horário ocupado continua sem código). `paciente_nome_social` vai só para a tela, nas cobranças pendentes e nas duas propostas; o teste "nada sensível vai ao Groq" procura também o nome social. A resposta de `POST /api/ia/perguntas` traz `funcao` (o mesmo valor de `funcao_chamada`, ou `null`). Ajustes do teste real com o Groq, na `0.21.1`: períodos de referência já calculados na instrução (`periodos_de_referencia`, em `app/tempo.py`: hoje, esta semana, semana passada, semana que vem, este mês e mês passado); campo `aviso` com menção em `resumo_atendimentos`, `resumo_financeiro` e `faltas_no_periodo`, só para a tela, e a regra de não atribuir o resultado delas a um paciente; a regra de nunca usar "marcador" nem exemplos como @P1 com o usuário. Na `0.21.2`, a frase fixa de fora de escopo ganhou a orientação "Para agendar ou cancelar, cite o paciente com @ e informe o dia e o horário." (o texto do modelo continua descartado quando não há função). Na `0.22.0`, trazido da F8: parâmetro opcional `paciente` em `resumo_atendimentos`, `resumo_financeiro`, `faltas_no_periodo` e `cobrancas_pendentes`, com o filtro nos repositórios (o modelo recebe só os números, e a tela também o paciente); `paciente` opcional nas sugestões, com texto fixo e sem a segunda chamada ao Groq quando falta (`paciente_nao_informado`) ou não é achado (`paciente_nao_identificado`, nas seis funções); o aviso só quando há menção e a função foi chamada sem o parâmetro. 799 testes aprovados no total no banco local. 788 testes aprovados no total no banco local (12 novos nos ajustes). Especificação em `docs/ETAPA_F7.md`. |
| F8 (ajustes visuais e do assistente) | Concluída em 09/10, versão `0.23.0`. Nenhuma mudança no banco. **DF8-9:** pergunta com nome de paciente digitado sem `@` é recusada antes do Groq (422 no campo `texto`, "Use @ para citar o paciente. A pergunta não foi enviada ao serviço de IA."), comparando em Python (`ia/nomes.py`) duas palavras seguidas do nome completo ou social de qualquer paciente, ativo ou inativo, sem acento e sem diferença de maiúsculas; nada é gravado em `interacao_ia` e o nome não vai para o log. Limitação conhecida: nome social de uma palavra só não é bloqueado. **DF8-10:** `REGRA_ATENDIMENTOS_REALIZADOS` e `REGRA_CANCELAMENTOS` na instrução de sistema. **DF8-13:** `GET /api/pacientes/{id}/atendimentos-por-mes` (12 meses; secretária vê todos, psicólogo só os dele, administrador 403, exceção à D-E5-2). 27 testes novos em `tests/test_f8.py`; 826 testes aprovados no total no banco local. Especificação em `docs/ETAPA_F8.md`. |
| Ordem de execução | A numeração das etapas não muda. A partir da 5, a ordem é: **5, 6, 10, 7, 9, 8, 11, 12, 13**. O Google Calendar (10) foi antecipado para logo depois da agenda (6), porque depende de autorização em serviço externo. |
| Validação | O PyPI não será liberado. Eu escrevo o código e os testes, e o grupo roda localmente e devolve os resultados. |

**Regras de negócio**

| Item | Decisão |
|---|---|
| V1 | Falta ou cancelamento pelo paciente **sem cobrança** significa que o psicólogo decidiu não cobrar. A decisão é definitiva nesta versão. |
| V2 | O psicólogo do atendimento marca `realizado`, `falta` e cancelamento pelo paciente. A secretária cria, edita, confirma e cancela pelo profissional. |
| V3 | No pagamento, só data e forma podem ser editadas. A exclusão é controlada e registrada na auditoria. Não há estorno lógico nem crédito. |
| V4 (ajustada) | O backend **impede marcar `realizado`** quando o prontuário do paciente está encerrado. Agendamentos futuros continuam permitidos. |
| V5 | O prontuário não pode ser encerrado enquanto houver sessão em rascunho. |
| V6 | O psicólogo edita a própria configuração e os próprios horários. Quem tem `acesso_administrativo` edita os de qualquer psicólogo. A secretária só lê. |
| V7 | A secretária vê cobranças e registra pagamentos, mas não decide cobrança nem acessa dados clínicos. |
| V8 | `agendado` e `confirmado` podem ir para `realizado`, `falta` ou `cancelado`. Esses três status são finais. |
| V9 | O primeiro usuário é criado por comando de terminal, e a ação é registrada na auditoria. |
| V10 | `dia_semana` segue ISO 8601 (1 = segunda). |
| V11 | Só o psicólogo usa a IA. `resumo_sessoes` passa a `resumo_atendimentos`, e `faltas_cobraveis` passa a `faltas_no_periodo`. A IA não acessa conteúdo clínico e não decide cobrança. |
| V12 | Recorrência semanal ou quinzenal, com data final inclusiva e **sem limite de 12 meses**. |
| V13 | A auditoria é implementada desde o início, e cada etapa tem os próprios testes. |
| D-E4-1 | Blocos de horário do mesmo psicólogo no mesmo dia não se sobrepõem (409). Blocos encostados são aceitos (intervalo `[)`). Regra de backend: antes de gravar, bloqueia a linha do psicólogo em `usuario` e lê os blocos do dia, ambos com `FOR UPDATE`. |
| D-E4-2 | A configuração de atendimento nasce com o psicólogo, na mesma transação (60 min, 3 h, cobra cancelamento tardio, cobra falta). Também é criada ao alterar um usuário cujo perfil final é psicólogo sem configuração, e nunca é apagada. O `PUT` cria quando não existe, sem exigir `atualizado_em`, com auditoria `criar`: é o conserto dos psicólogos anteriores à Etapa 4. |
| D-E4-3 | Bloco de horário é excluído de verdade, com auditoria `excluir`. O `DELETE` não exige `atualizado_em`. |
| D-E4-4 | Qualquer usuário autenticado lê configuração e grade de qualquer psicólogo. A escrita segue a V6. |
| D-E5-1 | Menor de 18 anos exige responsável legal no próprio cadastro, gravado na mesma transação do paciente. Idade calculada com a data de hoje no fuso configurado. Maior pode ter responsável (`curador`). Alterar a data tornando menor sem responsável dá 422, e excluir o último responsável de um menor dá 409. |
| D-E5-2 | Qualquer usuário autenticado lê e escreve o cadastro de pacientes e responsáveis. São dados cadastrais; o acesso clínico é da Etapa 7. |
| D-E5-3 | Não se desativa paciente com agendamento futuro `agendado` ou `confirmado` (409, com a quantidade). Alterar paciente, desativar e excluir responsável bloqueiam a linha do paciente com `FOR UPDATE` antes da checagem. |
| D-E5-4 | Dígito verificador do CPF implementado e testado, ligado por `VALIDAR_DIGITO_CPF` (padrão `false`). Ligado, recusa também CPF com todos os dígitos iguais. CPF opcional, gravado só com dígitos. |
| Busca de pacientes | Parâmetro único `busca`, sempre por início do texto: só dígitos (sem ponto, traço e espaço) procura CPF; o resto procura nome com `LIKE` escapado. Na collation `en_US.UTF-8` do banco, o índice `ix_paciente_nome_completo` não atende o `LIKE` com prefixo (conferido com `EXPLAIN`), mas atende a ordenação por `lower(nome_completo)` da listagem. O script do banco não foi alterado. |
| D-E6-1 | Agendamento fora da grade é recusado (422): precisa caber inteiro num único bloco do psicólogo, no horário local, com início e fim na mesma data local. |
| D-E6-2 | Série recorrente é tudo ou nada. Único lugar com checagem prévia de sobreposição, contra a agenda e entre as ocorrências; o `EXCLUDE` segue como garantia final. |
| D-E6-3 | `realizado`, `falta` e cancelamento pelo paciente funcionam desde a Etapa 6. Desde a Etapa 8, tratam a cobrança na mesma transação. |
| D-E6-4 | Não se cria nem se remarca para início no passado. `realizado` e `falta` só depois do início. Ambos 422. |
| D-E6-5 | O administrador tem na agenda o mesmo acesso da secretária, inclusive as mesmas recusas. |
| D-E6-6 | Série recusada: 422 sempre, `detalhe` com a frase geral e `ocorrencias` com cada data e motivo. O corpo de erro pode trazer campos estruturados além do `detalhe`. |
| D-E6-7 | Acesso administrativo dá poder administrativo, nunca clínico: o psicólogo com `acesso_administrativo` faz na agenda de qualquer psicólogo o que a secretária faz, mas `realizado`, `falta` e cancelamento pelo paciente são só do psicólogo do atendimento. |
| D-E6-8 | Filtros `de` e `ate` são data e hora, semiabertos (`inicio >= de` e `inicio < ate`), lidos no fuso da clínica quando vêm sem fuso. |
| Dependência entre módulos | Um módulo importa o repositório de outro, nunca o serviço. `contar_agendamentos_futuros_em_aberto` mudou do `RepositorioPaciente` para o `RepositorioAgendamento`. |
| D-E10-1 | Google chamado com `httpx` direto, sem SDK. Todo envio passa por `integracoes/google.py`, que recebe o `httpx.Client` de fora; nos testes, `httpx.MockTransport`. |
| D-E10-2 | Agenda dedicada "Clínica - Atendimentos", fuso `America/Sao_Paulo`, escopo `calendar.app.created`. |
| D-E10-3 | Sincronização só de ida, logo após o commit, na mesma requisição. Evento sem dado do paciente. Falha do Google não desfaz o agendamento. |
| D-E10-4 | Ao conectar, os agendamentos futuros em aberto do psicólogo são enviados. |
| D-E10-5 | Conexão das rotas com `scope="function"`, pelo apelido `Conexao` do `db.py`. Antes, com o FastAPI 0.141, o commit rodava depois de a resposta ser montada, e um commit que falhasse respondia 200 (medido em 30/09). Teste de regressão incluído. |
| D-E10-6 | O router pode orquestrar dois serviços com um commit entre eles. Um serviço continua sem importar outro serviço. |
| D-E10-7 | Campo `google` com `situacao`: `sincronizado`, `falhou` ou `sem_integracao`, e `null` quando a operação não mexe no Google. |
| D-E10-8 | Rotas da integração sem o Google configurado: 503 (`ServicoIndisponivel`). |
| D-E10-9 | Gravação do envio com `WHERE atualizado_em` e o mesmo `now()` nos dois campos; resposta relida depois da sincronização. |
| D-E10-10 | Agendamento que vira `falta` mantém o evento no Google. Só o cancelamento o tira. |
| D-E10-11 | A primeira conexão envia só os agendamentos futuros em aberto, nunca os passados. |
| D-E10-12 | O administrador não vê o estado da integração de outros psicólogos; cada um vê só o próprio. |
| D-E7-1 | O prontuário nasce na primeira sessão, com `INSERT ... ON CONFLICT (paciente_id) DO NOTHING` e leitura em seguida. Responsável: o psicólogo do agendamento; abertura: a data local do início dele. Nunca é excluído. |
| D-E7-2 | Só o psicólogo responsável acessa conteúdo clínico. Secretária, administrador e psicólogo com acesso administrativo que não é o responsável: 403. Paciente com prontuário de outro psicólogo: sessão recusada com 422. |
| D-E7-3 | Ler prontuário ou sessão com conteúdo grava `visualizar` na mesma transação; listagens sem conteúdo não gravam. |
| D-E7-4 | Prontuário encerrado pode ser reaberto; o histórico fica. Adendo aceito com prontuário encerrado. |
| Leitura com JOIN | Consultas de leitura podem fazer JOIN com outras tabelas para montar a resposta; cada repositório só escreve na própria tabela (Etapa 7, 01/10). |
| Versão | A `VERSAO` do `main.py` conta entregas, não o número da etapa: a Etapa 7 é a `0.11.0`, entregue depois da Etapa 10 (`0.10.0`), a Etapa 9 é a `0.12.0` e a Etapa 8 é a `0.13.0`. |
| Erro de criptografia | 500 com "Não foi possível ler os dados protegidos. Avise o suporte do sistema."; o log do servidor guarda só o tipo do erro. |
| `hoje()` | Movida para `app/tempo.py`, compartilhada por pacientes e pelo módulo clínico. Na Etapa 9, `no_fuso_da_clinica()` foi para o mesmo arquivo, compartilhada pela agenda e pela auditoria. |
| D-E8-1 | Marcar `realizado` cria a cobrança na mesma transação, com o valor informado ou o acordado do paciente; sem nenhum dos dois, 422. Falta e cancelamento pelo paciente exigem `cobrar`; cancelamento pelo profissional nunca cobra. |
| D-E8-2 | Secretária vê tudo e mexe em pagamentos e vencimento, sem decidir cobrança. Psicólogo só nas próprias, e é quem decide. Administrador sem CRP: 403. `acesso_administrativo` não amplia o financeiro. |
| D-E8-3 | Sugestão de cobrança para a tela pré-marcar a decisão; nunca decide. Só o psicólogo do agendamento, só em aberto, sem auditoria. |
| D-E8-4 | Pagamento com data futura dá 422. |
| `cobranca_id` | Em toda resposta de agendamento, lido do banco por subconsulta no `COLUNAS`; `null` quer dizer que não existe cobrança. |
| D-E9-1 | Cada consulta ao log grava `visualizar` / `log_auditoria`, com `entidade_id` nulo, na mesma transação e depois da leitura: aparece só na consulta seguinte. |
| D-E9-2 | Quem consulta o log vê todas as linhas, inclusive as de prontuário e sessão, que não têm conteúdo clínico. |
| D-E9-3 | Cada linha do log traz nome e e-mail de quem fez a ação (`LEFT JOIN` com `usuario`; `null` em `login_falho`), e nunca nome de paciente ou de outro registro. |
| Consulta do log | Só com `acesso_administrativo`. Filtros por usuário, ação, entidade, registro, origem e período semiaberto (`ate` antes de `de` dá 422, só na auditoria). Ordem por `id` decrescente, cursor `antes_de`, `limite` de 1 a 200 (padrão 50), busca de `limite + 1` linhas para preencher `proximo`. Sem `OFFSET` e sem `count(*)`. |

**Resolvido na Etapa 6:** a corrida entre desativar o paciente e agendar. A criação e a edição leem o paciente com `FOR SHARE`, que conflita com o `FOR UPDATE` da desativação. O mesmo vale para o psicólogo em `usuario`, contra as escritas na grade. Os dois testes de concorrência falham quando o bloqueio correspondente é retirado.

**Resolvido na Etapa 7:** a consulta da V4 saiu do `RepositorioAgendamento` e virou leitura com `FOR SHARE` no `RepositorioProntuario`, que conflita com o `FOR UPDATE` do encerramento. A criação de sessão usa o mesmo `FOR SHARE`. Os testes de concorrência cobrem as três corridas, e cada um dos quatro mecanismos (`FOR SHARE` da sessão, `FOR UPDATE` do encerramento, `FOR SHARE` da V4 e `ON CONFLICT`) foi retirado por um momento para confirmar que o teste correspondente falha.

**Em aberto no módulo clínico, para decisão do Erick quando surgirem**

- **Limitação conhecida:** não existe transferência do prontuário para outro psicólogo. Se o paciente passar a ser atendido por outro profissional, a sessão é recusada com 422.
- Limite de tamanho para os textos clínicos. Hoje não há.
- Desativar paciente com prontuário em acompanhamento. Hoje não há regra.
- Exportar o prontuário. A ação `exportar` existe no `log_auditoria`, mas não foi prevista.

**Etapa 8 (cobranças e pagamentos)**

- Feito: as transições gravam a cobrança, ou a decisão de não cobrar (V1), na mesma transação; o cancelamento tardio é classificado pela `antecedencia_cancelamento_horas`, na sugestão (D-E8-3).
- **Regra compartilhada:** `financeiro/regras.py`, funções puras, sem banco, importadas pela agenda e pelo financeiro. A agenda não importa o `ServicoFinanceiro`.
- **`cobranca_id` por subconsulta:** o `COLUNAS` do `RepositorioAgendamento` ganhou `(SELECT cobranca.id FROM cobranca WHERE cobranca.agendamento_id = agendamento.id)`. Foi preferida ao `LEFT JOIN` e ao `FOR UPDATE OF` porque um só trecho serve aos SELECT, aos `FOR UPDATE` e aos `RETURNING` de INSERT e UPDATE, que não aceitam JOIN. O `uq_cobranca_agendamento` garante no máximo uma linha, achada pelo índice da restrição.
- **Controle negativo:** o `FOR UPDATE OF c` de cada caminho foi retirado por um momento, um de cada vez:
  - registrar pagamento: falham os dois pagamentos simultâneos, a redução de valor com a redução chegando antes e o cancelamento com o cancelamento chegando antes;
  - alterar valor: falha a redução de valor com o pagamento chegando antes;
  - cancelar: falha o cancelamento com o pagamento chegando antes;
  - excluir pagamento: nenhum teste falha, e não há teste que possa falhar. Excluir só diminui o total pago, então nenhuma combinação com outro caminho leva a pago acima do valor nem a cobrança cancelada com pagamento. O bloqueio fica, como pede a especificação, e só põe a exclusão na mesma fila dos outros caminhos.
- **Por que os controles falham sempre, e não às vezes:** o INSERT do pagamento só toma o `FOR KEY SHARE` da chave estrangeira na cobrança, que não conflita com o UPDATE de `valor` ou `cancelada`. Sem o `FOR UPDATE`, nada segura a segunda transação.
- **Limitação conhecida:** faltas e cancelamentos pelo paciente gravados antes da Etapa 8 ficam sem decisão de cobrança registrada. Não há migração.
- **Em aberto, para decisão do Erick:** relatórios financeiros (a IA da Etapa 11 vai precisar de números agregados), recibo ou integração com a Receita Saúde, e qualquer coluna nova, como situação da cobrança ou estorno.

**Pendências da Etapa 10 (Google Calendar)**

- Etapa 7: reaproveitar `app/seguranca/cripto.py` para os dados clínicos. Feito.
- Etapa 13 (deploy): cadastrar no Google Cloud o `GOOGLE_REDIRECT_URI` de produção; publicar a tela de consentimento, ou manter os psicólogos como usuários de teste; guardar uma cópia da `CHAVES_CRIPTOGRAFIA` fora do servidor.
- **Limitação conhecida:** na troca de psicólogo, se a exclusão do evento na agenda do anterior falhar, o agendamento fica pendente, e o reenvio cria o evento na agenda do novo, mas o evento antigo sobra na agenda do anterior. O modelo não guarda em qual agenda o evento está. Não impede nada; o anterior pode apagá-lo à mão.
- **Teste alterado:** `test_configuracao_aceita_producao`, em `tests/test_base.py`, passou a informar `CHAVES_CRIPTOGRAFIA`, que se tornou obrigatória em produção nesta etapa. O teste continua provando a mesma coisa: a configuração completa de produção é aceita.
- Os três pontos em aberto da especificação foram decididos como estavam: D-E10-10, D-E10-11 e D-E10-12.

**Etapa 9 (consulta do log de auditoria)**

- **Correção da especificação:** a `ETAPA9.md` dizia que a ordem por `id` é estável porque o `id` cresce a cada inclusão. Não é bem assim, e a afirmação foi corrigida.
- **Limitação conhecida (ordem por `id`):** o `id` é reservado no INSERT, mas a linha só fica visível no commit. Exemplo: a transação A recebe o id 100 e demora a fazer o commit; a transação B recebe o 101 e faz o commit antes. Quem consulta nesse intervalo vê o 101 e não vê o 100. Se a navegação já desceu abaixo de 100 quando A fizer o commit, o 100 não aparece nas páginas seguintes, só numa consulta nova. Pelo mesmo motivo, `ocorrido_em` (o `now()` do início da transação) pode ficar fora de ordem em relação ao `id`. O risco se limita a transações em andamento durante a consulta, e as do sistema são curtas. O `OFFSET` teria o mesmo problema, além de repetir e pular linhas. Não há correção prevista.
- **Índice:** o `ix_log_auditoria_usuario_data` é `(usuario_id, ocorrido_em)`, e a ordem é por `id`. Com filtro por usuário, o banco usa o índice e ordena depois; sem filtro, percorre a chave primária de trás para frente. Basta para o volume do TGI, e o script do banco não foi alterado.
- **Em aberto, para decisão do Erick:** exportar o log (a R11 diz que não agora), prazo de guarda do log e cada usuário ver as próprias ações.

**Etapa 11 (assistente de IA)**

- As decisões da etapa estão no `CLAUDE.md` (D-E11-1 a D-E11-4, fluxo, funções, aprovação e a regra H, de 500 caracteres por pergunta).
- **Teste manual com a chave real, feito pelo Erick:** o Groq aceitou a requisição com `parallel_tool_calls: false` no `openai/gpt-oss-120b`, e a resposta trouxe a contagem certa. O parâmetro fica. A recusa de duas funções numa mesma resposta continua também pelo backend, como segunda barreira.
- **Limitação conhecida:** se o usuário digitar o nome do paciente por extenso, sem a menção com `@`, esse texto vai ao modelo. A retenção zero de dados no Groq reduz o risco, mas não o elimina.
- **Em aberto, para decisão do Erick:** funções novas, uso pela secretária, qualquer gravação de texto da conversa e limite de perguntas por usuário.

**Em aberto na agenda, para decisão do Erick quando surgirem**

- Operações sobre a série inteira, como cancelar esta ocorrência e as próximas. Hoje cada ocorrência é independente.
- Obrigar a duração a ser igual à da configuração. Hoje o fim informado é aceito livremente.
- Restrição de tempo para cancelar um agendamento cujo horário já passou.

**Pendências para a Etapa 13 (Deploy)**

- Configurar o servidor Linux próprio, que substitui o alwaysdata: PostgreSQL, a API e as variáveis de ambiente de produção.
- Custo de conexão: cada requisição abre uma conexão nova. Medido em 25/09 com o alwaysdata, abrir uma conexão levava cerca de 1,25 s a partir da máquina de desenvolvimento, com 200 ms por ida ao banco; no PostgreSQL local, no Windows, cerca de 170 ms. No servidor Linux, medir com a API e o banco na mesma máquina e, se o custo for alto, reavaliar o B3 `psycopg-pool`.

---

## 1. Conferência: requisitos × SQL × DER × análise

### 1.1 O que bate
| Item | Situação |
|---|---|
| 15 tabelas e 19 FKs | Iguais no SQL, no DER e na seção 3 dos requisitos |
| Perfis `psicologo`, `secretaria` e `administrador`, `acesso_administrativo` e `crp` | Iguais ao SQL (`ck_usuario_perfil`, `ck_usuario_crp`, `ck_usuario_administrador`) |
| Status do agendamento | Iguais ao `ck_agendamento_status` |
| Sessão só de atendimento realizado; sessão finalizada imutável | O banco já garante (`trg_sessao_regras`) |
| Adendo, encerramento e auditoria só aceitam inclusão | O banco já garante (`fn_somente_insercao`) |
| Agendamento com sessão: paciente, psicólogo e horário travados | O banco trava por trigger. A **modalidade** não está no trigger, então fica a cargo do backend (seção 8 dos requisitos). |
| Recorrência com `grupo_recorrencia_id`, sem FK | Igual ao SQL |
| `cobra_falta` e `cobra_cancelamento_tardio` só como preferência | Resolve C2 sem mudar o SQL (opção i da análise) |
| Pagamento sem estorno lógico e sem crédito | Resolve P5 (rejeitar excedente) e C4 (sem mudar o SQL) |
| `interacao_ia` sem relação com `sessao` | Igual ao SQL |
| Sem trigger de `atualizado_em` (P12) | Igual ao SQL |

### 1.2 Divergências e lacunas encontradas

**V1 — Registro da decisão "não cobrar"** (seção 11 × R2 da análise)

[REQUISITO]
- Se o psicólogo decidir não cobrar, a cobrança não é criada.
- O banco não recebe nenhuma estrutura nova para guardar essa decisão.

[SUGESTÃO] Com o modelo atual, a decisão fica registrada **de forma implícita**:
- A requisição que marca `falta`, ou `cancelado` com origem `paciente`, **exige** o campo `cobrar: sim/não`. A mudança de status e a eventual cobrança são gravadas na **mesma transação**, então não existe um estado "ainda não decidiu".
- Com isso, `falta` ou cancelamento pelo paciente **sem cobrança** significa "decidiu não cobrar". O `log_auditoria` (`editar` / `agendamento`) registra quem decidiu e quando.
- Para que essa leitura continue válida, **a decisão é definitiva**: o backend não permite criar cobrança depois para esse agendamento.

Limitação: o log não diz com todas as letras "não cobrar". A decisão é deduzida da ausência de cobrança.

[DECISÃO NECESSÁRIA]
- Você aceita esse registro implícito?
- A decisão é definitiva?

---

**V2 — Quem registra falta, cancelamento pelo paciente e atendimento realizado** (seção 5 × seção 11)

[REQUISITO]
- A secretária trabalha com a agenda.
- A decisão de cobrança em falta ou cancelamento pelo paciente é do psicólogo.

[SUGESTÃO] Divisão das ações de agenda:

| Ação | Quem faz |
|---|---|
| Criar, editar, confirmar e cancelar **pelo profissional** | Secretária ou psicólogo do atendimento |
| Marcar `realizado`, que gera cobrança | **Somente o psicólogo do atendimento** |
| Marcar `falta` ou `cancelado` pelo **paciente**, que exige decisão de cobrança | **Somente o psicólogo do atendimento** |

[DECISÃO NECESSÁRIA] Você aprova essa divisão? Ela afeta a Etapa 6.

---

**V3 — Alteração e exclusão de pagamento** (seção 12 × R4 da análise)

[REQUISITO]
- O pagamento é simples, sem estorno lógico, sem crédito e sem tabela nova.
- Pagamento não pode ser "simplesmente apagado sem controle" (R4).

[SUGESTÃO]
- **Editar:** só `data_pagamento` e `forma_pagamento`, com controle otimista e auditoria `editar`.
- **Valor errado:** o pagamento é excluído e lançado de novo.
- **Excluir:** permitido com bloqueio na cobrança e auditoria `excluir`. Limitação: o log guarda o id, **mas não o valor apagado**. Esse é o limite do modelo atual.
- **Cancelar cobrança:** só é permitido se a cobrança não tiver pagamentos.

[DECISÃO NECESSÁRIA] Você aprova? Se não aprovar, a alternativa é não permitir editar nem excluir pagamentos nesta versão. Afeta a Etapa 8.

---

**V4 — "Prontuário encerrado não permite novos atendimentos clínicos"** (seção 7)

[SUGESTÃO] O bloqueio vale para **criar sessão** (R10). Agendar e marcar como realizado continuam permitidos, porque não alteram o prontuário.

[DECISÃO NECESSÁRIA] O bloqueio é só para a sessão, ou também para novos agendamentos? Afeta as Etapas 6 e 7.

---

**V5 — Encerrar prontuário com sessão em rascunho** (proposta P14 da análise)

[SUGESTÃO] Recusar o encerramento enquanto houver sessão em rascunho.

[DECISÃO NECESSÁRIA] Você confirma? Afeta a Etapa 7.

---

**V6 — Quem edita `configuracao_atendimento` e `horario_atendimento`** (seção 5: "configurações administrativas")

Essas tabelas pertencem a cada psicólogo.

[SUGESTÃO]

| Quem | Permissão |
|---|---|
| Psicólogo | Edita as próprias |
| Usuário com `acesso_administrativo` | Edita as de qualquer psicólogo |
| Secretária | Apenas lê (precisa dos dados para agendar) |

[DECISÃO NECESSÁRIA] Você aprova? Afeta a Etapa 4.

---

**V7 — Secretária e financeiro** (seção 5: "informações administrativas permitidas")

[SUGESTÃO] A secretária vê cobranças e registra pagamentos, mas **não** decide cobrança de falta ou cancelamento (V2). O administrador sem CRP não acessa o financeiro.

[DECISÃO NECESSÁRIA] Você aprova? Afeta a Etapa 8.

---

**V8 — Transições de status** (seção 8: "conforme as regras do projeto")

[SUGESTÃO] Usar a tabela da R5 da análise:
- `agendado` pode ir para `confirmado`, `realizado`, `falta` ou `cancelado`;
- `confirmado` pode ir para `realizado`, `falta` ou `cancelado`;
- `realizado`, `falta` e `cancelado` são **finais**;
- `paciente`, `psicólogo`, horário e `modalidade` só podem ser editados em `agendado` ou `confirmado`.

[DECISÃO NECESSÁRIA] Você confirma que esses três status são finais? Afeta a Etapa 6.

---

**V9 — Primeiro usuário do sistema**

Só quem tem `acesso_administrativo` cria usuários, então alguém precisa criar o primeiro.

[SUGESTÃO] Um comando de terminal, `python -m app.criar_admin`, que cria o primeiro usuário com acesso administrativo e registra a ação na auditoria. Não usa biblioteca nova.

[DECISÃO NECESSÁRIA] Você aprova? Afeta a Etapa 3.

---

**V10 — Convenção de `dia_semana`**

[SUGESTÃO] ISO 8601: 1 = segunda e 7 = domingo. É o padrão do Python (`isoweekday`) e do PostgreSQL (`ISODOW`).

[IMPLEMENTAÇÃO] É uma decisão pequena e só precisa ser combinada com o frontend. **Vou usar ISO**, a menos que você prefira outra convenção.

---

**V11 — Funções da IA** (seção 14)

[REQUISITO]
- `resumo_sessoes` deve ser reinterpretada ou renomeada.
- `faltas_cobraveis` não pode decidir cobrança.

[SUGESTÃO]
- `resumo_sessoes` passa a se chamar `resumo_atendimentos`: uma contagem por status lida de `agendamento`, sem tocar em `sessao`.
- `faltas_cobraveis` passa a se chamar `faltas_no_periodo`: a quantidade de faltas e cancelamentos pelo paciente, separada entre "com cobrança" e "sem cobrança". É apenas informativa.
- Renomear não altera o banco, porque `funcao_chamada` é texto livre.

[DECISÃO NECESSÁRIA] Você aprova os nomes? Quais perfis podem usar a IA? Afeta só a Etapa 11.

---

**V12 — Detalhes da recorrência** (seção 9)

[IMPLEMENTAÇÃO] São decisões pequenas, e sigo com a opção mais simples:
- a primeira ocorrência é a data e hora informadas;
- semanal repete a cada 7 dias, e quinzenal a cada 14;
- a **data final é inclusiva**;
- as datas são geradas no horário local de São Paulo e convertidas para `timestamptz`.

[SUGESTÃO] Um teto simples para a série, por exemplo data final em no máximo 12 meses, para evitar que um erro de digitação (como 2099) gere milhares de linhas.

[DECISÃO NECESSÁRIA] Você quer esse teto? Ele **não** está nos requisitos, então só entra com sua aprovação.

---

**V13 — Ordem das etapas** (seção 21)

[SUGESTÃO] Duas mudanças, pelos motivos abaixo:
1. **Auditoria:** a função que *grava* o log entra na Etapa 2, e a Etapa 9 fica só com a *consulta* do log. O log precisa ser gravado na mesma transação de cada ação. Se ficar para a Etapa 9, será preciso reescrever todos os serviços das Etapas 3 a 8.
2. **Testes:** cada etapa entrega os próprios testes, e a Etapa 12 fica com a consolidação e os cenários ponta a ponta. A seção 22 pede "implementar → testar → validar" a cada etapa, e o artigo do TGI-2 exige "Testes e Resultados".

[DECISÃO NECESSÁRIA] Você aprova a nova ordem?

---

## 2. Estrutura inicial proposta

[SUGESTÃO] Organização por módulo, com nomes em português para acompanhar o banco (`usuario`, `agendamento`…) e evitar mistura de idiomas. Cada módulo tem só três arquivos, sem camadas extras.

```
backend/
├── app/
│   ├── main.py            # cria o app, CORS, tratadores de erro, registra rotas
│   ├── config.py          # variáveis de ambiente (fuso, CORS, banco, chaves)
│   ├── erros.py           # exceções de negócio → HTTP; SQLSTATE → HTTP (Etapa 2)
│   ├── db.py              # pool de conexões e transação (Etapa 2)
│   ├── auditoria.py       # registrar(...) na mesma transação (Etapa 2)
│   ├── seguranca/         # senha (Argon2id), token, permissões (Etapa 3); cripto Fernet (Etapa 7)
│   └── modulos/
│       ├── auth/          # login                         (Etapa 3)
│       ├── usuarios/      #                               (Etapa 3)
│       ├── configuracao/  # configuração + horários       (Etapa 4)
│       ├── pacientes/     # paciente + responsável legal  (Etapa 5)
│       ├── agenda/        # agendamento + recorrência     (Etapa 6)
│       ├── clinico/       # prontuário, sessão, adendo, encerramento (Etapa 7)
│       ├── financeiro/    # cobrança + pagamento          (Etapa 8)
│       ├── auditoria/     # consulta do log               (Etapa 9)
│       ├── financeiro/    # cobranças e pagamentos        (Etapa 8)
│       ├── integracoes/   # Google Calendar               (Etapa 10)
│       └── ia/            # assistente administrativo     (Etapa 11)
│           # cada módulo: router.py · schemas.py · servico.py
├── sql/001_criacao_banco.sql   # cópia exata do script do projeto
├── tests/
├── requirements.txt            # dependências de execução
├── requirements-dev.txt        # dependências de teste
├── .env.example
└── README.md
```

**Como uma requisição percorre o backend:**
1. `router`: valida a entrada (Pydantic) e confere a permissão.
2. `servico`: aplica as regras, abre a transação, executa o SQL e grava a auditoria.
3. O commit é feito.
4. Só então ocorrem as chamadas externas (Google e IA).

**Pastas vazias:** cada pasta de módulo só é criada na etapa em que é implementada, para não haver pastas vazias.

**O que não vou usar e por quê:**

| Item | Motivo |
|---|---|
| ORM | O SQL é a fonte da verdade (seção 3) |
| Camada "repositório" separada | Se um `servico.py` crescer demais, o SQL vai para um `consultas.py` do mesmo módulo |
| Injeção de dependência além da nativa do FastAPI | A nativa basta |
| Fila de tarefas (Celery/Redis) | Para o Google depois do commit, basta o `BackgroundTasks`, que já vem no FastAPI |
| Alembic | As mudanças de banco seguem em scripts SQL (`002_…`), como o RESUMO define |

---

## 3. Tecnologias e bibliotecas

### 3.1 Já definidas no projeto
Python, FastAPI (o Pydantic vem junto), PostgreSQL, Fernet e Argon2id, Render, Google Calendar e uma API de IA compatível com OpenAI.

### 3.2 Propostas (nenhuma entra sem aprovação)

| # | Biblioteca | Problema que resolve | Vantagens | Desvantagens | Complexidade | Necessidade | Etapa |
|---|---|---|---|---|---|---|---|
| **B1** | `uvicorn` | O FastAPI precisa de um servidor ASGI para rodar | Padrão da documentação do FastAPI e do Render | — | Nenhuma | **Necessária** | 1 |
| **B2** | `psycopg` 3 (`psycopg[binary]`) | Conectar ao PostgreSQL | SQL explícito, igual ao script; `e.sqlstate` alimenta o mapa de erros; suporta síncrono e assíncrono; linhas como dicionário | O SQL é escrito à mão | Baixa | **Necessária** (algum driver é obrigatório) | 2 |
| **B3** | `psycopg-pool` | Não abrir uma conexão nova a cada requisição, o que é lento no Render | Mesmos mantenedores do psycopg; cerca de 10 linhas de código | Mais uma dependência | Baixa | Opcional, recomendada | 2 |
| **B4** | `PyJWT` | Autenticar requisições sem guardar sessão. O banco não tem tabela de sessão, e criar uma mudaria o SQL. | Padrão amplamente usado; sem estado no servidor | O token vale até expirar. Mitigação: validade curta e checagem de `usuario.ativo` a cada requisição. | Baixa | **Necessária** se D2 for JWT | 3 |
| **B5** | `argon2-cffi` | Gerar e verificar o hash Argon2id, que já está definido | Biblioteca de referência; o padrão já é Argon2id; detecta hash que precisa ser refeito | — | Nenhuma | **Necessária** | 3 |
| **B6** | `email-validator` | Validar e-mail pelo `EmailStr` do Pydantic | É o complemento oficial do Pydantic (`pydantic[email]`) | Mais uma dependência | Nenhuma | Opcional (a alternativa é uma checagem simples) | 3 |
| **B7** | `pydantic-settings` | Ler e validar variáveis de ambiente, incluindo o `.env` em desenvolvimento | Mesma família do Pydantic; configuração tipada em um só lugar | Mais uma dependência | Nenhuma | Opcional (a alternativa é `os.environ` com conversão manual e sem `.env`) | 1 |
| **B8** | `tzdata` | O `zoneinfo` (America/Sao_Paulo) **não funciona no Windows** sem essa base de fusos | Sem efeito no Linux e no Render | — | Nenhuma | **Necessária** se alguém do grupo desenvolver no Windows | 4 |
| **B9** | `cryptography` | Fernet e MultiFernet, que já estão definidos | É onde o Fernet existe | — | Nenhuma | **Necessária** | 7 |
| **B10** | `pytest` (dev) | Testar cada etapa e gerar evidência para "Testes e Resultados" | Padrão em Python; fixtures simples | — | Baixa | Recomendada | 1 |
| **B11** | `httpx` (dev agora, execução depois) | O `TestClient` do FastAPI depende dele; mais tarde, chamadas ao Google e à IA | Suporta síncrono e assíncrono | — | Nenhuma | **Necessária** para os testes | 1 |

**Adiadas** (serão propostas na etapa correspondente, com a mesma análise):
- SDK do Google ou OAuth manual com `httpx` (Etapa 10);
- SDK `openai` ou `httpx` direto (Etapa 11). **Provedor: Groq**, pelo endpoint compatível `https://api.groq.com/openai/v1`, com a retenção zero ativada. A recomendação é chamar com `httpx` direto, e a decisão final fica para a Etapa 11;
- Docker (Etapa 13, opcional: o Render roda Python nativamente).

**Não recomendadas:**

| Biblioteca | Motivo |
|---|---|
| SQLAlchemy ORM | Duplicaria o esquema em classes Python, criando duas fontes da verdade, e esconderia o SQL que o TCC quer mostrar |
| Alembic | Os scripts SQL numerados já cumprem esse papel |
| `passlib` | Sem manutenção ativa |
| `python-jose` | O PyJWT basta |
| Celery/Redis | Complexidade desnecessária |

### 3.3 Decisões de tecnologia que preciso agora

**D1 — Acesso ao banco**

[SUGESTÃO] `psycopg` 3 com SQL explícito, sem ORM (B2 + B3).
- *Alternativa:* SQLAlchemy Core, que monta o SQL em Python. É menos manual, mas acrescenta uma abstração para aprender e explicar.

[DECISÃO NECESSÁRIA]

---

**D2 — Autenticação**

[SUGESTÃO] JWT no cabeçalho `Authorization: Bearer`:
- validade curta (60 min), sem *refresh token* nesta versão;
- a cada requisição o backend relê o usuário e recusa se `ativo = false`, então desativar um usuário tem efeito imediato;
- o logout é o frontend descartar o token.
- *Alternativa:* JWT em cookie HttpOnly, que protege melhor contra XSS. Porém, no Render, frontend e backend ficam em endereços separados. Se o navegador tratar os dois como sites diferentes (o que depende do domínio usado e ainda precisa ser verificado), o cookie exige `SameSite=None` e proteção contra CSRF, o que aumenta a complexidade.

[DECISÃO NECESSÁRIA]

---

**D3 — Síncrono ou assíncrono** → **decidido: síncrono** (ver seção 0)

- **Por que síncrono:** o FastAPI executa rotas `def` em um conjunto de *threads*. Isso já basta para o volume de uma clínica, inclusive enquanto aguarda a IA.
- **O que o assíncrono exigiria:** tirar o Argon2id do fluxo principal (ele travaria o servidor a cada login), limitar manualmente as conexões sem pool e usar *fixtures* assíncronas nos testes.
- **Artigo:** o texto cita o suporte assíncrono como característica do framework, o que continua correto.

---

**D4 — Versão do Python**

[IMPLEMENTAÇÃO] 3.12, fixada no Render pela variável `PYTHON_VERSION`. É uma decisão pequena e reversível.

---

**D5 — Onde fica o código**

Esta sessão **não está ligada ao seu computador**. Por isso, entrego cada etapa como um `.zip` para você colocar no repositório do grupo.

[DECISÃO NECESSÁRIA]
- Já existe um repositório (GitHub)?
- O frontend fica no mesmo repositório?

---

## 4. Ambiente de validação (aviso importante)

Neste ambiente de trabalho:
- **O PostgreSQL 16 está disponível.** Posso criar um banco temporário, rodar o `001_criacao_banco.sql` real e testar contra os triggers, CHECKs e o `EXCLUDE`.
- **O acesso ao PyPI (`pypi.org`) está bloqueado pela política de rede da organização** (resposta `403 host_not_allowed`). Não consigo instalar FastAPI, psycopg, argon2-cffi nem pytest pelo `pip`. Os pacotes do Ubuntu são antigos (FastAPI 0.101, Pydantic 1.x) e não representam o ambiente real.

**Opções:**
1. **(Recomendada)** Liberar `pypi.org` e `files.pythonhosted.org` nas configurações de rede da organização (o proprietário da organização faz isso nas configurações de administração). Assim eu rodo todos os testes aqui antes de entregar cada etapa.
2. Eu escrevo o código e os testes, e você roda `pytest` na sua máquina e me envia o resultado. Nesse caso, eu só consigo validar aqui o SQL.

[DECISÃO NECESSÁRIA] Qual opção você prefere?

---

## 5. Plano da Etapa 1 — Estrutura base (para aprovação)

**Objetivo:** ter um backend FastAPI que sobe, responde e tem testes, **sem banco e sem regras de negócio**.

**[IMPLEMENTAÇÃO] Arquivos (cerca de 12):**

| Arquivo | Conteúdo |
|---|---|
| `app/main.py` | App FastAPI com título e versão; CORS com as origens vindas da configuração; tratador que devolve os erros de negócio como JSON `{"detalhe": "..."}`; rota `GET /api/saude` → `{"status": "ok"}` |
| `app/config.py` | `AMBIENTE`, `CORS_ORIGENS` e `FUSO_HORARIO` (padrão `America/Sao_Paulo`). Só entram as variáveis usadas nesta etapa; banco e chaves entram nas etapas seguintes. |
| `app/erros.py` | `ErroNegocio` (base) e as exceções `NaoAutenticado` (401), `AcessoNegado` (403), `NaoEncontrado` (404), `Conflito` (409) e `RegraViolada` (422) |
| `app/__init__.py`, `app/modulos/__init__.py` | Pacotes vazios |
| `sql/001_criacao_banco.sql` | Cópia byte a byte do script do projeto |
| `requirements.txt` | `fastapi`, `uvicorn` (+ `pydantic-settings`, se B7 for aprovada) |
| `requirements-dev.txt` | `pytest`, `httpx` |
| `.env.example` | As variáveis desta etapa, com comentários |
| `.gitignore` | `.env`, `__pycache__`, `.venv`, `.pytest_cache` |
| `README.md` | Como instalar, configurar, rodar (`uvicorn app.main:app --reload`) e testar (`pytest`) |
| `tests/test_base.py` | Testes listados abaixo |

**Testes da etapa:**
1. `GET /api/saude` responde 200 com `{"status": "ok"}`.
2. Uma exceção de negócio vira o código HTTP correto, com o corpo `{"detalhe": ...}`.
3. O CORS devolve o cabeçalho para uma origem permitida e não devolve para outra.
4. A configuração usa `America/Sao_Paulo` por padrão e recusa um fuso inválido.
5. O `sql/001_criacao_banco.sql` é idêntico ao do projeto (comparação de hash).

**Validação que vou informar:** o resultado do `pytest`, o `uvicorn` subindo e a página `/docs` carregando.

**Fora da Etapa 1:** banco, autenticação e qualquer módulo de negócio.

**Prévia da Etapa 2 (banco e conexão):**
- `db.py`, com pool e transação;
- mapa SQLSTATE → HTTP;
- `auditoria.registrar()`;
- fixture de teste que cria um banco temporário, roda o `001` e o apaga no fim;
- `/api/saude` passa a checar o banco.

### O que preciso para começar a Etapa 1
1. D1, D2, D3 e D5, além das bibliotecas B1, B7, B10 e B11 (as da Etapa 1).
2. A opção do ambiente de validação (seção 4).
3. V13 (nova ordem das etapas).

V1–V9, V11 e V12 afetam etapas posteriores e podem ser respondidas depois.
