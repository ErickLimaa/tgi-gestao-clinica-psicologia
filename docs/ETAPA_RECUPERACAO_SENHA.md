# Etapa RS: Recuperação de senha por e-mail

Objetivo: permitir que um usuário do sistema que esqueceu a senha receba por
e-mail um link para criar uma nova, sem depender do administrador. Envolve o
backend (duas rotas e o envio de e-mail) e o frontend (duas telas).

Leia antes o `CLAUDE.md`, o `docs/PLANO_FRONTEND.md` e o padrão do `state` do
OAuth na Etapa 10, que esta etapa reaproveita.

**Quem usa:** só os usuários do sistema (psicólogo, secretária e
administrador). Paciente não tem login, então nenhum dado de paciente participa
desta etapa.

## Bibliotecas

**Nenhuma biblioteca nova.** O envio usa o `smtplib` e o `email`, que fazem
parte do Python. A tarefa depois da resposta usa o `BackgroundTasks`, que já vem
no FastAPI. O token usa o `PyJWT`, que já existe.

## Decisões aprovadas pelo Erick

**RS-1. A recuperação é por e-mail**, e não só pelo administrador.

**RS-2. Os e-mails saem de uma conta Gmail criada só para o sistema**, com
senha de app, e nunca da conta pessoal de alguém do grupo.

## Configuração nova (backend)

| Variável | Padrão | Observação |
|---|---|---|
| `SMTP_SERVIDOR` | `smtp.gmail.com` | |
| `SMTP_PORTA` | `465` | conexão cifrada desde o início (SSL) |
| `SMTP_USUARIO` | vazio | o endereço da conta do sistema |
| `SMTP_SENHA` | vazio | **segredo**: a senha de app; nunca em log, mensagem ou teste |
| `EMAIL_REMETENTE_NOME` | `MindCare` | nome que aparece para quem recebe |
| `FRONTEND_URL` | `http://localhost:5173` | base do link enviado no e-mail |

Acrescente ao `.env.example`, sem valores reais, e à lista do `conftest.py`,
para os testes nunca usarem a conta real. Sem `SMTP_USUARIO` ou `SMTP_SENHA`,
o pedido de recuperação responde `ServicoIndisponivel` (503), como o Google e a
IA.

## Backend

### Token de redefinição

- JWT assinado com o `JWT_SEGREDO`, com finalidade `redefinir_senha`, o id do
  usuário e validade de **30 minutos**.
- **Uso único sem tabela nova:** o token leva uma impressão curta do
  `senha_hash` atual (por exemplo, os primeiros caracteres de um SHA-256 dele).
  Na redefinição, se a impressão não bater com o hash atual, o token é recusado.
  Assim, depois que a senha muda, o mesmo link deixa de valer.
- O `ler_token` já recusa tokens com finalidade, então o token de redefinição
  nunca vale como login. Teste os dois sentidos, como na Etapa 10.

### `POST /api/auth/esqueci-senha`

- Corpo: `email`.
- **Resposta sempre igual**, exista ou não o e-mail, esteja o usuário ativo ou
  não: 202, com a mensagem "Se o e-mail estiver cadastrado, você receberá um
  link para redefinir a senha." Isso impede descobrir quais e-mails existem no
  sistema.
- Se o usuário existe e está ativo, gera o token e envia o e-mail **numa tarefa
  depois da resposta** (`BackgroundTasks`). Assim o tempo de resposta também é o
  mesmo nos dois casos, e nenhuma transação fica aberta durante o envio.
- Falha no envio: registra no log da aplicação só o tipo do erro, nunca o
  endereço, o token ou a senha.
- Não grava auditoria: o pedido não altera nada, e o `log_auditoria` não tem
  ação para isso.

### `POST /api/auth/redefinir-senha`

- Corpo: `token` e `senha_nova`, o mesmo nome do resto do projeto.
- Confere assinatura, finalidade, validade e a impressão do hash; o usuário
  precisa existir e estar ativo. Qualquer falha responde 422 com "O link de
  redefinição é inválido ou expirou. Peça um novo."
