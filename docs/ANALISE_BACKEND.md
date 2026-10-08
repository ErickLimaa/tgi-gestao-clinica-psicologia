# Análise do modelo e proposta de estrutura do backend

Sistema de Gestão para Clínicas de Psicologia (TGI) · Etapa 0: análise, sem código

| Versão | Mudança |
|---|---|
| v1 | Análise do SQL e do DER, regras do backend e proposta de estrutura |
| v2 | Seção 7.2 reescrita com as decisões R1–R11, os conflitos com o SQL/DER (7.3), as propostas de alteração do SQL (7.4) e as perguntas em aberto (7.5). **O SQL e o DER não foram alterados.** |
| v3 | Os requisitos de implementação e as respostas a P1, P3, P5, P9 e P10 estão em `claude/PLANO_BACKEND.md`, que passa a ser a referência para a implementação. |
| v4 | Etapa F6: a migração `002_senha_provisoria.sql`, aprovada pelo Erick, acrescenta a coluna `usuario.senha_provisoria` (DF6-3). A `003_psicologo_administrativo.sql`, também aprovada, dá acesso administrativo aos psicólogos e cria a `ck_usuario_psicologo_administrativo`. O `001` não muda, e as contagens de tabelas, FKs, triggers e índices continuam as mesmas. O DER e o resumo do banco ficam fora do repositório, com o Erick. |

Fontes usadas: `001_criacao_banco.sql` (referência principal), `der_completo.png` e `RESUMO_BANCO.txt`.
O artigo `TGI_SistemadeGestãofinal.pdf` foi lido apenas para confirmar a stack. Ele ainda descreve a IA fazendo resumos de sessão; essa parte foi ignorada, conforme a decisão 2.

---

## 1. Conferência SQL × DER

| Item | SQL | DER | Situação |
|---|---|---|---|
| Tabelas | 15 | 15 | Iguais |
| Chaves estrangeiras | 19 | 19 linhas de relacionamento | Iguais |
| Colunas e tipos | — | — | Iguais em todas as tabelas conferidas |
| `interacao_ia` | FK só para `usuario` | "único vínculo: sem paciente nem sessão" | Iguais |

Não encontrei divergências entre o SQL e o DER.
Observação menor: o `RESUMO_BANCO.txt` cita `der_completo.svg`, `.dot` e `.mermaid`, mas o projeto só tem o `.png`.

---

## 2. As 15 tabelas

| # | Tabela | Módulo | Observações para o backend |
|---|---|---|---|
| 1 | `usuario` | Cadastro | Perfis `psicologo`, `secretaria` e `administrador`. Nunca é excluído, só desativado. Desde a migração 002, tem `senha_provisoria` (ver 5.2). |
| 2 | `paciente` | Pacientes | Exclusão lógica com `ativo` e `inativado_em`. |
| 3 | `configuracao_atendimento` | Cadastro | Uma linha por psicólogo. |
| 4 | `horario_atendimento` | Cadastro | Blocos semanais; `dia_semana` vai de 1 a 7. |
| 5 | `integracao_google` | Integração | Uma por usuário; `refresh_token_cifrado` usa Fernet. |
| 6 | `responsavel_legal` | Pacientes | Única FK com `ON DELETE CASCADE`. |
| 7 | `agendamento` | Agenda | Tabela central, com `EXCLUDE` contra sobreposição de horários. |
| 8 | `prontuario` | Clínico | Um por paciente; campos `bytea` cifrados. |
| 9 | `prontuario_encerramento` | Clínico | **Somente inclusão.** |
| 10 | `sessao` | Clínico | Situação `rascunho` ou `finalizado`; campos cifrados. |
| 11 | `sessao_adendo` | Clínico | **Somente inclusão**; campo `texto` cifrado. |
| 12 | `interacao_ia` | IA | Guarda apenas metadados; não tem `criado_em`/`atualizado_em`. |
| 13 | `cobranca` | Financeiro | Uma por agendamento; cancelamento lógico. |
| 14 | `pagamento` | Financeiro | Uma cobrança pode ter vários pagamentos (parciais). |
| 15 | `log_auditoria` | Auditoria | **Somente inclusão**; PK `bigint identity`. |

---

## 3. Relacionamentos (19 FKs)

**`usuario` → 11 tabelas**

| FK | Cardinalidade | Significado |
|---|---|---|
| `configuracao_atendimento.psicologo_id` | 1 : 0..1 (UNIQUE) | configura |
| `horario_atendimento.psicologo_id` | 1 : N | define |
| `integracao_google.usuario_id` | 1 : 0..1 (UNIQUE) | conecta |
| `agendamento.psicologo_id` | 1 : N | atende |
| `prontuario.psicologo_responsavel_id` | 1 : N | é responsável por |
| `prontuario_encerramento.registrado_por` | 1 : N | registra |
| `sessao.finalizado_por` | 1 : N (opcional) | finaliza |
| `sessao_adendo.autor_id` | 1 : N | escreve |
| `pagamento.registrado_por` | 1 : N | registra |
| `interacao_ia.usuario_id` | 1 : N | solicita |
| `log_auditoria.usuario_id` | 1 : N (opcional) | gera |

**`paciente` → 3 tabelas**

| FK | Cardinalidade | Significado |
|---|---|---|
| `responsavel_legal.paciente_id` | 1 : N (CASCADE) | tem |
| `agendamento.paciente_id` | 1 : N | possui |
| `prontuario.paciente_id` | 1 : 0..1 (UNIQUE) | tem |

**Demais tabelas → 5 FKs**

