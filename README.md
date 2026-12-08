# Reenvía Pagos

App Android (Expo 57 + React Native, mismo stack que InterGool) que **lee las
notificaciones de las apps que elijas** (Nequi, Daviplata, Bancolombia…), las
**clasifica con reglas que el usuario configura** y las **reenvía por HTTP POST**
a un servidor, que confirma pagos y los asocia al usuario que pagó.

```
Usuario pulsa "Comprar pase" ──▶ servidor crea intención: usuario U, pagar $49.963 (monto único)
                                                              │
Usuario transfiere $49.963 por Nequi                          │
        │                                                     │
        ▼                                                     │
Nequi muestra "¡Recibiste $49.963 de ANA RUIZ!"               │
        │                                                     │
EscuchaNotificacionesService (Kotlin, corre aunque la app esté cerrada)
        │ clasifica con las reglas del usuario: "pago recibido"
        ▼                                                     │
Cola persistente ──POST JSON firmado──▶ servidor: $49.963 ──▶ intención de U ──▶ activa el pase de U
        (reintenta sin límite hasta que el servidor confirme)
```

## Estructura

| Ruta | Qué es |
|---|---|
| `modules/reenviador/android/…/EscuchaNotificacionesService.kt` | Servicio que recibe cada notificación del sistema |
| `modules/reenviador/android/…/Clasificador.kt` | Aplica las reglas (copia exacta de `clasificador.ts`) |
| `modules/reenviador/android/…/Enviador.kt` | Cola, reintentos, latido y firma HMAC |
| `modules/reenviador/android/…/Almacen.kt` | Configuración, reglas, cola e historial |
| `modules/reenviador/android/…/AlActualizar.kt` | Vigilante: reconecta el servicio al actualizar, al encender y cada 15 min |
| `modules/reenviador/clasificador.ts` | El mismo clasificador en TS: probador, vista previa y pruebas |
| `modules/reenviador/index.ts` | API del módulo para TypeScript |
| `src/app/_layout.tsx` | Bloqueo con PIN/huella encima de la app y navegación |
| `src/app/(tabs)/` | Menú inferior: `index` (Inicio), `apps`, `historial`, `ajustes` |
| `src/app/reglas.tsx` | Editor de reglas por app, con probador y vista previa |
| `src/components/` | Kit visual (`ui.tsx`), `SelectBuscable`, `PantallaBloqueo`, `Movimiento` |
| `src/lib/reenviador.tsx` | Estado compartido del módulo nativo para todas las pestañas |
| `src/lib/seguridad.ts`, `bloqueo.tsx` | PIN (hash con sal en SecureStore), huella y bloqueo automático |
| `test/` | Pruebas del clasificador (`pnpm test`) con `casos-clasificador.json` |
| `servidor-referencia/` | Lógica del servidor: intenciones, conciliación y auditoría (`pnpm test`) |

## Compilar e instalar

No funciona en Expo Go ni en web: necesita un build nativo.

**En la nube (sin Android Studio):**

```bash
pnpm install
npx eas-cli build -p android --profile apk   # descarga el .apk e instálalo en el teléfono
```

**En un equipo con Android Studio (JDK 17 + SDK) y Node ≥ 20.19.4:**

```bash
pnpm install
pnpm android        # expo run:android con el teléfono conectado por USB
```

## Configuración en el teléfono

0. **Crea tu PIN** de 4 dígitos al abrir la app por primera vez (y activa la huella si quieres).
   La app se bloquea sola tras 30 s en segundo plano. El bloqueo protege la interfaz; el
   servicio nativo sigue reenviando aunque esté bloqueada. *Olvidé mi PIN* borra el secreto
   de firma (hay que escribirlo otra vez) y deja crear uno nuevo.
1. **Dar acceso**: Ajustes → *Acceso a notificaciones* → activar "Reenvía Pagos".
   (En Android 13+, si sale "Ajuste restringido" al instalar el APK por fuera de Play:
   Ajustes → Apps → Reenvía Pagos → ⋮ → *Permitir ajustes restringidos*.)
