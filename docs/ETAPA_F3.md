# Etapa F3: Agenda

Objetivo: a tela de agenda, com calendário, criação e edição de agendamentos,
séries recorrentes, confirmação, cancelamento, falta e realizado, inclusive a
decisão de cobrança. Usa as rotas das Etapas 6, 8 e 10, já prontas e testadas.
Também divide o pacote do frontend por tela.

Leia antes o `CLAUDE.md`, o `docs/PLANO_FRONTEND.md` (inclusive a seção 9, da
F2) e, no `PLANO_BACKEND.md` ou nos documentos das etapas, as regras da agenda
(Etapa 6), as transições com cobrança e a sugestão (Etapa 8) e o campo `google`
das respostas (Etapa 10). As regras da seção 3 do plano do frontend valem
integralmente.

## Bibliotecas

Entra o FullCalendar, aprovado na F-3, só com as visões gratuitas (licença MIT):

- `@fullcalendar/react`, `@fullcalendar/core`, `@fullcalendar/daygrid`,
  `@fullcalendar/timegrid` e `@fullcalendar/interaction`;
- o idioma português vem do próprio `@fullcalendar/core`.

**Nenhuma outra.** Em especial, não entram os plugins de fuso do FullCalendar
(`@fullcalendar/luxon` ou `@fullcalendar/moment-timezone`) nem as visões pagas.
Ver a DF3-1.

## Backend

**Nenhuma mudança esperada.** Antes do plano, confira no código:

1. se a listagem de agendamentos devolve o nome do paciente (e o nome social) e
   o nome do psicólogo, ou só os ids;
2. se existe uma rota que a **secretária** possa usar para listar os psicólogos
   ativos (id e nome). Se só o administrativo lista usuários, proponha no plano
   uma rota pequena de leitura, com teste no backend;
3. o formato exato da recusa da série recorrente (D-E6-2), que lista cada data
   com problema e o motivo;
4. o corpo e a resposta de `realizado`, `falta`, `cancelar` e
   `GET /api/agendamentos/{id}/sugestao-cobranca`;
5. o formato do campo `google` nas respostas das operações da agenda.

Qualquer mudança no backend é proposta no plano antes de ser feita.

## O que o backend já garante

A tela não reimplementa estas regras, só ajuda o usuário e mostra o `detalhe`:
sobreposição (o banco recusa), agendamento fora da grade (D-E6-1), início no
passado e realizado ou falta antes do início (D-E6-4), série tudo ou nada
(D-E6-2), paciente inativo, permissões por perfil (V8 e D-E6-5), prontuário
encerrado (V4), decisão de cobrança obrigatória e definitiva (V1), valor da
cobrança (D-E8-1) e controle otimista por `atualizado_em`.

## Decisões desta etapa (aprovar antes de enviar)

**DF3-1. Fuso sem plugin.** O FullCalendar só converte fusos com nome, como
`America/Sao_Paulo`, usando um plugin com outra biblioteca de datas. Para não
trazer biblioteca nova, a tela converte com o `dayjs`, que já está no projeto:
os horários da API viram "hora de relógio" de São Paulo antes de ir para o
calendário, e o calendário trabalha sem fuso. No caminho de volta, a hora de
relógio escolhida é interpretada no fuso da clínica e enviada à API com o
deslocamento. Assim a agenda mostra o horário da clínica mesmo num computador
com outro fuso. As duas funções de conversão ficam isoladas e testadas.

**DF3-2. Uma agenda por vez.** O calendário mostra a agenda de um psicólogo. O
psicólogo vê a própria. A secretária e o administrador escolhem o psicólogo num
seletor acima do calendário, e a escolha fica só no estado da tela. Mostrar
vários psicólogos misturados confundiria a grade e as cores.

**DF3-3. Remarcar arrastando, com confirmação.** (Decisão do Erick,
06/10/2026.) O evento pode ser arrastado para outro horário ou outro dia. Ao
soltar, um diálogo mostra "De" e "Para" (data e horário) e pede confirmação;
só então a tela envia o `PATCH` com início, fim e `atualizado_em`. Cancelar o
diálogo, ou qualquer erro da API, devolve o evento ao lugar original. A duração
é mantida; mudar a duração é pelo botão "Editar" (sem redimensionar o evento
puxando a borda). Arrastar só vale para quem pode editar aquele agendamento,
em `agendado` ou `confirmado`, e para eventos no futuro; nos outros, o evento
fica fixo. Soltar fora da grade ou no passado é impedido pelo calendário, como
ajuda; quem recusa de fato é o backend.

**DF3-4. Cancelados escondidos por padrão.** Um agendamento cancelado não ocupa
o horário e poluiria a semana. Uma caixa "Mostrar cancelados" os exibe.

**DF3-5. Divisão do pacote por tela.** Cada tela passa a ser carregada só
quando é aberta (`React.lazy` e `Suspense`, do próprio React). O FullCalendar
fica só no pedaço da agenda. Meta: nenhum pedaço acima de 500 kB e o aviso do
Vite eliminado. Sem biblioteca nova.

## Tela `/agenda`

