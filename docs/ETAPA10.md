# Etapa 10 — Integração com o Google Calendar

Objetivo: o psicólogo conecta a própria conta Google, e os agendamentos dele
passam a aparecer, com título genérico, numa agenda dedicada da clínica.

Pela ordem aprovada, esta etapa vem logo depois da Etapa 6 e antes da 7. Leia
antes o `CLAUDE.md` e, se precisar do detalhe do modelo, o
`docs/ANALISE_BACKEND.md`.

## O que o modelo já define

Estas regras estão nos comentários do próprio `001_criacao_banco.sql` e não são
negociáveis:

- **A sincronização é só de ida**, do sistema para o Google. Nada do que o
  psicólogo fizer no Google volta para o sistema.
- **O evento usa título genérico, sem dado nenhum do paciente.** Nem nome, nem
  iniciais, nem CPF, nem telefone.
- **O refresh token é gravado cifrado pelo backend com Fernet**, e a chave não
  fica no banco.

Colunas envolvidas:

| Tabela | Coluna | Uso |
|---|---|---|
| `integracao_google` | `usuario_id` | o psicólogo, com `UNIQUE`: uma integração por usuário |
| `integracao_google` | `google_calendar_id` | o identificador da agenda dedicada criada pelo sistema |
| `integracao_google` | `refresh_token_cifrado` | o refresh token, cifrado |
| `integracao_google` | `ativa` | se a integração está em uso |
| `integracao_google` | `conectada_em` | quando foi conectada |
| `agendamento` | `google_event_id` | o evento correspondente no Google, com `UNIQUE` |
| `agendamento` | `google_sincronizado_em` | quando o agendamento foi enviado com sucesso pela última vez |

A entidade `integracao_google` já consta do `CHECK` de `log_auditoria`.

## Bibliotecas

- **`httpx`**, já aprovado, para todas as chamadas ao Google. **Não use o SDK do
  Google** (`google-auth`, `google-api-python-client`, `google-auth-oauthlib`):
  a decisão D-E10-1 abaixo é por chamada HTTP direta.
- **`cryptography`**, já aprovado desde o plano (B9), entra agora no
  `requirements.txt`. Estava previsto para a Etapa 7, mas a Etapa 10 veio antes e
  já precisa cifrar o refresh token.

Nenhuma outra biblioteca.

## Decisões aprovadas pelo Erick nesta etapa

**D-E10-1. Chamadas ao Google com `httpx` direto, sem SDK.** O fluxo OAuth são
três chamadas (montar a URL de autorização, trocar o código pelo token, renovar o
token), e o Calendar são poucas mais (criar agenda, criar, alterar e excluir
evento). Isso deixa explícito o que o sistema envia para fora, o que importa para
a LGPD e para o artigo. Nos testes, o Google é simulado com o `httpx.MockTransport`,
sem biblioteca extra.

**D-E10-2. Agenda dedicada da clínica, com o escopo mínimo.** Ao conectar, o
sistema cria na conta do psicólogo uma agenda secundária, com nome
"Clínica - Atendimentos" e fuso `America/Sao_Paulo`, e grava o identificador em
`google_calendar_id`. O escopo pedido é
`https://www.googleapis.com/auth/calendar.app.created`, que dá acesso **apenas
às agendas criadas pelo próprio sistema**. O sistema nunca enxerga os
compromissos pessoais do psicólogo.

**D-E10-3. A sincronização acontece logo após o commit, na mesma requisição.**
O usuário espera um pouco mais, mas a resposta já diz se deu certo. A regra 5 do
`CLAUDE.md` continua valendo: **nenhuma chamada ao Google com transação aberta**.

Atenção a um detalhe de arquitetura, que você precisa resolver e me explicar: se
o commit das rotas hoje acontece na saída da dependência `obter_conexao`, então
ele ocorre **depois** que a função da rota termina. Chamar o Google de dentro da
rota seria chamar antes do commit. Garanta, e demonstre com teste, que o Google só
é chamado depois que o commit do agendamento foi efetivado.

