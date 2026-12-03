# Widgets de Consumo Móvil para iOS y Android (Telcel, Bait, Movistar y AT&T)

Widgets para iOS que muestran en tiempo real los **GB disponibles combinados (Plan Base + Datos Promocionales)**, el **consumo acumulado**, los **días restantes** y la **siguiente fecha de corte/vigencia** de tu línea **Mi Telcel**, **Mi Bait**, **Mi Movistar** o **Mi AT&T**.

<p align="center">
  <img src="assets/widget_preview.png" alt="Mi Telcel Widget Preview" width="280">
</p>

### Modos de Visualización en iOS 17 / iOS 18+
| Normal / Oscuro | Transparente | Tintado |
| :---: | :---: | :---: |
| <img src="assets/widget_normal.jpg" width="220" alt="Normal Mode"> | <img src="assets/widget_transparent.jpg" width="220" alt="Transparent Mode"> | <img src="assets/widget_tinted.jpg" width="220" alt="Tinted Mode"> |

---

## Características

- **Soporte multi-operador (Scriptable):** Scripts independientes y listos para usar en [`src/MiTelcelWidget.js`](src/MiTelcelWidget.js) (**Telcel**), [`src/MiBaitWidget.js`](src/MiBaitWidget.js) (**Bait**, consulta directa sin contraseña), [`src/MiMovistarWidget.js`](src/MiMovistarWidget.js) (**Movistar**, login interactivo con WebView por reCAPTCHA v3 y desencriptado AES-256-GCM) y [`src/MiATTWidget.js`](src/MiATTWidget.js) (**AT&T**, autenticación con cifrado CryptoJS AES-256-CBC).
- **Compatibilidad con iOS 18+ (Modos Tintado y Transparente):** Fondo adaptativo con alfa `0.9` (`bg: new Color("#111111", 0.9)`) y cápsulas de estado translúcidas con alfa `0.3` (`pillBg: new Color("#242428", 0.3)`) para garantizar contraste y evitar que iOS 18 aplane los widgets oscuros a blanco en la Pantalla de Inicio tintada o transparente.
- **Validación interactiva de credenciales:** Valida tus credenciales en vivo contra la API del operador antes de guardarlas en el Keychain; detecta errores de captura y problemas de conectividad con reintento guiado.
- **Suma inteligente de bolsas y cambios de plan:** Combina automáticamente los datos del Plan Base y los Datos Promocionales/Bonos vigentes en una sola pasada. Al cambiar de plan a mitad de ciclo, filtra bolsas promocionales obsoletas (`0 MB` disponibles) si existe otra promo activa, preservando siempre promociones agotadas legítimas y planes 100% consumidos.
- **Resiliencia ante F5 Bot Defense (Fallback OIDC en Telcel):** Si WebLogin en el puerto 8443 es bloqueado por F5 Volterra (`volt-adc`), conmuta de forma automática e imperceptible al flujo OIDC (`www.mitelcel.com/oid-authorize-prod`) sin interrumpir la actualización ni depender de caché desactualizada.
- **Fecha de corte y vigencia:** Muestra los días restantes y la fecha de corte o vigencia exacta reportada por el operador (recalculada dinámicamente al leer desde caché).
- **Medidor semicircular y presupuesto diario:** Arco bicolor (rojo gastado vs. verde disponible), porcentaje usado (`%`) y cálculo de ritmo diario disponible (`MB/d` o `GB/d`).
- **Almacenamiento seguro:** Las credenciales y tokens nunca se guardan en texto plano; se almacenan en el **Keychain de iOS** aislados por dispositivo.
- **Caché y desconexión segura:** Guarda la última consulta en caché para carga instantánea y revoca el token SSO de Telcel al terminar para evitar bloqueos por sesiones concurrentes.
- **Recuperación táctil de errores:** Estado visual con icono de advertencia (`⚠️`) y copy accionable ante fallos de conexión o sesión expirada; tocar el widget abre el script en Scriptable (`scriptable:///run`) para resolverlo en un toque.
- **Dos métodos de uso:**
  1. **Scriptable:** Sin Mac, sin Xcode, listo en 2 minutos desde el iPhone.
  2. **Nativo WidgetKit / SwiftUI:** Proyecto Xcode completo con app contenedora y widget para iOS 17+.

---

## Mi Telcel v2: actualización periódica con protección ante fallos de acceso

Si ves `401`, datos antiguos o un bloqueo por intentos fallidos, usa **[`src/MiTelcelWidgetv2.js`](src/MiTelcelWidgetv2.js)**. Es un script nuevo e independiente; `MiTelcelWidget.js` se conserva como versión anterior.