Entrada "Agenda" no menu para psicólogo, secretária e administrador (D-E6-5).

### Calendário

- Visões: **semana** (padrão), dia e mês. Em tela estreita, abre no dia.
- Português, semana começando na segunda, horário em 24 horas.
- A **grade de atendimento** do psicólogo (`GET /api/usuarios/{id}/horarios`)
  aparece como horário de expediente; fora dela, o fundo fica acinzentado. A
  faixa de horas visível vai do início do primeiro bloco ao fim do último, com
  margem de uma hora. Sem grade cadastrada, mostra das 07h às 21h e um aviso
  "Este psicólogo não tem horários de atendimento cadastrados.".
- Ao mudar de período ou de psicólogo, a tela busca os agendamentos daquele
  intervalo (`de` e `ate`) e daquele psicólogo, cancelando a busca anterior.
- **Evento:** nome do paciente (nome social em destaque, como na DF2-4), o
  horário e um ícone da modalidade (presencial ou online).
- **Status:** cada um com cor própria, sempre acompanhada do texto do status no
  detalhe e no rótulo acessível do evento, porque cor sozinha não basta para
  quem não distingue cores. Rótulos: Agendado, Confirmado, Realizado, Falta,
  Cancelado pelo paciente, Cancelado pelo profissional.
- Clicar ou selecionar um horário livre, dentro da grade e no futuro, abre o
  formulário de criação com o início preenchido. Fora da grade ou no passado, a
  seleção não abre nada. Isso é só ajuda: quem recusa é o backend.
- Arrastar um evento remarca, com o diálogo de confirmação da DF3-3. O 409
  segue a DF2-5 e o evento volta ao lugar original.
- Botão "Novo agendamento", para quem prefere o formulário.

### Formulário (criar e editar), em diálogo

- **Paciente:** campo de busca com sugestões, usando `GET /api/pacientes` com
  `busca` e só ativos, com a mesma pausa de digitação da F2. Mostra nome (nome
  social em destaque) e data de nascimento, para diferenciar homônimos. Nunca
  mostra CPF.
- **Psicólogo:** fixo no próprio, quando quem usa é psicólogo. Selecionável para
  secretária e administrador.
- **Início:** data e hora, com o seletor do X Date Pickers.
- **Fim:** preenchido com início mais a `duracao_sessao_minutos` da
  configuração do psicólogo (`GET /api/usuarios/{id}/configuracao`) e editável.
- **Modalidade:** presencial ou online.
- **Repetir** (só na criação): frequência semanal ou quinzenal e data final,
  inclusiva. Envia para `POST /api/agendamentos/recorrentes`. Na recusa, mostra
  a lista de datas com o motivo de cada uma, no formato que o backend devolve.
  Antes de enviar, mostra quantas ocorrências serão criadas.
- **Editar** envia o `atualizado_em`. No 409, segue a DF2-5: relê o agendamento;
  se o `atualizado_em` mudou, recarrega com o aviso de alteração por outra
  pessoa; se não mudou (por exemplo, sobreposição), mostra só o `detalhe`.
- Só a secretária e o administrador trocam o psicólogo na edição. Edição só em
  `agendado` ou `confirmado`.

### Detalhe do agendamento, em diálogo

Ao clicar num evento: paciente, psicólogo, data e horário, modalidade, status
e, se cancelado, a origem. Botões conforme o perfil e o status, só como
conveniência (regra 5):

| Botão | Quem vê | Quando |
|---|---|---|
| Editar | secretária, administrador e o psicólogo do agendamento | `agendado` ou `confirmado` |
| Confirmar | secretária, administrador e o psicólogo do agendamento | `agendado` |
| Cancelar pelo profissional | secretária, administrador e o psicólogo do agendamento | `agendado` ou `confirmado` |
| Cancelar pelo paciente | só o psicólogo do agendamento | `agendado` ou `confirmado` |
| Falta | só o psicólogo do agendamento | `agendado` ou `confirmado`, depois do início |
| Realizado | só o psicólogo do agendamento | `agendado` ou `confirmado`, depois do início |

### Transições com cobrança

- **Cancelar pelo profissional:** confirmação simples. Não envia `cobrar`.
- **Realizado:** diálogo com o valor, preenchido com o valor acordado do
  paciente quando houver, e a data de vencimento, opcional. Sem valor acordado,
  o valor é obrigatório. Mensagem final: "Atendimento marcado como realizado.
  Cobrança criada.". O registro da sessão entra na F4.
- **Falta e cancelamento pelo paciente:** a tela consulta a sugestão
  (`sugestao-cobranca`) e abre um diálogo com a pergunta "Cobrar este
  atendimento?", **pré-marcada pela sugestão**, com o motivo em texto (por
  exemplo, "Cancelamento com menos de 3 horas de antecedência." ou "A
  configuração prevê cobrança de falta."). Com "Sim", mostra valor e
  vencimento. O aviso "Esta decisão não pode ser alterada depois." fica visível
  antes do botão de confirmar (V1). O campo `cobrar` é sempre enviado.
- Os erros mostram o `detalhe`, inclusive o 422 de prontuário encerrado.
- Depois de qualquer operação, o calendário recarrega o período.