**D-E10-4. Ao conectar, os agendamentos futuros em aberto são enviados.** Depois
de gravar a integração, o sistema envia todos os agendamentos do psicólogo com
início no futuro e status `agendado` ou `confirmado`.

## Fluxo de conexão

1. `GET /api/integracoes/google/autorizar`: o psicólogo logado pede a URL de
   autorização. A rota **devolve a URL em JSON**, e não um redirecionamento,
   porque é chamada pela página `/docs` com o token no cabeçalho, e um 302 não
   levaria o navegador para lá.
2. A URL leva para a tela de consentimento do Google, com `access_type=offline`,
   para receber refresh token, e `prompt=consent`, para recebê-lo também numa
   reconexão.
3. O Google redireciona o navegador para
   `GET /api/integracoes/google/callback?code=...&state=...`.

**O callback não recebe o token JWT**, porque quem chega nele é o navegador,
vindo do Google, sem o cabeçalho `Authorization`. A identidade do usuário vem do
parâmetro `state`:

- o `state` é um JWT assinado com o `JWT_SEGREDO`, contendo o id do usuário, uma
  finalidade fixa (`google_oauth`) e expiração de 10 minutos;
- o callback recusa `state` ausente, adulterado, vencido ou com outra finalidade;
- isso também protege contra falsificação de requisição, porque ninguém consegue
  produzir um `state` válido sem o segredo.

Dentro do callback, **nessa ordem**, sem transação aberta durante as chamadas
externas:

1. troca o `code` pelo refresh token;
2. se já existir integração para o usuário, confere se a agenda gravada ainda
   existe no Google; se existir, reaproveita; se não existir, porque o psicólogo
   a apagou, cria uma nova e marca todos os agendamentos dele como não
   sincronizados, limpando `google_event_id` e `google_sincronizado_em`;
3. se não existir integração, cria a agenda dedicada;
4. em uma transação curta, grava ou atualiza a integração, com o token cifrado e
   `ativa = true`, e a auditoria; faz o commit;
5. envia os agendamentos futuros em aberto (D-E10-4).

A resposta do callback, por enquanto, é um JSON simples dizendo que a conexão
foi feita e quantos agendamentos foram enviados. Quando o frontend existir, ele
passa a ser um redirecionamento para a tela de configuração.

## Criptografia

Crie `app/seguranca/cripto.py`, que será reaproveitado na Etapa 7 para os dados
clínicos:

- usa `MultiFernet`, para permitir troca de chave no futuro;
- lê as chaves da variável `CHAVES_CRIPTOGRAFIA`, separadas por vírgula; a
  primeira é a que cifra, e todas servem para decifrar;
- oferece duas funções, cifrar e decifrar, que trabalham com `bytes`.

**Diferente do `JWT_SEGREDO`, esta chave nunca pode ser gerada automaticamente
na inicialização.** Um token de login perdido só obriga a entrar de novo; um dado
cifrado com uma chave perdida fica ilegível para sempre. Então:

- sem `CHAVES_CRIPTOGRAFIA`, a aplicação sobe normalmente, mas qualquer tentativa
  de cifrar ou decifrar falha com erro claro de configuração;
- em `AMBIENTE=producao`, a variável é obrigatória para subir;
- o `.env.example` traz a variável vazia e o comando para gerar uma chave:
  `python -c "from cryptography.fernet import Fernet; print(Fernet.generate_key().decode())"`;
- os testes geram a própria chave.

## O evento no Google

| Campo | Valor |
|---|---|
| título | `Atendimento`, seguido da modalidade entre parênteses, por exemplo `Atendimento (online)` |
| descrição | nenhuma |
| início e fim | os do agendamento, com fuso `America/Sao_Paulo` |
| convidados | **nenhum**. Convidar o paciente mandaria e-mail pelo Google e exporia dados |
| local | nenhum |

