# Backend — Sistema de Gestão para Clínicas de Psicologia

API em Python com FastAPI e PostgreSQL, desenvolvida por etapas.
As decisões de arquitetura e as regras de negócio estão em `docs/PLANO_BACKEND.md`.

**Etapa atual: 2 (banco e conexão).** Já existem conexão, transação, tradução dos erros do
PostgreSQL e gravação da auditoria. As regras de negócio começam na Etapa 3.

## Requisitos

- Python 3.12
- PostgreSQL 13 ou superior (usado a partir da Etapa 2)

## Instalação

No Windows (PowerShell), dentro da pasta `backend`:

```powershell
py -3.12 -m venv .venv
.\.venv\Scripts\Activate.ps1
pip install -r requirements.txt -r requirements-dev.txt
```

No Linux ou macOS:

```bash
python3.12 -m venv .venv
source .venv/bin/activate
pip install -r requirements.txt -r requirements-dev.txt
```

Depois da primeira instalação, registre as versões que funcionaram:

```bash
pip freeze > requirements.lock.txt
```

## Rodar

```bash
uvicorn app.main:app --reload
```

- API: http://127.0.0.1:8000/api/saude
- Documentação automática: http://127.0.0.1:8000/docs

## Testar

```bash
pytest -v
```

## Configuração

Todas as variáveis têm valor padrão, então a Etapa 1 roda sem configurar nada.
O arquivo `.env.example` lista o que existe hoje.

| Variável | Padrão | Para que serve |
|---|---|---|
| `AMBIENTE` | `desenvolvimento` | Aceita `desenvolvimento` ou `producao` |
| `FUSO_HORARIO` | `America/Sao_Paulo` | Fuso usado nos cálculos de agenda |
| `CORS_ORIGENS` | `http://localhost:5173` | Endereços do frontend liberados, separados por vírgula |
| `DATABASE_URL` | vazio | Conexão com o PostgreSQL. Obrigatória quando `AMBIENTE=producao` |
| `DB_SCHEMA` | vazio | Schema usado pela aplicação. Vazio significa o padrão (`public`) |

Copie o `.env.example` para `.env` e preencha a senha do banco. O `.env` fica fora do
repositório, e o `.env.example` guarda só o modelo.

Para mudar um valor, defina a variável antes de subir o servidor:

```powershell
$env:CORS_ORIGENS = "http://localhost:3000"
```

```bash
export CORS_ORIGENS="http://localhost:3000"
```

A leitura automática de um arquivo `.env` será decidida na Etapa 2.

## Banco de dados nos testes

Os testes que usam banco criam um **schema temporário** no banco apontado por `DATABASE_URL`,
rodam o `sql/001_criacao_banco.sql` dentro dele, testam contra as restrições e os triggers
reais e apagam o schema no fim. Nada fica gravado.

Sem `DATABASE_URL` configurada, esses testes são ignorados e os demais rodam normalmente.

## Estrutura

```
backend/
├── app/
│   ├── main.py        # cria o app, CORS, tratador de erros e a rota de saúde
│   ├── config.py      # variáveis de ambiente, já validadas
│   ├── erros.py       # erros de negócio e o código HTTP de cada um
│   ├── erros_banco.py # traduz o erro do PostgreSQL em erro de negócio
│   ├── db.py          # conexão e transação
│   ├── base/          # RepositorioBase e ServicoBase, herdados por todos
│   └── modulos/       # um repositório por tabela e um serviço por módulo
├── sql/
│   └── 001_criacao_banco.sql   # cópia do script oficial do banco
├── tests/
├── requirements.txt
├── requirements-dev.txt
└── .env.example
```

## Banco de dados

O script `sql/001_criacao_banco.sql` é uma cópia do script oficial do projeto.
Para criar o banco localmente:

```bash
psql -U postgres -c "CREATE DATABASE clinica_psicologia;"
psql -U postgres -d clinica_psicologia -v ON_ERROR_STOP=1 -f sql/001_criacao_banco.sql
```

No fim deve aparecer:

```
NOTICE:  Validação concluída: 15 tabelas, 19 FKs, 1 EXCLUDE, 3 funções, 5 triggers e 12 índices adicionais.
```

## Convenções

- Rotas síncronas (`def`), sem `async`.
- SQL escrito à mão com `psycopg` 3, sem ORM.
- `atualizado_em` é responsabilidade do backend, sem trigger no banco.
- Toda ação relevante gera registro em `log_auditoria`, na mesma transação.
- Nenhuma chamada externa acontece com uma transação aberta.
