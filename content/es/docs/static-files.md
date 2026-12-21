---
title: Archivos estáticos
description: "Servir archivos antes de que una petición llegue a PHP: claves de [http.static], reglas del middleware y la caché compartida en memoria."
---

El middleware de archivos estáticos sirve archivos coincidentes de `GET` y `HEAD` directamente desde un directorio antes de que PHP se ejecute. Todas las demás peticiones pasan a PHP sin cambios.

## Activar el middleware

Añade `"static"` a `http.middleware` y define `[http.static]`:

```toml
[http]
middleware = ["static"]

[http.static]
root = "public"     # Obligatorio. Las rutas relativas usan el directorio de este archivo.
forbid = [".php"]   # Opcional. Sustituye la lista predeterminada.
```

`middleware` se ejecuta de fuera hacia dentro (`"static"` y `"compress"` están integrados). `root` no tiene valor predeterminado y resuelve rutas relativas respecto al directorio de `rapira.toml`. `forbid` usa `[".php"]` por defecto, y una lista explícita sustituye el valor predeterminado (por ejemplo, `forbid = [".php", ".env"]`).

> [!CAUTION]
> Definir `forbid = []` permite servir cualquier archivo bajo `root`, incluidos archivos fuente de PHP. Nunca definas `forbid = []` en una raíz web pública.

Cada entrada de `forbid` debe empezar por `.`, tener al menos dos caracteres y no contener `/` ni espacios en blanco. Las entradas no válidas hacen fallar el arranque. Consulta [Configuración](/es/docs/configuration).

## Validación al arrancar

Al arrancar, Rapira comprueba que `root` existe, es un directorio y concede permiso de búsqueda a la cuenta del servidor (o existe dentro de `/app` en modo VFS). Una entrada `"static"` en `http.middleware` requiere `[http.static]`, y `[http.static]` requiere `"static"` en `http.middleware`. Rapira rechaza nombres de middleware duplicados o desconocidos.

## Reglas de servicio

El middleware evalúa únicamente peticiones `GET` y `HEAD` y pasa todos los demás métodos a PHP. Se aplican estas reglas de ruta:

