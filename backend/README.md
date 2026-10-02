# Backend — Sistema de Gestão para Clínicas de Psicologia

API em Python com FastAPI e PostgreSQL, desenvolvida por etapas.
As decisões de arquitetura e as regras de negócio estão em `docs/PLANO_BACKEND.md`.

**Etapa atual: 8 (cobranças e pagamentos), versão 0.13.0.** Já existem conexão, transação,
tradução dos erros do PostgreSQL, gravação da auditoria, login com JWT, gestão de usuários
com as permissões por perfil, a configuração de atendimento e a grade semanal de cada
psicólogo, o cadastro de pacientes com seus responsáveis legais, a agenda, com séries
semanais e quinzenais e as transições de status, o envio da agenda de cada psicólogo para
o Google Calendar dele, e o registro clínico: prontuário, sessões, adendos, encerramento e
reabertura, com todo o conteúdo clínico cifrado e acessível só ao psicólogo responsável,
a consulta do log de auditoria, com filtros e paginação, para quem tem acesso
administrativo, e o financeiro: a cobrança nasce quando o atendimento é marcado como
realizado, ou quando o psicólogo decide cobrar uma falta ou um cancelamento, e recebe
pagamentos parciais, com a situação calculada. A versão conta entregas, não o número da
etapa: a Etapa 7 veio depois da 10, a 9 depois da 7, e a 8 depois da 9.

## Requisitos

- Python 3.13
- PostgreSQL 13 ou superior

## Instalação

No Windows (PowerShell), dentro da pasta `backend`:

```powershell
py -3.13 -m venv .venv
.\.venv\Scripts\Activate.ps1
pip install -r requirements.txt -r requirements-dev.txt
```

No Linux ou macOS:

```bash
python3.13 -m venv .venv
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

## Primeiro usuário

O sistema começa sem nenhum usuário. O primeiro é criado por um comando de terminal,
dentro da pasta `backend`:

```bash
python -m app.criar_admin
```

O comando pergunta nome, e-mail, perfil, CRP (só para psicólogo) e a senha, sem mostrar a
digitação. O usuário é criado com acesso administrativo. Se já existir alguém com esse
acesso, o comando recusa rodar: os próximos usuários são criados pela API.

A senha precisa ter pelo menos 10 caracteres, com letra maiúscula, letra minúscula, número
e caractere especial.

## Autenticação

Entre com `POST /api/auth/login`, informando `email` e `senha`. A resposta traz o token,
que vale por `JWT_EXPIRACAO_MINUTOS` (60 por padrão). As demais rotas esperam o cabeçalho:

```
Authorization: Bearer <token>
```

Na documentação em `/docs`, use o botão **Authorize** e cole o token. Não existe
renovação: quando o token vence, é preciso entrar de novo.

## Testar

```bash
pytest -v
```

## Configuração

Em desenvolvimento, só a `DATABASE_URL` precisa ser preenchida: as demais variáveis têm
valor padrão. O arquivo `.env.example` lista todas.

| Variável | Padrão | Para que serve |
|---|---|---|
| `AMBIENTE` | `desenvolvimento` | Aceita `desenvolvimento` ou `producao` |
| `FUSO_HORARIO` | `America/Sao_Paulo` | Fuso usado nos cálculos de agenda |
| `CORS_ORIGENS` | `http://localhost:5173` | Endereços do frontend liberados, separados por vírgula |
| `DATABASE_URL` | vazio | Conexão com o PostgreSQL. Obrigatória quando `AMBIENTE=producao` |
| `DB_SCHEMA` | vazio | Schema usado pela aplicação. Vazio significa o padrão (`public`) |
| `JWT_SEGREDO` | vazio | Chave que assina os tokens. Obrigatória quando `AMBIENTE=producao`. Em desenvolvimento, se ficar vazia, a API gera uma chave a cada início, e os tokens anteriores deixam de valer |
| `JWT_EXPIRACAO_MINUTOS` | `60` | Validade do token, em minutos. Precisa ser maior que zero |
| `VALIDAR_DIGITO_CPF` | `false` | `true` confere o dígito verificador do CPF |
| `CHAVES_CRIPTOGRAFIA` | vazio | Chaves Fernet, separadas por vírgula; a primeira cifra. **Nunca gerada automaticamente**: perdê-la torna ilegível o que foi cifrado com ela. Sem ela, o prontuário, as sessões e o Google não funcionam. Obrigatória quando `AMBIENTE=producao` |
| `GOOGLE_CLIENT_ID` | vazio | Cliente OAuth do Google Cloud. Sem ele, a integração fica desligada e o resto funciona |
| `GOOGLE_CLIENT_SECRET` | vazio | Segredo do mesmo cliente. Nunca vai para o repositório |
| `GOOGLE_REDIRECT_URI` | `http://localhost:8000/api/integracoes/google/callback` | Idêntico ao cadastrado no Google Cloud |

