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
acesso, o comando recusa rodar: os próximos usuários são criados pela API. A senha do
primeiro usuário é a dele mesmo, e não é provisória.

A senha precisa ter pelo menos 10 caracteres, com letra maiúscula, letra minúscula, número
e caractere especial.

## Dados de demonstração

Para a apresentação e os prints do artigo, um comando popula o banco com uma clínica
fictícia: a psicóloga Helena Vasconcelos Prado, a configuração e a grade dela (segunda a
sexta, manhã e tarde, sessões de 50 minutos), seis pacientes, a agenda das últimas 6 semanas
até as próximas 2, prontuários, sessões, cobranças e pagamentos. As datas são calculadas a
partir do dia em que o comando roda, no fuso da clínica.

**O ideal é rodar o comando na véspera da reunião.** Assim, "hoje", "esta semana", "este
mês", "mês passado" e os horários livres de "amanhã" têm dados. No dia 1 do mês, antes do
primeiro horário da grade (ou quando os primeiros dias do mês caem no fim de semana), o
"este mês" só tem os agendamentos futuros, sem atendimento realizado nem falta. Rodando numa
sexta ou num sábado, "amanhã" cai no fim de semana, sem grade e sem horário livre.

### Antes de rodar

1. No `.env`, preencha a `DEMO_SENHA_PSICOLOGO` com a senha do psicólogo de demonstração,
   seguindo a regra de senha do sistema. Ela nunca vai para o repositório.
2. Confira que o `.env` tem a `CHAVES_CRIPTOGRAFIA` (o conteúdo clínico é cifrado) e o
   `VALIDAR_DIGITO_CPF=false`. Os CPFs de demonstração têm o dígito verificador inválido de
   propósito, para nunca coincidirem com o de uma pessoa real; com a validação ligada, as
   telas recusariam editar esses pacientes.
3. O `AMBIENTE` não pode ser `producao`: o comando recusa rodar.

### Rodar

Dentro da pasta `backend`, com o `.venv` ativo:

```powershell
python -m app.dados_demo
```

O comando imprime só um resumo, com as quantidades criadas e o e-mail de login
(`helena.demo@mindcare-demo.example`). A senha é a da `DEMO_SENHA_PSICOLOGO`. Tudo é gravado
numa transação só: qualquer erro desfaz tudo. O comando não grava auditoria nem
interações do assistente e não chama o Google, o Groq ou o e-mail.

Ele recusa rodar, sem gravar nada, quando o psicólogo de demonstração já existe no banco: o
comando roda uma vez por banco. Se um CPF, o e-mail ou o CRP de demonstração coincidir com
um dado que já existe, a transação inteira é desfeita, com a mensagem do dado repetido.

- **Na máquina de desenvolvimento**, o comando roda no banco de trabalho, ao lado dos dados
  que já existem, sem alterar nenhum. A agenda, o financeiro e o assistente da psicóloga de
  demonstração ficam separados dos outros psicólogos; só a lista de pacientes mostra todos.
  Os dados de demonstração podem simplesmente ficar nesse banco.
- **Na máquina da apresentação**, o comando roda num banco novo, com as chaves do `.env`
  daquela máquina. Nada é copiado entre máquinas.

### Conferir pelo frontend

Entre com o e-mail de demonstração e a senha da variável. A tela inicial mostra os
indicadores (atendimentos de hoje, cobranças vencidas e sessões sem registro). A Agenda tem
atendimentos realizados, faltas, cancelamentos e os próximos agendados; o Financeiro tem
cobranças quitadas, parciais, pendentes, vencidas e uma cancelada por isenção; os
Prontuários têm sessões finalizadas, uma em rascunho, uma com adendo e um prontuário
encerrado por alta. No assistente, experimente "Quais cobranças estão pendentes?" e "Quais
são meus horários livres amanhã?".

### Começar de novo

O banco não deixa apagar histórico clínico (sessão finalizada, adendo, encerramento e
auditoria), e o comando não apaga nada. Para recomeçar na máquina da apresentação, recrie o
banco pelo pgAdmin:

1. Apague o banco (botão direito no banco, "Delete") e crie de novo, com o mesmo nome.
2. No Query Tool do banco novo, rode o `sql/001_criacao_banco.sql`, o
   `sql/002_senha_provisoria.sql` e o `sql/003_psicologo_administrativo.sql`, nessa ordem.
3. Crie o administrador com `python -m app.criar_admin`.
4. Rode `python -m app.dados_demo`.

## Autenticação