| FK | Cardinalidade | Significado |
|---|---|---|
| `prontuario_encerramento.prontuario_id` | 1 : N | histórico de encerramentos |
| `sessao.agendamento_id` | 1 : 0..1 (UNIQUE) | agendamento gera sessão |
| `cobranca.agendamento_id` | 1 : 0..1 (UNIQUE) | agendamento gera cobrança |
| `sessao_adendo.sessao_id` | 1 : N | sessão recebe adendos |
| `pagamento.cobranca_id` | 1 : N | cobrança é quitada por pagamentos |

**Colunas sem FK, por decisão do modelo:**

- `agendamento.grupo_recorrencia_id` agrupa as ocorrências de uma série.
- `log_auditoria.entidade_id` pode apontar para várias tabelas.

---

## 4. O que o banco já garante e como o backend responde

O backend valida essas regras **antes** de gravar, para devolver uma mensagem clara ao usuário. O banco continua como última barreira. Quando ele recusar uma operação, o backend converte o SQLSTATE em uma resposta HTTP:

| SQLSTATE | Origem | Resposta |
|---|---|---|
| `23505` unique_violation | e-mail, CRP, CPF, 1 prontuário, 1 sessão, 1 cobrança | 409 |
| `23P01` exclusion_violation | `ex_agendamento_sobreposicao` | 409 "horário ocupado" |
| `23514` check_violation | CHECKs e trigger de inserção de sessão | 422 |
| `23001` restrict_violation | triggers de imutabilidade | 409 |
| `23503` foreign_key_violation | FK inexistente ou RESTRICT | 404/409 |

---

## 5. Regras que o backend precisa implementar

Cada regra indica de onde vem: **[DB]** o banco já garante e o backend repete a validação; **[BE]** só o backend garante; **[DEC]** decisão sua informada nesta conversa.

### 5.1 Convenções gerais
- **[BE]** `atualizado_em = now()` em todo UPDATE. **Não haverá trigger para isso (P12).**
- **[BE]** Controle otimista: o cliente envia o `atualizado_em` que leu, e o UPDATE usa `WHERE id = :id AND atualizado_em = :lido`. Se nenhuma linha for afetada, a resposta é 409.
- **[BE]** Texto opcional vazio vira `NULL`, porque os CHECKs recusam `''`.
- **[BE]** E-mail é gravado em minúsculas; CPF é gravado com 11 dígitos, sem máscara.
- **[BE]** As colunas `bytea` recebem conteúdo cifrado com Fernet (MultiFernet, para permitir rotação de chave). A chave fica fora do banco, em variável de ambiente.
- **[BE]** Senhas usam Argon2id, e o banco guarda só o hash.
- **[BE]** Nenhuma chamada externa (Google ou IA) acontece com uma transação do banco aberta.

### 5.2 Usuários e permissões
- **[DB]** Psicólogo precisa ter CRP, e os demais perfis não podem ter. Administrador precisa ter `acesso_administrativo = true`.
- **[DEC]** Não existe tabela de psicólogo. O psicólogo autônomo usa `perfil = 'psicologo'` com `acesso_administrativo = true`.
- **[BE]** Só quem tem `acesso_administrativo = true` pode gerenciar usuários.
- **[BE]** Usuário nunca é excluído; a operação disponível é desativar (`ativo = false`).
- **[BE]** Usuário inativo não consegue fazer login.
- **[DB, migração 002]** `senha_provisoria boolean NOT NULL DEFAULT false`. Os usuários anteriores à migração ficam com `false`.
- **[DB, migração 003]** `ck_usuario_psicologo_administrativo`: `perfil <> 'psicologo' OR acesso_administrativo`. Os psicólogos anteriores ganham o acesso na própria migração. O backend grava `true` ao criar ou mudar alguém para psicólogo.
- **[BE, F6]** Só o perfil administrador cria, edita, desativa, reativa ou redefine a senha de usuários desse perfil, e só ele dá esse perfil a alguém (403 para os demais). A consulta do log de auditoria é só do perfil administrador.
- **[BE, DF6-3]** A senha definida pelo administrador, na criação ou na redefinição, é provisória (`true`). A troca da própria senha e a redefinição pelo link do e-mail a tornam `false`; o primeiro administrador, criado pelo terminal, nasce com `false`. Enquanto for `true`, toda rota autenticada responde 403 (`codigo = "senha_provisoria"`), exceto ler os próprios dados, trocar a própria senha e renovar o token. A senha nova precisa ser diferente da provisória; nessa troca, a senha atual não é pedida (o login recém-feito já a comprovou). O administrador não redefine a própria senha pelo caminho administrativo (409).
- **[BE]** As colunas `agendamento.psicologo_id`, `configuracao_atendimento.psicologo_id`, `horario_atendimento.psicologo_id` e `prontuario.psicologo_responsavel_id` só aceitam usuários com `perfil = 'psicologo'`. O banco não verifica isso, porque a FK aponta para `usuario`.
- **[BE]** A secretária não acessa prontuário, sessão, adendo nem encerramento (comentário da tabela `prontuario`).

### 5.3 Pacientes
- **[BE]** Não há exclusão física. Inativar grava `ativo = false` e `inativado_em = now()`; reativar grava `ativo = true` e `inativado_em = NULL` **[DB: ck_paciente_inativacao]**.
- **[DB]** O contato de emergência é preenchido com nome e telefone juntos, ou fica vazio nos dois.
- **[DB]** O CPF do responsável legal é único para cada paciente. O vínculo segue a lista fixa.

### 5.4 Configuração e horários
- **[DB]** Cada psicólogo tem uma única configuração, então a gravação funciona como "criar ou atualizar".
- **[DB]** `hora_fim > hora_inicio`, e o mesmo psicólogo não repete o mesmo `hora_inicio` no mesmo dia.
- **[BE]** Ao criar um agendamento sem `fim`, o backend calcula `fim = inicio + duracao_sessao_minutos`.