2. **Batería sin restricciones**. En Xiaomi, Huawei y Samsung activa también el
   *inicio automático* y bloquea la app en recientes.
3. **URL** (https) y **secreto** de 16 caracteres o más (obligatorio). Pulsa *Probar envío*.
4. **Activa las apps** (Nequi, Daviplata…). Cada una arranca con reglas predeterminadas.
5. **Ajusta las reglas** con notificaciones reales: hazte un pago de $1, abre el historial,
   toca la notificación y pulsa *Probar reglas con este texto*.
6. Activa **Reenvío activo**.

## Reglas configurables (en la app)

Cada app activada tiene dos listas de frases, editables en *Editar textos / reglas*:

- **Frases de pago recibido**: `recibiste`, `te envio`, `te transfirio`…
- **Frases que descartan**: `enviaste`, `te pidio`, `promo*`, `rechaz*`…

Las frases ignoran mayúsculas, tildes y signos, y deben aparecer como palabras completas.
Un `*` al final acepta cualquier terminación. Con eso, cada notificación queda etiquetada así:

| Etiqueta | Cuándo | Qué hace el servidor |
|---|---|---|
| `ingreso` | Tiene una frase de pago, ninguna que descarte, y **un solo** monto | Puede confirmar automáticamente |
| `dudosa` | Frases de pago y de descarte a la vez, sin monto o con varios, o un monto sin ninguna frase conocida | Revisión manual |
| `egreso` | Solo frases que descartan | La guarda, no confirma |
| `otro` | Ni frases ni montos | La guarda, no confirma |

**Las reglas solo etiquetan; no filtran.** Todo lo que llega de las apps activadas se
reenvía. Si el banco cambia su texto, el pago no se pierde: llega como `dudosa` y va a
revisión. La pantalla de reglas tiene un **probador** y una **vista previa** con tus
últimas notificaciones, que marca cuáles cambiarían de etiqueta antes de guardar.

### SMS: remitentes autorizados

Algunos bancos solo avisan por SMS (Bancolombia, Davivienda, Nequi Negocios). Cualquiera
puede mandarte un SMS que diga "Recibiste $50.000", así que las apps de SMS (Mensajes de
Google, Samsung, Xiaomi) traen una tercera lista: **remitentes autorizados**, uno por
línea, con el medio después de `=`:

```
85540=bancolombia
```

El remitente es el título de la notificación, que en un SMS es el número que lo envía. Si
la lista tiene números, un SMS de cualquier otro remitente queda como `otro` y nunca
confirma un pago. Eso incluye un contacto guardado como "Bancolombia". Esos SMS **no se
envían al webhook ni se guardan**: en el teléfono solo queda el contador y el número de los
últimos 10 remitentes descartados (Inicio → *SMS personales filtrados*), por si un banco
empieza a escribir desde un número que falta en la lista. El medio del
remitente (`bancolombia`) reemplaza al de la regla (`sms`) en el webhook.

### Formatos reales probados (diciembre 2026)

Están en `test/casos-clasificador.json`:

| Medio | Canal | Texto | Pagador |
|---|---|---|---|
| Nequi ← Bre-B / QR | App | `Te enviaron $5.000. Entra a tu app…` | ❌ |
| Nequi ← Nequi | App | `YAMILET PAEZ te envió 2000, ¡lo mejor!` (sin `$`) | ✅ |
| Nequi Negocios | SMS | `Tu negocio X recibio $2.000 de ANA RUIZ el…` | ✅ |
| Bancolombia | SMS 85540 | `recibiste una transferencia de NOMBRE por $5,000.00…` | ✅ |
| Davivienda | SMS 87188 | `Abono Transferencia a su llave $4,000,Cta de Ahorros…` | ❌ |
| Nequi (salida) | App | `el envío de plata por $4.000 fue exitoso` → `egreso` | — |

Donde no viene el pagador, el **monto único** es lo que identifica la compra.

## ¿Y si deslizo la notificación?

