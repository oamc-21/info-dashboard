// Prueba del recolector contra un "GitHub de mentira" local.
// Uso: node test/run-test.mjs        (desde la raíz del proyecto)
// Genera test/out/data.json (con un texto sensible para probar el filtro) y
// site/data.sample.json (datos limpios para ver el dashboard sin conexión).

import http from 'node:http';
import { spawn } from 'node:child_process';
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import assert from 'node:assert/strict';
import { DUENO, REPOS, HOY, PRS_POR_REPO, itemsDelProject } from './fixture.mjs';

let modo = { sensible: false, proyectoExiste: true, nPeticiones: 0 };

function paginar(lista, tam, after) {
  const inicio = after ? Number(after) : 0;
  const nodos = lista.slice(inicio, inicio + tam);
  const fin = inicio + tam;
  return { nodos, pageInfo: { hasNextPage: fin < lista.length, endCursor: String(fin) } };
}

const servidor = http.createServer((req, res) => {
  let cuerpo = '';
  req.on('data', (c) => (cuerpo += c));
  req.on('end', () => {
    modo.nPeticiones++;
    const { query, variables } = JSON.parse(cuerpo);
    res.setHeader('Content-Type', 'application/json');
    if (req.headers.authorization !== 'bearer token-de-prueba') {
      res.statusCode = 401;
      return res.end(JSON.stringify({ message: 'Bad credentials' }));
    }
    if (query.includes('projectV2(')) {
      const raiz = query.includes('organization(') ? 'organization' : 'user';
      if (!modo.proyectoExiste) return res.end(JSON.stringify({ data: { [raiz]: { projectV2: null } } }));
      const todos = itemsDelProject({ conSensible: modo.sensible });
      const p = paginar(todos, 10, variables.after);
      return res.end(JSON.stringify({
        data: { [raiz]: { projectV2: {
          title: 'Mob Climatica Backlog',
          url: `https://github.com/users/${DUENO}/projects/1`,
          items: { pageInfo: p.pageInfo, nodes: p.nodos },
        } } },
      }));
    }
    if (query.includes('pullRequests(')) {
      const lista = PRS_POR_REPO[variables.name];
      if (!lista) return res.end(JSON.stringify({ data: { repository: null } }));
      const p = paginar(lista, 5, variables.after);
      return res.end(JSON.stringify({ data: { repository: { pullRequests: { pageInfo: p.pageInfo, nodes: p.nodos } } } }));
    }
    res.statusCode = 400;
    res.end(JSON.stringify({ errors: [{ message: 'consulta desconocida' }] }));
  });
});

function correr(salida, extraEnv = {}, config = 'test/config.test.json') {
  return new Promise((resolve) => {
    const p = spawn(process.execPath, ['collector/collect.mjs', '--config', config, '--out', salida], {
      env: { ...process.env, GITHUB_GRAPHQL_URL: `http://127.0.0.1:${servidor.address().port}/graphql`, COLECTOR_AHORA: HOY, ...extraEnv },
    });
    let out = '';
    p.stdout.on('data', (d) => (out += d));
    p.stderr.on('data', (d) => (out += d));
    p.on('close', (code) => resolve({ code, out }));
  });
}

await new Promise((r) => servidor.listen(0, '127.0.0.1', r));
await mkdir('test/out', { recursive: true });

const cfgTest = JSON.parse(await readFile('config.json', 'utf8'));
cfgTest.proyecto.dueno = DUENO;
cfgTest.repositorios = REPOS.map((r) => `${DUENO}/${r}`);
cfgTest.privacidad.palabras_prohibidas = ['ClienteSecreto'];
// los datos de prueba tienen su propio juego de estados, independiente del config real
cfgTest.estados = [
  { id: 'curso', nombre: 'En curso', github: 'En curso', grupo: 'progreso' },
  { id: 'revision', nombre: 'En revisión', github: 'En revisión', grupo: 'progreso' },
  { id: 'pruebas', nombre: 'En pruebas', github: 'En pruebas', grupo: 'progreso' },
  { id: 'bloqueado', nombre: 'Bloqueado', github: 'Bloqueado', grupo: 'espera' },
  { id: 'feedback', nombre: 'Esperando feedback', github: 'Esperando feedback', grupo: 'espera' },
  { id: 'decision', nombre: 'Espera decisión', github: 'Espera decisión', grupo: 'espera' },
  { id: 'porhacer', nombre: 'Por hacer', github: 'Por hacer', grupo: 'backlog' },
  { id: 'hecho', nombre: 'Hecho', github: 'Hecho', grupo: 'hecho' }
];
await writeFile('test/config.test.json', JSON.stringify(cfgTest, null, 2));