### 5.5 Agendamentos
- **[DB]** `fim > inicio`, e o mesmo psicólogo não pode ter horários sobrepostos. Agendamentos cancelados liberam o horário; faltas continuam ocupando.
- **[DB]** Status `cancelado` exige `cancelado_em` e `origem_cancelamento`; nos demais status, os dois ficam `NULL`.
- **[DEC + DB]** Se o agendamento já tem sessão, o backend recusa qualquer alteração de `paciente_id`, `psicologo_id`, `inicio` ou `fim`. O trigger também bloqueia a mudança de `status`.
- **[BE] Recorrência:** o backend gera N ocorrências com o mesmo `grupo_recorrencia_id` (UUID gerado no backend), **todas em uma única transação**. Cada ocorrência é um agendamento independente.
- **[BE] Google:** a gravação no banco é confirmada (commit) primeiro. Depois, fora da transação, o backend chama o Google. Por fim, uma transação curta grava `google_event_id` e `google_sincronizado_em`. O evento usa título genérico, e a sincronização vai só do sistema para o Google.

### 5.6 Prontuário, sessão, adendo e encerramento
- **[BE + DB] Criação concorrente do prontuário:** o prontuário é criado na primeira sessão com `INSERT … ON CONFLICT (paciente_id) DO NOTHING`, seguido de `SELECT`. Se duas requisições chegarem juntas, as duas terminam com o mesmo prontuário, e `uq_prontuario_paciente` continua como garantia.
- **[DB]** Só existe sessão para agendamento com status `realizado`, e cada agendamento tem no máximo uma sessão.
- **[BE] Edição simultânea do rascunho:** usa o controle otimista por `atualizado_em` descrito em 5.1.
- **[DEC + DB]** Sessão finalizada não pode ser alterada nem excluída. O backend verifica antes, e o trigger bloqueia no banco. Rascunhos podem ser editados e excluídos.
- **[BE + DB] Finalizar a sessão** grava, em uma única operação, `situacao_registro = 'finalizado'`, `finalizado_por` (usuário logado), `finalizado_em = now()` e `anotacoes_topicos = NULL`. O `registro_evolucao` é obrigatório nesse momento.
- **[DEC + DB]** Adendo aceita somente inclusão, com `autor_id` igual ao usuário logado.
- **[BE]** Adendo só pode ser registrado em sessão **finalizada**, conforme o comentário da tabela. O banco não verifica isso.
- **[DEC + DB] Encerrar o prontuário** acontece em uma única transação: INSERT em `prontuario_encerramento` e `prontuario.situacao = 'encerrado'`. A reabertura volta para `em_acompanhamento` e mantém o histórico (D26).
- **[BE]** Os campos clínicos são cifrados antes da gravação e decifrados só na resposta autorizada.

### 5.7 Financeiro (somente o que o modelo define)
- **[DB]** Cada agendamento tem no máximo uma cobrança. O valor da cobrança é `>= 0` e o de cada pagamento é `> 0`.
- **[BE]** O valor da cobrança é **copiado** de `paciente.valor_sessao_acordado` no momento em que ela é criada (anotação do DER).
- **[DB]** `cancelada = true` exige `motivo_cancelamento`, que segue a lista fixa (`isencao`, `cancelamento_no_prazo`, `cancelamento_pelo_profissional`, `erro_lancamento`, `outro`). A cobrança nunca é excluída.
- **[BE]** A cobrança não tem coluna de status. Pendente, parcial ou quitada são valores **calculados** a partir de `SUM(pagamento.valor)` comparado com `cobranca.valor`.
- **[BE] Processamento de pagamento:** `SELECT … FROM cobranca WHERE id = :id FOR UPDATE`, depois soma dos pagamentos existentes, validação e INSERT, tudo na mesma transação. Assim, dois pagamentos simultâneos não conseguem ultrapassar o valor da cobrança.
- **[BE]** `pagamento.registrado_por` recebe o usuário logado.
- **[DEC]** Em falta e cancelamento pelo paciente, **quem decide se haverá cobrança é o psicólogo**, e o sistema não decide sozinho. As regras completas estão em R1 e R2 (seção 7.2), e o conflito com `cobra_falta` e `cobra_cancelamento_tardio` está em C2 (seção 7.3).
- A Receita Saúde está em aberto no RESUMO e **não será implementada**.

### 5.8 Assistente de IA (somente gestão)
- **[DEC]** Não há vínculo com sessão nem com paciente, e nenhum dado clínico é usado.
- **[BE]** O modelo recebe só números agregados. Dados nominais vão direto para a tela. No fluxo de agendamento, o paciente é identificado por menção com `@` (pseudonimização).
- **[BE]** O backend grava apenas metadados: `tipo_uso`, `funcao_chamada`, `modelo`, `resultado`, `decidido_em` e os tokens. **Nunca grava o texto da pergunta nem o da resposta.**
- **[DB + BE]** Para `consulta_gestao`, o `resultado` é `respondido`, `fora_escopo` ou `erro`. O backend **sempre informa o resultado**, porque o DEFAULT `'pendente'` não passa no CHECK para esse tipo.
- **[DB]** `funcao_chamada` é obrigatória, exceto quando o resultado é `fora_escopo` ou `erro`.
- **[BE]** Uma `sugestao_agenda` nasce `pendente` e só pode mudar para `aprovado`, `aprovado_com_edicao` ou `descartado`, com `decidido_em = now()`. A mudança só é aceita a partir de `pendente`.
- **[BE]** Quando a sugestão é aprovada, a ação passa pelo **mesmo serviço** do formulário, com `log_auditoria.origem = 'assistente_ia'`.
- **[BE]** As funções já definidas são `resumo_sessoes`, `resumo_financeiro`, `cobrancas_pendentes`, `horarios_livres` e `faltas_cobraveis`. Pelo assistente, só é permitido criar e cancelar agendamentos. Há pontos a rever em duas funções; ver R9 e C6.
- **[BE]** A chamada ao modelo acontece fora de qualquer transação. As funções consultam o banco em transações curtas, somente de leitura.
- **[BE]** A API é compatível com OpenAI, e o provedor e o modelo são configuráveis (Groq como preferência).

