# Etapa 11: Assistente de IA para gestão

Objetivo: um assistente que responde perguntas de gestão sobre agenda e
finanças e sugere agendamentos e cancelamentos para o psicólogo aprovar. A IA
conversa; quem calcula é o backend. Nenhum dado clínico e nenhum dado nominal
de paciente vai para o modelo.

Leia antes o `CLAUDE.md` e, no `docs/ANALISE_BACKEND.md`, a seção 5.8, a R9 e a
C6. As regras V11 e R9 valem integralmente aqui.

## Bibliotecas

**Nenhuma biblioteca nova.** As chamadas ao Groq usam o `httpx`, como as do
Google na Etapa 10 (D-E11-2). A proposta assinada usa o `PyJWT`, que já existe.

## O que o banco já garante (tabela `interacao_ia`)

| Restrição | Garantia |
|---|---|
| `fk_interacao_ia_usuario` | a única chave estrangeira: aponta para `usuario`, nunca para paciente ou sessão |
| `ck_interacao_ia_tipo` | `consulta_gestao` ou `sugestao_agenda` |
| `ck_interacao_ia_resultado` | `pendente`, `respondido`, `aprovado`, `aprovado_com_edicao`, `descartado`, `fora_escopo` ou `erro` |
| `ck_interacao_ia_coerencia` | consulta termina em `respondido`, `fora_escopo` ou `erro`; sugestão pode ficar `pendente` |
| `ck_interacao_ia_funcao` | `funcao_chamada` obrigatória, exceto em `fora_escopo` e `erro` |
| `ck_interacao_ia_decisao` | `decidido_em` preenchido se, e somente se, aprovado, aprovado com edição ou descartado |
| `ck_interacao_ia_ordem` | `decidido_em` nunca antes de `solicitado_em` |
| `ck_interacao_ia_tokens` | tokens não negativos |
| `ck_interacao_ia_textos` | `modelo` e `funcao_chamada` sem texto em branco |

A tabela **não tem coluna para a pergunta nem para a resposta**, e isso é
proposital. Não grave texto da conversa em lugar nenhum: nem no banco, nem no
log da aplicação.

Duas pendências antigas do modelo continuam sem alteração no `001`: o
`DEFAULT 'pendente'` de `resultado`, que não passa no `CHECK` para consulta, e a
falta de um índice por usuário e data. O backend sempre informa o `resultado`
explicitamente.

## Decisões aprovadas pelo Erick nesta etapa

**D-E11-1. Modelo `openai/gpt-oss-120b`**, configurável por variável de
ambiente. É modelo de produção no Groq, com limites conhecidos no plano
gratuito (30 requisições por minuto, 1.000 por dia, 8.000 tokens por minuto).

**D-E11-2. `httpx` direto**, sem SDK, com o endpoint compatível com OpenAI.
Nos testes, o Groq é simulado com `httpx.MockTransport`, como o Google.

**D-E11-3. A sugestão volta com uma proposta assinada.** Quando a IA sugere um
agendamento ou cancelamento, a resposta traz um token JWT com finalidade
`sugestao_ia`, assinado com o `JWT_SEGREDO`, contendo a proposta original, o id
da interação e o id do usuário. Na aprovação, o backend confere a assinatura e
compara a proposta do token com os dados enviados: iguais, grava `aprovado`;
diferentes, `aprovado_com_edicao`. Nada da proposta fica no banco.
- O `ler_token` já recusa tokens com finalidade (Etapa 10), então a proposta
  nunca vale como login. Teste os dois sentidos, como foi feito com o `state`.
- O token contém ids, nunca nome de paciente.
- Validade: 1 hora. Proposta vencida dá 409, pedindo uma nova sugestão.

**D-E11-4. Cada pergunta é independente.** Não há histórico de conversa: cada
requisição leva uma pergunta só.

## Configuração nova

| Variável | Padrão | Observação |
|---|---|---|
| `IA_URL_BASE` | `https://api.groq.com/openai/v1` | endpoint compatível com OpenAI |
| `IA_CHAVE_API` | vazio | segredo; sem ela, as rotas do assistente respondem 503 |
| `IA_MODELO` | `openai/gpt-oss-120b` | |

Acrescente as três ao `.env.example` e à lista do `conftest.py`, para que os
testes nunca usem a chave real. O teste que confere essa lista vai acusar se
faltar alguma.

## Quem usa

Só o perfil `psicologo` (V11), inclusive o psicólogo autônomo com acesso
administrativo. Secretária e administrador recebem 403. Cada função consulta
**só os dados do próprio psicólogo**.

## Pseudonimização (menção com `@`)

O paciente nunca é citado pelo nome para o modelo.

