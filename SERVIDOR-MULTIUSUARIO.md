# SpotiCola como servicio

El servidor guarda cuentas, salas, colas, conexiones y consumo de API. No reproduce ni descarga audio. Cada cliente reproduce YouTube en su propia PC y los móviles envían comandos a esa sala.

## Accesos

- `/app`: registro e inicio de sesión del cliente, sus salas, controles y configuración.
- `/player?room=ID`: reproductor de una sala del cliente. Pulsa **Activar música en esta PC** para vincularlo. Solo una pestaña/PC puede estar vinculada por sala. Abrir otro panel no activa audio.
- `/?room=ID`: control público por QR. No pide cuenta; está sujeto al máximo de dispositivos de la sala.
- `/admin`: administrador del servicio. Muestra clientes, salas y métricas. No carga un reproductor ni puede sustituir al propietario de una sala.

Las salas duran 24 horas. Las cuentas persisten y sus sesiones de acceso duran 24 horas. Los invitados sin actividad liberan cupo a los 90 segundos. Un reproductor sin comunicación pierde su vínculo a los 2 minutos. El cambio de PC se hace con **Mover la reproducción a esta PC**; la anterior se detiene al recibir el cambio. La PC reproductora debe permanecer abierta, despierta y conectada a internet.

## Inicio con Node.js 24

1. Instala dependencias: `npm ci`.
2. Compila: `npm run build`.
3. Configura la clave del administrador: `npm run setup-admin` (terminal interactiva; no muestra ni guarda la clave como texto).
4. Crea `.env` usando `.env.example` y configura las claves de YouTube.
5. Inicia: `npm start`. En Windows también puedes usar `iniciar.bat` y `detener.bat`.
6. Cada cliente crea su propia cuenta en `/app`, crea una sala, activa la PC y comparte su QR.

## URL pública y HTTPS

Para un dominio propio configura `PUBLIC_URL=https://musica.ejemplo.com` y usa un proxy inverso con HTTPS hacia el puerto de Node. `PUBLIC_URL` debe coincidir exactamente con el origen que usan los navegadores. No incluye una ruta. El QR utilizará esa URL, en lugar de una IP privada del servidor. Las cookies de cuenta se marcan Secure cuando se configura HTTPS.

Ejemplo de proxy Nginx (adapta el certificado y el dominio):

```nginx
server {
    listen 443 ssl;
    server_name musica.ejemplo.com;
    ssl_certificate /ruta/fullchain.pem;
    ssl_certificate_key /ruta/privkey.pem;
    location / {
        proxy_pass http://127.0.0.1:3217;
        proxy_set_header Host $host;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
    }
}
```

Mantén el puerto interno de Node sin exposición directa cuando uses el proxy. No se confía en cabeceras de IP de visitantes: los límites de inicio de sesión se aplican a la conexión que llega a Node; detrás de un proxy pueden compartirse entre clientes. Ajusta límites en tu proxy según el uso real.

Con `PUBLIC_URL` activo, la configuración inicial de administrador por HTTP se deshabilita. Usa `npm run setup-admin` en el servidor. La clave administrativa existente se conserva.

## Docker

```sh
docker build -t spoticola .
docker run -d --name spoticola --env-file .env -p 127.0.0.1:3217:3217 -v spoticola-data:/app/.runtime spoticola
docker exec -it spoticola node configure-admin.mjs
```

El contenedor puede escuchar detrás de tu proxy HTTPS. El volumen `.runtime` conserva base de datos y administrador. La imagen no incluye `.env`, claves, datos locales ni dependencias de desarrollo en ejecución. La definición de Docker se entrega preparada; valida la construcción en el servidor donde lo desplegarás.

## Métricas por cliente y por API

El panel `/admin` registra las llamadas reales intentadas por SpotiCola y los aciertos de caché por separado. Cada evento se atribuye al propietario de la sala, incluso si la búsqueda la hace un invitado, y a una huella de la clave utilizada. No se guardan las claves de API. El historial conserva los términos buscados, la sala y el cliente propietario para las estadísticas administrativas.

Se muestran búsquedas de hoy (día de Google en horario del Pacífico), últimos 60 segundos, errores y caché, con filtros por cliente y API. Los límites son configurados; no se leen de Google Cloud. El uso de otras aplicaciones y las llamadas anteriores al inicio del registro no están incluidos. Las operaciones de YouTube que SpotiCola no usa se identifican como tales.

