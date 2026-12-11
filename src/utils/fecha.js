// Formato de fechas del sistema: SIEMPRE dd/mm/aaaa (y dd/mm/aaaa hh:mm cuando hay hora).
// Toda salida de fechas hacia el usuario (reportes, mails, asistente) pasa por acá.

// Acepta 'YYYY-MM-DD', 'YYYY-MM-DD HH:MM:SS', 'YYYY-MM-DDTHH:MM...' o un Date.
// Devuelve { y, m, d, hh, mm } como números (hh/mm = null si no traía hora) o null si no se entiende.
function partes(valor) {
  if (valor === null || valor === undefined || valor === '') return null;
  if (valor instanceof Date) {
    if (Number.isNaN(valor.getTime())) return null;
    return { y: valor.getFullYear(), m: valor.getMonth() + 1, d: valor.getDate(), hh: valor.getHours(), mm: valor.getMinutes() };
  }
  const r = /^(\d{4})-(\d{2})-(\d{2})(?:[ T](\d{2}):(\d{2}))?/.exec(String(valor));
  if (!r) return null;
  return { y: +r[1], m: +r[2], d: +r[3], hh: r[4] === undefined ? null : +r[4], mm: r[5] === undefined ? null : +r[5] };
}

const dos = (n) => String(n).padStart(2, '0');

// '2026-12-05' -> '05/12/2026'. Si no se puede interpretar, devuelve el valor tal cual.
export function formatearFecha(valor) {
  const p = partes(valor);
  return p ? `${dos(p.d)}/${dos(p.m)}/${p.y}` : valor === null || valor === undefined ? '' : String(valor);
}

// '2026-12-05 09:30:00' -> '05/12/2026 09:30'. Sin hora en el origen, devuelve solo la fecha.
export function formatearFechaHora(valor) {
  const p = partes(valor);
  if (!p) return valor === null || valor === undefined ? '' : String(valor);
  const fecha = `${dos(p.d)}/${dos(p.m)}/${p.y}`;
  return p.hh === null ? fecha : `${fecha} ${dos(p.hh)}:${dos(p.mm)}`;
}

// Cambia las fechas ISO que aparezcan dentro de un texto libre (ej. el detalle de la auditoría,
// que en registros viejos quedó como '2026-12-21 08:00:00') por dd/mm/aaaa.
export function formatearFechasEnTexto(texto) {
  if (!texto) return texto ?? '';
  return String(texto).replace(/(\d{4})-(\d{2})-(\d{2})/g, '$3/$2/$1');
}

// Ahora mismo en horario argentino: '30/11/2026 14:05' (para "Emitido el ...")
export function ahoraAR(d = new Date()) {
  const f = new Intl.DateTimeFormat('es-AR', {
    timeZone: 'America/Argentina/Tucuman', hour12: false,
    day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit',
  }).formatToParts(d);
  const g = (t) => f.find((x) => x.type === t).value;
  return `${g('day')}/${g('month')}/${g('year')} ${g('hour') === '24' ? '00' : g('hour')}:${g('minute')}`;
}

// Para Excel: una fecha REAL (no texto). ExcelJS guarda los Date en UTC, así que armo el Date
// con los números de la fecha en UTC para que la celda muestre exactamente ese día y hora.
export function aFechaExcel(valor, conHora = false) {
  const p = partes(valor);
  if (!p) return valor ?? '';
  return new Date(Date.UTC(p.y, p.m - 1, p.d, conHora ? p.hh ?? 0 : 0, conHora ? p.mm ?? 0 : 0));
}

export const FORMATO_EXCEL_FECHA = 'dd/mm/yyyy';
export const FORMATO_EXCEL_FECHA_HORA = 'dd/mm/yyyy hh:mm';

// ---- cálculo con fechas ISO (aaaa-mm-dd), sin líos de zona horaria ----
const aISO = (f) => new Date(f.getTime() - f.getTimezoneOffset() * 60000).toISOString().slice(0, 10);

export function sumarDias(iso, dias) {
  const [y, m, d] = iso.split('-').map(Number);
  return aISO(new Date(y, m - 1, d + dias));
}

const NOMBRES_DIA = ['domingo', 'lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado'];

// '2026-12-05' -> 'sábado 05/12/2026'
export function fechaConDia(iso) {
  const [y, m, d] = iso.split('-').map(Number);
  return `${NOMBRES_DIA[new Date(y, m - 1, d).getDay()]} ${formatearFecha(iso)}`;
}

// ¿Es una fecha real del calendario? (descarta 31/02, etc.)
export function fechaValida(y, m, d) {
  const f = new Date(y, m - 1, d);
  return f.getFullYear() === y && f.getMonth() === m - 1 && f.getDate() === d;
}

export const armarISO = (y, m, d) => `${y}-${dos(m)}-${dos(d)}`;
