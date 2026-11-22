SpotiCola multiusuario
Clientes: /app (cada cliente crea su cuenta y sus salas).
Reproductor: /player?room=ID (activar en la PC del cliente).
Invitados: enlace QR de cada sala (sin cuenta).
Administrador del servicio: /admin (clave administrativa existente).
El servidor coordina; no reproduce audio.
Consulta SERVIDOR-MULTIUSUARIO.md para instalación, HTTPS, PUBLIC_URL y Docker.
Las salas anteriores se conservan sin propietario: crea una cuenta y asígnalas desde /admin.
Métricas: consumo observado por SpotiCola, por propietario de sala y huella de API. No es una sincronización de Google Cloud.
Pruebas: npm test.

Catálogo y playlists: dentro de cada sala. Importa listas públicas/no listadas por páginas de 50.
Presupuestos y alertas visuales: /admin. Cada cliente comienza sin límite propio.

