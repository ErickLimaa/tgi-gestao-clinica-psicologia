# Etapa F6: Configurações, horários, Google, usuários e auditoria

Objetivo: as telas de administração do sistema, usando as rotas das Etapas 3,
4, 9 e 10. Com elas, nada mais precisa ser feito pelo `/docs`: o psicólogo
configura o atendimento, a grade de horários e o Google pela tela, e quem tem
acesso administrativo cuida dos usuários e consulta a auditoria.

Leia antes o `CLAUDE.md`, o `docs/PLANO_FRONTEND.md` e, no `PLANO_BACKEND.md`
ou nos documentos das etapas, as regras de usuários (Etapa 3), configuração e
horários (D-E4-1 a D-E4-11, V6), auditoria (Etapa 9) e Google (Etapa 10). As
regras da seção 3 do plano do frontend valem integralmente.

## Bibliotecas

**Nenhuma biblioteca nova.**

## Backend

Duas mudanças. A primeira, prevista desde a Etapa 10: **o retorno do Google
(`/api/integracoes/google/callback`) passa a redirecionar para a tela de
configurações**, em vez de devolver JSON. Proponha no plano:

- o endereço de destino, com base no `FRONTEND_URL`, levando só o resultado
  (conectado ou erro, e quantos agendamentos foram enviados) no fragmento
  (`#`), que não vai aos logs do servidor; nunca token, código ou `state`;
- o que acontece quando o usuário recusa a autorização no Google ou o `state`
  é inválido ou vencido;
- os testes ajustados.

**Senha provisória (DF6-3), com mudança no banco aprovada pelo Erick:**

- **Migração `002`**, sem alterar o `001`: coluna `senha_provisoria boolean NOT
  NULL DEFAULT false` em `usuario`. Usuários existentes ficam com `false`. O
  banco de testes e o README passam a aplicar o `001` e o `002`. Atualizar a
  documentação do modelo (DER e resumo do banco) com a coluna nova.
- **Quando vira `true`:** criação de usuário pelo administrador e redefinição
  de senha pelo administrador (`POST /api/usuarios/{id}/senha`).
- **Quando vira `false`:** troca da própria senha (`POST /api/usuarios/eu/senha`)
  e redefinição pelo "Esqueci minha senha", porque nos dois casos a senha foi
  escolhida pela própria pessoa. O primeiro administrador, criado pelo script,
  nasce com `false`.
- **O login, a renovação e `GET /api/usuarios/eu` devolvem `senha_provisoria`.**
- **O bloqueio é do backend, não só da tela:** enquanto `senha_provisoria` for
  verdadeira, toda rota autenticada responde 403 com "Troque a senha provisória
  para continuar.", exceto `GET /api/usuarios/eu`, `POST /api/usuarios/eu/senha`
  e `POST /api/auth/renovar`. Proponha no plano onde fica essa checagem (por
  exemplo, na dependência do usuário logado, com uma lista de exceções) e como a
  tela diferencia esse 403 dos outros.
- Testes: as transições da coluna em cada caso; uma rota comum dá 403 com senha
  provisória e funciona depois da troca; as três exceções funcionam; a migração
  aplicada sobre um banco com usuários existentes.

Confira também, antes do plano: o corpo de criação e edição de usuário (como a
senha inicial é definida), se existe trava para o administrador desativar a si
mesmo ou tirar o próprio acesso administrativo, o formato de
`GET /api/integracoes/google` e o formato e os filtros de `GET /api/auditoria`.
Qualquer outra mudança no backend é proposta no plano.

## O que o backend já garante

A tela não reimplementa, só ajuda e mostra o `detalhe`: permissões por perfil e
`acesso_administrativo` (V6), configuração criada junto com o psicólogo
(D-E4-2), blocos sem sobreposição e encostados aceitos (D-E4-1), hora final
maior que a inicial, regra de senha, e-mail e CRP sem repetição, CRP só para
psicólogo, auditoria sem escrita, paginação por cursor, token do Google nunca
exposto, controle otimista.

## Decisões desta etapa (aprovar antes de enviar)

