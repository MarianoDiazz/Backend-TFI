import medicoDAO from '../dao/MedicoDAO.js';
import horarioDAO from '../dao/HorarioDAO.js';
import { especialidadDAO, obraSocialDAO } from '../dao/CatalogoDAO.js';

// GET /api/publico/consultorio -> lo que muestra la página de inicio sin iniciar sesión.
// Solo datos que el consultorio publicaría en su cartel: nada de emails, teléfonos ni matrículas.
export async function consultorio(req, res, next) {
  try {
    const [medicos, especialidades, obras] = await Promise.all([
      medicoDAO.listar({ soloActivos: true }),
      especialidadDAO.listar(),
      obraSocialDAO.listar(),
    ]);
    const horarios = await Promise.all(medicos.map((m) => horarioDAO.listarPorMedico(m.id)));

    res.json({
      ok: true,
      data: {
        medicos: medicos.map((m, i) => ({
          nombre: m.nombre,
          apellido: m.apellido,
          especialidad: m.especialidad,
          horarios: horarios[i].map((h) => ({ dia_semana: h.dia_semana, hora_inicio: h.hora_inicio, hora_fin: h.hora_fin })),
        })),
        especialidades: especialidades
          .filter((e) => e.cantidad_medicos > 0)
          .map((e) => ({ nombre: e.nombre, descripcion: e.descripcion })),
        obras_sociales: obras.filter((o) => o.activo).map((o) => o.nombre),
      },
    });
  } catch (err) {
    next(err);
  }
}
