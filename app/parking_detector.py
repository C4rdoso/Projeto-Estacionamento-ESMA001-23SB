import cv2
import time
import numpy as np

from picamera2 import Picamera2
from libcamera import controls

picam2 = Picamera2()

config = picam2.create_preview_configuration(
    main={"size": (960, 960), "format": "RGB888"},
    raw={"size": picam2.sensor_resolution },
    controls={
        "AeEnable": True,
        "AeExposureMode": controls.AeExposureModeEnum.Short,
                
        "ExposureTime": 25000,
        "AnalogueGain": 1.0,
                
        "AwbMode": controls.AwbModeEnum.Indoor,
                
        "Sharpness": 1.5,
        "Contrast": 1.5,
    }
)

picam2.configure(config)
picam2.start()

time.sleep(2)

def nothing(x):
    pass

# ==========================================
# LOOP PRINCIPAL
# ==========================================
try:
    #Cria a janela de visualização
    window_name = "Deteccao por contraste"
    cv2.namedWindow(window_name)
    
    # 1. Specify the target dictionary (e.g., 6x6 grid with 250 unique variants)
    aruco_dict = cv2.aruco.getPredefinedDictionary(cv2.aruco.DICT_4X4_250)

    # 2. Define the detection settings
    aruco_params = cv2.aruco.DetectorParameters()

    # 3. Create the detector instance (OpenCV 4.7.0+)
    aruco_detector = cv2.aruco.ArucoDetector(aruco_dict, aruco_params)
    
    # 4. Define a margem das bordas da zona de detecção e relação as ancoras
    anchor_margin = -1.5;

    #Determina qual a vértice de dentro de cada ancora
    inner_corner_index = {
        0: 2, #Inferior direito
        1: 3, #Inferior esquerdo
        2: 0, #Superior esquerdo
        3: 1, #Superior direito
    }
    
    #Determina quais marcadores arucos devem ser utilizados
    required_ids = [0, 1, 2, 3]

    while True:
        #Obtém a imagem da câmera e a rotaciona
        raw_frame = picam2.capture_array()
        raw_frame = cv2.rotate(raw_frame, cv2.ROTATE_90_COUNTERCLOCKWISE)
        
        #Detecta os marcadores aruco
        corners, ids, rejected = aruco_detector.detectMarkers(raw_frame)
        
        #Região de interesse será determinada pelas ancoras (marcadores arucos)
        roi_area = dict()

        #Verifica se ao menos um marcador aruco foi detectado
        if ids is not None:
            #Achata o array bidimensional de ids em um array unidimensional para facilitar a iteração
            detected_ids = ids.flatten()
            
            #Itera cada ancora encontrada pelo id
            for index in range(len(detected_ids)):
                #Extrai os dados da ancora atual
                current_anchor_id = detected_ids[index]
                current_anchor_corners = corners[index].reshape((4,2))
                
                #Testa se o id do marcador existe na lógica
                if current_anchor_id not in inner_corner_index:
                    continue
                
                #Encontra o centro da ancora
                anchor_center_x = int(np.mean(current_anchor_corners[:, 0]))
                anchor_center_y = int(np.mean(current_anchor_corners[:, 1]))
                
                #Encontra as coordenadas da vértice de dentro de cada ancora
                inner_corner_x, inner_corner_y = current_anchor_corners[
                    inner_corner_index[current_anchor_id]
                ]
                
                #Determina o vetor de direção partindo do centro para a vértice de fora
                direction_x = inner_corner_x - anchor_center_x
                direction_y = inner_corner_y - anchor_center_y
                
                #Popula o dicionário com as vértices da zona de interesse considerando a margem
                roi_area[current_anchor_id] = (int(anchor_center_x + direction_x * anchor_margin), int(anchor_center_y + direction_y * anchor_margin))
                cv2.circle(raw_frame, roi_area[current_anchor_id], 4, (0, 0, 255), -1)
                
            #Overlay visual boundaries and ID text directly onto the image
            cv2.aruco.drawDetectedMarkers(raw_frame, corners, ids)
        
        #Caso todos os marcadores tenham sido encontrados
        if all(i in roi_area for i in required_ids):
            roi_polygon = np.array([
                roi_area[0],
                roi_area[1],
                roi_area[2],
                roi_area[3]
            ], dtype=np.int32)
        
            #Converte a imagem da câmera em preto e branco
            gray_frame = cv2.cvtColor(raw_frame,cv2.COLOR_BGR2GRAY)
            
            #Borra a imagem para destacar melhor as linhas
            kernel_size = 5
            blur_gray = cv2.GaussianBlur(gray_frame,(kernel_size, kernel_size),0)
            
            #Obtém os contornos de linha por meio de limiares ajustáveis e armazena em uma máscara
            low_threshold = 50
            high_threshold = 150
            edges = cv2.Canny(blur_gray, low_threshold, high_threshold)
            
            #Obtém os contornos na máscara
            contours, _ = cv2.findContours(edges, cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_SIMPLE)
            
            for cnt in contours:
                #Cria um corpo convexo de acoro com os contornos
                hull = cv2.convexHull(cnt)
                
                #Testa a caixa de colisão do polígono com a região de interesse
                inside = True

                for p in hull:
                    x, y = p[0]

                    if cv2.pointPolygonTest(roi_polygon, (float(x), float(y)), False) < 0:
                        inside = False
                        break

                if not inside:
                    continue
                    
                #Calcula a área do corpo convexo para permitir uma filtragem
                area = cv2.contourArea(hull)

                if area > 5000:
                    #Desenha os corpos convexos
                    cv2.drawContours(raw_frame, [hull], -1, (0, 0, 255), 3)

        cv2.imshow(
            window_name,
            raw_frame
        )

        if cv2.waitKey(1) & 0xFF == ord("q"): break

finally:

    cv2.destroyAllWindows()
    picam2.stop()
