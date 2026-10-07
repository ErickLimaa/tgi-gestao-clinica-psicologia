# Etapa F4: Prontuário e sessões, e ajustes sugeridos

Objetivo: as telas do conteúdo clínico (prontuário, sessões, adendos,
encerramento e reabertura), usando as rotas da Etapa 7, e as cinco sugestões do
`docs/SUGESTOES.md`. É a parte mais sensível do frontend: todo texto aqui é dado
de saúde.

Leia antes o `CLAUDE.md`, o `docs/PLANO_FRONTEND.md`, o `docs/SUGESTOES.md` e,
no `PLANO_BACKEND.md` ou no documento da Etapa 7, as regras D-E7-1 a D-E7-4. As
regras da seção 3 do plano do frontend valem integralmente, em especial a regra
6 (dado clínico).

## Bibliotecas

**Nenhuma biblioteca nova.** Texto clínico em campos de texto do MUI, sem
editor de texto rico. Aviso de saída com o próprio React Router.

## Backend

Confira no código, antes do plano:

1. se a resposta de agendamento informa se ele já tem sessão (por exemplo, um
   `sessao_id`);
2. o formato de `GET /api/prontuarios`, `GET /api/pacientes/{id}/prontuario`
   (inclusive o código quando o paciente ainda não tem prontuário) e
   `GET /api/sessoes/{id}`.

Para a agenda saber se mostra "Registrar sessão" ou "Abrir sessão", e para a
tela inicial listar os realizados sem sessão, provavelmente falta informação.
Se faltar, proponha a menor mudança possível, respeitando:

- **a IA continua sem ler tabela clínica**: nada que toque `sessao` entra no
  `COLUNAS` compartilhado; vale o mesmo cuidado da DF3-6;
- **minimização:** a informação de que existe sessão só aparece para o
  psicólogo do agendamento; para os outros perfis vem `null`;
- nenhum conteúdo clínico em resposta da agenda.

## O que o backend já garante

A tela não reimplementa, só ajuda e mostra o `detalhe`: acesso só do psicólogo
responsável (D-E7-2), prontuário criado pela primeira sessão (D-E7-1), sessão só
de agendamento realizado, uma sessão por agendamento, rascunho editável e
finalizada imutável, finalizar exige registro de evolução e apaga as anotações,
adendo só em sessão finalizada, encerrar sem rascunho pendente (V5), datas do
encerramento, reabertura (D-E7-4), auditoria de leitura (D-E7-3) e controle
otimista.

## Decisões desta etapa (aprovar antes de enviar)

**DF4-1. Telas.**
- Menu "Prontuários", só para psicólogo: lista dos próprios prontuários
  (paciente, situação, data de abertura), sem conteúdo, com filtro de situação.
- `/pacientes/:id/prontuario`: o prontuário do paciente. No detalhe do paciente
  (F2), um botão "Prontuário" aparece só para psicólogo.
- `/sessoes/:id`: a sessão, em página própria.
- O `:id` é sempre UUID. Nenhum texto clínico vai para o endereço.

**DF4-2. Registrar sessão a partir da agenda.** No detalhe de um agendamento
`realizado`, o psicólogo do agendamento vê "Registrar sessão" (cria a sessão e
abre a página dela) ou "Abrir sessão", se já existir. Também vale a partir da
tela inicial (DF4-5).

**DF4-3. Proteção do texto clínico.**
- **Nada no navegador:** nenhum rascunho no `localStorage` ou `sessionStorage`,
  nem cópia em cache entre telas. O texto vive só na memória da tela aberta.
- **Aviso ao sair com alterações não salvas:** ao trocar de tela ou fechar a
  aba com texto não salvo, a tela pergunta antes.
- **Sessão expirada sem perder o texto:** nas telas de sessão e de prontuário,
  um 401 **não** leva ao login. Abre um diálogo "Sua sessão expirou. Entre
  novamente para salvar.", com e-mail preenchido e campo de senha; depois de
  entrar, a tela repete o salvamento. Fechar o diálogo sem entrar avisa que o
  texto será perdido. O token dura 60 minutos, e uma evolução pode levar mais
  que isso para ser escrita.
- **Leituras sem repetição:** cada abertura de prontuário ou sessão grava
  `visualizar` na auditoria (D-E7-3). A tela lê uma vez ao abrir e depois de
  salvar, sem recarregar em intervalos.

