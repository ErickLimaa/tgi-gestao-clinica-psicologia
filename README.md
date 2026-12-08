# MindCare

Sistema web de gestão para consultórios de psicologia, com agenda, prontuário eletrônico, controle financeiro e um assistente de IA que **nunca acessa o conteúdo clínico**.

Desenvolvido como Trabalho de Graduação Interdisciplinar (TGI) do curso de Ciência da Computação da Universidade Cruzeiro do Sul, em 2026.

![Tela inicial do MindCare](docs/img/tela_inicial.png)

## Sobre o projeto

Muitos psicólogos trabalham como autônomos, sem equipe administrativa, e controlam agenda, prontuários e cobranças em anotações e planilhas. O MindCare junta tudo isso num sistema só, com as decisões de projeto orientadas pela LGPD (Lei nº 13.709/2018) e pela Resolução CFP nº 001/2009, que trata do registro documental do psicólogo.

## Funcionalidades

- **Perfis de acesso:** psicólogo, secretária e administrador, cada um vendo só o que precisa. A secretária não acessa prontuários.
- **Pacientes:** cadastro com nome social e responsável legal para menores. Paciente é desativado, nunca apagado.
- **Agenda:** visões de dia, semana e mês, sugestão de horários livres, atendimentos recorrentes e integração com o Google Calendar. O evento no Google leva só "Atendimento (presencial)" e o horário, sem dados do paciente.
- **Prontuário:** registro de sessões com rascunho e finalização. A sessão finalizada não pode ser alterada, só corrigida por adendo. O conteúdo clínico fica cifrado no banco.
- **Financeiro:** cobrança gerada ao marcar o atendimento como realizado, regras para falta e cancelamento tardio, e pagamentos parciais.
- **Assistente de IA:** responde sobre agenda e finanças e sugere agendamentos e cancelamentos, que só são gravados com a aprovação do psicólogo.
- **Auditoria:** registra quem fez cada ação, inclusive leituras de prontuário, sem copiar o conteúdo.

## Privacidade e segurança

- **Assistente de IA sem dados identificáveis.** O paciente é citado com `@` e enviado ao modelo como `@P1`, nunca pelo nome. O modelo não lê o banco, só escolhe uma das funções do sistema, e o back-end devolve números agregados. Perguntas sobre conteúdo clínico são recusadas.
- **Conteúdo clínico cifrado** com Fernet, com suporte à troca de chaves sem perder os registros antigos.
- **Senhas** guardadas com Argon2id. Usuário novo recebe senha provisória e precisa trocá-la no primeiro acesso.
- **Tokens JWT com finalidade.** Um token de recuperação de senha não vale como login, por exemplo.
- **Saída automática** após 30 minutos sem uso.
- **Regras críticas no próprio banco:** a agenda não aceita horários sobrepostos (restrição de exclusão), a sessão finalizada é imutável e a auditoria só aceita inclusão. São 15 tabelas e 91 restrições nomeadas.

## Tecnologias

| Camada | Tecnologias |
|---|---|
| Front-end | React, TypeScript, Vite, MUI, FullCalendar, React Router |
| Back-end | Python 3.13, FastAPI, Pydantic, psycopg 3 (SQL explícito, sem ORM), Argon2id, PyJWT, cryptography (Fernet), httpx |
| Banco de dados | PostgreSQL 17 |
| Integrações | Google Calendar API (OAuth 2.0), Groq com o modelo gpt-oss-120b, SMTP |
| Testes | pytest, Vitest, Testing Library |

## Testes

- 928 testes automatizados no back-end (pytest, contra um PostgreSQL real)
- 599 testes no front-end (Vitest e Testing Library)
- 59 verificações executadas diretamente no banco, tentando quebrar as regras

Os testes também conferem que nenhum nome, CPF, telefone ou e-mail de paciente aparece nos eventos do Google Calendar nem nas requisições ao modelo de IA.

## Como rodar localmente

Requisitos: Python 3.13, Node.js LTS e PostgreSQL 17.

1. Crie um banco no PostgreSQL e execute, em ordem, os scripts de `backend/sql/` (`001`, `002` e `003`).
2. No `backend`, crie um ambiente virtual e instale as dependências:
   ```
   python -m venv .venv
   pip install -r requirements.txt -r requirements-dev.txt
   ```
3. Copie `backend/.env.example` para `backend/.env` e preencha seguindo os comentários do arquivo. **Nunca envie o `.env` para o repositório.**
4. Suba o back-end e crie o primeiro administrador:
   ```
   uvicorn app.main:app --reload
   python -m app.criar_admin
   ```
5. Opcional: gere uma clínica de demonstração, com dados fictícios, a partir de `DEMO_SENHA_PSICOLOGO` no `.env`:
   ```
   python -m app.dados_demo
   ```
6. No `frontend`, copie o `.env.example` para `.env` e rode:
   ```
   npm ci
   npm run dev
   ```
7. Acesse http://localhost:5173.

Os detalhes de cada parte estão em `backend/README.md` e `frontend/README.md`.

## Limitações e próximos passos

- O sistema ainda não foi avaliado por psicólogos em uso real.
- Não está publicado em servidor; roda localmente.
- Próximos passos: relatório mensal para facilitar a emissão de recibos no Receita Saúde, anonimização de pacientes inativos após o prazo de guarda e um modelo de IA executado no próprio servidor.

## Equipe

- Erick Lima Prudêncio da Silva
- Guilherme Pereira Fagundes
- Roberto Belotti Filho

## Licença

A definir pela equipe.