1. **Retira de la pantalla de inicio los widgets Telcel anteriores** y desactiva sus automatizaciones de Atajos. Si también usas la extensión nativa o el script Android con la misma cuenta, detén sus consultas durante la configuración. La v2 no puede detener los intentos de otros clientes.
2. Espera a que termine el bloqueo indicado por Telcel; por precaución, deja pasar **30 minutos desde el último intento fallido**. No pulses Play repetidamente durante el bloqueo.
3. Crea en Scriptable un script llamado **`MiTelcelWidgetv2`** y pega **todo** el contenido de [`src/MiTelcelWidgetv2.js`](src/MiTelcelWidgetv2.js). No pongas tu teléfono ni contraseña dentro del código.
4. Solo en la primera configuración, ejecuta Play cuando tu cuenta esté desbloqueada. En **Configurar Mi Telcel v2.4.8**, introduce tu número y contraseña actuales, toca **Continuar** y luego **Listo** en la barra superior. Se valida y obtiene el consumo en una sola sesión, y se ejecuta el cierre SSO antes de guardar las credenciales en Keychain. Si ya habías configurado la v2, se reutilizan las credenciales guardadas.
5. Añade o edita el widget pequeño de Scriptable y selecciona explícitamente **`MiTelcelWidgetv2`** en el campo **Script**. El encabezado compacto muestra **Mi Telcel**. Elegir todavía `MiTelcel` en el campo Script ejecutaría el código anterior.