### 5.9 Auditoria
- **[DEC + DB]** A auditoria aceita somente inclusão. O backend não terá nenhum endpoint de alteração ou exclusão.
- **[BE]** O registro nunca guarda conteúdo, apenas `usuario_id`, `acao`, `entidade`, `entidade_id`, `origem` e `ip`.
- **[BE]** O log é gravado **na mesma transação** da ação auditada. A exceção é o `login_falho`, que é gravado sozinho e pode ter `usuario_id = NULL`.
- **[BE]** O acesso a dados clínicos gera um registro `visualizar`.

---

## 6. Proposta de estrutura do backend

A proposta usa só Python e FastAPI (o Pydantic já vem com o FastAPI), com PostgreSQL, Fernet e Argon2id. O backend fica organizado por módulo, e cada módulo tem três arquivos.

```
backend/
├── sql/
│   ├── 001_criacao_banco.sql      # fonte da verdade (sem ferramenta de migração)
│   ├── 002_senha_provisoria.sql   # migração da F6: coluna usuario.senha_provisoria
│   └── 003_psicologo_administrativo.sql # migração da F6: psicólogo sempre administrativo
├── app/
│   ├── main.py                    # cria o app, registra routers e tratador de erros
│   ├── config.py                  # lê variáveis de ambiente (banco, chaves, Google, IA)
│   ├── db.py                      # conexão e helper de transação
│   ├── erros.py                   # SQLSTATE → HTTP (seção 4) + exceções de negócio
│   ├── seguranca/
│   │   ├── senha.py               # Argon2id: gerar/verificar hash
│   │   ├── cripto.py              # MultiFernet: cifrar/decifrar bytea
│   │   └── acesso.py              # usuário logado + checagem de perfil/acesso_administrativo
│   ├── auditoria.py               # registrar(acao, entidade, entidade_id, origem, ip)
│   └── modulos/
│       ├── autenticacao/          # login / logout
│       ├── usuarios/              # usuario
│       ├── configuracao/          # configuracao_atendimento + horario_atendimento
│       ├── pacientes/             # paciente + responsavel_legal
│       ├── agenda/                # agendamento + recorrência
│       ├── clinico/               # prontuario + encerramento + sessao + adendo
│       ├── financeiro/            # cobranca + pagamento
│       ├── google/                # integracao_google + sincronização
│       ├── assistente/            # interacao_ia + 5 funções
│       └── auditoria/             # consulta do log (somente leitura)
│           # cada módulo: router.py (rotas) · schemas.py (Pydantic) · servico.py (regras + SQL)
└── requirements.txt
```

Fluxo de uma requisição: `router` (valida a entrada com Pydantic e checa a permissão) → `servico` (aplica as regras da seção 5 e abre a transação) → banco → `erros.py` (se o banco recusar) → resposta.

### Ordem sugerida das etapas
1. Base: `config`, `db`, `erros`, `seguranca`, `auditoria`, autenticação e usuários
2. Configuração e horários
3. Pacientes e responsáveis
4. Agenda, com recorrência
5. Clínico: prontuário, sessão, adendo e encerramento
6. Financeiro
7. Integração com o Google
8. Assistente de IA

---

## 7. Decisões que dependem de você antes de programar

### 7.1 Tecnologias que o projeto ainda não define
O projeto define FastAPI, PostgreSQL, Fernet e Argon2id, mas não diz **como** implementar cada parte. Para cada item abaixo preciso da sua escolha:

| # | Necessidade | Opções comuns |
|---|---|---|
| T1 | Acesso ao banco | SQL puro com `psycopg` 3 · SQLAlchemy Core · SQLAlchemy ORM · `asyncpg` |
| T2 | Autenticação da API | JWT (`PyJWT`) · cookie de sessão HttpOnly |
| T3 | Servidor para rodar o FastAPI | `uvicorn` (o padrão da documentação do FastAPI) |
| T4 | Biblioteca do Argon2id | `argon2-cffi` · `pwdlib` |
| T5 | Biblioteca do Fernet | `cryptography` (onde o Fernet existe) |
| T6 | Chamadas HTTP ao Google e à IA | `httpx` · SDK `openai` + bibliotecas `google-auth` |
| T7 | Testes | `pytest` · nenhum por enquanto |
| T8 | Síncrono ou assíncrono | `def` síncrono (mais simples) · `async def` |


> A escolha das tecnologias fica para a etapa de estrutura, depois que R1–R11 estiverem fechadas. Qualquer biblioteca será proposta com o problema que resolve, a justificativa e o impacto na complexidade, e só entra no projeto com sua aprovação.

### 7.2 Regras de negócio R1–R11 (consolidadas)

Situação de cada regra: ✅ **definida** (vira requisito) · 🟡 **proposta** (a regra está escrita e aguarda sua aprovação) · ❓ **depende de resposta** (a pergunta está na seção 7.5).

| Regra | Situação | Pendências |
|---|---|---|
| R1 Criação de cobrança | 🟡 + ❓ | P1 |
| R2 Cancelamento e falta | 🟡 + ❓ + conflito | P2, P3, P4 · C1, C2, C3 |
| R3 Pagamento acima do valor | 🟡 | P5 |
| R4 Alteração ou estorno de pagamento | 🟡 + conflito | P6 · C4 |
| R5 Transições de status | 🟡 + ❓ | P7, P8 · C5 |
| R6 Recorrência | ✅ + ❓ | P9 (parâmetros da série) |
| R7 Dia da semana | 🟡 + ❓ | P10 |
| R8 Acesso a dados clínicos | 🟡 + ❓ | P11, P12 |
| R9 Uso da IA | 🟡 + ❓ | P13 · C6 |
| R10 Sessão com prontuário encerrado | 🟡 | P14 |
| R11 Exportação e auditoria | ✅ | — |

