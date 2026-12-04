// Lectores de facturas por proveedor.
//
// Cada proveedor declara sus correos remitentes y cómo sacar el valor y la
// fecha límite. Para agregar uno nuevo basta con sumar una entrada a
// PROVEEDORES_GMAIL. Los formatos marcados con `probado: true` se revisaron
// con correos reales (nov-2026); los demás usan el lector genérico.
//
// Cada lector recibe el mensaje ya leído:
//   { id, sender, subject, date, text, hasPdf, getPdfText, hasDian, getDianData }
// y devuelve { valor, fechaPago, fuente } o null si no es una factura.
// Nunca lanzan excepción para no tumbar el escaneo por un correo raro.

import { findLabeledAmount, findDates, pickDueDate, parseGS1 } from './billText'

function fromText(message) {
  const valor = findLabeledAmount(message.text)
  if (!valor) return null
  return { valor, fechaPago: pickDueDate(findDates(message.text), message.date), fuente: 'correo' }
}

async function fromPdf(message) {
  if (!message.hasPdf) return null
  const pdf = await message.getPdfText()
  if (!pdf) return null
  const gs1 = parseGS1(pdf)
  const valor = gs1.valor || findLabeledAmount(pdf)
  if (!valor) return null
  return {
    valor,
    fechaPago: gs1.fecha || pickDueDate(findDates(pdf), message.date),
    fuente: 'pdf',
  }
}

// Factura electrónica DIAN (.zip o .xml adjunto): el dato más confiable.
async function fromDian(message) {
  if (!message.hasDian) return null
  const data = await message.getDianData()
  if (!data?.valor) return null
  return { valor: data.valor, fechaPago: data.fecha, fuente: 'xml' }
}

// Genérico: factura electrónica DIAN si viene, luego el texto del correo y
// por último el PDF adjunto.
async function generic(message) {
  return (await fromDian(message)) || fromText(message) || (await fromPdf(message))
}

export const PROVEEDORES_GMAIL = [
  {
    id: 'claro',
    nombre: 'Claro',
    nombreSugerido: 'Claro Hogar',
    tipo: 'servicio',
    remitentes: ['facturasclarocol@claro.com.co'],
    probado: true,
    // "VALOR A PAGAR $ 113.149" y "FECHA DE PAGO Nov 23/26" en el cuerpo.
    leer: async (m) => fromText(m),
  },
  {
    id: 'vanti',
    nombre: 'Vanti',
    nombreSugerido: 'Gas Vanti',
    tipo: 'servicio',
    remitentes: ['facturacioncolombia@grupovanti.com', 'facturas@grupovanti.com'],
    probado: true,
    // El correo no trae datos; el PDF trae el código de barras con el valor
    // (3900) y la fecha de "Pago oportuno".
    leer: async (m) => fromPdf(m),
  },
  {
    id: 'tigo',
    nombre: 'Tigo',
    nombreSugerido: 'Tigo móvil',
    tipo: 'servicio',
    remitentes: ['facturas@facturas.tigo.com.co', 'facturas@factura.tigo.com.co'],
    probado: true,
    // "Valor a pagar a la fecha $54,207"; el correo no trae fecha límite.
    leer: async (m) => fromText(m),
  },
  {
    id: 'enel',
    nombre: 'Enel',
    nombreSugerido: 'Energía Enel',
    tipo: 'servicio',
    remitentes: ['enel.com'],
    probado: false,
    leer: generic,
  },
  {
    id: 'etb',
    nombre: 'ETB',
    nombreSugerido: 'Internet ETB',
    tipo: 'servicio',
    remitentes: ['etb.com.co'],
    probado: false,
    leer: generic,
  },
  {
    id: 'movistar',
    nombre: 'Movistar',
    nombreSugerido: 'Movistar',
    tipo: 'servicio',
    remitentes: ['movistar.com.co', 'telefonica.com'],
    probado: false,
    leer: generic,
  },
  {
    id: 'acueducto',
    nombre: 'Acueducto de Bogotá',
    nombreSugerido: 'Agua',
    tipo: 'servicio',
    remitentes: ['acueducto.com.co'],
    probado: true,
    // El correo trae la fecha pero no el valor; el .zip adjunto trae la
    // factura electrónica DIAN con los dos (probado dic-2026).
    leer: generic,
  },
  {
    id: 'sanitas',
    nombre: 'EPS Sanitas Plan Premium',
    nombreSugerido: 'Sanitas Plan Premium',
    tipo: 'otro',
    remitentes: ['facturacion.epssanitas.com'],
    probado: true,
    // "Monto a pagar $ $ 59900" y "Fecha límite de pago 15/12/2026" en el correo.
    leer: generic,
  },
]

// Consulta de Gmail: correos de los remitentes conocidos de los últimos días
// que hablen de factura o de pagar (descarta avisos de contraseña, citas, etc.).
export function gmailQuery(days = 60) {
  const from = PROVEEDORES_GMAIL.flatMap((p) => p.remitentes).join(' OR ')
  return `from:(${from}) newer_than:${days}d (factura OR pagar)`
}

export function providerForSender(sender) {
  const s = (sender || '').toLowerCase()
  return PROVEEDORES_GMAIL.find((p) => p.remitentes.some((r) => s.includes(r))) || null
}

// Devuelve el candidato listo para mostrar, o null si el correo no es de un
// proveedor conocido. Si es de uno conocido pero no se le pudo sacar el
// valor, igual se devuelve con valor null y sinLeer: true, para que el
// usuario lo escriba a mano en vez de perder la factura sin enterarse.
export async function detectBill(message) {
  const provider = providerForSender(message.sender)
  if (!provider) return null
  let result = null
  try {
    result = await provider.leer(message)
  } catch (e) {
    console.warn(`No se pudo leer la factura de ${provider.nombre}:`, e)
  }
  return {
    messageId: message.id,
    proveedorId: provider.id,
    proveedor: provider.nombre,
    categoriaSugerida: provider.tipo,
    nombreSugerido: provider.nombreSugerido,
    probado: provider.probado,
    recibido: message.date,
    valor: null,
    fechaPago: null,
    fuente: null,
    sinLeer: !result,
    ...result,
  }
}
