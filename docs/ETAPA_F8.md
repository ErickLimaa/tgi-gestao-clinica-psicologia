# Etapa F8: Ajustes visuais e do assistente

Objetivo: corrigir o layout e os detalhes de uso levantados no vídeo de
navegação e no teste real da IA, e acrescentar ao assistente as melhorias
aprovadas. É a última etapa do frontend antes dos dados de demonstração
(Etapa 12).

Leia antes o `CLAUDE.md`, o `docs/PLANO_FRONTEND.md` (inclusive a seção da F7)
e o `docs/SUGESTOES.md`, itens 6 a 20. As regras da seção 3 do plano do
frontend valem integralmente.

## Bibliotecas

**Nenhuma biblioteca nova.** Máscara de telefone, layout e menus com o próprio
MUI e funções puras.

## Backend

Mudanças pequenas, só no assistente (versão 0.23.0): o bloqueio de nome sem
`@` (DF8-9) e dois ajustes na instrução de sistema (DF8-10). Nenhuma mudança
no banco.

## Decisões desta etapa (aprovar antes de enviar)

### Layout e telas

**DF8-1. Conteúdo centralizado e com largura útil.** Hoje as telas ficam
encostadas à esquerda, e várias usam uma coluna estreita que deixa metade da
tela vazia.
- O conteúdo de todas as telas fica centralizado, com largura máxima de cerca
  de 1200 px (o `Container` do MUI com `maxWidth="lg"`, ou equivalente no
  layout comum).
- Formulários em duas colunas a partir de telas médias, voltando a uma coluna
  em telas pequenas: Novo e Editar paciente, Minha conta, Configurações.
- Detalhe do paciente: dados em duas colunas.
- Prontuário: campos clínicos à esquerda; "Sessões" e "Encerramentos" à
  direita, em telas largas.
- Sessão: os campos de texto ocupam a largura útil.
- Assistente: a conversa fica centralizada, com largura confortável de leitura
  (cerca de 900 px), e o campo de pergunta acompanha essa largura.
- Conferir em 1366 px e 1920 px de largura (F12, modo de dispositivo).

**DF8-2. Padrão de botões**, em todo o sistema:
- ação principal: botão cheio;
- ação secundária: botão com contorno;
- ação destrutiva (Excluir, Desativar, Cancelar cobrança, Encerrar, Descartar):
  texto vermelho, separada das outras, sempre com confirmação quando já tinha;
- "Limpar conversa" do assistente vira botão com contorno, ao lado do título.
- O "Encerrar" do prontuário sai do topo, ao lado da situação, e vai para uma
  área separada no fim da página ("Encerrar prontuário").

**DF8-3. Diálogo do agendamento.** Hoje são sete botões em estilos misturados.
- Visíveis: as ações principais da situação (Confirmar e Realizado, conforme o
  status), Editar e Fechar.
- Falta, Cancelar pelo paciente e Cancelar pelo profissional ficam num menu
  "Mais ações".
- Os atalhos da F4 e da F5 (Registrar ou Abrir sessão, Ver cobrança, ver o
  paciente) continuam visíveis quando se aplicam.
- As regras de quem vê cada ação não mudam; só a organização.

**DF8-4. Cadastro do paciente sem preenchimento automático.** O navegador hoje
sugere nos campos do paciente os dados pessoais de quem usa o computador. Isso
mistura dados de pessoas diferentes (LGPD). Desligar o preenchimento
automático em todos os campos do paciente e do responsável. Confira no Chrome:
se `autoComplete="off"` não bastar, proponha no plano a forma que funciona.

**DF8-5. Aviso de menor de idade uma vez só.** Depois de tentar salvar, o aviso
aparece duas vezes (vermelho e azul, mesmo texto). Deve aparecer uma vez.

**DF8-6. Telefone formatado.** Na lista e no detalhe do paciente, o telefone
aparece como `(12) 94587-2589` (11 dígitos) ou `(12) 4587-2589` (10 dígitos).
É só formatação de exibição, por função pura: o valor gravado não muda. Valor
fora desses tamanhos aparece como está.

