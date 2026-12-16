---
title: Prywatność
description: Jak serwer Rapira przetwarza dane żądań i o czym decyduje operator usługi.
---

Rapira działa w infrastrukturze operatora usługi. Rapira nie ma funkcji, która wysyła dane żądań, logi lub ślady do zespołu utrzymującego projekt Rapira.

## Dane żądań

Rapira przetwarza adresy IP klientów i dane żądań, aby obsługiwać żądania HTTP i wywołania gRPC. Dane te mogą obejmować adresy URL, nagłówki, treść żądań, przesyłane pliki oraz metadane i komunikaty gRPC. Rapira może zapisywać przesyłane dane w plikach tymczasowych.

Aplikacja PHP określa, które dane przechowuje lub wysyła do innych usług. Jeśli masz pytania dotyczące swoich danych, skontaktuj się z operatorem usługi, z której korzystasz.

## Logi i monitorowanie

Rapira zapisuje [logi](/docs/logging/) w standardowym strumieniu błędów. Komunikaty o błędach PHP i komunikaty aplikacji mogą zawierać dane osobowe. Operator decyduje, kto może czytać logi i jak długo je przechowywać.

Operator może włączyć [punkt końcowy metryk](/docs/observability/), aby monitorować serwer. Punkt ten zwraca zagregowane wartości liczników i wersje oprogramowania.

## Ślady

Rapira domyślnie wyłącza [śledzenie OpenTelemetry](/docs/opentelemetry/). Gdy operator włączy śledzenie, Rapira wysyła ślady do skonfigurowanego punktu końcowego. Ślady mogą zawierać adresy IP klientów, ścieżki HTTP, wartości nagłówka User-Agent, nazwy metod gRPC i komunikaty o błędach.

Rapira umieszcza w śladach HTTP pełny ciąg zapytania z adresu URL. Nie umieszczaj danych osobowych ani sekretów w adresach URL.