### Google Calendar

Quando a resposta de uma operação trouxer `google` com falha de envio, a tela
mostra um aviso, sem bloquear: "Agendamento salvo, mas não enviado ao Google
Calendar. Ele será reenviado na próxima sincronização.". Sem integração, nada
aparece. A tela de integração e o botão de sincronizar entram na F6.

## Componentes e utilitários

Reaproveite os da F2 (diálogo de confirmação, `errosPorCampo`, atraso da busca,
`NomePaciente`, datas e dinheiro). Proponha no plano onde ficam os novos:

- conversão entre horário da API e hora de relógio do calendário (DF3-1);
- rótulos e cores de status;
- campo de busca de paciente, que a F5 e a F7 devem reaproveitar.

## Testes

Com Vitest e Testing Library, com a API simulada. O calendário em si pode ser
testado de forma leve; o peso fica na lógica e nos diálogos.

**Conversão de horário (DF3-1):** horário da API vira a hora de relógio certa
de São Paulo; a volta gera o mesmo instante; perto da meia-noite em UTC; com o
fuso do ambiente de teste diferente do da clínica.

**Calendário:** busca o período visível do psicólogo certo; trocar de
psicólogo ou de período refaz a busca e cancela a anterior; cancelados
escondidos e exibidos pela caixa; o evento mostra o nome social em destaque; o
psicólogo não vê o seletor de psicólogo.

**Formulário:** a busca de paciente pede só ativos e não mostra CPF; o fim vem
da duração da configuração; o corpo enviado tem início e fim com deslocamento;
a série vai para a rota de recorrentes; a recusa da série mostra cada data e o
motivo; editar envia o `atualizado_em`; 409 segue a DF2-5; o psicólogo não
troca o psicólogo do agendamento.

**Arrastar (DF3-3):** soltar abre o diálogo com "De" e "Para"; confirmar
envia o `PATCH` com início, fim (mesma duração) e `atualizado_em`; cancelar não
chama a API e devolve o evento; erro da API devolve o evento e mostra o
`detalhe`; evento em estado final, no passado ou de outro psicólogo (para o
psicólogo) não é arrastável; a secretária arrasta.

**Botões:** a matriz da tabela acima, para cada perfil e status, inclusive a
secretária sem Falta, Realizado e Cancelar pelo paciente.

**Cobrança:** falta e cancelamento pelo paciente consultam a sugestão e vêm
pré-marcados; com "Não", não enviam valor nem vencimento; `cobrar` é sempre
enviado; realizado sem valor acordado exige o valor; o aviso de decisão
definitiva aparece; cancelamento pelo profissional não envia `cobrar`; erro 422
mostra o `detalhe`.

**Google:** falha de envio mostra o aviso; sem integração, nada aparece.

**Pacote:** um teste ou conferência no `npm run build` mostrando que o
FullCalendar não está no pedaço inicial.

**Segurança:** depois de abrir a agenda, criar e editar, o `sessionStorage`
contém só o token, o `localStorage` no máximo o `clinica.email`, nenhum dado de
paciente vai para o `console` e o endereço do navegador não contém nome de
paciente.

Ao terminar, rode `npm test` e `npm run build` e informe os resultados, com o
tamanho de cada pedaço. Se o backend mudar, rode também a suíte dele. Não faça
commit.

## Documentação

- `docs/PLANO_FRONTEND.md`: marcar a F3 como concluída e registrar DF3-1 a
  DF3-5.
- `frontend/README.md`: passo a passo do teste manual abaixo.

## Teste manual, feito pelo Erick

Com um psicólogo com grade cadastrada e pacientes ativos:

1. Como **secretária**: escolher o psicólogo, criar um agendamento clicando num
   horário livre; tentar fora da grade e no passado; criar uma série semanal;
   criar uma série que colida com um agendamento existente e ver a lista de
   datas recusadas; editar; arrastar um evento para outro horário, cancelar o
   diálogo e ver o evento voltar, depois arrastar e confirmar; arrastar para
   cima de outro agendamento e ver a recusa; confirmar; cancelar pelo
   profissional; conferir que
   não aparecem Falta, Realizado nem Cancelar pelo paciente.
2. Como **psicólogo**: marcar falta (ver a sugestão), cancelar pelo paciente
   perto do horário (ver "tardio") e longe dele; marcar realizado e conferir a
   cobrança criada pela rota de cobranças no `/docs` (a tela do financeiro vem na
   F5).
3. Com o Google conectado: conferir o evento criado na agenda do Google.
4. Mudar o fuso do computador para outro país, recarregar a agenda e conferir
   que os horários continuam os da clínica. Depois, voltar o fuso.

## Pontos que precisam de decisão do Erick

1. Qualquer biblioteca nova, inclusive plugin de fuso ou visão de lista do
   FullCalendar.
2. Qualquer mudança no backend, inclusive a rota de psicólogos, se for preciso.
3. Operações sobre a série inteira (cancelar esta e as próximas). Hoje cada
   ocorrência é independente.
4. Redimensionar o evento puxando a borda, para mudar a duração.