Configura etiquetas reales de proyecto con `YOUTUBE_PRIMARY_PROJECT` y `YOUTUBE_SECONDARY_PROJECT`. Si dos claves pertenecen al mismo proyecto, usa la misma etiqueta para agrupar el consumo observado de ese proyecto. Los límites se comparten por proyecto, no se conceden individualmente a cada cliente. La cuota de búsqueda de las claves del servicio es compartida por todos los clientes que las usan.

Las salas previas a esta adaptación se conservan sin propietario. Tras crear tu cuenta, entra al administrador del servicio y asígnalas a esa cuenta. El consumo previo a la instrumentación no puede reconstruirse.

## Alcance de esta versión

Implementa registro con usuario y clave, sin correos de verificación ni recuperación de contraseña por email. SQLite está pensado para un único proceso de Node con volumen persistente; no ejecutes réplicas independientes sobre archivos distintos. Para alta disponibilidad se necesita una base de datos y sesiones compartidas. Las restricciones de videos de YouTube siguen aplicándose.

Pruebas: `npm test`.

## Historial de búsquedas y caché

El administrador dispone de ranking de términos, últimas 10 búsquedas e historial completo paginado, con filtros por cliente, clave de API, período, término y origen (API, caché o error). Una búsqueda se cuenta una vez aunque haga varios intentos con claves de respaldo. Las llamadas físicas siguen registrándose por separado.

La caché de resultados es persistente en SQLite y se comparte entre clientes. Su vigencia predeterminada es de 5 minutos; SEARCH_CACHE_TTL_SECONDS permite configurar entre 60 y 86400 segundos. Se conservan hasta 300 entradas. Las entradas expiradas pueden inspeccionarse, pero nunca se usan para responder búsquedas. El catálogo reutilizable por cliente se conserva por separado de esta caché.

El ahorro es un mínimo de llamadas evitadas: una por cada búsqueda resuelta desde caché o catálogo. El porcentaje de caché se calcula sobre búsquedas exitosas, excluyendo errores. No se calcula ahorro monetario. Al reemplazar una entrada vencida se reinician las reutilizaciones de esa versión; el ahorro histórico se conserva en el registro.

El registro de términos comienza con esta actualización. Los contadores de llamadas previos se conservan, pero no contienen términos y no permiten reconstruir búsquedas antiguas. Las llamadas a videos.list y playlistItems.list se registran en el depósito general por cliente y API.


## Catálogo reutilizable y playlists

Cada propietario tiene un catálogo persistente, compartido por sus salas e invitados admitidos. Las búsquedas exitosas y canciones agregadas lo alimentan automáticamente. La búsqueda normal consulta primero la caché exacta y después el catálogo; si encuentra coincidencias no llama a search.list. El botón «Buscar más en YouTube» permite ampliar resultados. El filtro del catálogo siempre es local.

En la sala, el propietario puede importar una playlist pública o no listada mediante su enlace. Cada paso obtiene hasta 50 posiciones con playlistItems.list y verifica los IDs por lotes con videos.list. «Importar siguientes 50» continúa desde el cursor guardado; máximo 20 páginas / 1000 posiciones por playlist. Se omiten videos ausentes, privados o con inserción desactivada. Una playlist terminada se reutiliza sin reimportarse; no se sincronizan cambios posteriores automáticamente. Agregarla a la cola conserva el orden y respeta sus 100 cupos. Las restricciones geográficas y del reproductor pueden seguir impidiendo reproducir videos.

«Actualizar detalles de esta página» usa videos.list y actualiza título, canal, duración y disponibilidad (hasta 25 videos visibles). La verificación de importaciones se reutiliza durante 24 horas. Los metadatos de Google se eliminan al cumplir 29 días mediante mantenimiento en solicitudes; se mantienen los IDs guardados y nombres aportados por el usuario. Para recuperar detalles antiguos utiliza actualizar. No se descargan archivos de música.

## Alertas y presupuesto por cliente

En /admin, «Alertas y presupuesto de búsquedas» muestra avisos visuales al 80 %, críticos al 95 % y agotados al 100 %, por proyecto y presupuesto del cliente. Se actualizan al abrir/actualizar el panel y cada 30 segundos; no envían correo ni notificaciones en segundo plano. QUOTA_WARNING_PERCENT y QUOTA_CRITICAL_PERCENT permiten ajustar los umbrales. YOUTUBE_GENERAL_DAILY_LIMIT configura la referencia del depósito general (10000 predeterminado).

