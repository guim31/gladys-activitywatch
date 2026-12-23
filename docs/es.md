# ActivityWatch

Sus ordenadores en Gladys, desde [ActivityWatch](https://activitywatch.net),
el registro de tiempo libre y de código abierto que funciona en su ordenador:
si hay alguien ante el teclado, la aplicación en primer plano, el tiempo
activo del día y el tiempo pasado en una de sus categorías. Con
desencadenantes de escena cuando deja un ordenador o vuelve a él, una acción
de escena y un widget del panel.

## Lo que obtiene

Un dispositivo por ordenador que conoce el servidor ActivityWatch (con el
nombre de su host, `desk-pc`), con estas funciones:

- **Ante el teclado**: 1 mientras el ordenador está en uso, 0 cuando nadie ha
  tocado el teclado ni el ratón desde hace un rato (3 minutos por defecto en
  ActivityWatch), o cuando el ordenador está apagado o en reposo (sin datos
  recientes);
- **Aplicación en primer plano** (`firefox`, `Code`…, `Ninguna` cuando el
  ordenador está apagado);
- **Tiempo activo hoy** (minutos ante el teclado, desde la medianoche en la
  zona horaria de Gladys);
- **Título de la ventana**: solo si activa **Publicar el título de la
  ventana** (desactivado por defecto: un título puede mostrar un documento,
  una página web o un mensaje);
- **Tiempo en Work hoy** (para una categoría llamada `Work`): solo si elige
  una **Categoría que seguir**; cuenta la categoría y sus subcategorías.

Las cifras vienen de los watchers de ActivityWatch (`aw-watcher-afk` y
`aw-watcher-window`, o sus equivalentes Wayland): la integración solo las
lee.

## Antes de empezar

ActivityWatch solo escucha en el propio ordenador (`127.0.0.1`). Para que
Gladys pueda leerlo, en cada ordenador:

1. Cierre ActivityWatch.
2. Abra el archivo de configuración de su servidor, `config.toml` (créelo si
   no existe):
   - Linux: `~/.config/activitywatch/aw-server-rust/config.toml`;
   - Windows: `%LOCALAPPDATA%\activitywatch\aw-server-rust\config.toml`;
   - macOS: `~/Library/Application Support/activitywatch/aw-server-rust/config.toml`.
3. Añada estas líneas y vuelva a iniciar ActivityWatch:

   ```toml
   address = "0.0.0.0"
   port = 5600

   [auth]
   api_key = "elija-una-clave-larga-y-aleatoria"
   ```

4. Permita el puerto TCP 5600 en el cortafuegos del ordenador, idealmente
   solo desde la dirección de Gladys.

La parte `[auth]` es opcional (ActivityWatch 0.14 o posterior), pero
recomendable: sin ella, cualquiera en su red puede leer su actividad. Ponga la
misma clave en todos los ordenadores. El antiguo servidor en Python
(`aw-server`) usa `aw-server/aw-server.toml` con `host = "0.0.0.0"` en
`[server]`, sin clave.

## Configuración

1. Abra la pestaña **Configuración** de la integración.
2. **Direcciones de los servidores**: la dirección de cada ordenador con
   ActivityWatch, separadas por comas (`192.168.1.30, 192.168.1.31`). El
   puerto es 5600 por defecto; `http://192.168.1.30:5600` también funciona.
3. **Clave de API (opcional)**: la `api_key` de la parte `[auth]`, si ha
   definido una.
4. Opciones: la **categoría que seguir** (tal como se llama en la interfaz
   web de ActivityWatch, `Work` o `Work > Programming`), **Publicar el título
   de la ventana**, el **intervalo de actualización** (30 segundos por
   defecto, de 10 segundos a 1 minuto), el **idioma de los textos** (nombres
   de las funciones, fijados al añadir el dispositivo, y mensajes).
5. Guarde y añada los ordenadores desde la pestaña **Descubrimiento**.

La acción **Probar la conexión** lee los servidores al instante y enumera los
ordenadores encontrados. Las categorías son las guardadas en la interfaz web
de ActivityWatch (**Settings → Categories**): si nunca se guardaron, guárdelas
allí una vez.

## Escenas

Desencadenantes, en la categoría **Integraciones** del editor de escenas
(Gladys 5.1 o posterior), para un ordenador o para todos:

- **De vuelta al ordenador**: un ordenador vuelve a usarse tras una pausa, o
  se enciende. Variables: ordenador, minutos de ausencia, aplicación.
- **Ausente del ordenador**: un ordenador no recibe entradas desde hace un
  rato, o está apagado. Variables: ordenador, minutos de la sesión, minutos
  activos hoy, apagado.

Acción:

- **Leer la actividad del ordenador**: si un ordenador (o alguno de ellos)
  está en uso, su aplicación y su tiempo activo de hoy, en una frase para un
  mensaje o un anuncio de voz («desk-pc en uso (firefox), 2 h 10 de actividad
  hoy»), con las cifras como variables para las acciones siguientes.

Un umbral («más de 3 horas de pantalla hoy») es una condición de escena sobre
la función **Tiempo activo hoy**.

## Panel

El widget **Ordenadores** muestra el tiempo activo de hoy, el tiempo en la
categoría elegida, un gráfico de barras de los últimos 7 días y una línea por
ordenador (en uso con su aplicación, inactivo, apagado). Muestra todos los
ordenadores o el que usted elija, y la categoría, el gráfico y la aplicación
pueden ocultarse en los ajustes del widget.

## Límites

- Solo lectura: la integración nunca escribe en ActivityWatch.
- «Hoy» empieza a medianoche en la zona horaria de Gladys, no en el «inicio
  del día» de la interfaz web de ActivityWatch (4 h por defecto): los tiempos
  pueden diferir de la interfaz web a primera hora de la mañana.
- El tiempo activo es el tiempo ante el teclado (watcher AFK); el tiempo de la
  categoría cuenta las ventanas durante ese tiempo, como la interfaz web.
- Un servidor ActivityWatch suele funcionar en el ordenador que observa:
  cuando deja de responder tras haber respondido una vez, sus ordenadores se
  muestran ausentes, no en error. Un servidor que nunca respondió es un error.
- Cada lectura cuesta una solicitud por servidor, una por watcher de un
  ordenador en uso, y los totales del día una vez por minuto como mucho:
  ligero para el servidor.
- Probado con un servidor ActivityWatch real (aw-server-rust 0.14.5) con
  eventos escritos como lo hacen los watchers, todavía no en muchos equipos:
  **sus comentarios son bienvenidos**.

## Solución de problemas

- **Sin respuesta**: ActivityWatch solo escucha en `127.0.0.1` (vea «Antes de
  empezar»), el cortafuegos bloquea el puerto 5600, o el ordenador está
  apagado.
- **Clave de API rechazada**: copie de nuevo la `api_key` de la parte
  `[auth]`; debe ser la misma en todos los servidores.
- **Esta dirección no responde como ActivityWatch**: compruebe la dirección y
  el puerto.
- **No se ha encontrado ningún ordenador**: los watchers no funcionan en ese
  ordenador (el icono de ActivityWatch en la barra de tareas los inicia).
- Los registros de la integración (Integraciones → ActivityWatch → Registros)
  dicen más; `LOG_LEVEL=debug` muestra cada lectura.

## Comentarios

Sus comentarios son bienvenidos: abra una issue en
<https://github.com/guim31/gladys-activitywatch/issues> o escriba en el foro
de Gladys.