No se pierde. La app la captura en el mismo instante en que Android la publica, antes de
que la veas, y la guarda en su cola y en su **historial** (las últimas 200). Deslizarla en la
barra no le afecta. El único caso en que se perdería: el servicio estaba caído cuando llegó
y la borraste antes de que reconectara. Al reconectar, la app relee la bandeja, pero lo que
ya no está ahí no puede recuperarlo. Ese hueco lo detectan la secuencia y el latido (ver abajo).

## Cómo se sabe QUÉ USUARIO pagó: intenciones con monto único

La notificación del banco no trae ningún dato tuyo: solo monto, hora y, a veces, el nombre.
El vínculo con el usuario se crea **antes** del pago:

1. El usuario pulsa *Comprar*. El servidor llama `crearIntencion({ usuarioId, referencia, medio, montoBase })`.
2. Se le asigna un **monto único** cercano al precio. Por defecto es un descuento de 1 a 999
   pesos ($50.000 → $49.963) y queda **reservado 24 h**, aunque la intención venza a los 30 min.
3. La app del usuario muestra: *"Transfiere EXACTAMENTE $49.963 al Nequi 300… antes de las 3:30"*.
4. Llega la notificación de $49.963. Ese monto lleva a una sola intención, y esa intención lleva al
   usuario: se activa su pase. Por ejemplo, con un evento socket.io a su app.

Por qué funciona con suscripciones (siempre el mismo precio):
- Cada compra tiene su propio monto, aunque el producto cueste lo mismo. Las pruebas cubren
  50 compras simultáneas del mismo pase.
- La reserva de 24 h impide que un **pago tardío** del usuario A caiga en la intención de B.
  El pago tardío queda en revisión ya marcado como "probablemente de A", o se confirma solo
  si activas `confirmarTardios`.
- Capacidad: 999 compras por precio, por medio y por día. Si vendes más, sube `maximo`,
  usa `modo: 'recargo'` además del descuento, o agrega otra cuenta receptora.

Si el usuario paga mal (por ejemplo $50.000 redondo), la notificación queda `sin_pedido`
y un administrador la asigna con `asignarManual(notificacionId, intencionId, adminId)`.
Esa asignación también es atómica: una notificación no puede pagar dos intenciones.

Opcionalmente, al comprar puedes pedirle al usuario el **nombre del titular** de su
Nequi (`pagadorEsperado`). El pago solo se confirma si también coincide el nombre.

## Garantías

| Riesgo | Cómo se cubre |
|---|---|
| El mismo pago llega dos veces | `id` determinístico (hash de la notificación) como clave primaria, y reclamo atómico |
| Dos peticiones iguales a la vez | `UPDATE … WHERE estado='recibida'`: solo una la procesa |
| Un pago se acredita al usuario equivocado | Monto único reservado 24 h. Si hay más de una intención posible, no se confirma ninguna |
| Pago enviado, solicitud o promoción tomada como ingreso | Reglas del teléfono, más el servidor que exige `ingreso` y comprueba que el monto esté en el texto |
| Regla mal configurada | En el peor caso etiqueta `dudosa` o `egreso`: no se confirma, no se pierde, va a revisión |
| Alguien escribe "Recibiste $50.000" por WhatsApp | Lista blanca de paquetes en el servidor, más un aviso en la app |
| Alguien llama tu webhook directamente | Firma HMAC obligatoria, ventana de 5 min y lista de dispositivos permitidos |
| El servicio se cae | Vigilante automático: lo reconecta al actualizar la app, al encender el teléfono, cada 15 min y al abrir la app. Al reconectar relee la bandeja. En Xiaomi requiere **Inicio automático** |
| Sin red o servidor caído | Cola persistente: nada sale hasta recibir 2xx o 409. Reintentos sin límite |
| Una notificación se perdió en el camino | `secuencia` consecutiva: `auditar()` lista los huecos |
| Teléfono apagado | Latido cada 5 min. `auditar()` alerta y `coberturaCompleta()` evita cancelar intenciones |

## Contrato del webhook

Todo lo que pasa en el teléfono llega a tu servidor por **una sola URL**: un
`POST` con `Content-Type: application/json; charset=utf-8`. Se configura en
**Ajustes → Destino (webhook)** junto con el secreto de la firma.

