# Sistema de Gestão para Clínicas de Psicologia (TGI)

Trabalho de graduação (TGI-2), Universidade Cruzeiro do Sul.
Backend em Python com FastAPI e PostgreSQL, frontend em React (ainda não iniciado).

Responda sempre em português do Brasil.

## Regra número um

**Não invente requisito.** Se algo não estiver definido aqui ou em `docs/`, pare,
explique a lacuna, proponha uma alternativa e pergunte. Vale especialmente para:
tabela, coluna, regra de negócio, biblioteca nova e mudança de arquitetura.

## O banco é a fonte da verdade

- O modelo está em `backend/sql/001_criacao_banco.sql`: 15 tabelas, 19 chaves
  estrangeiras, 3 funções de trigger, 5 triggers e 12 índices adicionais.
- **Nunca altere esse arquivo sem aprovação explícita do Erick.** Se uma regra não
  couber no modelo atual, pare e apresente o problema.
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

## Decisões técnicas fechadas

| Item | Decisão |
|---|---|
| Linguagem | Python 3.13 |
| Banco | PostgreSQL, acesso com `psycopg` 3, SQL explícito |
| Estilo | **Síncrono** (`def`), sem `async` |
| Login | JWT no cabeçalho `Authorization: Bearer`, validade de 60 min, sem refresh token |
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
   depois a chamada.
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
  `acesso_administrativo` edita os de qualquer psicólogo. A secretária só lê.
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

## Etapas

1. Estrutura base — **concluída**
2. Banco e conexão — em andamento
3. Autenticação e usuários
4. Configuração e horários
5. Pacientes e responsáveis
6. Agendamentos e recorrência
7. Prontuário, sessão, adendo e encerramento
8. Cobranças e pagamentos
9. Consulta do log de auditoria
10. Google Calendar
11. IA administrativa
12. Testes ponta a ponta
13. Deploy

Faça **uma etapa por vez**. Antes de escrever código, mostre a lista de arquivos que
vai criar ou alterar e espere a confirmação.

## Como rodar

```powershell
cd backend
pytest -v                          # testes
uvicorn app.main:app --reload      # API em http://127.0.0.1:8000/docs
```

Os testes de banco usam a `DATABASE_URL` do arquivo `backend/.env`, criam um schema
temporário, rodam o `001_criacao_banco.sql` dentro dele e apagam no fim.
**O `.env` nunca vai para o repositório, e a senha nunca aparece em código, log ou
mensagem.**

## Documentação de apoio

| Arquivo | Conteúdo |
|---|---|
| `docs/PLANO_BACKEND.md` | Decisões aprovadas, divergências, bibliotecas e plano das etapas |
| `docs/ANALISE_BACKEND.md` | Análise do modelo: tabelas, relacionamentos e regras por área |
| `backend/sql/001_criacao_banco.sql` | O modelo do banco |
| `backend/sql/testes_banco.sql` | 59 testes das regras do banco, usados no artigo |

## Estilo de escrita

Nos comentários, nas mensagens de erro e nos textos em geral: português claro, sem
travessão longo, sem emoji. Mensagem de erro é escrita para o usuário da clínica
entender, não para o programador.
