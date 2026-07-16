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

Ou usando o script pronto (ativa o venv e sobe o servidor na porta informada):

```bash
./start.sh 8000
```

Acesse `http://<ip-da-raspberry>:8000/` no navegador. Na primeira execução,
o `ultralytics` baixa automaticamente os pesos do YOLOv8n (`models/yolov8n.pt`).

Na página é possível:

- Ver o vídeo da câmera **ao vivo** em 1280x720 (~20 fps, medido ~26 fps de
  captura+encode puro no Pi 4), com as detecções de veículos e vagas anotadas
  sobrepostas.
- Criar uma nova vaga (polígono): clique em "Nova vaga", clique na imagem para
  marcar os pontos do polígono e clique em "Concluir vaga".
- Editar ou remover vagas existentes na tabela abaixo do vídeo.
- Definir o intervalo entre inferências do YOLO (padrão 5s) e acompanhar a
  contagem regressiva até o próximo ciclo — só a inferência é periódica, o
  vídeo continua ao vivo o tempo todo.
- Recarregar, sem reiniciar o servidor, os parâmetros de `data/settings.json`.

## Configurações de câmera/inferência (`data/settings.json`)

Gerado automaticamente com valores padrão na primeira execução. Pode ser
editado manualmente e recarregado em tempo real pelo botão "Recarregar
configurações" na página (ou `POST /api/settings/reload`):

```json
{
  "jpeg_quality": 90,
  "confidence_threshold": 0.4,
  "capture_fps": 20,
  "camera_controls": {
    "Brightness": 0.0,
    "Contrast": 1.0,
    "Saturation": 1.0,
    "Sharpness": 1.0
  }
}
```

- `jpeg_quality`: qualidade do JPEG enviado no stream (0-100).
- `confidence_threshold`: limiar de confiança do YOLO — detecções abaixo
  desse valor são descartadas.
- `capture_fps`: taxa de captura/anotação/envio do vídeo ao vivo. Independente
  do intervalo de inferência — pode subir bastante sem afetar o YOLO (medido
  até ~26 fps de captura+encode puro em 1280x720 no Pi 4; 20 deixa folga de
  CPU para os ciclos de inferência, que ainda assim causam uma breve pausa no
  vídeo quando disparam).
- `camera_controls`: controles de imagem do picamera2, aplicados via
  `set_controls` sem reiniciar a câmera.

## API

- `GET /api/spots` / `POST /api/spots` / `PUT /api/spots/{id}` / `DELETE /api/spots/{id}`
- `GET /api/status` — intervalo atual, segundos restantes até a próxima
  inferência e os settings em vigor.
- `POST /api/inference_interval` — `{"seconds": 5}`, altera o intervalo entre
  inferências em tempo real.
- `POST /api/settings/reload` — relê `data/settings.json` e aplica na hora.
