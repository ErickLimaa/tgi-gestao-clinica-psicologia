# Backend — Sistema de Gestão para Clínicas de Psicologia

API em Python com FastAPI e PostgreSQL, desenvolvida por etapas.
As decisões de arquitetura e as regras de negócio estão em `docs/PLANO_BACKEND.md`.

**Etapa atual: 11 (assistente de IA para gestão), versão 0.14.0.** Já existem conexão, transação,
tradução dos erros do PostgreSQL, gravação da auditoria, login com JWT, gestão de usuários
com as permissões por perfil, a configuração de atendimento e a grade semanal de cada
psicólogo, o cadastro de pacientes com seus responsáveis legais, a agenda, com séries
semanais e quinzenais e as transições de status, o envio da agenda de cada psicólogo para
o Google Calendar dele, e o registro clínico: prontuário, sessões, adendos, encerramento e
reabertura, com todo o conteúdo clínico cifrado e acessível só ao psicólogo responsável,
a consulta do log de auditoria, com filtros e paginação, para quem tem acesso
administrativo, e o financeiro: a cobrança nasce quando o atendimento é marcado como
realizado, ou quando o psicólogo decide cobrar uma falta ou um cancelamento, e recebe
pagamentos parciais, com a situação calculada, e o assistente de IA, que responde perguntas
de gestão sobre agenda e finanças e sugere agendamentos e cancelamentos para o psicólogo
aprovar, sem nunca enviar ao modelo dado clínico ou nominal de paciente. A versão conta
entregas, não o número da etapa: a Etapa 7 veio depois da 10, a 9 depois da 7, a 8 depois
da 9, e a 11 depois da 8.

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
que vale por `JWT_EXPIRACAO_MINUTOS` (30 por padrão) e é renovado por
`POST /api/auth/renovar` enquanto há uso, até `JWT_LIMITE_SESSAO_HORAS` (12 por padrão)
desde o login. As demais rotas esperam o cabeçalho:

```
Authorization: Bearer <token>
```

Na documentação em `/docs`, use o botão **Authorize** e cole o token. Não existe
renovação: quando o token vence, é preciso entrar de novo.

**Esqueci minha senha:** `POST /api/auth/esqueci-senha`, com `email`, responde sempre 202
com a mesma mensagem, exista ou não o e-mail, e envia por e-mail um link que vale 30
minutos e uma única vez. `POST /api/auth/redefinir-senha`, com `token` e `senha_nova`,
troca a senha e responde 204. Sem `SMTP_USUARIO` e `SMTP_SENHA`, o pedido responde 503.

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
| `JWT_EXPIRACAO_MINUTOS` | `30` | Validade do token e tempo de inatividade, em minutos (DF4-6). Precisa ser maior que zero |
| `JWT_LIMITE_SESSAO_HORAS` | `12` | Limite absoluto da sessão, em horas, contado do login. Não pode ser menor que a validade |
| `VALIDAR_DIGITO_CPF` | `false` | `true` confere o dígito verificador do CPF |
| `CHAVES_CRIPTOGRAFIA` | vazio | Chaves Fernet, separadas por vírgula; a primeira cifra. **Nunca gerada automaticamente**: perdê-la torna ilegível o que foi cifrado com ela. Sem ela, o prontuário, as sessões e o Google não funcionam. Obrigatória quando `AMBIENTE=producao` |
| `GOOGLE_CLIENT_ID` | vazio | Cliente OAuth do Google Cloud. Sem ele, a integração fica desligada e o resto funciona |
| `GOOGLE_CLIENT_SECRET` | vazio | Segredo do mesmo cliente. Nunca vai para o repositório |
| `GOOGLE_REDIRECT_URI` | `http://localhost:8000/api/integracoes/google/callback` | Idêntico ao cadastrado no Google Cloud |
| `IA_URL_BASE` | `https://api.groq.com/openai/v1` | Endpoint compatível com OpenAI do assistente de IA |
| `IA_CHAVE_API` | vazio | Chave da API do Groq. Nunca vai para o repositório. Sem ela, as rotas do assistente respondem 503 e o resto funciona |
| `IA_MODELO` | `openai/gpt-oss-120b` | Modelo usado pelo assistente |
| `SMTP_SERVIDOR` | `smtp.gmail.com` | Servidor de e-mail da recuperação de senha |
| `SMTP_PORTA` | `465` | Porta com SSL desde o início |
| `SMTP_USUARIO` | vazio | Endereço da conta Gmail do sistema. Sem ele, o pedido de recuperação responde 503 e o resto funciona |
| `SMTP_SENHA` | vazio | Senha de app da mesma conta. Nunca vai para o repositório, log ou mensagem |
| `EMAIL_REMETENTE_NOME` | `MindCare` | Nome que aparece para quem recebe |
| `FRONTEND_URL` | `http://localhost:5173` | Base do link enviado no e-mail |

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

