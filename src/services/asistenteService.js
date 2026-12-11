import { hoyISO } from '../utils/helpers.js';
import {
  formatearFecha, fechaConDia, sumarDias, fechaValida, armarISO,
} from '../utils/fecha.js';
import medicoDAO from '../dao/MedicoDAO.js';
import pacienteDAO from '../dao/PacienteDAO.js';
import turnoDAO from '../dao/TurnoDAO.js';
import { disponibilidad, primerLibre } from './agendaService.js';

/**
 * Asistente del consultorio: SIN IA externa ni internet.
 * Detecta la intención con palabras clave y expresiones regulares (sobre el texto sin acentos
 * ni mayúsculas) y responde con datos reales, reusando los DAO y agendaService.
 *
 * Cada respuesta es { respuesta, acciones, intencion }.
 * Una acción es un botón: { tipo: 'ruta', texto, ruta } (abre una pantalla)
 *                      o { tipo: 'mensaje', texto, mensaje } (manda esa frase al asistente).
 */

// ---------------------------------------------------------------- utilidades de texto

// Sin acentos, en minúsculas y con espacios simples: "¿Mañana?" -> "¿manana?"
export const normalizar = (t) =>
  String(t ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/\s+/g, ' ').trim();

const escapar = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const hayPalabra = (texto, palabra) => new RegExp(`(^|[^a-z0-9])${escapar(palabra)}([^a-z0-9]|$)`).test(texto);

const MESES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];
const DIAS = { lunes: 1, martes: 2, miercoles: 3, jueves: 4, viernes: 5, sabado: 6, domingo: 7 };

const rol = (u) => u.rol;
const puedeDarTurnos = (u) => u.rol === 'ADMIN' || u.rol === 'RECEPCIONISTA';
const nombreMedico = (m) => `Dr/a. ${m.apellido}, ${m.nombre}`;
const hhmm = (h) => String(h).slice(0, 5);

const responder = (respuesta, acciones = [], intencion = 'ayuda') => ({ respuesta, acciones, intencion });
const botonRuta = (texto, ruta) => ({ tipo: 'ruta', texto, ruta });
const botonMensaje = (texto, mensaje = texto) => ({ tipo: 'mensaje', texto, mensaje });

// ---------------------------------------------------------------- fechas en lenguaje natural

/**
 * Busca una fecha en el mensaje (ya normalizado): "hoy", "mañana", "pasado mañana",
 * "el viernes", "5/12", "5/12/2026", "5 de diciembre", "2026-12-05".
 * Devuelve 'aaaa-mm-dd' o null si no hay ninguna.
 */
export function extraerFecha(n, hoy = hoyISO()) {
  if (/\bpasado manana\b/.test(n)) return sumarDias(hoy, 2);
  if (/\bmanana\b/.test(n)) return sumarDias(hoy, 1);
  if (/\bhoy\b/.test(n)) return hoy;

  const anioHoy = Number(hoy.slice(0, 4));
  // si no dice el año y la fecha ya pasó este año, se entiende que es la del año que viene
  const completar = (d, m, a) => {
    let anio = a === undefined ? anioHoy : a < 100 ? 2000 + a : a;
    if (!fechaValida(anio, m, d)) return null;
    if (a === undefined && armarISO(anio, m, d) < hoy) anio += 1;
    return fechaValida(anio, m, d) ? armarISO(anio, m, d) : null;
  };

  let r = /\b(\d{4})-(\d{2})-(\d{2})\b/.exec(n);
  if (r) return fechaValida(+r[1], +r[2], +r[3]) ? armarISO(+r[1], +r[2], +r[3]) : null;

  r = /\b(\d{1,2}) de (enero|febrero|marzo|abril|mayo|junio|julio|agosto|septiembre|setiembre|octubre|noviembre|diciembre)(?: de (\d{4}))?\b/.exec(n);
  if (r) {
    const mes = r[2] === 'setiembre' ? 9 : MESES.indexOf(r[2]) + 1;
    return completar(+r[1], mes, r[3] ? +r[3] : undefined);
  }

  r = /\b(\d{1,2})[/-](\d{1,2})(?:[/-](\d{2}|\d{4}))?\b/.exec(n);
  if (r) return completar(+r[1], +r[2], r[3] ? +r[3] : undefined);

  r = /\b(lunes|martes|miercoles|jueves|viernes|sabado|domingo)\b/.exec(n);
  if (r) {
    const [y, m, d] = hoy.split('-').map(Number);
    const hoySemana = new Date(y, m - 1, d).getDay() || 7;
    return sumarDias(hoy, (DIAS[r[1]] - hoySemana + 7) % 7); // el próximo, contando hoy
  }
  return null;
}

