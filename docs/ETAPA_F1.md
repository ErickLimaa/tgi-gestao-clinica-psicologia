# Etapa F1: Base do frontend

Objetivo: criar o projeto do frontend e tudo o que as outras telas vão usar:
acesso à API, login, saída, proteção de telas por perfil, layout com menu e
formatação de datas e valores. Nenhuma tela de negócio ainda.

Leia antes o `CLAUDE.md` e o `docs/PLANO_FRONTEND.md`. As decisões F-1 a F-4 e
as regras da seção 3 do plano valem integralmente.

## Bibliotecas

Só as aprovadas no plano. Nesta etapa entram:

- `vite`, `react`, `react-dom`, `typescript`;
- `react-router`;
- `@mui/material`, `@emotion/react`, `@emotion/styled`;
- `@mui/x-date-pickers` e `dayjs` (a configuração do português e do fuso entra
  agora, mesmo que o seletor só seja usado a partir da F2);
- `vitest`, `@testing-library/react` e o que for estritamente necessário para
  eles rodarem, como o ambiente de navegador simulado. Se precisar de mais
  alguma, liste no plano com o motivo.

O FullCalendar entra só na F3. **Nenhuma outra biblioteca** sem aprovação,
inclusive de ícones: se quiser usar o pacote de ícones do MUI, proponha no
plano.

## Estrutura

O projeto fica em `frontend/`, na raiz do repositório. Proponha no plano a
árvore de pastas, seguindo estas ideias: uma pasta para o acesso à API, uma
para autenticação, uma para o layout, uma para utilitários (datas e dinheiro) e
uma por tela, que cada etapa vai acrescentando.

## O que construir

### 1. Configuração

- Endereço da API em `VITE_API_URL`, com padrão `http://localhost:8000`.
- `frontend/.env.example` com essa variável; `.env`, `node_modules` e `dist`
  no `.gitignore`.
- Tema do MUI com o idioma português do Brasil (componentes e seletor de datas).
- `dayjs` em português, com os plugins de fuso, usando `America/Sao_Paulo`.

### 2. Acesso à API

Uma função única, usada por todas as telas, que:

- monta o endereço a partir do `VITE_API_URL`;
- envia o token no cabeçalho `Authorization: Bearer`, quando houver;
- envia e recebe JSON;
- em erro, transforma a resposta no formato da regra 11 (`detalhe` e `erros`)
  num erro tipado, com o código HTTP, para a tela mostrar;
- **401:** apaga o token e leva ao login com a mensagem "Sua sessão expirou.
  Entre novamente.", exceto na própria requisição de login, em que o 401 é só
  "e-mail ou senha inválidos";
- falha de rede: mensagem "Não foi possível conectar ao servidor.";
- nunca escreve no `console` o corpo enviado nem o recebido.

### 3. Autenticação

- Tela de login com e-mail e senha, mostrando o `detalhe` do erro.
- Token no `sessionStorage` (F-4). Nenhum outro dado no armazenamento do
  navegador.
- **Usuário logado:** a tela precisa saber nome, perfil e
  `acesso_administrativo` para montar o menu. Use a rota do backend que devolve
  o usuário logado. **Confira no backend se ela existe.** Se não existir,
  proponha no plano uma rota pequena, por exemplo `GET /api/auth/eu`, com teste
  no backend. Não decodifique o token no frontend para decidir permissão.
- Botão de sair, que apaga o token e volta ao login.
- Já logado, abrir o login leva à tela inicial.

### 4. Proteção de telas

- Telas internas exigem login; sem token, vão para o login.
- Telas podem exigir perfil ou `acesso_administrativo`; sem permissão, mostram
  "Você não tem acesso a esta tela." Lembrando a regra 5 do plano: isso é
  conveniência, quem garante é o backend.

### 5. Layout

- Barra superior com o nome do sistema, o nome do usuário e o botão de sair.
- Menu lateral montado a partir de uma lista de configuração com as telas e os
  perfis de cada uma. Nesta etapa, só a tela inicial existe; cada etapa
  seguinte acrescenta a sua entrada na lista.
- Em tela estreita, o menu vira gaveta que abre por botão.
- Tela inicial simples: saudação com o nome e o perfil. Sem dados de negócio.

### 6. Utilitários

- Data e hora no fuso da clínica e no formato brasileiro (`dd/mm/aaaa`,
  `HH:mm`).
- Dinheiro como `R$ 1.234,56`, a partir do valor em texto devolvido pela API,
  sem passar por número de ponto flutuante.

## Backend

- O `CORS_ORIGENS` precisa aceitar `http://localhost:5173`. Ajuste o
  `backend/.env.example`; o Erick ajusta o próprio `.env`.
- A rota do usuário logado, se for preciso criar.
- Nenhuma outra mudança no backend. A suíte do backend continua passando.

## Documentação

- `CLAUDE.md`: seção nova "Frontend", com as regras da seção 3 do plano, os
  comandos e a regra de bibliotecas.
- `frontend/README.md`: instalar, configurar, rodar, testar e empacotar.
- `docs/PLANO_FRONTEND.md`: marcar a F1 como concluída ao terminar.

## Testes

Com Vitest e Testing Library, no mínimo:

**Acesso à API:** envia o token quando há; não envia quando não há; transforma
o erro no formato da regra 11; 401 apaga o token e leva ao login; 401 no login
não desloga, só mostra o erro; falha de rede dá a mensagem certa.

**Login:** sucesso guarda o token e vai para a tela inicial; erro mostra o
`detalhe`; com token, o login redireciona.

**Proteção:** sem token, tela interna leva ao login; perfil sem permissão vê a
mensagem; o menu mostra só as telas do perfil.

**Utilitários:** datas no fuso e no formato certos, inclusive perto da meia-noite
em UTC; dinheiro com milhar e centavos; valor zero.

**Segurança:** depois de login e navegação, o `sessionStorage` contém só o
token, e o `localStorage` está vazio.

Ao terminar, rode os testes do frontend, o empacotamento (`npm run build`, que
também confere os tipos) e a suíte do backend, se ele tiver mudado. Informe os
resultados. Não faça commit.

## Teste manual, feito pelo Erick

Subir backend e frontend, entrar como administrador e como psicólogo e ver os
menus diferentes; sair; tentar abrir uma tela interna sem login. Deixe no
`frontend/README.md` o passo a passo.

## Pontos que precisam de decisão do Erick

1. Qualquer biblioteca fora da lista, inclusive ícones.
2. Qualquer mudança no backend além do CORS e da rota do usuário logado.
3. Cores e identidade visual além do tema padrão do MUI.