- Cualquier segmento que empiece por `.` pasa a PHP, por lo que `/.env`, `/.git/config` y `/../outside.txt` nunca sirven archivos estáticos.
- `forbid` comprueba la ruta decodificada de codificación porcentual sin distinguir mayúsculas/minúsculas ASCII (`/index.php`, `/index%2Ephp` y `/Upper.PHP` van todos a PHP). En Windows, el middleware también recorta puntos y espacios finales al comprobar `forbid`, y rechaza segmentos `\`, `:` y `~<dígito>`.
- Las rutas cuya codificación porcentual no es UTF-8 válido (como `/%FF.css`) pasan a PHP.
- Las URL de directorios pasan a PHP porque PHP controla el enrutamiento; el middleware nunca sirve `index.html`.
- Archivos inexistentes, errores de permisos y nombres de archivo no válidos (demasiado largos o con NUL) pasan a PHP.
- Enlaces simbólicos cuyo destino canónico escapa de `root`, atraviesa un segmento con punto inicial o coincide con un sufijo de `forbid` pasan a PHP. Esto aplica en el disco del host y en el VFS `/app`.
- Cualquier otro error de lectura devuelve `500` sin llamar a PHP y lo registra en el target `http`.

Las peticiones que continúan llegan a PHP sin cambios. Consulta [Peticiones y respuestas HTTP](/es/docs/http).

## Cabeceras de respuesta

Una respuesta de archivo estático fija estas cabeceras (una respuesta `500` del middleware las omite):

- **`Content-Type`:** Derivado de la extensión del archivo, con `application/octet-stream` por defecto.
- **`ETag` y `Last-Modified`:** Omitidos si falta la hora de modificación o queda fuera de los años 1970 a 9999. Los archivos en caché en disco usan un `ETag` SHA-256 fuerte de sus bytes, y los archivos del VFS `/app` usan el resumen del paquete y el inodo. Los streams desde disco sin caché omiten `ETag`, y la compresión debilita los valores `ETag` fuertes.
- **Peticiones condicionales:** Rapira evalúa `If-Match` o `If-Unmodified-Since` antes que `If-None-Match` o `If-Modified-Since`. Un `If-Match` o `If-Unmodified-Since` fallido devuelve `412 Precondition Failed`. Un `If-None-Match` coincidente, o `If-Modified-Since` cuando falta `If-None-Match`, devuelve `304 Not Modified` con `ETag`, `Last-Modified` y sin cuerpo. Rapira ignora cabeceras `If-Modified-Since` o `If-Unmodified-Since` repetidas.
- **Rangos de bytes:** Rapira define `Accept-Ranges: bytes` en las respuestas `200` y `206` sin comprimir. En `GET`, un único rango válido devuelve `206 Partial Content` con `Content-Range`. La unidad `bytes` no distingue entre mayúsculas y minúsculas. Las posiciones admiten ceros iniciales. Rapira ignora los elementos vacíos de la lista y limita los sufijos demasiado largos al tamaño del archivo. Los rangos de bytes no válidos, `bytes=-0` y los rangos en archivos vacíos devuelven `416 Range Not Satisfiable` sin invocar a PHP.
- **Respuestas completas:** Rapira ignora `Range` en `HEAD`. También ignora las unidades desconocidas y las solicitudes de varios rangos.

Rapira comprueba `If-Match` e `If-Range` con la respuesta completa seleccionada. Una cabecera `If-Range` que no coincida o se repita devuelve la respuesta completa `200`. Una respuesta comprimida no tiene un `ETag` fuerte. Si Rapira selecciona la compresión, la etiqueta fuerte del archivo sin comprimir da `412` con `If-Match`. Con `If-Range`, la misma etiqueta da la respuesta comprimida completa (`200`). Para reanudar la descarga con esa etiqueta, envía `Accept-Encoding: identity`.

Rapira siempre envía bytes sin comprimir en las respuestas `206` de archivos estáticos. Si la respuesta completa puede variar según la codificación, la respuesta `206` también incluye `Vary: Accept-Encoding`.

El middleware no define `Cache-Control`; configúralo en tu proxy inverso si hace falta.

## La caché de archivos

Todos los shards de E/S HTTP comparten una caché fija de archivos en memoria:

- TTL de entrada: `1` segundo.
- Tamaño máximo de archivo en caché: `256` KiB (archivos mayores se transmiten desde disco en cada petición).
- Capacidad total de caché: `16` MiB.

Pasado un segundo, la siguiente petición ejecuta `stat` para comprobar ID de dispositivo, inodo, hora de modificación, hora de cambio de estado (`ctime`) y longitud. Si todos los valores coinciden, Rapira conserva los bytes en caché; de lo contrario recarga el archivo. Los archivos borrados pasan a PHP en un segundo como máximo. Cuando está llena, la caché expulsa primero entradas caducadas y omite guardar archivos nuevos si sigue llena. Reiniciar Rapira vacía la caché; una recarga la conserva.

Almacena `root` en almacenamiento local porque `stat` y `open` se ejecutan en el hilo del shard de E/S de la conexión y un almacenamiento lento retrasa otras conexiones en ese shard.

Cuando `http.static.root` apunta bajo `/app` en modo VFS, el middleware sirve bytes inmutables del VFS directamente desde memoria. Omite la caché de archivos en disco, por lo que no se aplican el TTL de 1 segundo, los límites de 256 KiB y 16 MiB ni la regla de almacenamiento local. Consulta [VFS `/app` en memoria](/es/docs/packing#vfs).

<section class="faq-section">
<details class="faq-item">
<summary>¿Por qué la caché no detectó mi archivo modificado?</summary>
<div class="faq-answer">

Rapira puede servir un archivo en caché durante un máximo de un segundo tras un cambio. Tras caducar, la caché compara el número de dispositivo, número de inodo, hora de modificación, hora de cambio de estado (`ctime`) y longitud del archivo. Escribe primero en un archivo temporal. Después renómbralo sobre el destino para reemplazar el archivo atómicamente. Rapira detecta el nuevo inodo y actualiza el `ETag` SHA-256 aunque la hora de modificación y la longitud sigan siendo idénticas.

</div>
</details>
</section>