La v2 conserva la gráfica bicolor, la suma Plan + Promo, el corte y el presupuesto diario. Solicita actualización cada **3 horas** mediante `refreshAfterDate`, usando las credenciales guardadas sin volver a pedirlas. **Esto no programa un proceso a una hora exacta:** iOS decide cuándo ejecutarlo y puede retrasarlo, incluso en widgets nativos. Tocar la tarjeta solicita una consulta y muestra la gráfica directamente, respetando al menos 15 minutos entre accesos y las pausas por rechazo. El código no se descarga ni se actualiza automáticamente: al instalar otra versión hay que reemplazar el contenido del script. [Documentación de Scriptable](https://scriptable.app/docs/reference/listwidget/#refreshafterdate), [política de WidgetKit](https://developer.apple.com/documentation/widgetkit/keeping-a-widget-up-to-date/).

- `CONFIG.refreshMinutes = 180` establece las 3 horas; se aplica un mínimo de 15 minutos si lo cambias. El plazo se cuenta desde la consulta real; leer caché no lo aplaza. Los fallos temporales se recuperan tras `CONFIG.retryMinutes = 15`. Un toque o la acción **Actualizar ahora** puede adelantar una consulta respetando esa separación mínima; duplicar el widget conserva el plazo automático.
- Si el servidor rechaza el acceso SSO (`400/401/403/423/429`), la respuesta SSO no permite confirmar una sesión o hay un rechazo explícito del servicio que requiere revisión, **se pausa el acceso automático**. Pasados al menos 30 minutos, abre el script y elige **Reintentar con credenciales guardadas** para hacer un único intento sin volver a escribirlas. Usa **Cambiar credenciales** si cambió tu contraseña o quieres configurar otra línea. Un estado ilegible o un fallo al guardar la protección también exige revisar Scriptable.
- Los errores temporales de conexión o HTTP 5xx conservan las credenciales y la caché, y solicitan recuperación en 15 minutos. El consumo válido se guarda **antes** del cierre SSO. Los tokens pendientes permanecen exclusivamente en Keychain hasta confirmar su revocación. Desde **2.4.3**, el cierre intenta primero la ruta heredada del puerto 9000 durante un máximo de dos segundos y, ante indisponibilidad, usa `https://www.mitelcel.com/oid-authorize-prod/revoke`, publicado por el portal, dentro del mismo presupuesto. Si ambas rutas fallan, no se abre otra sesión: la edad de la caché y el vencimiento local del JWT no confirman que el backend la haya cerrado. Mientras siga vigente, B2F permite consultar consumo con la misma sesión. Los rechazos `403/423/429` y los errores de almacenamiento conservan la protección.
- Un `400/401` del intercambio B2F o la ausencia de su token puede deberse a la configuración pública Basic. Se descarta esa configuración y se descubre de nuevo en la siguiente consulta automática, sin pedir otra contraseña. Si vuelve a fallar, se pausa para revisar el servicio. Los rechazos `403/423/429` mantienen la revisión manual.
- Un `401` de **Consumo Home** renueva B2F una vez con la misma sesión SSO y vuelve a consultar, dentro del presupuesto de ejecución. Si persiste, conserva las credenciales y solicita otro intento en 15 minutos. Un cierre HTTP 200 con `unrecognized_json` conserva el token y reintenta la revocación automáticamente; no confirma el cierre ni permite abrir otra sesión hasta resolverlo.
- `☁️` indica datos guardados y su antigüedad. Los días restantes se recalculan sin inventar consumos nuevos. **Cierre pendiente** indica que falta revocar la sesión; el pie conserva la hora real de consulta. El menú de Play muestra la causa del cierre pendiente, incluida la etapa y el código HTTP si existe. **Reintento auto** indica una consulta de consumo fallida; **Acceso pausado** indica que debes revisar el acceso en Scriptable. El menú muestra por separado el último consumo y la última ejecución real del widget y de Atajos. Esas marcas permiten comprobar si iOS ejecutó el script.
- Basic y el cliente OIDC del flujo con contraseña (`OUT_OF_SESSION_OIDC_CLIENT_ID`) se descubren en `/login` y sus scripts públicos. La caché dura hasta 24 horas y se invalida también ante Home 401 persistente; la v2.4.7 reemplaza la caché anterior del cliente general. Las peticiones de tokens y consumo evitan la caché HTTP y usan las cabeceras de sesión y versión de Wave publicadas por el portal. El respaldo estático no prueba que tu contraseña sea incorrecta. Los errores identifican la etapa: **SSO OIDC**, **Intercambio B2F**, **Consumo Home** o **Cierre SSO**; un Home 401 puede indicar token inválido, vencido o repetido después de renovar, sin mostrar tokens ni respuestas de cuenta.
- Se usa **OIDC directamente**, con captura de redirección y comprobación de `state`. No se prueba WebLogin y luego OIDC en una misma consulta. `CONFIG.authMethod = "weblogin"` es una alternativa manual si cambia la compatibilidad del portal; espera el periodo de protección antes de probarla. No alternes métodos repetidamente.

Las credenciales siguen exclusivamente en `TELCEL_PHONE` / `TELCEL_PASS` del Keychain. `TELCEL_V2_PENDING_SSO` y `TELCEL_V2_PENDING_B2F` guardan temporalmente los tokens de la sesión pendiente, también en Keychain; se eliminan al confirmar el cierre. Están incluidos en `ResetearPassword.js`. B2F queda asociado a su SSO y a la línea correspondiente. La caché y el estado de protección usan archivos `mitelcel_v2_*`, sin contraseñas ni tokens de sesión. No borres el estado para saltarte la pausa.

Para solicitar consultas en horarios fijos sin tocar el widget, configura una vez **Atajos**:

1. Crea un atajo con la acción de **Scriptable → Ejecutar script**, selecciona `MiTelcelWidgetv2` y pasa el texto **`refresh`** como parámetro. Configura la acción para ejecutarse sin abrir la app. La v2.4.0 termina sin menús, formularios ni previsualizaciones en este modo.
2. Añade automatizaciones diarias de **Hora del día** a las **00:00, 03:00, 06:00, 09:00, 12:00, 15:00, 18:00 y 21:00**, con **Ejecutar inmediatamente** o **Preguntar antes de ejecutar** desactivado, según tu versión de iOS. Permite la ejecución con el dispositivo bloqueado si aparece esa opción. Cada automatización ejecuta el mismo atajo. [Automatizaciones sin confirmación de Apple](https://support.apple.com/en-mide/guide/shortcuts/-apd602971e63/ios).
3. Comprueba una ejecución: la acción devuelve `status`, `updatedAt`, `fromCache` y `nextAttemptAt`, sin datos de acceso. El menú de Play muestra **Ejecución de Atajos** con la fecha registrada. `refresh` permite adelantar la consulta si la actualización anterior del widget desfasó el horario, respetando 15 minutos entre accesos y sin levantar pausas por rechazo.

La automatización guarda el consumo cuando iOS ejecuta la acción. **La tarjeta de la pantalla de inicio se redibuja cuando iOS ejecuta el widget**; actualizar la caché desde Atajos no garantiza un redibujado inmediato. Estos horarios refuerzan la consulta automática y tampoco garantizan ejecución puntual si el sistema la pospone.

**2.4.0 conserva el consumo antes del cierre, recupera sesiones interrumpidas y permite ejecutar Atajos sin interfaz.** Reduce la descarga de configuración pública reutilizando su caché hasta siete días (se invalida ante un rechazo B2F). Limita esa búsqueda a cuatro segundos de espera y reserva ocho segundos para el cierre dentro de un presupuesto de peticiones de 24 segundos; si se agota, deja de iniciar nuevas peticiones de consumo. Para instalarla, reemplaza **todo el contenido del mismo script** `MiTelcelWidgetv2` y ejecútalo una vez; conserva Keychain y los archivos locales. Las reglas de alertas siguen requiriendo consumo fresco y cierre confirmado.

**2.4.1 permite consultar consumo con la misma sesión mientras siga vigente.** Si los tokens vencen y el servidor de cierre falla, esa versión puede quedar reutilizando una sesión que ya no sirve.

**2.4.3 recupera los cierres pendientes con el proxy oficial.** La comprobación pública encontró conexión rechazada en `dev.smapps.mx:9000` y HTTP 200/JSON en `/oid-authorize-prod/revoke` con token vacío; la ruta se obtuvo del [código público de Mi Telcel](https://www.mitelcel.com/assets/index-B5fRtyQ3.js). Al actualizar, Play puede recuperar una vez la sesión pendiente sin esperar el plazo heredado, respetando 15 minutos desde el último login. Confirma el cierre antes de consultar con una sesión nueva y conserva las credenciales. Reemplaza todo el contenido del mismo `MiTelcelWidgetv2` y ejecuta Play una vez. El widget mantiene 24 segundos de presupuesto y Play 60; ambas rutas comparten el tiempo reservado para cerrar. Las pruebas cubren el puerto antiguo caído, once horas de caché, sesiones opacas, HTML/redirecciones rechazadas, errores TLS y recuperación sin repetir logins. La prueba pública no valida una cuenta real.

**2.4.4 reconoce «Session Not Found» como sesión ya inactiva.** La 2.4.3 detenía el acceso ante cualquier JSON con `error`, aunque el servidor indicara que la sesión ya no existía. La validación ahora distingue ese resultado de un rechazo real y conserva HTTP/códigos seguros para los errores. Recupera una vez la pausa de formato de 2.4.3, vuelve a consultar el servidor y solo entonces abre una sesión nueva. Reemplaza todo el código del mismo script y ejecuta Play una vez; conserva las credenciales. Las pausas por acceso, almacenamiento y HTTP rechazados siguen protegidas. Cuando un error exige revisión manual, el menú ya no lo presenta como una actualización automática en 30 minutos.

**2.4.5 añade reintentos de Home 401 y corrige la recuperación manual.** Renueva B2F una vez dentro de la misma sesión y recupera automáticamente las pausas antiguas causadas por Home 401 o JSON de cierre desconocido. **Reintentar con credenciales guardadas** solicita consumo nuevo después de resolver el cierre pendiente, aunque la caché tenga menos de tres horas. Abrir Play respeta el plazo automático y conserva el menú si falla la consulta; **Actualizar ahora** y tocar el widget permiten adelantarla respetando 15 minutos. El menú indica que la siguiente ejecución está solicitada a iOS. Para instalarla, reemplaza todo el contenido del mismo `MiTelcelWidgetv2` y ejecuta Play una vez, conservando las credenciales y archivos locales. Las pruebas de estos casos son simuladas, sin validar una cuenta real ni la ejecución física en iOS.

**2.4.6 alinea el acceso con la configuración pública actual de Mi Telcel.** La captura de 2.4.5 confirma que iOS ejecuta el widget, pero Home sigue rechazando el token. El [bundle público del portal](https://www.mitelcel.com/assets/index-B5fRtyQ3.js), comprobado el 2 de diciembre de 2026, publica un cliente OIDC distinto del que estaba fijo y cabeceras Wave que faltaban en la petición. Esta versión descubre el cliente, renueva la caché pública antigua y añade esas cabeceras. También impide reutilizar respuestas HTTP guardadas de tokens y ofrece causas seguras para un 401 persistente. Las pruebas verifican la configuración publicada y respuestas simuladas; queda pendiente comprobar la consulta autenticada en una cuenta real. Reemplaza todo el contenido del mismo script, conserva sus credenciales y respeta el plazo indicado antes de Actualizar ahora.

**2.4.7 corrige el cliente de contraseña y la lectura de la autorización OIDC.** La v2.4.6 eligió `OIDC_CLIENT_ID`, pero el flujo público que envía `USERNAME`/`PASSWORD` utiliza `OUT_OF_SESSION_OIDC_CLIENT_ID`. La nueva versión selecciona ese cliente y admite códigos en JSON, envoltorios `location`/`redirect_uri`/`redirectUri`, cuerpos de consulta y cabeceras. Las redirecciones requieren el `state` esperado; un código JSON sin `state` solo se acepta en una respuesta HTTPS 2xx directa del endpoint authorize solicitado. Los errores conservan HTTP y una categoría segura (HTML, verificación, error OAuth, código ausente o estado distinto), sin copiar respuestas de cuenta. Una pausa genérica heredada del lector de 2.4.6 tiene un único intento automático con la corrección, respetando 30 minutos desde el intento anterior; otro rechazo vuelve a pausarlo. Reemplaza todo el contenido del mismo script y conserva sus credenciales. Se verificaron los formatos y el cliente contra el código público del portal, además de pruebas simuladas; falta validar la consulta autenticada en el iPhone.

**2.4.8 distingue confirmaciones JSON de cierre y añade un diagnóstico seguro.** El validador admite estados positivos en `error` (por ejemplo `Success` o `0` con confirmación), mensajes exactos de revocación y marcas explícitas; los rechazos conocidos, las negaciones y los resultados contradictorios siguen sin confirmar el cierre. Los casos positivos con `error` se aceptan únicamente en HTTP 200 del proxy oficial. Un HTTP 200 o un código numérico aislado no confirman el cierre por sí solos. Si el formato sigue sin reconocerse, **Ver diagnóstico del cierre** muestra únicamente categorías y nombres de campos permitidos; no inicia peticiones ni muestra valores opacos, mensajes de cuenta, teléfonos, contraseñas o tokens. La captura de 2.4.7 confirmó consumo actualizado, pero no reveló el JSON de cierre; los nuevos formatos se probaron con respuestas simuladas y queda pendiente contrastarlos con esa respuesta real. Reemplaza todo el código del mismo script; si persiste el aviso tras un nuevo intento de cierre, comparte ese diagnóstico.

Si aparecía **Configuración: Abre Scriptable y configura MiTelcelWidgetv2** o **0 dígitos detectados** después de escribir el número, la validación local no estaba recibiendo los campos del diálogo; no era un rechazo del operador. Desde **2.0.2**, se usa un formulario local en WebView, sin recursos ni conexiones externas. Lee los valores de los campos HTML y comprueba el número y la contraseña antes de continuar. Toca **Continuar** y después **Listo** en la barra superior; cerrar sin Continuar cancela sin iniciar sesión.

**2.0.3 corrige el inicio del formulario:** la versión anterior bloqueaba todas las navegaciones antes de cargar su HTML, lo que podía impedir que apareciera la pantalla. Ahora carga primero el HTML local protegido por CSP y después bloquea conexiones externas, permitiendo la navegación local `about:blank`. El script espera explícitamente `await main()`; una carga o lectura que no responde muestra un error después de 10 segundos. La espera mientras escribes tus datos no tiene ese límite.

**2.0.4 mejora el diseño del widget pequeño:** encabezado y píldora de días con ancho reservado, gráfica centrada y dos columnas del mismo tamaño para el consumo usado y el presupuesto diario. El porcentaje aparece debajo del consumo y el pie ocupa una sola línea. La nube `☁︎` indica caché; se muestra su edad desde una hora y se resalta en amarillo desde un día, o si el acceso está pausado. Se conserva la autenticación, la actualización periódica y el estado de protección. Para actualizar, reemplaza el código del script existente sin borrar sus credenciales ni archivos locales; si aparece el menú, puedes elegir Ver gráfica guardada.

**2.0.5 explicita los días restantes:** la píldora superior derecha muestra **Quedan** y debajo **26 días** (según el consumo reportado), manteniendo el semáforo de proximidad al corte y el recálculo al leer caché.

**2.0.6 corrige el recorte de los días:** las dos líneas de la píldora se dibujan juntas en un lienzo de tamaño fijo, con más ancho, para evitar que WidgetKit reparta el espacio entre stacks anidados y muestre puntos suspensivos.

**2.1.0 añade alertas locales de consumo**, activadas por defecto, combinando uso real de Plan + Promo y días restantes confirmados:

| Consumo usado | Días restantes mínimos para avisar |
| --- | --- |
| 80% o más | 7 días |
| 90% o más | 3 días |
| 95% o más | 2 días |

Se elige el nivel más alto que cumpla ambas condiciones. Por ejemplo, 80% con 2 días no avisa; 95% con 2 días sí. Con 1 día o menos no se envían alertas automáticas. El aviso incluye porcentaje, días, GB disponibles y presupuesto diario; al tocarlo se abre el script.

- **Evitar repeticiones:** como máximo un aviso por nivel y ciclo de corte, con al menos 24 horas entre avisos (hasta tres niveles por ciclo). Si el primer aviso ocurre en 95%, se omiten los inferiores. Un nuevo ciclo permite avisar de nuevo. Se tolera un día de variación del corte reportado para no duplicar avisos.
- **Datos fiables:** se evalúa después de una consulta válida y del cierre SSO, con datos de hasta 15 minutos. No avisa con caché, fallos de red ni días estimados por el fallback de 28 días. La evaluación ocurre cuando iOS ejecuta el widget; no es un monitor continuo y el sistema puede retrasar las actualizaciones o la entrega de notificaciones.
- **Permisos y prueba:** tras actualizar el código, ejecuta Run y elige **Probar notificación**. Permite las notificaciones de Scriptable si iOS lo solicita; si no aparece la prueba, revisa sus permisos en Ajustes. Esta acción también está disponible durante el intervalo de protección y no inicia sesión ni altera los límites de avisos reales.
- **Persistencia:** `mitelcel_v2_alerts.json` guarda únicamente fechas, niveles y marcas de tiempo para evitar duplicados entre ejecuciones. Se conserva al cambiar la contraseña; al configurar otra línea se reinicia. No contiene números, contraseñas ni tokens. Una falla al programar un aviso no pausa la sesión ni impide mostrar el consumo; un fallo confirmado admite otro intento con datos nuevos a partir de una hora.
- **Configuración:** `CONFIG.usageAlertsEnabled = false` desactiva avisos automáticos. `CONFIG.alertCooldownHours` permite aumentar la separación, con un mínimo de 24 horas. Los tres umbrales están en `USAGE_ALERT_RULES`. No se añade ninguna llave de Keychain.

**2.2.0 actualiza cada 6 horas con las credenciales guardadas.** Para instalarla, reemplaza todo el código del script existente sin ejecutar ResetearPassword ni borrar los archivos locales. Al abrir el script, **Ver gráfica guardada** permite consultar la caché; si ya se cumplió el intervalo, el consumo se consulta automáticamente y aparece **Ver gráfica actualizada**. Si el widget estaba en **Acceso pausado**, espera el plazo indicado y usa **Reintentar con credenciales guardadas**. Solo se abre el formulario en la primera configuración, si faltan los datos guardados o cuando eliges **Cambiar credenciales**. Se conservan el diseño y las reglas de alertas; estas se evalúan al obtener datos nuevos en cada actualización.

**2.2.1 reduce el intervalo a 3 horas** y adapta también los plazos guardados de la versión de 6 horas. Conserva las credenciales, alertas y pausas de seguridad. Reemplaza el código del script existente y ejecútalo una vez para aplicar el nuevo plazo.

**2.3.0 corrige las pausas permanentes por interrupciones y fallos temporales del cierre SSO.** Con credenciales guardadas, el widget consulta en background cada 3 horas cuando iOS lo ejecuta. También recupera automáticamente las pausas de versiones anteriores cuyo motivo guardado era una consulta interrumpida o un cierre no confirmado, respetando 3 horas desde el último intento. Los rechazos de acceso siguen pausados para que el usuario los resuelva. Para instalarla, reemplaza todo el contenido de `MiTelcelWidgetv2` en Scriptable y ejecútalo una vez; conserva Keychain y los archivos locales. No necesitas pulsar un botón en las consultas posteriores. `refreshAfterDate` solicita la siguiente ejecución; [iOS puede retrasarla](https://docs.scriptable.app/listwidget/#refreshafterdate).

Las pruebas de la v2 simulan las respuestas de red; no certifican que Telcel acepte una cuenta concreta ni que su API privada mantenga el mismo contrato. La protección limita los intentos del nuevo script y no garantiza evitar bloqueos causados por otros clientes o por políticas del operador.

## Método 1: Instalación vía Scriptable (Recomendado, Sin Mac)

**Para Telcel se recomienda el procedimiento v2 anterior.** Las instrucciones generales siguientes conservan también la instalación de la versión original.

Instala y ejecuta el widget en tu iPhone directamente sin necesidad de cuenta de desarrollador ni computadora.

### 1. Instalar Scriptable
Descarga la app gratuita **[Scriptable](https://apps.apple.com/app/scriptable/id1405459188)** desde la App Store en tu iPhone.

### 2. Copiar el código del Widget
1. Según tu operador, abre el archivo correspondiente en este repositorio:
   - **Telcel:** [`src/MiTelcelWidget.js`](src/MiTelcelWidget.js)
   - **Bait:** [`src/MiBaitWidget.js`](src/MiBaitWidget.js)
   - **Movistar:** [`src/MiMovistarWidget.js`](src/MiMovistarWidget.js)
   - **AT&T:** [`src/MiATTWidget.js`](src/MiATTWidget.js)
2. Copia todo su contenido al portapapeles de tu iPhone (puedes usar el Portapapeles Universal de Apple, AirDrop, o enviártelo por mensaje).

### 3. Crear el script en Scriptable
1. Abre **Scriptable** en tu iPhone.
2. Pulsa el botón **`+`** en la esquina superior derecha para crear un nuevo script.
3. Toca el título en la parte superior (dice *Untitled Script*) y cámbialo a **`MiTelcel`**, **`MiBait`**, **`MiMovistar`** o **`MiATT`**.
4. Pega el código copiado dentro del editor.
5. Pulsa **Done** en la esquina superior izquierda.

### 4. Configurar tus datos por primera vez
1. Abre nuevamente el script (**MiTelcel**, **MiBait**, **MiMovistar** o **MiATT**) dentro de Scriptable.
2. Pulsa el botón **Play (▶)** en la esquina inferior derecha.
3. Se iniciará la configuración guiada con **validación previa en vivo**:
   - **En Mi Telcel:** Ingresa tu **número a 10 dígitos** y tu **contraseña de Mi Telcel**. El script valida la autenticación ante el servicio SSO oficial (y revoca de inmediato el token de prueba) antes de guardar los datos en Keychain.
   - **En Mi Bait:** Ingresa únicamente tu **número Bait a 10 dígitos** (no requiere contraseña). Se verifica la línea contra el API de Altán antes de guardarla.
   - **En Mi Movistar:** Se abrirá una ventana de navegador (WebView) en `mi.movistar.com.mx/login`. Inicia sesión normalmente para superar el reCAPTCHA v3; el widget capturará el token `p_id` (`ec_auth`), validará el acceso al consumo con su llave `guardKey` y lo guardará en el Keychain para las siguientes actualizaciones en segundo plano.
   - **En Mi AT&T:** Ingresa tu **número a 10 dígitos** y tu **contraseña de Mi AT&T**. El script valida tus credenciales contra `miattweb.att.com.mx` antes de guardarlas en el Keychain.
4. Si ingresaste un dato incorrecto o hay una falla de red, el script te avisará de inmediato y te permitirá reintentar sin guardar credenciales inválidas.
5. Tras la validación, el script ejecutará la consulta y mostrará la vista previa del widget. Pulsa **Done**.

### 5. Agregar el Widget a tu Pantalla de Inicio
1. Ve a la pantalla de inicio de tu iPhone.
2. Mantén presionada cualquier área vacía hasta que los íconos comiencen a temblar.
3. Toca el botón **`+`** en la esquina superior izquierda.
4. Busca y selecciona **Scriptable**.
5. Elige el tamaño **Pequeño (Small)** y toca **Agregar widget**.
6. Mientras los íconos sigan temblando, toca el widget recién agregado (o mantenlo presionado y selecciona **Editar widget**).
7. En el campo **Script**, selecciona **`MiTelcel`**, **`MiBait`**, **`MiMovistar`** o **`MiATT`**.
8. En **When Interacting** (Al interactuar), selecciona **Run Script** (Ejecutar script).
9. Toca fuera del widget para guardar. ¡Listo! El widget se actualizará periódicamente.

> [!TIP]
> Si el widget alguna vez pierde conexión o requiere renovar sesión (por ejemplo en Movistar), mostrará un estado de advertencia (`⚠️`) y al tocarlo se abrirá automáticamente en Scriptable para resolverlo en un toque.

### 6. ¿Cómo actualizar desde una versión anterior?
Si ya tenías una versión previa del script instalada:
1. Copia el nuevo código del script correspondiente desde [`src/`](src/).
2. En Scriptable, abre tu script existente (`MiTelcel`, `MiBait`, etc.), selecciona todo el código anterior y reemplázalo por el nuevo.
3. > [!IMPORTANT]
   > **Paso indispensable:** Pulsa el botón **Play (▶)** abajo a la derecha para ejecutar el script dentro de la app por lo menos una vez. Esto regenera la caché local y revalida las credenciales. Si omites este paso, el widget en la pantalla de inicio se mostrará como un **recuadro blanco** debido a que iOS impide ejecutar flujos interactivos o de primera carga en segundo plano.
4. Pulsa **Done** y el widget en tu pantalla de inicio se actualizará en unos segundos.

### 7. Restablecer credenciales o cambiar de línea (Resetear contraseña)
Gracias a la validación previa en vivo, el widget evita guardar credenciales o números inválidos durante la configuración inicial. Si cambiaste tu contraseña en el portal de la operadora, cambiaste de número o deseas registrar otra cuenta:
1. Crea un nuevo script en Scriptable y nómbralo **`ResetearPassword`** (o **`resetear password`**).
2. Pega el código de [`src/ResetearPassword.js`](src/ResetearPassword.js).
3. Ejecútalo pulsando **Play (▶)** y elige el operador a restablecer (o **Todos**):
   - **Mi Telcel:** borra `TELCEL_PHONE` y `TELCEL_PASS`.
   - **Mi Bait:** borra `BAIT_PHONE`.
   - **Mi Movistar:** borra el token de sesión `MOVISTAR_PID` y su llave `MOVISTAR_GUARD_KEY`.
   - **Mi AT&T:** borra `ATT_PHONE` y `ATT_PASS`.
4. Vuelve a abrir el script del operador (**`MiTelcel`**, **`MiBait`**, **`MiMovistar`** o **`MiATT`**) y pulsa **Play (▶)** para ingresar tus nuevos datos (en Movistar se abrirá otra vez el login en WebView).

---

## Método 2: Compilación Nativa en Xcode (`WidgetKit` / SwiftUI)

Para usuarios con Mac y Xcode que deseen compilar la app y extensión nativa:

1. Abre `MiTelcelWidget.xcodeproj` en **Xcode 15+ / 16+**.
2. En la pestaña **Signing & Capabilities** de los targets `MiTelcelApp` y `MiTelcelWidgetExtension`, selecciona tu equipo (*Personal Team* o *Apple Developer Program*) y ajusta el `Bundle Identifier` si es necesario.
3. Conecta tu iPhone, habilita el **Modo de desarrollador** en *Ajustes > Privacidad y seguridad*.
4. Compila y ejecuta el esquema `MiTelcelApp` (`Cmd + R`).
5. Abre la app en el iPhone, ingresa tus credenciales y pulsa **Actualizar Consumo Ahora**.
6. Añade el widget nativo **MiTelcelWidget** desde el menú de widgets de iOS.

---

## Método 3: Prototipo para Android (Termux:Widget / KWGT)

> [!WARNING]
> **Nota:** Como no cuento con un teléfono Android físico, **los scripts de Android no han sido probados en hardware real**. Comparten exactamente los mismos parsers y flujos de red de iOS (`src/MiTelcelWidget.js`, `src/MiBaitWidget.js` y `src/MiMovistarWidget.js`), pero se incluyen únicamente como referencia experimental.

1. Instala **Termux** y **Termux:Widget** desde **F-Droid**, luego instala Node.js y Git:
   ```sh
   pkg update && pkg install -y nodejs git
   termux-setup-storage
   ```
2. Clona este repositorio en Termux y configura tu archivo `.env` (credenciales para Telcel, Bait y/o Movistar):
   ```sh
   cp .env.example .env
   nano .env
   ```
3. Copia los lanzadores que necesites a `~/.shortcuts/` para usar con **Termux:Widget** (`MiTelcel`, `MiBait`, `MiMovistar`), o lee los archivos JSON correspondientes generados en `/sdcard/Download/` (`mitelcel_widget.json`, `mibait_widget.json`, `mimovistar_widget.json`) desde **KWGT**.
4. Consulta la guía completa de configuración y fórmulas KWGT en [`android/README.md`](android/README.md).

---

## Pruebas y Validación desde Terminal (macOS)

### 1. Suite de Pruebas Automatizadas (Offline / Mocks)
Valida en un solo comando todos los parsers JS (Telcel, Bait y Movistar con descifrado AES-256-GCM simulado), validación interactiva de credenciales y red, renderizado `DrawContext`, resumen Android y parser nativo Swift:
```sh
node tests/test_parser.mjs
```

### 2. Validación de Endpoints en Vivo con Telcel
Puedes probar las llamadas reales y verificar el formato devuelto por Mi Telcel usando el script automatizado:

1. Copia `.env.example` a `.env` y configura tus credenciales:
   ```zsh
   cp .env.example .env
   ```
2. Ejecuta el probe seguro (revoca la sesión SSO al terminar):
   ```zsh
   zsh .agents/skills/telcel-api-probe/scripts/probe_telcel.sh
   ```
3. El reporte con el desglose de bolsas se guardará en `artifacts/probe_report.txt`.

---

## Estructura del Repositorio

```text
.
├── assets/
│   └── widget_preview.png          # Captura del widget en pantalla de inicio
├── src/
│   ├── MiTelcelWidget.js           # Widget autónomo Mi Telcel para Scriptable (iOS)
│   ├── MiTelcelWidgetv2.js         # Telcel v2: intervalo y pausa persistente ante fallos de acceso
│   ├── MiBaitWidget.js             # Widget autónomo Mi Bait para Scriptable (iOS)
│   ├── MiMovistarWidget.js         # Widget autónomo Mi Movistar para Scriptable (iOS)
│   ├── MiATTWidget.js              # Widget autónomo Mi AT&T para Scriptable (iOS)
│   └── ResetearPassword.js         # Script para limpiar credenciales de operadores en Keychain
├── tests/
│   ├── test_parser.mjs             # Suite de pruebas unitarias (Telcel, Bait, Movistar, Keychain, UI y Swift)
│   └── test_att.mjs                # Pruebas criptográficas y parser de Mi AT&T
├── android/
│   ├── mitelcel_widget.mjs         # Prototipo Node.js para Mi Telcel (Termux / KWGT)
│   ├── mibait_widget.mjs           # Prototipo Node.js para Mi Bait (Termux / KWGT)
│   ├── mimovistar_widget.mjs       # Prototipo Node.js para Mi Movistar (Termux / KWGT)
│   ├── shortcuts_mitelcel.sh       # Lanzador Telcel para Termux:Widget (~/.shortcuts)
│   ├── shortcuts_mibait.sh         # Lanzador Bait para Termux:Widget (~/.shortcuts)
│   ├── shortcuts_mimovistar.sh     # Lanzador Movistar para Termux:Widget (~/.shortcuts)
│   └── README.md                   # Guía de configuración y fórmulas KWGT en Android
├── MiTelcelApp/
│   └── MiTelcelApp.swift           # App contenedora iOS (SwiftUI)
├── MiTelcelWidget/
│   ├── TelcelNetworkService.swift  # Cliente SSO + JWT + Parser Wave B2F
│   ├── MiTelcelWidget.swift        # Extensión WidgetKit y TimelineProvider
│   └── Info.plist                  # Configuración de extensión WidgetKit
├── MiTelcelWidget.xcodeproj/       # Proyecto Xcode (iOS 17+)
├── .agents/skills/telcel-api-probe/
│   ├── SKILL.md                    # Skill para pruebas de API Telcel
│   └── scripts/probe_telcel.sh     # CLI de autenticación y extracción de esquema
├── Telcel Widget API.md            # Especificación técnica del API Wave B2F (Telcel)
├── Mexican Carriers Widget API.md  # Especificación de APIs para Bait, AT&T y Movistar
├── API Validation.md               # Guía de validación manual con curl
└── Research.md                     # Bitácora técnica y arquitectura de endpoints
```

---

## Seguridad y Privacidad

- **Sin servidores intermediarios:** Las peticiones viajan directamente desde tu iPhone a los servidores oficiales de cada operador:
  - **Telcel:** `wbl.telcel-id.com`, `www.mitelcel.com/oid-authorize-prod`, `mi-telcel.smapps.mx`, `api.journeys.telcel.wavebybemobi.com`, `dev.smapps.mx:9000`.
  - **Bait:** `mibait.com` (consulta directa por número a través del proxy Ordenaris/Altán, sin contraseña).
  - **Movistar:** `mi.movistar.com.mx` (login interactivo en WebView y consulta de consumos cifrados con AES-256-GCM).
- **Validación previa:** Credenciales y tokens se verifican directamente contra los servidores del operador antes de persistirse en el dispositivo.
- **Keychain de iOS:** Contraseñas, números y tokens (`p_id` de Movistar) se almacenan mediante el subsistema de seguridad de iOS (`Keychain`) con protección por dispositivo (`kSecAttrAccessibleAfterFirstUnlockThisDeviceOnly`), nunca en texto plano en el código.
- **Descubrimiento dinámico de llaves con respaldo auditado:** Los tokens y llaves públicas de servicio (`MTL_AUTHORIZATION_BASIC`, `x-ord-service`, `guardKey`) se descubren dinámicamente de los portales web oficiales y cuentan con valores de respaldo estáticos públicos auditados (`Sec-Safe`), emitiendo advertencias en consola si se requiere fallback.
- **Revocación de sesión obligatoria (Telcel):** Cada consulta de Telcel (incluyendo la validación inicial de credenciales) revoca activamente el token SSO generado (`/sso/revoke`), evitando bloqueos por inicios de sesión simultáneos en la app oficial. Bait no abre sesión; Movistar reutiliza el `p_id` guardado hasta su expiración.
