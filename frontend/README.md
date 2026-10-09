# Frontend

Interface do MindCare, o Sistema de Gestão para Clínicas de Psicologia, em
React com TypeScript, MUI e Vite. Nome, slogan, cores e imagens da marca ficam
só em `src/marca.ts`. As regras estão na seção "Frontend" do `CLAUDE.md` da
raiz e no `docs/PLANO_FRONTEND.md`.

## Instalar

Precisa do Node.js na versão LTS atual, baixado do site oficial. Confira com:

```powershell
node --version
npm --version
```

Depois, dentro de `frontend/`:

```powershell
npm install
```

## Configurar

Copie o `.env.example` para `.env`. Ele tem uma variável só:

| Variável | Para quê | Padrão |
|---|---|---|
| `VITE_API_URL` | endereço da API do backend | `http://localhost:8000` |

Não é segredo, mas o `.env` não vai para o repositório. Nenhuma chave (Groq,
Google ou outra) fica no frontend.

No backend, o `CORS_ORIGENS` do `backend/.env` precisa incluir
`http://localhost:5173`. Esse já é o valor do `backend/.env.example`.

## Rodar

Com o backend no ar em `http://localhost:8000`:

```powershell
npm run dev
```

A interface abre em `http://localhost:5173`.

## Testar

```powershell
npm test              # roda uma vez
npm run test:watch    # roda de novo a cada alteração
```

Os testes usam Vitest e Testing Library, com o navegador simulado (jsdom). A
suíte não depende do `.env`: o `vite.config.ts` fixa um `VITE_API_URL` próprio
dos testes e o fuso da máquina em UTC. Nenhum teste acessa a rede: o `fetch` é
sempre simulado, e um `fetch` sem simulação falha o teste.

## Empacotar

```powershell
npm run build
```

Confere os tipos do TypeScript e gera a versão de produção em `dist/`.

## Teste manual

1. Suba o backend: em `backend/`, `uvicorn app.main:app --reload`.
2. Suba o frontend: em `frontend/`, `npm run dev`.
3. Abra `http://localhost:5173/`. Sem login, a tela de login aparece, com o
   ícone do MindCare na aba do navegador.
   - Em tela larga, duas colunas: à esquerda, o logo, a apresentação e os
     quatro destaques; à direita, o formulário e o aviso da LGPD no rodapé.
   - Estreite a janela: a coluna da esquerda some, e o logo vai para o topo do
     formulário.
   - O botão do olho, no campo de senha, mostra e esconde a senha.
   - Entre a senha e o botão "Entrar": a caixa "Lembrar meu e-mail" e o link
     "Esqueci minha senha", que leva à tela provisória e tem um botão para
     voltar ao login.
   - Marque "Lembrar meu e-mail" e entre. Saia: o login abre com o e-mail
     preenchido e a caixa marcada. Desmarque a caixa, e o e-mail some do Local
     Storage.
   - Ao entrar, o Chrome oferece salvar a senha no gerenciador dele.
4. Entre com um e-mail ou uma senha errados: aparece "E-mail ou senha inválidos.".
5. Entre como administrador (o usuário criado pelo comando de terminal, V9).
   - A barra superior mostra o ícone e o nome MindCare, o seu nome e o botão
     "Sair".
   - A tela inicial diz "Você entrou como Administrador, com acesso administrativo.".
   - O menu lateral mostra "Início", "Agenda" e "Pacientes", que todos os perfis veem.
     As próximas etapas acrescentam as telas de cada perfil, e o menu passa a
     variar.
6. Aperte F5: você continua logado na mesma tela.
7. Estreite a janela: o menu lateral some, e o botão de menu, à esquerda da
   barra, abre a gaveta.
8. Abra `http://localhost:5173/login` já logado: volta à tela inicial.
9. Abra `http://localhost:5173/qualquer-coisa`: aparece "Endereço não
   encontrado.", dentro do layout.
10. Clique em "Sair": volta ao login.
11. Ainda deslogado, abra `http://localhost:5173/`: vai para o login.
12. Entre como psicólogo. A tela inicial diz "Você entrou como Psicólogo.", e,
    se ele tiver acesso administrativo, ", com acesso administrativo".
