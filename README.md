# Dashboard de seguimiento

Un tablero que se actualiza solo desde un GitHub Project y los pull requests de uno o varios repositorios. Muestra:

- **Resumen de la semana**: PRs integrados e issues cerrados, comparados con la semana pasada.
- **Ritmo**: gráfico de PRs integrados por semana (últimas 12).
- **En progreso**: tickets en curso, en revisión o en pruebas.
- **Bloqueado o esperando**: tickets que esperan algo, con el motivo.
- **Lo trabajado**: lista de PRs integrados, con fecha.
- **Backlog**: tickets por hacer.

## Cómo funciona

```
GitHub Project + PRs  →  collector/collect.mjs  →  site/data.json  →  site/index.html
                         (corre en GitHub Actions, cada hora)          (publicado en GitHub Pages)
```

| Pieza | Archivo | Qué hace |
|---|---|---|
| Configuración | `config.json` | De qué cuenta y Project leer, nombres de campos y estados. Es lo único que cambia entre cuentas. |
| Recolector | `collector/collect.mjs` | Consulta la API de GitHub y deja `site/data.json` ordenado. No usa dependencias. |
| Robot | `.github/workflows/actualizar.yml` | Corre el recolector cada hora y publica la página. |
| Dashboard | `site/index.html` | Página estática que lee `data.json`. Sin `data.json` muestra `data.sample.json` (datos de muestra). |

El dashboard **nunca lee el cuerpo de los issues**: sólo títulos, estado, campos del Project y fechas.

## Puesta en marcha (cuenta personal, prototipo)

1. **Crea el repositorio** `dashboard-seguimiento` en tu GitHub. Para el prototipo debe ser **público** (GitHub Pages gratis lo exige) y con **datos inventados**. En *Settings* márcalo como **Template repository**.
2. **Sube estos archivos** a la rama `main` (incluida la carpeta oculta `.github`).
3. **Edita `config.json`**:
   - `proyecto.dueno`: tu usuario de GitHub.
   - `proyecto.numero`: el número de tu Project (está al final de su dirección: `github.com/users/TU_USUARIO/projects/NUMERO`).
   - `repositorios`: la lista `"tu_usuario/mob-climatica-app"`, etc.
4. **Crea un token** en GitHub: *Settings → Developer settings → Personal access tokens → Tokens (classic)*. Permisos: `read:project` y `repo`. Cópialo una sola vez.
5. **Guárdalo como secreto**: en el repo del dashboard, *Settings → Secrets and variables → Actions → New repository secret*, con el nombre exacto `PROJECT_TOKEN`. No lo pegues en chats ni en archivos.
6. **Activa Pages**: *Settings → Pages → Source: GitHub Actions*.
7. **Lanza el robot**: pestaña *Actions → Actualizar dashboard → Run workflow*. Cuando termine en verde, la dirección del sitio aparece en el paso *Publicar en GitHub Pages*.

Si el robot falla, abre la corrida fallida y copia el mensaje que empieza con `ERROR:`: dice qué revisar (token, número del Project, nombre del repositorio).

## Qué debe tener el Project

- Un campo **Status** con las opciones: `Por hacer`, `En curso`, `En revisión`, `En pruebas`, `Bloqueado`, `Esperando feedback`, `Espera decisión` y `Hecho`.
- Campos opcionales: `Área` (selección), `Avance` (número), `Espera` (texto) y `Resumen para jefatura` (texto).
- La etiqueta `baja-prioridad` en un issue lo marca como de baja prioridad.

Si tus nombres son otros, cámbialos en `config.json` (secciones `campos` y `estados`); no hay que tocar el código.

## Pasar a la cuenta de la empresa

1. En la organización, crea un repositorio desde esta plantilla (*Use this template*) o transfiere el repositorio.
2. En `config.json` cambia `proyecto.dueno`, `proyecto.tipo_dueno` (`"organization"`), `proyecto.numero` y la lista de `repositorios`. Ajusta los nombres de campos y estados si el Project de la empresa usa otros.
3. Crea el token con una cuenta que pueda leer el Project de la empresa y guárdalo como secreto `PROJECT_TOKEN` del repositorio nuevo.
4. Activa Pages (si el plan de la empresa permite que sea privado, mejor) y lanza el robot.
5. Borra `site/data.sample.json` si ya no quieres la vista previa de muestra.

El token, la publicación de Pages y el Project **no se copian solos**: hay que rehacerlos en la cuenta nueva.

## Privacidad

En `config.json`, `privacidad.palabras_prohibidas` es una lista de palabras (por ejemplo, nombres de clientes). Si un título, resumen o texto de espera contiene alguna, se reemplaza por `[oculto]` y queda un aviso al pie del dashboard. Para datos reales de la empresa conviene además que el sitio sea privado.

## Pruebas

```
node test/run-test.mjs
```

Prueba el recolector contra un GitHub simulado (paginación, estados, filtro de privacidad, semanas, errores con mensajes claros) y regenera `site/data.sample.json`. Para ver el dashboard en tu computadora:

```
cd site
python -m http.server 8000
```

y abre `http://localhost:8000`. (Abrir `index.html` con doble clic no funciona: el navegador bloquea la lectura de `data.json`.)

## Límites que conviene saber

- GitHub **pausa los flujos programados** de un repositorio público tras 60 días sin actividad. Si el dashboard deja de actualizarse, entra a *Actions* y reactívalo.
- El token clásico da acceso a tus repositorios; guárdalo sólo como secreto y renuévalo antes de que venza. En la organización se puede usar un token de grano fino.
- El recolector está probado contra un GitHub simulado, no contra la API real: la primera corrida real puede pedir algún ajuste.