---

#### R1 — Criação de cobrança
**Definido:**
- A cobrança só é criada quando existe uma situação que gera cobrança ao paciente.
- Em falta e cancelamento, a cobrança **nunca** é criada automaticamente com base na configuração; quem decide é o psicólogo (R2).
- Cada agendamento tem no máximo uma cobrança (`uq_cobranca_agendamento`).

**Proposta:**
- **Atendimento realizado:** ao mudar o agendamento para `realizado`, o backend cria a cobrança **na mesma transação** (P1).
- **Valor:** por padrão, copia `paciente.valor_sessao_acordado`, e o usuário pode informar outro valor no momento da criação. Se o paciente não tiver valor acordado (a coluna aceita `NULL`), o valor é obrigatório na requisição.
- `data_vencimento` é opcional, como no modelo.
- A criação é registrada em `log_auditoria` (`criar`, `cobranca`), na mesma transação.

#### R2 — Cancelamento e falta
**Definido:**
- Quando o **paciente** cancela ou falta, o sistema não decide se haverá cobrança.
- O psicólogo decide **no próprio registro da ocorrência**. Por isso, a requisição que marca `falta` ou `cancelado` com `origem_cancelamento = 'paciente'` exige o campo de decisão (cobrar ou não cobrar), e o backend recusa a requisição sem ele.
- Se a decisão for **cobrar**, a cobrança é criada na mesma transação da mudança de status.
- A decisão precisa ficar registrada para histórico e auditoria.

**Proposta:**
- **Cancelamento pelo profissional** (`origem_cancelamento = 'profissional'`) não gera cobrança e não pede decisão.
- `antecedencia_cancelamento_horas` é usada **apenas para informar** o psicólogo se o cancelamento foi dentro ou fora do prazo (`inicio − cancelado_em`). A informação não decide nada (ver C2).

**Conflito:** como o modelo atual guarda a decisão de "não cobrar"? Ver C1 e a pergunta P2.

#### R3 — Pagamento acima do valor da cobrança
**Proposta (recomendada): rejeitar o excedente.** O modelo não tem onde guardar crédito ou saldo do paciente, e criar isso exigiria uma nova tabela.

O pagamento é processado em uma única transação:
1. `SELECT … FROM cobranca WHERE id = :id FOR UPDATE`. O bloqueio faz os pagamentos simultâneos da mesma cobrança esperarem na fila.
2. Recusa se `cobranca.cancelada = true`.
3. `total_pago = SUM(valor)` dos pagamentos válidos da cobrança (os não estornados, se R4-B for aprovada).
4. Recusa se `total_pago + novo_valor > cobranca.valor`; a resposta informa o saldo restante.
5. INSERT do pagamento com `registrado_por` igual ao usuário logado, mais o registro de auditoria (`criar`, `pagamento`).

Regras ligadas a essa:
- O valor da cobrança pode ser alterado enquanto ela está ativa, mas **nunca para menos que o total já pago**. A alteração usa o mesmo bloqueio.
- A cobrança só pode ser cancelada se não tiver pagamentos válidos. Se tiver, os pagamentos precisam ser estornados antes (R4).
- A situação financeira é **calculada**, sem coluna nova: `pendente` (nada pago), `parcial` (pago menor que o valor) e `quitada` (pago igual ao valor).

A alternativa seria aceitar o excedente como crédito, o que exige mudar o SQL. Ver P5.

#### R4 — Alteração, cancelamento e estorno de pagamento
Hoje a tabela `pagamento` não tem campo de cancelamento lógico, e `ck_pagamento_valor (valor > 0)` impede lançar um estorno com valor negativo. Ver C4.

| | **Opção A — sem mudar o SQL** | **Opção B — estorno lógico (recomendada, muda o SQL)** |
|---|---|---|
| Alterar | `data_pagamento`, `forma_pagamento` e `valor`, respeitando R3, com controle otimista e auditoria `editar` | Apenas `data_pagamento` e `forma_pagamento`, com auditoria `editar`. Para corrigir o valor, estorna-se o pagamento e lança-se um novo. |
| Cancelar/estornar | DELETE físico com auditoria `excluir`. O log guarda só o id, **sem os valores apagados**. | O pagamento é marcado como estornado, com motivo, e **nunca é apagado**. Auditoria `editar`. |
| Histórico | Perde-se o valor original | Fica completo |
| Coerência com o projeto | Contraria o princípio "nada é apagado de verdade" | Segue o mesmo padrão de `cobranca.cancelada` |

Nas duas opções, só pode alterar ou estornar quem pode registrar pagamento (R8), e o estorno usa o mesmo bloqueio `FOR UPDATE` na cobrança.

#### R5 — Transições de status
Nenhum status novo foi criado. Todos os valores abaixo já estão nos CHECKs do SQL.

**Agendamento** (`agendado`, `confirmado`, `realizado`, `falta`, `cancelado`)

| De → Para | confirmado | realizado | falta | cancelado |
|---|---|---|---|---|
| **agendado** | ✅ | ✅ (R1) | ✅ (R2) | ✅ (R2) |
| **confirmado** | — | ✅ (R1) | ✅ (R2) | ✅ (R2) |
| **realizado / falta / cancelado** | ❌ | ❌ | ❌ | ❌ |

