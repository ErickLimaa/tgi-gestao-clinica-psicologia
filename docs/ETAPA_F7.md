# Etapa F7: Assistente de IA

Objetivo: a tela do assistente, usando as rotas da Etapa 11, com menção `@`,
aprovação de sugestões e um atalho na tela inicial. É a última etapa do
frontend.

Leia antes o `CLAUDE.md`, o `docs/PLANO_FRONTEND.md` e, no `PLANO_BACKEND.md`
ou no documento da Etapa 11, as decisões D-E11-1 a D-E11-4, a pseudonimização,
o fluxo de uma pergunta, a aprovação e as decisões complementares do plano. As
regras da seção 3 do plano do frontend valem integralmente, em especial as
regras 5 (permissões só como conveniência), 6 (dado sensível fora do navegador)
e 7 (nenhum segredo no frontend).

## Bibliotecas

**Nenhuma biblioteca nova.** Sem biblioteca de chat, de menção ou de Markdown.
A menção usa o `Autocomplete` ou o `Popper` do MUI com o `CampoBuscaPaciente`
da F3 como base, e a resposta da IA aparece como texto simples.

## Backend

**Nenhuma mudança esperada.** Confira no código, antes do plano:

1. o corpo e a resposta de `POST /api/ia/perguntas` (`texto`, `mencoes`,
   `interacao_id`, `resultado`, `texto`, `dados`, `sugestao`) e o formato de
   `dados` em cada uma das sete funções;
2. o corpo de `POST /api/ia/sugestoes/{id}/aprovar` para agendamento e para
   cancelamento (`origem`, `cobrar`) e de `.../descartar`;
3. as mensagens de 403, 409 (proposta vencida, sugestão já decidida, horário
   ocupado), 422 (pergunta acima de 500 caracteres, token inválido) e 503
   (sem chave ou Groq fora do ar);
4. se a instrução de sistema pede resposta em texto simples. O `gpt-oss-120b`
   costuma responder com tabelas e marcações de Markdown, que ficariam
   estranhas na tela. Se a instrução não pedir, proponha acrescentar uma frase
   ("responda em texto simples, curto, sem tabelas nem Markdown"), com teste;
5. se `dados` traz os ids necessários para os links (por exemplo, o id da
   cobrança em `cobrancas_pendentes`).

Se faltar algo, proponha a menor mudança possível no plano, sem nenhum dado de
paciente a mais indo para o modelo.

## O que o backend já garante

A tela não reimplementa, só ajuda e mostra o `detalhe`: só o psicólogo usa
(secretária e administrador recebem 403), cada pergunta é independente, nenhum
texto da conversa é gravado, no máximo uma função por pergunta, resposta fixa
fora de escopo, limite de 500 caracteres, proposta assinada com validade de 1
hora, aprovação pelo mesmo serviço da agenda, a IA nunca decide cobrança,
auditoria com origem `assistente_ia` e bloqueio contra aprovação dupla.

## Decisões desta etapa (aprovadas pelo Erick em 08/10/2026)

**DF7-1. Tela "Assistente" (`/assistente`).** Item "Assistente" no menu, depois
de "Financeiro", só para o perfil psicólogo (inclusive com acesso
administrativo). Secretária e administrador não veem o item nem a tela.
- Campo de pergunta embaixo, com contador de até 500 caracteres, e as
  respostas em cartões acima, da mais antiga para a mais nova, rolando até a
  última.
- **A conversa vive só na memória da tela.** Nada vai para `sessionStorage`,
  `localStorage`, endereço, `console` ou cache entre telas. Ao sair da tela,
  sair do sistema ou trocar de usuário, ela some. Isso segue a regra da Etapa
  11 de não guardar texto da conversa e evita guardar no navegador nomes de
  pacientes que aparecem nas respostas.
- Botão "Limpar conversa".
- Um texto curto no topo: "O assistente responde sobre agenda e finanças. Ele
  não acessa prontuários nem sessões.".

**DF7-2. Cartão "Pergunte ao assistente" na tela inicial.** Só para o
psicólogo. Um campo de pergunta e três atalhos:
- "Quais são meus horários livres nesta semana?"
- "Quais cobranças estão pendentes?"
- "Como está o financeiro deste mês?"

Ao enviar ou clicar num atalho, a tela abre o `/assistente` com a pergunta já
enviada. A pergunta vai pelo estado da navegação, nunca pelo endereço, e sai do
histórico assim que lida, como na F5. **A tela inicial não chama a IA sozinha**:
só quando o psicólogo envia ou clica, para não gastar a cota do Groq (1.000
perguntas por dia no plano gratuito) nem criar uma interação e uma auditoria a
cada entrada.