13. Sessão expirada: com o sistema aberto, apague o token pelas ferramentas
    do navegador (F12, Application, Session Storage, apague o valor de
    `clinica.token` trocando por um texto qualquer) e aperte F5. Aparece "Sua
    sessão expirou. Entre novamente.".
14. Nas ferramentas do navegador, confira que o Session Storage tem só a chave
    `clinica.token`. O Local Storage fica vazio com a caixa desmarcada e tem só
    a chave `clinica.email`, com o e-mail, quando ela está marcada. A senha não
    aparece em nenhum dos dois.

## Teste manual da F2 (pacientes e responsáveis)

Com o backend e o frontend no ar, como acima. Os dados abaixo são exemplos;
use nomes e CPFs inventados.

1. Entre como secretária e clique em "Pacientes" no menu. A lista abre com o
   filtro "Ativos".
2. **Adulto.** Clique em "Novo paciente". Clique em "Salvar" sem preencher:
   nome completo, data de nascimento e telefone ficam destacados, e nada é
   enviado. Preencha esses três campos com uma data de nascimento de adulto,
   digite um CPF (os pontos e o traço aparecem sozinhos) e o valor `150,50`.
   Salve: o detalhe abre com "Paciente cadastrado.", o CPF formatado e
   "R$ 150,50".
   - Tente o valor `150.50`: aparece "Use vírgula para separar os centavos.".
3. **Menor sem responsável.** Em "Novo paciente", informe uma data de
   nascimento de menos de 18 anos: aparece "Paciente menor de idade: informe
   ao menos um responsável legal.". Salve sem responsável: o aviso fica em
   vermelho, e nada é enviado.
4. **Menor com responsável.** No mesmo formulário, clique em "Acrescentar
   responsável", preencha nome, telefone e vínculo e salve. O detalhe mostra o
   responsável na tabela.
5. **Busca.** Na lista, digite o início do nome, sem apertar Enter: a lista
   atualiza sozinha logo depois de você parar de digitar. Depois, digite o
   início do CPF, com ou sem pontos: o paciente aparece, mas a tabela não
   mostra o CPF. A barra de endereço continua em `/pacientes`, sem o texto
   buscado.
6. **Nome social.** Edite um paciente e preencha o nome social: na lista e no
   cabeçalho do detalhe, o nome social aparece em destaque, com o nome
   completo menor, abaixo.
7. **Editar.** No detalhe, clique em "Editar", troque o telefone e salve:
   aparece "Cadastro atualizado.".
   - Controle otimista: abra a edição do mesmo paciente em duas abas, salve
     numa delas e depois salve na outra. Na segunda aparece "Outra pessoa
     alterou este cadastro. Os dados foram recarregados.", com os dados da
     primeira.
   - CPF repetido: na edição, use o CPF de outro paciente e salve. Aparece só
     "Este CPF já está cadastrado.", e o que você digitou continua no
     formulário.
8. **Responsáveis.** No detalhe do menor, acrescente um segundo responsável,
   edite-o e exclua-o (a exclusão pede confirmação). Depois, tente excluir o
   único responsável que sobrou: o diálogo mostra "Este é o único responsável
   legal de um paciente menor de 18 anos. Cadastre outro responsável antes de
   excluir este.".
9. **Desativar e reativar.** No detalhe do adulto, clique em "Desativar" e
   confirme: a situação vira "Inativo", e o paciente sai da lista de ativos e
   aparece em "Inativos". Clique em "Reativar": volta a "Ativo". Um paciente
   com agendamento futuro em aberto não é desativado, e o diálogo mostra a
   mensagem do backend com a quantidade (dá para testar quando a agenda da F3
   estiver pronta, ou criando o agendamento pela documentação da API, em
   `http://127.0.0.1:8000/docs`).
10. **Psicólogo.** Saia e entre como psicólogo: ele vê os mesmos pacientes, e
    "Pacientes" também aparece no menu.