// ---------------------------------------------------------------- intenciones

// El orden importa: la primera que coincide gana
const INTENCIONES = [
  ['gracias', (n) => /^(muchas )?gracias\b|^(genial|perfecto|listo|chau|adios|hasta luego)\b/.test(n)],
  ['saludo', (n) => /^(hola|holis|hey|buen[oa]s?( (dias|tardes|noches))?|que tal|buenas)\b/.test(n) && n.split(' ').length <= 4],
  ['saludo', (n) => /^(ayuda|ayudame|menu|opciones|que (podes|puedes|sabes) hacer)\b/.test(n) && n.split(' ').length <= 5],
  ['ayuda_dar', (n) => /(como|donde).*\b(dar|doy|saco|sacar|pido|pedir|asigno|asignar|crear|creo|cargo|cargar|agendo|agendar|registro)\b.*turno|^(dar|sacar|asignar|agendar) (un )?turno$/.test(n)],
  ['ayuda_reprogramar', (n) => /reprogram|(cambiar|cambio|modificar|mover|muevo)\b.*\b(turno|horario|fecha)/.test(n)],
  ['ayuda_cancelar', (n) => /cancel|anular|anulo/.test(n)],
  ['ayuda_password', (n) => /contrasena|clave|password|olvide mi/.test(n)],
  ['ayuda_reportes', (n) => /reporte|descarg|exportar|excel|\bpdf\b|\bcsv\b|informe/.test(n)],
  ['historia', (n) => /historia clinica|diagnostico|tratamiento|evolucion/.test(n)],
  ['quedan', (n) => /cuantos turnos|turnos (que )?(quedan|faltan|restantes)|cuantos (pacientes|me quedan|quedan|faltan)/.test(n)],
  ['sigue', (n) => /quien (sigue|viene|es el (proximo|siguiente))|(siguiente|proximo) paciente|a quien (sigue|atiendo)|quien me sigue/.test(n)],
  ['primer_libre', (n) => /primer(o|a)? (turno|horario|hueco|lugar)?\s*(libre|disponible)|(proximo|siguiente) (turno|horario|hueco|lugar) (libre|disponible)|cuando (tiene|hay|atiende) .*(lugar|turno|libre)|primer (turno|horario)/.test(n)],
  ['libres', (n) => /(turnos?|horarios?|lugares?|huecos?) (libres?|disponibles?)|(hay|queda|quedan|tiene|tienen) (algun )?(turnos?|lugar|horarios?|libre)|disponibilidad|agenda libre/.test(n)],
  ['proximo_paciente', (n) => /(proximo|siguiente|ultimo)\s+turno\s+(de|del|para)\b|cuando (tiene|es el|viene)\b.*\bturno|\bturno de\b/.test(n)],
  ['buscar', (n) => /\b(buscar?|busca|buscame|encontra|encontrame|ficha|paciente|pacientes|dni|documento)\b/.test(n)],
];

export function detectarIntencion(mensaje) {
  const n = normalizar(mensaje);
  return INTENCIONES.find(([, prueba]) => prueba(n))?.[0] ?? null;
}

// ---------------------------------------------------------------- médicos

/**
 * Busca de qué médico habla el mensaje (por apellido, especialidad o nombre).
 * Respeta los roles: el médico solo accede a sus propios datos.
 * Devuelve { medico } o { respuesta } (para cortar y preguntar / avisar).
 */
