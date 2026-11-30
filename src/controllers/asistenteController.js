import { responderMensaje } from '../services/asistenteService.js';

// POST /api/asistente  { mensaje }
// Responde { ok, data: { respuesta, acciones, intencion } }. El rol del usuario (req.usuario)
// decide qué datos puede ver el asistente.
export async function preguntar(req, res, next) {
  try {
    res.json({ ok: true, data: await responderMensaje(req.body.mensaje, req.usuario) });
  } catch (err) {
    next(err);
  }
}