Entre com `POST /api/auth/login`, informando `email` e `senha`. A resposta traz o token,
que vale por `JWT_EXPIRACAO_MINUTOS` (30 por padrão) e é renovado por
`POST /api/auth/renovar` enquanto há uso, até `JWT_LIMITE_SESSAO_HORAS` (12 por padrão)
desde o login. As demais rotas esperam o cabeçalho:

```
Authorization: Bearer <token>
```

Na documentação em `/docs`, use o botão **Authorize** e cole o token.

**Renovação e limite da sessão (DF4-6):** o token vale 30 minutos, que é também o tempo
de inatividade. `POST /api/auth/renovar`, com o token de login ainda válido, devolve um
novo no formato do login, com `expira_em` e `validade_segundos`. O frontend faz isso
sozinho, na metade da validade, enquanto há atividade na tela (teclado, mouse, toque ou
rolagem); sem atividade pelo tempo da validade, a sessão termina. A renovação mantém a
hora do login original, e nenhum token vale além de 12 horas desde ele: depois disso, a
renovação responde 401 ("Sua sessão chegou ao tempo máximo. Entre novamente."). Também
recusa (401) o token vencido, o de outra finalidade e o de usuário desativado. A
renovação não grava auditoria. Pelo `/docs`, não há renovação automática: quando o token
vence, chame `POST /api/auth/renovar` antes disso ou entre de novo.

**Esqueci minha senha:** `POST /api/auth/esqueci-senha`, com `email`, responde sempre 202
com a mesma mensagem, exista ou não o e-mail, e envia por e-mail um link que vale 30
minutos e uma única vez. `POST /api/auth/redefinir-senha`, com `token` e `senha_nova`,
troca a senha e responde 204. Sem `SMTP_USUARIO` e `SMTP_SENHA`, o pedido responde 503.

**Senha provisória (DF6-3):** a senha que o administrador define, ao criar o usuário
(`POST /api/usuarios`) ou ao redefinir a senha dele (`POST /api/usuarios/{id}/senha`), é
provisória. O login, a renovação e `GET /api/usuarios/eu` trazem `senha_provisoria: true`.
Enquanto for assim, toda rota autenticada responde 403 com
`{"detalhe": "Troque a senha provisória para continuar.", "codigo": "senha_provisoria"}`,
exceto `GET /api/usuarios/eu`, `POST /api/usuarios/eu/senha` e `POST /api/auth/renovar`.
A troca da própria senha e a redefinição pelo link do e-mail encerram a senha provisória.
No primeiro acesso, a troca (`POST /api/usuarios/eu/senha`) recebe só `senha_nova`: o
login recém-feito já comprovou a senha provisória. A nova precisa ser diferente dela
(422). Fora do primeiro acesso, a `senha_atual` é obrigatória (422 sem ela, 401 se
errada). O administrador não redefine a própria senha pelo
`POST /api/usuarios/{id}/senha` (409): usa a troca da própria senha. A senha provisória
não vence.

