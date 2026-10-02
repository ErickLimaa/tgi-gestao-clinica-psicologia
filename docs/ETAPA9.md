# Etapa 9: Consulta do log de auditoria

Objetivo: permitir que quem administra o sistema consulte o log de auditoria,
com filtros e paginação. A gravação do log já existe desde a Etapa 2; esta
etapa cuida só da leitura.

Leia antes o `CLAUDE.md`. A R8 e a R11 do `docs/ANALISE_BACKEND.md` valem aqui:
a leitura do log é de quem tem `acesso_administrativo`, e nenhuma exportação é
criada agora.

## Bibliotecas

**Nenhuma biblioteca nova.**

## O que o banco já garante

| Objeto | Garantia |
|---|---|
| `trg_log_auditoria_somente_insercao` | o log não é alterado nem excluído |
| `ck_log_auditoria_acao` | `login`, `login_falho`, `visualizar`, `criar`, `editar`, `excluir`, `exportar` |
| `ck_log_auditoria_entidade` | as 15 entidades, inclusive `log_auditoria` |
| `ck_log_auditoria_origem` | `interface` ou `assistente_ia` |
| `ck_log_auditoria_usuario` | só `login_falho` pode ficar sem usuário |
| `ix_log_auditoria_entidade` | índice para filtrar por entidade e registro |
| `ix_log_auditoria_usuario_data` | índice para filtrar por usuário e período |

O log nunca guarda conteúdo de registro. Esta etapa não muda isso.

## Arquivos

Crie o módulo `app/modulos/auditoria/`, com `__init__.py`, `servico.py`,
`schemas.py` e `router.py`, e o arquivo `tests/test_auditoria.py`.

Sobre o repositório: a gravação do log já existe desde a Etapa 2. Antes de criar
qualquer coisa, veja onde ela está. Se já houver um repositório da tabela
`log_auditoria`, acrescente a consulta nele. Se a gravação for uma função
avulsa, crie `RepositorioLogAuditoria` no módulo novo, só com a consulta, e
**não duplique a gravação**. Me diga no plano qual dos dois casos encontrou.

Altere `app/main.py` (router e versão `0.12.0`), `CLAUDE.md`,
`docs/PLANO_BACKEND.md` e `backend/README.md`.

## Decisões aprovadas pelo Erick nesta etapa

**D-E9-1. A consulta do log também fica registrada.** Cada chamada da rota de
consulta grava uma linha com ação `visualizar` e entidade `log_auditoria`, na
mesma transação da leitura. O `entidade_id` fica `NULL`, porque o id do log é
`bigint` e a coluna é `uuid`. Grave **depois** de ler, para que a consulta não
apareça no próprio resultado; ela aparece na consulta seguinte.

**D-E9-2. Quem consulta vê todas as linhas, inclusive as de prontuário e
sessão.** As linhas dizem só quem, qual ação, qual registro e quando, nunca o
conteúdo. Esconder as linhas clínicas tiraria justamente a parte mais
importante da auditoria: saber quem acessou dados clínicos. Isso não contraria
a D-E6-7, porque quem consulta o log não vê conteúdo clínico nenhum.

**D-E9-3. Cada linha mostra o nome e o e-mail de quem fez a ação.** Use
`LEFT JOIN` com `usuario`, já que `login_falho` não tem usuário (regra do JOIN
na leitura, registrada na Etapa 7). O registro afetado continua só como
`entidade` e `entidade_id`. **Não** busque nome de paciente nem de qualquer outro
registro, para o log não virar uma lista de quem é paciente da clínica.

## Regras de negócio

**Permissão:** só quem tem `acesso_administrativo`. Isso inclui o perfil
`administrador` e o psicólogo autônomo com a flag. Secretária e psicólogo sem a
flag recebem 403; sem login, 401.

**Filtros**, todos opcionais e combináveis:
- `usuario_id`;
- `acao`, `entidade` e `origem`, aceitando só os valores dos `CHECK` (fora da
  lista, 422);
- `entidade_id`;
- período por `de` e `ate`, no mesmo formato semiaberto da D-E6-8; `ate` antes
  de `de` dá 422.

**Ordem e paginação:**
- Ordem do mais recente para o mais antigo, por `id` decrescente. O `id` cresce
  a cada inclusão, então a ordem é estável.
- Paginação por cursor: o parâmetro `antes_de` recebe um `id`, e a consulta traz
  as linhas com `id` menor que ele. A resposta devolve os itens e o campo
  `proximo`, com o `id` a usar na página seguinte, ou `null` quando acabou.
- `limite` de 1 a 200, com padrão 50.
- Não use `OFFSET`. Como o log cresce enquanto alguém navega, o `OFFSET`
  repetiria ou pularia linhas entre uma página e outra; o cursor não.
- Não calcule total de linhas: um `count(*)` no log inteiro fica caro com o
  tempo e não é necessário.

**Cada item da resposta:** `id`, `ocorrido_em`, `usuario` (com `id`, `nome` e
`email`, ou `null` em `login_falho`), `acao`, `entidade`, `entidade_id`,
`origem` e `ip`.

**Sem escrita:** não existe rota para criar, alterar nem excluir linha do log.

## Rota

| Método e caminho | Quem pode | O que faz |
|---|---|---|
| `GET /api/auditoria` | acesso administrativo | Lista o log com filtros e paginação; grava `visualizar` / `log_auditoria` |

## Testes

No mínimo, além de manter os 427 existentes passando:

**Permissão:** administrador e psicólogo com acesso administrativo consultam;
secretária e psicólogo sem a flag recebem 403; sem login, 401.

**Filtros:** cada filtro sozinho traz só as linhas certas; filtros combinados
funcionam; valor fora da lista em `acao`, `entidade` ou `origem` dá 422; `ate`
antes de `de` dá 422; o período é semiaberto.

**Ordem e paginação:** as linhas vêm do mais recente para o mais antigo;
percorrer todas as páginas traz cada linha exatamente uma vez; **linhas novas
gravadas entre uma página e outra não causam repetição nem lacuna** nas páginas
seguintes; a última página devolve `proximo` igual a `null`; `limite` fora de 1
a 200 dá 422.

**Conteúdo:** `login_falho` aparece com `usuario` igual a `null` e com o `ip`;
as linhas de prontuário e sessão aparecem para quem consulta; nenhuma resposta
traz nome de paciente.

**D-E9-1:** a consulta grava uma linha `visualizar` / `log_auditoria` com o
usuário certo e `entidade_id` nulo; essa linha não aparece na própria resposta e
aparece na consulta seguinte.

**Sem escrita:** `POST`, `PUT`, `PATCH` e `DELETE` em `/api/auditoria` não
existem (405).

Ao terminar, rode a suíte completa no banco local e informe o resultado.

## Pontos que precisam de decisão do Erick

Se algum destes aparecer, pergunte antes de decidir:

1. Exportar o log. A R11 diz que nenhuma exportação é criada agora.
2. Prazo de guarda do log, ou seja, apagar linhas antigas. O banco não permite
   exclusão, e não há regra sobre isso.
3. Permitir que cada usuário veja as próprias ações no log.
