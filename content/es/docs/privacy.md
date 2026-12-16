---
title: Privacidad
description: Cómo procesa el servidor Rapira los datos de las solicitudes y qué controla el operador del servicio.
---

Rapira se ejecuta en la infraestructura del operador del servicio. El equipo que mantiene Rapira no recopila ningún dato de tu servidor, incluidos los datos de OpenTelemetry. Rapira no ofrece al equipo ningún medio para recopilar esos datos.

## Datos de las solicitudes

Rapira procesa las direcciones IP de los clientes y los datos de las solicitudes para atender solicitudes HTTP y llamadas gRPC. Estos datos pueden incluir URL, cabeceras, cuerpos de solicitudes, archivos subidos, metadatos de gRPC y mensajes de gRPC. Rapira puede guardar los datos que suben los clientes en archivos temporales.

La aplicación PHP determina qué datos almacena o envía a otros servicios. Si tienes preguntas sobre tus datos, ponte en contacto con el operador del servicio que utilizas.

## Registros y monitorización

Rapira escribe los [registros](/docs/logging/) en la salida de error estándar. Los errores de PHP y los mensajes de la aplicación pueden contener datos personales. El operador decide quién puede leer los registros y cuánto tiempo se conservan.

El operador puede activar un [endpoint de métricas](/docs/observability/) para monitorizar el servidor. Este endpoint devuelve recuentos agregados y versiones del software.

## Trazas

El operador decide si activa el [trazado de OpenTelemetry](/docs/opentelemetry/) y adónde envía las trazas. Las trazas pueden incluir direcciones IP de clientes, rutas HTTP, agentes de usuario, nombres de métodos gRPC y mensajes de error.

Rapira incluye la cadena de consulta completa en las trazas HTTP. No incluyas datos personales ni secretos en las URL.
