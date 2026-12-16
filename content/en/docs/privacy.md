---
title: Privacy
description: How the Rapira server handles request data and what the operator controls.
---

Rapira runs on the infrastructure of the service operator. The Rapira maintainers do not collect any data from your server, including OpenTelemetry data. Rapira gives them no way to collect it.

## Request data

Rapira processes client IP addresses and request data to serve HTTP requests and gRPC calls. This data can include URLs, headers, request bodies, uploaded files, gRPC metadata, and messages. Rapira can write uploads to temporary files.

The PHP application determines which data it stores or sends to other services. For questions about your data, contact the operator of the service you use.

## Logs and monitoring

Rapira writes [logs](/docs/logging/) to standard error. PHP errors and application messages can contain personal data. The operator controls who can read the logs and how long to keep them.

The operator can enable a [metrics endpoint](/docs/observability/) to monitor the server. It reports aggregate counts and software versions.

## Traces

The operator decides whether to enable [OpenTelemetry tracing](/docs/opentelemetry/) and where to send traces. Traces can include client IP addresses, HTTP paths, user agents, gRPC method names, and error messages.

Rapira includes the full query string in HTTP traces. Keep personal data and secrets out of URLs.
