# Backend — Sistema de Gestão para Clínicas de Psicologia

API em Python com FastAPI e PostgreSQL, desenvolvida por etapas.
As decisões de arquitetura e as regras de negócio estão em `docs/PLANO_BACKEND.md`.

**Etapa atual: 1 (estrutura base).** Ainda não há banco nem regras de negócio.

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

Para mudar um valor, defina a variável antes de subir o servidor:

```powershell
$env:CORS_ORIGENS = "http://localhost:3000"
```

```bash
export CORS_ORIGENS="http://localhost:3000"
```

A leitura automática de um arquivo `.env` será decidida na Etapa 2.

## Estrutura

```
backend/
├── app/
│   ├── main.py        # cria o app, CORS, tratador de erros e a rota de saúde
│   ├── config.py      # variáveis de ambiente, já validadas
│   ├── erros.py       # erros de negócio e o código HTTP de cada um
│   └── modulos/       # um pacote por módulo, a partir da Etapa 3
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