### Qué se envía y cuándo

| `tipo` | Cuándo llega | Para qué sirve |
|---|---|---|
| `notificacion` | Cada notificación o SMS de una app **activada** en la pestaña Apps, al instante. También las que estaban en la bandeja cuando el servicio se reconecta (`origen: "bandeja"`) | Confirmar pagos |
| `latido` | Cada 5 min, y cuando el servicio se conecta o se desconecta | Saber que el teléfono está vivo y que no se perdió nada |
| `prueba` | Al pulsar **Probar envío** en Ajustes | Comprobar la URL y el secreto. **No es un pago** |

Lo que **no** se envía:
- Notificaciones de apps que no activaste.
- Los resúmenes de grupo ("3 movimientos nuevos"), porque repiten lo que ya trajeron las notificaciones individuales.
- Nada mientras **Reenvío activo** esté apagado.
- SMS de remitentes que no están en la lista de autorizados de la regla (ver abajo).

De las apps activadas se envía **todo**, ya clasificado, no solo los pagos. Así
el servidor ve la secuencia completa, y si un banco cambia el texto, el pago
queda en revisión en lugar de perderse en el teléfono. Lo que decide si algo es
un pago es el campo `clasificacion`.

> **Privacidad con SMS:** de la app de Mensajes solo salen los SMS de los
> **remitentes autorizados** (85540, 85954, 87188…). Tus SMS personales, códigos
> y publicidad de otros números se descartan **en el teléfono**: no se envían,
> no se guardan en el historial y no consumen número de `secuencia`. La app
> solo guarda cuántos descartó y el número de los últimos remitentes, nunca el texto.

### `notificacion`

```json
{
  "id": "9f2c…(sha256)",
  "tipo": "notificacion",
  "origen": "en_vivo",
  "dispositivo": "caja-1",
  "instalacion": "5b1d…uuid",
  "secuencia": 42,
  "paquete": "com.nequi.MobileApp",
  "app": "Nequi",
  "titulo": "Nequi",
  "texto": "¡Recibiste $49.963 de ANA RUIZ!",
  "textoGrande": null,
  "subTexto": null,
  "lineas": null,
  "clasificacion": "ingreso",
  "motivo": "dice \"recibiste\"",
  "monto": 49963,
  "montos": [49963],
  "pagador": "ANA RUIZ",
  "medio": "nequi",
  "publicadaEn": "2026-12-08T15:04:05.123Z",
  "capturadaEn": "2026-12-08T15:04:05.456Z"
}
```

| Campo | Qué es |
|---|---|
| `id` | Hash determinístico de la notificación. **Clave de idempotencia**: la misma notificación siempre trae el mismo `id`, aunque llegue repetida o reintentada |
| `origen` | `en_vivo`, o `bandeja` si se recuperó al reconectar el servicio |
| `dispositivo` | Nombre del teléfono (Ajustes → Nombre de este teléfono) |
| `instalacion` | UUID de esta instalación. Cambia si se reinstala la app o se borran sus datos |
| `secuencia` | 1, 2, 3… por instalación, **sin saltos**. Un hueco significa que algo no llegó |
| `paquete` / `app` | App que publicó la notificación. Para SMS: `com.google.android.apps.messaging` |
| `titulo` | Título de la notificación. **En SMS es el remitente** (`85540`, `87188`…) |
| `texto`, `textoGrande`, `subTexto`, `lineas` | El texto tal cual lo mostró Android. Pueden venir en `null` |
| `clasificacion` | `ingreso` (te pagaron), `egreso` (pagaste tú), `dudosa` (parece pago pero algo no cuadra) u `otro` (publicidad, códigos, SMS personales…) |
| `motivo` | Por qué se clasificó así (para auditar) |
| `monto` | Número entero en pesos. **Solo** viene si es `ingreso` y hay un único monto en el texto; si no, `null` |
| `montos` | Todos los montos encontrados en el texto |
| `pagador` | Nombre de quien pagó si el banco lo incluye (Nequi→Nequi, Bancolombia SMS, Nequi Negocios). `null` en Bre-B/QR de Nequi y en Davivienda |
| `medio` | `nequi`, `bancolombia`, `davivienda`… En SMS sale del remitente autorizado, no de la app de mensajes |
| `publicadaEn` | Hora en que el banco publicó la notificación. **Es la que se usa para conciliar** |
| `capturadaEn` | Hora en que la app la capturó |

