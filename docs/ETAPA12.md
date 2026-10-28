# Etapa 12: Dados de demonstração

Objetivo: um comando que popula um banco novo com uma clínica fictícia completa,
para a apresentação ao orientador e para os prints do artigo. Com ele, a tela
inicial, a Agenda, o Financeiro, o Prontuário e o assistente de IA já têm o que
mostrar no dia em que o script roda.

Leia antes o `CLAUDE.md`. Esta etapa não muda nenhuma regra do sistema: ela só
grava dados, respeitando todas as regras que já existem.

## Bibliotecas e banco

- **Nenhuma biblioteca nova.**
- **O `001` não muda e não há migração nova.** Se algo parecer exigir mudança no
  banco, pare e pergunte.

## Como vai ser usado

1. O Erick preenche a `DEMO_SENHA_PSICOLOGO` no `.env`.
2. Um comando, dentro de `backend` com o `.venv` ativo, algo como
   `python -m app.dados_demo`. Proponha o nome no plano.
3. Login como o psicólogo de demonstração e uso normal.

O script roda em dois lugares:

- **Na máquina de desenvolvimento**, no banco de trabalho, para conferir. Esse
  banco já tem dados de teste antigos, e o script precisa conviver com eles.
- **Na máquina pessoal do Erick**, num banco novo (com o `001`, o `002`, o
  `003` e o administrador já criado), para a apresentação. Ela tem chaves
  próprias, então o script gera os dados ali, com as chaves do `.env` daquela
  máquina. Nada é copiado entre máquinas.

Como o script cria o **próprio psicólogo**, a agenda, o financeiro e o
assistente dele ficam separados dos dados de outros psicólogos. A única mistura
esperada é a lista de pacientes, que todo usuário autenticado vê inteira
(D-E5-2). Isso é aceitável na máquina de desenvolvimento.

## Proteções (obrigatórias)

- **Recusa rodar** se o `AMBIENTE` indicar produção.
- **Recusa rodar** se o psicólogo de demonstração (pelo e-mail) já existir. A
  mensagem explica o motivo e não grava nada. Isso impede rodar duas vezes no
  mesmo banco.
- **Não altera nem lê dados que já existem**, de nenhum outro usuário ou
  paciente. CPFs, e-mails e CRP de demonstração não podem colidir com dados
  existentes; se colidirem, a transação inteira é desfeita com mensagem clara.
- **Tudo numa transação só.** Qualquer erro desfaz tudo, sem banco pela metade.
- **Não chama nada de fora:** nada de Google, Groq ou e-mail. `google_event_id`
  fica nulo, e não se cria `integracao_google`.
- **Não grava `interacao_ia`.**
- **Não grava `log_auditoria`.** A auditoria registra ações reais; linhas
  inventadas seriam um registro falso. A tela de Auditoria vai mostrar o que
  acontecer de verdade na apresentação (logins, cadastros, leituras de
  prontuário).
- **Senha:** o script não pergunta nada. Ele lê a senha do psicólogo de uma
  variável nova do `.env`, `DEMO_SENHA_PSICOLOGO`, que o Erick preenche. Ela é
  opcional para o resto do sistema e só o script a usa. Vazia, o script recusa
  rodar e explica o que preencher. A senha passa pelas mesmas regras de senha
  do sistema, e a conta nasce com `senha_provisoria` falso. **Nenhuma senha
  fica no código** (o repositório está no GitHub), no log ou na saída.
  Acrescente a variável ao `.env.example`, vazia, e à lista do `conftest.py`.
- **No fim, imprime só um resumo:** quantidades criadas e o e-mail de login.
  Nunca imprime senha, texto clínico ou CPF.

## Como gravar

- Use o que o sistema já tem: o hash Argon2id, a cifra Fernet do conteúdo
  clínico e os repositórios. **Não** escreva SQL com texto clínico em claro, e
  não grave hash ou cifra feitos de outro jeito.
- Algumas regras de serviço impedem criar dados no passado (por exemplo, criar
  agendamento com início já passado). Nesses casos, grave pelo repositório,
  respeitando todas as regras do banco. **Liste no plano cada regra de serviço
  que o script contorna e o motivo.** Regras do banco (CHECK, EXCLUDE, triggers)
  nunca são contornadas: nada de desligar trigger.
- Cobrança: siga exatamente a regra do sistema (em que momento nasce, com que
  valor, vencimento, falta com e sem cobrança, cancelamento pelo paciente com a
  decisão de cobrar). Reaproveite a função que já calcula isso, se existir; se
  não der, diga no plano como fica igual.

## Datas relativas ao dia em que roda

Nenhuma data fixa. Tudo é calculado a partir de hoje, no `FUSO_HORARIO`, com o
`app/tempo.py`, para que, rodando na véspera da reunião, sempre haja dados em
"hoje", "esta semana", "semana passada", "este mês", "mês passado" e horários
livres "amanhã" e "semana que vem".

- Atendimentos só dentro da grade de horários do psicólogo, sem sobreposição.
- O que é `realizado` ou `falta` está sempre no passado; o que é `agendado` ou
  `confirmado`, sempre no futuro.
- Hoje: atendimentos mais cedo já realizados e mais tarde ainda agendados,
  quando a hora em que o script roda permitir.
