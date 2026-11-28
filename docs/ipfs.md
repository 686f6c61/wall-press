# Publicar por IPFS

IPFS identifica cada archivo por su contenido (CID), no por una URL de servidor.
El CID de un sitio no cambia aunque lo sirva cualquiera, y no hay borrado: si
publicas una versión mala, publicas otra y cambias el puntero.

No es un servicio de alojamiento. Publicar solo añade el bloque a tu nodo; para
que siga disponible cuando lo apagues hace falta *pinnearlo* en algún sitio y,
mejor, en varios.

## Anonimato

| Punto | Qué ocurre |
| --- | --- |
| `ipfs add` desde tu equipo | El nodo anuncia los bloques al DHT desde tu IP |
| `ipfs add` a un nodo remoto | La IP que ve el nodo es la tuya |
| Servicio de pin con alias | El servicio ve tu correo, no tu IP doméstica si subes por web |
| Pasarela pública | Ve la IP de cada visitante |

Para no exponer la IP doméstica: sube el contenido mediante un servicio de pin
con alias, o conecta Kubo a un nodo remoto por proxy/Tor (`ipfs --api`).

Los metadatos también hablan: el zip puede llevar rutas y nombres de usuario.
Empaquétalo desde una ruta neutra y revisa `unzip -l` antes.

## Preparar el contenido

La landing ya está pensada para esto: rutas relativas, `index.html` en la raíz,
sin CDN. Comprueba que no haya rutas absolutas ni enlaces al proyecto local.

```sh
cd docs
grep -rn "file://\|/Users/" . || true
```

## Publicar con Kubo

```sh
ipfs init
ipfs daemon
```

En otra terminal, desde la carpeta `docs`:

```sh
ipfs add -r --cid-version 1 .
```

La última línea es el CID de la carpeta. Con `--only-hash` calculas el CID sin
anunciarlo.

Añade el pin de forma explícita:

```sh
ipfs pin add <CID>
```

Comprueba en local antes de difundir:

```sh
ipfs cat <CID>/index.html | head
```

## Pasarelas

Una URL de pasarela es un intermediario, no el contenido:

```
https://<CID>.ipfs.dweb.link/
https://ipfs.io/ipfs/<CID>/
https://cloudflare-ipfs.com/ipfs/<CID>/
```

Cada pasarela puede limitar tamaño o bloquear. Por eso conviene dar el CID y
varias pasarelas, no una sola URL.

## Nombre estable con IPNS o DNSLink

Un CID es inmutable: cada versión tiene uno. Para una dirección fija:

- **IPNS**: `ipfs name publish <CID>`. La clave IPNS es el nombre; hay que
  conservarla y renovar la publicación.
- **DNSLink**: un registro TXT `_dnslink.sitio.dominio` apuntando a
  `dnslink=/ipfs/<CID>`. Requiere dominio, pero la actualización es un registro
  DNS y no depende de una clave.

## Persistencia

Un CID sin nodos que lo tengan se vuelve inaccesible. Opciones:

- Dejar tu nodo encendido y con el pin.
- Pinnear en dos o tres servicios distintos.
- Publicar el CID junto al zip en un repositorio y pedir a otras personas que
  lo pinen.

Servicios con capa gratuita: Pinata, web3.storage, Filebase, 4everland. Casi
todos piden cuenta, aunque sea con alias.

## Actualizar

1. Regenera el zip y el `.sha256`.
2. Actualiza versión y hash en `docs/index.html`.
3. `ipfs add -r --cid-version 1 .` y anota el CID nuevo.
4. Actualiza IPNS o DNSLink.
5. Pinea el CID nuevo y deja el anterior un tiempo.

No reutilices un CID para contenido distinto: es imposible por diseño.

## Límites

- Latencia alta en pasarelas públicas.
- Disponibilidad ligada al pin, no al CID.
- Sin analítica ni control de acceso.
- El contenido es público y copiable.
- Las pasarelas pueden bloquear por abuso; el contenido sigue en la red.
- IPFS no sustituye a un dominio si quieres una dirección legible.

## Alternativas

- **Arweave**: pago único por almacenamiento permanente. Anonimato similar.
- **Filecoin**: capa de persistencia sobre IPFS con contratos.
- **Hypercore / Hyperdrive**: réplica entre pares, sin pasarelas.
- **Storj / Bunny**: almacenamiento clásico con CDN; más simple, menos anónimo.

## Checklist

- [ ] Hash del zip regenerado y publicado.
- [ ] Metadatos del zip revisados.
- [ ] `index.html` con rutas relativas.
- [ ] CID calculado y verificado en local.
- [ ] Pin en al menos dos sitios.
- [ ] IPNS o DNSLink actualizado si hay nombre estable.
- [ ] Varias pasarelas publicadas junto al CID.
