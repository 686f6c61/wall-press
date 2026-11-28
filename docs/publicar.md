# Publicación anónima

Tres niveles: landing y descarga sin cuenta, alojamiento con alias y ficha en
la Chrome Web Store. Cada uno revela cosas distintas.

## Qué revela cada vía

| Vía | Correo | Datos personales | Pago | Rastro |
| --- | --- | --- | --- | --- |
| Netlify Drop | No | No | No | Temporal, 24 h sin cuenta |
| tiiny.host | No | No | No | Temporal |
| IPFS | No | No | No | CID permanente; el pin depende del nodo |
| Neocities | Sí, alias | No | No | Subida por web |
| Codeberg Pages | Sí, alias | No | No | Repositorio público |
| GitHub Pages | Sí, alias | No | No | Repositorio público |
| Chrome Web Store | Sí, alias | Nombre y dirección públicos | 5 USD única | Ficha pública revisada por Google |

La opción con menos rastro es un servicio onion: no hay cuenta, DNS ni IP del publicador. Procedimiento en [onion.md](onion.md).

La IP del visitante la ve el alojamiento, como en cualquier web. Si publicas el
zip, añade siempre el hash para que se pueda comprobar que no se ha alterado.

## 1. Landing sin cuenta

`docs/` es una página estática, sin JavaScript, sin fuentes ni CDN externos.
Incluye la descarga, el hash, la instalación y el aviso legal.

Netlify Drop:

1. Entra en `app.netlify.com/drop`.
2. Arrastra la carpeta `docs/` completa.
3. Copia la URL temporal.
4. Si quieres conservarla, crea la cuenta con un alias de correo.

La URL temporal caduca. Para algo estable, usa Neocities o Codeberg Pages con
un alias.

Neocities:

1. Crea la cuenta con un alias, sin nombre real.
2. Sube el contenido de `docs/` por la interfaz.
3. La URL será `https://algo.neocities.org`.

Codeberg Pages:

1. Crea la cuenta con un alias.
2. Crea un repositorio público y sube `docs/`.
3. Activa Pages en la configuración y usa la rama indicada.

## 2. Distribución sin web

Si no quieres ni landing:

- Publica el zip y el `.sha256` en un repositorio público.
- Añade el hash en la descripción del repositorio.
- Ofrece un espejo en IPFS: `ipfs add -r docs`, publica el CID y pinea el
  contenido en un nodo propio o en un servicio con alias.
- Opcional: genera una firma con `minisign -G` (clave anónima) y publica la
  clave pública junto al `.minisig`.

## 3. Chrome Web Store

La tienda da instalación en un clic y actualizaciones, pero no es anónima
frente a Google:

1. Crea una cuenta de desarrollador con una cuenta de Google de alias.
2. Paga la cuota única de 5 USD. La tarjeta no se publica.
3. Completa la verificación. El nombre de desarrollador y la dirección se
   muestran en la ficha; puedes usar un seudónimo y una dirección genérica.
4. Sube el zip, el icono y las capturas.
5. Rellena la ficha: descripción, categoría, idioma y política de privacidad.
6. Justifica los permisos: `storage`, `tabs` y el host `amp.elmundo.es`.
7. Publica y espera la revisión.

Riesgos: las extensiones de paywall reciben a veces avisos por «acceder a
contenido de pago». La política de privacidad debe decir que no hay telemetría
y que el texto sigue siendo de cada medio. Un rechazo no impide seguir
distribuyendo el zip.

## Antes de publicar

- [ ] El zip no incluye `node_modules`, `.browsers` ni `tools/fixtures`.
- [ ] El hash del zip está regenerado y publicado.
- [ ] Las capturas no muestran datos personales ni sesiones iniciadas.
- [ ] Si añades contacto, es un alias y no el correo personal.
- [ ] La página no carga analítica, fuentes ni imágenes externas.
- [ ] El aviso legal y los límites están visibles.
- [ ] La versión de la página coincide con la del manifiesto.

## Al cambiar de versión

```sh
npm run pack
cp dist/desbloqueo-prensa-X.Y.Z.zip docs/descargas/
cd docs/descargas
shasum -a 256 desbloqueo-prensa-X.Y.Z.zip | tee desbloqueo-prensa-X.Y.Z.zip.sha256
```

Después actualiza en `docs/index.html` la versión, el enlace, el nombre del
archivo y el hash. Borra las descargas antiguas o déjalas con su hash, pero no
reutilices el mismo nombre con contenido distinto.