Cada cliente empieza sin límite propio. Escribe un presupuesto entero y pulsa Guardar; vacío elimina el límite y cero permite solo reutilización. Cuenta llamadas físicas intentadas a search.list, incluidos errores e intentos de respaldo, sumadas entre todas sus salas y claves. La reserva se realiza atómicamente para evitar exceder el presupuesto con solicitudes concurrentes. La caché, el catálogo, playlists, videos.list y reproducción no consumen ese presupuesto. El día se reinicia a medianoche del Pacífico; el presupuesto no amplía la cuota de Google.

Las alertas son consumo observado por esta instalación, no una lectura de Google Cloud ni del uso de otras apps. Identifica correctamente los proyectos mediante las etiquetas de las claves. Referencia oficial de cuotas: https://developers.google.com/youtube/data/determine_quota_cost

Validación de esta versión: 21 pruebas automatizadas aprobadas, incluyendo aislamiento de catálogo, presupuesto concurrente, paginación/importación, omisión de videos bloqueados y separación de depósitos. Respuestas de YouTube simuladas para no gastar cuota real; revisión de interfaz en navegador con datos de prueba.

## Reutilización global de búsquedas
Los resultados de búsquedas se reutilizan entre todas las cuentas. Tras la caché reciente, se consulta el término normalizado (sin diferencias de mayúsculas, acentos o espacios) en un almacén compartido, independiente de la clave de API. También se buscan coincidencias en los metadatos públicos del catálogo global. Solo se hace una búsqueda nueva cuando no hay resultados vigentes reutilizables. Los datos compartidos vencen a los 29 días; conservar información actualizada puede requerir nuevas llamadas. Las playlists, nombres personales y catálogos guardados de cada cuenta mantienen sus permisos. Las búsquedas simultáneas del mismo término se coordinan para evitar duplicar llamadas en este servidor. Validación actual: 23 pruebas aprobadas, incluyendo dos cuentas, caché vencida, cambio de clave y presupuesto cero.


## Duración de nuevas salas
En /app?new=1 se eligen horas/minutos o fecha y hora de cierre (zona horaria del navegador). Predeterminado 24 horas, mínimo 1 minuto y máximo 30 días. El servidor valida y guarda el vencimiento; el contador, los enlaces y el QR respetan ese valor. Las salas existentes conservan su vencimiento. La sesión de acceso de la cuenta sigue siendo de 24 horas: puedes volver a iniciar sesión para administrar una sala más larga. API: durationMinutes o expiresAt en milisegundos, campos mutuamente excluyentes. Validación: 25 pruebas previas aprobadas y dos pruebas nuevas de duración/fecha/límites/vencimiento aprobadas; creación de sala de 2 h 30 min comprobada en navegador.


## Lista de reproducción persistente
Seleccionar y avanzar ya no eliminan canciones: se conserva el orden y se resalta la canción actual. Tocar la fila reproduce; los tres puntos abren Quitar de la lista de reproducción. Si se quita la canción actual, continúa la siguiente si existe; al llegar al final se detiene sin vaciar la lista. La migración recupera la canción actual que antes se había retirado de songs. Las canciones consumidas previamente no se pueden reconstruir. Recarga los controles y el reproductor tras actualizar. Validación: 28 pruebas aprobadas y revisión en navegador de selección, menú y avance conservando la lista.