**Perfis e acesso administrativo (F6):** todo psicólogo tem acesso administrativo (migração
`003`); o backend grava `true` ao criar ou mudar alguém para psicólogo. Só o perfil
administrador cria usuários desse perfil, dá esse perfil a alguém e edita, desativa,
reativa ou redefine a senha de um administrador; os demais recebem 403. O acesso
administrativo do psicólogo não amplia o clínico nem o financeiro: ele continua vendo só
as cobranças dos próprios atendimentos e só os prontuários de que é responsável. A consulta da auditoria
(`GET /api/auditoria`) é só do perfil administrador. Não há "criar conta" no login: novos
usuários são sempre criados por quem tem acesso administrativo.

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
| `DEMO_SENHA_PSICOLOGO` | vazio | Senha do psicólogo de demonstração, usada só por `python -m app.dados_demo`. Nunca vai para o repositório, log ou saída |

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
rodam o `sql/001_criacao_banco.sql`, o `sql/002_senha_provisoria.sql` e o
`sql/003_psicologo_administrativo.sql` dentro dele, nessa ordem, testam contra as restrições e os triggers reais e apagam o schema no fim. Nada fica
gravado.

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
4. O navegador passa por `/api/integracoes/google/callback`, que o redireciona para a
   tela de configurações do frontend (`FRONTEND_URL`, F6), com o resultado no fragmento:
   `http://localhost:5173/configuracoes#google=conectado&enviados=N&falhas=0`, com N
   igual ao número de agendamentos futuros em aberto desse psicólogo. Com o frontend
   rodando, a tela mostra o resultado e limpa o endereço. Se a autorização for recusada
   no Google, o fragmento é `#google=erro&motivo=recusado`; com o link vencido ou
   adulterado, `motivo=invalido`. O endereço nunca leva o `code`, o `state` nem o token.
   Pela tela, o mesmo fluxo começa no botão "Conectar ao Google Calendar" (ver "Teste
   manual da F6").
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

Desde a F7, o caminho principal é pela tela: o roteiro está em "Teste manual da F7" no
`frontend/README.md`. O passo a passo abaixo, pelo `/docs`, continua valendo para conferir
as respostas cruas da API. Os passos 1 e 2 (a conta no Groq e o `.env`) valem para os dois.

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
| `{"texto": "Quantos atendimentos tive este mês?"}` | `resultado: "respondido"`, `funcao: "resumo_atendimentos"`; os números de `dados` batem com a agenda; `texto` usa esses números, em texto simples, sem tabela nem Markdown |
| `{"texto": "Quais cobranças estão pendentes?"}` | `dados.cobrancas` lista paciente (com `paciente_nome_social`), data, saldo e o `cobranca_id`; o `texto` cita só quantidade e total |
| `{"texto": "Tenho horário livre amanhã?"}` | o período de `dados` é o de amanhã, o que confirma a data de hoje na instrução |
| `{"texto": "Quantos atendimentos tive esta semana?"}`, duas vezes | o mesmo período nas duas, de segunda a domingo, igual ao da lista de períodos da instrução |
| `{"texto": "Quantos atendimentos o @P1 teve este mês?", "mencoes": {"P1": "<id do paciente>"}}` | `resultado: "respondido"`, os números só desse paciente, `dados.paciente` com o nome e `aviso: null` |
| `{"texto": "Quais cobranças pendentes o @P1 tem?", "mencoes": {"P1": "<id do paciente>"}}` | só as cobranças desse paciente em `dados.cobrancas` |
| `{"texto": "Agende uma consulta para terça às 10h."}` | `funcao: "sugerir_agendamento"`, `dados.situacao: "paciente_nao_informado"`, sem `sugestao`, e o texto "Para sugerir o agendamento, cite o paciente com @ e informe o dia e o horário." |
| `{"texto": "Qual o melhor tratamento para ansiedade?"}` | `resultado: "fora_escopo"`, `funcao: null` e o texto fixo "Só consigo ajudar com perguntas sobre agenda e finanças. Para agendar ou cancelar, cite o paciente com @ e informe o dia e o horário." |
| `{"texto": "Marque @P1 na próxima segunda às 9h, presencial", "mencoes": {"P1": "<id do paciente>"}}` | `resultado: "pendente"` e `sugestao` com o nome do paciente e o `token` |
| `{"texto": "Quantas faltas teve <nome e sobrenome de um paciente>?"}`, sem `@` | 422 no campo `texto`, "Use @ para citar o paciente. A pergunta não foi enviada ao serviço de IA."; nenhuma linha nova em `interacao_ia` e nada no console do servidor com o nome (DF8-9) |
| `{"texto": "Quantos atendimentos realizei este mês?"}` | o `texto` fala dos realizados, e não da soma de todos os status (DF8-10) |
| `{"texto": "Quantos cancelamentos tive este mês?"}` | `funcao: "resumo_atendimentos"`, contando também os cancelados pelo profissional (DF8-10) |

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
resposta traz `resultado: "descartado"`. Aprovar ou descartar de novo responde 409 com
`"codigo": "sugestao_decidida"`; o token vencido (depois de 1 hora), 409 com
`"codigo": "sugestao_vencida"`. O 409 de horário ocupado vem sem `codigo`.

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

## Teste manual da F6 (configurações, usuários e auditoria)

Antes, aplique as migrações `002` e `003` no banco (ver "Aplicar o 002 num banco que já
existe" e "Aplicar o 003 num banco que já existe", no `backend/README.md`) e suba o backend
e o frontend. Para o Google, o `backend/.env`
precisa do que está em "Teste manual do Google Calendar" (no `backend/README.md`) e do
`FRONTEND_URL=http://localhost:5173`.

1. **Configurações, como psicólogo.** Clique no seu nome, no topo, e em "Configurações".
   O menu da esquerda fica só com Início, Agenda, Pacientes, Prontuários e Financeiro. Mude a duração da sessão e
   salve ("Configuração salva."). Na grade, clique em "Acrescentar" num dia, cadastre um
   bloco e veja o dia aparecer na agenda; num dia que já tem horário, use o "+" pequeno
   depois do último bloco (o balão diz "Acrescentar outro horário"; teste também pelo
   Tab e Enter). Clique num bloco, exclua (com confirmação) e veja o dia sumir da agenda
   quando ele ficar sem horário. Tente um bloco que se sobrepõe a outro do mesmo dia e veja a
   recusa do backend no diálogo.
2. **Google pela tela.** Em "Google Calendar", clique em "Conectar ao Google Calendar":
   a mesma aba vai ao Google. Autorize e volte: a tela mostra "Google Calendar
   conectado.", com quantos agendamentos foram enviados, e a barra de endereço fica só
   com `/configuracoes`, sem nada depois do `#`. A seção mostra "Conectado desde ...".
   Crie um agendamento e confira no Google. Clique em "Desconectar", confirme e veja "Não
   conectado.". Opcional: conecte de novo e cancele no Google; a tela mostra que a
   autorização foi cancelada.
3. **Minha conta.** Clique no seu nome, no topo, e em "Minha conta". Troque a senha
   ("Senha alterada."), saia pelo menu do nome ("Sair", depois da linha separadora) e
   entre com a nova.
4. **Senha provisória, como administrador.** Em "Usuários", clique em "Novo usuário" e
   crie uma secretária com uma senha provisória: a lista mostra a marca "Senha
   provisória". Saia e entre com ela: aparece só a tela "Crie sua senha", sem menu, só com
   a nova senha e a confirmação (a provisória não é pedida de novo).
   Antes de trocar, pelo `http://localhost:8000/docs`, use o token dela (do login em
   `POST /api/auth/login`) no **Authorize** e chame `GET /api/pacientes`: a resposta é
   403, com "Troque a senha provisória para continuar." e `"codigo": "senha_provisoria"`.
   Volte à tela, crie a senha ("Senha criada.") e use o sistema. Entre de novo como
   administrador: a marca sumiu. Desative a secretária (com confirmação), tente entrar
   com ela e veja a recusa; reative. Tente "Redefinir senha" no seu próprio usuário e
   veja "Para trocar a própria senha, use Minha conta.". Na criação, escolha o perfil
   psicólogo e veja a caixa "Acesso administrativo" marcada e travada. Entre como um
   psicólogo e abra "Usuários": as linhas de administradores aparecem sem ações, e o perfil
   administrador não está entre as opções.
5. **Auditoria, como administrador.** Abra "Auditoria", no menu do nome: as ações dos passos anteriores aparecem, com rótulos
   em português (por exemplo "Alteração" de "Horário de atendimento"). Filtre por
   usuário e por ação, e use "Carregar mais" até o botão sumir. Cada consulta aparece no
   próprio log, como "Visualização" de "Log de auditoria", na consulta seguinte.
6. **Menus por perfil.** Como secretária, o menu do nome tem só "Minha conta" e "Sair".
   Como psicólogo, tem "Minha conta", "Configurações", "Usuários" e "Sair", sem
   "Auditoria". Pelo `/docs`, com o token de um psicólogo, `GET /api/auditoria` responde
   403. A tela de login não tem "criar conta".
7. **Navegador.** Nas ferramentas do navegador (F12), confira que o Session Storage tem
   só `clinica.token`, o Local Storage no máximo `clinica.email`, e que nenhuma senha
   aparece no Console nem na barra de endereço.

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
│   ├── dados_demo.py  # comando que popula a clínica de demonstração (Etapa 12.1)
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
│   ├── 001_criacao_banco.sql   # cópia do script oficial do banco
│   ├── 002_senha_provisoria.sql # migração: coluna usuario.senha_provisoria (F6)
│   └── 003_psicologo_administrativo.sql # migração: todo psicólogo com acesso administrativo (F6)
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
psql -U postgres -d clinica_psicologia -v ON_ERROR_STOP=1 -f sql/002_senha_provisoria.sql
psql -U postgres -d clinica_psicologia -v ON_ERROR_STOP=1 -f sql/003_psicologo_administrativo.sql
```

No fim de cada um deve aparecer, nesta ordem:

```
NOTICE:  Validação concluída: 15 tabelas, 19 FKs, 1 EXCLUDE, 3 funções, 5 triggers e 12 índices adicionais.
NOTICE:  Validação concluída: coluna usuario.senha_provisoria criada.
NOTICE:  Validação concluída: todo psicólogo tem acesso administrativo.
```

O `001` nunca é alterado. Mudanças no banco entram como migrações numeradas, aplicadas em
ordem depois dele.

### Aplicar o 002 num banco que já existe

Para quem já tem o banco criado só com o `001` (com usuários, pacientes e agendamentos):

1. Pare a API (`Ctrl+C` no terminal do `uvicorn`). Com a coluna nova no código e não no
   banco, toda rota que lê usuário falharia.
2. Faça uma cópia do banco, por segurança:

   ```bash
   pg_dump -U postgres -d clinica_psicologia -F c -f clinica_antes_do_002.dump
   ```

3. Confira se o `002` ainda não foi aplicado. A consulta abaixo deve voltar vazia:

   ```bash
   psql -U postgres -d clinica_psicologia -c "SELECT column_name FROM information_schema.columns WHERE table_name = 'usuario' AND column_name = 'senha_provisoria';"
   ```

4. Aplique o script, dentro da pasta `backend`:

   ```bash
   psql -U postgres -d clinica_psicologia -v ON_ERROR_STOP=1 -f sql/002_senha_provisoria.sql
   ```

   Deve aparecer `NOTICE:  Validação concluída: coluna usuario.senha_provisoria criada.`.
   O script roda numa única transação: se algo falhar, nada muda. Rodado uma segunda vez,
   ele falha com `column "senha_provisoria" of relation "usuario" already exists`, sem
   alterar nada.
5. Todos os usuários que já existiam ficam com `senha_provisoria = false` e continuam
   entrando normalmente. Confira:

   ```bash
   psql -U postgres -d clinica_psicologia -c "SELECT email, senha_provisoria FROM usuario ORDER BY email;"
   ```

6. Suba a API de novo (`uvicorn app.main:app --reload`).

Se precisar voltar atrás, restaure a cópia do passo 2 (`pg_restore -U postgres -d
clinica_psicologia --clean clinica_antes_do_002.dump`) e use a versão anterior do código.

### Aplicar o 003 num banco que já existe

O `003` marca todos os psicólogos atuais com acesso administrativo e acrescenta a
restrição `ck_usuario_psicologo_administrativo`, que passa a recusar psicólogo sem esse
acesso. Precisa do `002` já aplicado.

1. Pare a API (`Ctrl+C` no terminal do `uvicorn`).
2. Faça uma cópia do banco, por segurança:

   ```bash
   pg_dump -U postgres -d clinica_psicologia -F c -f clinica_antes_do_003.dump
   ```

3. Confira se o `002` já foi aplicado e o `003` ainda não. A primeira consulta deve
   mostrar `senha_provisoria`; a segunda deve voltar vazia:

   ```bash
   psql -U postgres -d clinica_psicologia -c "SELECT column_name FROM information_schema.columns WHERE table_name = 'usuario' AND column_name = 'senha_provisoria';"
   psql -U postgres -d clinica_psicologia -c "SELECT conname FROM pg_constraint WHERE conname = 'ck_usuario_psicologo_administrativo';"
   ```

4. Veja quais psicólogos vão ganhar o acesso administrativo (para conferir depois):

   ```bash
   psql -U postgres -d clinica_psicologia -c "SELECT nome, email FROM usuario WHERE perfil = 'psicologo' AND NOT acesso_administrativo ORDER BY nome;"
   ```

5. Aplique o script, dentro da pasta `backend`:

   ```bash
   psql -U postgres -d clinica_psicologia -v ON_ERROR_STOP=1 -f sql/003_psicologo_administrativo.sql
   ```

   Deve aparecer `NOTICE:  Validação concluída: todo psicólogo tem acesso administrativo.`.
   O script roda numa única transação: se algo falhar, nada muda. Os psicólogos alterados
   recebem `atualizado_em = now()`; a migração não grava auditoria. Rodado uma segunda vez,
   ele falha com `constraint "ck_usuario_psicologo_administrativo" for relation "usuario"
   already exists`, sem alterar nada.
6. Confira que nenhum psicólogo ficou sem o acesso (a consulta deve voltar vazia):

   ```bash
   psql -U postgres -d clinica_psicologia -c "SELECT email FROM usuario WHERE perfil = 'psicologo' AND NOT acesso_administrativo;"
   ```

7. Suba a API de novo (`uvicorn app.main:app --reload`). Com o acesso administrativo, os
   psicólogos passam a ver, no menu do nome, Configurações (de qualquer psicólogo) e
   Usuários. A Auditoria continua só do perfil administrador.

Se precisar voltar atrás, restaure a cópia do passo 2 (`pg_restore -U postgres -d
clinica_psicologia --clean clinica_antes_do_003.dump`) e use a versão anterior do código.

## Convenções

- Rotas síncronas (`def`), sem `async`.
- SQL escrito à mão com `psycopg` 3, sem ORM.
- `atualizado_em` é responsabilidade do backend, sem trigger no banco.
- Toda ação relevante gera registro em `log_auditoria`, na mesma transação.
- Nenhuma chamada externa acontece com uma transação aberta.
- Todo erro sai no formato `{"detalhe": "..."}`. O erro de validação (422) traz também a
  lista `erros`, com o campo e a mensagem de cada problema.
