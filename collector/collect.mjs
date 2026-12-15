#!/usr/bin/env node
// Recolector: lee un GitHub Project (v2) y los PRs mergeados de los repositorios
// indicados en config.json, y escribe site/data.json con todo ya ordenado.
//
// Uso:   node collector/collect.mjs [--config config.json] [--out site/data.json]
// Token: variable de entorno PROJECT_TOKEN (token clásico con read:project y repo).
//        No se usa GITHUB_TOKEN a propósito: el token automático de las Actions no puede
//        leer Projects de una cuenta personal.
//
// No usa dependencias: sólo Node 18 o superior.

import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const API = process.env.GITHUB_GRAPHQL_URL || 'https://api.github.com/graphql';

// ---------------------------------------------------------------- utilidades

export function norm(s) {
  return String(s ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim();
}

// 'YYYY-MM-DD' de un instante, según la zona horaria indicada.
export function diaLocal(iso, zona) {
  const partes = new Intl.DateTimeFormat('en-CA', {
    timeZone: zona, year: 'numeric', month: '2-digit', day: '2-digit',
  }).formatToParts(new Date(iso));
  const g = (t) => partes.find((p) => p.type === t).value;
  return `${g('year')}-${g('month')}-${g('day')}`;
}

function sumarDias(ymd, n) {
  const d = new Date(`${ymd}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

// Lunes de la semana que contiene ese día ('YYYY-MM-DD').
export function lunesDe(ymd) {
  const dow = new Date(`${ymd}T00:00:00Z`).getUTCDay(); // 0 = domingo
  return sumarDias(ymd, -((dow + 6) % 7));
}

export function semanaDe(iso, zona) {
  return lunesDe(diaLocal(iso, zona));
}

function dormir(ms) { return new Promise((r) => setTimeout(r, ms)); }

// ---------------------------------------------------------------- GraphQL

async function graphql(token, query, variables) {
  let ultimo;
  for (let intento = 1; intento <= 3; intento++) {
    let resp;
    try {
      resp = await fetch(API, {
        method: 'POST',
        headers: {
          Authorization: `bearer ${token}`,
          'Content-Type': 'application/json',
          'User-Agent': 'dashboard-seguimiento',
        },
        body: JSON.stringify({ query, variables }),
      });
    } catch (e) {
      ultimo = new Error(`No se pudo conectar con GitHub: ${e.message}`);
      await dormir(1000 * intento);
      continue;
    }
    if (resp.status >= 500) {
      ultimo = new Error(`GitHub respondió ${resp.status}`);
      await dormir(1000 * intento);
      continue;
    }
    if (resp.status === 401) {
      throw new Error('GitHub rechazó el token (401). Revisa el secreto PROJECT_TOKEN: puede estar mal copiado o vencido.');
    }
    const cuerpo = await resp.json().catch(() => null);
    if (!cuerpo) throw new Error(`Respuesta de GitHub ilegible (HTTP ${resp.status}).`);
    if (cuerpo.errors?.length) {
      const msg = cuerpo.errors.map((e) => e.message).join(' | ');
      let pista = '';
      if (/scope|Resource not accessible|insufficient/i.test(msg)) {
        pista = ' Pista: el token necesita los permisos read:project y repo.';
      }
      throw new Error(`GitHub devolvió errores: ${msg}.${pista}`);
    }
    return cuerpo.data;
  }
  throw ultimo;
}

const CAMPO_VALOR = `
  fieldValues(first: 30) {
    nodes {
      __typename
      ... on ProjectV2ItemFieldSingleSelectValue { name field { ... on ProjectV2FieldCommon { name } } }
      ... on ProjectV2ItemFieldTextValue { text field { ... on ProjectV2FieldCommon { name } } }
      ... on ProjectV2ItemFieldNumberValue { number field { ... on ProjectV2FieldCommon { name } } }
    }
  }`;

function consultaProject(tipoDueno) {
  const raiz = tipoDueno === 'organization' || tipoDueno === 'org' ? 'organization' : 'user';
  return `
  query($login: String!, $number: Int!, $after: String) {
    ${raiz}(login: $login) {
      projectV2(number: $number) {
        title
        url
        items(first: 50, after: $after) {
          pageInfo { hasNextPage endCursor }
          nodes {
            id
            updatedAt
            content {
              __typename
              ... on Issue {
                number title url state closedAt createdAt
                repository { nameWithOwner }
                labels(first: 20) { nodes { name } }
              }
              ... on PullRequest {
                number title url state mergedAt createdAt
                repository { nameWithOwner }
                labels(first: 20) { nodes { name } }
              }
              ... on DraftIssue { title createdAt }
            }
            ${CAMPO_VALOR}
          }
        }
      }
    }
  }`;
}

const CONSULTA_PRS = `
  query($owner: String!, $name: String!, $after: String) {
    repository(owner: $owner, name: $name) {
      pullRequests(states: MERGED, first: 50, after: $after, orderBy: { field: UPDATED_AT, direction: DESC }) {
        pageInfo { hasNextPage endCursor }
        nodes { number title url mergedAt updatedAt author { login } }
      }
    }
  }`;

async function leerProject(token, cfg) {
  const raiz = consultaProject(cfg.proyecto.tipo_dueno);
  const clave = raiz.includes('organization(') ? 'organization' : 'user';
  const items = [];
  let titulo = null;
  let url = null;
  let after = null;
  for (let pagina = 0; pagina < 40; pagina++) {
    const data = await graphql(token, raiz, {
      login: cfg.proyecto.dueno, number: cfg.proyecto.numero, after,
    });
    const proyecto = data?.[clave]?.projectV2;
    if (!proyecto) {
      throw new Error(
        `No se encontró el Project número ${cfg.proyecto.numero} de "${cfg.proyecto.dueno}". ` +
        'Revisa config.json (dueño, tipo_dueno, numero) y que el token tenga el permiso read:project.',
      );
    }
    titulo = proyecto.title;
    url = proyecto.url;
    items.push(...proyecto.items.nodes);
    if (!proyecto.items.pageInfo.hasNextPage) break;
    after = proyecto.items.pageInfo.endCursor;
  }
  return { titulo, url, items };
}

async function leerPRs(token, repoCompleto, desdeISO) {
  const [owner, name] = repoCompleto.split('/');
  const salida = [];
  let after = null;
  for (let pagina = 0; pagina < 40; pagina++) {
    const data = await graphql(token, CONSULTA_PRS, { owner, name, after });
    const repo = data?.repository;
    if (!repo) {
      throw new Error(`No se encontró el repositorio ${repoCompleto}. Revisa config.json y los permisos del token (repo).`);
    }
    const nodos = repo.pullRequests.nodes;
    salida.push(...nodos.map((n) => ({ ...n, repo: repoCompleto })));
    if (!repo.pullRequests.pageInfo.hasNextPage) break;
    // Ordenados por actualización: si ya bajamos de la fecha de inicio, no hay más que buscar.
    if (nodos.length && nodos[nodos.length - 1].updatedAt < desdeISO) break;
    after = repo.pullRequests.pageInfo.endCursor;
  }
  return salida;
}

// ---------------------------------------------------------------- normalización

function valoresDelItem(item) {
  const v = {};
  for (const n of item.fieldValues?.nodes ?? []) {
    const nombre = n?.field?.name;
    if (!nombre) continue;
    if (n.__typename === 'ProjectV2ItemFieldSingleSelectValue') v[nombre] = n.name;
    else if (n.__typename === 'ProjectV2ItemFieldTextValue') v[nombre] = n.text;
    else if (n.__typename === 'ProjectV2ItemFieldNumberValue') v[nombre] = n.number;
  }
  return v;
}

function crearLimpiador(palabras, avisos) {
  const lista = (palabras ?? []).map(norm).filter(Boolean);
  return function limpiar(texto, donde) {
    if (texto == null || texto === '') return texto ?? null;
    const t = norm(texto);
    const hit = lista.find((p) => t.includes(p));
    if (hit) {
      avisos.push(`Se ocultó un texto en ${donde} porque contiene una palabra de la lista de privacidad.`);
      return '[oculto]';
    }
    return texto;
  };
}

export function construirDatos({ cfg, project, prsCrudos, ahoraISO }) {
  const zona = cfg.zona_horaria;
  const avisos = [];
  const limpiar = crearLimpiador(cfg.privacidad?.palabras_prohibidas, avisos);
  const idPorGithub = new Map(cfg.estados.map((e) => [norm(e.github), e]));
  const estadoSin = { id: 'sinestado', nombre: 'Sin estado', grupo: 'backlog' };
  const hecho = cfg.estados.find((e) => e.grupo === 'hecho');

  const hoy = diaLocal(ahoraISO, zona);
  const semanaActual = lunesDe(hoy);

  // --- semanas del gráfico
  const nSemanas = cfg.semanas_en_grafico ?? 12;
  const semanas = [];
  for (let i = nSemanas - 1; i >= 0; i--) {
    semanas.push({ inicio: sumarDias(semanaActual, -7 * i), prs: 0, cerrados: 0, actual: i === 0 });
  }
  const porInicio = new Map(semanas.map((s) => [s.inicio, s]));

  // --- PRs mergeados
  const vistos = new Set();
  const prs = [];
  for (const p of prsCrudos) {
    if (!p.mergedAt || vistos.has(p.url)) continue;
    vistos.add(p.url);
    if (diaLocal(p.mergedAt, zona) < cfg.desde) continue;
    prs.push({
      repo: p.repo,
      numero: p.number,
      titulo: limpiar(p.title, `el PR ${p.repo}#${p.number}`),
      fecha: p.mergedAt,
      url: p.url,
      autor: p.author?.login ?? null,
    });
    const s = porInicio.get(semanaDe(p.mergedAt, zona));
    if (s) s.prs++;
  }
  prs.sort((a, b) => (a.fecha < b.fecha ? 1 : -1));

  // --- tickets (issues y borradores del Project)
  const tickets = [];
  let sinEstado = 0;
  let borrador = 0;
  for (const item of project.items) {
    const c = item.content;
    if (!c || (c.__typename !== 'Issue' && c.__typename !== 'DraftIssue')) continue;
    const v = valoresDelItem(item);
    const esIssue = c.__typename === 'Issue';

    if (esIssue && c.state === 'CLOSED') {
      const s = c.closedAt ? porInicio.get(semanaDe(c.closedAt, zona)) : null;
      if (s) s.cerrados++;
      continue;
    }
    const estadoGh = v[cfg.campos.estado];
    const estado = estadoGh ? idPorGithub.get(norm(estadoGh)) : null;
    if (estado && estado.grupo === 'hecho') continue; // marcado como hecho a mano

    let usado = estado;
    if (!usado) {
      usado = estadoSin;
      sinEstado++;
    }
    const etiquetas = (c.labels?.nodes ?? []).map((l) => l.name);
    const nombreRepo = esIssue ? c.repository.nameWithOwner : null;
    const id = esIssue ? `${nombreRepo.split('/')[1]}#${c.number}` : `borrador-${++borrador}`;
    const donde = `el ticket ${id}`;

    tickets.push({
      id,
      repo: nombreRepo,
      numero: esIssue ? c.number : null,
      titulo: limpiar(c.title, donde),
      estado: usado.id,
      area: v[cfg.campos.area] ?? null,
      avance: typeof v[cfg.campos.avance] === 'number' ? v[cfg.campos.avance] : null,
      espera: limpiar(v[cfg.campos.espera] ?? null, donde),
      resumen: limpiar(v[cfg.campos.resumen] ?? null, donde),
      url: esIssue ? c.url : null,
      baja: etiquetas.map(norm).includes(norm(cfg.etiqueta_baja_prioridad)),
      actualizado: item.updatedAt,
    });
  }
  if (sinEstado) {
    avisos.push(`${sinEstado} tarjeta(s) del Project no tienen estado; se muestran como "Sin estado" en el backlog.`);
  }

  const orden = new Map([...cfg.estados, estadoSin].map((e, i) => [e.id, i]));
  tickets.sort((a, b) =>
    (orden.get(a.estado) - orden.get(b.estado)) || (a.actualizado < b.actualizado ? 1 : -1));

  // --- totales
  const grupoDe = new Map([...cfg.estados, estadoSin].map((e) => [e.id, e.grupo]));
  const cuenta = { progreso: 0, espera: 0, backlog: 0 };
  for (const t of tickets) cuenta[grupoDe.get(t.estado)]++;

  const actual = semanas[semanas.length - 1];
  const anterior = semanas[semanas.length - 2] ?? { prs: 0, cerrados: 0 };

  return {
    version: 1,
    generado: ahoraISO,
    zona_horaria: zona,
    proyecto: {
      titulo: cfg.proyecto.titulo_visible || project.titulo,
      url: project.url,
    },
    estados: [...cfg.estados, estadoSin],
    semana_actual: {
      inicio: actual.inicio,
      prs: actual.prs,
      cerrados: actual.cerrados,
      anterior: { prs: anterior.prs, cerrados: anterior.cerrados },
    },
    totales: { ...cuenta, abiertos: tickets.length },
    semanas,
    tickets,
    prs: prs.slice(0, cfg.maximo_prs_en_lista ?? 40),
    prs_total: prs.length,
    avisos,
  };
}

