---
title: Peticiones y respuestas HTTP
description: "Cómo asigna Rapira las peticiones HTTP a PHP y devuelve las respuestas, incluidos cabeceras, límites de cuerpo, delimitación y rapira_finish_request()."
---

El servidor HTTP de Rapira usa [hyper](https://hyper.rs) en shards de E/S dedicados de un solo hilo (uno por CPU, de `1` a `16`) y atiende HTTP/1.1 y HTTP/1.0. El middleware integrado ([archivos estáticos](/es/docs/static-files) y [compresión](/es/docs/configuration#http-compress)) puede responder o transformar peticiones antes de que PHP se ejecute.

En Linux y macOS, Rapira supervisa cada hilo de E/S de HTTP, incluso cuando no se conecta ningún cliente. Si un hilo se detiene de forma inesperada, Rapira registra su número y detiene el servidor con el [código de salida `1`](/es/docs/cli/#exit-codes).

> [!NOTE]
> El servidor HTTP acepta únicamente HTTP sin cifrar. Termina TLS en un [proxy inverso](/es/docs/deployment).

## Comprobaciones de peticiones

Rapira valida cada petición antes de invocar a PHP y rechaza las peticiones no válidas en la capa HTTP.

Rapira pasa las peticiones `CONNECT` a PHP como cualquier otro método sin crear túneles; tras una respuesta `2xx` a `CONNECT`, Rapira cierra la conexión.

Rapira acepta objetivos de petición en forma absoluta como `GET http://host.example/admin?x=1 HTTP/1.1`. `Request::$authority` usa `Host` cuando está presente, o la autoridad de la URI en peticiones HTTP/1.0 sin `Host`. PHP recibe la ruta y la consulta en forma de origen en `$_SERVER['REQUEST_URI']`, mientras que `Request::$target` en modo Dispatcher conserva el objetivo completo.

`http.keepalive_timeout_secs` (por defecto `60` segundos) limita las esperas keep-alive inactivas, las lecturas de cabecera y las pausas entre fragmentos del cuerpo de la petición. Rapira devuelve `408` y cierra la conexión si no llega un fragmento del cuerpo dentro del límite:

```toml
[http]
keepalive_timeout_secs = 60
```

## Nombres de cabeceras y claves de `$_SERVER`

CGI convierte el nombre de una cabecera a mayúsculas, sustituye `-` por `_` y añade `HTTP_` ([RFC 3875 §4.1.18](https://www.rfc-editor.org/rfc/rfc3875#section-4.1.18)), por lo que `X-Forwarded-For` se convierte en `HTTP_X_FORWARDED_FOR`. PHP también sustituye `.` por `_`, asignando tres nombres distintos de red a la misma clave:

| En la red | En PHP |
| --- | --- |
| `X-Forwarded-For` | `$_SERVER['HTTP_X_FORWARDED_FOR']` |
| `X_Forwarded_For` | `$_SERVER['HTTP_X_FORWARDED_FOR']` |
| `X.Forwarded.For` | `$_SERVER['HTTP_X_FORWARDED_FOR']` |

En los modos Classic y Worker, Rapira permite solo `A-Z`, `a-z`, `0-9` y `-` en los nombres de cabecera de la petición. Descarta cualquier cabecera con otro carácter (como `_`, `.` o `~`) antes de ejecutar PHP. No puedes desactivar esta comprobación ni permitir excepciones. El modo Dispatcher conserva todos los nombres de cabecera porque no copia las cabeceras en `$_SERVER`.

> [!WARNING]
> Esta comprobación previene ataques de contrabando de cabeceras en los que un cliente envía `X_Forwarded_For` saltándose un proxy que solo filtra `X-Forwarded-For`. Renombra cualquier cabecera de proxy personalizada que use guiones bajos para que use guiones antes de llegar a Rapira.

Rapira también establece las variables de servidor CGI:

- `SERVER_NAME` usa `http.server_name` (por defecto `localhost`).
- `SERVER_PORT` usa `http.server_port` (por defecto: puerto TCP de escucha, u `80` para un socket Unix).
- Para clientes en socket Unix, `REMOTE_ADDR` es `127.0.0.1` y `REMOTE_PORT` es `0`.
- `PATH_INFO` no se define. `$_SERVER['HTTPS']` está siempre vacío y `REQUEST_SCHEME` es siempre `http`. Configura tu aplicación para leer cabeceras reenviadas detrás de un proxy TLS.

Cuando [OpenTelemetry](/es/docs/opentelemetry/#host-spans) está activado, Rapira sustituye las cabeceras `traceparent` entrantes por el contexto del span de servidor del host y conserva `tracestate` y `baggage`. Cuando OpenTelemetry está desactivado, las cabeceras de traza pasan a PHP sin cambios.

## Cabeceras repetidas

HTTP permite cabeceras repetidas, mientras que CGI almacena una cadena por clave. Rapira combina las cabeceras repetidas según su sintaxis:

- **Cabeceras de lista:** Se unen con `, ` (por ejemplo, dos líneas `Accept` pasan a `text/*, image/*`; [RFC 9110 §5.3](https://www.rfc-editor.org/rfc/rfc9110#section-5.3)).
- **`Cookie`:** Se unen con `; ` para el analizador de cookies de PHP.
- **Cabeceras de valor único:** Conserva solo la primera línea `Authorization`, `Proxy-Authorization`, `Content-Type`, `Content-Length`, `Referer` o `From`.
- **`Host`:** Múltiples líneas `Host` devuelven `400` ([RFC 9112 §3.2](https://www.rfc-editor.org/rfc/rfc9112#section-3.2)).

Líneas `Content-Length` en conflicto devuelven `400` antes de procesar las cabeceras. Los valores de cabecera pasan a PHP como bytes sin modificar, preservando cookies Latin-1 y valores de cabecera firmados.

## Cuerpos de petición {#request-bodies}

Rapira aplica `http.max_body_size_mb` (por defecto `8` MiB, coincidiendo con el valor predeterminado `post_max_size` de PHP) al cuerpo total antes de ejecutar PHP. Los cuerpos sin procesar y los cuerpos de Classic/Worker se almacenan en búfer en memoria; el modo Dispatcher guarda en disco las partes de archivo `multipart/form-data` bajo `http.uploads.dir`. Los cuerpos que superan el límite reciben `413` y cierran la conexión inmediatamente.

Rapira comprueba el tamaño dos veces: primero frente al `Content-Length` declarado y de nuevo conforme llegan los fragmentos en peticiones chunked.

Rapira admite `Expect: 100-continue` en HTTP/1.1 y comprueba `Content-Length` antes de responder `100 Continue`, de modo que las subidas excesivas fallan con `413` antes de enviar datos. Rapira ignora `Expect: 100-continue` en HTTP/1.0 ([RFC 9110 §10.1.1](https://www.rfc-editor.org/rfc/rfc9110#section-10.1.1)).

```toml
[http]
max_body_size_mb = 8
```

## Transmisión de la respuesta {#response-transmission}

El almacenamiento en búfer de la respuesta depende del modo de ejecución:

- **Modos Classic y Worker:** Rapira almacena en búfer la respuesta en memoria hasta 1 GiB hasta que el script termina o llama a `rapira_finish_request()`. Llamar a `flush()` de PHP o activar `ob_implicit_flush(true)` envía de inmediato la cabecera de respuesta y los bytes en búfer e inicia el streaming. Tras el primer `flush()`, Rapira agrupa escrituras hasta 64 KiB, vacía el búfer en cada `flush()` y transmite directamente las escrituras mayores. Si una respuesta sin `flush()` supera 1 GiB, Rapira aborta la petición con una respuesta incompleta.
- **Modo Dispatcher:** Rapira envía la cabecera con la primera escritura de cuerpo o con `Exchange::flush()`, y luego transmite cada fragmento conforme PHP lo escribe.

`http.write_timeout_secs` (por defecto `30` segundos) limita cuánto puede bloquearse una escritura al cliente antes de que Rapira cierre la conexión.

Rapira controla la delimitación de mensajes HTTP. Elimina `Content-Length` y cabeceras específicas de conexión (`Transfer-Encoding`, `Connection`, `Keep-Alive`, `Upgrade`, `Trailer`, `TE`, `Proxy-Connection`; [RFC 9110 §7.6.1](https://www.rfc-editor.org/rfc/rfc9110#section-7.6.1)). También elimina cualquier cabecera nombrada en `Connection`. Después Rapira aplica su propia delimitación para que `Connection: content-length` no pueda romper los límites de mensaje:

- **Modos Classic y Worker (sin `flush()`):** Establece `Content-Length` con la longitud del cuerpo en búfer.
- **Modos Classic y Worker (en streaming con `flush()`):** Usa una cabecera `Content-Length` declarada y válida cuando PHP la envía, o codificación chunked en HTTP/1.1 (delimitada por cierre en HTTP/1.0). Si el flujo termina antes de alcanzar un `Content-Length` declarado, Rapira cierra la conexión. Si PHP escribe más allá de esa longitud, Rapira registra una advertencia y descarta los bytes sobrantes.
- **Modo Dispatcher con `Content-Length` declarado:** Usa la longitud declarada. Si el cuerpo termina antes, Rapira cierra la conexión. Si PHP escribe más allá de la longitud declarada, Rapira envía solo los bytes que caben, finaliza la respuesta y lanza `ContentLengthExceededError`.
- **Modo Dispatcher con una única escritura final:** Calcula `Content-Length` automáticamente cuando el primer `writeBody()` o `sendFile()` finaliza la respuesta antes de que Rapira envíe la cabecera. Una respuesta solo con trailers recibe `Content-Length: 0`.
- **Modo Dispatcher en streaming o `flush()` temprano:** Usa codificación chunked en HTTP/1.1 y cierra la conexión tras el cuerpo en HTTP/1.0.

Para respuestas `204` y `304`, Rapira siempre elimina `Content-Length` y no envía cuerpo. Para respuestas PHP a `HEAD`, Rapira no envía cuerpo y nunca calcula `Content-Length` a partir de salida descartada. Rapira conserva un `Content-Length` declarado explícitamente por PHP salvo que el estado sea `204`/`304` o se aplique `[http.compress]`. Para respuestas `304` elegibles y respuestas `HEAD` sin longitud conocida, `[http.compress]` omite `Content-Encoding` y añade `Vary: Accept-Encoding`. También debilita los valores `ETag` fuertes cuando el cliente acepta compresión.

Para [archivos estáticos](/es/docs/static-files/), `HEAD` devuelve el tamaño del archivo solo si Rapira selecciona la respuesta sin comprimir. Si Rapira selecciona la compresión, envía `Content-Encoding` y omite `Content-Length`.

Rapira reenvía las demás cabeceras de PHP sin cambios, incluidas cabeceras repetidas `Set-Cookie`, `Vary` y `Link`. En los modos Classic y Worker, las cabeceras de respuesta no válidas se descartan con un registro `debug` mientras el resto de la respuesta se sigue enviando. Rapira no emite respuestas provisionales `1xx` (`103 Early Hints`) ni trailers HTTP desde PHP.

Si un worker se detiene o sufre un error fatal tras empezar la salida, Rapira corta la conexión sin terminador. Una excepción no capturada en modo Worker tras empezar la salida hace lo mismo para que el cliente detecte la respuesta incompleta.

En los modos Classic y Worker, `flush()` ejecuta cualquier manejador de `header_register_callback()` y bloquea las cabeceras de respuesta (`headers_sent()` devuelve `true`). Cuando un cliente se desconecta durante una escritura en streaming, `connection_aborted()` devuelve `1` y Rapira detiene PHP salvo que esté configurado `ignore_user_abort(true)`.

## Respuestas de error

Cuando Rapira rechaza una petición antes de que PHP envíe una cabecera de respuesta, envía una respuesta de error sin cuerpo con `cache-control: private, no-store` y `connection: close`:

| Estado | Causa |
| --- | --- |
| `400` | `Host` duplicado, `Host` ausente o vacío en HTTP/1.1, lectura fallida del cuerpo o (en modo Dispatcher) cuerpo multiparte no válido, `Content-Type` repetido en peticiones multiparte o nombres de parámetro duplicados en `Content-Type` o cabeceras de parte. |
| `408` | El cuerpo de la petición se detuvo superando `http.keepalive_timeout_secs`. |
| `413` | El cuerpo supera `http.max_body_size_mb` o un límite de `[http.uploads]`. |
| `431` | La cabecera de la petición supera los 64 KiB. |
| `500` | Fallo de almacenamiento temporal de subidas en Dispatcher, fallo de compresión, exchange de Dispatcher liberado antes de la cabecera o fallo de PHP antes de la cabecera. |
| `502` | Pool de workers detenido o worker PHP terminado antes de enviar la cabecera de respuesta, o PHP envió un estado final inferior a `200` (como `101`). |
| `503` | La cola del pool permaneció llena 30 segundos, se llenó el presupuesto de 64 MiB para cuerpos de petición o no hay ningún worker listo durante la espera ante fallos de arranque. En modo Dispatcher, el presupuesto también cubre los exchanges sin leer hasta que se ejecuta `$exchange->getRequest()`. |

Las respuestas `503` en Classic/Worker durante la espera ante fallos de arranque omiten `cache-control: private, no-store` y mantienen la conexión abierta salvo durante el drenaje. Las respuestas `502` para un estado PHP inferior a `200` se comportan igual.

## Finalizar la respuesta antes de tiempo {#finishing-the-response-early}

`rapira_finish_request(): bool` vacía los búferes de salida y envía la respuesta inmediatamente. El handler puede entonces ejecutar tareas posteriores a la respuesta (webhooks, registros de auditoría, escrituras en caché) sin retrasar al cliente. Rapira no proporciona `fastcgi_finish_request()` de php-fpm; sustitúyela por `rapira_finish_request()`:

```php
<?php

header('Content-Type: text/plain');
echo "Order accepted\n";

rapira_finish_request();

// Se ejecuta después de que el cliente recibe la respuesta.
$mailer->sendConfirmation($order);
$metrics->flush();
```

`rapira_finish_request()` funciona en los modos Classic y Worker y lanza `\Error` en modo Dispatcher (finaliza el exchange en su lugar). Consulta [`rapira.stub.php`](https://github.com/rapira-rs/rapira/blob/main/crates/sapi/rapira.stub.php).

Se aplican tres límites:

- **Sin salida posterior:** Rapira descarta cualquier salida impresa después de `rapira_finish_request()`.
- **Sin concurrencia añadida:** El worker permanece ocupado hasta que el handler retorna y no puede aceptar antes la siguiente petición. Mueve los trabajos lentos a una cola en segundo plano. Consulta [Modelo de procesos](/es/docs/process-model).
- **Fallos en handlers de búfer de salida:** Si un callback de `ob_start()` falla o llama a `exit()` durante `rapira_finish_request()`, Rapira suprime la salida y las cabeceras de respaldo y envía `500`. La ejecución se desenrolla más allá de cualquier `try`/`catch` circundante, y el modo Worker recicla la instancia de la aplicación.