async function resolverMedico(n, usuario, pregunta) {
  const medicos = await medicoDAO.listar({ soloActivos: true });
  const porApellido = medicos.filter((m) => hayPalabra(n, normalizar(m.apellido)));
  const porEspecialidad = medicos.filter((m) => {
    const raiz = normalizar(m.especialidad).split(' ')[0].slice(0, 6);
    return raiz.length >= 5 && n.split(' ').some((p) => p.startsWith(raiz));
  });
  const porNombre = medicos.filter((m) => hayPalabra(n, normalizar(m.nombre)));
  const encontrados = [porApellido, porEspecialidad, porNombre].find((l) => l.length > 0) ?? [];

  if (rol(usuario) === 'MEDICO') {
    const yo = medicos.find((m) => m.id === usuario.medico_id);
    if (encontrados.length > 0 && !encontrados.some((m) => m.id === usuario.medico_id)) {
      return { respuesta: responder('Como médico solo puedo mostrarte tu propia agenda y tus propios turnos.', [botonRuta('Ir a mi agenda', '/mi-agenda')], 'sin_permiso') };
    }
    if (!yo) return { respuesta: responder('No encontré tu ficha de médico en el sistema.', [], 'error') };
    return { medico: yo };
  }

  if (encontrados.length === 1) return { medico: encontrados[0] };
  const opciones = encontrados.length > 1 ? encontrados : medicos;
  return {
    respuesta: responder(
      encontrados.length > 1 ? 'Hay más de un médico que coincide. ¿De cuál?' : '¿De qué médico? Elegí uno o escribí su apellido.',
      opciones.slice(0, 8).map((m) => botonMensaje(`${m.apellido} (${m.especialidad})`, pregunta(m))),
      'pregunta_medico'
    ),
  };
}

// ---------------------------------------------------------------- handlers

async function turnosLibres(n, usuario) {
  const fecha = extraerFecha(n) ?? hoyISO();
  const r = await resolverMedico(n, usuario, (m) => `turnos libres de ${m.apellido} el ${formatearFecha(fecha)}`);
  if (r.respuesta) return r.respuesta;
  const { medico } = r;

  const cuando = fechaConDia(fecha);
  const botonPrimero = botonMensaje(`Primer turno libre de ${medico.apellido}`, `primer turno libre de ${medico.apellido}`);
  if (fecha < hoyISO()) return responder(`El ${cuando} ya pasó. Probá con hoy o una fecha futura.`, [botonPrimero], 'libres');

  const slots = await disponibilidad(medico.id, fecha);
  if (slots.length === 0) {
    return responder(`${nombreMedico(medico)} no atiende el ${cuando}.`, [botonPrimero], 'libres');
  }
  const libres = slots.filter((s) => s.disponible).map((s) => hhmm(s.hora));
  if (libres.length === 0) {
    return responder(`${nombreMedico(medico)} no tiene horarios libres el ${cuando} (los ${slots.length} están ocupados o ya pasaron).`, [botonPrimero], 'libres');
  }

  const lista = libres.length > 24 ? `${libres.slice(0, 24).join(', ')} y ${libres.length - 24} más` : libres.join(', ');
  const texto = `${nombreMedico(medico)} tiene ${libres.length} ${libres.length === 1 ? 'horario libre' : 'horarios libres'} el ${cuando}:\n${lista}`;
  const acciones = puedeDarTurnos(usuario)
    ? libres.slice(0, 6).map((h) => botonRuta(`Dar turno a las ${h}`, `/turnos?nuevo=1&medico=${medico.id}&fecha=${fecha}&hora=${h}`))
    : [botonRuta('Ver mi agenda', `/mi-agenda?fecha=${fecha}`)];
  return responder(texto, acciones, 'libres');
}

async function primerHorarioLibre(n, usuario) {
  const r = await resolverMedico(n, usuario, (m) => `primer turno libre de ${m.apellido}`);
  if (r.respuesta) return r.respuesta;
  const { medico } = r;
  const desde = extraerFecha(n) ?? hoyISO();
  const libre = await primerLibre(medico.id, desde < hoyISO() ? hoyISO() : desde);
  if (!libre) return responder(`${nombreMedico(medico)} no tiene horarios libres en los próximos 60 días.`, [], 'primer_libre');
  const h = hhmm(libre.hora);
  return responder(
    `El primer horario libre de ${nombreMedico(medico)} es el ${fechaConDia(libre.fecha)} a las ${h}.`,
    puedeDarTurnos(usuario)
      ? [botonRuta(`Dar turno a las ${h}`, `/turnos?nuevo=1&medico=${medico.id}&fecha=${libre.fecha}&hora=${h}`)]
      : [botonRuta('Ver mi agenda', `/mi-agenda?fecha=${libre.fecha}`)],
    'primer_libre'
  );
}

