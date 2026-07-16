# Projeto-Estacionamento-ESMA001-23SB
Projeto do curso de Soluções para Desafios de Engenharia

Sistema de estacionamento automático rodando em uma Raspberry Pi 4: detecta
veículos em tempo real com YOLOv8n (CPU only) na imagem da câmera CSI e indica
quais vagas cadastradas estão ocupadas. Backend em FastAPI, frontend simples
em HTML/JS puro (sem estilo visual — planejado reescrever em React depois).

## Requisitos

- Raspberry Pi 4 com câmera CSI (Pi Camera Module) e `picamera2`/`libcamera`
  já instalados via `apt` (padrão no Raspberry Pi OS mais recente).
- Python 3.11+ com suporte a `venv`.

## Setup

```bash
python3 -m venv --system-site-packages venv
source venv/bin/activate
pip install -r requirements.txt
```

O `--system-site-packages` é necessário para o venv enxergar o `picamera2` e o
`libcamera` instalados no sistema (não são pacotes do PyPI).

## Rodando

```bash
source venv/bin/activate
uvicorn app.main:app --host 0.0.0.0 --port 8000
```

Acesse `http://<ip-da-raspberry>:8000/` no navegador. Na primeira execução,
o `ultralytics` baixa automaticamente os pesos do YOLOv8n (`models/yolov8n.pt`).

Na página é possível:

- Ver o vídeo da câmera com as detecções de veículos e vagas anotadas.
- Criar uma nova vaga (polígono): clique em "Nova vaga", clique na imagem para
  marcar os pontos do polígono e clique em "Concluir vaga".
- Editar ou remover vagas existentes na tabela abaixo do vídeo.
