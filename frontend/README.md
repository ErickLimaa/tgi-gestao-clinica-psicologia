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
   - O menu lateral mostra "Início" e "Pacientes", que todos os perfis veem.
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