## Búsqueda principal YouTube Music y respaldo
El orden es reutilización global, ytmusicapi y API oficial si el proveedor no oficial falla o no devuelve canciones. Las consultas ytmusicapi no usan la cuota de YouTube Data API ni el presupuesto oficial del cliente. Se registran como ytmusic.search, separadas del depósito general; el historial identifica YouTube Music como origen. No se utilizan cookies ni cuentas de Google para esta consulta. Es un proveedor no oficial y puede dejar de funcionar si cambia YouTube.
Se requiere Python 3 y ejecutar instalar-buscador.bat en Windows (entorno aislado en .runtime/ytmusic-venv). En Linux: python3 -m venv .runtime/ytmusic-venv y .runtime/ytmusic-venv/bin/pip install -r requirements-ytmusic.txt. YTMUSIC_ENABLED=false desactiva este proveedor; YTMUSIC_PYTHON permite indicar su ejecutable. El Dockerfile instala Python y las dependencias; la construcción Docker no se verificó en esta PC.
El proceso de consulta tiene un máximo de 12 segundos y dos consultas simultáneas. Si no está disponible, el respaldo oficial sigue respetando sus cuotas y el presupuesto del cliente. La consulta interna usa idioma en para evitar resultados filtrados vacíos observados con es; la interfaz permanece en español.
## Buscar más y listas automáticas
Buscar más agrega bloques de diez sin vaciar resultados y omite IDs duplicados. Hasta cinco bloques por consulta; el botón se oculta si el proveedor informa que no hay más. Las páginas oficiales usan nextPageToken y consumen una llamada por página; las de YouTube Music amplían la consulta no oficial. Las páginas guardadas se reutilizan entre cuentas.
Listas para ti contiene Recientes (29 días), Hoy (últimas 24 horas) y Más buscadas de la semana (7 días). Se forman con los primeros tres resultados de cada búsqueda exitosa del cliente, incluidos invitados de sus salas, hasta 50 videos únicos por lista. Son propuestas automáticas de resultados, no un historial de reproducción ni listas creadas por IA. Selecciona una y pulsa Agregar a la lista de reproducción; agrega sin duplicar videos ya presentes y respeta 100 cupos. No realiza llamadas adicionales a YouTube. El registro nuevo conserva resultados por búsqueda desde esta versión; los datos previos se recuperan solo cuando aún existe su respuesta compartida. Los metadatos vencidos o videos conocidos como no disponibles quedan fuera.
Validación: 33 pruebas previas aprobadas y nueva prueba de carga incremental aprobada (34 en total); proveedor ytmusicapi probado en vivo con dos páginas de diez resultados; interfaz móvil y selección de lista automática verificadas en base aislada. El respaldo oficial se probó con respuestas simuladas para no gastar cuota real.


## Canciones de playlists
Las listas automáticas y guardadas muestran miniatura, título y botón + por canción; al agregarla se marca con una palomita y se incorpora a la lista en curso. El botón verde Agregar toda la playlist carga la lista seleccionada. Las canciones guardadas se consultan con autorización por propietario de sala y páginas de 25; se muestran hasta cinco filas antes de desplazarse. Continúa disponible la importación en páginas de 50. Validado en móvil el agregado individual y completo; 14 pruebas relacionadas aprobadas, incluyendo rechazo de acceso a playlists de otro cliente.


## Diseño aprobado
Diseño violeta/fucsia inspirado en los bosquejos aprobados, con identidad SpotiCola. Buscador común y pestañas En curso, Resultados y Playlists. Reproductor lateral en escritorio; en invitados móviles, controles al pie conservando Conectado y contador en el encabezado. Configurar e Invitar abren ventanas privadas para el propietario; el QR sigue generado con el enlace de la sala. Creación de salas centrada con duración y fecha. Las funciones de API, persistencia de canciones, presupuestos y permisos se mantienen. Verificación en sala aislada: pestañas, búsqueda real, agregado desde playlists, QR, configuración, creación de sala y disposición móvil. Se conservaron 34 pruebas funcionales aprobadas (se adaptó el entorno de la prueba del botón único para la clase visual player-view). Respaldo completo anterior al diseño en .runtime/backups/before-design-2026-11-16T18-39-58-103Z y ZIP entregado al propietario. No distribuir el ZIP de respaldo con claves privadas.


## Paneles inferiores y continuidad
El menú de tres puntos y los selectores de listas usan paneles inferiores con fondo desenfocado, selección marcada y Cancelar. Las listas automáticas se ordenan Más buscadas de la semana, Recientes, Hoy. Al acabar la lista en curso, la sala continúa con las canciones disponibles de las playlists importadas del propietario, por fecha de creación de playlist y posición de canción. Se añaden por bloques de 100 y se conservan las anteriores; al terminar todas las guardadas se detiene, sin repetición infinita. No se consultan proveedores en esta transición. Se omiten videos conocidos como no disponibles o con metadatos vencidos. El límite de 100 pedidos manuales se conserva por separado de los temas cargados automáticamente. Si no hay playlists guardadas disponibles, se detiene como antes. Verificado en móvil el selector y el paso a playlist; 36 pruebas aprobadas más prueba nueva de continuidad de una lista de 101 canciones aprobada (37 en total). Respaldo previo de esta versión en .runtime/backups/before-design-2026-11-16T19-30-08-491Z.


Corrección de continuidad predeterminada: al agotarse la lista, se toman primero Más buscadas, Recientes y Hoy del cliente, sin repetir videos que ya estén en sus pedidos; luego se incluyen las playlists importadas. No se realizan nuevas búsquedas. Si no hay otra canción disponible, la reproducción se detiene. Se agregó una prueba de una sola canción sin playlists importadas; 16 pruebas relacionadas aprobadas.