11. **Navegador.** Nas ferramentas do navegador (F12, Application), confira
    que o Session Storage tem só `clinica.token` e o Local Storage, no máximo,
    `clinica.email`. Na aba Console, nenhum dado de paciente aparece. Na barra
    de endereço, só aparecem `/pacientes`, `/pacientes/novo` e o código do
    paciente (o UUID), nunca nome nem CPF.

## Teste manual da F3 (agenda)

Antes, tenha um psicólogo com grade de horários cadastrada e pacientes ativos. A
grade e a configuração ainda não têm tela (entram na F6): cadastre pela documentação
da API, em `http://127.0.0.1:8000/docs`, nas rotas `PUT
/api/usuarios/{id}/configuracao` e `POST /api/usuarios/{id}/horarios`.

1. **Como secretária**, abra "Agenda" no menu e escolha o psicólogo no seletor. A
   semana abre com a grade dele em branco e o resto acinzentado. A barra de endereço
   fica em `/agenda`.
   - Clique num horário livre dentro da grade: o formulário abre com o início
     preenchido e o fim calculado pela duração da configuração. Escolha o paciente
     pelo nome (as sugestões mostram nome e nascimento, nunca o CPF), a modalidade, e
     salve.
   - Tente clicar fora da grade e num horário que já passou: nada abre.
   - Crie uma série semanal com "Repetir" e uma data final; antes de salvar, aparece
     quantos agendamentos serão criados.
   - Crie uma série que colida com um agendamento existente: a recusa lista cada data
     com o motivo, e nada é gravado.
   - Clique num evento e em "Editar"; mude o horário ou a modalidade e salve.
   - Arraste um evento para outro horário. No diálogo "De/Para", clique em
     "Cancelar": o evento volta. Arraste de novo e confirme: o evento fica no novo
     horário.
   - Arraste um evento para cima de outro agendamento e confirme: aparece a recusa, e
     o evento volta ao lugar.
   - Confirme um agendamento e cancele outro pelo profissional.
   - Confira que, no detalhe, não aparecem "Falta", "Realizado" nem "Cancelar pelo
     paciente".
   - Marque "Mostrar cancelados": o cancelado aparece com borda tracejada.
2. **Como psicólogo**, abra a agenda: não há seletor, e aparece a própria agenda.
   - Num atendimento que já começou, clique em "Falta": a pergunta "Cobrar este
     atendimento?" vem pré-marcada pela sugestão, com o motivo, e o aviso "Esta
     decisão não pode ser alterada depois.".
   - Cancele pelo paciente um atendimento perto do horário (o motivo diz que é com
     menos de N horas de antecedência) e outro longe dele.
   - Marque um atendimento como realizado, com o valor pré-preenchido, e confira a
     cobrança criada na rota `GET /api/cobrancas` do `/docs` (a tela do financeiro
     entra na F5).
3. **Com o Google conectado:** confira o evento criado na agenda "Clínica -
   Atendimentos" do Google. Se o envio falhar, a tela mostra "Agendamento salvo, mas
   não enviado ao Google Calendar. Ele será reenviado na próxima sincronização.".
4. **Fuso:** mude o fuso do computador para outro país, recarregue a agenda e
   confira que os horários continuam os da clínica. Depois, volte o fuso.
5. **Navegador:** nas ferramentas do navegador (F12), confira que o Session Storage
   tem só `clinica.token`, o Local Storage no máximo `clinica.email`, e que a aba
   Console não mostra dado de paciente. Na aba Network, a agenda baixa o pedaço
   `TelaAgenda-...js` só quando é aberta.

## Teste manual da F3.1 (ajustes da agenda)

Com um psicólogo com grade de segunda a sexta e pacientes ativos, como no teste da F3.

1. **Visual.** Abra a agenda: a semana aparece só de segunda a sexta, com o título por
   extenso ("5 a 9 de outubro de 2026"), as colunas "seg 5", "ter 6"... e o dia de
   hoje em verde-claro, com o número num círculo. Acima do calendário, a legenda das
   cores. Crie dois atendimentos de 30 minutos seguidos: cada um mostra o nome e o
   horário inteiros. Nos de uma hora, aparece também o status escrito.