**DF4-4. Confirmações com texto claro**, usando o diálogo de confirmação:
- Finalizar: "Depois de finalizada, a sessão não pode mais ser alterada.
  Correções só por adendo. As anotações em tópicos serão apagadas.";
- Excluir rascunho: "O rascunho será excluído.";
- Adendo: "O adendo não pode ser alterado nem excluído depois.";
- Encerrar: motivo (Alta, Encaminhamento, Desistência, Outro), data
  (padrão hoje, sem data futura) e observações opcionais.

**DF4-5. As cinco sugestões do `SUGESTOES.md`:**
1. **Mensagens de sucesso que somem:** Snackbar do MUI no canto, por cerca de
   5 s, em todo o sistema (F2, F3 e F4). Erros continuam fixos na tela.
2. **Texto maior nos cartões da agenda**, sem perder o atendimento de 30
   minutos, mantendo o contraste.
3. **Balão ao passar o mouse na agenda** (Tooltip do MUI): nome completo,
   horário, modalidade e status. Também precisa funcionar pelo teclado.
4. **Tela inicial com o resumo do dia**, só com o que já existe:
   - para todos: os atendimentos de hoje (horário, paciente, status), do próprio
     psicólogo ou, para secretária e administrador, de todos os psicólogos;
   - só para o psicólogo: "Atendimentos realizados sem sessão registrada", com
     o atalho "Registrar sessão".
   - Pendências financeiras entram depois da F5.
5. **Atalho para o paciente** no detalhe do agendamento: o nome vira link para
   o cadastro.


**DF4-6. Login por inatividade** (aprovada pelo Erick em 07/10/2026; revisa a
D2, que previa token de 60 minutos sem renovação).

- **Validade do token igual ao tempo de inatividade:** 30 minutos por padrão,
  configurável no `.env` do backend. Assim, mesmo sem o frontend, um token
  esquecido morre em 30 minutos.
- **Renovação enquanto há uso:** rota nova, por exemplo
  `POST /api/auth/renovar`, que recebe o token de login válido e devolve um novo,
  com nova validade, no mesmo formato do login. Recusa (401) token vencido,
  token com `finalidade` (como o de redefinição de senha) e usuário desativado.
  Não grava auditoria a cada renovação; confira no plano se o login grava e
  proponha o coerente.
- **No frontend:** a tela registra atividade (teclado, mouse, toque e rolagem,
  sem gravar nada do que foi digitado) e, havendo atividade recente, renova o
  token quando faltar pouco para vencer, por exemplo na metade da validade. Para
  saber quando vence, use um campo de validade devolvido pelo login e pela
  renovação (por exemplo `expira_em`), e não a leitura do token.
- **Saída por inatividade:** 30 minutos sem atividade apagam o token e levam ao
  login com "Sua sessão foi encerrada por inatividade.". Nas telas de sessão e
  de prontuário com texto não salvo, em vez de sair, abre o diálogo de
  reentrada da DF4-3, para o texto não se perder.
- Cada aba continua independente, porque o token fica no `sessionStorage`. O
  "Sair" continua sem invalidar o token no servidor (limitação já registrada),
  agora com no máximo 30 minutos de validade.
- Registrar a revisão da D2 no `CLAUDE.md` e no `PLANO_BACKEND.md`.

## Telas

### Prontuário (`/pacientes/:id/prontuario`)

- Cabeçalho: nome do paciente (DF2-4), situação ("Em acompanhamento" ou
  "Encerrado") e data de abertura.
- **Demanda inicial** e **Objetivos do trabalho**: campos de texto grandes,
  editáveis só em acompanhamento, com "Salvar" (envia o `atualizado_em`; 409
  segue a DF2-5).
- **Sessões:** lista com data do atendimento, situação (Rascunho ou
  Finalizada) e data de finalização. Clicar abre a sessão.
- **Encerramentos:** histórico com data, motivo e observações.
- Botões "Encerrar" ou "Reabrir", conforme a situação. O 409 de rascunho
  pendente (V5) mostra o `detalhe`.
- Paciente sem prontuário: "Este paciente ainda não tem prontuário. Ele é
  aberto ao registrar a primeira sessão." Prontuário de outro psicólogo ou
  perfil sem acesso: o `detalhe` do 403.

### Sessão (`/sessoes/:id`)

- Cabeçalho: paciente, data e horário do atendimento, situação.
- **Rascunho:** "Anotações em tópicos" (com o aviso "Apagadas ao finalizar") e
  "Registro de evolução"; botões "Salvar rascunho", "Finalizar" e "Excluir
  rascunho". Finalizar sem registro de evolução: o botão avisa antes de enviar;
  o 422 do backend também aparece.
