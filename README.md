# GeoRisk SC · V69 · Versión para retroalimentación de usuarios

1. Extrae la carpeta completa en una ubicación nueva.
2. Abre `index.html` con Live Server en VS Code, o ejecuta `INICIAR_GEORISK.bat` con Python 3 y entra a `http://localhost:8000`.
3. Recarga con **Ctrl + F5** y pulsa **Iniciar**. Mantén encendido el servidor; no abras el HTML con doble clic.

Para Azure Static Web Apps, publica todo el contenido de esta carpeta, con `index.html` y `staticwebapp.config.json` en la raíz. El inicio es directo, sin autenticación de usuario.

`js`, `css`, `assets` y `data` mantienen la arquitectura. Se conserva una carpeta depurada, sin pruebas, respaldos ni documentación histórica.

**Rutas y NOM-012:** selecciona el tipo de conexión. GeoRisk aplica automáticamente el PBV y largo de referencia general ET/A de esa configuración y el ancho/alto máximos generales; no se requiere capturarlos. Son una envolvente conservadora de evaluación, no las medidas reales de la unidad. Puedes ajustar cualquier campo de forma opcional, y los campos vacíos mantienen la referencia. Cambiar de conexión restablece el perfil automático. El selector de tipo de camino sólo sirve para comparar la tabla, sin asignar esa clase a las rutas. Se buscan hasta tres corredores distintos; puede haber uno o dos. Las restricciones conocidas de peso, dimensiones o acceso bloquean su selección. Una clasificación oficial incompatible bloquea incluso un tramo corto. OSRM usa automóvil y SAKBÉ distingue ejes: ninguno acredita por sí solo cumplimiento integral de NOM-012. La clasificación ET/A/B/C/D faltante queda pendiente, sin sustituirla por jerarquía OSM. Deben verificarse pesos por eje, permisos y accesos locales. Las tablas corresponden a la referencia NOM-012-SCT-2-2017; no se aplican incrementos especiales de peso sin autorización.

**Esfuerzos y reporte:** un solo comparativo, siete categorías que cubren todo el recorrido y valores en km/%. Las estimaciones permanecen identificadas. El mapa térmico panorámico del reporte se prepara en segundo plano, conservando la ruta completa. La exportación no espera indefinidamente consultas externas; si falla la cartografía, identifica el esquema utilizado.

**Controles y búsqueda:** Mapa oculta todos los paneles y controles, conserva la atribución cartográfica y deja Mostrar paneles. Salir regresa a Iniciar. Para destinos externos, escribe dirección o población y pulsa Buscar ubicación fuera del catálogo; también acepta latitud, longitud. Las sugerencias al escribir usan sólo el catálogo local.

**Asistente:** el icono de conversación abre la carga de `.xlsx` o `.csv`. Descarga la plantilla, elige hoja y fila de encabezados, confirma columnas y calcula pares por fila o una matriz desde varios orígenes CEMEX/propios. Acepta coordenadas juntas o separadas. Exporta Excel con resumen, detalle y matriz/origen más cercano, o reporte imprimible/PDF. Máximo 20 MB, 5,000 filas, 60 orígenes por matriz y 1,000 pares por lote; se muestra avance y permite cancelar. Para `.xls`, guarda primero como `.xlsx`. El archivo se lee localmente; al calcular se envían coordenadas a OSRM. Las distancias son por carretera y no se sustituyen por línea recta ante errores. El asistente es una herramienta guiada de cálculo, sin dependencia de un servicio de IA.

**Cartografía:** Esri World Street Map/Topo raster son servicios heredados sin nuevas actualizaciones; el mapa no se presenta como la edición más reciente ni como tránsito en vivo. El relieve y RNC tienen sus propias fechas de origen. Consultar fuentes dentro de la aplicación.

Para actualizar peajes con el servidor Python, instala `pip install -r requirements-peajes.txt`. Se conservan `scripts/update_capufe.py` y `scripts/update_viapass.py`. En Azure estático, esos scripts no se ejecutan automáticamente: el catálogo incluido sigue disponible. Para reconstruir el índice vial con un CSV nuevo usa `python scripts/build_rnc_index.py --source RUTA_AL_CSV`.

CAPUFE muestra documento, página cuando existe y vigencia por cobro; otros operadores se identifican por separado. Un intervalo indica tramos posibles, y falta de casetas/tarifas no significa costo cero.

Las fotografías conservan sus fuentes en `assets/fotografias-portada.json`; las plazas de cobro, en `data/toll-locations-source.json`. El lector Excel JSZip incluye sus licencias en el propio archivo. Se conserva la auditoría de clientes.

Los servicios públicos tienen disponibilidad y límites propios. Nominatim se consulta de forma explícita y se serializa a una consulta por segundo por navegador, con caché; su límite es para toda la aplicación. Para varios usuarios simultáneos, se requiere un proveedor de geocodificación con capacidad contratada o un servicio propio. Política: https://operations.osmfoundation.org/policies/nominatim/.

Se validaron lectura/exportación Excel, cálculos, cancelación, restricciones, peajes y regresiones de la aplicación. El despliegue en tu Azure y la presentación en navegadores de los usuarios requieren una revisión en ese entorno.

**Rutas frecuentes:** Centro de análisis → Rutas frecuentes incluye Trazar ruta y Eliminar. Las nuevas guardadas conservan geometría, coordenadas y perfil de conexión, y evitan búsquedas y ruteo al recuperarlas. Los registros anteriores sólo conservaban nombres: se consultan automáticamente una vez al abrirlos; vuelve a guardarlos para conservar la geometría. IRA, peajes y restricciones se actualizan al recuperar el recorrido. Se conservan hasta 20 registros por navegador y se avisa si el almacenamiento no permite guardar.

**Urbano en esfuerzos:** siempre aparece en la leyenda del comparativo, tabla, CSV y reporte, incluso con 0 km. Un cero sin evidencia cartográfica no acredita que el recorrido sea rural. Se conservan los cortes exactos en límites urbanos y las siete categorías.

**Maps:** los enlaces solicitan conducción y navegación, con hasta tres puntos intermedios compatibles con móviles. En PC se abre vista previa; en móvil requiere app, GPS y cercanía al origen. Google puede recalcular la ruta y no recibe la clasificación IRA ni certifica NOM-012.

**Fotos en el asistente:** Adjuntar foto acepta PNG/JPG/WEBP (hasta 10 MB/40 MP), de una en una. OCR local identifica etiquetas Origen/Destino y coordenadas impresas; muestra la lectura para confirmar. Los nombres se buscan automáticamente en el catálogo o Nominatim; si hay varias ubicaciones debes elegir una. El cálculo conserva distancia por carretera, tiempo, total de pares y exportación Excel/PDF. No se deducen coordenadas fiables de una imagen de mapa sin texto ni se garantiza lectura perfecta de escritura manual/tablas complejas. Los recursos OCR necesarios se incluyen y se cargan sólo al adjuntar foto; la imagen no se envía a un servidor. Se envía el texto de ubicaciones externas al geocodificador y las coordenadas confirmadas a OSRM. Las licencias están en assets/vendor/ocr/LICENSE.txt.

Despliegue Azure V69