Copie o `.env.example` para `.env` e preencha a senha do banco. O `.env` fica fora do
repositório, e o `.env.example` guarda só o modelo.

As variáveis definidas no sistema têm prioridade sobre o `.env`. Para mudar um valor só
nesta execução, defina a variável antes de subir o servidor:

```powershell
$env:CORS_ORIGENS = "http://localhost:3000"
```

```bash
export CORS_ORIGENS="http://localhost:3000"
```

## Banco de dados nos testes

Os testes que usam banco criam um **schema temporário** no banco apontado por `DATABASE_URL`,
rodam o `sql/001_criacao_banco.sql` dentro dele, testam contra as restrições e os triggers
reais e apagam o schema no fim. Nada fica gravado.

Sem `DATABASE_URL` configurada, esses testes são ignorados e os demais rodam normalmente.

**Opcional, para quem roda os testes com frequência:** apontar a `DATABASE_URL` para um
PostgreSQL instalado na própria máquina. Com o banco remoto, cada ida ao banco leva cerca
de 200 ms, e a suíte demora minutos. Com o banco local, esse tempo praticamente some. Basta
criar um banco vazio (`CREATE DATABASE clinica_psicologia;`) e usar a linha de banco local
comentada no `.env.example`. Os testes criam e apagam o próprio schema, então não é
preciso rodar o script do banco antes. Não é exigência: o banco do alwaysdata continua
sendo a referência.

## Teste manual do Google Calendar

A suíte de testes nunca chama o Google: ela usa um Google simulado. O teste de verdade é
este, feito à mão, com uma conta Google cadastrada como usuária de teste.

**1. No Google Cloud Console** (uma vez só):

1. Crie um projeto, ou use o do grupo.
2. Em "APIs e serviços", ative a **Google Calendar API**.
3. Em "Tela de consentimento OAuth", escolha o tipo **Externo**, deixe em modo de teste e,
   em "Usuários de teste", acrescente a conta Google que vai conectar.
4. Em "Acesso a dados", acrescente o escopo
   `https://www.googleapis.com/auth/calendar.app.created`. É o único que o sistema pede:
   ele só dá acesso às agendas criadas pelo próprio sistema.
5. Em "Credenciais", crie um **ID do cliente OAuth** do tipo **Aplicativo da Web**, com o
   URI de redirecionamento autorizado
   `http://localhost:8000/api/integracoes/google/callback`, exatamente assim.

**2. No `backend/.env`**, acrescente:

```
GOOGLE_CLIENT_ID=<ID do cliente>
GOOGLE_CLIENT_SECRET=<chave secreta do cliente>
CHAVES_CRIPTOGRAFIA=<gerada com o comando abaixo>
JWT_SEGREDO=<um texto longo e fixo>
```

```powershell
python -c "from cryptography.fernet import Fernet; print(Fernet.generate_key().decode())"
```

O `JWT_SEGREDO` precisa ser fixo neste teste: se ficar em branco, a API gera outro a cada
reinício, e o link de autorização deixa de valer.

