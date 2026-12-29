# Entradas con QR

Creas tus fiestas con cartel, fecha y lista (nombre, DNI y correo). Cada persona recibe su QR y en la puerta se escanea con el móvil. Cada QR vale una sola vez y solo para su fiesta.

- `/panel`: tus fiestas, su gente, el envío de entradas y quién ha entrado. Entra con `ADMIN_PASSWORD`.
- `/puerta`: escáner. Entra con `DOOR_PIN`.

## Probarla en tu ordenador, sin configurar nada

Con Node 20 o superior:

```
npm install
npm run demo
```

Abre http://localhost:3000. PIN de puerta: `123456`. Contraseña del panel: `demo1234`.

Escanea `demo-qr.png` con la webcam, por ejemplo abriéndolo en el móvil. La primera vez sale verde y la segunda, roja. `demo-qr-otra-fiesta.png` es de otra fecha y sale "Otra fiesta". Los correos no se envían: se guardan en `demo-correos/`. Al cerrar la demo se borra su base de datos.

## Desplegar

1. Sube esta carpeta a un repositorio **privado** de GitHub.
2. En Vercel: **Add New > Project** e importa el repositorio.
3. En el proyecto, pestaña **Storage**: crea una base de datos **Neon (Postgres)** en Fráncfort y conéctala. Eso añade `DATABASE_URL`. Las tablas se crean solas.
4. En **Settings > Environment Variables** añade el resto:

| Variable | Valor |
|---|---|
| `ADMIN_PASSWORD` | Contraseña del panel, 8 caracteres o más |
| `DOOR_PIN` | PIN de puerta, 6 caracteres o más |
| `SESSION_SECRET` | Texto aleatorio de 32 caracteres o más (`openssl rand -hex 32`) |
| `MAIL_FROM` | `Nombre <entradas@tudominio.es>` |

5. Añade también **una** de las dos formas de envío:
   - **Resend:** `RESEND_API_KEY`. Antes hay que verificar el dominio en Resend.
   - **Gmail:** `SMTP_USER` con tu correo y `SMTP_PASS` con una *contraseña de aplicación* de Google, no la normal. En `MAIL_FROM` pon esa misma cuenta.
6. Vuelve a desplegar (**Redeploy**) para que coja las variables.

## Cuándo vale un QR

El escáner solo abre las fiestas de ese momento: desde 6 horas antes de empezar hasta la hora de fin, en hora española. Si acaba después de medianoche, sigue contando como la misma fiesta. Si hay dos a la vez, el portero elige la suya. Un QR de otra fiesta sale en rojo con su nombre y fecha, y no se gasta.

## Antes del evento

1. Crea la fiesta y, en **Ajustes**, envíate una prueba para ver cómo queda la entrada.
2. Importa la lista y revisa los avisos.
3. Para ensayar el escaneo, crea una fiesta de prueba con fecha de hoy y bórrala al acabar.
4. No cambies la fecha de la fiesta real para probar.
5. Comprueba la cobertura de datos en la puerta. Sin internet no se puede validar.

## Registro de personas

Todo el que entra en una lista queda en **Personas**, con las fiestas en las que ha estado y si entró. Se conserva aunque borres la fiesta. Para una fiesta nueva, en **Añadir personas > De tu registro** eliges a quién añadir. Si alguien pide que borres sus datos, **Borrar del registro y de todas las fiestas** lo elimina de todas partes.

## Reenviar una entrada

En el panel, **Opciones > Reenviar con QR nuevo**. El QR anterior deja de valer en ese momento.

## Después del evento

En **Ajustes**, descarga el CSV si lo necesitas y borra la fiesta. Las personas siguen en el registro, que contiene DNIs: informa a los asistentes de que los guardas y para qué, y no los conserves más tiempo del necesario.

## En local

Copia `.env.example` a `.env.local`, rellénalo y ejecuta `npm install` y `npm run dev`.

## Cómo evita el doble uso

`app/api/scan/route.ts` comprueba y marca la entrada en un único `UPDATE ... WHERE used_at IS NULL`. Aunque dos móviles escaneen el mismo QR a la vez, solo uno recibe "válida". El QR lleva un código aleatorio de 130 bits, sin datos personales.