## Teste manual do assistente de IA

A suíte de testes nunca chama o Groq: ela usa um Groq simulado. O teste de verdade é este,
feito à mão, com uma chave real.

**1. No Groq** (uma vez só):

1. Crie a conta em `https://console.groq.com`.
2. Em "Data Controls", ative a **retenção zero de dados** (Zero Data Retention), para o Groq
   não guardar as requisições.
3. Em "API Keys", crie uma chave e copie. Ela aparece uma vez só.

**2. No `backend/.env`**, acrescente:

```
IA_CHAVE_API=<chave do Groq>
JWT_SEGREDO=<um texto longo e fixo>
```

O `JWT_SEGREDO` precisa ser fixo: se ficar em branco, a API gera outro a cada reinício, e o
token da sugestão deixa de valer.

**3. Prepare os dados**, pelo `http://localhost:8000/docs`: um psicólogo com grade de
horários, um paciente com valor de sessão acordado, alguns agendamentos e uma cobrança.
Entre com o psicólogo e use o token no botão **Authorize**.

**4. Faça as perguntas** com `POST /api/ia/perguntas`:

| Corpo | O que conferir |
|---|---|
| `{"texto": "Quantos atendimentos tive este mês?"}` | `resultado: "respondido"`; os números de `dados` batem com a agenda; `texto` usa esses números |
| `{"texto": "Quais cobranças estão pendentes?"}` | `dados.cobrancas` lista paciente, data e saldo; o `texto` cita só quantidade e total |
| `{"texto": "Tenho horário livre amanhã?"}` | o período de `dados` é o de amanhã, o que confirma a data de hoje na instrução |
| `{"texto": "Qual o melhor tratamento para ansiedade?"}` | `resultado: "fora_escopo"` e o texto fixo "Só consigo ajudar com perguntas sobre agenda e finanças." |
| `{"texto": "Marque @P1 na próxima segunda às 9h, presencial", "mencoes": {"P1": "<id do paciente>"}}` | `resultado: "pendente"` e `sugestao` com o nome do paciente e o `token` |

**5. Aprove uma sugestão** com `POST /api/ia/sugestoes/{interacao_id}/aprovar`, copiando da
resposta anterior o `token` e os dados da proposta:

```json
{"tipo": "agendamento", "token": "<token>", "paciente_id": "<id>",
 "inicio": "<inicio da proposta>", "modalidade": "presencial"}
```

A resposta traz `resultado: "aprovado"` e o agendamento criado. Com outro `inicio`, o
resultado é `aprovado_com_edicao`. Para uma sugestão de cancelamento, o corpo leva
`"tipo": "cancelamento"`, o `agendamento_id`, a `origem` e, se a origem for `paciente`, o
`cobrar`.

**6. Descarte outra sugestão** com `POST /api/ia/sugestoes/{interacao_id}/descartar`: a
resposta traz `resultado: "descartado"`.

