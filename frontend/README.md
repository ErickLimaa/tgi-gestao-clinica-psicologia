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
   - O menu lateral mostra só "Início". Na F1, essa é a única tela. As
     próximas etapas acrescentam as telas de cada perfil, e o menu passa a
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
