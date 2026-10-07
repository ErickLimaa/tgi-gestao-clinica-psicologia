# Etapa F3.1: Ajustes da agenda

Objetivo: melhorar a aparência da agenda e o jeito de escolher data e horário,
a partir do teste manual da F3 feito pelo Erick. Nenhuma regra de negócio muda.

Leia antes o `CLAUDE.md`, o `docs/PLANO_FRONTEND.md` (seção 10, da F3) e o
`docs/ETAPA_F3.md`. Os dois desenhos de referência estão em `docs/`:
`mockup_agenda_semana.png` e `mockup_novo_agendamento.png`. Eles mostram a
intenção; não precisam ser copiados pixel a pixel.

## Bibliotecas

**Nenhuma biblioteca nova.** O calendário do mês e o campo de hora já existem
no `@mui/x-date-pickers`. O visual da agenda é feito com CSS e com a
personalização de conteúdo que o próprio FullCalendar oferece.

## Decisões aprovadas pelo Erick (07/10/2026)

**DF3.1-1. Novo visual da agenda**, como no `mockup_agenda_semana.png`:

- **Linhas mais altas:** cerca de 44 px por meia hora, para um atendimento de
  30 minutos mostrar o nome e o horário inteiros, em duas linhas.
- **Cartão do evento:** fundo claro na cor do status, faixa de 4 px à esquerda
  na cor do status, nome do paciente em negrito (nome social em destaque, como
  na DF2-4) e, na segunda linha, o ícone da modalidade e o horário. Em eventos
  de uma hora ou mais, uma terceira linha com o status escrito. Cancelados,
  quando exibidos: sem fundo, borda tracejada.
- **Legenda** das cores acima do calendário, com os nomes dos status.
- **Dia de hoje:** fundo verde-claro da marca (no lugar do amarelo padrão), com
  o número do dia num círculo da cor `primary`.
- **Cabeçalho próprio**, com componentes do MUI nas cores do MindCare: setas,
  "Hoje", o título e o grupo Dia, Semana e Mês. O cabeçalho padrão do
  FullCalendar é desligado, e os botões usam a API do calendário.
- **Título por extenso:** "5 a 9 de outubro de 2026" na semana, "quarta-feira,
  7 de outubro de 2026" no dia e "outubro de 2026" no mês. Some o "De Out. De".
- **Colunas:** "seg 5", "ter 6"...
- **Contraste:** todo texto sobre os fundos claros com pelo menos 4,5:1. O
  teste de contraste que já existe passa a conferir também essas combinações.

**DF3.1-2. Esconder dias sem grade.** Dias da semana sem nenhum bloco em
`horario_atendimento` ficam ocultos na semana e no mês. Exceção: se houver
agendamento num dia oculto dentro do período carregado (por exemplo, marcado
antes de mudar a grade), aquele dia aparece. Psicólogo sem grade nenhuma
continua vendo todos os dias, com o aviso que já existe.

**DF3.1-3. Escolher data e depois horário livre**, como no
`mockup_novo_agendamento.png`, no lugar do campo único de data e hora:

- **Data:** calendário do mês (`DateCalendar`), à esquerda, com dias passados e
  dias sem grade desativados.
- **Horário:** à direita, "Horários livres em quinta-feira, 8 de outubro" e os
  horários de início possíveis em botões, de **30 em 30 minutos** (sempre em
  :00 e :30), separados em Manhã (antes das 12h), Tarde (12h às 18h) e Noite (a
  partir das 18h). Aparece só o início em que a sessão inteira, com a duração em
  uso, cabe num intervalo livre. Sem nenhum: "Nenhum horário livre neste dia.".
- **Fim:** "Termina às 15:00 (60 min)", calculado pela `duracao_sessao_minutos`.
  O link **"alterar"** mostra um campo de hora para o fim; com outra duração, a
  lista de horários é recalculada com ela.
- **"Outro horário":** mostra um campo de hora digitável (`TimeField`, sem as
  colunas de números) para um início exato, fora dos botões. O backend continua
  conferindo tudo.
- **Modalidade:** dois botões, Presencial e Online.
- **Editar:** o próprio agendamento não pode bloquear a si mesmo. Ao calcular os
  horários do dia dele, a tela soma o intervalo atual dele aos intervalos livres.
  O horário atual aparece selecionado.
