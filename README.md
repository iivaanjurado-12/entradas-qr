# Entradas con QR

Creas tus fiestas con cartel, fecha y lista (nombre, DNI y correo). Cada persona recibe su QR y en la puerta se escanea con el móvil. Cada QR vale una sola vez y solo para su fiesta.

- `/panel`: tus fiestas, su gente, el envío de entradas y quién ha entrado. Tú entras con `ADMIN_PASSWORD`, como superusuario.
- `/puerta`: escáner. Entra con el enlace personal que creas en **Accesos**, o con tu contraseña.

## Probarla en tu ordenador, sin configurar nada

Con Node 20 o superior:

```
npm install
npm run demo
```

Abre http://localhost:3000. Contraseña: `demo1234`.

Escanea `demo-qr.png` con la webcam, por ejemplo abriéndolo en el móvil. La primera vez sale verde y la segunda, roja. `demo-qr-otra-fiesta.png` es de otra fecha y sale "No es hoy". Los correos no se envían: se guardan en `demo-correos/`. Al cerrar la demo se borra su base de datos.

## Desplegar

1. Sube esta carpeta a un repositorio **privado** de GitHub.
2. En Vercel: **Add New > Project** e importa el repositorio.
3. En el proyecto, pestaña **Storage**: crea una base de datos **Neon (Postgres)** en Fráncfort y conéctala. Eso añade `DATABASE_URL`. Las tablas se crean solas.
4. En **Settings > Environment Variables** añade el resto:

| Variable | Valor |
|---|---|
| `ADMIN_PASSWORD` | Contraseña del panel, 8 caracteres o más |
| `SESSION_SECRET` | Texto aleatorio de 32 caracteres o más (`openssl rand -hex 32`) |
| `MAIL_FROM` | `Nombre <entradas@tudominio.es>` |

5. Añade también **una** de las dos formas de envío:
   - **Resend:** `RESEND_API_KEY`. Antes hay que verificar el dominio en Resend.
   - **Gmail:** `SMTP_USER` con tu correo y `SMTP_PASS` con una *contraseña de aplicación* de Google, no la normal. En `MAIL_FROM` pon esa misma cuenta.
6. Vuelve a desplegar (**Redeploy**) para que coja las variables.

## Cuándo vale un QR

El escáner está siempre abierto y cada QR dice de qué fiesta es. Solo da paso si esa fiesta es la de ahora: desde 6 horas antes de empezar hasta la hora de fin, en hora española. Si acaba después de medianoche, sigue contando como la misma. Si es de otra fecha sale **NO ES HOY**, no deja pasar y no se gasta. Con varias fiestas a la vez se puede limitar la puerta a una.

## Antes del evento

1. Crea la fiesta y, en **Ajustes**, envíate una prueba para ver cómo queda la entrada.
2. Importa la lista y revisa los avisos.
3. Para ensayar el escaneo, crea una fiesta de prueba con fecha de hoy y bórrala al acabar.
4. No cambies la fecha de la fiesta real para probar.
5. Comprueba la cobertura de datos en la puerta. Si puede fallar, da el permiso **Validar sin conexión** a quien vaya a escanear y que abra el escáner con internet antes de empezar.

## Tipos de entrada

Al crear una fiesta, o después en **Ajustes**, defines sus tipos: nombre, color, si es invitación o de pago, precio y consumiciones. Al escanear salen en grande, y también en el correo y en el CSV. Al importar puedes elegir un tipo para toda la lista o poner una cuarta columna con el nombre del tipo.

## Pagos

Las entradas de pago **con precio** están pagadas o pendientes. Se marcan en la lista, de una en una o en grupo, o se cobran en la puerta: al escanear sale **COBRAR** con la cantidad, y al elegir efectivo, Bizum o tarjeta queda apuntado el cobro y la persona entra. Mientras esté pendiente no pasa ni se gasta su QR. Hace falta el permiso **Cobrar entradas**; quitar un pago es solo tuyo. La app apunta los cobros, no mueve el dinero.

## Sin conexión

Quien tiene el permiso **Validar sin conexión** guarda en su móvil la lista del día al abrir el escáner con internet, y se actualiza cada minuto. Si el servidor no responde en 3 segundos, valida con esa lista y envía las entradas cuando vuelve la conexión, con su hora real. Sin conexión un móvil no sabe lo que pasa en otro: el mismo QR podría pasar por dos puertas. Si ocurre, al sincronizar sale un aviso en la fiesta. La lista guardada lleva nombres y DNI (tapado, sin el permiso de verlo) y una huella de cada QR, nunca el QR. Se borra al salir, o al abrir el escáner cuando la fiesta ha terminado.

## Estadísticas

Cada fiesta tiene las suyas, en directo: asistencia, llegadas cada 15 minutos, tipos, RRPP, puerta y dinero. En **Estadísticas** se comparan todas. Al borrar una fiesta se guarda su resumen. Solo las ves tú.

## RRPP y apuntarse con un enlace

En la fiesta activas **Lista abierta a los RRPP** y en **RRPP** creas uno para cada persona, con su tipo de entrada y un máximo si quieres. Quien lo abre se apunta a sí mismo o a varios (hasta 10 por envío), con el DNI, el nombre y el correo validados. Todos quedan **por aprobar**: hasta que los apruebes no se les envía el QR ni pueden entrar, ni siquiera a mano desde la puerta. Puedes dejar que otros aprueben con el permiso **Aprobar a quien se apunta** de Accesos; en cada persona queda quién la aprobó o rechazó y cuándo. Con **Darle su panel** el RRPP recibe un enlace privado: ve solo las fiestas en las que lo has puesto y solo a la gente que trae él, con el DNI tapado, y puede añadir personas o quitar a las que siguen por aprobar. El mismo panel le sirve para las siguientes fiestas. Si quitas a un RRPP, su enlace deja de funcionar y su gente se conserva.

## Accesos

En **Accesos** creas un enlace personal para cada persona, con sus permisos y las fiestas que puede ver. Se cambian o se quitan al momento, aunque ya haya entrado. El enlace solo se muestra al crearlo: si se pierde, genera uno nuevo y el anterior deja de valer. Crear y borrar fiestas, el registro, los CSV y los accesos son siempre solo tuyos.

## Registro de personas

Todo el que entra en una lista queda en **Personas**, con las fiestas en las que ha estado y si entró. Se conserva aunque borres la fiesta. Desde ahí se corrigen sus datos, se añaden a fiestas y se les envía o reenvía la entrada, de una en una o en grupo, y se eliminan. Hay filtros por fiesta y por estado del correo. Para una fiesta nueva, en **Añadir personas > De tu registro** eliges a quién añadir. Si alguien pide que borres sus datos, **Borrar del registro y de todas las fiestas** lo elimina de todas partes.

## Reenviar una entrada

En el panel, **Opciones > Reenviar con QR nuevo**. El QR anterior deja de valer en ese momento.

## Después del evento

En **Ajustes**, descarga el CSV si lo necesitas y borra la fiesta. Las personas siguen en el registro, que contiene DNIs: informa a los asistentes de que los guardas y para qué, y no los conserves más tiempo del necesario.

## En local

Copia `.env.example` a `.env.local`, rellénalo y ejecuta `npm install` y `npm run dev`.

## Cómo evita el doble uso

`app/api/scan/route.ts` comprueba y marca la entrada en un único `UPDATE ... WHERE used_at IS NULL`. Aunque dos móviles escaneen el mismo QR a la vez, solo uno recibe "válida". El QR lleva un código aleatorio de 130 bits, sin datos personales.