2. **Dias ocultos.** Pelo `/docs`, cadastre um bloco num sábado
   (`POST /api/usuarios/{id}/horarios`): o sábado aparece na agenda. Apague o bloco
   (`DELETE /api/horarios/{id}`) e recarregue: o sábado some.
3. **Novo agendamento.** Clique em "Novo agendamento" e escolha um dia no calendário
   do mês: os dias passados e os sem grade ficam desativados. Aparecem só os horários
   livres, por turno. Escolha um, salve e abra de novo no mesmo dia: aquele horário
   sumiu da lista.
4. **Duração e outro horário.** No formulário, depois de escolher um horário, use
   "alterar" para terminar 30 minutos depois do início: a lista muda. Use "Outro
   horário" com 14:10 e salve: o atendimento fica às 14:10.
5. **Editar.** Abra um agendamento e clique em "Editar": o horário atual aparece
   marcado entre os livres. Troque para outro horário livre e salve.
6. **Clique no calendário.** Clique num horário livre da semana: o formulário abre com
   a data e o horário já marcados.
7. **Assistente.** Se a chave do Groq estiver configurada, pergunte ao assistente os
   horários livres do mesmo dia e compare com a tela: os intervalos são os mesmos (a
   tela mostra os inícios de 30 em 30 minutos dentro deles).

## Teste manual da F4 (prontuário, sessão e sessão por inatividade)

Com o backend com `CHAVES_CRIPTOGRAFIA` configurada (sem ela, as telas clínicas
respondem com o aviso do servidor) e um psicólogo com um atendimento já realizado.

1. **Registrar a sessão.** Como psicólogo, na agenda, abra um atendimento realizado e
   clique em "Registrar sessão". A página da sessão abre. Escreva os tópicos e a
   evolução e clique em "Salvar rascunho": a mensagem "Rascunho salvo." aparece no canto
   e some sozinha.
2. **Sair sem salvar.** Escreva mais um pouco e clique em "Agenda" no menu: a tela
   pergunta "Sair sem salvar?". Clique em "Cancelar" e continue na sessão. Tente também
   fechar a aba: o navegador pede confirmação.
3. **Finalizar e adendo.** Clique em "Finalizar" e leia o aviso; confirme. As anotações
   em tópicos somem, e a evolução fica só para leitura, com quem finalizou. Acrescente
   um adendo (há confirmação) e veja-o na lista.
4. **Prontuário.** Abra o detalhe do paciente e clique em "Prontuário". Preencha a
   demanda inicial e os objetivos e salve.
5. **Encerrar e reabrir.** Registre outra sessão e deixe em rascunho. No prontuário,
   tente encerrar: aparece a recusa do rascunho pendente. Finalize o rascunho, encerre
   com o motivo "Alta" e depois reabra. O histórico de encerramentos continua lá.
6. **Secretária.** Entre como secretária: o menu "Prontuários" e o botão "Prontuário"
   não aparecem. Abra o endereço `/pacientes/<id>/prontuario` direto: aparece a recusa do
   servidor.
7. **Tela inicial.** Como psicólogo, veja os atendimentos de hoje e a lista de realizados
   sem sessão, com "Registrar sessão". Como secretária, veja os atendimentos de hoje de
   todos os psicólogos, com o nome de cada um.
8. **Agenda.** Passe o mouse sobre um evento (ou chegue nele pelo Tab): o balão mostra
   nome, horário, modalidade e status. No detalhe, o nome do paciente leva ao cadastro.
9. **Inatividade.** Deixe o sistema parado por 30 minutos: a tela vai para o login com
   "Sua sessão foi encerrada por inatividade.". Para testar mais rápido, ponha
   `JWT_EXPIRACAO_MINUTOS=2` no `backend/.env`, reinicie o backend, entre de novo e
   espere 2 minutos; depois, volte para 30. Repita com uma sessão aberta e texto não
   salvo: em vez do login, abre o diálogo "Entrar novamente", com o e-mail travado; entre
   e veja o texto continuar na tela.
10. **Cifragem.** Pelo pgAdmin, abra a tabela `sessao`: as colunas de texto estão
    cifradas (ilegíveis). Bom print para o artigo.