**DF7-3. Menção `@` e pseudonimização.**
- Ao digitar `@`, abre a lista de pacientes ativos (a mesma busca da F3).
  Escolhido o paciente, o psicólogo vê o nome dele no campo, destacado como
  menção.
- **Na requisição, o nome nunca vai.** O texto enviado leva só os marcadores
  (`@P1`, `@P2`) e o mapa `mencoes` com os ids. Proponha no plano como manter
  o nome visível na tela e trocar pelo marcador no envio.
- Se o psicólogo alterar à mão o texto de uma menção, ela deixa de ser menção e
  sai do mapa. O plano diz como isso é tratado.
- Abaixo do campo, um aviso fixo: "Use @ para citar um paciente. Nomes
  digitados sem @ são enviados ao serviço de IA.". É a limitação conhecida da
  Etapa 11, agora visível para quem usa.

**DF7-4. Exibição das respostas.**
- O texto da IA aparece **como texto simples**, com quebras de linha, nunca
  interpretado como HTML ou Markdown.
- Os marcadores na resposta (`P1`, `@P1`) aparecem com o nome do paciente,
  usando o mapa que a própria tela montou para aquela pergunta.
- Os `dados` aparecem abaixo do texto, de forma simples, conforme a função:
  totais (dinheiro com o utilitário da F1 e somas em centavos da DF5-2),
  contagens por situação, lista de horários livres e lista de cobranças
  pendentes com link para `/financeiro/:id`, se o backend trouxer o id.
- Resposta fora de escopo aparece em estilo neutro, com a frase fixa do
  backend.
- Datas e horários no fuso da clínica (DF3-1) e no formato brasileiro.

**DF7-5. Sugestões.** Quando a resposta traz `sugestao`, o cartão mostra a
proposta (paciente, data, horário e modalidade; no cancelamento, o
agendamento encontrado) e três botões: **Aprovar** (cheio), **Editar**
(contorno) e **Descartar** (texto).
- **Editar agendamento:** diálogo com os mesmos campos de data e horário da F3
  (paciente, início e modalidade). Aprovar depois de editar envia os dados
  editados, e o backend grava `aprovado_com_edicao`.
- **Cancelamento:** ao aprovar, a tela pede a origem (pelo paciente ou pelo
  profissional) e, se for pelo paciente, a decisão de cobrança com a sugestão,
  **reaproveitando o diálogo de cancelamento da F3**. A IA nunca decide
  cobrança, e a tela não marca nada por padrão.
- **Estados do cartão:** Pendente, Aprovada (com link "Ver na agenda", abrindo
  a agenda naquele dia pelo estado da navegação), Aprovada com edição e
  Descartada. Depois de decidida, a sugestão não tem mais botões.
- **Erros:** 409 de proposta vencida mostra "Esta sugestão venceu. Faça a
  pergunta de novo." e deixa só o Descartar; 409 de horário ocupado mostra o
  `detalhe` e a sugestão continua pendente; 409 de sugestão já decidida mostra
  o `detalhe` e tira os botões.