**3. Suba a API** na porta 8000, a mesma do URI de redirecionamento:

```powershell
uvicorn app.main:app --reload
```

**4. Conecte**, pelo `http://localhost:8000/docs`:

1. Entre com um psicólogo que tenha grade de horários (`POST /api/auth/login`) e use o
   token no botão **Authorize**.
2. Chame `GET /api/integracoes/google/autorizar` e copie a `url` da resposta.
3. Abra a URL no navegador, escolha a conta de teste, passe pelo aviso de app não
   verificado ("Continuar") e autorize. O link vale 10 minutos.
4. O navegador volta para `/api/integracoes/google/callback` e mostra
   `{"conectada": true, "enviados": N, "falhas": 0}`, com N igual ao número de
   agendamentos futuros em aberto desse psicólogo.
5. No Google Calendar, a agenda **"Clínica - Atendimentos"** aparece na lista da esquerda.

**5. Confira cada mudança** no Google Calendar, recarregando a página a cada passo:

| Ação no `/docs` | O que deve aparecer no Google |
|---|---|
| `POST /api/agendamentos` dentro da grade | evento "Atendimento (presencial)" no horário; a resposta traz `"google": {"situacao": "sincronizado"}` |
| Abrir o evento no Google | só título e horário: sem nome do paciente, sem descrição, sem convidados |
| `PATCH /api/agendamentos/{id}` com outro `inicio` | o evento muda de horário |
| `PATCH` com `"modalidade": "online"` | o título vira "Atendimento (online)" |
| `POST /api/agendamentos/recorrentes` | um evento por data da série |
| `POST /api/agendamentos/{id}/cancelar` | o evento some |
| `POST /api/agendamentos/{id}/confirmar` | nada muda |
| `GET /api/integracoes/google` | `conectada: true` e `pendentes: 0` |
| `POST /api/integracoes/google/desconectar` | nada some do Google; o sistema para de enviar, e os próximos agendamentos vêm com `"situacao": "sem_integracao"` |

**Opcional, falha de verdade:** com a integração conectada, remova o acesso do app em
`https://myaccount.google.com/permissions` e crie um agendamento. Ele é gravado, a
resposta traz `"situacao": "falhou"` pedindo para conectar de novo, e o
`GET /api/integracoes/google` passa a mostrar `conectada: false`.

## Estrutura

```
backend/
├── app/
│   ├── main.py        # cria o app, CORS, tratadores de erro, rotas e a rota de saúde
│   ├── config.py      # variáveis de ambiente, já validadas
│   ├── erros.py       # erros de negócio e o código HTTP de cada um
│   ├── erros_banco.py # traduz o erro do PostgreSQL em erro de negócio
│   ├── db.py          # conexão e transação
│   ├── criar_admin.py # comando que cria o primeiro usuário
│   ├── tempo.py       # hoje() e no_fuso_da_clinica(), compartilhadas pelos módulos
│   ├── base/          # RepositorioBase e ServicoBase, herdados por todos
│   ├── seguranca/     # senha (Argon2id), token (JWT), usuário logado e criptografia (Fernet)
│   └── modulos/       # um repositório por tabela e um serviço por módulo
│       ├── agenda/    # agendamentos, séries recorrentes e transições de status
│       ├── auditoria/ # gravação do log de auditoria e consulta (GET /api/auditoria)
│       ├── auth/      # login
│       ├── clinico/   # prontuário, sessão, adendo, encerramento e reabertura (conteúdo cifrado)
│       ├── configuracao/ # configuração de atendimento e grade de horários
│       ├── financeiro/   # cobranças, pagamentos e sugestão de cobrança
│       ├── integracoes/  # Google Calendar: OAuth, agenda dedicada e envio dos eventos
│       ├── pacientes/ # pacientes e responsáveis legais
│       └── usuarios/  # gestão de usuários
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
- Todo erro sai no formato `{"detalhe": "..."}`. O erro de validação (422) traz também a
  lista `erros`, com o campo e a mensagem de cada problema.