**DF6-1. Quatro telas novas e o menu.**
- **Minha conta** (todos os perfis, no menu do nome, no topo): nome, e-mail e
  perfil, e a troca da própria senha.
- **Configurações** (psicólogo; e quem tem acesso administrativo, para qualquer
  psicólogo, escolhido num seletor): atendimento, grade de horários e Google.
  A secretária não vê.
- **Usuários** (acesso administrativo).
- **Auditoria** (acesso administrativo).

**DF6-2. Grade de horários visual.** Os sete dias da semana, cada um com seus
blocos (por exemplo "08:00 às 12:00") e um botão para acrescentar. Clicar num
bloco permite editar ou excluir (com confirmação). A grade é a mesma que a
agenda usa para os horários livres e os dias ocultos, então a tela avisa: "Os
agendamentos já marcados não mudam; a grade vale para os próximos.".

**DF6-3. Senha provisória com troca obrigatória no primeiro acesso**
(decisão do Erick, 08/10/2026; aprovada a mudança no banco). O administrador
cria o usuário com uma senha provisória e a entrega como a clínica preferir. No
primeiro login, a pessoa só consegue usar o sistema depois de criar a própria
senha. O mesmo vale quando o administrador redefine a senha de alguém. O
sistema não envia senha por e-mail. Detalhes na seção "Backend".

**DF6-4. Google pela tela.** Mostra se está conectado e desde quando, e
quantos agendamentos estão pendentes de envio, se a rota informar. Botões:
"Conectar ao Google Calendar" (abre a autorização do Google na mesma aba),
"Reenviar pendentes" e "Desconectar" (com confirmação). Ao voltar do Google, a
tela mostra o resultado e limpa o fragmento do endereço.

**DF6-5. Auditoria sem repetir leituras.** Cada consulta grava uma linha
`visualizar` na própria auditoria (D-E9-1). A tela consulta ao abrir, ao mudar
filtros e no "Carregar mais" (cursor `proximo`), nunca em intervalos. Ações,
entidades e origens aparecem com rótulos em português.

## Telas

### Primeiro acesso (DF6-3)

- Logo depois do login com senha provisória, a tela "Crie sua senha" aparece no
  lugar de todo o sistema, sem menu: senha provisória, nova senha e
  confirmação, com as regras visíveis. A senha provisória é pedida de novo, e
  não guardada desde o login.
- Depois da troca, a pessoa entra normalmente, com a mensagem "Senha criada.".
- "Sair" continua disponível nessa tela.

### Minha conta

- Dados do usuário, só leitura.
- Trocar senha: senha atual, nova e confirmação, com as regras visíveis e o
  botão de mostrar a senha (componentes da F1). Sucesso no Snackbar.

### Configurações

- **Atendimento:** duração da sessão (minutos), antecedência para cancelamento
  (horas), "Cobrar falta" e "Cobrar cancelamento tardio". Salvar envia o
  `atualizado_em`; 409 segue a DF2-5. Uma frase explica o efeito: "Usadas na
  sugestão de cobrança da falta e do cancelamento pelo paciente.".
- **Horários:** a grade da DF6-2. Sobreposição (409) e hora inválida (422)
  mostram o `detalhe`.
- **Google Calendar:** a DF6-4. Aparece só quando o psicólogo vê a própria
  configuração, porque a integração é do psicólogo logado.

### Usuários

- Lista com filtros de situação (ativos, inativos, todos) e perfil; colunas:
  nome, e-mail, perfil, acesso administrativo e situação.
- Criar e editar em diálogo: nome, e-mail, perfil, CRP (só para psicólogo,
  aparece e some conforme o perfil), acesso administrativo (sempre marcado e
  travado para o perfil administrador) e, só na criação, a senha provisória,
  com as regras visíveis e o aviso "A pessoa vai criar a própria senha no
  primeiro acesso.".
- Na lista, uma marca "Senha provisória" para quem ainda não trocou.
- Desativar e reativar com confirmação; "Redefinir senha" em diálogo.
- Se o backend não impedir que alguém desative a si mesmo ou tire o próprio
  acesso administrativo, a tela esconde essas ações para o próprio usuário e o
  plano registra isso como ponto para o backend.