- A tela, ao autocompletar uma menção, insere no texto um marcador como `@P1` e
  envia junto um mapa `{"P1": "<paciente_id>"}`.
- O backend confere que cada id do mapa existe e envia ao modelo o texto com os
  marcadores, sem nome.
- Quando o modelo chama uma função citando `P1`, o backend troca pelo id.
- Limitação conhecida, para registrar: se o usuário digitar um nome por
  extenso, sem usar a menção, esse texto vai ao modelo. A retenção zero de dados
  ativada no Groq reduz o risco, mas não o elimina. Registre no plano.

## Funções que o modelo pode chamar

Nomes definidos na V11. Cada uma devolve **dois resultados separados**: o que
vai para o modelo, só com números agregados, e o que vai direto para a tela,
podendo ter nomes.

| Função | Para o modelo | Para a tela |
|---|---|---|
| `resumo_atendimentos(de, ate)` | contagem por status dos agendamentos do psicólogo | a mesma contagem |
| `resumo_financeiro(de, ate)` | total cobrado, recebido e em aberto, só de cobranças ativas | os mesmos totais |
| `cobrancas_pendentes()` | quantidade e total em aberto | a lista, com paciente, data e saldo |
| `horarios_livres(de, ate)` | os horários livres na grade, sem nenhum dado de paciente | os mesmos horários |
| `faltas_no_periodo(de, ate)` | faltas e cancelamentos pelo paciente, separados entre com e sem cobrança | a mesma contagem |
| `sugerir_agendamento(paciente, inicio, modalidade)` | só a confirmação de que a proposta foi enviada para aprovação | a proposta, com o nome do paciente, e o token |
| `sugerir_cancelamento(paciente, inicio)` | só a confirmação | a proposta, com o agendamento encontrado, e o token |

- Nenhuma função lê `prontuario`, `prontuario_encerramento`, `sessao` ou
  `sessao_adendo`. Isso precisa ser verificável no código.
- `faltas_no_periodo` é só informativa: não decide cobrança (V11).
- `sugerir_cancelamento` localiza o agendamento do psicólogo com aquele paciente
  e aquele início. Não achando, a função devolve ao modelo que não encontrou, e
  nada é sugerido.
- As funções leem o banco em transações curtas, só de leitura.

## Fluxo de uma pergunta

1. Validar a entrada e o mapa de menções, numa transação curta.
2. Chamar o modelo, **sem transação aberta**, com a pergunta, a descrição das
   funções e uma instrução de sistema em português: assistente de gestão,
   responde só sobre agenda e finanças, usa sempre uma função, nunca inventa
   números, nunca trata de assunto clínico, chama pacientes só pelos marcadores.
3. Se o modelo chamar uma função, executá-la e chamar o modelo de novo com o
   resultado agregado, para ele redigir a resposta.
4. Gravar a linha em `interacao_ia` e a auditoria, numa transação curta.

Regras do fluxo:
- **No máximo uma função por pergunta.** Peça ao modelo para não chamar funções
  em paralelo. Se ainda assim vierem duas, ou se ele chamar outra função depois
  do resultado, a interação termina em `erro`.
- **Sem chamada de função, a resposta é fixa:** "Só consigo ajudar com perguntas
  sobre agenda e finanças." O texto livre do modelo não é devolvido. A
  interação fica `fora_escopo`. Isso impede o assistente de responder assuntos
  clínicos ou qualquer outro tema.
- **Falha do Groq** (fora do ar, lento, 429 de limite ou resposta inválida):
  a interação fica `erro`, e a rota responde 503 com mensagem amigável. Tempo
  limite de 20 segundos por chamada.
- `solicitado_em` é o momento em que a pergunta chegou, informado
  explicitamente, e não o momento da gravação.
- `tipo_uso` vem da função chamada: as duas de sugestão geram
  `sugestao_agenda` com resultado `pendente`; as outras, `consulta_gestao` com
  `respondido`. Sem função ou com erro, `consulta_gestao`.
- `tokens_entrada` e `tokens_saida` somam as duas chamadas, a partir do `usage`
  devolvido pelo Groq. `modelo` é o valor do `IA_MODELO`.

## Aprovação e descarte

- `POST /api/ia/sugestoes/{id}/aprovar`, com o token e os dados finais. Para
  cancelamento, também `origem` e, se a origem for `paciente`, o `cobrar` da
  Etapa 8. **A IA nunca decide cobrança.**
- Condições: o token é válido, da finalidade certa, do mesmo usuário e da mesma
  interação; a interação está `pendente`, lida com `SELECT ... FOR UPDATE`.