**DF8-7. Usuários.**
- As ações de cada linha (Editar, Redefinir senha, Desativar ou Reativar)
  ficam num menu por linha, com ícone.
- A coluna "Acesso administrativo" sai. A secretária com acesso administrativo
  ganha uma etiqueta ao lado do perfil. Psicólogo e administrador não precisam
  da etiqueta, porque sempre têm acesso (migração 003).

**DF8-8. Textos.**
- Início: sai a frase "Você entrou como Psicólogo, com acesso administrativo".
- Diálogo de reentrada: o texto segue a tela. Nas telas clínicas continua
  "Entre novamente para salvar" e "Entrar e salvar"; nas outras, inclusive no
  assistente, "Entre novamente para continuar" e "Entrar e continuar".

### Assistente

**DF8-9. Bloquear nome digitado sem `@`.** Hoje é limitação conhecida: um nome
digitado por extenso vai ao Groq. Passa a ser bloqueado no backend, antes de
chamar o modelo.
- O backend compara a pergunta (já com os marcadores) com os nomes de todos os
  pacientes, ativos e inativos: nome completo e nome social.
- A comparação ignora maiúsculas e acentos e só considera **duas palavras
  seguidas** do nome (por exemplo, "Maria Silva" em "Maria da Silva Souza",
  ignorando palavras de até 2 letras como "da", "de", "dos"). Uma palavra
  sozinha não bloqueia, para não recusar à toa perguntas com palavras comuns.
- Achou: 422 no campo `texto`, com "Use @ para citar o paciente. A pergunta não
  foi enviada ao serviço de IA.". O Groq não é chamado, nada é gravado em
  `interacao_ia` e o nome não vai para o log.
- A tela mostra o `detalhe` abaixo do campo e mantém o texto digitado.
- O aviso fixo abaixo do campo passa a ser: "Use @ para citar um paciente.
  Nomes digitados sem @ são recusados.".
- Proponha no plano como fazer a comparação sem extensão nova no banco (por
  exemplo, em Python, lendo os nomes numa transação curta).

**DF8-10. Dois ajustes na instrução de sistema**, achados no teste real:
- Perguntas sobre "atendimentos" contam os **realizados**. A resposta diz
  quantos foram realizados e, se fizer sentido, quantos estavam agendados no
  total. No teste real, a IA disse "10 atendimentos" somando cancelados e
  agendados futuros, com só 3 realizados.
- Perguntas sobre "cancelamentos" em geral usam `resumo_atendimentos`, que
  conta todos os cancelados. `faltas_no_periodo` é só para faltas e
  cancelamentos pelo paciente. No teste real, a IA usou `faltas_no_periodo` e
  respondeu "0" com 4 cancelados pelo profissional na agenda.
- Ajuste também a descrição das duas funções, se ajudar o modelo a escolher.

**DF8-11. Botão "Agendar" nos horários livres.** Na resposta de
`horarios_livres`, cada intervalo ganha o botão "Agendar", que abre a agenda
com o diálogo de Novo agendamento já com a data e o horário de início do
intervalo. O paciente é escolhido pelo psicólogo. Os dados vão pelo estado da
navegação, nunca pelo endereço, como na F5.

**DF8-12. Exemplos de perguntas na conversa vazia.** Quando a conversa está
vazia, a tela mostra quatro ou cinco perguntas de exemplo clicáveis, por
exemplo:
- "Quais são meus horários livres nesta semana?"
- "Quantos atendimentos realizei este mês?"
- "Quais cobranças estão pendentes?"
- "Quantas faltas tive no mês passado?"

Clicar envia a pergunta, como os atalhos da tela inicial.

### Opcional (o Erick decide antes de enviar)

**DF8-13. Atendimentos por mês no detalhe do paciente.** Uma seção com os
últimos 12 meses: mês, realizados, faltas e cancelados. A contagem vem da
agenda (status do agendamento), sem tocar em dado clínico, e aparece para a
secretária e para o psicólogo. Reaproveitar a consulta do filtro por paciente
da F7, se possível; se precisar de rota nova, proponha no plano.