### `latido`

```json
{
  "id": "uuid", "tipo": "latido", "dispositivo": "caja-1", "instalacion": "5b1d…uuid",
  "ultimaSecuencia": 42, "colaPendiente": 0, "escuchaConectada": true, "reenvioActivo": true,
  "paquetes": ["com.nequi.MobileApp", "com.google.android.apps.messaging"],
  "bateria": 87, "cargando": true, "version": "1.3.2",
  "enviadoEn": "2026-12-08T15:05:00.000Z"
}
```

Qué vigilar:

| Situación | Acción |
|---|---|
| Pasan más de **15 min** sin latido de un dispositivo | Alertar: teléfono apagado, sin red o sin batería |
| `escuchaConectada: false` | Alertar: el servicio no está leyendo notificaciones (la app intenta reconectarlo sola) |
| `reenvioActivo: false` | Alertar: alguien apagó el reenvío |
| `ultimaSecuencia` mayor que la última `secuencia` recibida | Faltan notificaciones por llegar. Si `colaPendiente` es 0 y no llegan, se perdieron |
| `bateria` baja y `cargando: false` | Avisar que conecten el teléfono |

El latido no se reintenta: si falla, el siguiente lo reemplaza.

### `prueba`

```json
{ "id": "uuid", "tipo": "prueba", "dispositivo": "caja-1", "instalacion": "uuid",
  "paquete": "com.playzone.reenviapagos", "app": "Reenvía Pagos",
  "titulo": "Prueba de conexión", "texto": "Prueba: esto no es un pago",
  "capturadaEn": "…" }
```

Respóndela con 2xx y no hagas nada más.

### Cabeceras y firma

| Cabecera | Valor |
|---|---|
| `X-Reenvia-Id` | El mismo `id` del cuerpo |
| `X-Reenvia-Marca` | Segundos Unix en que se firmó (cambia en cada reintento) |
| `X-Reenvia-Firma` | `sha256=` + hex de `HMAC_SHA256(secreto, marca + "." + cuerpo)` |
| `User-Agent` | `ReenviaPagos/1.3.2` |

Para verificar la firma:
1. Usa el **cuerpo crudo** tal como llegó, no `JSON.stringify` del objeto ya parseado: cualquier diferencia de espacios rompe la firma.
2. Rechaza (401) si la marca está a más de **5 minutos** de tu reloj. Evita que alguien reenvíe un pago viejo.
3. Compara en tiempo constante (`timingSafeEqual`, `hash_equals`, `hmac.compare_digest`).
4. Opcional: acepta solo los `dispositivo` que conozcas.

### Qué debe responder el servidor

| Respuesta | Qué hace el teléfono |
|---|---|
| **2xx** | Lo saca de la cola. Responde 2xx también a duplicados y a lo que descartes (`otro`, `egreso`, `prueba`) |
| **409** | Lo saca de la cola (ya lo tenías) |
| Cualquier otra cosa (400, 401, 5xx, timeout de 15 s, sin red) | **Reintenta sin límite**, con espera creciente de 5 s a 15 min |

Por eso un error en tu servidor nunca hace perder un pago: cuando lo arregles,
llega todo lo pendiente. Lo contrario también aplica: si respondes 2xx sin haber
guardado, ese aviso no vuelve.

### Cómo procesarlo (orden recomendado)

