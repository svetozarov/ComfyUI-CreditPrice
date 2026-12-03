# Credit Price для ComfyUI

Платные API-ноды ComfyUI (Partner Nodes) показывают цену в кредитах. Между собой их сравнивать
можно, а понять, сколько это в деньгах, нельзя. Плагин дописывает рядом сумму в долларах.
В настройках можно включить вторую валюту — рубли или другую — по текущему курсу.

![Цена на ноде (включена вторая валюта)](docs/badge.png)

```
90.5 credits/30 frames   →   90.5 credits ≈ $0.43/30 frames
51.3 credits/second      →   51.3 credits ≈ $0.24/second
~6.3-12.7 credits/Run    →   ~6.3-12.7 credits ≈ $0.03-$0.06/Run

со второй валютой (RUB):
90.5 credits/30 frames   →   90.5 credits ≈ $0.43 · ₽35.62/30 frames
```

- Единица цены остаётся как у ComfyUI: `/Run` — за запуск, `/second` — за секунду видео,
  `/minute`, `per 1K tokens`, `/Image`. Сумма в валюте — за ту же единицу.
- Сумма пересчитывается вместе с ценой, когда меняете модель, разрешение, длительность.
- Работает в классическом виде нод и в Nodes 2.0, в ComfyUI Desktop, portable и обычной установке.
- Плагин только меняет подпись цены. На генерацию, списание кредитов и работу нод не влияет.

## Установка

### Способ 1. Архив — подходит всем

1. Скачайте архив:
   **[ComfyUI-CreditPrice.zip](https://github.com/svetozarov/ComfyUI-CreditPrice/releases/latest/download/ComfyUI-CreditPrice.zip)**
2. Откройте папку `custom_nodes` вашего ComfyUI:
   - **ComfyUI Desktop** — в меню приложения пункт **Open Custom Nodes Folder**.
     Обычно это `Документы\ComfyUI\custom_nodes`.
   - **Portable-версия** — `ComfyUI_windows_portable\ComfyUI\custom_nodes`.
   - **Обычная установка** — папка `custom_nodes` внутри папки ComfyUI.
3. Распакуйте архив в эту папку. Должно получиться
   `custom_nodes\ComfyUI-CreditPrice\__init__.py` — без лишней вложенной папки.
4. Полностью перезапустите ComfyUI (закрыть и открыть заново, а не просто обновить страницу).
5. Готово: на любой платной ноде рядом с кредитами появится `≈ $…`. Рубли включаются
   в настройках (см. ниже).

### Способ 2. Через git — если git установлен

```
cd путь\к\ComfyUI\custom_nodes
git clone https://github.com/svetozarov/ComfyUI-CreditPrice
```

Затем перезапустите ComfyUI. Обновление — `git pull` в папке `ComfyUI-CreditPrice`.

### Способ 3. Через ComfyUI-Manager по ссылке

В менеджере расширений есть кнопка **Install via Git URL** — в неё вставляется
`https://github.com/svetozarov/ComfyUI-CreditPrice`. В свежих версиях менеджера эта кнопка
по умолчанию запрещена из соображений безопасности. Включается строкой
`allow_git_url_install = true` в разделе `[default]` файла `ComfyUI\user\__manager\config.ini`
и перезапуском ComfyUI. Если не хочется менять настройки менеджера — используйте способ 1.

### Обновление и удаление

- **Обновить** — скачать архив заново и заменить папку `ComfyUI-CreditPrice` (или `git pull`),
  перезапустить ComfyUI.
- **Удалить** — удалить папку `custom_nodes\ComfyUI-CreditPrice`, перезапустить ComfyUI.

## Настройки

Шестерёнка (Settings) → раздел **Credit Price**.

![Настройки](docs/settings.png)

| Настройка | Что делает |
|---|---|
| Show first currency / First currency | Первая валюта и её переключатель. По умолчанию USD |
| Show second currency / Second currency | Вторая валюта и её переключатель. По умолчанию выключена; если включить — RUB, можно выбрать другую |
| Exchange rates | `Automatic (daily)` — текущий курс из интернета, обновляется раз в 12 часов; `Manual` — ваши курсы из поля ниже |
| Manual rates | Курсы вручную, сколько единиц валюты за 1 доллар: `RUB=78.5, EUR=0.86`. Работают в режиме `Manual` и как запасной вариант без интернета |
| Credits per 1 USD | Курс Comfy: 211 кредитов = $1. Менять, только если Comfy его изменит |
| Show money value… | Включить или выключить плагин целиком |
| What to show | `Credits + currency` — кредиты и деньги; `Currency only` — только деньги |

Валюты на выбор: USD, RUB, EUR, AMD, GBP, CNY, JPY, KZT, GEL, UAH, BYN, TRY, AED, INR, CHF,
CAD, AUD, PLN.

## Если не работает

- **Ничего не изменилось** — ComfyUI нужно перезапустить полностью. Проверьте, что файл
  лежит именно в `custom_nodes\ComfyUI-CreditPrice\__init__.py`, а не на уровень глубже.
- **Включил вторую валюту, а показываются только доллары** — курс ещё не загрузился (нужен
  интернет) или выбран ручной режим без курса. Впишите курс в Manual rates.
- **После обновления ComfyUI суммы пропали** — плагин опирается на внутреннее устройство
  интерфейса ComfyUI. Если оно изменилось, плагин просто перестаёт пересчитывать, кредиты
  остаются как были. Напишите в Issues этого репозитория.

## Как это устроено

- Цены считает сам ComfyUI. Плагин берёт готовый текст плашки, находит числа перед словом
  `credits`, делит на 211 и умножает на курс валюты. Кредиты на плашке округлены до 0,1,
  поэтому сумма приблизительная — погрешность меньше $0,001.
- Всё работает на вашем компьютере. В интернет плагин обращается только за курсом валют —
  к бесплатному сервису open.er-api.com раз в 12 часов, без ключей и личных данных.
- Любая ошибка внутри плагина оставляет обычную плашку в кредитах и не мешает работе ComfyUI.
- Проверено на ComfyUI 0.45.6 с интерфейсом 1.58.5 и 1.59.15: все 340 платных нод, оба вида
  нод. Подробности и как перепроверить — [tests/TESTING.md](tests/TESTING.md).

## English

**Credit Price** shows the money value next to ComfyUI Partner Node credit prices:
`90.5 credits/Run → 90.5 credits ≈ $0.43/Run`. USD by default; an optional second currency
(18 to choose from, e.g. `≈ $0.43 · €0.37`), live exchange rates (open.er-api.com, cached for 12 hours) or manual
rates. Works with the classic canvas and Nodes 2.0. Frontend-only: it changes the badge text and
nothing else.

**Install:** download
[ComfyUI-CreditPrice.zip](https://github.com/svetozarov/ComfyUI-CreditPrice/releases/latest/download/ComfyUI-CreditPrice.zip),
unzip into `ComfyUI/custom_nodes` (you should get `custom_nodes/ComfyUI-CreditPrice/__init__.py`)
and restart ComfyUI. Or `git clone https://github.com/svetozarov/ComfyUI-CreditPrice` inside
`custom_nodes`. Settings: Settings → **Credit Price**.

License: MIT.
