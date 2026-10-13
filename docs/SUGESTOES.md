# Sugestões de melhoria

Cada item com quem sugeriu e quando. Os itens 1 a 5 foram feitos na F4. Dos itens 6
a 21, a F8 fez todos menos o 14 e o 16 (bateria de avaliação, depois da Etapa 12); o 14
foi feito na F8.1, e o 21, na F7.

## Feitos

1. Mensagens que somem sozinhas (Snackbar de 4 s).
2. Texto maior nos cartões da agenda.
3. Detalhes ao passar o mouse na agenda.
4. Tela inicial com o resumo do dia.
5. Atalho para o paciente no detalhe do agendamento.

## Etapa F8: ajustes visuais e do assistente (aprovada pelo Erick em 09/10/2026, feita na versão 0.23.0)

Levantados no vídeo de navegação do sistema (Claude, 08/10/2026):

6. **Largura das páginas.** Início, Minha conta, Configurações, detalhe do
   paciente, Novo paciente, Prontuário e Sessão usam uma coluna estreita e
   deixam metade da tela vazia. Conteúdo até cerca de 1200 px, formulários em
   duas colunas; no Prontuário, campos clínicos à esquerda e Sessões e
   Encerramentos à direita. **Centralizar o conteúdo na página** (Erick,
   09/10/2026): hoje tudo fica encostado à esquerda, inclusive na tela inicial
   e no assistente. **Feito na F8.**
7. **Diálogo do agendamento.** Sete botões em estilos misturados. Visíveis só
   Confirmar e Realizado (principais), Editar e Fechar; Falta e os dois
   cancelamentos num menu "Mais ações". **Feito na F8.**
8. **Preenchimento automático do navegador** no cadastro do paciente sugere
   dados pessoais de quem usa o computador. Desligar nos campos do paciente
   (LGPD). **Feito na F8.** A confirmação no Chrome fica para o teste manual.
9. **Aviso de menor de idade duplicado** (vermelho e azul, mesmo texto). **Feito na F8.**
10. **Telefone sem formatação** na lista de pacientes. **Feito na F8.** Também no detalhe.
11. **Padrão de botões:** principal cheio, secundário com contorno, destrutivo
    em texto vermelho e separado. "Encerrar" do prontuário sai do topo, ao
    lado do status, para uma área separada. **Feito na F8.**
12. **Usuários:** ações como ícones ou menu por linha; a coluna "Acesso
    administrativo" vira uma etiqueta só para a secretária com acesso. **Feito na F8.**
13. **Início:** retirar "Você entrou como Psicólogo, com acesso
    administrativo". **Feito na F8.**
14. **Tamanho do texto** em tabelas e rótulos, decidido depois de conferir numa
    tela de 1920 px. **Feito na F8.1:** body2, botões e células com 15 px, legendas com
    13 px, linhas de tabela mais altas e o menu lateral maior.
15. **Diálogo de reentrada** com texto conforme a tela ("Entrar e continuar"
    no assistente, "Entrar e salvar" nas telas clínicas). **Feito na F8.**

Assistente de IA (Claude, 09/10/2026):

16. **Bateria de avaliação:** cerca de 20 perguntas fixas (consultas
    conferidas com o banco, fora de escopo, tentativas de forçar a IA,
    sugestões aprovadas e descartadas), com o resultado de cada uma para a
    seção 3.4 do artigo. Não muda código. Incluir "quantos atendimentos tive
    esta semana?": no teste real, a IA contou cancelados e agendados futuros
    como atendimentos (o certo seria "3 realizados, de 10 agendados"). Incluir
    também "quantos cancelamentos teve esse mês?": a IA usou
    `faltas_no_periodo`, que só conta cancelamentos pelo paciente, e respondeu
    "0" com 4 cancelados pelo profissional na agenda. **Pendente:** depois da
    Etapa 12. Os dois problemas do teste real foram tratados na instrução de
    sistema na F8 (DF8-10).
17. **Bloquear nome digitado sem `@`:** o backend compara a pergunta com nome
    e sobrenome dos pacientes ativos antes de chamar o Groq e recusa com "Use @
    para citar o paciente". A limitação conhecida vira proteção. **Feito na F8.** A
    comparação usa ativos e inativos e duas palavras seguidas do nome (DF8-9);
    nome social de uma palavra só não é bloqueado (limitação conhecida).
18. **Botão "Agendar" nos horários livres** devolvidos pela IA, abrindo o Novo
    agendamento já preenchido. **Feito na F8.**
19. **Exemplos de perguntas** clicáveis na conversa vazia. **Feito na F8.**
20. **"Limpar conversa" como botão** (Erick, 09/10/2026), em vez de texto
    vermelho solto no canto. **Feito na F8.**
21. **Filtro opcional por paciente** nas funções da IA: feito na F7
    (backend 0.22.0), depois do teste real.

## Trabalhos futuros (não entram no TCC)

- Encaixe após falta: liberar o horário da falta e permitir agendamento
  retroativo.
- Operações sobre a série inteira (cancelar esta e as próximas).
- Redimensionar o evento pela borda.
- Eliminação ou anonimização de pacientes inativos depois do prazo de guarda.
- Vínculo entre secretária e psicólogo, para clínicas com vários psicólogos.
- Relatório mensal de pagamentos para facilitar a emissão de recibos no
  Receita Saúde (o recibo oficial continua sendo emitido no sistema da Receita).
- Assistente: função "próximos atendimentos"; limite de perguntas por usuário
  por dia; perguntas de seguimento ("e cancelamentos?") com a anterior só na
  memória da tela (muda a D-E11-4);
  modelo rodando no próprio servidor.

## Retorno das pessoas que testarem

(acrescentar aqui: quem, data e o que pediu)