## Testes

Com a API simulada, além de manter os atuais passando.

**Layout:** conteúdo centralizado com largura máxima no layout comum;
formulários e prontuário em duas colunas em tela larga e uma em tela pequena.

**Botões e diálogos:** diálogo do agendamento com as ações principais visíveis
e Falta e cancelamentos no "Mais ações", com as mesmas regras de permissão de
antes; "Encerrar prontuário" fora do topo; "Limpar conversa" como botão.

**Cadastro:** campos do paciente e do responsável com o preenchimento
automático desligado; aviso de menor uma vez só.

**Telefone:** a função formata 11 e 10 dígitos e devolve como está nos outros
casos.

**Usuários:** ações no menu por linha; etiqueta só para a secretária com
acesso administrativo.

**Reentrada:** texto clínico nas telas clínicas e texto geral no assistente.

**Assistente (backend):** nome completo, nome social, nome sem acento e com
maiúsculas são recusados com 422; uma palavra sozinha não é recusada; pergunta
com menção (`@P1`) não é recusada; na recusa, o Groq não é chamado e nada é
gravado; o nome não aparece no log; a instrução traz as duas regras novas.

**Assistente (tela):** a recusa mostra o `detalhe` e mantém o texto; botão
"Agendar" leva à agenda com o horário pelo estado da navegação, sem nada no
endereço; exemplos aparecem só com a conversa vazia e enviam a pergunta.

**Segurança:** depois de navegar pelas telas, o `sessionStorage` contém só o
token, o `localStorage` no máximo o `clinica.email`, e nenhum nome de paciente
vai para o endereço ou o `console`.

Ao terminar, rode a suíte do backend, `npm test` e `npm run build` e informe os
resultados. Não faça commit.

## Documentação

- `docs/PLANO_FRONTEND.md`: registrar a F8 e as decisões DF8-1 a DF8-12 (e a
  13, se aprovada).
- `docs/SUGESTOES.md`: marcar os itens feitos.
- `frontend/README.md`: o teste manual abaixo.
- `backend/README.md`: o caso do nome sem `@` no roteiro do teste com o Groq.

## Teste manual, feito pelo Erick

1. Navegar por todas as telas em 1920 px e em 1366 px (F12, modo de
   dispositivo) e conferir o conteúdo centralizado, sem metade da tela vazia.
2. Conferir se o texto das tabelas e rótulos está legível em 1920 px. Se
   estiver pequeno, avisar para ajustar o tamanho no tema (item 14 das
   sugestões).
3. Abrir um agendamento e conferir os botões e o "Mais ações".
4. Novo paciente: clicar nos campos e conferir que o navegador não sugere
   dados; tentar salvar um menor sem responsável e ver o aviso uma vez só.
5. Lista de pacientes com telefone formatado.
6. Usuários: menu por linha e etiqueta da secretária.
7. Prontuário: "Encerrar prontuário" no fim da página.
8. Assistente com a chave real: digitar o nome de um paciente sem `@` e ver a
   recusa; perguntar "Quantos atendimentos realizei este mês?" e "Quantos
   cancelamentos tive este mês?" e conferir com a agenda; clicar em "Agendar"
   num horário livre; clicar num exemplo com a conversa vazia.

## Bateria de avaliação da IA (depois da Etapa 12)

Não faz parte do código desta etapa. Fica para depois dos dados de
demonstração, porque com dados conhecidos dá para saber a resposta certa de
cada pergunta. O Claude prepara a lista de perguntas com as respostas
esperadas, e o Erick roda com a chave real e anota o resultado para a seção 3.4
do artigo.

## Pontos que precisam de decisão do Erick

1. A DF8-13 (atendimentos por mês no detalhe do paciente).
2. Tamanho do texto, depois do item 2 do teste manual.
3. Qualquer biblioteca nova.
4. Qualquer mudança no backend além da DF8-9 e da DF8-10.