1. Verificar la firma. Si falla, responder **401**.
2. Si `tipo` es `prueba`, responder **200** y terminar.
3. Si `tipo` es `latido`, guardar `dispositivo`, hora, `ultimaSecuencia` y estado, y responder **200**.
4. Insertar la notificación con `id` como **clave primaria** (`INSERT … ON CONFLICT DO NOTHING`). Si ya existía, responder **200** y terminar.
5. Responder **200** apenas quede guardada; la conciliación puede ir después, en segundo plano.
6. Confirmar un pago solo si **todo** se cumple:
   - `clasificacion === "ingreso"` y `monto` no es `null`;
   - `paquete` está en tu lista blanca (`com.nequi.MobileApp`, `com.bancolombia…`, la app de SMS…);
   - el monto coincide con una intención de pago pendiente (ver *monto único* arriba).

   `dudosa` y `egreso` van a revisión manual. Nunca se confirman solos.

### Ejemplo: Node.js + Express

```ts
import express from 'express';
import { createHmac, timingSafeEqual } from 'node:crypto';

const SECRETO = process.env.REENVIA_SECRETO!; // el mismo de la app
const app = express();

// raw: necesitamos el cuerpo exacto para la firma
app.post('/pagos/notificacion', express.raw({ type: 'application/json' }), async (req, res) => {
  const cuerpo = req.body.toString('utf8');
  const marca = req.header('X-Reenvia-Marca') ?? '';
  const firma = req.header('X-Reenvia-Firma') ?? '';

  if (Math.abs(Date.now() / 1000 - Number(marca)) > 300) return res.sendStatus(401);
  const esperada = 'sha256=' + createHmac('sha256', SECRETO).update(`${marca}.${cuerpo}`).digest('hex');
  const a = Buffer.from(firma), b = Buffer.from(esperada);
  if (a.length !== b.length || !timingSafeEqual(a, b)) return res.sendStatus(401);

  const evento = JSON.parse(cuerpo);
  switch (evento.tipo) {
    case 'prueba':
      return res.sendStatus(200);
    case 'latido':
      await guardarLatido(evento);
      return res.sendStatus(200);
    case 'notificacion': {
      const nueva = await guardarSiNoExiste(evento); // INSERT … ON CONFLICT (id) DO NOTHING
      res.sendStatus(200);
      if (nueva && evento.clasificacion === 'ingreso' && evento.monto != null) {
        conciliar(evento).catch(console.error); // fuera de la respuesta
      }
      return;
    }
    default:
      return res.sendStatus(200);
  }
});
```

### Ejemplo: PHP

```php
$cuerpo = file_get_contents('php://input');
$marca  = $_SERVER['HTTP_X_REENVIA_MARCA'] ?? '';
$firma  = $_SERVER['HTTP_X_REENVIA_FIRMA'] ?? '';
$esperada = 'sha256=' . hash_hmac('sha256', $marca . '.' . $cuerpo, getenv('REENVIA_SECRETO'));

if (abs(time() - (int)$marca) > 300 || !hash_equals($esperada, $firma)) {
  http_response_code(401); exit;
}
$evento = json_decode($cuerpo, true);
// … mismo orden: prueba → latido → insertar por id → conciliar
http_response_code(200);
```

### Ejemplo: Python (FastAPI)

```python
import hmac, hashlib, os, time, json
from fastapi import FastAPI, Request, Response

app = FastAPI()
SECRETO = os.environ["REENVIA_SECRETO"].encode()

@app.post("/pagos/notificacion")
async def recibir(req: Request):
    cuerpo = await req.body()
    marca = req.headers.get("x-reenvia-marca", "")
    firma = req.headers.get("x-reenvia-firma", "")
    esperada = "sha256=" + hmac.new(SECRETO, f"{marca}.".encode() + cuerpo, hashlib.sha256).hexdigest()
    if not marca.isdigit() or abs(time.time() - int(marca)) > 300 or not hmac.compare_digest(esperada, firma):
        return Response(status_code=401)
    evento = json.loads(cuerpo)
    # … mismo orden: prueba → latido → insertar por id → conciliar
    return Response(status_code=200)
```

### Probarlo sin teléfono