O psicólogo vê no Google apenas que tem um atendimento naquele horário. Para
saber de quem é, abre o sistema. Esse é o preço deliberado de o Google nunca
receber a identidade do paciente, e deve ficar escrito num comentário.

**Uma série recorrente vira eventos avulsos**, um por ocorrência, e não um evento
com regra de repetição do Google. Cada ocorrência é um agendamento independente
no modelo e pode ser remarcada ou cancelada sozinha.

## O que é sincronizado

Só acontece se o psicólogo do agendamento tiver integração com `ativa = true`.

| Operação na agenda | No Google |
|---|---|
| Criação, inclusive cada ocorrência de uma série | cria o evento e grava `google_event_id` |
| Alteração de horário ou modalidade | altera o evento |
| Troca de psicólogo | exclui o evento da agenda do antigo, se ele tiver integração, e cria na do novo, se ele tiver |
| Cancelamento | exclui o evento e limpa `google_event_id` |
| Confirmação, realizado ou falta | nada muda |

Depois de cada envio bem-sucedido, em uma transação curta e separada, grave
`google_event_id` e `google_sincronizado_em`.

**Renovação do token:** o access token dura cerca de uma hora e não há coluna
para guardá-lo. Obtenha um novo pelo refresh token a cada operação. Se o Google
responder que o refresh token foi revogado, marque a integração com
`ativa = false` e informe que é preciso reconectar.

**Tempo limite:** toda chamada ao Google tem tempo limite de 10 segundos. Uma
requisição à agenda nunca pode ficar presa esperando o Google.

## Quando o Google falha

O agendamento **sempre vale**, porque o commit já aconteceu. A falha apenas
deixa a sincronização pendente.

- A resposta da operação ganha um campo `google`, por exemplo
  `{"sincronizado": false, "motivo": "..."}`. Quando não há integração, o campo
  diz isso, sem ser tratado como erro.
- Um agendamento está **pendente** quando está no futuro, em `agendado` ou
  `confirmado`, e `google_sincronizado_em` é nulo ou anterior a
  `atualizado_em`, ou seja, foi alterado depois do último envio.
- Um agendamento cancelado que ainda tem `google_event_id` também está pendente,
  de exclusão.
- `POST /api/integracoes/google/sincronizar` reenvia todos os pendentes do
  psicólogo logado e responde quantos foram enviados e quantos falharam.

## Desconectar

`POST /api/integracoes/google/desconectar`:

- revoga o token no Google;
- grava `ativa = false`, com auditoria;
- **não apaga** os eventos já criados. A agenda dedicada é do psicólogo, e ele
  pode apagá-la no próprio Google se quiser.

Se a revogação falhar no Google, a integração é desativada mesmo assim, e a
resposta informa a falha.

## Permissões

Tudo nesta etapa é do **próprio psicólogo**: conectar, ver o estado, sincronizar
e desconectar. Nem a secretária, nem o administrador, nem outro psicólogo com
acesso administrativo mexem na conta Google de alguém. Quem não tem perfil
`psicologo` recebe 403.

## Configuração nova

| Variável | Padrão | Observação |
|---|---|---|
| `GOOGLE_CLIENT_ID` | vazio | do cliente OAuth criado no Google Cloud |
| `GOOGLE_CLIENT_SECRET` | vazio | idem; segredo, nunca no repositório |
| `GOOGLE_REDIRECT_URI` | `http://localhost:8000/api/integracoes/google/callback` | precisa ser idêntico ao cadastrado no Google Cloud |
| `CHAVES_CRIPTOGRAFIA` | vazio | ver a seção de criptografia |

Sem `GOOGLE_CLIENT_ID` ou `GOOGLE_CLIENT_SECRET`, as rotas da integração
respondem que o Google não está configurado, e **o resto do sistema funciona
normalmente**, inclusive a agenda.

## Arquivos