- **Clique no calendário:** clicar num horário livre continua abrindo o
  formulário, já com a data e, se aquele início estiver na lista, o botão
  marcado; se não estiver, com "Outro horário" preenchido.
- **Repetir:** igual à F3; a data e o horário escolhidos são a primeira
  ocorrência.

## Backend: horários livres

O cálculo de horários livres já existe para a função `horarios_livres` da IA
(Etapa 11): grade, menos agendamentos não cancelados, menos o que já passou.
**Reaproveite esse mesmo cálculo**, para a tela e o assistente sempre darem a
mesma resposta. Proponha no plano:

- a rota, por exemplo `GET /api/usuarios/{id}/horarios-livres?data=AAAA-MM-DD`,
  que devolve os intervalos livres daquele dia, no formato que o cálculo já
  produz;
- onde o cálculo fica, respeitando a regra de dependência entre módulos (a
  agenda não importa serviço da IA; se o cálculo estiver no módulo da IA, ele
  passa para a agenda e a IA passa a usá-lo de lá);
- leitura para qualquer usuário autenticado, como a grade (D-E4-4) e a agenda;
- **nenhum dado de paciente** na resposta.

Testes do backend: a rota e a função da IA dão o mesmo resultado para o mesmo
dia; cancelado libera, falta ocupa; o que já passou não aparece; dia sem grade
volta vazio; a resposta não tem nenhum campo de paciente; sem login, 401;
psicólogo inexistente, 404. A suíte inteira continua passando, inclusive a da
IA. Versão 0.17.0.

## Testes do frontend

**Visual:** o título da semana, do dia e do mês por extenso; o evento mostra o
nome social em destaque e o horário; a terceira linha com o status só nos
eventos de uma hora ou mais; o rótulo acessível continua com o status; a
legenda existe; contraste de todas as combinações de texto e fundo.

**Dias ocultos:** dias sem grade ficam fora; dia sem grade com agendamento no
período aparece; sem grade nenhuma, todos aparecem.

**Formulário:** dias passados e sem grade desativados; os botões vêm dos
intervalos livres, em :00 e :30, só onde a duração cabe; os grupos Manhã, Tarde
e Noite; "Nenhum horário livre neste dia."; "alterar" muda o fim e recalcula a
lista; "Outro horário" envia o início digitado; na edição, o horário atual
aparece livre e marcado; o corpo enviado continua com início e fim com
deslocamento (DF3-1); clique num horário do calendário preenche data e
horário; a série continua indo para a rota de recorrentes.

Os testes da F3 continuam passando, ajustados só no que o novo formulário
mudou.

Ao terminar, rode a suíte do backend, `npm test` e `npm run build`, e informe os
resultados com o tamanho dos pedaços. Não faça commit.

## Documentação

- `docs/PLANO_FRONTEND.md`: registrar DF3.1-1 a DF3.1-3 e marcar a F3.1.
- `docs/PLANO_BACKEND.md` e `CLAUDE.md`: a rota nova e onde ficou o cálculo.
- `frontend/README.md`: o teste manual abaixo.
- Registrar como limitação, no `PLANO_FRONTEND.md`: a falta continua ocupando o
  horário, por regra do banco; o "encaixe após falta" fica para trabalho futuro.

## Teste manual, feito pelo Erick

1. A semana aparece só de segunda a sexta, com o novo visual; dois atendimentos
   de 30 minutos seguidos mostram nome e horário inteiros.
2. Cadastrar pelo `/docs` um bloco num sábado e ver o sábado aparecer; apagar o
   bloco e ver sumir.
3. Novo agendamento: escolher um dia, ver só os horários livres, escolher um,
   salvar. Abrir de novo no mesmo dia e confirmar que aquele horário sumiu.
4. Usar "alterar" para uma sessão de 30 minutos e ver a lista mudar; usar
   "Outro horário" com 14:10.
5. Editar um agendamento e ver o horário atual marcado; trocar para outro
   horário livre.
6. Perguntar ao assistente de IA, se a chave estiver configurada, os horários
   livres do mesmo dia e comparar com a tela.

## Pontos que precisam de decisão do Erick

1. Qualquer biblioteca nova.
2. Intervalo diferente de 30 minutos entre os horários oferecidos.
3. Qualquer mudança de regra de negócio, inclusive liberar o horário da falta.