// Turnos de hoy que el usuario puede ver (el médico solo los suyos)
async function turnosDeHoy(usuario, medicoId) {
  const filtros = { desde: hoyISO(), hasta: hoyISO() };
  if (rol(usuario) === 'MEDICO') filtros.medico_id = usuario.medico_id;
  else if (medicoId) filtros.medico_id = medicoId;
  return turnoDAO.listar(filtros);
}

const PENDIENTES = ['PENDIENTE', 'CONFIRMADO'];
const minutosAhora = () => { const d = new Date(); return d.getHours() * 60 + d.getMinutes(); };
const aMin = (h) => Number(String(h).slice(0, 2)) * 60 + Number(String(h).slice(3, 5));

async function cuantosQuedan(n, usuario) {
  let medicoId;
  if (rol(usuario) !== 'MEDICO') {
    const medicos = await medicoDAO.listar({ soloActivos: true });
    medicoId = medicos.find((m) => hayPalabra(n, normalizar(m.apellido)))?.id;
  }
  const turnos = await turnosDeHoy(usuario, medicoId);
  const vigentes = turnos.filter((t) => t.estado !== 'CANCELADO');
  const quedan = vigentes.filter((t) => PENDIENTES.includes(t.estado));
  const atendidos = vigentes.filter((t) => t.estado === 'ATENDIDO').length;
  const vencidos = quedan.filter((t) => aMin(t.hora) < minutosAhora() - 20).length;

  if (vigentes.length === 0) return responder(`Hoy (${formatearFecha(hoyISO())}) no hay turnos.`, [], 'quedan');
  let texto = `Hoy ${fechaConDia(hoyISO())}: ${vigentes.length} ${vigentes.length === 1 ? 'turno' : 'turnos'}, ` +
    `${atendidos} ya atendidos y ${quedan.length} por atender.`;
  if (vencidos > 0) texto += ` (${vencidos} con horario ya pasado sin marcar como atendido o ausente.)`;

  if (rol(usuario) !== 'MEDICO' && !medicoId && quedan.length > 0) {
    const porMedico = new Map();
    for (const t of quedan) porMedico.set(t.medico, (porMedico.get(t.medico) ?? 0) + 1);
    texto += '\nPor médico: ' + [...porMedico].map(([m, c]) => `${m} (${c})`).join(', ') + '.';
  }
  const acciones = [botonRuta(rol(usuario) === 'MEDICO' ? 'Ver mi agenda' : 'Ver la agenda de hoy', rol(usuario) === 'MEDICO' ? '/mi-agenda' : '/turnos')];
  if (quedan.length > 0) acciones.push(botonMensaje('¿Quién sigue?', 'quién sigue'));
  return responder(texto, acciones, 'quedan');
}

async function quienSigue(n, usuario) {
  let medicoId;
  if (rol(usuario) !== 'MEDICO') {
    const medicos = await medicoDAO.listar({ soloActivos: true });
    medicoId = medicos.find((m) => hayPalabra(n, normalizar(m.apellido)))?.id;
  }
  const turnos = (await turnosDeHoy(usuario, medicoId)).filter((t) => PENDIENTES.includes(t.estado));
  if (turnos.length === 0) return responder('No quedan pacientes por atender hoy.', [], 'sigue');

  // el siguiente de cada médico: el primero que todavía no pasó (20 min de tolerancia) o, si no, el más atrasado
  const porMedico = new Map();
  for (const t of turnos) porMedico.set(t.medico_id, [...(porMedico.get(t.medico_id) ?? []), t]);
  const siguientes = [...porMedico.values()].map((lista) =>
    lista.find((t) => aMin(t.hora) >= minutosAhora() - 20) ?? lista[0]);

  const unico = siguientes.length === 1;
  const lineas = siguientes.map((t) =>
    `${unico ? '' : `${t.medico}: `}${t.paciente} a las ${hhmm(t.hora)} (DNI ${t.paciente_dni}, ${t.obra_social || 'Particular'})`);
  const texto = unico ? `Sigue ${lineas[0]}.` : `Siguen:\n${lineas.join('\n')}`;
  const acciones = siguientes.slice(0, 4).map((t) => botonRuta(`Ver ficha de ${t.paciente}`, `/pacientes/${t.paciente_id}`));
  if (rol(usuario) === 'MEDICO') acciones.push(botonRuta('Ir a mi agenda', '/mi-agenda'));
  return responder(texto, acciones, 'sigue');
}