Crie `app/modulos/integracoes/` com `repositorio.py`
(`RepositorioIntegracaoGoogle`), `google.py` (o cliente HTTP do Google, recebendo
o `httpx.Client` de fora, para os testes injetarem o simulado), `servico.py`,
`schemas.py`, `router.py`, além de `app/seguranca/cripto.py` e
`tests/test_integracao_google.py`.

Altere o `app/config.py`, o `backend/.env.example`, o `requirements.txt`, o
`app/main.py` (versão `0.10.0`), o serviço e o router da agenda para disparar a
sincronização, o `CLAUDE.md`, o `docs/PLANO_BACKEND.md` e o `backend/README.md`.

Antes de escrever código, mostre a lista completa de arquivos e espere a
confirmação.

## Rotas

| Método e caminho | O que faz |
|---|---|
| `GET /api/integracoes/google` | estado da integração do próprio psicólogo, sem nunca expor token |
| `GET /api/integracoes/google/autorizar` | devolve a URL de autorização |
| `GET /api/integracoes/google/callback` | recebe o retorno do Google |
| `POST /api/integracoes/google/sincronizar` | reenvia os pendentes |
| `POST /api/integracoes/google/desconectar` | revoga e desativa |

## Testes

**Nenhum teste chama o Google de verdade.** Todos usam `httpx.MockTransport`. No
mínimo, além de manter os 323 existentes passando:

**Criptografia:** cifra e decifra; um dado cifrado com a chave antiga continua
legível depois de acrescentar uma chave nova na frente; sem chave, dá erro claro;
o valor gravado no banco nunca é o token em texto.

**State:** o callback recusa `state` ausente, adulterado, vencido e com outra
finalidade; aceita o válido e identifica o usuário certo.

**Conexão:** cria a agenda dedicada e grava a integração; o token fica cifrado;
reconectar com a agenda ainda existente a reaproveita; reconectar com a agenda
apagada no Google cria outra e marca os agendamentos como não sincronizados; os
agendamentos futuros em aberto são enviados, e os passados e cancelados não.

**Sincronização:** criar agendamento cria evento e grava os dois campos; alterar
horário altera o evento; cancelar exclui o evento e limpa o identificador; trocar
de psicólogo move o evento; confirmar, realizado e falta não chamam o Google;
cada ocorrência de uma série vira um evento.

**Conteúdo do evento:** o corpo enviado ao Google não contém nome, CPF, telefone
nem e-mail do paciente, nem convidados. Esse teste é importante: ele prova, para o
artigo, que nenhum dado do paciente sai do sistema.

**Ordem em relação ao commit:** o Google só é chamado depois que o agendamento
foi confirmado no banco.

**Falhas:** Google fora do ar ou lento deixa o agendamento gravado, o campo
`google` informando a falha e o agendamento pendente; a rota de sincronizar
reenvia os pendentes; refresh token revogado desativa a integração; o tempo limite
é respeitado.

**Permissões:** a secretária, o administrador e outro psicólogo recebem 403;
psicólogo sem integração continua agendando normalmente, sem erro.

**Sem configuração do Google:** a agenda funciona e as rotas da integração
respondem que o Google não está configurado.

Ao terminar, rode `pytest -v` no banco local e informe o resultado.

## Teste real, feito pelo Erick

Depois da suíte passar, o teste de verdade é manual, com a conta Google
cadastrada como usuário de teste: conectar pelo `/docs`, abrir a URL no
navegador, autorizar, conferir a agenda "Clínica - Atendimentos" no Google
Calendar, criar, remarcar e cancelar um agendamento, e ver cada mudança aparecer.
Deixe no `README.md` o passo a passo desse teste.

## Pontos que precisam de decisão do Erick

1. O que fazer com os eventos no Google quando um agendamento vira `falta`. Hoje
   o evento fica como está.
2. Sincronizar agendamentos passados na primeira conexão. Hoje só os futuros vão.
3. Permitir que o administrador veja se um psicólogo está conectado, para dar
   suporte. Hoje cada um só vê o próprio estado.