- `realizado`, `falta` e `cancelado` são **finais**, conforme a proposta P7. Um cancelamento não é desfeito; se for preciso, cria-se um novo agendamento.
- `paciente_id`, `psicologo_id`, `inicio`, `fim` e `modalidade` só podem ser alterados em `agendado` ou `confirmado`. Com sessão registrada, a alteração é sempre bloqueada **[DEC + DB]**.
- Para mudar para `cancelado`, o backend grava `cancelado_em = now()` e `origem_cancelamento` **[DB]**.

**Cobrança** (a tabela não tem coluna de status)
- `ativa` (`cancelada = false`) → `cancelada` (`cancelada = true` + motivo). **A mudança é definitiva** (P8).
- Pendente, parcial e quitada são situações calculadas (R3).

**Pagamento**
- Opção A: a tabela continua sem estados.
- Opção B: `válido` → `estornado`, e o estorno é definitivo.

**Prontuário** (`em_acompanhamento`, `encerrado`)
- `em_acompanhamento` → `encerrado`: INSERT em `prontuario_encerramento` e UPDATE da situação, **na mesma transação**, com `SELECT … FOR UPDATE` no prontuário. Sem o bloqueio, dois encerramentos simultâneos gerariam dois registros de histórico.
- `encerrado` → `em_acompanhamento` (reabertura): ação explícita do psicólogo responsável, com auditoria `editar`. Os registros de encerramento continuam intactos (D26).
- `encerrado` → `encerrado`: recusado.

**Sessão** (`rascunho`, `finalizado`)
- A sessão só é criada em `rascunho`, e só para agendamento `realizado` **[DB]**.
- `rascunho` → `finalizado`: `UPDATE … WHERE situacao_registro = 'rascunho' AND atualizado_em = :lido`. Grava `finalizado_por`, `finalizado_em` e `anotacoes_topicos = NULL` **[DB]**.
- Um `rascunho` pode ser excluído, com auditoria `excluir`.
- `finalizado` é **final**: não pode ser alterado nem excluído. Correções são feitas por `sessao_adendo`, e o adendo só é aceito em sessão finalizada.

#### R6 — Recorrência ✅
- A série inteira é criada em **uma única transação**, com o mesmo `grupo_recorrencia_id`.
- Se qualquer ocorrência falhar (sobreposição, horário fora do atendimento pela R7, erro de validação), a transação inteira é revertida, e **nenhuma série fica pela metade**.
- Antes de gravar, o backend confere todas as datas e devolve **a lista das datas com problema**. A regra continua sendo tudo ou nada; a lista só ajuda o usuário a corrigir. O `EXCLUDE` do banco permanece como garantia final.
- A sincronização com o Google só começa depois do commit. Se ela falhar, a série não é desfeita: o `google_event_id` fica `NULL` e pode ser sincronizado depois.
- Cada ocorrência continua sendo um agendamento independente, com seu próprio status, cobrança e sessão.
- Falta definir os parâmetros da série (P9).

#### R7 — Dia da semana
**Proposta:**
- Cada ocorrência precisa cair **inteiramente** dentro de um bloco de `horario_atendimento` do psicólogo, no mesmo `dia_semana`: `hora_inicio ≤ início` e `fim ≤ hora_fim`.
- Convenção de `dia_semana`: **ISO 8601**, com 1 = segunda e 7 = domingo. É o padrão de `date.isoweekday()` no Python e de `EXTRACT(ISODOW …)` no PostgreSQL, então não exige conversão.
- `horario_atendimento` usa `time` sem fuso, e `agendamento` usa `timestamptz`. A comparação é feita no fuso da clínica, `America/Sao_Paulo`, definido na configuração do backend (variável de ambiente, sem alterar o banco). O `zoneinfo` da biblioteca padrão do Python resolve isso.

Falta confirmar a convenção e se a validação vale também para agendamentos avulsos (P10).

#### R8 — Acesso a dados clínicos e autorização
**Dados clínicos** são `prontuario`, `prontuario_encerramento`, `sessao` e `sessao_adendo`.

| Perfil | Acesso clínico |
|---|---|
| `psicologo` | Somente aos prontuários em que é `psicologo_responsavel_id` (P11) |
| `secretaria` | **Nenhum**, conforme o comentário da tabela `prontuario` |
| `administrador` (sem CRP) | **Nenhum** |
| `acesso_administrativo = true` | **Não amplia o acesso clínico.** Pelo comentário do SQL, esse campo só permite gerenciar usuários. |

Regras propostas para as ações clínicas:
- Criar, editar e finalizar a sessão: somente o psicólogo do agendamento (`agendamento.psicologo_id` igual ao usuário logado), que também precisa ser o responsável pelo prontuário.
- Adendo, encerramento e reabertura: somente o psicólogo responsável.
- Toda leitura de dado clínico gera auditoria `visualizar`.

**Matriz geral (proposta para aprovação):**

| Recurso | psicologo | secretaria | administrador | + `acesso_administrativo` |
|---|---|---|---|---|
| Gerenciar usuários | — | — | ✅ | ✅ |
| Configuração e horários | os próprios | leitura | P12 | — |
| Pacientes e responsáveis | ✅ | ✅ | P12 | — |
| Agenda (criar, alterar, cancelar pelo profissional) | os próprios atendimentos | todos | P12 | — |
| Registrar falta ou cancelamento **pelo paciente** (com decisão de cobrança) | os próprios atendimentos | P4 | — | — |
| Cobranças e pagamentos | os próprios atendimentos | todos | P12 | — |
| Dados clínicos | somente como responsável | ❌ | ❌ | não amplia |
| Integração com o Google | a própria | — | — | — |
| Assistente de IA | R9 | R9 | R9 | — |
| Leitura do log de auditoria | — | — | ✅ | ✅ |