// ---- pacientes ----

const PALABRAS_VACIAS = new Set([
  'buscar', 'busca', 'buscame', 'encontra', 'encontrame', 'paciente', 'pacientes', 'ficha', 'de', 'del', 'la', 'el', 'los', 'las',
  'dni', 'documento', 'un', 'una', 'por', 'apellido', 'nombre', 'proximo', 'siguiente', 'ultimo', 'turno', 'turnos', 'cuando', 'tiene',
  'tiene', 'tengo', 'para', 'quiero', 'ver', 'mostra', 'mostrame', 'dame', 'necesito', 'con', 'que', 'es', 'cual', 'a', 'y', 'numero',
  'al', 'se', 'llama', 'hay', 'viene', 'datos', 'info', 'informacion', 'sobre', 'me', 'podes', 'puedes', 'favor', 'por',
]);

// Saca de la frase el DNI o el apellido/nombre que se quiere buscar
function extraerBusqueda(n) {
  const limpio = n.replace(/(\d)\.(?=\d{3})/g, '$1'); // 40.111.222 -> 40111222
  const dni = /\b(\d{6,9})\b/.exec(limpio)?.[1];
  if (dni) return { dni, tokens: [] };
  const tokens = limpio.replace(/[^a-z0-9ñ ]/g, ' ').split(' ')
    .filter((t) => t.length >= 2 && !PALABRAS_VACIAS.has(t) && !/^\d+$/.test(t));
  return { dni: null, tokens };
}

async function buscarPacientes(n) {
  const { dni, tokens } = extraerBusqueda(n);
  if (!dni && tokens.length === 0) return { vacio: true, lista: [], etiqueta: '' };
  if (dni) {
    const { data } = await pacienteDAO.listar({ buscar: dni, limit: 5, offset: 0 });
    return { lista: data.filter((p) => String(p.dni) === dni), etiqueta: `DNI ${dni}` };
  }
  const principal = [...tokens].sort((a, b) => b.length - a.length)[0];
  const { data } = await pacienteDAO.listar({ buscar: principal, limit: 100, offset: 0 });
  const lista = data.filter((p) => {
    const completo = normalizar(`${p.apellido} ${p.nombre}`);
    return tokens.every((t) => completo.includes(t));
  }).slice(0, 5);
  return { lista, etiqueta: tokens.join(' ') };
}

const lineaPaciente = (p) => `• ${p.apellido}, ${p.nombre} — DNI ${p.dni}`;

async function buscarPaciente(n) {
  const { vacio, lista, etiqueta } = await buscarPacientes(n);
  if (vacio) return responder('¿Qué paciente buscás? Escribí el apellido o el DNI. Por ejemplo: "buscar paciente Pérez" o "paciente 40111222".', [], 'buscar');
  if (lista.length === 0) return responder(`No encontré pacientes activos con "${etiqueta}". Revisá cómo está escrito o probá con el DNI.`, [], 'buscar');

  if (lista.length === 1) {
    const p = lista[0];
    const texto = `${p.apellido}, ${p.nombre}\nDNI ${p.dni} · ${p.edad} años · ${p.obra_social || 'Particular'}` +
      `${p.telefono ? ` · Tel. ${p.telefono}` : ''}`;
    return responder(texto, [botonRuta('Ver ficha', `/pacientes/${p.id}`), botonMensaje('Próximo turno', `próximo turno de DNI ${p.dni}`)], 'buscar');
  }
  return responder(
    `Encontré ${lista.length} pacientes:\n${lista.map(lineaPaciente).join('\n')}`,
    lista.map((p) => botonRuta(`Ver ficha: ${p.apellido}, ${p.nombre}`, `/pacientes/${p.id}`)),
    'buscar'
  );
}