### Auditoria

- Filtros: usuário, ação, entidade, origem e período.
- Colunas: data e hora, usuário (nome ou "Tentativa de login" quando `null`),
  ação, entidade, identificador do registro (abreviado) e origem. O IP fica no
  detalhe da linha ou num balão.
- "Carregar mais" enquanto houver `proximo`.
- Nenhum nome de paciente aparece, porque o backend não devolve.

## Tela inicial

Para o psicólogo sem grade de horários cadastrada, um aviso com link: "Cadastre
seus horários de atendimento para usar a agenda.".

## Testes

Com a API simulada.

**Menu e permissões:** Configurações para psicólogo e acesso administrativo, não
para a secretária; Usuários e Auditoria só para acesso administrativo; Minha
conta para todos; o seletor de psicólogo só para acesso administrativo; o
Google só na própria configuração.

**Minha conta:** senhas diferentes não são enviadas; erro de senha atual
mostra o `detalhe`.

**Configurações:** atendimento envia os quatro campos e o `atualizado_em`;
grade agrupada por dia; acrescentar, editar e excluir bloco com os corpos
certos; 409 de sobreposição mostra o `detalhe`.

**Google:** estados conectado e desconectado; conectar usa a URL devolvida pela
API; o retorno com resultado no fragmento mostra a mensagem e limpa o endereço;
desconectar pede confirmação.

**Primeiro acesso:** login com senha provisória mostra só a tela "Crie sua
senha"; nenhuma outra tela abre; depois da troca, o sistema abre normalmente;
o 403 de senha provisória leva a essa tela.

**Usuários:** CRP aparece só para psicólogo; acesso administrativo travado para
administrador; senha inicial com regras; desativar pede confirmação; ações
sobre si mesmo conforme a regra do backend.

**Auditoria:** filtros chegam à API com os valores certos; "Carregar mais" usa o
`proximo` e acrescenta linhas sem repetir; sem `proximo`, o botão some; uma
consulta por ação do usuário; rótulos em português.

**Backend:** o callback redireciona nos casos de sucesso, recusa no Google e
`state` inválido, sem token nem código no endereço de destino.

**Segurança:** depois de navegar pelas telas novas, o `sessionStorage` contém só
o token, o `localStorage` no máximo o `clinica.email`, e nenhuma senha vai para o
`console` nem para o endereço.

Ao terminar, rode a suíte do backend, `npm test` e `npm run build`, e informe
os resultados. Não faça commit.

## Documentação

- `docs/PLANO_FRONTEND.md`: marcar a F6 e registrar DF6-1 a DF6-5.
- `frontend/README.md` e `backend/README.md`: o teste manual abaixo, inclusive
  o Google pela tela.

## Teste manual, feito pelo Erick

1. Como psicólogo: abrir Configurações, mudar a duração da sessão, cadastrar e
   apagar um bloco de horário e ver a agenda mudar; tentar um bloco sobreposto
   e ver a recusa.
2. Conectar o Google pela tela, voltar ao sistema, ver "Conectado"; criar um
   agendamento e conferir no Google; desconectar.
3. Trocar a própria senha em Minha conta, sair e entrar com a nova.
4. Como administrador: criar uma secretária com senha provisória, entrar com
   ela e ver a tela "Crie sua senha"; criar a senha e usar o sistema; pelo
   `/docs`, com o token dela antes da troca, confirmar que uma rota comum dava
   403; voltar como administrador e desativá-la; tentar entrar de novo e ver a recusa; reativar.
5. Abrir a Auditoria, filtrar por usuário e por ação, usar "Carregar mais" e
   conferir que as ações dos passos anteriores aparecem.
6. Como secretária: conferir que Configurações, Usuários e Auditoria não
   aparecem no menu.

## Pontos que precisam de decisão do Erick

1. Qualquer biblioteca nova.
2. Qualquer mudança no backend além do callback do Google e da senha
   provisória.
3. Validade máxima para a senha provisória (hoje ela não vence).
4. Exportar a auditoria.
