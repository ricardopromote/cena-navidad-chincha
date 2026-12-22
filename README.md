# Cena de Navidad — Chincha

Lista compartida de compras para la cena de Navidad en Chincha.

**Página en vivo:** https://cena-navidad-chincha.vercel.app

## Cómo funciona

- Página mobile first (tema verde oscuro) servida desde `public/index.html`.
- Backend serverless en `api/state.js` (función de Vercel).
- Los datos se guardan como JSON append-only en **Vercel Blob**: cada acción
  (acceso, agregar, comprar, desmarcar, editar, quitar) es un registro, así
  varias personas pueden marcar a la vez sin pisarse.
- La página pregunta el nombre una sola vez y lo guarda en el celular
  (localStorage); cada ítem comprado muestra quién lo compró y hay una
  sección de actividad reciente con nombre, hora (America/Lima) e IP.
- Cada ítem tiene cantidad propia (campo separado, texto libre como
  «3 kg» o «1 tarro») que se muestra destacada junto al nombre; editar
  abre el formulario prellenado con los datos actuales.
- La cabecera muestra el número de personas de la cena, editable por
  cualquiera con el enlace y registrado en la actividad; sirve de base
  para ajustar cantidades, sin recalcularlas automáticamente.
- Cualquiera con el enlace puede ver y marcar; el nombre es declarativo,
  no hay cuentas ni contraseña.

## Despliegue

El proyecto de Vercel `cena-navidad-chincha` aún no está enlazado a este
repo: falta el paso manual en Vercel (proyecto → Settings → Git →
Connect Git Repository → `ricardopromote/cena-navidad-chincha`). Hasta
entonces, cada despliegue a producción se hace a mano desde el código de
este repo.

La variable de entorno `BLOB_READ_WRITE_TOKEN` vive en Vercel (conectada al
Blob store del proyecto); no va en el código ni en este repo.