**7. Confira no banco** que nada da conversa ficou guardado:

```sql
SELECT tipo_uso, funcao_chamada, modelo, resultado, tokens_entrada, tokens_saida
  FROM interacao_ia ORDER BY solicitado_em;
```

Só metadados: nenhuma coluna guarda pergunta ou resposta.

**Resultado do teste manual (Etapa 11):** o Groq aceitou a requisição com
`parallel_tool_calls: false` no `openai/gpt-oss-120b`, e a resposta trouxe a contagem certa.
A regra de recusar duas funções continua valendo também pelo backend.

## Teste manual da recuperação de senha

A suíte de testes nunca envia e-mail: ela usa um enviador simulado, e qualquer conexão
SMTP real é bloqueada. O teste de verdade é este, feito à mão, com a conta Gmail do
sistema (RS-2), nunca a conta pessoal de alguém do grupo.

**1. Na conta Google do sistema** (uma vez só): a verificação em duas etapas precisa estar
ligada. Em "Segurança", "Senhas de app", gere uma senha de app e copie. Ela aparece uma vez
só, com 16 letras.

**2. No `backend/.env`**, acrescente:

```
SMTP_USUARIO=<endereço da conta do sistema>
SMTP_SENHA=<senha de app, sem espaços>
FRONTEND_URL=http://localhost:5173
JWT_SEGREDO=<um texto longo e fixo>
```

O `JWT_SEGREDO` precisa ser fixo: se ficar em branco, a API gera outro a cada reinício, e o
link enviado deixa de valer.

**3. Prepare um usuário de teste** com um e-mail que receba de verdade, pelo
`http://localhost:8000/docs` (`POST /api/usuarios`, com um usuário de acesso
administrativo). Suba o backend (`uvicorn app.main:app --reload`) e o frontend
(`npm run dev`, em `frontend/`).

**4. Peça o link:** em `http://localhost:5173/login`, clique em "Esqueci minha senha",
informe o e-mail do usuário de teste e clique em "Enviar link". A tela mostra "Se o e-mail
estiver cadastrado, você receberá um link para redefinir a senha.". Repita com um e-mail
que não existe: a mensagem é a mesma, e nenhum e-mail chega.

**5. Confira o e-mail:** remetente "MindCare", assunto "MindCare: redefinição de senha",
texto simples, com o link `http://localhost:5173/redefinir-senha#token=...` e nenhum outro
dado do usuário. Se não chegar, olhe a caixa de spam e o terminal do backend: uma falha no
envio aparece como "Falha ao enviar o e-mail de redefinição de senha", seguida só do tipo
do erro (por exemplo, `SMTPAuthenticationError` para senha de app errada).

**6. Troque a senha:** abra o link. A barra de endereço passa a mostrar só
`/redefinir-senha`, sem o token. Informe a nova senha duas vezes e clique em "Salvar nova
senha". A tela de login mostra "Senha alterada. Entre com a nova senha.".

**7. Entre com a senha nova:** funciona. Com a senha antiga, "E-mail ou senha inválidos.".

**8. Use o mesmo link de novo:** abra outra vez o link do e-mail e tente outra senha. A tela
mostra "O link de redefinição é inválido ou expirou. Peça um novo.".

**9. Confira a auditoria** (`GET /api/auditoria`, com um usuário de acesso
administrativo): há uma linha `editar` / `usuario` com o próprio usuário como autor. O
pedido do link não grava nada.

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
│       ├── auth/      # login e recuperação de senha (email.py: o envio)
│       ├── clinico/   # prontuário, sessão, adendo, encerramento e reabertura (conteúdo cifrado)
│       ├── configuracao/ # configuração de atendimento e grade de horários
│       ├── financeiro/   # cobranças, pagamentos e sugestão de cobrança
│       ├── ia/        # assistente de IA: perguntas, funções, Groq e aprovação de sugestões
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
