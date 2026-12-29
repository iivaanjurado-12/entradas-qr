# Entradas con QR

Importas una lista (nombre, DNI y correo), cada persona recibe su QR y en la puerta se escanea con el móvil. Cada QR vale una sola vez.

- `/panel`: lista, envío de correos y quién ha entrado. Entra con `ADMIN_PASSWORD`.
- `/puerta`: escáner. Entra con `DOOR_PIN`.

## Probarla en tu ordenador, sin configurar nada

Con Node 20 o superior:

```
npm install
npm run demo
```

Abre http://localhost:3000. PIN de puerta: `123456`. Contraseña del panel: `demo1234`.

Escanea `demo-qr.png` con la webcam, por ejemplo abriéndolo en el móvil. La primera vez sale verde y la segunda, roja. Los correos no se envían: se guardan en `demo-correos/`. Al cerrar la demo se borra su base de datos.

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
   - **Gmail:** `SMTP_HOST=smtp.gmail.com`, `SMTP_PORT=465`, `SMTP_USER` con tu correo y `SMTP_PASS` con una *contraseña de aplicación* de Google, no la normal. En `MAIL_FROM` pon esa misma cuenta.
6. Vuelve a desplegar (**Redeploy**) para que coja las variables.

## Antes del evento

1. En el panel, guarda los datos del evento y envíate un correo de prueba.
2. Importa la lista y revisa los avisos.
3. Date de alta a ti mismo, envíate tu QR y escanéalo dos veces: la primera sale verde y la segunda roja.
4. Pulsa **Poner todas sin usar** para borrar las pruebas. No lo pulses con el evento empezado.
5. Comprueba la cobertura de datos en la puerta. Sin internet no se puede validar.

## Reenviar una entrada

En el panel, **Opciones > Reenviar con QR nuevo**. El QR anterior deja de valer en ese momento.

## Después del evento

Descarga el CSV si lo necesitas y pulsa **Borrar todos los datos**. La lista contiene DNIs: guárdala solo el tiempo necesario e informa a los asistentes de para qué los usas.

## En local

Copia `.env.example` a `.env.local`, rellénalo y ejecuta `npm install` y `npm run dev`.

## Cómo evita el doble uso

`app/api/scan/route.ts` comprueba y marca la entrada en un único `UPDATE ... WHERE used_at IS NULL`. Aunque dos móviles escaneen el mismo QR a la vez, solo uno recibe "válida". El QR lleva un código aleatorio de 130 bits, sin datos personales.