async function proximoTurnoDePaciente(n, usuario) {
  const { vacio, lista, etiqueta } = await buscarPacientes(n);
  if (vacio) return responder('¿De qué paciente? Escribí el apellido o el DNI. Por ejemplo: "próximo turno de Pérez".', [], 'proximo_paciente');
  if (lista.length === 0) return responder(`No encontré pacientes activos con "${etiqueta}".`, [], 'proximo_paciente');
  if (lista.length > 1) {
    return responder(
      `Hay ${lista.length} pacientes que coinciden. ¿De cuál?\n${lista.map(lineaPaciente).join('\n')}`,
      lista.map((p) => botonMensaje(`${p.apellido}, ${p.nombre}`, `próximo turno de DNI ${p.dni}`)),
      'proximo_paciente'
    );
  }

  const p = lista[0];
  const filtros = { paciente_id: p.id, desde: hoyISO() };
  if (rol(usuario) === 'MEDICO') filtros.medico_id = usuario.medico_id; // el médico solo ve turnos propios
  const ahora = minutosAhora();
  const proximo = (await turnoDAO.listar(filtros)).find((t) =>
    PENDIENTES.includes(t.estado) && (t.fecha > hoyISO() || aMin(t.hora) >= ahora));

  const ficha = botonRuta('Ver ficha', `/pacientes/${p.id}`);
  if (!proximo) {
    return responder(`${p.apellido}, ${p.nombre} no tiene turnos próximos${rol(usuario) === 'MEDICO' ? ' con vos' : ''}.`, [ficha], 'proximo_paciente');
  }
  return responder(
    `El próximo turno de ${p.apellido}, ${p.nombre} es el ${fechaConDia(proximo.fecha)} a las ${hhmm(proximo.hora)} con Dr/a. ${proximo.medico} (${proximo.estado.toLowerCase()}).`,
    [ficha],
    'proximo_paciente'
  );
}

// ---------------------------------------------------------------- ayuda de uso

function ayuda(intencion, usuario) {
  const esMedico = rol(usuario) === 'MEDICO';
  switch (intencion) {
    case 'ayuda_dar':
      return responder(
        esMedico
          ? 'Los turnos los da recepción o administración. Vos podés ver los tuyos en "Mi agenda".'
          : 'Para dar un turno:\n1. Entrá a "Agenda" y tocá un horario libre del médico (o el botón "Dar turno").\n2. Buscá al paciente por apellido o DNI.\n3. Elegí fecha y hora y confirmá.\nTambién podés darlo desde la ficha del paciente.',
        [esMedico ? botonRuta('Ir a mi agenda', '/mi-agenda') : botonRuta('Ir a la agenda', '/turnos')], 'ayuda_dar');
    case 'ayuda_reprogramar':
      return responder(
        esMedico
          ? 'Los turnos se reprograman desde recepción o administración. Si necesitás mover uno, pedíselo a recepción.'
          : 'Para reprogramar un turno:\n1. Abrí la Agenda y tocá el turno.\n2. En el panel lateral elegí "Reprogramar".\n3. Elegí la nueva fecha y hora libres y confirmá.',
        [esMedico ? botonRuta('Ir a mi agenda', '/mi-agenda') : botonRuta('Ir a la agenda', '/turnos')], 'ayuda_reprogramar');
    case 'ayuda_cancelar':
      return responder(
        'Para cancelar un turno:\n1. Abrí la agenda y tocá el turno.\n2. En el panel lateral elegí "Cancelar turno" y confirmá.\nEl horario queda libre para dárselo a otro paciente.',
        [esMedico ? botonRuta('Ir a mi agenda', '/mi-agenda') : botonRuta('Ir a la agenda', '/turnos')], 'ayuda_cancelar');
    case 'ayuda_password':
      return responder(
        'Para cambiar tu contraseña: tocá el ícono de la llave (arriba a la derecha) y completá la contraseña actual y la nueva (mínimo 8 caracteres, con mayúscula, minúscula y número).\nSi no la recordás, en la pantalla de ingreso usá "¿Olvidaste tu contraseña?" y te llega un enlace por mail.',
        [botonRuta('Cambiar contraseña', '/perfil')], 'ayuda_password');
    case 'ayuda_reportes': {
      const lista = ['Turnos'];
      if (rol(usuario) !== 'MEDICO') lista.push('Padrón de pacientes', 'Turnos por obra social');
      if (rol(usuario) === 'ADMIN') lista.push('Productividad por médico', 'Auditoría');
      return responder(
        `Para descargar un reporte entrá a "Reportes", elegí las fechas y filtros, y tocá PDF, Excel o CSV. Tenés disponibles: ${lista.join(', ')}.\nLas fechas salen siempre en formato dd/mm/aaaa.`,
        [botonRuta('Ir a Reportes', '/reportes')], 'ayuda_reportes');
    }
    default:
      return null;
  }
}

