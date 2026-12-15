// Datos de ejemplo con la misma forma que devuelve la API de GitHub.
// Sirven para probar el recolector sin conexión y para generar la vista previa del dashboard.
// Todo es inventado.

export const DUENO = 'demo';
export const REPOS = ['mob-climatica-app', 'mob-climatica-api', 'mob-climatica-bd'];
export const HOY = '2026-12-15T16:00:00Z'; // martes 15 de diciembre de 2026

const TITULOS_PR = {
  'mob-climatica-app': [
    'Pantalla de inicio de sesión', 'Mapa de la finca con marcador', 'Botón de GPS que funciona sin mapa',
    'Formulario de consulta en dos pasos', 'Modo sin señal: guardar consultas', 'Lista de consultas con filtros',
    'Informe de riesgo en pantalla', 'Descarga del informe en PDF', 'Avisos climáticos en la campana',
    'Tema claro y oscuro', 'Ajustes de idioma', 'Mejoras de accesibilidad en formularios',
  ],
  'mob-climatica-api': [
    'Endpoint de consultas por lote', 'Validación de coordenadas', 'Caché de clima por zona',
    'Paginación en la lista de consultas', 'Autenticación con código por correo', 'Límite de peticiones por usuario',
    'Corrige la zona horaria en los informes', 'Registro de errores más claro',
  ],
  'mob-climatica-bd': [
    'Índice para búsquedas por finca', 'Migración de la tabla de alertas', 'Respaldo diario automático',
    'Campos de unidades por institución', 'Limpieza de consultas duplicadas',
  ],
};

// PRs mergeados por semana (de la más antigua a la actual, lunes 2026-09-21 en adelante).
const PRS_POR_SEMANA = [3, 5, 4, 8, 11, 6, 9, 7, 4, 5, 8, 6, 4];

function sumarDias(ymd, n) {
  const d = new Date(`${ymd}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString();
}

function generarPRs() {
  const lunesActual = '2026-12-14';
  const porRepo = Object.fromEntries(REPOS.map((r) => [r, []]));
  let numero = { 'mob-climatica-app': 1, 'mob-climatica-api': 1, 'mob-climatica-bd': 1 };
  const usados = Object.fromEntries(REPOS.map((r) => [r, 0]));
  PRS_POR_SEMANA.forEach((cantidad, idx) => {
    const semanasAtras = PRS_POR_SEMANA.length - 1 - idx;
    for (let k = 0; k < cantidad; k++) {
      const repo = REPOS[(k + idx) % 3 === 2 && k % 2 ? 2 : (k + idx) % 2];
      const pool = TITULOS_PR[repo];
      const titulo = pool[usados[repo] % pool.length];
      usados[repo]++;
      // día de la semana: lunes a viernes; la semana actual sólo hasta hoy (lunes y martes).
      const maxDia = semanasAtras === 0 ? 1 : 4;
      const dia = k % (maxDia + 1);
      const merged = sumarDias(lunesActual, -7 * semanasAtras + dia).replace('T12:00:00.000Z', `T${14 + (k % 6)}:20:00Z`);
      porRepo[repo].push({
        number: numero[repo]++,
        title: titulo,
        url: `https://github.com/${DUENO}/${repo}/pull/${numero[repo] - 1}`,
        mergedAt: merged,
        updatedAt: merged,
        author: { login: ['ana-dev', 'luis-dev', 'marta-qa'][k % 3] },
      });
    }
  });
  for (const r of REPOS) porRepo[r].sort((a, b) => (a.updatedAt < b.updatedAt ? 1 : -1));
  return porRepo;
}

export const PRS_POR_REPO = generarPRs();

function item({ id, repo, numero, titulo, estado, area, avance, espera, resumen, etiquetas = [], cerrado = null, creado = '2026-10-05T15:00:00Z', actualizado = '2026-12-14T15:00:00Z' }) {
  const valores = [];
  if (estado) valores.push({ __typename: 'ProjectV2ItemFieldSingleSelectValue', name: estado, field: { name: 'Status' } });
  if (area) valores.push({ __typename: 'ProjectV2ItemFieldSingleSelectValue', name: area, field: { name: 'Área' } });
  if (typeof avance === 'number') valores.push({ __typename: 'ProjectV2ItemFieldNumberValue', number: avance, field: { name: 'Avance' } });
  if (espera) valores.push({ __typename: 'ProjectV2ItemFieldTextValue', text: espera, field: { name: 'Espera' } });
  if (resumen) valores.push({ __typename: 'ProjectV2ItemFieldTextValue', text: resumen, field: { name: 'Resumen para jefatura' } });
  const content = repo
    ? {
        __typename: 'Issue', number: numero, title: titulo,
        url: `https://github.com/${DUENO}/${repo}/issues/${numero}`,
        state: cerrado ? 'CLOSED' : 'OPEN', closedAt: cerrado, createdAt: creado,
        repository: { nameWithOwner: `${DUENO}/${repo}` },
        labels: { nodes: etiquetas.map((name) => ({ name })) },
      }
    : { __typename: 'DraftIssue', title: titulo, createdAt: creado };
  return { id, updatedAt: actualizado, content, fieldValues: { nodes: valores } };
}