- A nova senha segue a mesma regra do cadastro (Etapa 3).
- Lê o usuário com `SELECT ... FOR UPDATE`, grava o novo `senha_hash` e o
  `atualizado_em`, e registra auditoria `editar` / `usuario`, com o próprio
  usuário como autor, na mesma transação.
- Resposta 204.

### O e-mail

- Texto simples, em português, sem nenhum outro dado além do necessário:
  "Você pediu para redefinir sua senha no MindCare. Use o link abaixo em até
  30 minutos: `{FRONTEND_URL}/redefinir-senha#token=...`. Se não foi você, ignore
  esta mensagem; sua senha continua a mesma."
- Assunto: "MindCare: redefinição de senha".
- O token vai no fragmento (`#`), e não na query (`?`): o navegador não envia o
  fragmento ao servidor, então ele não aparece nos logs de acesso.
- O envio fica num módulo próprio, com uma função injetável, para os testes
  substituírem por um envio falso, como o `GoogleFalso`.

## Frontend

### Tela `/esqueci-senha`

Substitui a tela provisória da F1.

- Campo de e-mail e botão "Enviar link".
- Depois de enviar, mostra sempre a mesma mensagem da API, sem indicar se o
  e-mail existe, e um link para voltar ao login.
- No 503, mostra o `detalhe` da API.

### Tela `/redefinir-senha`

- Lê o token da URL e, **logo em seguida, tira o token da barra de endereço**
  (sem recarregar a página), guardando-o só na memória da tela. Assim ele não
  fica no histórico nem aparece se alguém olhar a tela.
- Campos "Nova senha" e "Confirmar nova senha", com o botão de mostrar a senha
  e as regras de senha visíveis. As duas precisam ser iguais.
- Sucesso: vai para o login com a mensagem "Senha alterada. Entre com a nova
  senha."
- 422: mostra o `detalhe` e um link para pedir um novo.
- Os dois campos usam o `autocomplete` de senha nova, para o Chrome oferecer
  atualizar a senha salva.

## Testes

**Backend**, com o envio sempre simulado:
- a resposta do pedido é idêntica para e-mail cadastrado, não cadastrado e de
  usuário inativo;
- o e-mail só é enviado para usuário cadastrado e ativo;
- o corpo do e-mail tem o link com o token e nenhum outro dado do usuário além
  do necessário;
- redefinir com token válido troca a senha, grava a auditoria, e o login passa a
  funcionar com a senha nova e não com a antiga;
- **o mesmo link usado duas vezes é recusado** na segunda;
- token vencido, adulterado e de outra finalidade são recusados;
- token de redefinição usado como login dá 401, e token de login usado como
  redefinição é recusado;
- senha fora da regra dá 422;
- sem configuração de SMTP, o pedido responde 503;
- nenhum log contém o token, o endereço ou a senha de app.

**Frontend:**
- o pedido mostra sempre a mesma mensagem;
- a tela de redefinição tira o token da barra de endereço;
- senhas diferentes não são enviadas;
- sucesso leva ao login com a mensagem; 422 mostra o `detalhe`.

Ao terminar, rode a suíte do backend, `npm test` e `npm run build`, e informe
os resultados. Não faça commit.

## Teste real, feito pelo Erick

Com a conta Gmail do sistema configurada no `.env`: pedir a recuperação para o
e-mail de um usuário de teste que receba de verdade, abrir o link, trocar a
senha, entrar com a nova e confirmar que o mesmo link não funciona de novo.
Deixe o passo a passo no README do backend.

## Limitação conhecida

Não há limite de pedidos por e-mail ou por endereço de origem. Alguém poderia
pedir vários links seguidos para o mesmo usuário. O dano é pequeno, porque cada
link só serve uma vez e vence em 30 minutos, mas fica registrado para trabalhos
futuros.

## Pontos que precisam de decisão do Erick

1. Limite de pedidos por e-mail ou por origem.
2. E-mail em HTML, com o logo, em vez de texto simples.
3. Qualquer biblioteca de envio de e-mail.