**DF7-6. Aviso ao sair com sugestão pendente.** Se houver sugestão pendente na
conversa, sair da tela pede confirmação ("Há sugestões sem decisão. Se sair,
elas não aparecerão mais."), com o mesmo `useBlocker` da F4. Sem sugestão
pendente, sai sem perguntar.

**DF7-7. Espera e falhas.**
- Enquanto a pergunta é processada (até duas chamadas ao Groq, de até 20
  segundos cada), o botão de enviar fica desativado e o cartão mostra
  "Consultando...". Confira se a camada de acesso à API tem tempo limite menor
  que isso; se tiver, proponha um valor maior só para essa rota.
- 503: "O assistente está indisponível no momento. Tente de novo em alguns
  minutos." no cartão da pergunta, com botão "Tentar de novo".
- A pergunta enviada aparece no cartão mesmo quando dá erro, para o psicólogo
  não precisar digitar de novo.
- Na reentrada depois de um 401 (F1), a conversa continua na tela.

## Layout

Esta tela já segue os padrões que a etapa de ajustes visuais (F8) vai aplicar
às outras:
- o conteúdo usa a largura útil da página, até cerca de 1200 px, sem deixar
  metade da tela vazia;
- botão principal cheio, secundário com contorno e ação destrutiva em texto
  vermelho, separada das outras;
- os cartões da conversa têm largura confortável para leitura, e o campo de
  pergunta fica fixo embaixo.

## Testes

Com a API simulada.

**Menu e permissões:** item e tela só para psicólogo, inclusive com acesso
administrativo; secretária e administrador sem item e sem cartão na tela
inicial; o 403 mostra o `detalhe`.

**Menção (DF7-3):** escolher um paciente põe o nome na tela e o marcador na
requisição; **o corpo enviado nunca contém o nome, o CPF, o telefone nem o
e-mail do paciente mencionado**; duas menções viram `P1` e `P2`; menção
alterada à mão sai do mapa; o aviso sobre nomes sem `@` aparece.

**Respostas (DF7-4):** texto com `<b>` e `<script>` aparece como texto, sem
virar HTML; marcadores trocados pelo nome; dados de cada função mostrados;
dinheiro sem ponto flutuante; fora de escopo em estilo neutro.

**Sugestões (DF7-5):** aprovar sem edição envia a proposta original e o token;
editar envia os dados alterados; cancelamento pelo paciente pede a decisão de
cobrança e não envia sem ela; cancelamento pelo profissional não pede cobrança;
descartar chama a rota certa; cada 409 tem a mensagem e o estado certos; depois
de decidida, sem botões.

**Tela inicial (DF7-2):** os atalhos levam ao assistente com a pergunta já
enviada; abrir a tela inicial **não** chama a rota da IA; a pergunta não vai
para o endereço.

**Espera e falhas (DF7-7):** botão desativado durante a espera; 503 com
"Tentar de novo"; pergunta acima de 500 caracteres bloqueada pelo contador.

**Saída (DF7-6):** sair com sugestão pendente pede confirmação; sem pendente,
não pede.

**Segurança:** depois de uma conversa com menções e sugestões, o
`sessionStorage` contém só o token, o `localStorage` no máximo o
`clinica.email`, e nem o texto das perguntas nem nomes de pacientes aparecem no
endereço ou no `console`; depois de sair e entrar com outro usuário, a conversa
anterior não aparece.

Ao terminar, rode `npm test` e `npm run build` (e a suíte do backend, se ele
mudar) e informe os resultados. Não faça commit.

## Documentação

- `docs/PLANO_FRONTEND.md`: marcar a F7 e registrar DF7-1 a DF7-7.
- `frontend/README.md`: o teste manual abaixo.
- `backend/README.md`: conferir se o passo a passo do teste real com o Groq
  ainda vale, agora pela tela.

## Teste manual, feito pelo Erick, com a chave real

É o teste real que ficou pendente da Etapa 11. A chave do Groq fica só no
`.env` do backend (`IA_CHAVE_API`), colocada pelo próprio Erick. Ela nunca vai
para o agent nem para conversa nenhuma.

1. Como psicólogo, na tela inicial, clicar em "Quais cobranças estão
   pendentes?" e conferir que o assistente abre com a resposta.
2. Perguntar "Quais são meus horários livres na próxima semana?" e conferir com
   a agenda.
3. Pedir um agendamento com menção ("Agende @Paciente na terça às 14h,
   presencial"), aprovar e conferir na agenda (e no Google, se conectado).
4. Pedir outro agendamento, editar o horário e aprovar.
5. Pedir um cancelamento, aprovar como cancelamento pelo paciente com cobrança
   e conferir no Financeiro.
6. Pedir uma sugestão e descartar.
7. Fazer uma pergunta fora de escopo (por exemplo, sobre como o paciente está
   emocionalmente) e conferir a resposta fixa.
8. Com o navegador em F12, aba "Rede", abrir a requisição de uma pergunta com
   menção e conferir que o corpo traz `@P1` e o id, sem o nome do paciente.
9. Sair da tela com uma sugestão pendente e ver o aviso.
10. Como secretária, conferir que não há item "Assistente" nem cartão na tela
    inicial.
11. Como administrador, na Auditoria, conferir as linhas de `interacao_ia` e o
    agendamento com origem `assistente_ia`.

**Prints para o artigo:** o cartão da tela inicial; uma conversa com dados; uma
sugestão aguardando aprovação; a resposta fora de escopo; e o corpo da
requisição do passo 8, que mostra a pseudonimização. Use só pacientes
inventados.

## Pontos que precisam de decisão do Erick

1. Qualquer mudança no backend, inclusive a frase de texto simples do item 4.
2. Qualquer biblioteca nova.
3. Guardar a conversa em qualquer lugar, mesmo temporariamente.
4. Uso do assistente pela secretária (a V11 diz que só o psicólogo usa).
5. Funções novas para a IA.
