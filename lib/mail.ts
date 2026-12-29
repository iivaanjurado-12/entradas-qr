import { mkdir, writeFile } from 'node:fs/promises';
import nodemailer, { type SendMailOptions } from 'nodemailer';
import QRCode from 'qrcode';
import { ink, when } from './dates';
import type { Party } from './events';
import { drinksText, kindText, type TypeInfo } from './types';

const esc = (s: string) =>
  s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);

export async function sendTicket(to: { name: string; dni: string; email: string; token: string }, ev: Party, poster: Buffer | null, type?: TypeInfo) {
  const from = process.env.MAIL_FROM;
  if (!from) throw new Error('Falta la variable MAIL_FROM');
  const png = await QRCode.toBuffer(to.token, { type: 'png', width: 640, margin: 4, errorCorrectionLevel: 'M' });
  const title = ev.name;
  const details = [when(ev.starts, ev.ends), ev.place].filter(Boolean);
  const perks = type ? [kindText(type), drinksText(type.drinks)].join(' · ') : '';
  const subject = `Tu entrada para ${title}`;
  const rule = 'Entrada personal. Lleva tu DNI: se comprobará en la puerta. El QR solo sirve una vez y solo para esta fecha, no lo compartas.';

  const owner = from.replace(/<.*>/, '').replace(/"/g, '').trim();
  const privacy = `${owner && !owner.includes('@') ? `${owner} guarda` : 'Guardamos'} tu nombre, DNI, correo y asistencia para gestionar tu entrada, controlar el acceso y llevar el registro de asistentes a las fiestas. Para consultar, corregir o borrar tus datos, responde a este correo.`;

  const html = `<!doctype html><html lang="es"><body style="margin:0;background:#121214;font-family:Arial,Helvetica,sans-serif;color:#121214">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#121214"><tr><td align="center" style="padding:24px 12px">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:440px;background:#ffffff">
${poster ? '<tr><td><img src="cid:cartel" width="440" alt="" style="display:block;width:100%;height:auto"></td></tr>' : ''}
<tr><td style="background:${ev.color};color:${ink(ev.color)};padding:24px">
<div style="font-size:28px;line-height:1.1;font-weight:bold">${esc(title)}</div>
${details.map((d) => `<div style="font-size:16px;line-height:1.4;padding-top:8px">${esc(d)}</div>`).join('')}
</td></tr>
<tr><td align="center" style="padding:20px 24px 4px"><img src="cid:qr" width="300" height="300" alt="Código QR de tu entrada (también va adjunto)" style="display:block;width:300px;max-width:100%;height:auto"></td></tr>
<tr><td align="center" style="padding:4px 24px 22px"><div style="font-size:21px;font-weight:bold">${esc(to.name)}</div><div style="font-size:16px;padding-top:4px">DNI ${esc(to.dni)}</div></td></tr>
${type ? `<tr><td style="padding:0 24px 22px"><div style="background:${type.color};color:${ink(type.color)};border:1px solid #d5d5d8;padding:14px;text-align:center"><div style="font-size:22px;font-weight:bold">${esc(type.name)}</div><div style="font-size:15px;padding-top:4px">${esc(perks)}</div></div></td></tr>` : ''}
${ev.message ? `<tr><td style="padding:0 24px 18px;font-size:15px;line-height:1.5">${esc(ev.message).replace(/\n/g, '<br>')}</td></tr>` : ''}
<tr><td style="padding:16px 24px 24px;border-top:2px dashed #c4c4c8;font-size:14px;line-height:1.5;color:#4c4c52">${rule}</td></tr>
<tr><td style="padding:0 24px 24px;font-size:12px;line-height:1.5;color:#5f5f66">${esc(privacy)}</td></tr>
</table></td></tr></table></body></html>`;
  const text = [title, ...details, '', `${to.name} - DNI ${to.dni}`, ...(type ? [`${type.name}: ${perks}`] : []), '', ev.message, '', 'Tu código QR va adjunto en este correo.', rule, '', privacy].join('\n');

  const images = [
    { filename: 'entrada-qr.png', content: png, cid: 'qr' },
    ...(poster ? [{ filename: 'cartel.jpg', content: poster, cid: 'cartel' }] : []),
  ];

  // Modo demo (npm run demo): el correo se guarda en una carpeta en vez de enviarse.
  if (process.env.DEMO === '1') {
    const file = to.email.replace(/[^a-z0-9.@_-]/gi, '_');
    await mkdir('demo-correos', { recursive: true });
    await writeFile(`demo-correos/${file}.png`, png);
    await writeFile(`demo-correos/${file}.html`, html.replace('cid:qr', `${file}.png`).replace('cid:cartel', `data:image/jpeg;base64,${poster?.toString('base64')}`).replace('<html lang="es">', '<html lang="es"><meta charset="utf-8">'));
    return;
  }

  if (process.env.RESEND_API_KEY) {
    const res = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: { Authorization: `Bearer ${process.env.RESEND_API_KEY}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        from, to: [to.email], subject, html, text,
        attachments: images.map((i) => ({ filename: i.filename, content: i.content.toString('base64'), content_id: i.cid })),
      }),
      signal: AbortSignal.timeout(20_000),
    });
    if (!res.ok) {
      const j = (await res.json().catch(() => ({}))) as { message?: string };
      throw new Error(`Resend: ${j.message ?? res.status}`);
    }
    return;
  }

  await sendSmtp({ from, to: { name: to.name, address: to.email }, subject, html, text, attachments: images });
}

async function sendSmtp(message: SendMailOptions) {
  const env = (k: string) => (process.env[k] ?? '').trim();
  const user = env('SMTP_USER');
  // Con una cuenta de Gmail, el servidor y el puerto se ponen solos.
  const gmail = /@(gmail|googlemail)\.com$/i.test(user);
  const host = gmail ? 'smtp.gmail.com' : env('SMTP_HOST');
  const pass = gmail ? env('SMTP_PASS').replace(/\s/g, '') : env('SMTP_PASS');
  if (!host || !user || !pass) throw new Error('Falta configurar RESEND_API_KEY o los datos SMTP');

  const ports = gmail ? [465, 587] : [Number(env('SMTP_PORT')) || 465];
  for (const [i, port] of ports.entries()) {
    try {
      await nodemailer
        .createTransport({ host, port, secure: port === 465, requireTLS: port === 587, auth: { user, pass }, connectionTimeout: 10_000, socketTimeout: 20_000 })
        .sendMail(message);
      return;
    } catch (e) {
      const { code, command, message: detail } = e as { code?: string; command?: string; message: string };
      console.error('SMTP', { host, port, code, command });
      if (code === 'EAUTH') throw new Error('El correo no acepta el usuario o la contraseña. Con Gmail, SMTP_PASS debe ser una contraseña de aplicación.');
      // Solo se prueba el otro puerto si no se llegó a conectar: así nunca se duplica un correo.
      if (command === 'CONN' && i < ports.length - 1) continue;
      throw new Error(command === 'CONN' ? `No se puede conectar con ${host}:${port} (${detail})` : detail);
    }
  }
}
