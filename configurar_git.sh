#!/usr/bin/env bash
# Configura o repositório Git do TCC (Sistema de Gestão para Clínicas de Psicologia).
#
# Uso (na pasta raiz do projeto; no Windows, use o Git Bash):
#   bash configurar_git.sh                      # só cria o repositório local
#   bash configurar_git.sh <URL-do-GitHub>      # cria e envia para o GitHub
#
# Estrutura esperada:
#   backend/   -> API FastAPI (entregue por etapas)
#   frontend/  -> React (futuro)
set -euo pipefail

URL_REMOTO="${1:-}"

if ! command -v git >/dev/null 2>&1; then
  echo "ERRO: Git não encontrado. Instale em https://git-scm.com e rode de novo." >&2
  exit 1
fi

# 1. Identidade do autor (só pergunta se ainda não estiver configurada)
if [ -z "$(git config --global user.name || true)" ]; then
  read -r -p "Seu nome para os commits: " NOME
  git config --global user.name "$NOME"
fi
if [ -z "$(git config --global user.email || true)" ]; then
  read -r -p "Seu e-mail (o mesmo da conta do GitHub): " EMAIL
  git config --global user.email "$EMAIL"
fi

# 2. Repositório local com a branch principal "main"
if [ -d .git ]; then
  echo "Repositório Git já existe nesta pasta; pulando o 'git init'."
else
  git init -b main   # requer Git 2.28 ou superior
fi

# 3. Arquivos mínimos
if [ ! -f .gitignore ]; then
  echo "ERRO: .gitignore não encontrado. Copie o .gitignore entregue junto com este script." >&2
  exit 1
fi
mkdir -p backend frontend
[ -f backend/.gitkeep ]  || : > backend/.gitkeep
[ -f frontend/.gitkeep ] || : > frontend/.gitkeep
if [ ! -f README.md ]; then
  cat > README.md <<'LEIAME'
# Sistema de Gestão para Clínicas de Psicologia (TGI)

- `backend/`: API em Python/FastAPI + PostgreSQL
- `frontend/`: interface em React (em desenvolvimento)
LEIAME
fi

# 4. Proteção: nunca versionar arquivos .env
if git ls-files --error-unmatch .env >/dev/null 2>&1; then
  echo "ERRO: o arquivo .env está versionado. Remova com: git rm --cached .env" >&2
  exit 1
fi

# 5. Primeiro commit (só se houver algo novo)
git add .gitignore README.md backend/.gitkeep frontend/.gitkeep
if git diff --cached --quiet; then
  echo "Nada novo para commitar."
else
  git commit -m "chore: estrutura inicial do repositório"
fi

# 6. Envio para o GitHub (opcional)
if [ -n "$URL_REMOTO" ]; then
  if git remote get-url origin >/dev/null 2>&1; then
    echo "Remoto 'origin' já existe: $(git remote get-url origin)"
  else
    git remote add origin "$URL_REMOTO"
  fi
  git push -u origin main
fi

echo "Pronto. Branch atual: $(git branch --show-current)"