// ---------------------------------------------------------------- programa principal

function leerArgumentos(argv) {
  const a = {};
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === '--config') a.config = argv[++i];
    else if (argv[i] === '--out') a.out = argv[++i];
  }
  return a;
}

async function main() {
  const args = leerArgumentos(process.argv.slice(2));
  const rutaConfig = args.config || 'config.json';
  const rutaSalida = args.out || 'site/data.json';
  // Sólo PROJECT_TOKEN: el token automático de las Actions no puede leer Projects de una cuenta personal.
  const token = process.env.PROJECT_TOKEN;
  if (!token) {
    throw new Error('Falta el token. Define la variable PROJECT_TOKEN (en GitHub: Settings, Secrets and variables, Actions).');
  }

  const cfg = JSON.parse(await readFile(rutaConfig, 'utf8'));
  if (/TU_USUARIO/.test(JSON.stringify(cfg))) {
    throw new Error('config.json todavía tiene el texto TU_USUARIO_DE_GITHUB. Reemplázalo por tu usuario.');
  }
  const ahoraISO = process.env.COLECTOR_AHORA || new Date().toISOString();

  console.log(`Leyendo el Project ${cfg.proyecto.dueno}/${cfg.proyecto.numero}...`);
  const project = await leerProject(token, cfg);
  console.log(`  ${project.items.length} tarjetas.`);

  const desdeISO = `${cfg.desde}T00:00:00Z`;
  const prsCrudos = [];
  for (const repo of cfg.repositorios) {
    console.log(`Leyendo PRs mergeados de ${repo}...`);
    const lista = await leerPRs(token, repo, desdeISO);
    console.log(`  ${lista.length} PRs leídos.`);
    prsCrudos.push(...lista);
  }

  const datos = construirDatos({ cfg, project, prsCrudos, ahoraISO });
  await mkdir(dirname(rutaSalida), { recursive: true });
  await writeFile(rutaSalida, JSON.stringify(datos, null, 2) + '\n', 'utf8');
  console.log(`Listo: ${rutaSalida} (${datos.tickets.length} tickets abiertos, ${datos.prs_total} PRs).`);
  for (const a of datos.avisos) console.warn(`AVISO: ${a}`);
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  main().catch((e) => {
    console.error(`ERROR: ${e.message}`);
    process.exit(1);
  });
}