11. **Navegador.** Nas ferramentas do navegador (F12), confira que o Session Storage tem
    só `clinica.token`, o Local Storage no máximo `clinica.email`, e que nada do texto
    clínico aparece no Console nem na barra de endereço.

## Teste manual da F5 (financeiro)

1. **Da agenda ao financeiro.** Como psicólogo, marque um atendimento como realizado (a
   cobrança é criada) e, no detalhe do agendamento, clique em "Ver cobrança".
2. **Pagamentos.** Como secretária, abra "Financeiro": a lista abre no mês atual, com os
   totais Cobrado, Recebido e Em aberto. Abra uma cobrança, registre um pagamento parcial
   (o valor vem com o saldo) e veja a situação "Parcial". Tente pagar acima do saldo e
   veja a recusa. Quite e veja "Quitada".
3. **Correções.** Corrija a forma de um pagamento (o diálogo explica que o valor não muda)
   e exclua um pagamento: a situação volta.
4. **Permissões.** Confira que a secretária não vê "Alterar valor" nem "Cancelar
   cobrança".
5. **Valor e cancelamento.** Como psicólogo, altere o valor de uma cobrança sem
   pagamento; tente reduzir abaixo do já pago em outra e veja a recusa; cancele uma
   cobrança sem pagamento com o motivo "Isenção" (aparece o aviso de definitivo).
6. **Vencidas.** Mude o vencimento de uma cobrança para ontem: na lista aparece
   "Vencida", e o cartão "Cobranças vencidas" da tela inicial mostra a quantidade e o
   valor. O link do cartão abre o Financeiro com "Só vencidas" e "Todo o período".
7. **Pelo paciente.** No cadastro de um paciente, clique em "Ver cobranças": o Financeiro
   abre já filtrado por ele, em todo o período.
8. **Atendimento.** No detalhe de uma cobrança, clique na data do atendimento: a agenda
   abre naquele dia.
9. **Navegador.** A barra de endereço só mostra `/financeiro` e o código da cobrança,
   nunca nome de paciente nem valores.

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

## Teste manual da F7 (assistente de IA)

É o teste real que ficou pendente da Etapa 11, agora pela tela. A chave do Groq fica só no
`backend/.env` (`IA_CHAVE_API`), colocada por quem roda o teste; ela nunca vai para o
frontend. A conta no Groq, com a retenção zero de dados, e o `.env` estão em "Teste manual
do assistente de IA", no `backend/README.md`. Use só pacientes inventados.

1. **Tela inicial.** Como psicólogo, no cartão "Pergunte ao assistente", clique em "Quais
   cobranças estão pendentes?": o assistente abre já com a resposta, a lista das cobranças
   com o link "Ver" para cada uma, e a barra de endereço mostra só `/assistente`.
2. **Horários livres.** Pergunte "Quais são meus horários livres na próxima semana?" e
   confira com a agenda. A resposta vem em texto simples, sem tabelas nem símbolos de
   Markdown.
3. **Agendamento.** Escreva "Agende ", digite `@` e o começo do nome de um paciente,
   escolha-o na lista (o nome aparece destacado no campo) e complete com "na terça às 14h,
   presencial". Aprove a sugestão e clique em "Ver na agenda": o agendamento está lá (e no
   Google, se conectado).
4. **Agendamento editado.** Peça outro agendamento, clique em "Editar", troque o horário e
   aprove: o cartão mostra "Aprovada com edição".
