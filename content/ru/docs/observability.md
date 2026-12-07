---
title: Метрики и проверки состояния
description: "Слушатель [observability]: эндпоинты /livez, /readyz и /metrics, пробы Kubernetes, сбор метрик Prometheus и справочник метрик."
---

Секция `[observability]` запускает выделенный поток без PHP (`rapira-obs`), обслуживающий пробы состояния и метрики Prometheus из внутрипроцессных счётчиков пулов. См. [Модель процессов](/ru/docs/process-model/). На Windows `[observability]` поддерживает только TCP-адреса (сокеты `unix:` не поддерживаются).

## Включение эндпоинтов

Добавьте `[observability]` и хотя бы одну подтаблицу (`metrics` или `probes`) рядом с `[http]` или `[grpc]`:

```toml
[http]
listen = "127.0.0.1:8000"

[http.pool]
entrypoint = "index.php"

[observability]
listen = "127.0.0.1:9180"

[observability.metrics]   # GET /metrics

[observability.probes]    # GET /livez и GET /readyz
```

Ни одна из подтаблиц не принимает ключей. Используйте адрес `listen`, отличный от `[http]` и `[grpc]`. См. [Секция `[observability]`](/ru/docs/configuration/#observability).

Запустите сервер, затем опросите каждый эндпоинт:

{{< code-group >}}
{{< code-tab label="Linux / macOS" >}}
```bash
curl -i http://127.0.0.1:9180/livez
curl -i http://127.0.0.1:9180/readyz
curl http://127.0.0.1:9180/metrics
```
{{< /code-tab >}}
{{< code-tab label="Windows" >}}
```powershell
curl.exe -i http://127.0.0.1:9180/livez
curl.exe -i http://127.0.0.1:9180/readyz
curl.exe http://127.0.0.1:9180/metrics
```
{{< /code-tab >}}
{{< /code-group >}}

События слушателя логируются по цели `observability`. См. [Логирование](/ru/docs/logging/).

## Эндпоинты

Слушатель обслуживает незашифрованный HTTP/1.1 только со следующими эндпоинтами:

| Запрос | Включается через | Статус | Тело |
| --- | --- | --- | --- |
| `GET /livez` | `[observability.probes]` | Всегда `200` | `ok` |
| `GET /readyz` | `[observability.probes]` | `200` или `503` | `ok` или по строке `pool <name>: no ready worker` на каждый неготов пул |
| `GET /metrics` | `[observability.metrics]` | `200` | Текстовый формат Prometheus |

Все прочие методы, неизвестные пути и пути отключённых подтаблиц возвращают `404` с пустым телом. Ответы проб используют `text/plain; charset=utf-8` с завершающим переводом строки; `/metrics` использует `text/plain; version=0.0.4; charset=utf-8`.

## Живость и готовность

`/livez` возвращает `200` всегда, пока сервер отвечает, и останавливается во время выключения.

`/readyz` проверяет каждый включённый пул PHP (`http`, затем `grpc`). Пул считается готовым, когда хотя бы один воркер находится в состоянии `idle` или `active`; воркеры в `starting` и `draining` не учитываются. `/readyz` возвращает `503`, когда:

- Воркеры всё ещё запускаются (в режимах Worker и Dispatcher входной скрипт ещё не завершил инициализацию).
- Запуски входного скрипта завершаются сбоем и нет готового воркера (воркеры повторяют попытки с задержкой и становятся готовы после успешного запуска).
- Все воркеры в пуле завершают работу (`draining`).

Во время перезагрузки `/readyz` возвращает `503`, пока все воркеры пула перезапускают новое приложение (включая пулы с одним воркером). Он возвращает `200`, как только хотя бы один воркер становится готов. Если новое приложение не запускается, `/readyz` остаётся в статусе `503` до успешного запуска. См. [Сигналы](/ru/docs/process-model/#signals).

В начале остановки слушатель наблюдаемости прекращает принимать новые соединения (существующие keep-alive соединения получают `503` во время завершения соединений). Если воркер достигает `max_boot_failures` до обслуживания пулом хотя бы одной единицы, Rapira завершается с кодом `70`. См. [Коды завершения](/ru/docs/cli/#exit-codes).

### Пробы Kubernetes

Поскольку kubelet опрашивает IP пода, привяжите `:9180` вместо loopback и не публикуйте этот порт через Service:

```toml
[observability]
listen = ":9180"

[observability.probes]
```

```yaml
containers:
  - name: app
    image: registry.example.com/app:latest
    livenessProbe:
      httpGet:
        path: /livez
        port: 9180
      periodSeconds: 10
    readinessProbe:
      httpGet:
        path: /readyz
        port: 9180
      periodSeconds: 5
```

## Метрики Prometheus

Собирайте `/metrics` с сервера Prometheus на том же хосте (или замените `127.0.0.1` на доступный частный адрес):

```yaml
scrape_configs:
  - job_name: rapira
    static_configs:
      - targets: ["127.0.0.1:9180"]
```

Метка `pool` принимает значения `http` или `grpc`. Одна единица работы - это один HTTP-exchange или вызов gRPC:

| Метрика | Тип | Метки | Назначение |
| --- | --- | --- | --- |
| `rapira_workers` | gauge | `pool`, `state` | Воркеры по состояниям (`starting`, `idle`, `active`, `draining`). |
| `rapira_workers_configured` | gauge | `pool` | Настроенное число `workers` для пула. |
| `rapira_requests_total` | counter | `pool` | Единицы, обработанные воркером или отклонённые хостом. |
| `rapira_requests_failed_total` | counter | `pool` | Единицы, которые хост не смог завершить (потерянные вызовы или отказы при переполнении очереди). |
| `rapira_requests_failed_on_full_queue_total` | counter | `pool` | Единицы, отклонённые после того, как очередь пула оставалась полной 30 секунд. |
| `rapira_requests_queued` | gauge | `pool` | Единицы, ожидающие в очереди пула. |
| `rapira_script_restarts_total` | counter | `pool` | Перезапуски приложений в потоках-воркерах (`max_requests`, перезагрузки или фатальные ошибки). |
| `rapira_build_info` | gauge | `version`, `php_version` | Версии Rapira и слинкованного PHP (значение всегда `1`). |
| `rapira_otel_spans_dropped_total` | counter | нет | Спаны OpenTelemetry, отброшенные из-за некорректных ID или переполненной очереди батчей. |

`rapira_otel_spans_dropped_total` появляется только когда включён [OpenTelemetry](/ru/docs/opentelemetry/#monitoring). Счётчики запросов отслеживают только работу пулов PHP. Они исключают трафик, обработанный до диспетчеризации в PHP, например статические файлы, некорректные HTTP-запросы, отказы аутентификации gRPC, невалидный JSON, проверки состояния и рефлексию. Завершённый gRPC `fail()` считается обработанным, а не сбоем хоста, и последующие ошибки преобразования Connect JSON не увеличивают `rapira_requests_failed_total`. Не используйте `rapira_requests_failed_total` для подсчёта статусов gRPC, отличных от OK.

Счётчики сбрасываются только при перезапуске сервера. Сбор метрик читает внутрипроцессную память без обращения к `/proc`.

## Безопасность

Эндпоинты наблюдаемости не имеют аутентификации или TLS, а `/metrics` раскрывает версии Rapira и PHP и счётчики пулов. Привязывайтесь к loopback или адресу частной сети (`:port` привязывается ко всем интерфейсам IPv4). На Linux и macOS сокет `unix:` использует права `0666`, поэтому ограничивайте доступ правами родительского каталога.
