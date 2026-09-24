# Etapa 2 — Banco e conexão

Objetivo: dar ao backend acesso ao PostgreSQL, com transação, tradução dos erros do
banco e gravação da auditoria. Nenhuma regra de negócio de módulo entra aqui.

Leia antes o `CLAUDE.md` da raiz. Tudo abaixo segue aquelas regras.

## Arquivos a criar ou alterar

| Arquivo | O que faz |
|---|---|
| `backend/app/db.py` | Conexão, transação e checagem de disponibilidade |
| `backend/app/erros_banco.py` | Traduz erro do PostgreSQL em erro de negócio |
| `backend/app/base/repositorio.py` | `RepositorioBase` |
| `backend/app/base/servico.py` | `ServicoBase` e `UsuarioLogado` |
| `backend/app/modulos/auditoria/repositorio.py` | `RepositorioAuditoria` |
| `backend/app/config.py` | Acrescentar `DATABASE_URL`, `DB_SCHEMA` e leitura do `.env` |
| `backend/app/erros.py` | Acrescentar `BancoIndisponivel` (503) |
| `backend/app/main.py` | `/api/saude` passa a informar o estado do banco |
| `backend/.env.example` | Modelo das variáveis, sem senha real |
| `backend/requirements.txt` | Acrescentar `psycopg[binary]` |
| `backend/tests/conftest.py` | Schema temporário para os testes |
| `backend/tests/test_banco.py` | Testes da etapa |

## Configuração

Duas variáveis novas:

- `DATABASE_URL`, no formato `postgresql://usuario:senha@servidor:porta/banco`.
  Vazia é permitido em desenvolvimento, e obrigatória quando `AMBIENTE=producao`.
  Recuse valor que não comece com `postgresql://` ou `postgres://`.
- `DB_SCHEMA`, opcional. Vazio significa o schema padrão. Aceite apenas letras,
  números e underline.

O `config.py` deve ler um arquivo `backend/.env` no formato `CHAVE=valor`, ignorando
linhas em branco e comentários, **sem sobrescrever** variáveis já definidas no sistema.
Isso é feito com a biblioteca padrão, sem dependência nova.

## `db.py`

- `criar_conexao(url=None, schema=None)`: devolve conexão do psycopg com
  `row_factory=dict_row`. Quando houver schema, passe `options="-c search_path=<schema>"`.
- `transacao(url=None, schema=None)`: gerenciador de contexto que confirma no fim,
  desfaz em caso de erro, traduz o erro do banco e sempre fecha a conexão.
- `banco_disponivel()`: executa `SELECT 1` e devolve verdadeiro ou falso, sem levantar
  erro.
- `obter_conexao()`: dependência do FastAPI, uma transação por requisição.

Sem pool de conexões nesta etapa.

## `erros_banco.py`

Função `traduzir_erro(erro)`, que devolve o erro de negócio correspondente:

| Situação | Resultado |
|---|---|
| Restrição conhecida pelo nome | Mensagem específica daquela restrição |
| `23505` unique | `Conflito` (409) |
| `23P01` exclusion | `Conflito` com "horário já está ocupado" |
| `23503` chave estrangeira | `Conflito` |
| `23514` check | `RegraViolada` (422) |
| `23502` not null | `RegraViolada` |
| `23001` restrict, vindo dos triggers | `Conflito`, repassando a mensagem do trigger |
| Erro de conexão | `BancoIndisponivel` (503) |

Use o nome da restrição (`erro.diag.constraint_name`) para escolher a mensagem. Os
nomes estão no `001_criacao_banco.sql`. Mensagens em português, escritas para o
usuário da clínica. Exemplos: `uq_usuario_email` vira "Este e-mail já está
cadastrado."; `ex_agendamento_sobreposicao` vira "Este horário já está ocupado na
agenda do psicólogo.".

Para os triggers de imutabilidade, repasse a mensagem do próprio banco, que já está
escrita para o usuário.

## `RepositorioBase`

Recebe a conexão no construtor e oferece, para as classes filhas:
`_buscar_um`, `_buscar_varios`, `_executar` (devolve linhas afetadas) e
`_executar_retornando` (para comandos com `RETURNING`).

Qualquer erro do psycopg que saia desses métodos deve vir já traduzido em erro de
negócio, para que as camadas de cima não conheçam o driver.

## `ServicoBase` e `UsuarioLogado`

`UsuarioLogado` é uma classe de dados com `id`, `perfil`, `acesso_administrativo` e
`crp`, mais a propriedade `e_psicologo`.

`ServicoBase` recebe conexão, usuário logado (opcional nesta etapa), IP e origem, e
oferece:

- `exigir_autenticacao()`, que levanta `NaoAutenticado`;
- `exigir_perfil(*perfis)` e `exigir_acesso_administrativo()`, que levantam `AcessoNegado`;
- `registrar_auditoria(acao, entidade, entidade_id=None, ...)`, que grava pelo
  `RepositorioAuditoria`, na mesma transação, usando o usuário logado e o IP.

## `RepositorioAuditoria`

Só o método `registrar`, porque a tabela aceita apenas inclusão. Campos: `usuario_id`,
`acao`, `entidade`, `entidade_id`, `origem` e `ip`. Devolve a linha criada.

## `/api/saude`

- Sem `DATABASE_URL`: responde 200 com `banco: "nao_configurado"`.
- Com banco respondendo: 200 com `banco: "ok"`.
- Com banco fora: **503**, com `status: "degradado"` e `banco: "indisponivel"`.

## Testes

O `conftest.py` deve:

1. pular os testes de banco quando não houver `DATABASE_URL`;
2. criar um schema com nome único por execução, algo como `teste_<8 caracteres>`;
3. rodar o `sql/001_criacao_banco.sql` dentro desse schema;
4. oferecer uma conexão pronta para cada teste, esvaziando as 15 tabelas no fim de
   cada um;
5. apagar o schema ao terminar a execução.

Testes esperados, no mínimo:

- a conexão responde, e o schema tem as 15 tabelas;
- a transação confirma no fim, e desfaz quando dá erro;
- e-mail repetido vira `Conflito`, e e-mail com maiúscula vira `RegraViolada`;
- horário sobreposto vira `Conflito`, e agendamento encostado é aceito;
- chave estrangeira inexistente vira `Conflito`;
- sessão finalizada não pode ser alterada, com mensagem citando adendo;
- sessão só nasce de agendamento realizado;
- os métodos do `RepositorioBase` funcionam;
- um teste que passa `' OR '1'='1` como valor e confirma que nada acontece, provando
  o uso de parâmetros;
- a auditoria grava, aceita `login_falho` sem usuário, recusa ação sem usuário e não
  pode ser alterada;
- o `ServicoBase` grava auditoria com o usuário logado, e as checagens de permissão
  levantam os erros certos;
- a auditoria some junto quando a transação é desfeita;
- `/api/saude` responde 200 com o banco no ar e 503 com o banco fora.

Ao terminar, rode `pytest -v` e informe o resultado. Os 16 testes da Etapa 1 precisam
continuar passando.
