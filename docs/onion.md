# Publicar como servicio onion

Un `.onion` es una dirección que solo existe dentro de Tor. No hay registrador,
cuenta ni DNS, y el visitante no ve tu IP. Es la vía con menos rastro de todas,
pero la disponibilidad depende de que tu equipo y Tor sigan encendidos.

## Qué oculta y qué no

| Punto | Resultado |
| --- | --- |
| IP del publicador | Oculta: el servicio se anuncia desde la red Tor |
| Cuenta y correo | Ninguno |
| DNS y registrador | Ninguno |
| IP del visitante | Oculta para ti y para el servidor |
| Contenido | Público y copiable, como en cualquier web |
| Disponibilidad | Solo mientras tu equipo y Tor estén activos |

No oculta que el contenido es tuyo si lo publicas también en otro sitio con tu
nombre. No mezcles el `.onion` con cuentas personales.

## Uso

```sh
brew install tor
sh tools/onion.sh
```

El script genera la clave en `.onion/hs`, levanta un servidor estático sobre
`docs/` y arranca Tor con un servicio oculto. La primera vez tarda menos de un
minuto en publicar. La dirección se imprime en pantalla:

```
Servicio onion: http://xxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx.onion/
```

Para comprobarla sin abrir el navegador:

```sh
ONION=$(cat .onion/hs/hostname)
curl --socks5-hostname 127.0.0.1:9050 "http://$ONION/" -o /tmp/onion.html
grep -o "<title>[^<]*" /tmp/onion.html
```

Ctrl+C para el servicio.

## Persistencia de la dirección

La dirección depende de `.onion/hs/hs_ed25519_secret_key`. Si conservas esa
carpeta, la misma dirección vuelve al arrancar. Si la pierdes, la dirección
cambia y hay que difundir otra.

La clave no debe publicarse. `.onion/` está en `.gitignore`.

## Actualizar

Sustituye el contenido de `docs/` y vuelve a arrancar. La dirección no cambia.
El servidor `http.server` no cachea; los visitantes pueden necesitar recargar.

Si cambias el contenido, regenera el zip y el hash de la landing. El hash viejo
ya no valdrá.

## Límites técnicos

- `python3 -m http.server` es un servidor de desarrollo: pocas conexiones y sin
  compresión. Para más tráfico, sirve `docs/` con Caddy o nginx en localhost.
- Latencia alta: cada visita pasa por tres saltos de Tor.
- Sin HTTPS: el `.onion` ya va cifrado de extremo a extremo y se considera
  seguro, pero los navegadores muestran `http://`.
- No hay buscadores: el `.onion` se difunde por enlace.
- Un `.onion` no se puede abrir desde un navegador sin Tor (Tor Browser, Brave
  con Tor, o una extensión de Tor).

## Espejos

Para no depender solo del equipo:

- Publica el zip en un host efímero sin cuenta, como `0x0.st`
  (`curl -F "file=@dist/elespanol-unlocker-1.7.0.zip" https://0x0.st`) y en
  `catbox.moe`.
- Publica el CID de IPFS y dos pasarelas.
- Anota los hashes junto a cada espejo.

El `.onion` puede ser el principal y los espejos los de respaldo, o al revés.
No publiques la clave del servicio en ningún espejo.

## Checklist

- [ ] Tor instalado y arrancado por el script.
- [ ] Dirección copiada y guardada junto con `.onion/hs`.
- [ ] Landing comprobada por `curl --socks5-hostname`.
- [ ] Zip y hash regenerados.
- [ ] Espejos publicados.
- [ ] Equipo con energía y sin suspensión mientras el servicio esté activo.