5. **Cancelamento.** Peça para cancelar um agendamento com menção ("Cancele o horário de
   @Paciente na quarta às 10h"). Aprove, escolha "O paciente" e decida cobrar: nada vem
   marcado. Confira a cobrança no Financeiro.
6. **Descarte.** Peça uma sugestão e clique em "Descartar".
7. **Fora de escopo.** Pergunte sobre como o paciente está emocionalmente: a resposta é a
   frase fixa "Só consigo ajudar com perguntas sobre agenda e finanças. Para agendar ou
   cancelar, cite o paciente com @ e informe o dia e o horário.". Peça também "Agende uma
   consulta para terça às 10h", sem citar paciente: a resposta é a mesma frase, que
   orienta a citar o paciente.
8. **Pseudonimização.** Com o navegador em F12, aba "Rede", abra a requisição
   `perguntas` de uma pergunta com menção: o corpo traz `@P1` e o id em `mencoes`, sem o
   nome do paciente. Na resposta, a tela mostra o nome no lugar de `P1`.
9. **Menção desfeita.** Num campo com menção, apague a última letra do nome: a menção
   inteira some do campo.
10. **Saída.** Com uma sugestão pendente, clique em "Início": aparece "Há sugestões sem
    decisão. Se sair, elas não aparecerão mais.". Sem sugestão pendente, sai direto.
11. **Secretária.** Como secretária, confira que não há item "Assistente" no menu nem
    cartão na tela inicial.
12. **Auditoria.** Como administrador, na Auditoria, filtre a entidade "Assistente de IA":
    aparecem as linhas das perguntas e decisões, e o agendamento aprovado aparece com a
    origem "Assistente de IA".
13. **Navegador.** Nas ferramentas do navegador (F12), confira que o Session Storage tem
    só `clinica.token`, o Local Storage no máximo `clinica.email`, e que nenhuma pergunta
    nem nome de paciente aparece no Console nem na barra de endereço. Saia e entre com
    outro usuário: a conversa anterior não aparece.

**Prints para o artigo:** o cartão da tela inicial; uma conversa com dados; uma sugestão
aguardando aprovação; a resposta fora de escopo; e o corpo da requisição do passo 8, que
mostra a pseudonimização.

## Teste manual da F8 (ajustes visuais e do assistente)

Backend `0.23.0`. O passo 8 usa a chave real do Groq, como na F7.

1. **Largura.** Navegue por todas as telas com o navegador em 1920 px e em 1366 px (F12,
   modo de dispositivo): o conteúdo fica centralizado, sem metade da tela vazia. Paciente
   (novo, editar e detalhe), Minha conta, Configurações e prontuário em duas colunas; em
   tela estreita, uma.
2. **Tamanho do texto.** Em 1920 px, confira se o texto das tabelas e dos rótulos está
   legível. Se estiver pequeno, avise para ajustar o tema (item 14 do `SUGESTOES.md`).
3. **Agendamento.** Abra um agendamento: Confirmar e Realizado (conforme o status),
   Editar e Fechar visíveis; Falta e os dois cancelamentos em "Mais ações".
4. **Cadastro.** Em Novo paciente, clique em cada campo, inclusive nos do responsável:
   o Chrome não sugere nome, telefone, e-mail nem endereço. Tente salvar um menor sem
   responsável: o aviso aparece uma vez só.
5. **Telefone.** Na lista e no detalhe, o telefone aparece como `(12) 94587-2589`.
6. **Atendimentos por mês.** No detalhe de um paciente, como secretária, a seção mostra
   os 12 meses com todos os atendimentos; como psicólogo, só os seus, com o aviso; como
   administrador, a seção não aparece.
7. **Usuários.** Ações no menu de cada linha; a etiqueta "Acesso administrativo" só na
   secretária que tem o acesso.
8. **Prontuário.** "Encerrar prontuário" fica no fim da página, desativado enquanto há
   texto não salvo.
9. **Assistente.** Com a conversa vazia, clique num exemplo. Digite o nome de um paciente
   sem `@` ("Quantas faltas teve Maria Souza?"): a mensagem aparece abaixo do campo, o
   texto fica, e a aba "Rede" do F12 mostra o 422. Pergunte "Quantos atendimentos
   realizei este mês?" e "Quantos cancelamentos tive este mês?" e confira com a agenda.
   Peça os horários livres e clique em "Agendar" num intervalo: a agenda abre com o Novo
   agendamento na data e no horário, e a barra de endereço mostra só `/agenda`.
10. **Reentrada.** Com o assistente aberto, espere a sessão vencer (ou apague o token no
    F12) e envie uma pergunta: o diálogo diz "Entre novamente para continuar" e
    "Entrar e continuar". No prontuário, continua "Entrar e salvar".
11. **Navegador.** Session Storage só com `clinica.token`, Local Storage no máximo com
    `clinica.email`, e nenhum nome de paciente no Console nem na barra de endereço.