- A ação passa **pelo mesmo serviço da agenda** usado pelo formulário, com as
  mesmas validações e permissões, e com `origem = 'assistente_ia'` nas linhas de
  auditoria do agendamento. A decisão na `interacao_ia` e a ação na agenda ficam
  na **mesma transação**: se a ação falhar, por exemplo por horário ocupado, a
  sugestão continua `pendente`.
- A sincronização com o Google acontece depois do commit, como no formulário.
- Como o serviço da IA não pode importar o serviço da agenda, a orquestração
  fica no router, como já foi feito na Etapa 10. Proponha no plano como ficam
  as duas operações na mesma transação.
- `POST /api/ia/sugestoes/{id}/descartar`: só o autor, só em `pendente`, grava
  `descartado` e `decidido_em`.
- Sugestão pendente com token vencido pode ser descartada, mas não aprovada.

## Auditoria

| Operação | Ação | Entidade | Origem |
|---|---|---|---|
| Pergunta registrada | `criar` | `interacao_ia` | `interface` |
| Sugestão aprovada ou descartada | `editar` | `interacao_ia` | `interface` |
| Agendamento criado ou cancelado por sugestão aprovada | as mesmas do formulário | `agendamento` (e `cobranca`, se houver) | `assistente_ia` |

## Rotas

| Método e caminho | O que faz |
|---|---|
| `POST /api/ia/perguntas` | Recebe `texto` e `mencoes`; responde `interacao_id`, `resultado`, `texto`, `dados` para a tela e, se houver, `sugestao` com a proposta e o token |
| `POST /api/ia/sugestoes/{id}/aprovar` | Aprova, com ou sem edição |
| `POST /api/ia/sugestoes/{id}/descartar` | Descarta |

## Testes

No mínimo, além de manter os 578 existentes passando. O Groq é sempre simulado.

**Nada sensível sai do sistema:** um teste inspeciona todas as requisições
enviadas ao Groq em perguntas com menção, consultas e sugestões, e procura nome,
sobrenome, CPF, telefone, e-mail e id dos pacientes, e qualquer conteúdo
clínico. Nada pode aparecer; o paciente só aparece como `P1`. É evidência para
o artigo, como o teste de conteúdo do Google.

**Nada da conversa é guardado:** depois de uma pergunta com texto marcador, o
marcador não aparece em `interacao_ia`, em `log_auditoria` nem no log da
aplicação.

**Funções:** cada uma devolve os números certos, só do psicólogo logado, com a
separação entre o que vai ao modelo e o que vai à tela; nenhuma lê tabela
clínica.

**Registro:** cada caso grava `tipo_uso`, `resultado`, `funcao_chamada`,
`modelo` e tokens certos: consulta respondida, sugestão pendente, `fora_escopo`
sem função, `erro` por falha do Groq, por tempo limite, por 429, por duas
funções e por função depois do resultado; `decidido_em` nunca antes de
`solicitado_em`.

**Fora de escopo:** sem chamada de função, a resposta é a fixa, e o texto do
modelo não é devolvido.

**Aprovação:** sem edição grava `aprovado`; com edição, `aprovado_com_edicao`;
o agendamento é criado ou cancelado pelo serviço da agenda, com auditoria de
origem `assistente_ia`; horário ocupado na aprovação mantém a sugestão
`pendente`; cancelamento pelo paciente sem `cobrar` dá 422, e com `cobrar`
segue a Etapa 8; descartar grava `descartado`; aprovar ou descartar o que não
está pendente dá 409.

**Token da proposta:** adulterado, de outra interação, de outro usuário e
vencido são recusados; a proposta usada como login dá 401; um token de login
usado como proposta é recusado.

**Permissões:** secretária e administrador recebem 403; um psicólogo não aprova
a sugestão de outro.

**Concorrência**, com controle negativo: duas aprovações simultâneas da mesma
sugestão executam a ação uma única vez.

**Configuração:** sem `IA_CHAVE_API`, as rotas respondem 503, e o resto do
sistema funciona.

Ao terminar, rode a suíte completa no banco local e informe o resultado.

## Teste real, feito pelo Erick

Depois da suíte passar, um teste manual com a chave real: algumas perguntas de
consulta, uma fora de escopo, uma sugestão aprovada e uma descartada. Deixe no
`README.md` o passo a passo, como foi feito para o Google.

## Pontos que precisam de decisão do Erick

Se algum destes aparecer, pergunte antes de decidir:

1. Funções novas além das sete desta especificação.
2. Uso do assistente pela secretária. A V11 diz que só o psicólogo usa.
3. Qualquer gravação de texto da conversa, mesmo temporária.
4. Limite de perguntas por usuário, além dos limites do próprio Groq.