```bash
SECRETO='tu-secreto-de-al-menos-16-caracteres'
CUERPO='{"id":"prueba-1","tipo":"notificacion","paquete":"com.nequi.MobileApp","texto":"¡Recibiste $1.000 de ANA RUIZ!","clasificacion":"ingreso","monto":1000,"montos":[1000],"pagador":"ANA RUIZ","medio":"nequi","secuencia":1}'
MARCA=$(date +%s)
FIRMA="sha256=$(printf '%s' "$MARCA.$CUERPO" | openssl dgst -sha256 -hmac "$SECRETO" -hex | sed 's/.* //')
curl -i -X POST https://tu-servidor/pagos/notificacion \
  -H 'Content-Type: application/json' \
  -H "X-Reenvia-Id: prueba-1" -H "X-Reenvia-Marca: $MARCA" -H "X-Reenvia-Firma: $FIRMA" \
  --data-binary "$CUERPO"
```

Mándalo dos veces: la segunda debe responder 200 (o 409) sin crear nada nuevo.

## Servidor: `servidor-referencia/`

Es la lógica, independiente del framework, con 23 pruebas de los escenarios de arriba
(`cd servidor-referencia && pnpm install && pnpm test`).

| Archivo | Qué hace |
|---|---|
| `src/conciliador.ts` | `crearIntencion()`, `recibir()`, `asignarManual()`, `auditar()`, `coberturaCompleta()` |
| `src/montos.ts` | `asignarMonto()`, `extraerMontos()`, `coincidePagador()` |
| `src/firma.ts` | Verifica HMAC y la ventana de tiempo |
| `src/tipos.ts` | Tipos e interfaz `Repositorio`, con las operaciones que deben ser atómicas |
| `src/repositorio-memoria.ts` | Implementación en memoria (pruebas) |

### Conectarlo a NestJS + Prisma

```prisma
model IntencionPago {
  id              String    @id @default(uuid())
  usuarioId       String
  referencia      String                          // "pase-mensual"
  medio           String
  montoBase       Decimal
  monto           Decimal                         // el monto único a transferir
  creadoEn        DateTime  @default(now())
  venceEn         DateTime
  estado          String                          // pendiente | pagado | vencido | cancelado
  pagadorEsperado String?
  notificacionId  String?   @unique               // una notificación paga una sola intención
  pagadoEn        DateTime?
  confirmadoPor   String?
  @@index([medio, monto, estado])
  @@index([usuarioId])
}

model ReservaMonto {
  medio     String
  monto     Decimal
  pedidoId  String
  liberaEn  DateTime
  @@id([medio, monto])
}

model NotificacionPago {
  id             String   @id                     // el id del teléfono
  dispositivo    String
  instalacion    String
  secuencia      Int
  paquete        String
  medioServidor  String?
  titulo         String
  texto          String
  textoGrande    String?
  lineas         String?
  clasificacion  String?
  motivo         String?
  monto          Decimal?
  pagador        String?
  estado         String                           // recibida | procesando | conciliada | sin_pedido | ambigua | dudosa | ignorada
  pedidoId       String?
  candidatos     String[]
  decision       String?
  publicadaEn    DateTime
  recibidaEn     DateTime @default(now())
  actualizadaEn  DateTime @updatedAt
  @@unique([instalacion, secuencia])
  @@index([estado])
}

model LatidoDispositivo {
  dispositivo      String   @id
  instalacion      String
  ultimaSecuencia  Int
  colaPendiente    Int
  escuchaConectada Boolean
  reenvioActivo    Boolean
  bateria          Int
  cargando         Boolean
  recibidoEn       DateTime
}
```

Operaciones atómicas:

```ts
// reservarMonto: toma el monto si está libre o si su reserva ya venció
const filas = await prisma.$executeRaw`
  INSERT INTO "ReservaMonto" (medio, monto, "pedidoId", "liberaEn")
  VALUES (${medio}, ${monto}, ${pedidoId}, ${liberaEn})
  ON CONFLICT (medio, monto) DO UPDATE
    SET "pedidoId" = EXCLUDED."pedidoId", "liberaEn" = EXCLUDED."liberaEn"
    WHERE "ReservaMonto"."liberaEn" < ${ahora}`;
return filas === 1;

// insertarNotificacionSiNueva
(await prisma.notificacionPago.createMany({ data: [fila], skipDuplicates: true })).count === 1;

// reclamarNotificacion
(await prisma.notificacionPago.updateMany({
  where: { id, OR: [{ estado: { in: desde } }, { estado: 'procesando', actualizadaEn: { lt: abandonadaAntesDe } }] },
  data: { estado: 'procesando' },
})).count === 1;

// marcarPedidoPagado (el @unique de notificacionId impide usarla dos veces)
(await prisma.intencionPago.updateMany({
  where: { id: pedidoId, estado: { in: desde } },
  data: { estado: 'pagado', notificacionId, pagadoEn: ahora, confirmadoPor: por },
})).count === 1;
```