- Dia 1 do mês, segunda-feira e domingo não podem quebrar nada. Diga no plano
  como o "este mês" fica com dados mesmo no começo do mês.

## O que criar

Valores aproximados; ajuste no plano se algo ficar melhor para a demonstração.

**Usuário**
- Só um psicólogo, com CRP fictício no formato aceito pelo sistema e e-mail
  com domínio fictício que passe na mesma validação de e-mail do sistema.
- Sem secretária: se precisar, o Erick cria pela tela.

**Configuração do psicólogo**
- Sessão de 50 minutos, 24 horas de antecedência para cancelar, cobra falta e
  cobra cancelamento tardio.
- Grade de segunda a sexta, manhã e tarde.

**Pacientes (uns 6)**
- Nomes fictícios comuns, sem pessoa pública e sem nomes já usados nos prints
  antigos.
- **CPFs com dígito verificador inválido de propósito**, para nunca coincidirem
  com o de uma pessoa real. Isso funciona porque a demonstração usa
  `VALIDAR_DIGITO_CPF=false`; registre no README.
- Telefones fictícios.
- Variedade: um menor de idade com responsável legal (mãe), um com nome social,
  um com contato de emergência, valores de sessão diferentes, um paciente
  inativo com prontuário encerrado por alta.

**Agenda (das últimas 6 semanas até as próximas 2)**
- Séries semanais (`grupo_recorrencia_id`) para alguns pacientes, além de
  atendimentos avulsos.
- Maioria `realizado`, algumas `falta` (com e sem cobrança), cancelamentos pelo
  paciente e pelo profissional, e futuros `agendado` e `confirmado`.
- Modalidades presencial e online.
- Horários livres de propósito amanhã e na semana que vem.

**Prontuário**
- Um prontuário por paciente atendido, com demanda inicial e objetivos.
- Sessões finalizadas na maioria dos realizados, uma em rascunho, uma com
  adendo e alguns realizados **sem** sessão, para o indicador "Sessões sem
  registro" da tela inicial.
- **Textos clínicos curtos, neutros e claramente de demonstração.** Nada que
  pareça caso real. Tudo cifrado.

**Financeiro**
- Cobranças pagas, parciais, pendentes e algumas vencidas, para o indicador
  "Cobranças vencidas".
- Formas de pagamento variadas, registradas pelo psicólogo.
- Uma cobrança cancelada por isenção.

## Limpeza

O banco foi feito para não deixar apagar histórico clínico (sessão finalizada,
adendo, encerramento, auditoria), e isso não muda. Por isso, **não** faça script
que apague dados desligando trigger ou mexendo em regra.

Proponha no plano o jeito de começar de novo. A sugestão é o README ensinar a
recriar o banco pelo pgAdmin (apagar o banco, criar de novo, rodar o `001`, o
`002` e o `003`, criar o administrador e rodar o script). Isso vale para a
máquina pessoal; no banco de desenvolvimento, os dados de demonstração podem
simplesmente ficar.

Deixe no README como rodar o script nas duas máquinas e como conferir pelo
frontend. Não leia o `.env` e não peça nenhum valor dele.

## Testes

Além de manter toda a suíte passando:

- **Popula de verdade:** num banco de teste vazio, o script cria as quantidades
  esperadas de cada tabela e termina com commit.
- **Convive com dados existentes:** num banco que já tem outro psicólogo, com
  pacientes, agenda e cobranças, o script roda, e nenhuma linha que já existia
  muda. As funções da IA e os indicadores do outro psicólogo continuam com os
  mesmos números.
- **Proteções:** recusa quando o psicólogo de demonstração já existe, em
  produção e com `DEMO_SENHA_PSICOLOGO` vazia ou fora das regras de senha, sem
  gravar nada.
- **Tudo ou nada:** um erro forçado no meio não deixa nenhuma linha nova.
- **Cifra:** o conteúdo clínico abre com a cifra do sistema, e nenhuma coluna
  `bytea` contém o texto em claro.
- **Senha:** o hash confere com a senha da variável, a conta nasce com
  `senha_provisoria` falso, e a senha não aparece na saída nem no log.
- **Datas:** com o "hoje" simulado numa segunda, numa sexta, num domingo e no
  dia 1 do mês, nenhum atendimento cai fora da grade, nenhum `realizado` está
  no futuro e nenhum `agendado` está no passado.
- **Serve para a demonstração:** chamando direto as funções da IA, há
  atendimentos realizados "esta semana" e "mês passado", faltas "este mês",
  cobranças pendentes e horários livres "amanhã". Os três indicadores da tela
  inicial vêm diferentes de zero.
- **Nada sai do sistema:** nenhuma requisição HTTP ao Google ou ao Groq durante
  o script.
- **Sem registros inventados:** `log_auditoria` e `interacao_ia` vazios depois
  do script.
- **CPFs:** todos com dígito verificador inválido.

Ao terminar, rode a suíte completa no banco local e informe o resultado. Versão
0.24.0.

## Pontos que precisam de decisão do Erick

Se algum destes aparecer, pergunte antes de decidir:

1. Qualquer biblioteca nova ou mudança no banco.
2. Contornar uma regra de serviço que não seja de data no passado.
3. Gravar linhas de auditoria ou de `interacao_ia`.
4. Qualquer forma de apagar dados.