A leitura do log também é registrada, com `visualizar` e `entidade = 'log_auditoria'`, valores que já existem no CHECK. A coluna "+ `acesso_administrativo`" soma permissões ao perfil do usuário. Um psicólogo autônomo com essa flag tem tudo o que o psicólogo tem, mais a gestão de usuários e a leitura do log.

#### R9 — Uso da IA
**Definido:**
- A IA é usada só para gestão: não faz resumo de sessão nem análise clínica, e não tem relação com `sessao`.
- `interacao_ia` continua ligada apenas a `usuario`.
- Nenhuma funcionalidade nova de IA será criada.

**Proposta de autorização:**
- **Quem usa:** perfil `psicologo`. O uso pela secretária depende de P13.
- **Escopo dos dados:** cada função consulta **somente os dados que o usuário já pode ver** (R8). Para o psicólogo, são os próprios atendimentos. O modelo recebe apenas números agregados.
- **Sem dados clínicos:** nenhuma função lê `sessao`, `sessao_adendo`, `prontuario` ou `prontuario_encerramento`.
- **Sugestões:** só quem pediu (`interacao_ia.usuario_id`) pode aprovar ou descartar, e só enquanto a sugestão estiver `pendente`. A execução passa pelo mesmo serviço e pelas mesmas permissões do formulário, com `origem = 'assistente_ia'`.
- **Cancelamento sugerido pela IA:** se o cancelamento for pelo paciente, a tela de aprovação exige a decisão de cobrança (R2). **A IA nunca decide cobrança.**
- **Dados nominais:** o paciente é mencionado por `@`, e o backend resolve o `paciente_id`. Os dados nominais não vão para o modelo.

**Conflito:** duas das funções já definidas precisam ser revistas diante de R2 e R9. Ver C6.

#### R10 — Sessão com prontuário encerrado
**Proposta: bloquear.**
- Se o prontuário do paciente estiver `encerrado`, o backend recusa a criação da sessão e informa que é preciso **reabrir o prontuário antes**. A reabertura é uma ação explícita do psicólogo responsável, registrada em auditoria (R5).
- O prontuário **não é reaberto automaticamente**. Assim, o histórico mostra uma decisão humana.
- Agendar e marcar `realizado` continuam permitidos, e a cobrança da R1 é criada normalmente, porque isso não altera o prontuário.
- Adendo em sessão finalizada de prontuário encerrado **continua permitido**. É correção de registro, e a Resolução CFP 001/2009 exige preservar e corrigir o histórico.
- Encerrar um prontuário que ainda tem sessão em `rascunho` é **recusado**. O psicólogo precisa finalizar ou excluir o rascunho antes.

#### R11 — Exportação e auditoria ✅
Nenhuma exportação será criada agora. Qualquer exportação futura deve seguir estas regras:
1. **Autorização:** as mesmas permissões de leitura da R8. Dado clínico só pode ser exportado pelo psicólogo responsável.
2. **Auditoria:** um registro `exportar` para cada entidade exportada (`entidade` e `entidade_id`, sem conteúdo), gravado na mesma transação da leitura.
3. **Proteção:** o conteúdo cifrado só é decifrado na resposta ao usuário autorizado. O arquivo não fica gravado no servidor e nunca é enviado à IA nem a serviços externos.
4. **Escopo:** somente dados que o usuário pode ver. A origem é `interface`, porque a IA não exporta.

---

### 7.3 Conflitos entre as decisões e o SQL/DER atual

| # | Conflito | Impacto |
|---|---|---|
| **C1** | R2 manda **não criar cobrança** quando o psicólogo decide não cobrar e, ao mesmo tempo, manda **registrar essa decisão**. O modelo não tem onde guardá-la: `agendamento` não tem campo para isso, e `log_auditoria` não guarda conteúdo. Sem cobrança e sem campo, "decidiu não cobrar" fica igual a "ainda não decidiu". | Alto. Exige escolher entre as opções da seção 7.4 (P2). |
| **C2** | `cobra_falta` e `cobra_cancelamento_tardio` foram modelados para decidir **automaticamente**, o que R2 proíbe. `antecedencia_cancelamento_horas` ainda serve como informação. | Médio. Os campos perdem a função original (P3). |
| **C3** | Os motivos `cancelamento_no_prazo` e `cancelamento_pelo_profissional` pressupõem que a cobrança **já existia antes** do cancelamento, mas pela R1 ela só nasce quando há algo a cobrar. | Baixo. Os motivos continuam válidos no CHECK, mas ficam sem uso, a menos que P2 = opção A. |
| **C4** | `pagamento` não tem cancelamento lógico, e `valor > 0` impede estorno negativo. Com o SQL atual, só dá para editar ou apagar fisicamente. | Médio (P6). |
| **C5** | `uq_cobranca_agendamento` somada ao cancelamento definitivo significa que uma cobrança cancelada **por erro** não pode ser recriada para o mesmo agendamento. | Baixo. Resolvido pela regra da R3: um erro de valor é corrigido editando a cobrança ativa, não cancelando (P8). |
| **C6** | A função `faltas_cobraveis` dependia de `cobra_falta`, que deixa de decidir. E o nome `resumo_sessoes` sugere resumo de sessão, que R9 proíbe. | Médio. Não muda o SQL, porque `funcao_chamada` é texto livre, mas exige redefinir as funções (P13). |

---

### 7.4 Propostas de alteração do SQL/DER (**não aplicadas**, aguardam aprovação)

Todas seguem a regra "enquanto o banco não existir, mudar direto no 001", e cada uma exige regenerar o DER e atualizar a validação final do script.

