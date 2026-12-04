// Factura electrónica de la DIAN. Muchas empresas en Colombia mandan con la
// factura un .zip (o un .xml suelto) con el documento oficial en XML (UBL).
// Ahí el valor a pagar y la fecha límite van en campos fijos:
//   <cbc:PayableAmount currencyID="COP">147919.91</cbc:PayableAmount>
//   <cbc:PaymentDueDate>2026-12-15</cbc:PaymentDueDate>
// El .zip se abre con DecompressionStream, que ya trae el navegador (y el
// WebView de Android), así que no hace falta otra dependencia.

// Lee un .zip y devuelve [{ name, bytes }] de sus archivos.
export async function unzip(bytes) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  // Fin del directorio central: firma 0x06054b50, buscada desde el final.
  let eocd = -1
  for (let i = bytes.length - 22; i >= Math.max(0, bytes.length - 65557); i--) {
    if (view.getUint32(i, true) === 0x06054b50) {
      eocd = i
      break
    }
  }
  if (eocd < 0) throw new Error('No es un .zip válido')
  const total = view.getUint16(eocd + 10, true)
  let p = view.getUint32(eocd + 16, true)
  const files = []
  for (let n = 0; n < total; n++) {
    if (view.getUint32(p, true) !== 0x02014b50) break
    const method = view.getUint16(p + 10, true)
    const compSize = view.getUint32(p + 20, true)
    const nameLen = view.getUint16(p + 28, true)
    const extraLen = view.getUint16(p + 30, true)
    const commentLen = view.getUint16(p + 32, true)
    const localOffset = view.getUint32(p + 42, true)
    const name = new TextDecoder().decode(bytes.subarray(p + 46, p + 46 + nameLen))
    p += 46 + nameLen + extraLen + commentLen

    const localNameLen = view.getUint16(localOffset + 26, true)
    const localExtraLen = view.getUint16(localOffset + 28, true)
    const start = localOffset + 30 + localNameLen + localExtraLen
    const data = bytes.subarray(start, start + compSize)
    if (method === 0) files.push({ name, bytes: data })
    else if (method === 8) files.push({ name, bytes: await inflateRaw(data) })
  }
  return files
}

async function inflateRaw(data) {
  const stream = new Blob([data]).stream().pipeThrough(new DecompressionStream('deflate-raw'))
  return new Uint8Array(await new Response(stream).arrayBuffer())
}

// Saca { valor, fecha } del XML. El documento suele venir "envuelto" (el
// AttachedDocument trae la factura dentro de un CDATA, a veces escapada).
export function parseDianXml(xml) {
  const t = (xml || '').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"')
  const monto = t.match(/<cbc:PayableAmount[^>]*>\s*([\d.]+)\s*</)
  const fecha =
    t.match(/<cbc:PaymentDueDate>\s*(\d{4})-(\d{2})-(\d{2})/) ||
    t.match(/<cbc:DueDate>\s*(\d{4})-(\d{2})-(\d{2})/)
  const valor = monto ? Math.round(parseFloat(monto[1])) : null
  return {
    valor: valor || null,
    fecha: fecha ? new Date(Number(fecha[1]), Number(fecha[2]) - 1, Number(fecha[3])) : null,
  }
}

// Recibe los adjuntos ya descargados ([{ filename, bytes }]) y devuelve el
// primer { valor, fecha } que encuentre en un XML de la DIAN, o null.
export async function dianFromAttachments(attachments) {
  const xmls = []
  for (const a of attachments) {
    const name = (a.filename || '').toLowerCase()
    if (name.endsWith('.xml')) xmls.push(a.bytes)
    else if (name.endsWith('.zip')) {
      for (const f of await unzip(a.bytes)) {
        if (f.name.toLowerCase().endsWith('.xml')) xmls.push(f.bytes)
      }
    }
  }
  for (const bytes of xmls) {
    const data = parseDianXml(new TextDecoder().decode(bytes))
    if (data.valor) return data
  }
  return null
}