Controlador y crons:

```ts
// main.ts → NestFactory.create(AppModule, { rawBody: true })
@Post('pagos/notificacion')
async recibir(@Req() req: RawBodyRequest<Request>, @Headers('x-reenvia-marca') marca: string,
              @Headers('x-reenvia-firma') firma: string, @Res() res: Response) {
  const crudo = req.rawBody!.toString('utf8');
  const f = verificarFirma(crudo, marca, firma, process.env.REENVIA_SECRETO!);
  if (!f.ok) return res.status(401).json({ error: f.motivo });       // el teléfono reintentará
  const r = await this.conciliador.recibir(JSON.parse(crudo));
  if (r.resultado === 'conciliada' && r.pedido) {
    await this.pases.activar(r.pedido.usuarioId, r.pedido.referencia); // idempotente por pedido.id
    this.socket.to(`usuario:${r.pedido.usuarioId}`).emit('pago-confirmado', { intencion: r.pedido.id });
  }
  return res.status(r.http).json(r);
}

@Post('pagos/intencion')                      // lo llama la app del usuario al pulsar "Comprar"
crear(@Usuario() u, @Body() b: { producto: string; medio: string }) {
  return this.conciliador.crearIntencion({ usuarioId: u.id, referencia: b.producto, medio: b.medio, montoBase: precio(b.producto) });
}
```

- Cron cada 5 min: `auditar()` y aviso por correo o WhatsApp si hay `alertas`.
- Cron cada minuto: las intenciones `pendiente` con `venceEn` pasado pasan a `vencido`
  si `coberturaCompleta()` es `true`. Si no, quedan para revisión.
- Panel de revisión: lista las notificaciones `sin_pedido`, `ambigua` y `dudosa` con sus
  `candidatos`, y un botón que llama `asignarManual()`.
- Activar el pase debe ser **idempotente por `pedido.id`**: si el webhook se reintenta y la
  respuesta es `duplicada`, no se activa dos veces.

## Si el teléfono se apaga

Que el teléfono esté encendido no depende del sistema, pero el sistema sí debe:

1. **Detectarlo.** Si no llega latido en 12 min, `auditar()` alerta.
2. **No cancelar intenciones mientras tanto.** `coberturaCompleta()` evita vencer una
   intención si el teléfono no estuvo vivo durante su ventana.
3. **Recuperar.** Al encender el teléfono, Nequi suele entregar las notificaciones atrasadas,
   y la app relee la bandeja. Como la conciliación usa la hora del banco, el pago se valida
   aunque llegue tarde. Que el banco las reenvíe **no está garantizado**: por eso existe el punto 2.

Recomendado: un teléfono dedicado, siempre cargando, con wifi y datos, batería sin
restricciones, inicio automático y hora automática.

## Límites que conviene saber

- **Una notificación no es un comprobante bancario.** Para montos altos, confirma en la app del banco.
- `Clasificador.kt` y `clasificador.ts` deben mantenerse idénticos. Las pruebas corren sobre la
  versión TS; Kotlin se escribió como copia línea a línea, pero no hay pruebas automáticas de
  que ambas den el mismo resultado.
- Si se silencian las notificaciones de Nequi o Daviplata en Android, el sistema no las publica.
  El latido no detecta este caso.
- El secreto y las reglas se guardan en las preferencias privadas de la app, en el teléfono.
- Para publicarla en Google Play, Google pide justificar el uso de `NotificationListenerService`.
  Para uso propio, basta con instalar el APK.