- **Finalizada:** registro de evolução só para leitura, com quem finalizou e
  quando; lista de adendos (autor, data e texto) e "Acrescentar adendo".
- Um link volta ao prontuário do paciente.

## Testes

Com a API simulada.

**Segurança clínica:** depois de abrir prontuário e sessão, editar e salvar, o
`sessionStorage` contém só o token, o `localStorage` no máximo o
`clinica.email`, nenhum texto clínico vai para o `console` e o endereço não
contém texto clínico. Use um texto marcador e procure por ele.

**Sessão expirada (DF4-3):** um 401 ao salvar abre o diálogo, não navega para o
login e mantém o texto; depois de entrar, o salvamento é repetido com o token
novo; nas outras telas, o 401 continua levando ao login.

**Saída sem salvar:** trocar de tela com alteração pergunta antes; sem
alteração, não pergunta.

**Leituras:** abrir o prontuário faz uma leitura só.

**Prontuário:** editar envia o `atualizado_em`; encerrado não permite editar;
encerrar envia motivo, data e observações; 409 de rascunho mostra o `detalhe`;
reabrir; paciente sem prontuário mostra a mensagem; 403 mostra o `detalhe`.

**Sessão:** salvar rascunho; finalizar pede confirmação com o texto da DF4-4;
excluir rascunho pede confirmação e volta ao prontuário; finalizada não tem
campos editáveis; adendo pede confirmação e aparece na lista.

**Agenda e tela inicial:** "Registrar sessão" só para o psicólogo do
agendamento realizado sem sessão, e "Abrir sessão" quando já existe; secretária
não vê nenhum dos dois; nome do paciente como link; balão com os dados;
atendimentos de hoje na tela inicial; a seção de realizados sem sessão só para
psicólogo.

**Mensagens:** sucesso some sozinho; erro fica.

**Inatividade (DF4-6), com relógio simulado:** com atividade, o token é renovado
antes de vencer e o novo passa a ser usado; sem atividade, não há renovação e,
em 30 minutos, a tela sai com a mensagem; com texto clínico não salvo, abre o
diálogo de reentrada em vez de sair; falha na renovação leva ao login.

**Backend (DF4-6):** renovar com token válido devolve um novo com validade
nova; token vencido, token de redefinição de senha, usuário desativado e
ausência de token dão 401; o login passa a devolver a validade; os testes de
expiração existentes continuam passando com a nova validade.

Ao terminar, rode a suíte do backend (se mudar), `npm test` e `npm run build`, e
informe os resultados com o tamanho dos pedaços. Não faça commit.

## Documentação

- `docs/PLANO_FRONTEND.md`: marcar a F4 e registrar DF4-1 a DF4-5.
- `docs/SUGESTOES.md`: marcar as cinco como feitas.
- `frontend/README.md`: o teste manual abaixo.

## Teste manual, feito pelo Erick

1. Como psicólogo, na agenda, abrir um atendimento realizado e clicar em
   "Registrar sessão". Escrever tópicos e evolução, salvar o rascunho.
2. Tentar sair da tela com texto novo não salvo e ver o aviso.
3. Finalizar e conferir que as anotações em tópicos sumiram. Acrescentar um
   adendo.
4. Abrir o prontuário pelo detalhe do paciente; preencher demanda e objetivos.
5. Com outro rascunho aberto, tentar encerrar e ver a recusa; finalizar o
   rascunho, encerrar com motivo "Alta"; reabrir.
6. Entrar como secretária: o botão "Prontuário" não aparece, e abrir o endereço
   direto mostra a recusa.
7. Tela inicial, como psicólogo e como secretária.
8. Deixar o sistema parado por 30 minutos e ver a saída por inatividade. Para
   testar mais rápido, pôr o tempo em 2 minutos no `.env` e reiniciar o backend;
   depois voltar para 30.
9. Pelo pgAdmin, ver a tabela `sessao` e conferir que o texto está cifrado
   (ilegível). Bom print para o artigo.

## Pontos que precisam de decisão do Erick

1. Qualquer biblioteca nova, inclusive editor de texto rico.
2. Salvamento automático do rascunho. Hoje é manual, com aviso de saída.
3. Exportar ou imprimir o prontuário (a ação `exportar` existe na auditoria,
   mas não há rota).
4. Qualquer mudança no backend além da informação de sessão do agendamento e
   da renovação do token (DF4-6).
