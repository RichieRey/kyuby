// Notificaciones programadas en el celular (solo app Android). Cada vez que
// cambian los items, los pagos o los días de aviso, se borran los avisos
// programados y se vuelven a programar los de los pagos pendientes que
// vencen en este mes y el siguiente: uno cuando faltan los días de aviso y
// otro el día del vencimiento, a las 9 a. m. Llegan aunque la app esté cerrada.
import { Capacitor } from '@capacitor/core'
import { LocalNotifications } from '@capacitor/local-notifications'
import { dueDateInMonth, paymentId, addMonths, formatCOP } from './billing'

const HORA_AVISO = 9
const MESES_ADELANTE = 2 // este mes y el siguiente

export const remindersSupported = () => Capacitor.isNativePlatform()

// Id numérico estable para cada aviso (el plugin pide un entero de 32 bits).
function numericId(text) {
  let h = 0
  for (let i = 0; i < text.length; i++) h = (Math.imul(31, h) + text.charCodeAt(i)) | 0
  return Math.abs(h) % 2147483647 || 1
}

function at9(date, daysBefore = 0) {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate() - daysBefore, HORA_AVISO)
}

// Lista de avisos a programar. Separada del plugin para poder probarla.
export function buildReminders(items, payments, diasAviso, now = new Date()) {
  const out = []
  let { year, month } = { year: now.getFullYear(), month: now.getMonth() }
  for (let m = 0; m < MESES_ADELANTE; m++) {
    for (const item of items) {
      const due = dueDateInMonth(item, year, month)
      const pid = paymentId(item.id, year, month)
      if (!due || payments[pid]?.paid) continue
      const valor = item.amount ? ` (${formatCOP(item.amount)})` : ''
      const candidatos = [
        {
          at: at9(due, diasAviso),
          body: `${item.name} vence en ${diasAviso === 1 ? '1 día' : `${diasAviso} días`}${valor}`,
        },
        { at: at9(due), body: `${item.name} vence hoy${valor}` },
      ]
      for (const c of candidatos) {
        if (c.at <= now) continue
        out.push({
          id: numericId(`${pid}_${c.at.getTime()}`),
          title: 'Kyuby',
          body: c.body,
          at: c.at,
        })
      }
    }
    ;({ year, month } = addMonths(year, month, 1))
  }
  return out
}

let permisoPedido = false

export async function syncReminders(items, payments, diasAviso) {
  if (!remindersSupported()) return
  let perm = await LocalNotifications.checkPermissions()
  if (perm.display === 'prompt' && !permisoPedido) {
    permisoPedido = true
    perm = await LocalNotifications.requestPermissions()
  }
  if (perm.display !== 'granted') return

  const pending = await LocalNotifications.getPending()
  if (pending.notifications.length) {
    await LocalNotifications.cancel({
      notifications: pending.notifications.map((n) => ({ id: n.id })),
    })
  }
  const reminders = buildReminders(items, payments, diasAviso)
  if (!reminders.length) return
  await LocalNotifications.schedule({
    notifications: reminders.map((r) => ({
      id: r.id,
      title: r.title,
      body: r.body,
      schedule: { at: r.at, allowWhileIdle: true },
    })),
  })
}