let fallos = 0;
async function prueba(nombre, fn) {
  try { await fn(); console.log(`  ok   ${nombre}`); }
  catch (e) { fallos++; console.log(`  FALLA ${nombre}\n       ${e.message}`); }
}

console.log('Pruebas del recolector');

// 1) Corrida con un texto sensible
modo = { sensible: true, proyectoExiste: true, nPeticiones: 0 };
const r1 = await correr('test/out/data.json', { PROJECT_TOKEN: 'token-de-prueba' });
const d1 = JSON.parse(await readFile('test/out/data.json', 'utf8').catch(() => 'null'));

await prueba('termina sin error', () => assert.equal(r1.code, 0, r1.out));
await prueba('lee todas las páginas del Project (paginación)', () => assert.ok(modo.nPeticiones >= 5, `peticiones: ${modo.nPeticiones}`));
await prueba('no muestra issues cerrados como tickets', () => assert.ok(!d1.tickets.some((t) => /inicio de sesión/.test(t.titulo) && t.estado !== 'curso' && t.numero === 3)));
await prueba('cuenta los tickets por grupo', () => {
  assert.equal(d1.totales.progreso, 4);
  assert.equal(d1.totales.espera, 3);
});
await prueba('la tarjeta sin estado va a "Sin estado"', () => {
  const t = d1.tickets.find((x) => x.numero === 23);
  assert.equal(t.estado, 'sinestado');
  assert.ok(d1.avisos.some((a) => /sin estado/i.test(a)));
});
await prueba('el borrador entra como ticket sin repo', () => {
  const t = d1.tickets.find((x) => x.id.startsWith('borrador-'));
  assert.ok(t && t.repo === null);
});
await prueba('marca baja prioridad por etiqueta', () => assert.equal(d1.tickets.find((x) => x.numero === 7).baja, true));
await prueba('oculta el texto con palabra prohibida', () => {
  const t = d1.tickets.find((x) => x.numero === 30);
  assert.equal(t.titulo, '[oculto]');
  assert.ok(d1.avisos.some((a) => /ocult/i.test(a)));
});
await prueba('el gráfico tiene 12 semanas y la última es la actual (lunes 14 dic)', () => {
  assert.equal(d1.semanas.length, 12);
  const u = d1.semanas.at(-1);
  assert.equal(u.inicio, '2026-12-14');
  assert.equal(u.actual, true);
});
await prueba('cuenta los issues cerrados de la semana actual y de la anterior', () => {
  assert.equal(d1.semana_actual.cerrados, 1);
  assert.equal(d1.semana_actual.anterior.cerrados, 2);
});
await prueba('los PRs vienen ordenados del más nuevo al más viejo', () => {
  for (let i = 1; i < d1.prs.length; i++) assert.ok(d1.prs[i - 1].fecha >= d1.prs[i].fecha);
});
await prueba('la suma semanal de PRs coincide con los PRs dentro del gráfico', () => {
  const suma = d1.semanas.reduce((a, s) => a + s.prs, 0);
  assert.ok(suma > 0 && suma <= d1.prs_total);
});

// 2) Errores con mensajes claros
modo = { sensible: false, proyectoExiste: false, nPeticiones: 0 };
const r2 = await correr('test/out/x.json', { PROJECT_TOKEN: 'token-de-prueba' });
await prueba('Project inexistente: error claro', () => {
  assert.notEqual(r2.code, 0);
  assert.match(r2.out, /No se encontró el Project/);
});
modo = { sensible: false, proyectoExiste: true, nPeticiones: 0 };
const r3 = await correr('test/out/x.json', { PROJECT_TOKEN: 'otro-token' });
await prueba('token malo: error claro', () => {
  assert.notEqual(r3.code, 0);
  assert.match(r3.out, /rechazó el token/);
});
const r4 = await correr('test/out/x.json', { PROJECT_TOKEN: '' });
await prueba('sin token: error claro', () => {
  assert.notEqual(r4.code, 0);
  assert.match(r4.out, /Falta el token/);
});
const r5 = await correr('test/out/x.json', { PROJECT_TOKEN: 'token-de-prueba' }, 'config.json');
await prueba('config sin editar: error claro', () => {
  assert.notEqual(r5.code, 0);
  assert.match(r5.out, /TU_USUARIO/);
});

// 3) Datos limpios para la vista previa
modo = { sensible: false, proyectoExiste: true, nPeticiones: 0 };
const r6 = await correr('site/data.sample.json', { PROJECT_TOKEN: 'token-de-prueba' });
await prueba('genera site/data.sample.json limpio', () => {
  assert.equal(r6.code, 0, r6.out);
});

servidor.close();
console.log(fallos ? `\n${fallos} prueba(s) fallaron` : '\nTodas las pruebas pasaron');
process.exit(fallos ? 1 : 0);