**Para C1 e C2 (decisão de cobrança em falta e cancelamento):**
- **Opção A — sem alteração no SQL.** Ao registrar falta ou cancelamento pelo paciente, a cobrança é **sempre** criada. Se o psicólogo decidir não cobrar, ela nasce `cancelada = true` com o motivo `isencao` (ou `cancelamento_no_prazo`, quando for o caso). A decisão fica registrada em uma coluna que já existe, e C3 deixa de ser conflito. Os relatórios e a IA consideram só cobranças com `cancelada = false`, que é exatamente o que o índice `ix_cobranca_vencimento_ativa` já cobre. **Porém, isso contraria o texto de R2 ("não deve ser criada cobrança").**
- **Opção B — novos campos em `agendamento`.** Por exemplo, `decisao_cobranca` (`cobrar` ou `nao_cobrar`, NULL enquanto não se aplica), `decisao_cobranca_por` (FK para `usuario`, **passando a 20 FKs**) e `decisao_cobranca_em`, com CHECK de coerência com o status. Segue R2 ao pé da letra, mas muda o SQL, o DER e as contagens da validação.
- **Sobre `cobra_falta` e `cobra_cancelamento_tardio`:**
  - **(i)** manter os campos como **valor pré-marcado** da decisão na tela, sem nenhum efeito automático e sem alterar o SQL;
  - **(ii)** remover os dois campos, o que altera o SQL;
  - **(iii)** manter os campos sem uso.

**Para C4 (estorno de pagamento), se R4-B for aprovada:**
- Adicionar a `pagamento` o mesmo padrão de `cobranca`: `estornado boolean NOT NULL DEFAULT false`, `motivo_estorno text NULL` e `CHECK (estornado = (motivo_estorno IS NOT NULL))`.
- A lista de motivos precisa ser definida por você; não vou inventar valores.

**Pendências antigas do RESUMO, ainda em aberto:**
- remover o DEFAULT `'pendente'` de `interacao_ia.resultado`;
- criar `ix_interacao_ia_usuario_data`.

---

### 7.5 Perguntas objetivas (responda pelo número)

| # | Regra | Pergunta | Recomendação |
|---|---|---|---|
| **P1** | R1 | A cobrança do atendimento realizado é criada automaticamente quando o agendamento muda para `realizado`? | Sim |
| **P2** | R2 / C1 | Como registrar a decisão de **não cobrar**: opção A (cobrança cancelada com motivo, sem mudar o SQL) ou opção B (novos campos em `agendamento`)? | A, se você aceitar flexibilizar o texto de R2; caso contrário, B |
| **P3** | R2 / C2 | O que fazer com `cobra_falta` e `cobra_cancelamento_tardio`: (i) valor pré-marcado, (ii) remover ou (iii) manter sem uso? | (i) |
| **P4** | R2 / R8 | A secretária pode registrar falta ou cancelamento **pelo paciente**? Se puder, quem toma a decisão de cobrança, já que R2 pede a decisão no registro? | Não. Só o psicólogo do atendimento registra, e a secretária registra apenas cancelamento pelo profissional. |
| **P5** | R3 | Pagamento acima do saldo: rejeitar, ou aceitar como crédito (exige mudar o SQL)? | Rejeitar |
| **P6** | R4 | Pagamento: opção A (editar e excluir fisicamente, sem mudar o SQL) ou opção B (estorno lógico, muda o SQL)? | B |
| **P7** | R5 | `realizado`, `falta` e `cancelado` são finais, sem correção de status? | Sim |
| **P8** | R5 / C5 | O cancelamento de cobrança é definitivo, e o valor é corrigido editando a cobrança ativa (nunca abaixo do total pago)? | Sim |
| **P9** | R6 | Parâmetros da recorrência: só semanal, ou também quinzenal? A série termina por **quantidade** ou por **data final**? Haverá limite máximo de ocorrências? | Semanal e quinzenal, término por quantidade, limite a definir |
| **P10** | R7 | Confirma ISO (1 = segunda)? A validação de horário vale também para agendamento avulso, ou só para a recorrência? | ISO; vale para os dois |
| **P11** | R8 | O psicólogo acessa só os prontuários em que é responsável? Se o paciente for atendido por outro psicólogo, o que acontece: bloqueia, ou existe transferência de responsável (`psicologo_responsavel_id`)? | Só o responsável; bloquear por enquanto |
| **P12** | R8 | O perfil `administrador` (sem CRP) acessa o quê além de usuários e auditoria: agenda, pacientes, financeiro? | Somente usuários e auditoria |
| **P13** | R9 | A secretária pode usar a IA? `faltas_cobraveis` passa a significar "faltas e cancelamentos com cobrança ativa e saldo em aberto"? `resumo_sessoes` passa a ser uma **contagem** de atendimentos realizados, lida de `agendamento` (sem tocar em `sessao`), e muda de nome, por exemplo para `resumo_atendimentos`? | Só psicólogo; sim; sim |
| **P14** | R10 | Aprova o bloqueio com reabertura manual, e a recusa de encerramento quando há rascunho aberto? | Sim |

---

### 7.6 Melhorias técnicas (sugestões, **não serão implementadas** sem aprovação)
- **S1.** Validar que os blocos de `horario_atendimento` do mesmo psicólogo não se sobrepõem. O banco só impede repetir o mesmo `hora_inicio`.
- **S2.** Impedir agendamento para paciente inativo. A parte sobre agendamento fora do horário de atendimento foi para R7/P10.
- **S3.** Impedir a desativação do último usuário com `acesso_administrativo`.
- **S4.** Exigir responsável legal para paciente menor de 18 anos (calculado a partir de `data_nascimento`).
- **S5.** Limitar as tentativas de login, usando o `login_falho` que já é registrado.
- **S6.** Só permitir marcar `realizado` ou `falta` depois do horário de início do agendamento.
- **S7.** Um banco de testes que rode o `001_criacao_banco.sql` real, para testar as regras contra os triggers e CHECKs de verdade. Isso depende da escolha de T7 e será proposto na etapa de estrutura.