function historiaClinica(usuario) {
  if (rol(usuario) === 'RECEPCIONISTA') {
    return responder('Recepción no tiene acceso a la historia clínica: solo médicos y administración. Puedo ayudarte con turnos y datos de contacto de pacientes.', [], 'sin_permiso');
  }
  return responder('Por seguridad no muestro datos clínicos en el chat. Buscá al paciente y abrí su ficha: ahí está la historia clínica.', [botonMensaje('Buscar un paciente', 'buscar paciente')], 'historia');
}

// ---------------------------------------------------------------- saludo y "no entendí"

async function ejemplos(usuario) {
  if (rol(usuario) === 'MEDICO') {
    return [
      botonMensaje('¿Quién sigue?', 'quién sigue'),
      botonMensaje('¿Cuántos turnos me quedan hoy?', 'cuántos turnos quedan hoy'),
      botonMensaje('Mis horarios libres de mañana', 'turnos libres mañana'),
      botonMensaje('¿Cómo cancelo un turno?', 'cómo cancelo un turno'),
    ];
  }
  const medicos = await medicoDAO.listar({ soloActivos: true });
  const ap = medicos[0]?.apellido ?? 'un médico';
  return [
    botonMensaje(`Turnos libres de ${ap} mañana`, `turnos libres de ${ap} mañana`),
    botonMensaje(`Primer turno libre de ${ap}`, `primer turno libre de ${ap}`),
    botonMensaje('¿Cuántos turnos quedan hoy?', 'cuántos turnos quedan hoy'),
    botonMensaje('¿Cómo doy un turno?', 'cómo doy un turno'),
    botonMensaje('¿Cómo descargo un reporte?', 'cómo descargo un reporte'),
  ];
}

const AYUDA_TEXTO =
  'Podés preguntarme, por ejemplo:\n• "Turnos libres de Díaz el viernes" o "…el 5/12"\n• "Primer turno libre de Díaz"\n• "¿Cuántos turnos quedan hoy?" / "¿Quién sigue?"\n• "Buscar paciente Pérez" o "paciente 40111222"\n• "Próximo turno de Pérez"\n• "¿Cómo reprogramo un turno?"';

// ---------------------------------------------------------------- entrada principal

/**
 * Recibe el mensaje del usuario y el usuario logueado (con rol y medico_id)
 * y devuelve { respuesta, acciones, intencion }.
 */
export async function responderMensaje(mensaje, usuario) {
  const n = normalizar(mensaje);
  const intencion = detectarIntencion(mensaje);

  switch (intencion) {
    case 'gracias':
      return responder('¡De nada! Si necesitás algo más, acá estoy.', [], 'gracias');
    case 'saludo':
      return responder(`¡Hola, ${usuario.nombre}! Soy el asistente del consultorio. ${AYUDA_TEXTO}`, await ejemplos(usuario), 'saludo');
    case 'ayuda_dar':
    case 'ayuda_reprogramar':
    case 'ayuda_cancelar':
    case 'ayuda_password':
    case 'ayuda_reportes':
      return ayuda(intencion, usuario);
    case 'historia':
      return historiaClinica(usuario);
    case 'quedan':
      return cuantosQuedan(n, usuario);
    case 'sigue':
      return quienSigue(n, usuario);
    case 'primer_libre':
      return primerHorarioLibre(n, usuario);
    case 'libres':
      return turnosLibres(n, usuario);
    case 'proximo_paciente':
      return proximoTurnoDePaciente(n, usuario);
    case 'buscar':
      return buscarPaciente(n);
    default: {
      // sin palabras clave: si parece un apellido o un DNI suelto, lo busco como paciente
      if (n.split(' ').length <= 3 && !/\?/.test(mensaje)) {
        const { lista } = await buscarPacientes(n);
        if (lista.length > 0) return buscarPaciente(n);
      }
      return responder(`No te entendí. ${AYUDA_TEXTO}`, await ejemplos(usuario), 'no_entendi');
    }
  }
}
