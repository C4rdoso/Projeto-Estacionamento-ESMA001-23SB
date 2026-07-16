#!/bin/bash
# Inicia o servidor do estacionamento automático.
# Uso: ./start.sh <porta>
set -euo pipefail

if [ -z "${1:-}" ]; then
  echo "Uso: $0 <porta>" >&2
  exit 1
fi

PORT="$1"
DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
cd "$DIR"

if [ ! -d "venv" ]; then
  echo "venv não encontrado em $DIR. Crie com: python3 -m venv --system-site-packages venv" >&2
  exit 1
fi

source venv/bin/activate
exec uvicorn app.main:app --host 0.0.0.0 --port "$PORT"
