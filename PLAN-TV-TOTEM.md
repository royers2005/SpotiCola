# Plan: salas permanentes, invitaciones, TVs, tótems y SSE

Servidor: privado (Node, `local.mjs`), publicado con un túnel de Cloudflare en `https://spoticola.haciendaerp.com` (`PUBLIC_URL` ya configurado en `.env`).

## Ideas centrales

- **Las salas no vencen. Vencen las invitaciones.** Al vencer o cancelarse, el QR deja de funcionar y todos los teléfonos que entraron con él quedan fuera.
- **Aparatos del local** vinculados a la cuenta con código: **TV** (reproduce) o **Tótem** (tablet fija para clientes). No dependen de ninguna invitación.
- **Cada sala elige sus aparatos** (ej. *Piso 1* y *Piso 2*). Un aparato pertenece a una sola sala.
- **TVs en silencio por defecto.** Cada TV muestra la música de su sala (sincronizada) o un video/imagen guardado.
- **Permisos por sala** para invitados y tótems. Por defecto: buscar y agregar ✅; saltar, quitar, pausar y volumen ❌. El propietario puede todo.
- **Avisos en tiempo real por SSE.** Las consultas periódicas quedan como respaldo lento.

## Fase 1: salas permanentes, invitaciones y permisos (servidor)

- Migración `0010`: salas sin vencimiento; tabla `invites` (sala, hash del token, vence, cancelada); `devices.invite_id`; permisos por sala. Las salas existentes conservan su fecha como fecha de una invitación.
- El QR lleva `/?invite=TOKEN`. Teléfono con invitación vencida o cancelada → `INVITE_ENDED`.
- Rutas del propietario: crear, cancelar y listar invitaciones (crear una nueva cancela la anterior); editar permisos; borrar sala.
- El contador de la sala pasa a ser el de la invitación. Actualizar los tests que esperan 410 por sala vencida.
- **Túnel de Cloudflare:** hoy todo llega desde `127.0.0.1` (cloudflared), así que los límites de intentos se comparten entre todos. Usar `CF-Connecting-IP` solo cuando la conexión venga del propio equipo. `PUBLIC_URL=https://spoticola.haciendaerp.com` ya está en `.env`.
- APK: servidor de fábrica `https://spoticola.haciendaerp.com`.
- Tests: vencimiento y expulsión, cancelación manual, nueva invitación que cancela la anterior, permisos, IP real detrás del túnel.

## Fase 2: aparatos y tiempo real (servidor)

- Tabla `screens`: `role` (`tv` o `kiosk`), cuenta, sala, nombre, modelo, `muted` (1 por defecto), `source` (`room` o `media`), `media_id`, hash del token, código, última conexión.
- Vinculación por código a la cuenta (con límite de intentos); asignación a sala; máximo 10 aparatos por cuenta.
- Sincronización: `rooms.started_at` y `rooms.paused_pos`. `/next` con `fromSongId` (avanza una sola vez aunque varias TVs avisen).
- Errores de un aparato (5, 153, autoplay) marcan solo esa TV. Errores del video (100, 101, 150) pausan la sala.
- **SSE** en `local.mjs`: `GET /api/rooms/:id/events` para teléfonos, propietario y tótems; `GET /api/screens/events` para TVs.
  - Misma autenticación que el resto (cookie o cabecera de token). El cliente lee el flujo con `fetch` en lugar de `EventSource`, que no permite cabeceras, para no poner tokens en la URL.
  - Los eventos solo dicen "cambió" (`room`, `screen`, `revoked`) y el cliente vuelve a pedir el estado con la ruta de siempre. Así no se duplican los permisos ni se filtran datos.
  - Se avisa tras cada cambio con éxito (agregar, saltar, pausar, asignar TV, cancelar invitación…).
  - Comentario de latido cada 25 s, porque Cloudflare corta las respuestas que pasan ~100 s sin datos. Cabeceras: `text/event-stream`, `Cache-Control: no-cache, no-transform`.
  - Cada 30 s se revisa si el token sigue siendo válido. Si una invitación vence o un aparato se desvincula, se envía `revoked` y se cierra la conexión.
  - Límite de conexiones abiertas por sala y en total.
- Tests: vinculación, una sala por aparato, silencio por defecto, sincronización, `next` sin saltos dobles, tótem activo con la invitación vencida, eventos SSE (llegan, latido, `revoked`, sin acceso sin credenciales).

## Fase 3: pantallas y paneles

- Cliente común de SSE con reconexión automática. Con la conexión abierta, consulta de respaldo cada 30 s; sin ella, cada 2 s.
- `/tv`: código para vincular, después música sincronizada o video guardado. Corrige si se desfasa más de ~1 s.
- `/totem`: interfaz táctil grande (buscar, ver cola, pedir), sin enlaces externos ni datos de la cuenta. Tras 60 s sin uso vuelve al inicio.
- Panel: *Mis aparatos* (vincular, rol, nombre, desvincular). En cada sala: *Televisores y tótems*, *Invitación* (QR, contador, cancelar) y *Permisos*.

## Fase 4: biblioteca de videos e imágenes

- Subir MP4, WebM, JPG o PNG (500 MB por cuenta), comprobando el tipo real del archivo. Se guardan en `.runtime/media/`.
- La subida se maneja aparte en `local.mjs` (hoy el cuerpo está limitado a 64 KB). Los videos se sirven por partes (`Range`).
- Cloudflare (plan gratuito) limita cada subida a 100 MB: avisarlo en el panel.

## Fase 5: APK "SpotiCola Local" (TV y tótem)

- Basada en `pantalla_digital/android-tv`: `com.spoticola.local`, firma propia, descubrimiento UDP 41235, `/apk` y actualización automática.
- Abre `/tv` o `/totem` según el rol asignado.
- Modo tótem: pantalla completa, *lock task*, inicio automático, salida con PIN. Instrucciones para el bloqueo total con `adb shell dpm set-device-owner`.

## Opcional, más adelante

- Anuncios intercalados cada N canciones y horarios de contenido.
- Unificar la PC reproductora como un aparato más.
- Quitar `.openai/hosting.json` si ya no se usa ese hosting.
