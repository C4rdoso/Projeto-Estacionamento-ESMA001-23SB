"""Detecção automática de vagas: âncoras ArUco (delimitam a zona de
detecção) + contornos de linha filtrados por essa zona. Adaptado de
app/parking_detector.py (script de teste manual, com cv2.imshow/janela
própria de câmera) para rodar sobre os frames já capturados pelo
DetectionWorker, sem abrir uma segunda instância da câmera.
"""
import cv2
import numpy as np

# Vértice interno de cada âncora (o canto que aponta para dentro da vaga),
# na ordem devolvida por cv2.aruco: 0=sup-esq, 1=sup-dir, 2=inf-dir, 3=inf-esq.
INNER_CORNER_INDEX = {0: 2, 1: 3, 2: 0, 3: 1}
REQUIRED_ANCHOR_IDS = (0, 1, 2, 3)


class AutoSpotDetector:
    def __init__(self):
        aruco_dict = cv2.aruco.getPredefinedDictionary(cv2.aruco.DICT_4X4_250)
        aruco_params = cv2.aruco.DetectorParameters()
        self._aruco_detector = cv2.aruco.ArucoDetector(aruco_dict, aruco_params)

    def detect_anchors(self, frame: np.ndarray, margin: float):
        """Detecta as âncoras ArUco (ids 0-3) no frame e calcula a zona de
        detecção deslocando cada âncora em direção ao centro da vaga (ou para
        fora, com margem negativa/positiva). Retorna (found, anchors, zone):
        found indica se as 4 âncoras foram localizadas; anchors mapeia
        id -> (x, y); zone é [anchors[0..3]] pronto para uso como polígono,
        ou None se alguma âncora estiver faltando."""
        corners, ids, _ = self._aruco_detector.detectMarkers(frame)
        anchors = {}
        if ids is not None:
            for index, marker_id in enumerate(ids.flatten()):
                marker_id = int(marker_id)
                if marker_id not in INNER_CORNER_INDEX:
                    continue
                pts = corners[index].reshape((4, 2))
                center_x = float(np.mean(pts[:, 0]))
                center_y = float(np.mean(pts[:, 1]))
                inner_x, inner_y = pts[INNER_CORNER_INDEX[marker_id]]
                direction_x = float(inner_x) - center_x
                direction_y = float(inner_y) - center_y
                anchors[marker_id] = (
                    center_x + direction_x * margin,
                    center_y + direction_y * margin,
                )

        found = all(i in anchors for i in REQUIRED_ANCHOR_IDS)
        zone = [anchors[i] for i in REQUIRED_ANCHOR_IDS] if found else None
        return found, anchors, zone

    def detect_contours(
        self,
        frame: np.ndarray,
        zone,
        canny_low: int,
        canny_high: int,
        blur_kernel: int,
        min_area: float,
        max_area: float,
    ):
        """Roda a detecção de contornos (blur + Canny + convex hull),
        descartando corpos convexos fora da zona ou com área fora dos
        limiares informados. Retorna uma lista de polígonos (cada um uma
        lista de pontos [x, y])."""
        gray = cv2.cvtColor(frame, cv2.COLOR_BGR2GRAY)
        k = blur_kernel if blur_kernel % 2 == 1 else blur_kernel + 1
        blurred = cv2.GaussianBlur(gray, (k, k), 0)
        edges = cv2.Canny(blurred, canny_low, canny_high)
        contours, _ = cv2.findContours(edges, cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_SIMPLE)

        zone_polygon = np.array(zone, dtype=np.int32)
        results = []
        for cnt in contours:
            hull = cv2.convexHull(cnt)

            inside = True
            for p in hull:
                x, y = p[0]
                if cv2.pointPolygonTest(zone_polygon, (float(x), float(y)), False) < 0:
                    inside = False
                    break
            if not inside:
                continue

            area = cv2.contourArea(hull)
            if area < min_area or area > max_area:
                continue

            results.append(hull.reshape(-1, 2).astype(float).tolist())

        return results