export function itemsDelProject({ conSensible = false } = {}) {
  const A = 'mob-climatica-app';
  const P = 'mob-climatica-api';
  const B = 'mob-climatica-bd';
  const items = [
    item({ id: 'i1', repo: A, numero: 12, titulo: 'Terminar el modo sin señal', estado: 'En curso', area: 'App', avance: 70, resumen: 'Las consultas se guardan en el teléfono y se envían al volver la señal.', actualizado: '2026-12-15T14:10:00Z' }),
    item({ id: 'i2', repo: P, numero: 8, titulo: 'Consultas por lote de hasta 3.000 filas', estado: 'En curso', area: 'API', avance: 40, resumen: 'La carga masiva ya procesa planillas medianas; falta probar las grandes.', actualizado: '2026-12-14T21:00:00Z' }),
    item({ id: 'i3', repo: A, numero: 15, titulo: 'Rediseño del informe en hojas', estado: 'En revisión', area: 'App', avance: 90, resumen: 'El nuevo informe está escrito y espera la revisión del equipo.', actualizado: '2026-12-14T17:30:00Z' }),
    item({ id: 'i4', repo: B, numero: 5, titulo: 'Respaldo diario con restauración probada', estado: 'En pruebas', area: 'BD', avance: 85, resumen: 'El respaldo corre cada noche; se prueba la restauración en un entorno aparte.', actualizado: '2026-12-12T19:00:00Z' }),
    item({ id: 'i5', repo: P, numero: 11, titulo: 'Conectar con el servicio de clima del socio', estado: 'Bloqueado', area: 'API', espera: 'Espera que el socio habilite el volumen de consultas', resumen: 'La integración está lista pero el socio limita las peticiones.', actualizado: '2026-12-09T15:00:00Z' }),
    item({ id: 'i6', repo: A, numero: 17, titulo: 'Textos de la bienvenida', estado: 'Esperando feedback', area: 'App', resumen: 'Borrador entregado a quienes lo usan; falta su opinión.', actualizado: '2026-12-10T16:00:00Z' }),
    item({ id: 'i7', repo: A, numero: 19, titulo: 'Notificaciones por correo', estado: 'Espera decisión', area: 'App', espera: 'Falta decidir si se envían a todos o sólo a supervisores', actualizado: '2026-12-08T16:00:00Z' }),
    item({ id: 'i8', repo: P, numero: 14, titulo: 'Límite de peticiones por usuario', estado: 'Por hacer', area: 'API', actualizado: '2026-12-02T16:00:00Z' }),
    item({ id: 'i9', repo: A, numero: 21, titulo: 'Idioma inglés en toda la app', estado: 'Por hacer', area: 'App', actualizado: '2026-11-30T16:00:00Z' }),
    item({ id: 'i10', repo: B, numero: 7, titulo: 'Archivar consultas de más de dos años', estado: 'Por hacer', area: 'BD', etiquetas: ['baja-prioridad'], actualizado: '2026-11-25T16:00:00Z' }),
    item({ id: 'i11', repo: A, numero: 22, titulo: 'Modo lectura con letra grande', estado: 'Por hacer', area: 'App', actualizado: '2026-11-22T16:00:00Z' }),
    item({ id: 'i12', repo: P, numero: 16, titulo: 'Ingreso con huella del equipo', estado: 'Por hacer', area: 'API', actualizado: '2026-11-20T16:00:00Z' }),
    item({ id: 'i13', repo: null, titulo: 'Idea: resumen semanal por correo', estado: 'Por hacer', area: 'App', actualizado: '2026-11-18T16:00:00Z' }),
    item({ id: 'i14', repo: A, numero: 23, titulo: 'Revisar colores del mapa', area: 'App', actualizado: '2026-12-13T16:00:00Z' }),
    // cerrados (cuentan en "cerrados" de su semana y no se muestran como tickets)
    item({ id: 'c1', repo: A, numero: 3, titulo: 'Pantalla de inicio de sesión', estado: 'Hecho', cerrado: '2026-12-14T15:00:00Z' }),
    item({ id: 'c2', repo: P, numero: 2, titulo: 'Validación de coordenadas', estado: 'Hecho', cerrado: '2026-12-11T15:00:00Z' }),
    item({ id: 'c3', repo: A, numero: 4, titulo: 'Mapa con marcador', estado: 'Hecho', cerrado: '2026-12-10T15:00:00Z' }),
    item({ id: 'c4', repo: B, numero: 2, titulo: 'Índice por finca', estado: 'Hecho', cerrado: '2026-12-03T15:00:00Z' }),
    item({ id: 'c5', repo: A, numero: 6, titulo: 'Lista de consultas', estado: 'Hecho', cerrado: '2026-12-02T15:00:00Z' }),
    item({ id: 'c6', repo: P, numero: 4, titulo: 'Paginación', estado: 'Hecho', cerrado: '2026-11-26T15:00:00Z' }),
    item({ id: 'c7', repo: A, numero: 8, titulo: 'Informe en pantalla', estado: 'Hecho', cerrado: '2026-11-19T15:00:00Z' }),
    item({ id: 'c8', repo: A, numero: 9, titulo: 'Avisos climáticos', estado: 'Hecho', cerrado: '2026-11-12T15:00:00Z' }),
  ];
  if (conSensible) {
    items.push(item({ id: 's1', repo: A, numero: 30, titulo: 'Reunión con ClienteSecreto sobre cartera', estado: 'Por hacer', area: 'App', actualizado: '2026-12-01T16:00:00Z' }));
  }
  return items;
}
